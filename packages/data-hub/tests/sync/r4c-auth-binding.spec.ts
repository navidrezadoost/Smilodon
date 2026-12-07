/**
 * P06-S3-R4 / R4-C — authorization bound to the exact target dataset/scope; async grant-ownership
 * boundary.
 *
 * Two deterministic contract guarantees:
 *
 *  1. **Dataset/scope binding.** A {@link ReclaimAuthorization} obtained for one (datasetKey,
 *     scopeIdentity) can NEVER authorize reclamation of another. {@link SnapshotInstaller.reclaimRetired}
 *     rejects a mismatch (carried `datasetKey`/`scopeIdentity`, or an unrelated `metaLeaderKey`) BEFORE
 *     any destructive work — no cross-dataset acceptance.
 *
 *  2. **Async grant-ownership.** {@link LeaderCoordinator.authorizeLeadership} captures the immutable
 *     grant BEFORE awaiting epoch validation, and rejects the result if the grant was superseded
 *     (replaced by a concurrent re-acquisition) or cleared (dispose/relinquish) while it awaited — so a
 *     late async result never acts on a stale/replacement grant. Compare-and-bump step-down is
 *     preserved (a superseded leader never announces a false vacancy).
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import type { ReclaimAuthorization } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator, StaleLeadershipError, NotLeaderError } from '../../src/sync/leader';
import { ScopeMismatchError } from '../../src/errors';
import { metaLeaderKey } from '../../src/storage/schema';
import type { DatasetRef } from '../../src/types';
import { fakeLockManager, fakeChannelBus, REF, makeRecords } from '../helpers';

const IDENTITY = `${REF.scopeIdentity}\u0000${REF.datasetKey}`;
/** A SECOND dataset in the SAME scope (a distinct reclamation target). */
const REF_OTHER: DatasetRef = { datasetKey: 'orders', scopeIdentity: REF.scopeIdentity };

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}

function makeTab(name = `p06-r4c-${Date.now()}-${Math.random()}`, factory = new IDBFactory()): Tab {
  const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function leader(tab: Tab, tabId: string, ref: DatasetRef = REF, manager = fakeLockManager().manager) {
  const identity = `${ref.scopeIdentity}\u0000${ref.datasetKey}`;
  return new LeaderCoordinator({
    ref,
    tabId,
    locks: new TabLocks(manager, identity),
    channel: new RevisionChannel(fakeChannelBus().factory, ref.scopeIdentity, tabId),
    getDb: () => tab.store.getDb(),
    authEpoch: () => tab.gate.currentGrant()?.epoch ?? 0,
    now: () => Date.now(),
  });
}

/** Install two revisions of `ref` (r1 retired, r2 active) so r1 is reclaimable with retentionMs=0. */
async function installTwo(tab: Tab, ref: DatasetRef = REF): Promise<{ r1: number; r2: number }> {
  const r1 = await tab.installer.install(ref, [{ index: 0, records: makeRecords(20) }]);
  const r2 = await tab.installer.install(ref, [{ index: 0, records: makeRecords(20) }]);
  return { r1: r1.datasetRevision, r2: r2.datasetRevision };
}

describe('P06-S3-R4 / R4-C — dataset/scope authorization binding', () => {
  it('C-1: grantForReclaim carries the authoritative datasetKey/scopeIdentity', async () => {
    const tab = makeTab();
    const a = leader(tab, 'tab-a');
    await a.tryAcquireLeadership();
    const auth = await a.grantForReclaim();
    expect(auth.datasetKey).toBe(REF.datasetKey);
    expect(auth.scopeIdentity).toBe(REF.scopeIdentity);
    expect(auth.metaKey).toBe(metaLeaderKey(REF.datasetKey, REF.scopeIdentity));
    await tab.store.close();
  });

  it('C-2: an authorization for dataset X REJECTED (before mutation) when applied to dataset Y', async () => {
    const tab = makeTab();
    // Leadership for the OTHER dataset.
    const a = leader(tab, 'tab-a', REF_OTHER);
    await a.tryAcquireLeadership();
    const authX = await a.grantForReclaim();

    // Two revisions of REF_OTHER and of REF; the wrong-dataset pass targets REF.
    await installTwo(tab, REF_OTHER);
    const refState = await installTwo(tab, REF);

    // Attempt to reclaim REF using REF_OTHER's authorization → must be rejected before any deletion.
    await expect(
      tab.installer.reclaimRetired(REF, {
        retentionMs: 0,
        isLeaseLive: () => 'unknown',
        authorize: authX,
      }),
    ).rejects.toBeInstanceOf(ScopeMismatchError);

    // Nothing was deleted: the retired REF revision is still present.
    const manifests = await tab.store.listManifests(REF);
    expect(manifests.some((m) => m.datasetRevision === refState.r1)).toBe(true);
    await tab.store.close();
  });

  it('C-3: a manually forged authorization with an unrelated metaLeaderKey is rejected before mutation', async () => {
    const tab = makeTab();
    const a = leader(tab, 'tab-a', REF);
    await a.tryAcquireLeadership();
    const real = await a.grantForReclaim();
    const refState = await installTwo(tab, REF);

    // Same epoch, but the metaKey of a DIFFERENT dataset/scope (an unrelated metaLeaderKey).
    const forged: ReclaimAuthorization = {
      ...real,
      metaKey: metaLeaderKey('evil-dataset', 'other-scope'),
      datasetKey: undefined,
      scopeIdentity: undefined,
    };
    await expect(
      tab.installer.reclaimRetired(REF, { retentionMs: 0, isLeaseLive: () => 'unknown', authorize: forged }),
    ).rejects.toBeInstanceOf(ScopeMismatchError);

    const manifests = await tab.store.listManifests(REF);
    expect(manifests.some((m) => m.datasetRevision === refState.r1)).toBe(true);
    await tab.store.close();
  });

  it('C-4: a matching authorization (dataset + scope + prefix) is accepted and reclaims', async () => {
    const tab = makeTab();
    const a = leader(tab, 'tab-a', REF);
    await a.tryAcquireLeadership();
    const auth = await a.grantForReclaim();
    const { r1 } = await installTwo(tab, REF);

    const res = await tab.installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      authorize: auth,
    });
    expect(res.status).toBe('complete');
    expect(res.reclaimedRevisions).toContain(r1);
    await tab.store.close();
  });
});

describe('P06-S3-R4 / R4-C — async grant-ownership boundary', () => {
  /**
   * Interpose on `coordinator.epoch.validate` so a callback runs WHILE authorizeLeadership is
   * awaiting validation (deterministic async boundary, no timers).
   */
  function interposeValidate(coord: LeaderCoordinator, during: () => void) {
    const epoch = coord.epoch;
    const orig = epoch.validate.bind(epoch);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (epoch as any).validate = async (ref: DatasetRef, expected: number) => {
      const res = await orig(ref, expected);
      during();
      return res;
    };
  }

  it('C-5: authorizeLeadership rejects when the grant is CLEARED (dispose) during async validation', async () => {
    const tab = makeTab();
    const a = leader(tab, 'tab-a');
    await a.tryAcquireLeadership();

    interposeValidate(a, () => a.dispose()); // cleared during the await

    await expect(a.authorizeLeadership()).rejects.toBeInstanceOf(NotLeaderError);
    await tab.store.close();
  });

  it('C-6: authorizeLeadership rejects when a concurrent re-acquisition REPLACES the grant mid-await', async () => {
    const factory = new IDBFactory();
    const name = `p06-r4c-replace-${Date.now()}-${Math.random()}`;
    const tab = makeTab(name, factory);
    const a = leader(tab, 'tab-a');
    await a.tryAcquireLeadership();
    const grantAtStart = a.currentGrant!;

    // While A validates, a concurrent path replaces A's installed grant (simulated by re-acquiring
    // the same coordinator — a stale grant object replaced by a fresh one).
    interposeValidate(a, () => {
      // Simulate replacement: install a *different* grant object (as if re-acquired) while awaiting.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (a as any).grant = { ...grantAtStart, authEpoch: grantAtStart.authEpoch };
    });

    // The validated grant is no longer the installed one ⇒ superseded ⇒ reject (never act on it).
    await expect(a.authorizeLeadership()).rejects.toBeInstanceOf(NotLeaderError);
    await tab.store.close();
  });

});
