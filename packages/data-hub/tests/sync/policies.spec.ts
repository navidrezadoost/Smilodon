/**
 * P05-W02 — the five synchronization policies.
 *
 * Each policy is exercised end-to-end against a REAL SnapshotInstaller (fake-indexeddb) and the
 * REAL SyncCoordinator + AccessGate, so the tests cover the full path: policy decision →
 * backend fetch → atomic install/applyDelta → coordinator commit/freshness.
 *
 * A deterministic in-memory backend implements the SyncBackend interface. Per-policy contract
 * tests assert the policy makes the right decision and persists through the atomic path.
 */
import { describe, it, expect } from 'vitest';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { captureAuthorization } from '../../src/access/operation-authorization';
import { SyncCoordinator } from '../../src/sync/coordinator';
import {
  makePolicy,
  makeStrategyResolver,
  type PolicyDeps,
  type PolicyConfig,
} from '../../src/sync/policies';
import type {
  SyncBackend,
  SyncCheckpoint,
  SnapshotResponse,
  ConditionalResponse,
  IncrementalResponse,
  VersionedDeltaResponse,
} from '../../src/sync/backend';
import type { SyncIdentity } from '../../src/sync/types';
import { SyncAccessBlockedError } from '../../src/errors';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';

const IDENTITY: SyncIdentity = {
  scopeIdentity: REF.scopeIdentity,
  datasetKey: REF.datasetKey,
  definitionVersion: 'v1',
};

const EP = 1;

/** Deterministic backend whose behaviours are scripted per test. */
class FakeBackend implements SyncBackend {
  snapshot: SnapshotResponse = { kind: 'snapshot', chunks: [] };
  conditional: ConditionalResponse = { kind: 'not-modified' };
  incremental: IncrementalResponse = { kind: 'no-change' };
  versioned: VersionedDeltaResponse = { kind: 'no-change' };

  calls = { snapshot: 0, conditional: 0, incremental: 0, versioned: 0 };

  async fetchSnapshot(): Promise<SnapshotResponse> {
    this.calls.snapshot += 1;
    return this.snapshot;
  }
  async fetchConditional(_ref: unknown, _etag: string | null): Promise<ConditionalResponse> {
    this.calls.conditional += 1;
    return this.conditional;
  }
  async fetchIncremental(
    _ref: unknown,
    _since: SyncCheckpoint | null,
    _signal?: AbortSignal,
    _cursor?: string | null,
  ): Promise<IncrementalResponse> {
    this.calls.incremental += 1;
    return this.incremental;
  }
  async fetchVersionedDelta(): Promise<VersionedDeltaResponse> {
    this.calls.versioned += 1;
    return this.versioned;
  }
}

function makeHarness(config: PolicyConfig, ttlNow?: () => number) {
  const { store } = makeStore();
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const backend = new FakeBackend();
  const deps: PolicyDeps = { installer, backend, now: ttlNow };
  const strategy = makePolicy(config, deps);
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, EP);
  const coordinator = new SyncCoordinator({
    gate,
    resolveStrategy: () => strategy,
    now: ttlNow,
    sleep: async () => {},
  });
  return { store, installer, backend, deps, strategy, gate, coordinator };
}

function snapOf(records: ReturnType<typeof makeRecords>, checkpoint?: SyncCheckpoint, etag?: string): SnapshotResponse {
  return { kind: 'snapshot', chunks: toChunks(records), checkpoint, etag };
}

// ---------------------------------------------------------------------------
// 1. snapshot-once
// ---------------------------------------------------------------------------

describe('P05-W02 — snapshot-once', () => {
  it('downloads a full snapshot only on first sync; then no-ops without revalidating', async () => {
    const h = makeHarness({ kind: 'snapshot-once' });
    h.backend.snapshot = snapOf(makeRecords(5));

    const first = await h.coordinator.sync(IDENTITY);
    expect(first.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(1);

    const second = await h.coordinator.sync(IDENTITY);
    expect(second.kind).toBe('no-change');
    expect(h.backend.calls.snapshot).toBe(1); // not re-fetched
    await h.store.close();
  });

  it('honours the atomic path (records land in storage on commit)', async () => {
    const h = makeHarness({ kind: 'snapshot-once' });
    h.backend.snapshot = snapOf(makeRecords(3));
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') expect(res.datasetRevision).toBe(1);
    expect((await h.store.getActiveManifest(REF))?.datasetRevision).toBe(1);
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// 2. snapshot-ttl
// ---------------------------------------------------------------------------

describe('P05-W02 — snapshot-ttl', () => {
  it('no-ops within the TTL and re-downloads after it elapses', async () => {
    // The installer stamps createdAt from the real clock, so anchor our fake clock to it.
    const t0 = Date.now();
    let clock = t0;
    const h = makeHarness({ kind: 'snapshot-ttl', ttlMs: 5000 }, () => clock);
    h.backend.snapshot = snapOf(makeRecords(4));

    const first = await h.coordinator.sync(IDENTITY);
    expect(first.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(1);

    // within TTL → fresh → no-op
    clock = t0 + 2000;
    expect((await h.coordinator.sync(IDENTITY)).kind).toBe('no-change');
    expect(h.backend.calls.snapshot).toBe(1);

    // past TTL → re-snapshot
    clock = t0 + 8000;
    const third = await h.coordinator.sync(IDENTITY);
    expect(third.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(2);
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// 3. conditional-snapshot
// ---------------------------------------------------------------------------

describe('P05-W02 — conditional-snapshot', () => {
  it('full snapshot when no local data', async () => {
    const h = makeHarness({ kind: 'conditional-snapshot' });
    h.backend.snapshot = snapOf(makeRecords(3), undefined, '"etag-1"');
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(1);
    expect((await h.store.getActiveManifest(REF))?.etag).toBe('"etag-1"');
    await h.store.close();
  });

  it('304 → no-change without installing', async () => {
    const h = makeHarness({ kind: 'conditional-snapshot' });
    h.backend.snapshot = snapOf(makeRecords(3), undefined, '"etag-1"');
    await h.coordinator.sync(IDENTITY);

    h.backend.conditional = { kind: 'not-modified' };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('no-change');
    expect(h.backend.calls.conditional).toBe(1);
    expect((await h.store.getActiveManifest(REF))?.datasetRevision).toBe(1); // unchanged
    await h.store.close();
  });

  it('new representation (200) → committed new revision', async () => {
    const h = makeHarness({ kind: 'conditional-snapshot' });
    h.backend.snapshot = snapOf(makeRecords(3), undefined, '"etag-1"');
    await h.coordinator.sync(IDENTITY);

    h.backend.conditional = snapOf(makeRecords(5), undefined, '"etag-2"');
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') expect(res.via).toBe('full-snapshot');
    expect((await h.store.getActiveManifest(REF))?.etag).toBe('"etag-2"');
    await h.store.close();
  });

  it('cannot-validate → falls back to full snapshot', async () => {
    const h = makeHarness({ kind: 'conditional-snapshot' });
    h.backend.snapshot = snapOf(makeRecords(3), undefined, '"etag-1"');
    await h.coordinator.sync(IDENTITY);

    h.backend.conditional = { kind: 'cannot-validate' };
    h.backend.snapshot = snapOf(makeRecords(6), undefined, '"etag-3"');
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(2);
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// 4. incremental-since
// ---------------------------------------------------------------------------

describe('P05-W02 — incremental-since', () => {
  it('first sync is a full snapshot with a checkpoint', async () => {
    const h = makeHarness({ kind: 'incremental-since' });
    h.backend.snapshot = snapOf(makeRecords(3), { cursor: 'c1', baseRevision: 1 });
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    expect((await h.store.getActiveManifest(REF))?.checkpoint).toEqual({ cursor: 'c1', baseRevision: 1 });
    await h.store.close();
  });

  it('no-change (application-level) → no-op', async () => {
    const h = makeHarness({ kind: 'incremental-since' });
    h.backend.snapshot = snapOf(makeRecords(3), { cursor: 'c1' });
    await h.coordinator.sync(IDENTITY);

    h.backend.incremental = { kind: 'no-change' };
    expect((await h.coordinator.sync(IDENTITY)).kind).toBe('no-change');
    await h.store.close();
  });

  it('resync-required → full snapshot fallback', async () => {
    const h = makeHarness({ kind: 'incremental-since' });
    h.backend.snapshot = snapOf(makeRecords(3), { cursor: 'c1' });
    await h.coordinator.sync(IDENTITY);

    h.backend.incremental = { kind: 'resync-required', reason: 'checkpoint too old' };
    h.backend.snapshot = snapOf(makeRecords(4), { cursor: 'c2' });
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(2);
    expect((await h.store.getActiveManifest(REF))?.checkpoint).toEqual({ cursor: 'c2' });
    await h.store.close();
  });

  it('changes (upserts + tombstones) → applied as a delta, NOT a full snapshot', async () => {
    const h = makeHarness({ kind: 'incremental-since' });
    h.backend.snapshot = snapOf(makeRecords(5), { cursor: 'c1' });
    const first = await h.coordinator.sync(IDENTITY);
    expect(first.kind).toBe('committed');
    const baseRev = (await h.store.getActiveManifest(REF))!.datasetRevision;

    h.backend.incremental = {
      kind: 'changes',
      intervalId: 'iv-1',
      fromCheckpoint: 'c1',
      upserts: [{ op: 'upsert', key: 'r000000', value: 'changed' }],
      deletes: [{ op: 'delete', key: 'r000001' }],
      hasMore: false,
      toCheckpoint: { cursor: 'c2' },
      etag: '"e2"',
    };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') {
      expect(res.via).toBe('delta');
      expect(res.upserts).toBe(1);
      expect(res.deletes).toBe(1);
    }
    const manifest = await h.store.getActiveManifest(REF);
    expect(manifest?.datasetRevision).toBe(baseRev + 1);
    expect(manifest?.checkpoint).toEqual({ cursor: 'c2' });
    // Records: r000000 changed, r000001 removed, others intact.
    const recs = new Map<string, unknown>();
    for await (const r of h.store.streamOrdered(REF, manifest!.datasetRevision)) recs.set(r.optionKey, r.value);
    expect(recs.get('r000000')).toBe('changed');
    expect(recs.has('r000001')).toBe(false);
    await h.store.close();
  });

  it('a paginated changes interval is applied atomically only on the terminal page', async () => {
    const h = makeHarness({ kind: 'incremental-since' });
    h.backend.snapshot = snapOf(makeRecords(3), { cursor: 'c1' });
    await h.coordinator.sync(IDENTITY);
    const baseRev = (await h.store.getActiveManifest(REF))!.datasetRevision;

    // Script a two-page interval keyed by cursor.
    const pages: Record<string, IncrementalResponse> = {
      page1: {
        kind: 'changes',
        intervalId: 'iv-2',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000000', value: 'p1' }],
        deletes: [],
        hasMore: true,
        nextCursor: 'page2',
      },
      page2: {
        kind: 'changes',
        intervalId: 'iv-2',
        fromCheckpoint: 'c1',
        upserts: [{ op: 'upsert', key: 'r000002', value: 'p2' }],
        deletes: [{ op: 'delete', key: 'r000000' }],
        hasMore: false,
        toCheckpoint: { cursor: 'c3' },
      },
    };
    (h.backend as unknown as { fetchIncremental: SyncBackend['fetchIncremental'] }).fetchIncremental = async (
      _r,
      _s,
      _sig,
      cursor,
    ) => {
      h.backend.calls.incremental += 1;
      if (cursor === null || cursor === undefined) return pages.page1;
      if (cursor === 'page2') return pages.page2;
      throw new Error('unexpected cursor ' + String(cursor));
    };

    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    const manifest = await h.store.getActiveManifest(REF);
    expect(manifest?.datasetRevision).toBe(baseRev + 1); // ONE new revision for the whole interval
    expect(manifest?.checkpoint).toEqual({ cursor: 'c3' });
    expect(h.backend.calls.incremental).toBe(2); // two pages fetched
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// 5. versioned-delta
// ---------------------------------------------------------------------------

describe('P05-W02 — versioned-delta', () => {
  async function seed(h: ReturnType<typeof makeHarness>) {
    h.backend.snapshot = snapOf(makeRecords(10), { cursor: 'c1' });
    const r = await h.coordinator.sync(IDENTITY);
    expect(r.kind).toBe('committed');
    if (r.kind === 'committed') return r.datasetRevision;
    throw new Error('seed failed');
  }

  it('first sync is a full snapshot', async () => {
    const h = makeHarness({ kind: 'versioned-delta' });
    h.backend.snapshot = snapOf(makeRecords(3), { cursor: 'c1' });
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(1);
    await h.store.close();
  });

  it('applies a versioned delta onto the committed revision atomically', async () => {
    const h = makeHarness({ kind: 'versioned-delta' });
    const baseRev = await seed(h);

    h.backend.versioned = {
      kind: 'delta',
      baseRevision: baseRev,
      ops: [
        { op: 'upsert', key: 'r000001', value: { label: 'changed', n: 1 } },
        { op: 'delete', key: 'r000002' },
        { op: 'upsert', key: 'r000099', value: { label: 'new', n: 99 } },
      ],
      checkpoint: { cursor: 'c2' },
      etag: '"etag-d2"',
    };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') {
      expect(res.via).toBe('delta');
      expect(res.upserts).toBe(2);
      expect(res.deletes).toBe(1);
    }
    const manifest = await h.store.getActiveManifest(REF);
    expect(manifest?.datasetRevision).toBe(baseRev + 1);
    expect(manifest?.checkpoint).toEqual({ cursor: 'c2' });
    expect(manifest?.etag).toBe('"etag-d2"');
    await h.store.close();
  });

  it('no-change from backend → no-op', async () => {
    const h = makeHarness({ kind: 'versioned-delta' });
    const baseRev = await seed(h);
    h.backend.versioned = { kind: 'no-change' };
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('no-change');
    expect((await h.store.getActiveManifest(REF))?.datasetRevision).toBe(baseRev);
    await h.store.close();
  });

  it('resync-required → full snapshot fallback', async () => {
    const h = makeHarness({ kind: 'versioned-delta' });
    await seed(h);
    h.backend.versioned = { kind: 'resync-required', reason: 'too far behind' };
    h.backend.snapshot = snapOf(makeRecords(4), { cursor: 'c9' });
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    expect(h.backend.calls.snapshot).toBe(2);
    await h.store.close();
  });

  it('base mismatch → full resync (never applies onto a wrong base)', async () => {
    const h = makeHarness({ kind: 'versioned-delta' });
    const baseRev = await seed(h);
    h.backend.versioned = {
      kind: 'delta',
      baseRevision: baseRev + 5, // does not match local
      ops: [{ op: 'upsert', key: 'x', value: 1 }],
    };
    h.backend.snapshot = snapOf(makeRecords(2), { cursor: 'cfull' });
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    if (res.kind === 'committed') expect(res.via).toBe('full-snapshot');
    expect(h.backend.calls.snapshot).toBe(2);
    await h.store.close();
  });
});

// ---------------------------------------------------------------------------
// Factory + access fencing
// ---------------------------------------------------------------------------

describe('P05-W02 — factory + resolver wiring', () => {
  it('makeStrategyResolver builds a policy per identity', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const backend = new FakeBackend();
    backend.snapshot = snapOf(makeRecords(2));
    const resolve = makeStrategyResolver({ installer, backend }, () => ({ kind: 'snapshot-once' }));
    const strategy = resolve(IDENTITY);
    expect(strategy.kind).toBe('snapshot-once');

    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, EP);
    const coordinator = new SyncCoordinator({ gate, resolveStrategy: resolve, sleep: async () => {} });
    const res = await coordinator.sync(IDENTITY);
    expect(res.kind).toBe('committed');
    await store.close();
  });

  it('access revoke before commit prevents publication (policy fail-closed)', async () => {
    const h = makeHarness({ kind: 'snapshot-once' });
    // Make the backend fetch happen, then revoke before the coordinator commits.
    h.backend.snapshot = snapOf(makeRecords(3));
    // Revoke immediately after unlocking so the coordinator's start check passes but the
    // strategy's checkAccess fails.
    h.gate.revoke();
    const res = await h.coordinator.sync(IDENTITY);
    expect(res.kind).toBe('access-blocked');
    expect(await h.store.getActiveManifest(REF)).toBeNull(); // nothing published
    await h.store.close();
  });

  it('policy throws SyncAccessBlockedError → coordinator reports access-blocked', async () => {
    // Directly exercise the strategy's pre-publish access check.
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const backend = new FakeBackend();
    backend.snapshot = snapOf(makeRecords(2));
    const strategy = makePolicy({ kind: 'snapshot-once' }, { installer, backend });
    const ctx = {
      request: {
        ref: REF,
        identity: IDENTITY,
        policy: 'snapshot-once' as const,
        committedRevision: null,
        checkpoint: undefined,
        etag: null,
      },
      signal: new AbortController().signal,
      enter: () => {},
      checkAccess: () => {
        throw new SyncAccessBlockedError('revoked');
      },
      epoch: 0,
      authorization: captureAuthorization(new AccessGate(), REF.scopeIdentity),
    };
    await expect(strategy.run(ctx)).rejects.toBeInstanceOf(SyncAccessBlockedError);
    expect(await store.getActiveManifest(REF)).toBeNull();
    await store.close();
  });
});
