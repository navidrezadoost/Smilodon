/**
 * P06-S3-R5 / Settlement C — async lifecycle ownership.
 *
 * The captured-grant correction in `authorizeLeadership` (R4-C) is accepted. This suite proves the
 * SAME ownership principle for the remaining async lifecycle transitions:
 *
 *  - `tryAcquireLeadership` — an acquisition started under an obsolete lifecycle must NOT install a
 *    grant, transition the state machine, or announce leadership after a disposal that occurred while
 *    the (async) lock+bump was in flight;
 *  - `resumeLeadership` — a resume whose grant was REPLACED/cleared (relinquish) or whose tab was
 *    DISPOSED while the (async) re-validation was in flight must NOT resurrect an obsolete grant or
 *    overwrite the replacement grant;
 *  - `relinquish` — a step-down whose tab was DISPOSED during the (async) compare-and-bump must NOT
 *    announce vacancy or resurrect leader-ish state.
 *
 * The epoch model and compare-and-bump are preserved; these are the smallest ownership guards. We
 * deterministically park each method INSIDE its async IndexedDB call via a controllable `getDb` so
 * the concurrent lifecycle event is applied at an exact interleaving.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator } from '../../src/sync/leader';
import { fakeLockManager, fakeChannelBus } from '../helpers';
import type { DatasetRef } from '../../src/types';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;

/** A promise + manual release (a one-shot gate). */
function gate(): { wait: Promise<void>; open: () => void } {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
}

/**
 * A one-shot gate the harness `getDb` awaits to park a lifecycle method at its first async boundary.
 */
function makeTab(name = `p06-r5c-${Date.now()}-${Math.random()}`, factory = new IDBFactory()) {
  const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
  return { store };
}

/**
 * Build a coordinator whose `getDb` can be paused exactly once on demand. The real epoch methods
 * (`bump`, `validate`, `compareAndBump`) each call `getDb()` first, so pausing `getDb` parks the
 * method at its very first async boundary — the exact interleaving the ownership guard must handle.
 */
function makeHarness(opts: { locks: ReturnType<typeof fakeLockManager>['manager']; bus: ReturnType<typeof fakeChannelBus>; store: IdbStore; onLeaderChanged?: (id: string) => void }): {
  coordinator: LeaderCoordinator;
  store: IdbStore;
  arm: () => void;
  /** Resolves once the armed `getDb` is actually entered (the method is parked at its async boundary). */
  reached: Promise<void>;
  release: () => void;
} {
  const pause = gate();
  const reachedGate = gate();
  let armed = false;
  const channel = new RevisionChannel(opts.bus.factory, REF.scopeIdentity, 'tab-1');
  if (opts.onLeaderChanged) {
    // Observe leadership announcements from a separate tab (the bus does not echo to the sender).
    const observer = new RevisionChannel(opts.bus.factory, REF.scopeIdentity, 'observer');
    observer.subscribe((m) => {
      if (m.type === 'leader-changed') opts.onLeaderChanged!(m.leaderTabId);
    });
  }
  const coordinator = new LeaderCoordinator({
    ref: REF,
    tabId: 'tab-1',
    locks: new TabLocks(opts.locks, IDENTITY),
    channel,
    getDb: async () => {
      if (armed) {
        armed = false;
        reachedGate.open();
        await pause.wait;
      }
      return opts.store.getDb();
    },
    authEpoch: () => 1,
    now: () => 0,
  });
  return {
    coordinator,
    store: opts.store,
    arm: () => {
      armed = true;
    },
    reached: reachedGate.wait,
    release: () => pause.open(),
  };
}

describe('P06-S3-R5 / Settlement C — async lifecycle ownership', () => {
  it('C-1: disposal DURING acquisition installs no grant, announces no leadership, and never leaves disposed', async () => {
    const { store } = makeTab();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const announcements: string[] = [];
    const h = makeHarness({ locks: manager, bus, store, onLeaderChanged: (id) => announcements.push(id) });

    // Pause the acquisition at its first async DB boundary (the epoch bump's getDb).
    h.arm();
    const acquiring = h.coordinator.tryAcquireLeadership();
    // Wait until the acquisition is ACTUALLY parked inside its DB call, then DISPOSE.
    await h.reached;
    h.coordinator.dispose();
    expect(h.coordinator.state).toBe('disposed');
    // Release the parked DB call; the acquisition resumes under a disposed lifecycle.
    h.release();

    const grant = await acquiring;
    // No grant is returned/installed, no leadership was announced, and the tab is still disposed.
    expect(grant).toBeNull();
    expect(h.coordinator.currentGrant).toBeNull();
    expect(h.coordinator.state).toBe('disposed');
    // The only announcement (if any) must never be a leadership claim by this tab AFTER disposal.
    // (A bump may have committed, but no `leader-changed` with this tab's id is emitted on install.)
    expect(announcements).not.toContain('tab-1');

    await store.close();
  });

  it('C-2: a resume whose grant was REPLACED (relinquish) does not resurrect the obsolete grant', async () => {
    const { store } = makeTab();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const h = makeHarness({ locks: manager, bus, store });

    await h.coordinator.tryAcquireLeadership();
    expect(h.coordinator.state).toBe('leader');
    h.coordinator.suspend();
    expect(h.coordinator.state).toBe('suspended');

    // Pause resume at its async re-validation boundary, then RELINQUISH (clears the grant) while it
    // awaits — this "replaces" the grant with none.
    h.arm();
    const resuming = h.coordinator.resumeLeadership();
    await h.reached;
    await h.coordinator.relinquish();
    h.release();

    const resumed = await resuming;
    // The resume must NOT resurrect the obsolete grant or become leader.
    expect(resumed).toBe(false);
    expect(h.coordinator.isLeader()).toBe(false);
    expect(h.coordinator.currentGrant).toBeNull();
    // And a leader-only action is rejected (nothing was resurrected).
    await expect(h.coordinator.authorizeLeadership()).rejects.toBeTruthy();

    await store.close();
  });

  it('C-3: disposal DURING resume does not transition out of disposed (stays disposed, returns false)', async () => {
    const { store } = makeTab();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const h = makeHarness({ locks: manager, bus, store });

    await h.coordinator.tryAcquireLeadership();
    h.coordinator.suspend();

    h.arm();
    const resuming = h.coordinator.resumeLeadership();
    await h.reached;
    h.coordinator.dispose();
    expect(h.coordinator.state).toBe('disposed');
    h.release();

    const resumed = await resuming;
    // No illegal transition out of `disposed` (would have thrown), no grant resurrected.
    expect(resumed).toBe(false);
    expect(h.coordinator.state).toBe('disposed');
    expect(h.coordinator.currentGrant).toBeNull();

    await store.close();
  });

  it('C-4: disposal DURING relinquish announces NO vacancy and does not resurrect state', async () => {
    const { store } = makeTab();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const announcements: string[] = [];
    const h = makeHarness({ locks: manager, bus, store, onLeaderChanged: (id) => announcements.push(id) });

    await h.coordinator.tryAcquireLeadership();
    // Drain the acquisition announcement from the observer log so we only inspect the step-down.
    announcements.length = 0;

    // Pause the step-down at the compare-and-bump boundary, then dispose while it is in flight.
    h.arm();
    const stepping = h.coordinator.relinquish();
    await h.reached;
    h.coordinator.dispose();
    expect(h.coordinator.state).toBe('disposed');
    h.release();
    await stepping;

    // The disposed tab must NOT announce a vacancy for a term it no longer owns.
    expect(announcements).not.toContain('');
    expect(h.coordinator.state).toBe('disposed');
    expect(h.coordinator.currentGrant).toBeNull();

    await store.close();
  });

  it('C-5 (control): a normal acquisition installs a grant and announces leadership', async () => {
    // Sanity: without an interleaved lifecycle event, acquisition behaves exactly as before — proving
    // the ownership guards do not weaken the happy path.
    const { store } = makeTab();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const announcements: string[] = [];
    const h = makeHarness({ locks: manager, bus, store, onLeaderChanged: (id) => announcements.push(id) });

    const grant = await h.coordinator.tryAcquireLeadership();
    expect(grant).not.toBeNull();
    expect(h.coordinator.state).toBe('leader');
    expect(h.coordinator.currentGrant).not.toBeNull();
    expect(announcements).toContain('tab-1');

    await store.close();
  });
});
