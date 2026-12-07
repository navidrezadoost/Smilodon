/**
 * P06-S3-LC-01 / LC-02 — Superseded lifecycle operations & safe async validation ownership.
 *
 * These close the LAST lifecycle-ownership defect left by R5 Settlement C. R5 proved that a
 * DISPOSED-during-await operation is harmless, but it gated only on "not disposed" plus
 * `canTransition('follower')`. The gate directive (SM-V2-P06-LC-01) identifies the remaining hole:
 *
 *   A valid REPLACEMENT leader (installed by a concurrent relinquish + re-acquire) may legally be in
 *   a state (`relinquishing`) from which `→ follower` is allowed. A superseded `resumeLeadership()`
 *   (or `relinquish()`) resolving after that replacement was installed must NOT therefore steal the
 *   replacement's transition, clobber its grant, or emit an obsolete leadership/vacancy announcement.
 *   Checking `canTransition('follower')` alone is insufficient — ownership is decided by GRANT
 *   IDENTITY, not transition legality.
 *
 *   LC-02 additionally requires `validate()` to use the capture-before-await pattern so a validation
 *   in flight across a disposal / replacement never dereferences a cleared grant, never validates a
 *   different replacement grant, and never reports a superseded lifecycle as authorized.
 *
 * Each test installs an ACTUAL replacement grant (a fresh acquisition under a newer epoch), not
 * merely a cleared grant. Parking is deterministic via a controllable `getDb`: the empty-epoch `bump`
 * that tryAcquire runs under the brief lock is a fast, empty read-modify-write, so parking the
 * first `getDb` call lands every acquire inside its *synchronous* critical section. The two lease
 * transitions LC-01 exercises (`relinquishing`→`follower`, `follower`→`candidate`) are legal in the
 * state machine, so a replacement leader can be driven into them exactly as a concurrent tab would.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { RevisionChannel, TabLocks, type LockManagerLike } from '../../src/sync/cross-tab';
import { LeaderCoordinator } from '../../src/sync/leader';
import { fakeChannelBus } from '../helpers';
import type { DatasetRef } from '../../src/types';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;

/** A one-shot gate: `wait` resolves when `open()` is called. */
function gate(): { wait: Promise<void>; open: () => void } {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
}

/**
 * A minimal, correct-enough LockManager (same model as `cross-tab.spec.ts`): exclusive locks queue;
 * `ifAvailable` never queues; every request delivers its callback synchronously once granted. The
 * coordinator's `tryAcquireLeadership` uses only a brief `ifAvailable` critical section, so this
 * never contends with the parking done through `getDb`.
 */
function fakeLockManager(): LockManagerLike {
  const held: Array<{ name: string; mode: 'exclusive' | 'shared' }> = [];
  const waiters: Array<() => void> = [];
  const conflicts = (name: string, mode: 'exclusive' | 'shared') =>
    held.some((h) => h.name === name && (h.mode === 'exclusive' || mode === 'exclusive'));
  return {
    async request(name, options, callback) {
      const mode = options.mode ?? 'exclusive';
      if (options.ifAvailable && conflicts(name, mode)) return callback(null as never);
      while (!options.ifAvailable && conflicts(name, mode)) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
      const token = { name, mode };
      held.push(token);
      try {
        return await callback({ name, mode });
      } finally {
        const i = held.indexOf(token);
        if (i >= 0) held.splice(i, 1);
        waiters.splice(0).forEach((w) => w());
      }
    },
  };
}

function makeStore(name = `p06-lc01-${Date.now()}-${Math.random()}`) {
  return new IdbStore({ databaseName: name, schemaVersion: 2, factory: new IDBFactory() });
}

interface Harness {
  coordinator: LeaderCoordinator;
  /** Park the NEXT `getDb` call (used to suspend a lifecycle op inside its async boundary). */
  armDb: () => void;
  /** Resolves once the armed `getDb` has been reached (the op is now parked). */
  dbReached: Promise<void>;
  /** Release the parked `getDb` so the operation resumes. */
  releaseDb: () => void;
}

function makeCoordinator(opts: {
  bus: ReturnType<typeof fakeChannelBus>;
  store: IdbStore;
  tabId?: string;
  onLeaderChanged?: (id: string) => void;
}): Harness {
  const parkDb = gate();
  const reachedDb = gate();
  const tabId = opts.tabId ?? 'tab-1';
  const channel = new RevisionChannel(opts.bus.factory, REF.scopeIdentity, tabId);
  if (opts.onLeaderChanged) {
    const observer = new RevisionChannel(opts.bus.factory, REF.scopeIdentity, 'observer');
    observer.subscribe((m) => {
      if (m.type === 'leader-changed') opts.onLeaderChanged!(m.leaderTabId);
    });
  }
  let armedDb = false;
  let dbArmedConsumed = false;
  const coordinator = new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(fakeLockManager(), IDENTITY),
    channel,
    getDb: async () => {
      if (armedDb && !dbArmedConsumed) {
        dbArmedConsumed = true;
        reachedDb.open();
        await parkDb.wait;
      }
      return opts.store.getDb();
    },
    authEpoch: () => 1,
    now: () => 0,
  });
  return {
    coordinator,
    armDb: () => {
      armedDb = true;
    },
    dbReached: reachedDb.wait,
    releaseDb: () => parkDb.open(),
  };
}

/** Direct handle on the (module-private) state machine to model a *concurrent* tab's step-down. */
function machineState(coordinator: LeaderCoordinator): string {
  return (coordinator as unknown as { machine: { current: string } }).machine.current;
}
function setMachineState(coordinator: LeaderCoordinator, state: string): void {
  (coordinator as unknown as { machine: { current: string } }).machine.current = state;
}

describe('P06-S3-LC-01 — superseded lifecycle operations (actual replacement grant)', () => {
  it('LC-01-A: an obsolete resume does NOT steal the replacement leader → follower transition, and announces nothing', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const announcements: string[] = [];
    const { coordinator, armDb, dbReached, releaseDb } = makeCoordinator({
      bus,
      store,
      onLeaderChanged: (id) => announcements.push(id),
    });

    // 1. Acquire leadership under epoch E.
    const g1 = await coordinator.tryAcquireLeadership();
    expect(g1).not.toBeNull();
    expect(coordinator.state).toBe('leader');

    // 2. Suspend, then START an asynchronous resume and SUSPEND it inside its epoch validation.
    coordinator.suspend();
    expect(coordinator.state).toBe('suspended');
    armDb();
    const resuming = coordinator.resumeLeadership();
    await dbReached; // the obsolete resume is now parked mid-validation
    announcements.length = 0; // ignore the initial acquisition's announcement

    // 3. Supersede: a concurrent tab-relinquish moves the lifecycle off `suspended`, then a fresh
    //    acquisition (this coordinator, as the "replacement" tab would) installs a newer grant.
    setMachineState(coordinator, 'follower');
    const g2 = await coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();
    expect(g2).not.toBe(g1); // the replacement is a DISTINCT grant identity
    expect(g2!.leaderEpoch).toBeGreaterThan(g1!.leaderEpoch);
    expect(coordinator.state).toBe('leader');

    // 4. Drive the replacement into `relinquishing` (a state from which `→ follower` IS legal) so an
    //    obsolete `canTransition('follower')` guard would let the superseded resume transition it.
    setMachineState(coordinator, 'relinquishing');
    expect(coordinator.state).toBe('relinquishing');
    expect(coordinator.machine.canTransition('follower')).toBe(true); // the trap
    announcements.length = 0;

    // 5. Resume the OBSOLETE operation.
    releaseDb();
    const resumed = await resuming;

    // 6. The replacement remains installed; the obsolete resume did not clobber it or steal a state.
    expect(resumed).toBe(false);
    expect(coordinator.state).toBe('relinquishing'); // NOT stolen → follower
    expect(coordinator.currentGrant).toBe(g2); // grant untouched
    // A leader in `relinquishing` cannot act; the rejection is NotLeaderError, proving the
    // replacement's authority is governed by its own lifecycle, not the superseded op.
    await expect(coordinator.authorizeLeadership()).rejects.toMatchObject({ name: 'NotLeaderError' });

    // 7. No obsolete leadership or vacancy announcement after the replacement was acquired.
    expect(announcements).not.toContain('tab-1');
    expect(announcements).not.toContain('');

    await store.close();
  });

  it('LC-01-A2 (control): the replacement leader is still authorized when in a leader-capable state', async () => {
    // Same interleaving, but the replacement stays a live `leader` (not driven to `relinquishing`):
    // the still-current replacement must remain fully authorized after the obsolete resume resolves.
    const store = makeStore();
    const bus = fakeChannelBus();
    const { coordinator, armDb, dbReached, releaseDb } = makeCoordinator({ bus, store });

    await coordinator.tryAcquireLeadership();
    coordinator.suspend();
    armDb();
    const resuming = coordinator.resumeLeadership();
    await dbReached;

    setMachineState(coordinator, 'follower');
    const g2 = await coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();
    expect(coordinator.state).toBe('leader');

    releaseDb();
    const resumed = await resuming;

    expect(resumed).toBe(false); // obsolete resume did not resurrect its grant
    expect(coordinator.state).toBe('leader'); // replacement untouched
    expect(coordinator.currentGrant).toBe(g2);
    // The replacement is authorized (returns its own grant, not the obsolete one).
    const authorized = await coordinator.authorizeLeadership();
    expect(authorized).toBe(g2);

    await store.close();
  });

  it('LC-01-B: an obsolete relinquish does NOT clear/clobber a replacement grant, steal a transition, or announce vacancy', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const announcements: string[] = [];
    const { coordinator, armDb, dbReached, releaseDb } = makeCoordinator({
      bus,
      store,
      onLeaderChanged: (id) => announcements.push(id),
    });

    // 1. Acquire leadership under epoch E.
    const g1 = await coordinator.tryAcquireLeadership();
    expect(g1).not.toBeNull();
    expect(coordinator.state).toBe('leader');
    announcements.length = 0;

    // 2. START a relinquish and SUSPEND it inside its compare-and-bump boundary (the getDb park lands
    //    on compareAndBump's getDb). The state is now `relinquishing`; the grant is still g1.
    armDb();
    const stepping = coordinator.relinquish();
    await dbReached;
    expect(coordinator.state).toBe('relinquishing');
    expect(coordinator.currentGrant).toBe(g1);

    // 3. Install an ACTUAL replacement grant while the relinquish is parked: a fresh acquisition (the
    //    replacement tab re-uses the freed lifecycle). `relinquishing → candidate` is legal, so a
    //    fresh acquisition installs a replacement grant under a newer epoch.
    setMachineState(coordinator, 'candidate');
    const g2 = await coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();
    expect(g2).not.toBe(g1);
    expect(g2!.leaderEpoch).toBeGreaterThan(g1!.leaderEpoch);
    expect(coordinator.state).toBe('leader');
    announcements.length = 0; // ignore the replacement's own leadership announcement

    // 4. Resume the OBSOLETE relinquish.
    releaseDb();
    await stepping;

    // 5. The replacement remains leader and authorized; the obsolete relinquish left it untouched.
    expect(coordinator.isLeader()).toBe(true);
    expect(coordinator.currentGrant).toBe(g2);
    const authorized = await coordinator.authorizeLeadership();
    expect(authorized).toBe(g2);
    // 6. No vacancy announcement was emitted by the superseded operation.
    expect(announcements).not.toContain('');

    await store.close();
  });
});

describe('P06-S3-LC-02 — safe asynchronous validation (capture-before-await)', () => {
  it('LC-02-A: disposal DURING validate() does not dereference a cleared grant or report authorization', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const { coordinator, armDb, dbReached, releaseDb } = makeCoordinator({ bus, store });

    expect(await coordinator.tryAcquireLeadership()).not.toBeNull();

    // Park validate() inside its epoch read, then DISPOSE (clears the grant) while it awaits.
    armDb();
    const validating = coordinator.validate();
    await dbReached;
    coordinator.dispose();
    expect(coordinator.state).toBe('disposed');
    expect(coordinator.currentGrant).toBeNull();
    releaseDb();

    // The validation must resolve false (superseded/disposed), not throw and not report authorized.
    await expect(validating).resolves.toBe(false);

    await store.close();
  });

  it('LC-02-B: a validation in flight across a REPLACEMENT grant never validates the other grant', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const { coordinator, armDb, dbReached, releaseDb } = makeCoordinator({ bus, store });

    expect(await coordinator.tryAcquireLeadership()).not.toBeNull();

    // Park validate() at its epoch read, then install an ACTUAL replacement grant while it awaits.
    armDb();
    const validating = coordinator.validate();
    await dbReached;

    // Relinquish g1 and acquire g2 (a newer epoch) — replace the installed grant entirely.
    await coordinator.relinquish();
    const g2 = await coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();
    expect(coordinator.currentGrant).toBe(g2);

    releaseDb();
    // The obsolete validation captured g1 and must not bless the replacement: it resolves false.
    await expect(validating).resolves.toBe(false);

    // The replacement itself validates correctly (its own grant is current & authorized).
    expect(await coordinator.validate()).toBe(true);
    const authorized = await coordinator.authorizeLeadership();
    expect(authorized).toBe(g2);

    await store.close();
  });

  it('LC-02-C: authorizeLeadership capture-before-await rejects a superseded grant (no other-grant authorization)', async () => {
    // The authoritative action guard already captured the grant identity (R4-C); this proves the
    // boundary explicitly for the LC scope: an authorization in flight across a replacement rejects
    // instead of authorizing the replacement grant.
    const store = makeStore();
    const bus = fakeChannelBus();
    const { coordinator, armDb, dbReached, releaseDb } = makeCoordinator({ bus, store });

    expect(await coordinator.tryAcquireLeadership()).not.toBeNull();
    armDb();
    const authorizing = coordinator.authorizeLeadership();
    // Attach the rejection handler NOW so the parked promise is never "unhandled".
    const settled = authorizing.then(
      (v) => ({ ok: true as const, v }),
      (e) => ({ ok: false as const, e: e as Error }),
    );
    await dbReached;

    await coordinator.relinquish();
    const g2 = await coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();

    releaseDb();
    const outcome = await settled;
    // A superseded authorization is rejected with a leadership error (NotLeader / StaleLeadership),
    // never resolved to a different (replacement) grant.
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.e.name).toMatch(/NotLeaderError|StaleLeadershipError/);
    // The replacement remains the authorized grant (its own, not the superseded one).
    expect(coordinator.currentGrant).toBe(g2);
    const ok = await coordinator.authorizeLeadership();
    expect(ok).toBe(g2);

    await store.close();
  });
});
