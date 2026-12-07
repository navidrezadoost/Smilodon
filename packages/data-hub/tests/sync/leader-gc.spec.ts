/**
 * P06-S2 × ADR-014 — Leader-gated GC integration.
 *
 * Verifies that a reclamation pass runs only as the authorized leader, that a second tab cannot run
 * GC while another leads, and — the crux of P06-S2 — that a frozen former leader whose grant went
 * stale is fenced out of GC even if it still believes it leads. Uses a real {@link ScopedHub} /
 * {@link SnapshotInstaller} so the reclamation path (and the ADR-014 active-pointer guard) is real,
 * not mocked.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator, runLeaderGc } from '../../src/sync/leader';
import { fakeLockManager, fakeChannelBus, REF, makeRecords } from '../helpers';

const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;

function makeHub() {
  const store = new IdbStore({
    databaseName: `p06-s2-gc-${Date.now()}-${Math.random()}`,
    schemaVersion: 2,
    factory: new IDBFactory(),
  });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function makeCoordinator(
  manager: ReturnType<typeof fakeLockManager>['manager'],
  bus: ReturnType<typeof fakeChannelBus>['factory'],
  getDb: () => Promise<IDBDatabase>,
  tabId: string,
  authEpoch: () => number,
) {
  return new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(manager, IDENTITY),
    channel: new RevisionChannel(bus, REF.scopeIdentity, tabId),
    getDb,
    authEpoch,
    now: () => 0,
  });
}

describe('P06-S2 × ADR-014 — leader-gated GC (runLeaderGc)', () => {
  it('runs reclamation as the leader and preserves the active revision', async () => {
    const { store, installer, gate, hub } = makeHub();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const leader = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-a', () => gate.currentGrant()!.epoch);

    // Two publications → the first is retired.
    const a = await installer.install(REF, [{ index: 0, records: makeRecords(20) }]);
    await installer.install(REF, [{ index: 0, records: makeRecords(25) }]);

    const res = await runLeaderGc(leader, {
      reclaim: () => hub.reclaimRetired(REF, { retentionMs: 0, isLeaseLive: () => 'unknown' }),
    });
    expect(res.outcome).toBe('ran');
    expect(res.ran).toBe(true);
    expect(res.result!.reclaimedRevisions).toContain(a.datasetRevision);

    const after = await hub.listRevisions(REF);
    expect(after.some((r) => r.state === 'COMMITTED_ACTIVE')).toBe(true);
    expect(after.some((r) => r.revision === a.datasetRevision)).toBe(false);
    await store.close();
  });

  it('a second tab does NOT run GC while another tab leads (not-leader)', async () => {
    const { store, installer, hub } = makeHub();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const a = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-a', () => 1);
    const b = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-b', () => 1);

    await installer.install(REF, [{ index: 0, records: makeRecords(10) }]);
    await installer.install(REF, [{ index: 0, records: makeRecords(12) }]);

    await a.tryAcquireLeadership(); // A holds the marker.
    // B tries to run GC but cannot acquire leadership; hold the lock to simulate A still leading.
    const res = await manager.request(`sm:leader:${IDENTITY}`, { mode: 'exclusive' }, async () =>
      runLeaderGc(b, { reclaim: () => hub.reclaimRetired(REF, { retentionMs: 0 }) }),
    );
    expect(res.outcome).toBe('not-leader');
    expect(res.ran).toBe(false);
    await store.close();
  });

  it('a frozen former leader whose grant is stale is fenced out of GC (fenced)', async () => {
    const { store, installer, gate, hub } = makeHub();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();

    // The lagging tab acquires leadership, then "freezes" while still thinking it leads.
    const lagging = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-lag', () => gate.currentGrant()!.epoch);
    await lagging.tryAcquireLeadership();

    // Another tab takes over (bumps the persisted epoch) — the lagging tab never observed it.
    const takeover = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-new', () => gate.currentGrant()!.epoch);
    expect(await takeover.tryAcquireLeadership()).not.toBeNull();

    // Prepare a reclaimable revision so we can prove GC did NOT run. The FIRST install becomes the
    // retired (reclaimable) revision once the second is published as the active revision.
    const retiredInstall = await installer.install(REF, [{ index: 0, records: makeRecords(8) }]);
    await installer.install(REF, [{ index: 0, records: makeRecords(9) }]);

    // The lagging tab still reports `leader`, but its epoch is stale → runLeaderGc must fence it and
    // must NOT invoke the reclaim callback.
    let reclaimCalls = 0;
    const res = await runLeaderGc(lagging, {
      reclaim: async () => {
        reclaimCalls += 1;
        return hub.reclaimRetired(REF, { retentionMs: 0 });
      },
      requireExistingLeadership: true,
    });
    expect(res.outcome).toBe('fenced');
    expect(res.ran).toBe(false);
    expect(reclaimCalls).toBe(0);

    // The retired revision is still present (GC never ran under the stale leader).
    const after = await hub.listRevisions(REF);
    expect(
      after.some((r) => r.revision === retiredInstall.datasetRevision && r.state === 'RETIRED'),
    ).toBe(true);
    await store.close();
  });

  it('the authorized takeover leader can run GC successfully', async () => {
    const { store, installer, gate, hub } = makeHub();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const first = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-1', () => gate.currentGrant()!.epoch);
    await first.tryAcquireLeadership();

    const takeover = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-2', () => gate.currentGrant()!.epoch);
    await takeover.tryAcquireLeadership();

    // First install becomes retired once the second is published active; it is the reclaimable one.
    const retiredInstall = await installer.install(REF, [{ index: 0, records: makeRecords(15) }]);
    await installer.install(REF, [{ index: 0, records: makeRecords(16) }]);

    const res = await runLeaderGc(takeover, {
      reclaim: () => hub.reclaimRetired(REF, { retentionMs: 0 }),
    });
    expect(res.outcome).toBe('ran');
    expect(res.result!.reclaimedRevisions).toContain(retiredInstall.datasetRevision);
    await store.close();
  });

  it('fences GC after the app is re-locked (auth-epoch change)', async () => {
    const { store, gate, hub } = makeHub();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const leader = makeCoordinator(manager, bus.factory, () => store.getDb(), 'tab-1', () => gate.currentGrant()?.epoch ?? 0);
    await leader.tryAcquireLeadership();

    gate.revoke(); // re-lock: auth epoch no longer matches the grant

    let reclaimCalls = 0;
    const res = await runLeaderGc(leader, {
      reclaim: async () => {
        reclaimCalls += 1;
        return hub.reclaimRetired(REF, { retentionMs: 0 });
      },
      requireExistingLeadership: true,
    });
    expect(res.outcome).toBe('fenced');
    expect(reclaimCalls).toBe(0);
    await store.close();
  });
});
