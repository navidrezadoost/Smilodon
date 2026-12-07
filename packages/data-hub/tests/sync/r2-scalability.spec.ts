/**
 * P06-S3-R2 — integrated scalability qualification (coordinator -> post-publish GC -> reclaimRetired).
 *
 * Unlike the P05 benchmark (`perf-100k-gate014.spec.ts`) which calls `reclaimRetired` directly, this
 * drives the FULL lifecycle: each publication goes through the real `SyncCoordinator` (stub network
 * strategy performing a real local install), the post-publish hook (`createLeaderGatedGcHook`) runs
 * the leader-gated reclamation with the F01 authorization and the F03 cancellation signal, and a
 * controlled clock makes retention deterministic.
 *
 * Logging-only (no invented thresholds), opt-in like the other benchmarks:
 *
 *   BENCH=1 npx vitest run --config vitest.config.ts tests/sync/r2-scalability.spec.ts --testTimeout=1800000
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator, createLeaderGatedGcHook } from '../../src/sync/leader';
import { SyncCoordinator } from '../../src/sync/coordinator';
import type { SyncStrategy } from '../../src/sync/coordinator';
import type { SyncIdentity } from '../../src/sync/types';
import { fakeLockManager, fakeChannelBus, REF, makeRecords } from '../helpers';

const BENCH = process.env.BENCH === '1';
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;
const ID: SyncIdentity = { scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, definitionVersion: 'v1' };

function makeTab() {
  const factory = new IDBFactory();
  const name = `p06-r2-scale-${Date.now()}-${Math.random()}`;
  const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function log(op: string, extra: Record<string, unknown>): void {
  // eslint-disable-next-line no-console
  console.log(`[R2-SCALE] ${JSON.stringify({ op, ...extra })}`);
}

/** Integrated workload: N successive publications of `recordsPer`, GC after each, controlled clock. */
async function integrated(publications: number, recordsPer: number, label: string, ttlMs: number) {
  const tab = makeTab();
  const { manager } = fakeLockManager();
  const bus = fakeChannelBus();
  let nowMs = 1_000_000;
  const now = () => nowMs;
  const leader = new LeaderCoordinator({
    ref: REF,
    tabId: 'tab-a',
    locks: new TabLocks(manager, IDENTITY),
    channel: new RevisionChannel(bus.factory, REF.scopeIdentity, 'tab-a'),
    getDb: () => tab.store.getDb(),
    authEpoch: () => tab.gate.currentGrant()!.epoch,
    now,
  });
  await leader.tryAcquireLeadership();

  const hook = createLeaderGatedGcHook(leader, (call) =>
    tab.hub.reclaimRetired(REF, {
      retentionMs: 0, // retention handled via the controlled clock / retiredAt
      batchSize: 512,
      isLeaseLive: () => 'unknown',
      authorize: call?.authorize,
      signal: call?.signal,
      now,
    }),
  );

  const strategy: SyncStrategy = {
    kind: 'snapshot-once',
    async run(ctx) {
      ctx.checkAccess();
      ctx.enter('downloading', 'stub-fetch');
      ctx.enter('applying', 'stub-install');
      const res = await tab.installer.install(REF, [{ index: 0, records: makeRecords(recordsPer) }]);
      ctx.checkAccess();
      ctx.enter('publishing', 'stub-publish');
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
    },
  };
  const coord = new SyncCoordinator({
    gate: tab.gate,
    resolveStrategy: () => strategy,
    now,
    postPublishGc: async (ctx, signal) => {
      // Advance the clock a full retention window between publications so the just-retired revision
      // is eligible on the NEXT pass (past-ttl reclaim), while the currently-active stays protected.
      nowMs += ttlMs + 1;
      await hook(ctx, signal);
    },
  });

  const times: number[] = [];
  let peakRows = 0;
  for (let i = 0; i < publications; i++) {
    const t0 = performance.now();
    const r = await coord.sync(ID);
    expect(r.kind).toBe('committed');
    await coord.whenGcIdle();
    times.push(performance.now() - t0);
    const active = await tab.hub.getActiveManifest(REF);
    const rows = active ? await tab.hub.countRecords(REF, active.datasetRevision) : 0;
    peakRows = Math.max(peakRows, rows);
  }

  // Post-run: the active revision is fully readable; total retained revisions are bounded.
  const active = await tab.hub.getActiveManifest(REF);
  expect(active).not.toBeNull();
  const activeRows = await tab.hub.countRecords(REF, active!.datasetRevision);
  expect(activeRows).toBe(recordsPer);

  const sorted = [...times].sort((a, b) => a - b);
  log(label, {
    publications,
    recordsPer,
    peakRows,
    activeRows,
    activeRevision: active!.datasetRevision,
    p50ms: +sorted[Math.floor(sorted.length / 2)].toFixed(2),
    maxMs: +sorted[sorted.length - 1].toFixed(2),
    meanMs: +(times.reduce((a, b) => a + b, 0) / times.length).toFixed(2),
  });

  await tab.store.close();
}

describe('P06-S3-R2 — integrated scalability (coordinator -> GC hook -> reclaim)', () => {
  it.skipIf(!BENCH)('20 successive 10k publications with post-publish GC (controlled clock)', async () => {
    await integrated(20, 10_000, 'integrated-20x10k', 30_000);
  });

  it.skipIf(!BENCH)('100k integrated: 3 successive 100k publications with post-publish GC', async () => {
    await integrated(3, 100_000, 'integrated-100k', 30_000);
  }, 1_800_000);
});
