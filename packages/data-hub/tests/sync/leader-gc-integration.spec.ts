/**
 * P06-S3 — S4/S5: leader-gated GC integrated into the post-publish sync lifecycle (I-01..I-09).
 *
 * These tests exercise the REAL publication path (`SnapshotInstaller.install`, via `ScopedHub`)
 * driving the REAL `SyncCoordinator` post-publish hook -> `runLeaderGc` -> `reclaimRetired`. Only
 * the *network strategy* is a stub (it performs the real local install synchronously, mimicking a
 * full-snapshot commit). GC is therefore proven through the genuine publication boundary, never by
 * calling `reclaimRetired` directly.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator, createLeaderGatedGcHook, type PostPublishGcOutcome } from '../../src/sync/leader';
import { SyncCoordinator } from '../../src/sync/coordinator';
import type { SyncStrategy } from '../../src/sync/coordinator';
import type { SyncIdentity } from '../../src/sync/types';
import { fakeLockManager, fakeChannelBus, REF, makeRecords, asCommitted } from '../helpers';

const ID: SyncIdentity = { scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, definitionVersion: 'v1' };
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}

function makeTab(name = `p06-s3-s4-${Date.now()}-${Math.random()}`, factory = new IDBFactory()): Tab {
  const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function makeLeader(tab: Tab, tabId: string, manager = fakeLockManager().manager, factory = fakeChannelBus().factory) {
  return new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(manager, IDENTITY),
    channel: new RevisionChannel(factory, REF.scopeIdentity, tabId),
    getDb: () => tab.store.getDb(),
    authEpoch: () => tab.gate.currentGrant()?.epoch ?? 0,
    now: () => 0,
  });
}

/**
 * A strategy that performs a REAL local install of `records` (a full-snapshot commit) via the tab's
 * installer and reports the ACTUAL published revision as `committed`. `beforeCommit` runs between the
 * install and the access re-check (to simulate access loss/failure at the boundary).
 */
function revStrategy(
  tab: Tab,
  records: () => ReturnType<typeof makeRecords>,
  beforeCommit?: () => void,
): { strategy: SyncStrategy; last: { rev: number | null } } {
  const last: { rev: number | null } = { rev: null };
  const strategy: SyncStrategy = {
    kind: 'snapshot-once',
    async run(ctx) {
      ctx.checkAccess();
      ctx.enter('downloading', 'stub-fetch');
      ctx.enter('applying', 'stub-install');
      const res = await tab.installer.install(REF, [{ index: 0, records: records() }]);
      beforeCommit?.();
      ctx.checkAccess();
      ctx.enter('publishing', 'stub-publish');
      last.rev = res.datasetRevision;
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
    },
  };
  return { strategy, last };
}

function makeCoordinator(tab: Tab, strategy: SyncStrategy, extra: Partial<ConstructorParameters<typeof SyncCoordinator>[0]> = {}) {
  return new SyncCoordinator({
    gate: tab.gate,
    resolveStrategy: () => strategy,
    now: () => 1000,
    ...extra,
  });
}

/** A leader-gated GC hook wired to a real tab (post-publish integration). */
function gcHook(tab: Tab, leader: LeaderCoordinator, outcomes: PostPublishGcOutcome[], retentionMs = 0) {
  return createLeaderGatedGcHook(
    leader,
    () => tab.hub.reclaimRetired(REF, { retentionMs, isLeaseLive: () => 'unknown' }),
    (o) => outcomes.push(o),
  );
}

describe('P06-S3 — post-publish GC integration (I-01..I-09)', () => {
  it('I-01: successful publication schedules exactly one leader-gated GC pass that reclaims the retired revision', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    // First publication → nothing retired yet.
    const { strategy } = revStrategy(tab, () => makeRecords(10));
    const coord = makeCoordinator(tab, strategy, { postPublishGc: gcHook(tab, leader, outcomes) });
    const r1 = await coord.sync(ID);
    expect(r1.kind).toBe('committed');
    await coord.whenGcIdle();

    // Second publication retires r1; post-publish GC (retentionMs=0) reclaims r1.
    const { strategy: strat2 } = revStrategy(tab, () => makeRecords(10));
    const coord2 = makeCoordinator(tab, strat2, { postPublishGc: gcHook(tab, leader, outcomes) });
    const r2 = await coord2.sync(ID);
    expect(r2.kind).toBe('committed');
    await coord2.whenGcIdle();

    const done = outcomes.at(-1)!;
    expect(done.attempted).toBe(true);
    expect(done.completed).toBe(true);
    expect(done.reclaimed).toBe(true);
    expect(done.outcome).toBe('ran');
    expect(done.status).toBe('complete');
    expect(done.stats.reclaimedRevisions).toBe(1);
    const manifests = await tab.store.listManifests(REF);
    const live = await tab.store.getActiveManifest(REF);
    expect(live!.datasetRevision).toBe(asCommitted(r2).datasetRevision);
    // r1 (the retired revision) is gone; only the active remains.
    expect(manifests.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(false);
    await tab.store.close();
  });

  it('I-02: failed publication does NOT schedule a GC pass', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];
    let called = 0;

    const failing: SyncStrategy = {
      kind: 'snapshot-once',
      async run() {
        throw new Error('network down');
      },
    };
    const coord = makeCoordinator(tab, failing, {
      postPublishGc: async () => {
        called += 1;
      },
      onPostPublishGc: () =>
        outcomes.push({
          attempted: false,
          completed: false,
          reclaimed: false,
          outcome: 'not-leader',
          status: 'not-leader',
          stats: { reclaimedRevisions: 0, deletedRecordRows: 0, deletedNavRows: 0, deferred: 0, interruptedRevisions: 0 },
        }),
    });
    const r = await coord.sync(ID);
    expect(r.kind).toBe('failed');
    await coord.whenGcIdle();
    expect(called).toBe(0);
    await tab.store.close();
  });

  it('I-03: aborted/cancelled sync does NOT schedule a GC pass', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    let called = 0;
    const controller = new AbortController();
    const slow: SyncStrategy = {
      kind: 'snapshot-once',
      async run(ctx) {
        // Abort mid-attempt WITHOUT entering a sub-state, so the coordinator settles cleanly as
        // cancelled (a committed result is never produced → no GC scheduled).
        controller.abort();
        ctx.checkAccess(); // throws SyncCancelledError because the signal is aborted
        return { kind: 'committed', via: 'full-snapshot', datasetRevision: 1 };
      },
    };
    const coord = makeCoordinator(tab, slow, { postPublishGc: async () => void (called += 1) });
    const r = await coord.sync(ID, { signal: controller.signal });
    expect(r.kind).toBe('failed');
    await coord.whenGcIdle();
    expect(called).toBe(0);
    await tab.store.close();
  });

  it('I-04: `no-change` result does NOT schedule a GC pass (only a durable commit does)', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    let called = 0;
    const noChange: SyncStrategy = {
      kind: 'conditional-snapshot',
      async run() {
        return { kind: 'no-change', datasetRevision: 5 };
      },
    };
    const coord = makeCoordinator(tab, noChange, { postPublishGc: async () => void (called += 1) });
    const r = await coord.sync(ID);
    expect(r.kind).toBe('no-change');
    await coord.whenGcIdle();
    expect(called).toBe(0);
    await tab.store.close();
  });

  it('I-05: a non-leader (follower) publication does NOT reclaim (outcome not-leader)', async () => {
    const tab = makeTab();
    const bus = fakeChannelBus();
    // BOTH tabs share ONE lock manager (same "browser"): the holder keeps the `sm:leader` Web Lock
    // for the whole term, so the follower's ifAvailable probe conflicts. (Each tab's leader also has
    // its own manager in production, but locks are per-browser; the fake models one browser here.)
    const sharedMgr = fakeLockManager().manager;
    const other = makeLeader(tab, 'tab-other', sharedMgr, bus.factory);
    expect(await other.tryAcquireLeadership()).not.toBeNull();
    // Keep the lock held for the following term.
    let releaseLeader!: () => void;
    void sharedMgr.request(
      `sm:leader:${IDENTITY}`,
      { mode: 'exclusive' },
      () => new Promise<void>((res) => (releaseLeader = res)),
    );
    await new Promise<void>((r) => setTimeout(r, 0)); // let the holder register

    const follower = makeLeader(tab, 'tab-follower', sharedMgr, bus.factory);
    const outcomes: PostPublishGcOutcome[] = [];

    const r1 = await tab.installer.install(REF, [{ index: 0, records: makeRecords(10) }]);
    const { strategy } = revStrategy(tab, () => makeRecords(10));
    const coord = makeCoordinator(tab, strategy, { postPublishGc: gcHook(tab, follower, outcomes) });
    await coord.sync(ID);
    await coord.whenGcIdle();

    expect(outcomes.at(-1)?.outcome).toBe('not-leader');
    // The retired r1 is NOT reclaimed because this tab is not leader.
    expect(await tab.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();
    releaseLeader();
    await tab.store.close();
  });

  it('I-06: a fenced (stale) leader publication does NOT reclaim (outcome fenced)', async () => {
    const tab = makeTab();
    const manager = fakeLockManager().manager;
    const bus = fakeChannelBus();
    const stale = makeLeader(tab, 'tab-a', manager, bus.factory);
    await stale.tryAcquireLeadership();
    // Newer tab takes over → bumps epoch; `stale` is now fenced.
    const newer = makeLeader(tab, 'tab-b', manager, bus.factory);
    await newer.tryAcquireLeadership();

    const outcomes: PostPublishGcOutcome[] = [];
    const r1 = await tab.installer.install(REF, [{ index: 0, records: makeRecords(10) }]);
    const { strategy } = revStrategy(tab, () => makeRecords(10));
    const coord = makeCoordinator(tab, strategy, { postPublishGc: gcHook(tab, stale, outcomes) });
    await coord.sync(ID);
    await coord.whenGcIdle();

    expect(outcomes.at(-1)?.outcome).toBe('fenced');
    expect(await tab.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();
    await tab.store.close();
  });

  it('I-07: a GC (reclaim) failure is observable via onPostPublishGc and does NOT change the committed result', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const events: Array<{ type: string; error?: unknown }> = [];

    const { strategy } = revStrategy(tab, () => makeRecords(10));
    const coord = makeCoordinator(tab, strategy, {
      postPublishGc: async () => {
        throw new Error('reclaim exploded');
      },
      onPostPublishGc: (e) => events.push(e),
    });
    const r = await coord.sync(ID);
    expect(r.kind).toBe('committed'); // the sync result is unaffected
    await coord.whenGcIdle();
    expect(events.some((e) => e.type === 'failed')).toBe(true);
    expect((events.find((e) => e.type === 'failed')!.error as Error).message).toBe('reclaim exploded');
    await tab.store.close();
  });

  it('I-08: disposal aborts a pending GC pass (cancelled) and stops further work', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const events: string[] = [];
    let gcStarted = false;
    let gcSawAbort = false;

    const { strategy } = revStrategy(tab, () => makeRecords(10));
    const coord = makeCoordinator(tab, strategy, {
      postPublishGc: async (_ctx, signal) => {
        gcStarted = true;
        await new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => {
            gcSawAbort = true;
            resolve();
          }),
        );
        if (signal.aborted) throw new Error('aborted');
      },
      onPostPublishGc: (e) => events.push(e.type),
    });
    const r = await coord.sync(ID);
    expect(r.kind).toBe('committed');
    // Wait a microtask for the GC to enter its await, then dispose.
    await Promise.resolve();
    coord.dispose();
    await coord.whenGcIdle();
    expect(gcStarted).toBe(true);
    expect(gcSawAbort).toBe(true);
    expect(events).toContain('cancelled');
    await tab.store.close();
  });

  it('I-09: a burst of commits is coalesced to a bounded number of GC passes (never an unbounded queue)', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    let passes = 0;
    let running = 0;
    let maxConcurrent = 0;
    let release!: () => void;
    const gateP = new Promise<void>((res) => (release = res));
    // The post-publish hook blocks until `release()`, so we can pile up commits while a pass runs.
    const hook = async () => {
      passes += 1;
      running += 1;
      maxConcurrent = Math.max(maxConcurrent, running);
      await gateP;
      running -= 1;
    };

    // A sequence of committed syncs on ONE coordinator (same identity → same coalescing key). Each
    // installs a fresh snapshot (real publication), so every sync produces a durable commit and
    // therefore schedules a (coalesced) GC pass.
    let n = 0;
    const strategy: SyncStrategy = {
      kind: 'snapshot-once',
      async run(ctx) {
        ctx.enter('downloading', 'burst');
        ctx.enter('applying', 'burst');
        n += 1;
        const res = await tab.installer.install(REF, [{ index: 0, records: makeRecords(5 + n) }]);
        ctx.enter('publishing', 'burst');
        return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
      },
    };
    const coord = makeCoordinator(tab, strategy, { postPublishGc: hook });

    // First commit → first GC pass starts and blocks on gateP.
    expect((await coord.sync(ID)).kind).toBe('committed');
    await Promise.resolve();
    // Six more commits while the first pass is blocked; they all resolve committed.
    for (let i = 0; i < 6; i += 1) {
      expect((await coord.sync(ID)).kind).toBe('committed');
    }
    await Promise.resolve();
    await Promise.resolve();

    // Only ONE pass ran so far (the rest coalesced into a single dirty flag).
    expect(passes).toBe(1);
    release();
    await coord.whenGcIdle();
    // Bounded: the blocked pass + exactly one coalesced follow-up — never 7.
    expect(passes).toBeLessThanOrEqual(2);
    expect(maxConcurrent).toBe(1); // serialized per identity
    await tab.store.close();
  });

  it('I-10: over several REAL publications the post-publish GC keeps storage bounded to the active revision (driven through the real publication path, never manual reclaim)', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];
    const { strategy } = revStrategy(tab, () => makeRecords(25));
    const coord = makeCoordinator(tab, strategy, { postPublishGc: gcHook(tab, leader, outcomes, 0) });

    let activeRev: number | null = null;
    const N = 6;
    for (let i = 0; i < N; i += 1) {
      const r = await coord.sync(ID);
      expect(r.kind).toBe('committed');
      activeRev = asCommitted(r).datasetRevision;
      await coord.whenGcIdle();
      // After each post-publish GC pass, only the active published revision remains (retentionMs=0).
      const manifests = await tab.store.listManifests(REF);
      const published = manifests.filter((m) => m.publicationStatus === 'published');
      expect(published.map((m) => m.datasetRevision)).toEqual([activeRev]);
      // The active revision resolves fully (25 records), proving GC never stripped the live view.
      expect(await tab.store.countRecords(REF, activeRev!)).toBe(25);
    }
    // Every pass that ran reclaimed (was leader each time).
    expect(outcomes.filter((o) => o.outcome === 'ran').length).toBe(N);
    await tab.store.close();
  });
});
