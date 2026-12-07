/**
 * SM-DH-GA-01 · WP B2 — Idle-period GC scheduling.
 *
 * The post-publish GC hook only runs after a *committed publication*; a dataset that stops publishing
 * never reclaims its retired revisions even after the retention floor elapses. B2 adds the TIME
 * trigger — an idle cadence that runs ONE leader-gated pass per identity, composing the existing
 * `createLeaderGatedGcHook` (runLeaderGc → reclaimRetired). No new coordination subsystem.
 *
 * Deterministic WITHOUT fake timers: the scheduler takes an injected `schedule`/`cancel`, so the test
 * drives the cadence manually. (Fake timers are deliberately avoided so the REAL `fake-indexeddb` I/O —
 * which itself schedules via setTimeout — can still complete.)
 *
 * Verified here:
 *  - an idle tick (leader) reclaims a retired revision once the retention floor has elapsed;
 *  - a follower's idle tick is a cheap `not-leader` no-op (does not seize leadership);
 *  - the cadence is bounded/coalesced: overlapping ticks produce ≤ 1 follow-up (never a queue);
 *  - dispose stops the cadence and never starts a new pass, and cancels the timer;
 *  - an unauthorized scope is skipped (no pass attempted);
 *  - interval 0 disables auto-ticking but `runOnStart` still runs one pass.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator } from '../../src/sync/leader';
import { IdleGcScheduler, type IdleGcRecord } from '../../src/sync/idle-gc';
import type { SyncIdentity } from '../../src/sync/types';
import { fakeLockManager, fakeChannelBus, REF, makeRecords } from '../helpers';

const ID: SyncIdentity = {
  scopeIdentity: REF.scopeIdentity,
  datasetKey: REF.datasetKey,
  definitionVersion: 'v1',
};
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;

function makeTab() {
  const store = new IdbStore({
    databaseName: `b2-idle-${Date.now()}-${Math.random()}`,
    schemaVersion: 2,
    factory: new IDBFactory(),
  });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function makeLeader(
  tab: ReturnType<typeof makeTab>,
  tabId: string,
  manager = fakeLockManager().manager,
  factory = fakeChannelBus().factory,
) {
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

// A reclaim callback for a real tab (retention floored to 0 so a far-future clock reclaims).
function reclaimFor(tab: ReturnType<typeof makeTab>) {
  return (call?: { authorize?: unknown; signal?: { aborted: boolean } }) =>
    tab.hub.reclaimRetired(REF, {
      retentionMs: 0,
      now: () => Date.now() + 10 * 60_000, // well past the retention floor
      isLeaseLive: () => 'unknown',
      ...(call?.authorize ? { authorize: call.authorize as never } : {}),
      ...(call?.signal ? { signal: call.signal } : {}),
    });
}

/** A manual, controllable timer — lets the test fire the idle cadence on demand (no wall clock). */
function manualTimer() {
  let pending: (() => void) | null = null;
  let armed = 0;
  const schedule = (_ms: number, fn: () => void): unknown => {
    pending = fn;
    armed += 1;
    return { id: armed };
  };
  const cancel = (): void => {
    pending = null;
  };
  return {
    schedule,
    cancel,
    /** Fire the currently-armed tick (if any). */
    fire: (): void => {
      const fn = pending;
      pending = null;
      fn?.();
    },
    get isArmed(): boolean {
      return pending !== null;
    },
    get armedCount(): number {
      return armed;
    },
  };
}

/** Drain microtasks/macrotasks until the scheduler is idle (bounded). */
async function settle(sched: IdleGcScheduler): Promise<void> {
  await sched.whenIdle();
}

async function seedRetired(tab: ReturnType<typeof makeTab>): Promise<number> {
  const first = await tab.installer.install(REF, [{ index: 0, records: makeRecords(10) }]);
  await tab.installer.install(REF, [{ index: 0, records: makeRecords(12) }]);
  return first.datasetRevision;
}

describe('SM-DH-GA-01 · B2 — idle GC scheduling', () => {
  it('an idle tick (leader) reclaims a retired revision after the retention floor', async () => {
    const tab = makeTab();
    const retiredRev = await seedRetired(tab);
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();

    const timer = manualTimer();
    const records: IdleGcRecord[] = [];
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leader, reclaim: reclaimFor(tab) }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
      onOutcome: (r) => records.push(r),
    });
    sched.start();
    expect(timer.isArmed).toBe(true);

    timer.fire(); // one idle tick → one leader-gated pass
    await settle(sched);

    const ran = records.filter((r) => r.outcome === 'ran');
    expect(ran.length).toBe(1);
    expect(ran[0].result?.status).toBe('complete');
    const revs = await tab.hub.listRevisions(REF);
    expect(revs.some((r) => r.revision === retiredRev)).toBe(false);
    expect(revs.some((r) => r.state === 'COMMITTED_ACTIVE')).toBe(true);
    sched.dispose();
    await tab.store.close();
  });

  it('a FOLLOWER idle tick is a cheap not-leader no-op (does not seize leadership)', async () => {
    const tab = makeTab();
    await seedRetired(tab);
    const manager = fakeLockManager().manager;
    const factory = fakeChannelBus().factory;
    const leaderA = makeLeader(tab, 'tab-a', manager, factory);
    const followerB = makeLeader(tab, 'tab-b', manager, factory);
    await leaderA.tryAcquireLeadership(); // A holds leadership

    const timer = manualTimer();
    const records: IdleGcRecord[] = [];
    const schedB = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: followerB, reclaim: reclaimFor(tab) }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
      onOutcome: (r) => records.push(r),
    });
    schedB.start();
    timer.fire();
    await settle(schedB);
    expect(records).toHaveLength(1);
    expect(records[0].outcome).toBe('skipped');
    expect(records[0].reason).toBe('not-leader');
    expect(followerB.isLeader()).toBe(false);
    schedB.dispose();
    await tab.store.close();
  });

  it('cadence is bounded/coalesced: overlapping ticks yield at most one follow-up, never a queue', async () => {
    // A reclaim callback we fully control — it stays "in flight" until we release it, so we fire
    // many ticks while a pass runs and prove only ONE follow-up runs afterward (never a queue).
    let calls = 0;
    let releaseGate!: () => void;
    let gate: Promise<void> | null = null;
    const reclaim = async () => {
      calls += 1;
      if (!gate) gate = new Promise<void>((r) => (releaseGate = r));
      await gate;
      return {
        status: 'complete',
        reclaimedRevisions: [],
        deletedRecordRows: 0,
        deletedNavRows: 0,
        deferred: 0,
        interruptedRevisions: [],
      };
    };

    // A coordinator stub that is always the authorized leader (exercises the runLeaderGc path).
    const coordinator = {
      isLeader: () => true,
      tryAcquireLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
      authorizeLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
      grantForReclaim: async () => ({
        leaderEpoch: 1,
        metaKey: 'k',
        onStale: () => new Error('stale'),
      }),
    } as unknown as LeaderCoordinator;

    const timer = manualTimer();
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator, reclaim }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
    });
    sched.start();
    timer.fire(); // first pass begins, blocks on the gate
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(1);
    // Fire several more ticks while the pass is in flight ⇒ coalesced, no new concurrent passes.
    timer.fire();
    timer.fire();
    timer.fire();
    await Promise.resolve();
    expect(calls).toBe(1);
    // Release the pass: exactly ONE coalesced follow-up runs, then it blocks again (calls === 2).
    releaseGate();
    await new Promise((r) => setTimeout(r, 0)); // let the follow-up start
    await Promise.resolve();
    expect(calls).toBe(2);
    // Release the follow-up so the scheduler drains.
    releaseGate();
    await settle(sched);
    expect(calls).toBe(2); // never a queue of the extra ticks
    sched.dispose();
  });

  it('dispose stops the cadence and never starts a new pass, releasing the timer', async () => {
    const tab = makeTab();
    await seedRetired(tab);
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    let passes = 0;
    const reclaim = async (call?: { authorize?: unknown }) => {
      passes += 1;
      return tab.hub.reclaimRetired(REF, {
        retentionMs: 0,
        now: () => Date.now() + 10 * 60_000,
        ...(call?.authorize ? { authorize: call.authorize as never } : {}),
      });
    };
    const timer = manualTimer();
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leader, reclaim }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
    });
    sched.start();
    sched.dispose();
    expect(timer.isArmed).toBe(false); // timer cancelled
    timer.fire(); // stale handle: no-op after cancel
    await settle(sched);
    expect(passes).toBe(0);
    await tab.store.close();
  });

  it('an unauthorized scope is skipped (no pass attempted)', async () => {
    const tab = makeTab();
    await seedRetired(tab);
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    let passes = 0;
    const timer = manualTimer();
    const records: IdleGcRecord[] = [];
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({
        coordinator: leader,
        reclaim: async (call) => {
          passes += 1;
          return reclaimFor(tab)(call);
        },
      }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
      isAuthorized: () => false,
      onOutcome: (r) => records.push(r),
    });
    sched.start();
    timer.fire();
    await settle(sched);
    expect(passes).toBe(0);
    expect(records[0].outcome).toBe('skipped');
    expect(records[0].reason).toBe('not-authoritative');
    sched.dispose();
    await tab.store.close();
  });

  it('interval 0 disables auto-ticking but runOnStart still runs one pass', async () => {
    const tab = makeTab();
    const retiredRev = await seedRetired(tab);
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const timer = manualTimer();
    const records: IdleGcRecord[] = [];
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leader, reclaim: reclaimFor(tab) }),
      targets: [{ identity: ID }],
      intervalMs: 0,
      runOnStart: true,
      schedule: timer.schedule,
      cancel: timer.cancel,
      onOutcome: (r) => records.push(r),
    });
    sched.start(); // runOnStart fires one pass; NO interval armed
    expect(timer.armedCount).toBe(0);
    await settle(sched);
    expect(records.filter((r) => r.outcome === 'ran')).toHaveLength(1);
    const revs = await tab.hub.listRevisions(REF);
    expect(revs.some((r) => r.revision === retiredRev)).toBe(false);
    sched.dispose();
    await tab.store.close();
  });
});
