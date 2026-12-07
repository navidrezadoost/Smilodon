/**
 * P06-S3-R5 / Settlement B — final storage mutation outcome.
 *
 * A recoverable storage failure must NOT be reported as a successful complete pass merely because it
 * was caught and counted as `deferred`. This suite proves, through the REAL production path
 * (`SnapshotInstaller.reclaimRetired` driven from `ScopedHub`), that:
 *
 *  1. a FAILED `markReclaiming` (marker write) ⇒ pass is `interrupted` (not complete, not deferred);
 *  2. a FAILED final manifest deletion (rows already gone) ⇒ pass is `interrupted`, the manifest is
 *     left marked `reclaiming` (partially reclaimed, recoverable) — never counted as reclaimed;
 *  3. cancellation BEFORE the final-manifest-delete transaction starts ⇒ `cancelled` at
 *     `before-manifest-delete`, the manifest is preserved (recoverable);
 *  4. a subsequent eligible pass RECOVERS each of the above (the reclamation converges), proving the
 *     architecture (atomic fencing + persisted marker) is preserved — no storage redesign.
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
const IDENTITY = `${REF.scopeIdentity}\u0000${REF.datasetKey}`;

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}

function makeTab(name = `p06-r5b-${Date.now()}-${Math.random()}`, factory = new IDBFactory()): Tab {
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
    now: () => Date.now(),
  });
}

function installStrategy(tab: Tab, records: () => ReturnType<typeof makeRecords>): SyncStrategy {
  return {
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
}

function gcHook(tab: Tab, leader: LeaderCoordinator, outcomes: PostPublishGcOutcome[], retentionMs = 0) {
  return createLeaderGatedGcHook(
    leader,
    (call) =>
      tab.hub.reclaimRetired(REF, {
        retentionMs,
        isLeaseLive: () => 'unknown',
        authorize: call?.authorize,
        signal: call?.signal,
      }),
    (o) => outcomes.push(o),
  );
}

function makeCoordinator(tab: Tab, strategy: SyncStrategy, extra: Partial<ConstructorParameters<typeof SyncCoordinator>[0]> = {}) {
  return new SyncCoordinator({ gate: tab.gate, resolveStrategy: () => strategy, now: () => 1000, ...extra });
}

/** Publish twice on `tab` so the first revision is retired and eligible (retentionMs=0). */
async function retireOne(tab: Tab, size = 20) {
  const r1 = await makeCoordinator(tab, installStrategy(tab, () => makeRecords(size))).sync(ID);
  await makeCoordinator(tab, installStrategy(tab, () => makeRecords(size))).sync(ID);
  return asCommitted(r1).datasetRevision;
}

/**
 * Make the NEXT call to a private installer method throw once, then behave normally. The private
 * methods (`markReclaiming`, `deleteRetiredManifest`) are ordinary prototype methods at runtime, so
 * the instance can be patched. This injects a single recoverable storage failure at the exact stage.
 */
function failNext(obj: object, key: string) {
  const orig = (obj as any)[key] as (...args: unknown[]) => Promise<unknown>;
  let armed = true;
  (obj as any)[key] = async (...args: unknown[]) => {
    if (armed) {
      armed = false;
      throw new DOMException('injected storage failure during reclamation', 'UnknownError');
    }
    return orig.apply(obj, args);
  };
  return {
    restore: () => {
      (obj as any)[key] = orig;
    },
  };
}

describe('P06-S3-R5 / Settlement B — final storage mutation outcome (production path)', () => {
  it('B-S1: a FAILED marker write is interrupted (not complete, not deferred); recoverable', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    const r1 = await retireOne(tab);

    // Fail the marker write for the next pass.
    const inject = failNext(tab.installer, 'markReclaiming');
    const first = await gcHook(tab, leader, outcomes)();
    inject.restore();

    // A failed mutation is NOT a successful complete pass and is NOT ordinary policy deferral.
    expect(first.attempted).toBe(true);
    expect(first.completed).toBe(false);
    expect(first.reclaimed).toBe(false);
    expect(first.status).toBe('interrupted');
    expect(first.stats.reclaimedRevisions).toBe(0);
    expect(first.stats.interruptedRevisions).toBe(1);
    expect(first.stats.deferred).toBe(0); // NOT miscounted as a policy deferral

    // Recoverable: the manifest is preserved (never deleted, no rows lost by the failed marker).
    expect(await tab.store.getManifest(REF, r1)).not.toBeNull();
    expect(await tab.store.countRecords(REF, r1)).toBe(20);

    // A subsequent eligible pass completes it.
    const done = await gcHook(tab, leader, outcomes)();
    expect(done.completed).toBe(true);
    expect(done.reclaimed).toBe(true);
    expect(done.stats.reclaimedRevisions).toBe(1);
    expect(await tab.store.getManifest(REF, r1)).toBeNull();
    await tab.store.close();
  });

  it('B-S2: a FAILED final manifest deletion is interrupted, manifest left marked reclaiming; recoverable', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    const r1 = await retireOne(tab);

    // Fail ONLY the final manifest deletion (rows are already gone by then).
    const inject = failNext(tab.installer, 'deleteRetiredManifest');
    const first = await gcHook(tab, leader, outcomes)();
    inject.restore();

    // Rows were actually deleted, but the revision was NOT reclaimed (manifest remains).
    expect(first.attempted).toBe(true);
    expect(first.completed).toBe(false);
    expect(first.reclaimed).toBe(false);
    expect(first.status).toBe('interrupted');
    expect(first.stats.reclaimedRevisions).toBe(0);
    expect(first.stats.interruptedRevisions).toBe(1);
    expect(first.stats.deferred).toBe(0); // NOT a policy deferral
    expect(first.stats.deletedRecordRows).toBeGreaterThan(0); // the rows WERE deleted (real work)

    // Incomplete + recoverable: the manifest still exists and carries the `reclaiming` marker (its
    // rows are gone, but it is never exposed as a valid complete view; a later pass finalizes it).
    const mid = await tab.store.getManifest(REF, r1);
    expect(mid).not.toBeNull();
    expect((mid as { reclaiming?: boolean }).reclaiming).toBe(true);

    // A subsequent eligible pass completes the reclamation (idempotent manifest removal).
    const done = await gcHook(tab, leader, outcomes)();
    expect(done.completed).toBe(true);
    expect(done.reclaimed).toBe(true);
    expect(done.stats.reclaimedRevisions).toBe(1);
    expect(await tab.store.getManifest(REF, r1)).toBeNull();
    await tab.store.close();
  });

  it('B-S3: cancellation BEFORE the final-mutation transaction starts ⇒ cancelled at before-manifest-delete; recoverable', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();

    const r1 = await retireOne(tab);

    // Abort exactly at the final-mutation boundary: the NAV delete is the LAST destructive phase
    // before the `if (opts.signal?.aborted) finish('cancelled', 'before-manifest-delete')` entry
    // check that guards the final-manifest-delete transaction. We interpose `deleteRevisionNav` so
    // that once it completes (rows are gone) the signal is aborted — the pass then observes
    // cancellation at the ENTRY to the final-mutation transaction and must NOT open it.
    const controller = new AbortController();
    const origNav: any = tab.store.deleteRevisionNav.bind(tab.store);
    let navArmed = true;
    (tab.store as any).deleteRevisionNav = async (...args: any[]) => {
      const n = await origNav(...args);
      if (navArmed) {
        navArmed = false;
        controller.abort();
      }
      return n;
    };

    const outcomes: PostPublishGcOutcome[] = [];
    const hook = createLeaderGatedGcHook(
      leader,
      (call) =>
        tab.hub.reclaimRetired(REF, {
          retentionMs: 0,
          isLeaseLive: () => 'unknown',
          authorize: call?.authorize,
          signal: controller.signal,
        }),
      (o) => outcomes.push(o),
    );
    const res = await hook(undefined, controller.signal);
    (tab.store as any).deleteRevisionNav = origNav;

    expect(res.attempted).toBe(true);
    expect(res.completed).toBe(false);
    expect(res.reclaimed).toBe(false);
    expect(res.status).toBe('cancelled');
    expect(res.stats.reclaimedRevisions).toBe(0);

    // The manifest is preserved (never deleted by an aborted pass) and stays recoverable.
    expect(await tab.store.getManifest(REF, r1)).not.toBeNull();

    // A subsequent eligible pass (no abort) completes it.
    const done = await gcHook(tab, leader, outcomes)();
    expect(done.completed).toBe(true);
    expect(done.reclaimed).toBe(true);
    expect(done.stats.reclaimedRevisions).toBe(1);
    expect(await tab.store.getManifest(REF, r1)).toBeNull();
    await tab.store.close();
  });

  it('B-S4: the `deferred` stat counts ONLY policy deferrals, never failed mutations', async () => {
    const tab = makeTab();
    const leader = makeLeader(tab, 'tab-a');
    await leader.tryAcquireLeadership();
    const outcomes: PostPublishGcOutcome[] = [];

    // Retire r1 (eligible at retentionMs=0) and r2 (which we then KEEP via a long retention window).
    const r1 = await makeCoordinator(tab, installStrategy(tab, () => makeRecords(20))).sync(ID);
    const r2 = await makeCoordinator(tab, installStrategy(tab, () => makeRecords(20))).sync(ID);
    void r2;
    // A third publish retires r2 as well; r1 is already eligible.
    await makeCoordinator(tab, installStrategy(tab, () => makeRecords(20))).sync(ID);

    // Run with a huge retention so BOTH retired revisions are policy-deferred (nothing failed).
    const hook = createLeaderGatedGcHook(
      leader,
      (call) =>
        tab.hub.reclaimRetired(REF, {
          retentionMs: 60_000,
          isLeaseLive: () => 'unknown',
          authorize: call?.authorize,
        }),
      (o) => outcomes.push(o),
    );
    const deferredPass = await hook();
    expect(deferredPass.completed).toBe(true);
    expect(deferredPass.reclaimed).toBe(false);
    expect(deferredPass.stats.deferred).toBe(2); // both kept for policy (retention window)
    expect(deferredPass.stats.interruptedRevisions).toBe(0);

    // Now run with retentionMs=0 but fail the first destructive ROW delete of r1 — a failed mutation
    // must be `interrupted`, NOT `deferred`.
    const r1b = asCommitted(r1).datasetRevision;
    const origRecords: any = tab.store.deleteRevisionRecords.bind(tab.store);
    let armed = true;
    (tab.store as any).deleteRevisionRecords = async (...args: any[]) => {
      if (armed) {
        armed = false;
        throw new DOMException('injected quota failure', 'QuotaExceededError');
      }
      return origRecords(...args);
    };
    const failed = await gcHook(tab, leader, outcomes)();
    (tab.store as any).deleteRevisionRecords = origRecords;

    expect(failed.completed).toBe(false);
    expect(failed.status).toBe('interrupted');
    expect(failed.stats.interruptedRevisions).toBe(1); // r1, failed mid-mutation
    // r1 was NOT deferred; only genuinely-kept revisions count as deferred. (With retentionMs=0 and
    // unknown lease, nothing is retained, so deferred is 0.)
    expect(failed.stats.deferred).toBe(0);
    // r1's manifest recoverable.
    expect(await tab.store.getManifest(REF, r1b)).not.toBeNull();
    await tab.store.close();
  });
});
