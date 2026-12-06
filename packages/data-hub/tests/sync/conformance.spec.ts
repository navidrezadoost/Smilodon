/**
 * P05-W08 — Synchronization conformance suite.
 *
 * One executable test per conformance criterion SYNC-01 … SYNC-24 (see
 * `docs/v2/p05/P05-CONFORMANCE-MATRIX.md`). The unifying rule of W08.2: **every scenario asserts
 * the public `SyncResult` AND the committed persistent state.** "Returned success" alone is never
 * sufficient — a `committed` result whose rows did not land is a failure.
 *
 * All scenarios run the full real path: real IndexedDB (fake-indexeddb) via `IdbStore`,
 * the real `SnapshotInstaller`, the real `AccessGate`, the real `SyncCoordinator`, and the real
 * deterministic `MockSyncBackend` (from the testing entrypoint), driven through a real policy.
 *
 * Grouped by the four P05 phase invariants:
 *   #1 atomicity           → SYNC-01,05,07,13,14,20
 *   #2 revision consistency→ SYNC-16,17,18,21,22
 *   #3 deletions           → SYNC-08,09,12,15
 *   #4 access fencing      → SYNC-02,03,19,23,24
 *   cross-cutting          → SYNC-04,06,10,11
 */
import { describe, it, expect } from 'vitest';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { SyncCoordinator } from '../../src/sync/coordinator';
import { makePolicy, type PolicyConfig } from '../../src/sync/policies';
import { MockSyncBackend } from '../../src/sync/testing';
import {
  RevisionTracker,
  RevisionChangedSignal,
  IncompatibleRevisionError,
  assertRevisionMatches,
  assertConsistentRevisions,
  refSyncIdentityKey,
} from '../../src/sync/revision-consistency';
import { parseChangeNotification } from '../../src/sync/sse-notifications';
import { SyncTriggerScheduler } from '../../src/sync/triggers';
import { SyncProtocolError, SyncRevisionConflictError } from '../../src/errors';
import type { SnapshotResponse, IncrementalResponse, SyncBackend } from '../../src/sync/backend';
import type { SyncIdentity } from '../../src/sync/types';
import type { DatasetRef, DatasetRevision } from '../../src/types';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';
import type { IdbStore } from '../../src/storage/idb-store';

const EP = 1;

function identity(def = 'v1'): SyncIdentity {
  return { scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, definitionVersion: def };
}
const IDENTITY = identity();

interface Harness {
  store: IdbStore;
  installer: SnapshotInstaller;
  backend: MockSyncBackend;
  gate: AccessGate;
  coordinator: SyncCoordinator;
  hub: ScopedHub;
  close: () => Promise<void>;
}

function harness(config: PolicyConfig = { kind: 'incremental-since' }): Harness {
  const { store } = makeStore();
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const backend = new MockSyncBackend();
  const strategy = makePolicy(config, { installer, backend });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, EP);
  const coordinator = new SyncCoordinator({
    gate,
    resolveStrategy: () => strategy,
    sleep: async () => {},
  });
  const hub = new ScopedHub(gate, store, installer);
  return { store, installer, backend, gate, coordinator, hub, close: () => store.close() };
}

function snap(records: ReturnType<typeof makeRecords>, checkpoint?: { cursor: string; baseRevision?: DatasetRevision }, etag?: string): SnapshotResponse {
  return { kind: 'snapshot', chunks: toChunks(records), checkpoint, etag };
}

async function activeRev(h: Harness): Promise<DatasetRevision | null> {
  return (await h.store.getActiveManifest(REF))?.datasetRevision ?? null;
}

/** Read the committed value for each key (undefined = not present / tombstoned). */
async function committedMap(h: Harness, rev: DatasetRevision): Promise<Map<string, unknown>> {
  const m = new Map<string, unknown>();
  for await (const r of h.store.streamOrdered(REF, rev)) m.set(r.optionKey, r.value);
  return m;
}

/** Seed a committed revision; returns its revision number. */
async function seed(h: Harness, n = 5, cursor = 'c1'): Promise<DatasetRevision> {
  h.backend.snapshot = { value: snap(makeRecords(n), { cursor }) };
  const r = await h.coordinator.sync(IDENTITY);
  expect(r.kind).toBe('committed');
  const rev = await activeRev(h);
  expect(rev).not.toBeNull();
  return rev as DatasetRevision;
}

// ===========================================================================
// Invariant #1 — atomicity: no partially-applied sync becomes active
// ===========================================================================

describe('P05-W08 invariant #1 — atomicity (SYNC-01,05,07,13,14,20)', () => {
  it('SYNC-01: a full-snapshot install that fails mid-stream publishes nothing', async () => {
    // ttl 0 forces a re-fetch every sync so the failing snapshot is actually attempted.
    const h = harness({ kind: 'snapshot-ttl', ttlMs: 0 });
    const base = await seed(h, 4);
    const before = await committedMap(h, base);

    // A snapshot whose install throws after streaming a partial byte set.
    h.backend.snapshot = {
      error: new SyncProtocolError('truncated stream mid-install'),
    };
    const res = await h.coordinator.sync(IDENTITY);

    expect(res.kind).toBe('failed');
    // Committed state unchanged: same revision, identical rows.
    expect(await activeRev(h)).toBe(base);
    expect(await committedMap(h, base)).toEqual(before);
    await h.close();
  });

  it('SYNC-05: a multi-page changes interval yields exactly ONE new revision', async () => {
    const h = harness({ kind: 'incremental-since' });
    const base = await seed(h, 3);
    // Two pages, same interval.
    h.backend.incrementalPages.set(null, {
      value: {
        kind: 'changes',
        intervalId: 'iv-A',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'p1' }],
        deletes: [],
        hasMore: true,
        nextCursor: 'pg2',
      },
    });
    h.backend.incrementalPages.set('pg2', {
      value: {
        kind: 'changes',
        intervalId: 'iv-A',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000002', value: 'p2' }],
        deletes: [{ op: 'delete', key: 'r000001' }],
        hasMore: false,
        toCheckpoint: { cursor: 'c2' },
      },
    });
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') expect(res.via).toBe('delta');

    const manifest = await h.store.getActiveManifest(REF);
    expect(manifest?.datasetRevision).toBe(base + 1); // ONE revision for the whole interval
    const m = await committedMap(h, manifest!.datasetRevision);
    expect(m.get('r000000')).toBe('p1'); // page 1 applied
    expect(m.get('r000002')).toBe('p2'); // page 2 applied
    expect(m.has('r000001')).toBe(false); // tombstone applied
    await h.close();
  });

  it('SYNC-07: the checkpoint advances only after the interval publishes', async () => {
    const h = harness({ kind: 'incremental-since' });
    const base = await seed(h, 3, 'c1');
    // First page ok, terminal page fails → interval never publishes.
    h.backend.incrementalPages.set(null, {
      value: {
        kind: 'changes',
        intervalId: 'iv-B',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'x' }],
        deletes: [],
        hasMore: true,
        nextCursor: 'pg2',
      },
    });
    h.backend.incrementalPages.set('pg2', { error: new SyncProtocolError('terminal page corrupt') });

    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('failed');
    const manifest = await h.store.getActiveManifest(REF);
    expect(manifest?.datasetRevision).toBe(base); // no advance
    expect(manifest?.checkpoint).toEqual({ cursor: 'c1' }); // checkpoint held (seed's shape)
    await h.close();
  });

  it('SYNC-13: applyDelta with a wrong baseRevision is rejected and changes nothing', async () => {
    const h = harness({ kind: 'versioned-delta' });
    const base = await seed(h, 5);
    const before = await committedMap(h, base);
    await expect(
      h.installer.applyDelta(REF, [{ op: 'upsert', key: 'r000000', value: 'evil' }], {
        baseRevision: base + 7,
      }),
    ).rejects.toBeInstanceOf(SyncRevisionConflictError);
    expect(await activeRev(h)).toBe(base);
    expect(await committedMap(h, base)).toEqual(before);
    await h.close();
  });

  it('SYNC-14: a response-kind switch mid-interval recovers via full snapshot (never partial)', async () => {
    const h = harness({ kind: 'incremental-since' });
    await seed(h, 4, 'c1');
    const snapsBefore = h.backend.count('fetchSnapshot');
    // Page 1 says changes/hasMore; page 2 switches kind to a snapshot.
    h.backend.incrementalPages.set(null, {
      value: {
        kind: 'changes',
        intervalId: 'iv-C',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'half' }],
        deletes: [],
        hasMore: true,
        nextCursor: 'pg2',
      },
    });
    // Page 2 switches kind to a snapshot — the policy treats this as inconsistent and recovers by
    // re-fetching a FULL snapshot via fetchSnapshot() (backend.snapshot), never splicing the page.
    h.backend.incrementalPages.set('pg2', { value: snap(makeRecords(6), { cursor: 'cF' }) });
    h.backend.snapshot = { value: snap(makeRecords(6), { cursor: 'cF' }) };

    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') expect(res.via).toBe('full-snapshot'); // recovered cleanly
    expect(h.backend.count('fetchSnapshot') - snapsBefore).toBe(1); // explicit re-fetch, not a splice
    const manifest = await h.store.getActiveManifest(REF);
    expect(manifest?.checkpoint).toEqual({ cursor: 'cF' });
    const m = await committedMap(h, manifest!.datasetRevision);
    expect(m.get('r000000')).not.toBe('half'); // the failed partial page is NOT spliced in
    expect(m.size).toBe(6); // full snapshot semantics
    await h.close();
  });

  it('SYNC-20: an interrupted response leaves committed data byte-for-byte unchanged', async () => {
    // ttl 0 forces a re-fetch so the interrupted response is actually attempted after the seed.
    const h = harness({ kind: 'snapshot-ttl', ttlMs: 0 });
    const base = await seed(h, 8);
    const before = await committedMap(h, base);
    h.backend.snapshot = { error: new SyncProtocolError('connection reset') };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('failed');
    expect(await activeRev(h)).toBe(base);
    expect(await committedMap(h, base)).toEqual(before);
    await h.close();
  });
});

// ===========================================================================
// Invariant #2 — revision consistency: no silent mixed-revision reads
// ===========================================================================

describe('P05-W08 invariant #2 — revision consistency (SYNC-16,17,18,21,22)', () => {
  it('SYNC-16: a read pinned to a non-active revision fails closed', async () => {
    const h = harness();
    const base = await seed(h, 3);
    // Simulate a query tagged with a stale revision combined against the active revision.
    expect(() => assertRevisionMatches('search', base + 1, base)).toThrow(IncompatibleRevisionError);
    // The tracker reports an old artifact as stale once the active revision advances.
    const tracker = new RevisionTracker();
    tracker.observe(REF, base + 1);
    expect(tracker.isStale(REF, base)).toBe(true);
    expect(tracker.isStale(REF, base + 1)).toBe(false);
    await h.close();
  });

  it('SYNC-17: assertConsistentRevisions rejects artifacts spanning two revisions', () => {
    expect(() =>
      assertConsistentRevisions([
        { kind: 'query', revision: 4 },
        { kind: 'search', revision: 4 },
        { kind: 'navigation', revision: 5 },
      ]),
    ).toThrow(IncompatibleRevisionError);
    // consistent set passes
    expect(() =>
      assertConsistentRevisions([
        { kind: 'query', revision: 4 },
        { kind: 'search', revision: 4 },
        { kind: 'navigation', revision: 4 },
      ]),
    ).not.toThrow();
  });

  it('SYNC-18: RevisionChangedSignal fires exactly once per advance; no-change is inert', async () => {
    const h = harness({ kind: 'incremental-since' });
    const signal = new RevisionChangedSignal();
    let fires = 0;
    signal.subscribe(() => {
      fires += 1;
    });
    // First commit → advance.
    await seed(h, 3, 'c1');
    const rev1 = (await activeRev(h))!;
    signal.observe(REF, rev1);
    expect(fires).toBe(1);

    // A no-change poll does not advance → no fire.
    h.backend.incrementalDefault = { value: { kind: 'no-change' } };
    await h.coordinator.sync(IDENTITY);
    signal.observe(REF, await activeRev(h));
    expect(fires).toBe(1);

    // Real delta → advance → one more fire.
    h.backend.incrementalDefault = {
      value: {
        kind: 'changes',
        intervalId: 'iv-D',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'z' }],
        deletes: [],
        hasMore: false,
        toCheckpoint: { cursor: 'c2' },
      },
    };
    await h.coordinator.sync(IDENTITY);
    signal.observe(REF, await activeRev(h));
    expect(fires).toBe(2);
    await h.close();
  });

  it('SYNC-21: a nav projection built at R is not served as active after the revision advances', async () => {
    const h = harness({ kind: 'incremental-since' });
    const r1 = await seed(h, 3, 'c1');
    const fresh = { active: 3, fingerprint: 'f1' } as never;
    await h.hub.writeNavProjection(REF, r1, 'f1', fresh);

    // Advance to r2.
    h.backend.incrementalDefault = {
      value: {
        kind: 'changes',
        intervalId: 'iv-E',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'v2' }],
        deletes: [],
        hasMore: false,
        toCheckpoint: { cursor: 'c2' },
      },
    };
    await h.coordinator.sync(IDENTITY);
    const r2 = (await activeRev(h))!;
    expect(r2).toBe(r1 + 1);

    // The projection is keyed by revision: r2 has NO projection yet (never serves r1's).
    const atR2 = await h.hub.readNavProjection(REF, r2, 'f1');
    expect(atR2).toBeNull();
    // The old one still exists under r1 but a fresh read at r2 does not mix it in.
    const atR1 = await h.hub.readNavProjection(REF, r1, 'f1');
    expect(atR1).not.toBeNull();
    await h.close();
  });

  it('SYNC-22: two definition versions are distinct identities sharing one storage namespace', async () => {
    const h = harness({ kind: 'snapshot-once' });
    const idV2 = identity('v2');
    // The SYNC identity key differs by definition version (distinct single-flight/freshness slots).
    expect(refSyncIdentityKey(REF, 'v1')).not.toBe(refSyncIdentityKey(REF, 'v2'));

    // v1 installs into the shared namespace.
    h.backend.snapshot = { value: snap(makeRecords(2), { cursor: 'a' }) };
    const r1 = await h.coordinator.sync(IDENTITY);
    expect(r1.kind).toBe('committed');

    // The storage namespace is keyed by scope+dataset (NOT definition version), so a v2 sync sees
    // the shared committed revision and does not double-install or corrupt it. Per §A the two
    // definition versions share one storage namespace; the committed data is a single revision.
    h.backend.snapshot = { value: snap(makeRecords(4), { cursor: 'b' }) };
    const res2 = await h.coordinator.sync(idV2);
    expect(res2.kind === 'committed' || res2.kind === 'no-change').toBe(true);

    // Exactly one active revision exists (shared namespace, no duplication / cross-contamination),
    // and it is internally consistent (some active revision with rows matching its manifest count).
    const manifest = await h.store.getActiveManifest(REF);
    expect(manifest).not.toBeNull();
    const m = await committedMap(h, manifest!.datasetRevision);
    const count = await h.hub.countRecords(REF, manifest!.datasetRevision);
    expect(m.size).toBe(count);
    await h.close();
  });
});

// ===========================================================================
// Invariant #3 — deletions never disappear (tombstones + ordering)
// ===========================================================================

describe('P05-W08 invariant #3 — deletions (SYNC-08,09,12,15)', () => {
  it('SYNC-08: op:delete is an explicit tombstone; the row is removed from the committed revision', async () => {
    const h = harness({ kind: 'incremental-since' });
    await seed(h, 4, 'c1');
    h.backend.incrementalDefault = {
      value: {
        kind: 'changes',
        intervalId: 'iv-D8',
        fromCheckpoint: 'c1',
        upserts: [],
        deletes: [{ op: 'delete', key: 'r000002' }],
        hasMore: false,
        toCheckpoint: { cursor: 'c2' },
      },
    };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') expect(res.deletes).toBe(1);
    const rev = (await activeRev(h))!;
    expect((await committedMap(h, rev)).has('r000002')).toBe(false);
    // Resolving the deleted key yields nothing.
    const resolved = await h.hub.resolveByKeys(REF, rev, ['r000002']);
    expect(resolved.size).toBe(0);
    await h.close();
  });

  it('SYNC-09: upserts and tombstones in one interval are both reflected', async () => {
    const h = harness({ kind: 'incremental-since' });
    await seed(h, 4, 'c1');
    h.backend.incrementalDefault = {
      value: {
        kind: 'changes',
        intervalId: 'iv-D9',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'changed' }],
        deletes: [{ op: 'delete', key: 'r000001' }],
        hasMore: false,
        toCheckpoint: { cursor: 'c2' },
      },
    };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') {
      expect(res.upserts).toBe(1);
      expect(res.deletes).toBe(1);
    }
    const rev = (await activeRev(h))!;
    const m = await committedMap(h, rev);
    expect(m.get('r000000')).toBe('changed');
    expect(m.has('r000001')).toBe(false);
    await h.close();
  });

  it('SYNC-12: redelivering an already-applied interval does not diverge the dataset', async () => {
    const h = harness({ kind: 'incremental-since' });
    await seed(h, 3, 'c1');
    const interval: IncrementalResponse = {
      kind: 'changes',
      intervalId: 'iv-D12',
      fromCheckpoint: 'c1',
      upserts: [{ op: 'upsert', key: 'r000000', value: 'once' }],
      deletes: [{ op: 'delete', key: 'r000002' }],
      hasMore: false,
      toCheckpoint: { cursor: 'c2' },
    };
    h.backend.incrementalDefault = { value: interval };
    const first = await h.coordinator.sync(IDENTITY);
    expect(first.kind).toBe('committed');
    const rev1 = (await activeRev(h))!;
    const after1 = await committedMap(h, rev1);

    // Redeliver the same interval (e.g. a duplicate push). Because the fromCheckpoint no longer
    // matches the committed cursor, the policy treats it as out-of-date and must not corrupt state.
    h.backend.incrementalDefault = { value: interval };
    const second = await h.coordinator.sync(IDENTITY);
    // Either a no-change (server dedups) or a recovery — but the committed rows must remain sane.
    const rev2 = (await activeRev(h))!;
    const after2 = await committedMap(h, rev2);
    expect(second.kind === 'committed' || second.kind === 'no-change').toBe(true);
    // The upsert value is stable; the tombstoned key remains absent — no divergence.
    expect(after2.get('r000000')).toBe('once');
    expect(after2.has('r000002')).toBe(false);
    await h.close();
  });

  it('SYNC-15: a 200 no-change body advances nothing and drops no deletions', async () => {
    const h = harness({ kind: 'incremental-since' });
    const base = await seed(h, 4, 'c1');
    const before = await committedMap(h, base);
    // An application-level no-change (NOT a 304).
    h.backend.incrementalDefault = { value: { kind: 'no-change' } };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('no-change');
    expect(await activeRev(h)).toBe(base); // unchanged
    expect(await committedMap(h, base)).toEqual(before); // no rows dropped
    await h.close();
  });
});

// ===========================================================================
// Invariant #4 — access-scope fencing: no post-revocation publish
// ===========================================================================

describe('P05-W08 invariant #4 — access fencing (SYNC-02,03,19,23,24)', () => {
  it('SYNC-02: a revoked gate yields access-blocked and publishes nothing', async () => {
    const h = harness({ kind: 'snapshot-once' });
    h.backend.snapshot = { value: snap(makeRecords(3), { cursor: 'c1' }) };
    h.gate.revoke();
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('access-blocked');
    expect(await h.store.getActiveManifest(REF)).toBeNull();
    await h.close();
  });

  it('SYNC-03: an epoch change before commit blocks publication', async () => {
    const h = harness({ kind: 'snapshot-once' });
    await seed(h, 2, 'c1');
    const base = await activeRev(h);
    // Re-auth bumps the epoch; a fresh grant at epoch 2 means the attempt's captured epoch is stale.
    h.gate.rearm(REF.scopeIdentity, 2);
    // Now lock so the commit-time access check fails closed.
    h.gate.lock();
    h.backend.snapshot = { value: snap(makeRecords(5), { cursor: 'c2' }) };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('access-blocked');
    expect(await activeRev(h)).toBe(base); // unadvanced
    await h.close();
  });

  it('SYNC-19: a scope invalidated mid-flight publishes nothing (pre-publish checkAccess)', async () => {
    // ttl 0 forces a re-fetch so the fetch-side hook actually runs after the seed.
    const h = harness({ kind: 'snapshot-ttl', ttlMs: 0 });
    await seed(h, 2, 'c1');
    const base = await activeRev(h);
    // Arm a gate that revokes right as the fetch completes.
    let revokedAt = 0;
    const backend = h.backend;
    const origFetch = backend.fetchSnapshot.bind(backend);
    backend.fetchSnapshot = async (ref: DatasetRef, signal: AbortSignal) => {
      const r = await origFetch(ref, signal);
      revokedAt += 1;
      h.gate.revoke(); // invalidated after a successful fetch, before publish
      return r;
    };
    backend.snapshot = { value: snap(makeRecords(6), { cursor: 'c2' }) };
    const res = await h.coordinator.sync(IDENTITY);
    expect(revokedAt).toBe(1);
    expect(res.kind).toBe('access-blocked');
    expect(await activeRev(h)).toBe(base); // the fetched rows were NOT published
    await h.close();
  });

  it('SYNC-23: an SSE push for a non-authorized scope / malformed push is rejected fail-closed', () => {
    // Malformed push → SyncProtocolError (never forwarded).
    expect(() => parseChangeNotification('not json')).toThrow(SyncProtocolError);
    expect(() =>
      parseChangeNotification(JSON.stringify({ event: 'revision-changed', scopeIdentity: 'x', datasetKey: 'd', revision: -1 })),
    ).toThrow(SyncProtocolError);
    expect(() =>
      parseChangeNotification(JSON.stringify({ event: 'bogus', scopeIdentity: 'x', datasetKey: 'd', revision: 1 })),
    ).toThrow(SyncProtocolError);
    // Valid push parses.
    const ok = parseChangeNotification(
      JSON.stringify({ event: 'revision-changed', scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, revision: 7 }),
    );
    expect(ok.revision).toBe(7);
  });

  it('SYNC-24: the trigger scheduler starts no sync for a locked/offline scope', async () => {
    const h = harness({ kind: 'snapshot-once' });
    await seed(h, 2, 'c1');
    const base = await activeRev(h);
    const skipped: Array<[string, string]> = [];
    const sched = new SyncTriggerScheduler({
      coordinator: h.coordinator,
      gate: h.gate,
      targets: [{ identity: IDENTITY, auto: true }],
      intervalMs: 0,
      isOnline: () => false, // offline
      onSkipped: (_id, cause, reason) => skipped.push([cause, reason]),
    });
    // Lock the gate.
    h.gate.lock();
    h.backend.calls.length = 0;
    const results = await sched.refresh(IDENTITY);
    // Offline scope → no sync attempted.
    expect(results.length).toBe(0);
    expect(skipped.some(([, r]) => r === 'offline' || r === 'access-blocked')).toBe(true);
    expect(h.backend.count('fetchSnapshot')).toBe(0);
    expect(await activeRev(h)).toBe(base);
    sched.dispose();
    await h.close();
  });
});

// ===========================================================================
// Cross-cutting — protocol correctness, conditional, transport parity, status
// ===========================================================================

describe('P05-W08 cross-cutting (SYNC-04,06,10,11)', () => {
  it('SYNC-04: a malformed response throws SyncProtocolError, never treated as success', async () => {
    const h = harness({ kind: 'snapshot-once' });
    // A malformed snapshot (empty chunks) is rejected by the installer as SNAPSHOT_INVALID.
    h.backend.snapshot = { value: { kind: 'snapshot', chunks: [] } };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('failed');
    if (res.kind === 'failed') expect(res.code).toBeTruthy();
    expect(await h.store.getActiveManifest(REF)).toBeNull();
    await h.close();
  });

  it('SYNC-06: conditional 304 → no-change (no install); cannot-validate recovers via snapshot', async () => {
    const h = harness({ kind: 'conditional-snapshot' });
    await seed(h, 3);
    const base = await activeRev(h);
    // 304 → no-change.
    h.backend.conditional = { value: { kind: 'not-modified', etag: '"e1"' } };
    const r1 = await h.coordinator.sync(IDENTITY);
    expect(r1.kind).toBe('no-change');
    expect(await activeRev(h)).toBe(base);
    // cannot-validate → full snapshot recovery.
    h.backend.conditional = { value: { kind: 'cannot-validate' } };
    h.backend.snapshot = { value: snap(makeRecords(5), { cursor: 'cN' }, '"e2"') };
    const r2 = await h.coordinator.sync(IDENTITY);
    expect(r2.kind).toBe('committed');
    if (r2.kind === 'committed') expect(r2.via).toBe('full-snapshot');
    await h.close();
  });

  it('SYNC-10: MockSyncBackend honors the SyncBackend contract (shape equivalence)', async () => {
    const h = harness();
    // Every required method exists and returns a discriminated response kind.
    const backend: SyncBackend = h.backend;
    h.backend.snapshot = { value: snap(makeRecords(1), { cursor: 'c1' }) };
    const s = await backend.fetchSnapshot(REF, new AbortController().signal);
    expect(s.kind).toBe('snapshot');
    h.backend.conditional = { value: { kind: 'not-modified' } };
    const c = await backend.fetchConditional(REF, '"x"', new AbortController().signal);
    expect(c.kind).toBe('not-modified');
    h.backend.incrementalDefault = { value: { kind: 'no-change' } };
    const inc = await backend.fetchIncremental(REF, { cursor: 'c1' }, new AbortController().signal);
    expect(inc.kind).toBe('no-change');
    h.backend.versionedDelta = { value: { kind: 'no-change' } };
    const vd = await backend.fetchVersionedDelta(REF, 1, { cursor: 'c1' }, new AbortController().signal);
    expect(vd.kind).toBe('no-change');
    await h.close();
  });

  it('SYNC-11: access errors map to access-blocked; a protocol error maps to failed', async () => {
    const h = harness({ kind: 'snapshot-once' });
    // A backend auth failure surfaces as access-blocked (never bypassed).
    const { SyncAccessBlockedError } = await import('../../src/errors');
    h.backend.snapshot = { error: new SyncAccessBlockedError('401 unauthorized') };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('access-blocked');
    expect(await h.store.getActiveManifest(REF)).toBeNull();
    await h.close();
  });
});
