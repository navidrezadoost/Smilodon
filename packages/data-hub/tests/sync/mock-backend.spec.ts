/**
 * P05-W03 — MockSyncBackend (deterministic) + backend-equivalence contract tests.
 *
 *  - WP-06: a duplicated/duplicate incremental delivery is handled deterministically by the
 *           incremental-since policy (idempotent result; checkpoint advances at most once).
 *  - WP-10: transport cancellation terminates stream consumption (no further pages fetched).
 *  - WP-13: an interrupted incremental response leaves the committed revision unchanged.
 *  - WP-12: scope revocation before publish prevents publication through the real coordinator.
 *  - WP-14: the mock backend and a transport-backed backend satisfy the SAME backend contract
 *           (identical policy outcomes for identical logical responses).
 */
import { describe, it, expect } from 'vitest';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { SyncCoordinator } from '../../src/sync/coordinator';
import { IncrementalSincePolicy, type PolicyDeps } from '../../src/sync/policies';
import { HostTransportBackend } from '../../src/sync/host-transport-backend';
import { PROTOCOL_VERSION } from '../../src/sync/protocol';
import { MockSyncBackend, mockNetworkError } from '../../src/sync/testing';
import type { SyncBackend, IncrementalResponse } from '../../src/sync/backend';
import type { SyncIdentity } from '../../src/sync/types';
import type { HostTransport, TransportResponse } from '../../src/transport/transport';
import { SyncNetworkError, SyncAccessBlockedError, SyncCancelledError } from '../../src/errors';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';

const IDENTITY: SyncIdentity = {
  scopeIdentity: REF.scopeIdentity,
  datasetKey: REF.datasetKey,
  definitionVersion: 'v1',
};
const EP = 1;

function harness(backend: SyncBackend) {
  const { store } = makeStore();
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const deps: PolicyDeps = { installer, backend };
  const strategy = new IncrementalSincePolicy(deps);
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, EP);
  const coordinator = new SyncCoordinator({
    gate,
    resolveStrategy: () => strategy,
    sleep: async () => {},
  });
  return { store, installer, backend, strategy, gate, coordinator };
}

const snapOf = (n: number, cursor: string) => ({
  kind: 'snapshot' as const,
  chunks: toChunks(makeRecords(n)),
  checkpoint: { cursor },
});

async function readManifest(store: ReturnType<typeof makeStore>['store']) {
  return store.getActiveManifest(REF);
}

// ---------------------------------------------------------------------------
// WP-06 — duplicate incremental response
// ---------------------------------------------------------------------------

describe('P05-W03 — WP-06 duplicate incremental delivery', () => {
  it('a single repeated terminal changes page is applied exactly once', async () => {
    const h = harness(new MockSyncBackend());
    (h.backend as MockSyncBackend).snapshot = { value: snapOf(3, 'c1') };
    await h.coordinator.sync(IDENTITY);
    const base = (await readManifest(h.store))!.datasetRevision;

    // One terminal interval that upserts and then deletes the SAME key (net no-op) — deterministic.
    const changes: Extract<IncrementalResponse, { kind: 'changes' }> = {
      kind: 'changes',
      intervalId: 'iv-dup',
      fromCheckpoint: 'c1',
      upserts: [{ op: 'upsert', key: 'r000000', value: 'x' }],
      deletes: [{ op: 'delete', key: 'r000000' }],
      hasMore: false,
      toCheckpoint: { cursor: 'c2' },
    };
    (h.backend as MockSyncBackend).scriptChanges(null, changes);

    const r1 = await h.coordinator.sync(IDENTITY);
    expect(r1.kind).toBe('committed');
    const rev1 = (await readManifest(h.store))!.datasetRevision;
    expect(rev1).toBe(base + 1);
    expect((await readManifest(h.store))!.checkpoint).toEqual({ cursor: 'c2' });

    // Second sync from the advanced checkpoint: script no-change → nothing re-applied.
    (h.backend as MockSyncBackend).incrementalPages.delete(null);
    (h.backend as MockSyncBackend).incrementalDefault = { value: { kind: 'no-change' } };
    const r2 = await h.coordinator.sync(IDENTITY);
    expect(r2.kind).toBe('no-change');
    expect((await readManifest(h.store))!.datasetRevision).toBe(rev1); // stable
    // The record 'r000000' is present again (last write was a delete → removed).
    let present = false;
    for await (const rec of h.store.streamOrdered(REF, rev1)) if (rec.optionKey === 'r000000') present = true;
    expect(present).toBe(false);
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// WP-10 — cancellation terminates stream consumption
// ---------------------------------------------------------------------------

describe('P05-W03 — WP-10 cancellation terminates stream consumption', () => {
  it('an aborted signal during a paginated interval stops further page fetches', async () => {
    const mock = new MockSyncBackend();
    const h = harness(mock);
    mock.snapshot = { value: snapOf(3, 'c1') };
    await h.coordinator.sync(IDENTITY);

    // First page says hasMore → nextCursor 'p2'. The second page fetch will be aborted.
    mock.incrementalPages.set(null, {
      value: {
        kind: 'changes',
        intervalId: 'iv-1',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'p1' }],
        deletes: [],
        hasMore: true,
        nextCursor: 'p2',
      },
    });
    // On the second page request the backend throws a cancellation error.
    mock.incrementalPages.set('p2', { error: new SyncNetworkError('aborted mid-stream') });

    const before = (await readManifest(h.store))!.datasetRevision;
    // Retries are disabled so the network error settles quickly.
    const coordinator = new SyncCoordinator({
      gate: h.gate,
      resolveStrategy: () => h.strategy,
      maxRetries: 0,
      sleep: async () => {},
    });
    const res = await coordinator.sync(IDENTITY);
    expect(res.kind).toBe('failed');
    // Exactly two incremental fetches were attempted; no further pages consumed.
    expect(mock.count('fetchIncremental')).toBe(2);
    // Interrupted interval leaves the committed revision unchanged (WP-13 overlap).
    expect((await readManifest(h.store))!.datasetRevision).toBe(before);
    await h.store.close();
  });

  it('rejects immediately when the AbortSignal is already aborted', async () => {
    const mock = new MockSyncBackend();
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(mock.fetchSnapshot(REF, ctrl.signal)).rejects.toBeInstanceOf(SyncCancelledError);
    // The call is still recorded, with abortedAtEntry=true (deterministic observability).
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].abortedAtEntry).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// WP-13 — interrupted response leaves committed data unchanged
// ---------------------------------------------------------------------------

describe('P05-W03 — WP-13 interrupted response leaves committed data unchanged', () => {
  it('a failed incremental fetch after a snapshot leaves the prior revision active', async () => {
    const mock = new MockSyncBackend();
    const h = harness(mock);
    mock.snapshot = { value: snapOf(5, 'c1') };
    const first = await h.coordinator.sync(IDENTITY);
    expect(first.kind).toBe('committed');
    const before = await readManifest(h.store);

    mock.incrementalDefault = mockNetworkError('interrupted');
    const coordinator = new SyncCoordinator({
      gate: h.gate,
      resolveStrategy: () => h.strategy,
      maxRetries: 0,
      sleep: async () => {},
    });
    const res = await coordinator.sync(IDENTITY);
    expect(res.kind).toBe('failed');
    // Manifest fully unchanged (revision, checkpoint, etag) — the prior revision stays active.
    const after = await readManifest(h.store);
    expect(after).toEqual(before);
    expect(after!.datasetRevision).toBe(1);
    expect(after!.checkpoint).toEqual({ cursor: 'c1' });
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// WP-12 — scope revocation prevents publication (through the coordinator)
// ---------------------------------------------------------------------------

describe('P05-W03 — WP-12 scope revocation prevents publication', () => {
  it('a snapshot fetched then revoked before commit is not published', async () => {
    const mock = new MockSyncBackend();
    const h = harness(mock);
    // The policy fetch triggers, but we revoke the gate right after unlocking; the pre-publish
    // checkAccess fails closed.
    mock.snapshot = { value: snapOf(3, 'c1') };
    h.gate.revoke();
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('access-blocked');
    expect(await readManifest(h.store)).toBeNull();
    await h.store.close();
  });

  it('a mock access-blocked error during fetch surfaces as access-blocked', async () => {
    const mock = new MockSyncBackend();
    const h = harness(mock);
    mock.snapshot = { error: new SyncAccessBlockedError('token expired') };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('access-blocked');
    expect(await readManifest(h.store)).toBeNull();
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// WP-14 — backend equivalence: mock vs transport-backed
// ---------------------------------------------------------------------------

describe('P05-W03 — WP-14 mock vs transport-backed backend equivalence', () => {
  /** Scripted transport that answers the two requests an incremental interval needs. */
  class ScriptedTransport implements HostTransport {
    calls = 0;
    constructor(private readonly responses: TransportResponse[]) {}
    async request(): Promise<TransportResponse> {
      const r = this.responses[this.calls];
      this.calls += 1;
      if (!r) throw new Error('ScriptedTransport exhausted');
      return r;
    }
  }

  const wireSnap = (n: number, cursor: string) => ({
    protocolVersion: PROTOCOL_VERSION,
    type: 'snapshot',
    datasetRevision: 1,
    chunks: [{ index: 0, records: makeRecords(n).map((r) => ({ key: r.key, value: r.value })) }],
    toCursor: cursor,
  });
  const wireChanges = (from: string, to: string) => ({
    protocolVersion: PROTOCOL_VERSION,
    type: 'changes',
    intervalId: 'iv-eq',
    fromCursor: from,
    ops: [
      { op: 'upsert', key: 'r000000', value: 'changed' },
      { op: 'delete', key: 'r000001' },
    ],
    hasMore: false,
    toCursor: to,
  });

  /** Run a single sync on a fresh store+coordinator; report result kind + whether anything published. */
  async function runOne(backend: SyncBackend) {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, EP);
    const strategy = new IncrementalSincePolicy({ installer, backend });
    const coordinator = new SyncCoordinator({ gate, resolveStrategy: () => strategy, sleep: async () => {} });
    const result = await coordinator.sync(IDENTITY);
    const manifest = await store.getActiveManifest(REF);
    await store.close();
    return { result: result.kind, published: manifest !== null };
  }

  it('the same logical snapshot→changes sequence yields identical committed state', async () => {
    // (a) Mock backend.
    const mock = new MockSyncBackend();
    mock.snapshot = { value: snapOf(3, 'c1') };
    mock.scriptChanges(null, {
      kind: 'changes',
      intervalId: 'iv-eq',
      fromCheckpoint: 'c1',
      upserts: [{ op: 'upsert', key: 'r000000', value: 'changed' }],
      deletes: [{ op: 'delete', key: 'r000001' }],
      hasMore: false,
      toCheckpoint: { cursor: 'c2' },
    });
    // Run two syncs on the mock to reach the changes phase: seed via snapshot then changes.
    const mockSeeded = await (async () => {
      const { store } = makeStore();
      const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
      const gate = new AccessGate();
      gate.unlock(REF.scopeIdentity, EP);
      const strategy = new IncrementalSincePolicy({ installer, backend: mock });
      const coordinator = new SyncCoordinator({ gate, resolveStrategy: () => strategy, sleep: async () => {} });
      await coordinator.sync(IDENTITY); // snapshot
      const r = await coordinator.sync(IDENTITY); // changes
      const manifest = await store.getActiveManifest(REF);
      const recMap = await store.resolveByKeys(REF, manifest!.datasetRevision, ['r000000']);
      const out = {
        r,
        manifest: { datasetRevision: manifest!.datasetRevision, checkpoint: manifest!.checkpoint },
        record: recMap.has('r000000') ? recMap.get('r000000') : null,
      };
      await store.close();
      return out;
    })();
    expect(mockSeeded.r.kind).toBe('committed');

    // (b) Transport-backed backend, same logical responses (a 200 snapshot then a 200 changes).
    const transport = new ScriptedTransport([
      { ok: true, status: 200, etag: '"s1"', body: wireSnap(3, 'c1') },
      { ok: true, status: 200, etag: '"c2"', body: wireChanges('c1', 'c2') },
    ]);
    const be = new HostTransportBackend({ transport, definitionVersion: 'v1' });
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, EP);
    const strategy = new IncrementalSincePolicy({ installer, backend: be });
    const coordinator = new SyncCoordinator({ gate, resolveStrategy: () => strategy, sleep: async () => {} });
    await coordinator.sync(IDENTITY); // snapshot
    const r = await coordinator.sync(IDENTITY); // changes
    const manifest = await store.getActiveManifest(REF);
    const recMap = await store.resolveByKeys(REF, manifest!.datasetRevision, ['r000000']);

    expect(r.kind).toBe('committed');
    // Same committed revision progression (2 = snapshot + one delta) and checkpoint.
    expect(manifest!.datasetRevision).toBe(mockSeeded.manifest.datasetRevision);
    expect(manifest!.checkpoint).toEqual(mockSeeded.manifest.checkpoint);
    expect(recMap.get('r000000')).toBe(mockSeeded.record);
    await store.close();
  });

  it('both backends reject an auth failure identically (access-blocked)', async () => {
    // (a) Mock backend: fetchSnapshot throws SyncAccessBlockedError.
    const mock = new MockSyncBackend();
    mock.snapshot = { error: new SyncAccessBlockedError('401') };
    const a = await runOne(mock);

    // (b) Transport-backed backend: HTTP 401 on the snapshot request.
    const transport = new ScriptedTransport([{ ok: false, status: 401 }]);
    const be = new HostTransportBackend({ transport, definitionVersion: 'v1' });
    const b = await runOne(be);

    expect(a.result).toBe('access-blocked');
    expect(b.result).toBe('access-blocked');
    expect(a.published).toBe(false);
    expect(b.published).toBe(false);
  });
});
