/**
 * P06-S3 — Fencing analysis, empirical evidence (S3).
 *
 * The S3 authorization question is *not* "can a follower act" (P06-S2 proves that), but: **is the
 * destructive GC mutation boundary safe when there are multiple leaders / a racing publish / two GC
 * passes coinciding?** The directive's warning is: "a preflight authorization check alone is not
 * sufficient evidence of stale-leader safety." The load-bearing safety fence is *not* the preflight
 * epoch read — it is the **ADR-014 active-pointer guard re-read inside each deletion transaction**
 * (`reclaimRetired`'s `guard`, invoked at the start of every `deleteRangeBatched` batch txn). These
 * tests exercise the *real* deletion primitive (fake-indexeddb) and the *real* coordinator to show
 * the destructive mutation boundary is safe under the exact races S3 must rule out.
 *
 * They complement — not replace — the P06-S2 leader-gated tests; they target the concurrent-mutation
 * boundary, using TWO independent `SnapshotInstaller` instances over the SAME database (the closest
 * single-process analogue of two tabs, each with its own connection).
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator, runLeaderGc, StaleLeadershipError } from '../../src/sync/leader';
import { fakeLockManager, fakeChannelBus, REF, makeRecords } from '../helpers';

const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;

/** Two installers over the SAME database → the closest analogue of two tabs (two connections). */
function makeTabs() {
  const factory = new IDBFactory();
  const name = `p06-s3-${Date.now()}-${Math.random()}`;
  const mk = () => {
    const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
  };
  return { a: mk(), b: mk() };
}

function coordinator(
  tabs: ReturnType<typeof makeTabs>,
  which: 'a' | 'b',
  manager: ReturnType<typeof fakeLockManager>['manager'],
  factory: ReturnType<typeof fakeChannelBus>['factory'],
  tabId: string,
) {
  const t = tabs[which];
  return new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(manager, IDENTITY),
    channel: new RevisionChannel(factory, REF.scopeIdentity, tabId),
    getDb: () => t.store.getDb(),
    authEpoch: () => t.gate.currentGrant()!.epoch,
    now: () => 0,
  });
}

describe('P06-S3 — fencing: concurrent GC mutation-boundary safety (empirical)', () => {
  it('S3-C1: a stale (fenced) leader cannot run a GC pass — authorize() rejects before any deletion', async () => {
    const tabs = makeTabs();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    // tab A becomes leader.
    const a = coordinator(tabs, 'a', manager, bus.factory, 'tab-a');
    const grantA = await a.tryAcquireLeadership();
    expect(grantA).not.toBeNull();

    // tab B takes over (A's lock silently lost, e.g. frozen): B bumps the epoch.
    const b = coordinator(tabs, 'b', manager, bus.factory, 'tab-b');
    const grantB = await b.tryAcquireLeadership();
    expect(grantB).not.toBeNull();
    expect(grantB!.leaderEpoch).toBeGreaterThan(grantA!.leaderEpoch);

    // A still *thinks* it leads. runLeaderGc with requireExistingLeadership must be fenced out.
    let reclaimed = false;
    const res = await runLeaderGc(a, {
      requireExistingLeadership: true,
      reclaim: async () => {
        reclaimed = true;
        return 'ran';
      },
    });
    expect(res.outcome).toBe('fenced');
    expect(res.ran).toBe(false);
    expect(reclaimed).toBe(false); // reclaim() was NEVER invoked
    // And authorizeLeadership directly throws a StaleLeadershipError for the stale grant.
    await expect(a.authorizeLeadership()).rejects.toBeInstanceOf(StaleLeadershipError);
  });

  it('S3-C2: two independent GC passes over the same retiring set converge — active revision and its ancestors survive; every retired revision is fully gone', async () => {
    const tabs = makeTabs();
    // Three publications on tab A → r1, r2 retired; r3 active.
    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(30) }]);
    const r2 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(30) }]);
    const r3 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(30) }]);

    // Two GC passes started together (simulating a stale leader + current leader both reaching the
    // mutation boundary). Both use retentionMs=0 so r1/r2 are reclaimable.
    const opts = { retentionMs: 0, isLeaseLive: () => 'unknown' as const };
    const [ga, gb] = await Promise.all([
      tabs.a.installer.reclaimRetired(REF, opts),
      tabs.b.installer.reclaimRetired(REF, opts),
    ]);

    // Convergence: the union of reclaimed revisions is exactly {r1, r2}; but the *active* r3 must
    // never appear in either result and must still be readable in full.
    //
    // Overlap note (empirically observed): both passes may *report* the same revision when they
    // interleave inside one pass — pass A deletes r1's rows + manifest; pass B had already read r1
    // as a reclaimable candidate BEFORE A removed the manifest, rejects it as "not the active
    // pointer", then finds the manifest gone in its own `deleteRetiredManifest` (which returns
    // `true` for "already gone → idempotent no-op"). This is SAFE and idempotent: the rows for r1
    // are physically deleted exactly once (`deletedRecordRows` sums to the true row count, never
    // 2×), and a "reclaimed" report for an already-gone revision is a no-op, never a second
    // destructive act. We therefore assert UNIQUE-row accounting, not unique-report accounting.
    const reclaimed = new Set([...ga.reclaimedRevisions, ...gb.reclaimedRevisions]);
    expect(reclaimed.has(r3.datasetRevision)).toBe(false);
    expect(reclaimed.has(r1.datasetRevision)).toBe(true);
    expect(reclaimed.has(r2.datasetRevision)).toBe(true);
    // Physically deleted exactly-once: together the passes removed precisely r1+r2's rows (30+30).
    expect(ga.deletedRecordRows + gb.deletedRecordRows).toBe(60);

    // Active revision fully intact, manifest+rows resolvable.
    const live = await tabs.a.store.getActiveManifest(REF);
    expect(live!.datasetRevision).toBe(r3.datasetRevision);
    expect(await tabs.a.store.countRecords(REF, r3.datasetRevision)).toBe(30);
    const ok = await tabs.a.store.resolveByKeys(REF, r3.datasetRevision, ['r000001', 'r000029']);
    expect(ok.size).toBe(2);

    // Retired revisions' rows are gone.
    expect(await tabs.a.store.getManifest(REF, r1.datasetRevision)).toBeNull();
    expect(await tabs.a.store.getManifest(REF, r2.datasetRevision)).toBeNull();

    await tabs.a.store.close();
    await tabs.b.store.close();
  });

  it('S3-C3: GC racing a publish never deletes the revision the publish just made active (active-pointer guard holds under interleaving)', async () => {
    const tabs = makeTabs();
    const r1 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    // r2 retires r1.
    const r2 = await tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);

    // Kick a GC pass (retentionMs=0) and a *new* publish concurrently. The publish (r3) retires r2
    // and makes r3 active. Whatever the interleaving, r3 (and r2) must end up correct and r1 gone.
    const gcP = tabs.b.installer.reclaimRetired(REF, { retentionMs: 0, isLeaseLive: () => 'unknown' });
    const pubP = tabs.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    const [, r3] = await Promise.all([gcP, pubP]);

    const live = await tabs.a.store.getActiveManifest(REF);
    expect(live!.datasetRevision).toBe(r3.datasetRevision);
    // The active revision resolves fully — GC never stripped an active/interdependent revision.
    expect(await tabs.a.store.countRecords(REF, r3.datasetRevision)).toBe(40);
    // r1 (the original retired revision) was reclaimed.
    expect(await tabs.a.store.getManifest(REF, r1.datasetRevision)).toBeNull();
    // r2 was retired by r3's publish; because GC ran concurrently it may still be present (retention
    // timing) but it is NEVER active and NEVER the resolved view of r3.
    const view = await tabs.a.store.countRecords(REF, r3.datasetRevision);
    expect(view).toBe(40);

    await tabs.a.store.close();
    await tabs.b.store.close();
  });
});
