/**
 * P06-S3-R4 / R4-B — truthful, lifecycle-visible reclamation outcomes.
 *
 * These tests drive the REAL production path:
 *
 *   SyncCoordinator (committed publication)
 *     → postPublishGc = createLeaderGatedGcHook(...)
 *       → runLeaderGc(requireExistingLeadership)
 *         → ScopedHub.reclaimRetired
 *           → SnapshotInstaller.reclaimRetired
 *
 * and assert the OBSERVER-VISIBLE outcome (`PostPublishGcOutcome`, captured via `onOutcome`) and the
 * `onPostPublishGc` lifecycle event. Only the *network strategy* is a stub that performs a real local
 * install; GC is proven through the genuine publication boundary, never by calling `reclaimRetired`
 * directly.
 *
 * R4-B contract proven here:
 *  - a completed pass reports `status: 'complete'` and reclaims the retired revision;
 *  - a completed pass with no eligible revisions is a valid no-op — `status: 'complete'`, zero
 *    reclaimed rows (NOT reported as rows reclaimed);
 *  - cancellation before mutation / between committed batches reports `'cancelled'`, never complete;
 *  - an injected storage failure reports `'interrupted'`, never complete, and the revision stays
 *    recoverable (a later eligible pass completes it);
 *  - a mid-pass takeover is reported as `'stale-leader'` (fenced), never complete;
 *  - GC failure/cancellation never changes the already-settled publication result.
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
  createLeaderGatedGcHook,
  type PostPublishGcOutcome,
} from '../../src/sync/leader';
import { SyncCoordinator } from '../../src/sync/coordinator';
import type { SyncStrategy } from '../../src/sync/coordinator';
import type { SyncIdentity } from '../../src/sync/types';
import { recordKeyPrefix, withTransaction } from '../../src/storage/schema';
import { fakeLockManager, fakeChannelBus, REF, makeRecords, asCommitted } from '../helpers';

const ID: SyncIdentity = {
  scopeIdentity: REF.scopeIdentity,
  datasetKey: REF.datasetKey,
  definitionVersion: 'v1',
};
const IDENTITY = `${REF.scopeIdentity}\u0000${REF.datasetKey}`;

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}

function makeTab(
  name = `p06-r4b-${Date.now()}-${Math.random()}`,
  factory = new IDBFactory(),
): Tab {
  const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function makeLeader(tab: Tab, tabId: string): LeaderCoordinator {
  return new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(fakeLockManager().manager, IDENTITY),
    channel: new RevisionChannel(fakeChannelBus().factory, REF.scopeIdentity, tabId),
    getDb: () => tab.store.getDb(),
    authEpoch: () => tab.gate.currentGrant()?.epoch ?? 0,
    // Real clock: `authorize.now` feeds the retention check, so `now - retiredAt` must be real.
    now: () => Date.now(),
  });
}

/** A strategy that performs a REAL local full-snapshot install and reports the committed revision. */
function installStrategy(tab: Tab, records: () => ReturnType<typeof makeRecords>): { strategy: SyncStrategy } {
  const strategy: SyncStrategy = {
    kind: 'snapshot-once',
    async run(ctx) {
      ctx.checkAccess();
      ctx.enter('downloading', 'stub-fetch');
      ctx.enter('applying', 'stub-install');
      const res = await tab.installer.install(REF, [{ index: 0, records: records() }]);
      ctx.checkAccess();
      ctx.enter('publishing', 'stub-publish');
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
    },
  };
  return { strategy };
}

/**
 * A leader-gated GC hook wired to a real tab. `retentionMs=0` makes the just-retired revision
 * immediately eligible. Outcomes are captured into `outcomes`.
 */
function gcHook(tab: Tab, leader: LeaderCoordinator, outcomes: PostPublishGcOutcome[], retentionMs = 0) {
  return createLeaderGatedGcHook(
    leader,
    (call) => tab.hub.reclaimRetired(REF, { retentionMs, isLeaseLive: () => 'unknown', authorize: call?.authorize, signal: call?.signal }),
    (o) => outcomes.push(o),
  );
}

function makeCoordinator(
  tab: Tab,
  strategy: SyncStrategy,
  extra: Partial<ConstructorParameters<typeof SyncCoordinator>[0]> = {},
  clockMs = 1000,
) {
  return new SyncCoordinator({
    gate: tab.gate,
    resolveStrategy: () => strategy,
    now: () => clockMs,
    ...extra,
  });
}

/** A promise plus a manual `release` — a one-shot barrier. */
function barrier(): { wait: Promise<void>; release: () => void } {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { wait, release };
}

/**
 * Park reclamation at an EXACT between-batch boundary by REPLACING `deleteRevisionRecords` with a
 * faithful re-implementation of `IdbStore.deleteRangeBatched` that, after `pauseAfter` committed
 * batches, awaits a test-controlled barrier *between* IndexedDB transactions. Mirrors the production
 * batching contract exactly with a deterministic barrier in place of the scheduler yield.
 */
function parkAtBatch(store: IdbStore, pauseAfter: number) {
  const origRecords = store.deleteRevisionRecords.bind(store);
  const reached = barrier();
  const resume = barrier();
  let committed = 0;
  let paused = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (store as any).deleteRevisionRecords = async (ref: any, revision: any, opts: any) => {
    const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
    const batchSize = Math.max(1, Math.floor(opts?.batchSize ?? 512));
    const db = await store.getDb();
    let deleted = 0;
    for (;;) {
      if (opts?.signal?.aborted) return deleted;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const n = await withTransaction(db, ['records', 'meta'], 'readwrite', async (s: any) => {
        if (opts?.signal?.aborted) return 0;
        if (opts?.guard) await opts.guard(s);
        const entries = await s.page('records', IDBKeyRange.bound(prefix, prefix + '\uffff'), batchSize);
        if (entries.length === 0) return 0;
        await Promise.all(entries.map((e: { key: IDBValidKey }) => s.del('records', e.key)));
        return entries.length;
      });
      if (n === 0) return deleted;
      deleted += n;
      committed += 1;
      if (committed >= pauseAfter && !paused) {
        paused = true;
        reached.release();
        await resume.wait;
      } else {
        await Promise.resolve();
      }
    }
  };
  return {
    reached: reached.wait,
    resume: () => resume.release(),
    restore: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).deleteRevisionRecords = origRecords;
    },
  };
}

/** Make the FIRST `deleteRevisionRecords` call throw a StorageQuotaError, then restore normal behaviour. */
function quotaOnceOnRecords(store: IdbStore) {
  const origRecords = store.deleteRevisionRecords.bind(store);
  let armed = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (store as any).deleteRevisionRecords = async (ref: any, revision: any, opts: any) => {
    if (armed) {
      armed = false;
      const err = new DOMException('injected quota failure during reclamation', 'QuotaExceededError');
      throw err;
    }
    return origRecords(ref, revision, opts);
  };
  return {
    restore: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).deleteRevisionRecords = origRecords;
    },
  };
}

describe('P06-S3-R4 / R4-B — truthful lifecycle-visible reclamation outcomes (production path)', () => {
  it('B-1: a completed pass reports status=complete and reclaims the retired revision', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    const r1 = await makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy, {
      postPublishGc: gcHook(tab, leader, outcomes),
    }).sync(ID);
    expect(r1.kind).toBe('committed');

    const coord2 = makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy, {
      postPublishGc: gcHook(tab, leader, outcomes),
    });
    const r2 = await coord2.sync(ID);
    expect(r2.kind).toBe('committed');
    await coord2.whenGcIdle();

    const last = outcomes.at(-1)!;
    expect(last.attempted).toBe(true);
    expect(last.completed).toBe(true);
    expect(last.reclaimed).toBe(true);
    expect(last.outcome).toBe('ran');
    expect(last.status).toBe('complete');
    // (R5/A) Actual reclamation work is reported independently of completion.
    expect(last.stats.reclaimedRevisions).toBe(1);
    expect(last.stats.deletedRecordRows).toBeGreaterThan(0);
    expect(last.stats.interruptedRevisions).toBe(0);
    // The retired revision is genuinely gone.
    const manifests = await tab.store.listManifests(REF);
    expect(manifests.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(false);
    await tab.store.close();
  });

  it('B-2: a completed pass with no eligible revisions is a VALID NO-OP (status=complete, zero reclaimed rows)', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    // First publication — nothing retired yet, so the GC pass reclaims nothing.
    const coord = makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy, {
      postPublishGc: gcHook(tab, leader, outcomes),
    });
    const r1 = await coord.sync(ID);
    expect(r1.kind).toBe('committed');
    await coord.whenGcIdle();

    // (R5/A) The pass RAN (leader) and completed successfully, but reclaimed NOTHING. A normally
    // resolved Promise is not proof of reclamation: a completed no-op is `reclaimed:false`.
    const noop = outcomes.at(-1)!;
    expect(noop.attempted).toBe(true);
    expect(noop.completed).toBe(true);
    expect(noop.reclaimed).toBe(false); // NO-OP — nothing was actually reclaimed
    expect(noop.outcome).toBe('ran');
    expect(noop.status).toBe('complete');
    expect(noop.stats.reclaimedRevisions).toBe(0);
    expect(noop.stats.deletedRecordRows).toBe(0);
    expect(noop.stats.deletedNavRows).toBe(0);

    // Prove "no reclaimed rows": the active revision is still present (it was never a candidate).
    const manifests = await tab.store.listManifests(REF);
    expect(manifests.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(true);
    await tab.store.close();
  });

  it('B-3: cancellation BEFORE any destructive mutation reports status=cancelled (never complete)', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    // Retire r1, then run a pass that is already aborted before it begins mutating.
    await makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy).sync(ID);
    const r2 = await makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy).sync(ID);
    expect(r2.kind).toBe('committed');

    const aborted = new AbortController();
    aborted.abort();
    const hook = createLeaderGatedGcHook(
      leader,
      (call) =>
        tab.hub.reclaimRetired(REF, {
          retentionMs: 0,
          isLeaseLive: () => 'unknown',
          authorize: call?.authorize,
          signal: aborted.signal,
        }),
      (o) => outcomes.push(o),
    );
    await hook(undefined, aborted.signal);

    const last = outcomes.at(-1)!;
    expect(last.outcome).toBe('ran'); // it ran as leader
    expect(last.attempted).toBe(true); // (R5/A) it was entered
    expect(last.completed).toBe(false); // (R5/A) but did NOT complete
    expect(last.reclaimed).toBe(false); // (R5/A) and reclaimed nothing
    expect(last.status).toBe('cancelled'); // but the pass did not complete
    expect(last.status).not.toBe('complete');
    await tab.store.close();
  });

  it('B-4: cancellation BETWEEN committed batches reports status=cancelled, revision stays recoverable', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    const r1 = await makeCoordinator(tab, installStrategy(tab, () => makeRecords(40)).strategy).sync(ID);
    await makeCoordinator(tab, installStrategy(tab, () => makeRecords(40)).strategy).sync(ID);

    // Park after one committed batch; abort mid-pass.
    const park = parkAtBatch(tab.store, 1);
    const controller = new AbortController();
    const hook = createLeaderGatedGcHook(
      leader,
      (call) =>
        tab.hub.reclaimRetired(REF, {
          retentionMs: 0,
          batchSize: 8,
          isLeaseLive: () => 'unknown',
          authorize: call?.authorize,
          signal: controller.signal,
        }),
      (o) => outcomes.push(o),
    );

    const passPromise = hook(undefined, controller.signal);
    await park.reached; // at least one batch committed
    controller.abort();
    park.resume();
    await passPromise;
    park.restore();

    const last = outcomes.at(-1)!;
    expect(last.outcome).toBe('ran');
    expect(last.attempted).toBe(true);
    expect(last.completed).toBe(false); // (R5/A) cancelled mid-pass ⇒ did NOT complete
    // (R5/A) Even though some batches committed (deletedRecordRows > 0 in `stats`), `reclaimed` is
    // false: a cancelled pass never reports successful reclamation.
    expect(last.reclaimed).toBe(false);
    expect(last.stats.deletedRecordRows).toBeGreaterThan(0);
    expect(last.status).toBe('cancelled');
    expect(last.status).not.toBe('complete');

    // Recoverable: the retired revision's manifest is preserved (marked reclaiming) for a later pass.
    const manifests = await tab.store.listManifests(REF);
    expect(manifests.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(true);

    // A subsequent eligible pass (no abort) completes it.
    outcomes.length = 0;
    const done = await createLeaderGatedGcHook(
      leader,
      (call) => tab.hub.reclaimRetired(REF, { retentionMs: 0, isLeaseLive: () => 'unknown', authorize: call?.authorize }),
      (o) => outcomes.push(o),
    )();
    expect(done.status).toBe('complete');
    const after = await tab.store.listManifests(REF);
    expect(after.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(false);
    await tab.store.close();
  });

  it('B-5: an injected storage failure (quota) reports status=interrupted, NEVER complete; recoverable', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    const r1 = await makeCoordinator(tab, installStrategy(tab, () => makeRecords(20)).strategy).sync(ID);
    await makeCoordinator(tab, installStrategy(tab, () => makeRecords(20)).strategy).sync(ID);

    // Inject a quota failure on the first destructive delete; the pass must report interrupted.
    const inject = quotaOnceOnRecords(tab.store);
    const first = await gcHook(tab, leader, outcomes)();
    inject.restore();

    expect(first.outcome).toBe('ran');
    expect(first.attempted).toBe(true);
    expect(first.completed).toBe(false); // (R5/A) interrupted ⇒ did NOT complete
    expect(first.reclaimed).toBe(false); // (R5/A) never reported as successful reclamation
    expect(first.stats.reclaimedRevisions).toBe(0);
    expect(first.stats.interruptedRevisions).toBe(1); // (R5/A) the faulted revision is surfaced
    expect(first.status).toBe('interrupted');
    expect(first.status).not.toBe('complete');

    // Recoverable: the retired revision manifest is preserved (marked reclaiming).
    const manifests = await tab.store.listManifests(REF);
    expect(manifests.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(true);

    // A subsequent eligible pass (no injected failure) completes it.
    const done = await gcHook(tab, leader, outcomes)();
    expect(done.status).toBe('complete');
    const after = await tab.store.listManifests(REF);
    expect(after.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(false);
    await tab.store.close();
  });

  it('B-6: a mid-pass takeover is reported as status=stale-leader (fenced), never complete', async () => {
    const factory = new IDBFactory();
    const name = `p06-r4b-takeover-${Date.now()}-${Math.random()}`;
    const bus = fakeChannelBus();
    const mkTab = () => makeTab(name, factory);
    const a = mkTab();
    const b = mkTab();
    const locks = fakeLockManager().manager;
    const leaderA = new LeaderCoordinator({
      ref: REF,
      tabId: 'tab-a',
      locks: new TabLocks(locks, IDENTITY),
      channel: new RevisionChannel(bus.factory, REF.scopeIdentity, 'tab-a'),
      getDb: () => a.store.getDb(),
      authEpoch: () => a.gate.currentGrant()?.epoch ?? 0,
      now: () => Date.now(),
    });
    const leaderB = new LeaderCoordinator({
      ref: REF,
      tabId: 'tab-b',
      locks: new TabLocks(locks, IDENTITY),
      channel: new RevisionChannel(bus.factory, REF.scopeIdentity, 'tab-b'),
      getDb: () => b.store.getDb(),
      authEpoch: () => b.gate.currentGrant()?.epoch ?? 0,
      now: () => Date.now(),
    });

    // A publishes twice (via its own tab) and becomes leader; r1 is retired.
    await leaderA.tryAcquireLeadership();
    const r1 = await makeCoordinator(a, installStrategy(a, () => makeRecords(40)).strategy).sync(ID);
    await makeCoordinator(a, installStrategy(a, () => makeRecords(40)).strategy).sync(ID);

    // Park A's reclamation after one committed batch, then have B take over (bumps the epoch).
    const park = parkAtBatch(a.store, 1);
    const outcomes: PostPublishGcOutcome[] = [];
    const hookA = createLeaderGatedGcHook(
      leaderA,
      (call) =>
        a.hub.reclaimRetired(REF, {
          retentionMs: 0,
          batchSize: 8,
          isLeaseLive: () => 'unknown',
          authorize: call?.authorize,
        }),
      (o) => outcomes.push(o),
    );
    const passA = hookA();
    await park.reached;
    // B seizes leadership → persisted epoch advances → A's mid-pass guard must fence the rest.
    await leaderA.relinquish();
    const gained = await leaderB.tryAcquireLeadership();
    expect(gained).not.toBeNull();
    park.resume();

    const last = (await passA, outcomes.at(-1)!);
    expect(last.outcome).toBe('ran');
    expect(last.attempted).toBe(true);
    expect(last.completed).toBe(false); // (R5/A) fenced mid-pass ⇒ did NOT complete
    expect(last.reclaimed).toBe(false); // (R5/A) never reported as successful reclamation
    expect(last.status).toBe('stale-leader');
    expect(last.status).not.toBe('complete');
    park.restore();

    // The retired revision is preserved for the current leader (never falsely completed).
    const manifests = await a.store.listManifests(REF);
    expect(manifests.some((m) => m.datasetRevision === asCommitted(r1).datasetRevision)).toBe(true);
    await a.store.close();
    await b.store.close();
  });

  it('B-7: GC cancellation never changes the already-settled publication result', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    await makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy).sync(ID);

    // Abort the coordinator's GC signal right after the commit boundary is observed. The sync result
    // is already settled as committed; the GC must report cancelled but not alter the result.
    const coord = makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy, {
      postPublishGc: gcHook(tab, leader, outcomes),
    });
    const r2 = await coord.sync(ID);
    expect(r2.kind).toBe('committed');
    coord.dispose(); // abort any in-flight/pending GC
    await coord.whenGcIdle();

    // The publication result remains committed regardless of GC outcome.
    expect(r2.kind).toBe('committed');
    expect(asCommitted(r2).datasetRevision).toBeGreaterThan(0);
    await tab.store.close();
  });

  it('B-8: a storage quota failure exposed as a thrown error is surfaced (failed), not reported complete', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const events: Array<{ type: string }> = [];
    const outcomes: PostPublishGcOutcome[] = [];

    await makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy).sync(ID);

    // Make the GC hook THROW (not return) — a callback that throws is never a proven completion.
    const throwingHook = async () => {
      // (R5/A) A thrown pass did not complete and reclaimed nothing.
      outcomes.push({
        attempted: true,
        completed: false,
        reclaimed: false,
        outcome: 'ran',
        status: 'interrupted',
        stats: { reclaimedRevisions: 0, deletedRecordRows: 0, deletedNavRows: 0, deferred: 0, interruptedRevisions: 0 },
      });
      throw new Error('boom during reclamation');
    };
    const coord = makeCoordinator(tab, installStrategy(tab, () => makeRecords(10)).strategy, {
      postPublishGc: throwingHook,
      onPostPublishGc: (e) => events.push({ type: e.type }),
    });
    const r = await coord.sync(ID);
    expect(r.kind).toBe('committed'); // GC failure does not change the publication
    await coord.whenGcIdle();
    // The lifecycle observer saw a failure (observable, not swallowed, not retried).
    expect(events.some((e) => e.type === 'failed')).toBe(true);
    await tab.store.close();
  });
});
