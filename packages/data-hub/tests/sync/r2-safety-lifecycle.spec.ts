/**
 * P06-S3-R2 — Safety & lifecycle correction regression suite (F01..F04).
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import {
  LeaderCoordinator,
  runLeaderGc,
  createLeaderGatedGcHook,
  StaleLeadershipError,
  type PostPublishGcOutcome,
} from '../../src/sync/leader';
import { SyncCoordinator } from '../../src/sync/coordinator';
import { metaLeaderKey } from '../../src/storage/schema';
import type { SyncStrategy } from '../../src/sync/coordinator';
import type { SyncIdentity } from '../../src/sync/types';
import type { ReclaimResult } from '../../src/storage/installer';
import { fakeLockManager, fakeChannelBus, REF, makeRecords, asCommitted } from '../helpers';

const ID: SyncIdentity = { scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, definitionVersion: 'v1' };
const ID2: SyncIdentity = { scopeIdentity: REF.scopeIdentity, datasetKey: 'orders', definitionVersion: 'v1' };
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;
// The REAL persisted leader-epoch key (R4-C: must equal metaLeaderKey(REF) — the `\u0000` separator).
const LEADER_META_KEY = metaLeaderKey(REF.datasetKey, REF.scopeIdentity);

const EMPTY: ReclaimResult = {
  reclaimedRevisions: [],
  deletedRecordRows: 0,
  deletedNavRows: 0,
  deferred: 0,
  status: 'complete',
  interruptedRevisions: [],
};

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}

function makeTabs() {
  const factory = new IDBFactory();
  const name = `p06-r2-${Date.now()}-${Math.random()}`;
  const mk = (): Tab => {
    const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
  };
  return { factory, name, a: mk(), b: mk() };
}

function coordinator(
  tab: Tab,
  tabId: string,
  manager: ReturnType<typeof fakeLockManager>['manager'],
  factory: ReturnType<typeof fakeChannelBus>['factory'],
): LeaderCoordinator {
  return new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(manager, IDENTITY),
    channel: new RevisionChannel(factory, REF.scopeIdentity, tabId),
    getDb: () => tab.store.getDb(),
    authEpoch: () => tab.gate.currentGrant()!.epoch,
    // Real wall-clock: `grantForReclaim()` forwards this as `authorize.now`, so retention must be
    // measured against real retirement timestamps (a `() => 0` clock would defer everything).
    now: () => Date.now(),
  });
}

// ---------------------------------------------------------------------------
// F01
// ---------------------------------------------------------------------------

describe('P06-S3-R2 / F01 — leadership enforced at the destructive mutation boundary', () => {
  it('F01-negative: a leader displaced AFTER preflight cannot make its next destructive mutation', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    const b = coordinator(tabs.b, 'tab-b', manager, bus.factory);
    const grantA = await a.tryAcquireLeadership();
    expect(grantA).not.toBeNull();

    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);

    // A's authorization captured at preflight time (epoch E).
    const authA = {
      leaderEpoch: grantA!.leaderEpoch,
      metaKey: LEADER_META_KEY,
      onStale: (g: number, c: number) => new StaleLeadershipError(g, c),
      now: () => Date.now(),
    };

    // Deterministic interposition BETWEEN batches: `deleteRangeBatched` yields with `setTimeout(0)`
    // between batches, so a takeover timer scheduled at the same tick fires *between* A's batches.
    // batchSize=1 forces many batches. A passes preflight (epoch E), then B takes over (epoch E+1);
    // A's NEXT destructive batch guard must reject the stale epoch.
    let takeoverEpoch = 0;
    // Captured so a failing assertion / acquire error inside the timer callback is re-asserted by the
    // test body AFTER the takeover settles — instead of becoming an unhandled rejection (which fails
    // the whole run) OR being silently swallowed.
    let takeoverError: unknown;
    const takeover = new Promise<void>((resolve) => {
      setTimeout(() => {
        b.tryAcquireLeadership().then(
          (g) => {
            try {
              expect(g).not.toBeNull();
              expect(g!.leaderEpoch).toBeGreaterThan(grantA!.leaderEpoch);
              takeoverEpoch = g!.leaderEpoch;
            } catch (e) {
              takeoverError = e;
            }
            resolve();
          },
          (e) => {
            takeoverError = e;
            resolve();
          },
        );
      }, 0);
    });

    let staleErr: unknown;
    try {
      // Kick A's pass. Attach the settle handler IMMEDIATELY (before awaiting the takeover timer):
      // the pass can reject with a StaleLeadershipError as soon as the epoch is bumped, which can
      // land between this line and the later await — an un-attached rejection would be unhandled.
      // `passSettled` resolves to {threw, err} so nothing dangles.
      const passSettled = tabs.a.installer
        .reclaimRetired(REF, {
          retentionMs: 0,
          batchSize: 1,
          isLeaseLive: () => 'unknown',
          authorize: authA,
        })
        .then(
          () => ({ threw: false as const, err: undefined }),
          (e: unknown) => ({ threw: true as const, err: e }),
        );
      // The pass may reject (stale, once the takeover lands) or return if it completes before the
      // takeover — drain whichever happens after the takeover timer has resolved.
      await takeover;
      if (takeoverError !== undefined) throw takeoverError; // surface a failed takeover assertion
      const settled = await passSettled;
      staleErr = settled.threw ? settled.err : undefined;
      // If A finished all batches before the takeover, re-run against the now-stale epoch to prove
      // the boundary still rejects it (A is now a follower).
      if (staleErr === undefined) {
        await expect(
          tabs.a.installer.reclaimRetired(REF, { retentionMs: 0, batchSize: 1, isLeaseLive: () => 'unknown', authorize: authA }),
        ).rejects.toBeInstanceOf(StaleLeadershipError);
        staleErr = new StaleLeadershipError(grantA!.leaderEpoch, takeoverEpoch);
      }
    } catch (e) {
      staleErr = e;
    }
    expect(staleErr).toBeInstanceOf(StaleLeadershipError);

    // Launched batches stay committed (no rollback claim). The pass must NOT have gone on to remove
    // r1's manifest under the stale epoch: the manifest survives so the revision stays recoverable
    // (remaining rows may be < 40 if a couple of batches committed before the takeover landed).
    expect(await tabs.b.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();
    const remainingAfterStale = await tabs.b.store.countRecords(REF, r1.datasetRevision);
    expect(remainingAfterStale).toBeLessThanOrEqual(40);

    // B — the current leader — CAN reclaim r1 with its own (current) authorization, removing the
    // manifest only after all remaining rows are gone.
    const bAuth = await b.grantForReclaim();
    const res = await tabs.b.installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      authorize: bAuth,
    });
    expect(res.reclaimedRevisions).toContain(r1.datasetRevision);
    expect(await tabs.b.store.getManifest(REF, r1.datasetRevision)).toBeNull();

    await tabs.a.store.close();
    await tabs.b.store.close();
  });

  it('F01-runLeaderGc: takeover between passes fences the destructive mutation via the forwarded authorize', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    const b = coordinator(tabs.b, 'tab-b', manager, bus.factory);
    await a.tryAcquireLeadership();
    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(12) }]);
    await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(12) }]);

    let displaced = false;
    let staleRejected = false;
    const res = await runLeaderGc(a, {
      requireExistingLeadership: true,
      reclaim: async (call) => {
        expect(call?.authorize).toBeDefined();
        const grantB2 = await b.tryAcquireLeadership();
        expect(grantB2).not.toBeNull();
        displaced = true;
        try {
          return await tabs.a.installer.reclaimRetired(REF, {
            retentionMs: 0,
            batchSize: 4,
            isLeaseLive: () => 'unknown',
            authorize: call!.authorize,
          });
        } catch (e) {
          if (e instanceof StaleLeadershipError) {
            staleRejected = true;
            return EMPTY;
          }
          throw e;
        }
      },
    });
    expect(displaced).toBe(true);
    expect(res.outcome).toBe('ran');
    expect(staleRejected).toBe(true);
    expect(await tabs.b.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();
    expect(await tabs.b.store.countRecords(REF, r1.datasetRevision)).toBe(12);

    await tabs.a.store.close();
    await tabs.b.store.close();
  });

  it('F01-relinquish: an obsolete leader stepping down does NOT bump the epoch of a live successor', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    const b = coordinator(tabs.b, 'tab-b', manager, bus.factory);
    const grantA = await a.tryAcquireLeadership();
    const grantB = await b.tryAcquireLeadership();
    expect(grantB!.leaderEpoch).toBeGreaterThan(grantA!.leaderEpoch);
    const epochBeforeRelinquish = await b.currentEpoch();

    await a.relinquish();

    expect(await b.currentEpoch()).toBe(epochBeforeRelinquish);
    const bAuth = await b.grantForReclaim();
    expect(bAuth.leaderEpoch).toBe(epochBeforeRelinquish);

    await tabs.a.store.close();
    await tabs.b.store.close();
  });

  it('F01-relinquish-current: a current leader stepping down DOES bump (its own grant becomes stale)', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    await a.tryAcquireLeadership();
    const before = await a.currentEpoch();
    await a.relinquish();
    expect(await a.currentEpoch()).toBeGreaterThan(before);
    expect(a.isLeader()).toBe(false);

    await tabs.a.store.close();
  });
});

// ---------------------------------------------------------------------------
// F02
// ---------------------------------------------------------------------------

describe('P06-S3-R2 / F02 — a follower never seizes leadership just to GC', () => {
  it('F02: follower + requireExistingLeadership -> not-leader WITHOUT acquisition', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    const b = coordinator(tabs.b, 'tab-b', manager, bus.factory);

    const grantA = await a.tryAcquireLeadership();
    const epochAfterA = await a.currentEpoch();
    expect(await b.currentEpoch()).toBe(epochAfterA);
    expect(b.isLeader()).toBe(false);

    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(10) }]);
    await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(10) }]);

    let reclaimed = false;
    const res = await runLeaderGc(b, {
      requireExistingLeadership: true,
      reclaim: async (call) => {
        reclaimed = true;
        return tabs.b.installer.reclaimRetired(REF, { retentionMs: 0, authorize: call?.authorize });
      },
    });

    expect(res.outcome).toBe('not-leader');
    expect(res.ran).toBe(false);
    expect(reclaimed).toBe(false);
    expect(await b.currentEpoch()).toBe(epochAfterA);
    expect(b.isLeader()).toBe(false);
    expect(a.isLeader()).toBe(true);
    expect(grantA).not.toBeNull();
    expect(await tabs.b.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();

    await tabs.a.store.close();
    await tabs.b.store.close();
  });

  it('F02: post-publish hook as a follower does NOT acquire; the real leader later reclaims', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    const b = coordinator(tabs.b, 'tab-b', manager, bus.factory);
    await a.tryAcquireLeadership();
    const epochA = await a.currentEpoch();

    const outcomes: PostPublishGcOutcome[] = [];
    const followerHook = createLeaderGatedGcHook(
      b,
      (call) => tabs.b.hub.reclaimRetired(REF, { retentionMs: 0, authorize: call?.authorize, signal: call?.signal }),
      (o) => outcomes.push(o),
    );

    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(10) }]);
    await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(10) }]);

    await followerHook({}, new AbortController().signal);
    const followerOutcome = outcomes.at(-1)!;
    expect(followerOutcome.attempted).toBe(false); // (R5/A) a follower never enters the pass
    expect(followerOutcome.completed).toBe(false);
    expect(followerOutcome.reclaimed).toBe(false);
    expect(followerOutcome.outcome).toBe('not-leader');
    expect(followerOutcome.status).toBe('not-leader');
    expect(followerOutcome.stats.reclaimedRevisions).toBe(0);
    expect(await b.currentEpoch()).toBe(epochA);
    expect(await tabs.b.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();

    const res = await tabs.a.installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      authorize: await a.grantForReclaim(),
    });
    expect(res.reclaimedRevisions).toContain(r1.datasetRevision);

    await tabs.a.store.close();
    await tabs.b.store.close();
  });
});

// ---------------------------------------------------------------------------
// F03
// ---------------------------------------------------------------------------

describe('P06-S3-R2 / F03 — disposal cancellation stops reclamation; no partial success reported', () => {
  it('F03-dispose-before-GC: an already-aborted signal deletes nothing', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    await a.tryAcquireLeadership();

    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(30) }]);
    await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(30) }]);

    const controller = new AbortController();
    controller.abort();
    const res = await runLeaderGc(a, {
      requireExistingLeadership: true,
      signal: controller.signal,
      reclaim: async (call) => {
        try {
          return await tabs.a.hub.reclaimRetired(REF, {
            retentionMs: 0,
            batchSize: 4,
            authorize: call?.authorize,
            signal: call?.signal,
          });
        } catch (e) {
          if ((e as Error)?.name === 'ReclaimCancelledError') return EMPTY;
          throw e;
        }
      },
    });
    expect(await tabs.a.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();
    expect(await tabs.a.store.countRecords(REF, r1.datasetRevision)).toBe(30);
    void res;

    await tabs.a.store.close();
  });

  it('F03-dispose-between-batches: aborting mid-pass keeps the manifest (recoverable); a later pass completes', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    await a.tryAcquireLeadership();

    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(200) }]);
    await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(200) }]);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 0);

    let threw: unknown;
    try {
      await tabs.a.installer.reclaimRetired(REF, {
        retentionMs: 0,
        batchSize: 8,
        isLeaseLive: () => 'unknown',
        authorize: await a.grantForReclaim(),
        signal: controller.signal,
      });
    } catch (e) {
      threw = e;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }

    const manifest = await tabs.a.store.getManifest(REF, r1.datasetRevision);
    if (threw) {
      // Cancellation surfaces as ReclaimCancelledError, and the manifest is preserved (resumable).
      expect((threw as Error).name).toBe('ReclaimCancelledError');
      expect(manifest).not.toBeNull();
    }
    // (If it did NOT throw, it either aborted before any destructive mutation — manifest present,
    // nothing deleted — or completed fully — manifest gone. Both are consistent; a partial reclaim
    // must never be reported as a completed one. The resumable pass below proves convergence.)

    const res = await tabs.a.installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      authorize: await a.grantForReclaim(),
    });
    expect(res.reclaimedRevisions).toContain(r1.datasetRevision);
    expect(await tabs.a.store.getManifest(REF, r1.datasetRevision)).toBeNull();

    await tabs.a.store.close();
  });

  it('F03-hook-wiring: the coordinator disposal signal reaches the reclaim callback (not discarded by the hook)', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    await a.tryAcquireLeadership();

    let sawAborted = false;
    let sawSignal = false;
    const hook = createLeaderGatedGcHook(a, async (call) => {
      sawSignal = call?.signal !== undefined;
      sawAborted = call?.signal?.aborted === true;
      return EMPTY;
    });

    const controller = new AbortController();
    controller.abort();
    await hook({}, controller.signal);
    expect(sawSignal).toBe(true);
    expect(sawAborted).toBe(true);

    await tabs.a.store.close();
  });
});

// ---------------------------------------------------------------------------
// F04
// ---------------------------------------------------------------------------

describe('P06-S3-R2 / F04 — coalesced GC context carries a real, latest committed revision', () => {
  interface Seen {
    identity: string;
    committedRevision: number;
  }

  function revStrategy(tab: Tab, refKey: string): SyncStrategy {
    return {
      kind: 'snapshot-once',
      async run(ctx) {
        ctx.checkAccess();
        ctx.enter('downloading', 'stub-fetch');
        ctx.enter('applying', 'stub-install');
        const res = await tab.installer.install(
          { datasetKey: refKey, scopeIdentity: REF.scopeIdentity },
          [{ index: 0, records: makeRecords(6) }],
        );
        ctx.checkAccess();
        ctx.enter('publishing', 'stub-publish');
        return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
      },
    };
  }

  it('F04: commits arriving while a GC pass runs propagate the LATEST committed revision to the follow-up', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    await a.tryAcquireLeadership();

    const seen: Seen[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => (releaseFirst = r));
    let passCount = 0;

    const hook = createLeaderGatedGcHook(a, async (call) => {
      passCount += 1;
      if (passCount === 1) await firstGate;
      return tabs.a.hub.reclaimRetired(REF, {
        retentionMs: 0,
        authorize: call?.authorize,
        signal: call?.signal,
      });
    });

    const coord = new SyncCoordinator({
      gate: tabs.a.gate,
      resolveStrategy: () => revStrategy(tabs.a, 'customers'),
      now: () => 2000,
      postPublishGc: async (ctx, signal) => {
        seen.push({
          identity: `${ctx.identity.scopeIdentity}┆${ctx.identity.datasetKey}`,
          committedRevision: ctx.committedRevision,
        });
        await hook(ctx, signal);
      },
    });

    const p1 = coord.sync(ID);
    await new Promise((r) => setTimeout(r, 5));
    const r2 = await coord.sync(ID);
    const r3 = await coord.sync(ID);
    releaseFirst();
    await p1;
    await coord.whenGcIdle();

    for (const s of seen) {
      expect(Number.isFinite(s.committedRevision)).toBe(true);
      expect(s.committedRevision).toBeGreaterThan(0);
    }
    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(seen.length).toBeLessThanOrEqual(2);
    const latest = Math.max(asCommitted(r2).datasetRevision, asCommitted(r3).datasetRevision);
    expect(seen.at(-1)!.committedRevision).toBe(latest);

    await tabs.a.store.close();
  });

  it('F04-identity: independent identities do not leak committed revisions into each other GC context', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = coordinator(tabs.a, 'tab-a', manager, bus.factory);
    await a.tryAcquireLeadership();

    const seen: Array<{ identity: string; rev: number }> = [];
    const hook = createLeaderGatedGcHook(a, async () => EMPTY);

    const mkCoord = (refKey: string) =>
      new SyncCoordinator({
        gate: tabs.a.gate,
        resolveStrategy: () => revStrategy(tabs.a, refKey),
        now: () => 3000,
        postPublishGc: async (ctx, signal) => {
          seen.push({ identity: `${ctx.identity.scopeIdentity}┆${ctx.identity.datasetKey}`, rev: ctx.committedRevision });
          await hook(ctx, signal);
        },
      });

    const coordC = mkCoord('customers');
    const coordO = mkCoord('orders');

    const rc = await coordC.sync(ID);
    const ro = await coordO.sync(ID2);
    await coordC.whenGcIdle();
    await coordO.whenGcIdle();

    const customersSeen = seen.filter((s) => s.identity.endsWith('customers'));
    const ordersSeen = seen.filter((s) => s.identity.endsWith('orders'));
    expect(customersSeen.length).toBeGreaterThan(0);
    expect(ordersSeen.length).toBeGreaterThan(0);
    expect(customersSeen.every((s) => s.rev === asCommitted(rc).datasetRevision)).toBe(true);
    expect(ordersSeen.every((s) => s.rev === asCommitted(ro).datasetRevision)).toBe(true);

    await tabs.a.store.close();
  });
});
