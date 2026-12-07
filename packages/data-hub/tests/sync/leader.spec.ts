/**
 * P06-S2 — Leader failover & frozen-tab recovery.
 *
 * Validates the leader lifecycle state machine, the persisted fencing epoch, and the
 * {@link LeaderCoordinator} — with particular attention to the failure mode P06-S2 exists to fix: a
 * tab that was **frozen** (backgrounded / descheduled by the browser) while another tab took over
 * leadership. The frozen former leader holds a **stale epoch**; every leader-only action it attempts
 * after waking must be rejected (fenced), so it can never corrupt state even though the browser may
 * have silently released its Web Lock.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { AccessGate } from '../../src/access/access-gate';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import {
  LeaderStateMachine,
  LeaderStateError,
  LeaderEpoch,
  LeaderCoordinator,
  StaleLeadershipError,
  NotLeaderError,
  createLeaderCoordinator,
} from '../../src/sync/leader';
import { fakeLockManager, fakeChannelBus } from '../helpers';
import type { DatasetRef } from '../../src/types';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;

function makeDb(): { store: IdbStore; getDb: () => Promise<IDBDatabase> } {
  const store = new IdbStore({
    databaseName: `p06-s2-${Date.now()}-${Math.random()}`,
    schemaVersion: 2,
    factory: new IDBFactory(),
  });
  return { store, getDb: () => store.getDb() };
}

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

describe('P06-S2 — LeaderStateMachine', () => {
  it('starts a follower and walks the legal acquire path', () => {
    const m = new LeaderStateMachine();
    expect(m.state).toBe('follower');
    expect(m.isLeader()).toBe(false);
    m.transition('candidate');
    m.transition('leader');
    expect(m.isLeader()).toBe(true);
    m.transition('relinquishing');
    m.transition('follower');
    expect(m.state).toBe('follower');
  });

  it('rejects illegal transitions explicitly', () => {
    const m = new LeaderStateMachine();
    // follower → leader is illegal: must pass through candidate.
    expect(() => m.transition('leader')).toThrow(LeaderStateError);
    expect(m.state).toBe('follower');
  });

  it('treats a same-state transition as an idempotent no-op', () => {
    const m = new LeaderStateMachine();
    expect(m.transition('follower')).toBe('follower');
    expect(m.canTransition('follower')).toBe(true);
  });

  it('dispose is terminal — no transitions out of disposed', () => {
    const m = new LeaderStateMachine();
    m.transition('disposed');
    expect(m.canTransition('leader')).toBe(false);
    expect(() => m.transition('follower')).toThrow(LeaderStateError);
  });

  it('notifies subscribers with (next, prev)', () => {
    const m = new LeaderStateMachine();
    const seen: Array<[string, string]> = [];
    const off = m.onTransition((next, prev) => seen.push([next, prev]));
    m.transition('candidate');
    m.transition('leader');
    off();
    m.transition('relinquishing');
    expect(seen).toEqual([
      ['candidate', 'follower'],
      ['leader', 'candidate'],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Persisted epoch
// ---------------------------------------------------------------------------

describe('P06-S2 — LeaderEpoch (persisted fencing generation)', () => {
  it('reads 0 before any bump, then bumps strictly monotonically', async () => {
    const { store, getDb } = makeDb();
    const epoch = new LeaderEpoch(getDb);
    expect(await epoch.read(REF)).toBe(0);
    expect(await epoch.bump(REF)).toBe(1);
    expect(await epoch.bump(REF)).toBe(2);
    expect(await epoch.read(REF)).toBe(2);
    await store.close();
  });

  it('validate reports valid only for the current (non-zero) value', async () => {
    const { store, getDb } = makeDb();
    const epoch = new LeaderEpoch(getDb);
    const e = await epoch.bump(REF);
    expect(await epoch.validate(REF, e)).toEqual({ current: e, valid: true });
    expect(await epoch.validate(REF, e - 1)).toEqual({ current: e, valid: false });
    expect(await epoch.validate(REF, 0)).toEqual({ current: e, valid: false });
    await store.close();
  });

  it('serializes concurrent bumpers to distinct, increasing values', async () => {
    const { store, getDb } = makeDb();
    const epoch = new LeaderEpoch(getDb);
    const results = await Promise.all([epoch.bump(REF), epoch.bump(REF), epoch.bump(REF)]);
    expect([...results].sort((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(await epoch.read(REF)).toBe(3);
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// Coordinator — acquire / validate / authorize
// ---------------------------------------------------------------------------

function makeCoordinator(opts: {
  locks: ReturnType<typeof fakeLockManager>['manager'];
  channelFactory: ReturnType<typeof fakeChannelBus>['factory'];
  getDb: () => Promise<IDBDatabase>;
  tabId?: string;
  authEpoch?: () => number;
}) {
  const channel = new RevisionChannel(opts.channelFactory, REF.scopeIdentity, opts.tabId ?? 'tab-1');
  return new LeaderCoordinator({
    ref: REF,
    tabId: opts.tabId ?? 'tab-1',
    locks: new TabLocks(opts.locks, IDENTITY),
    channel,
    getDb: opts.getDb,
    authEpoch: opts.authEpoch ?? (() => 1),
    now: () => 0,
  });
}

describe('P06-S2 — LeaderCoordinator lifecycle', () => {
  it('acquires leadership when the lock is free and records a grant', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const c = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb });

    const grant = await c.tryAcquireLeadership();
    expect(grant).not.toBeNull();
    expect(grant!.tabId).toBe('tab-1');
    expect(grant!.leaderEpoch).toBeGreaterThan(0);
    expect(c.isLeader()).toBe(true);
    expect(c.state).toBe('leader');
    await store.close();
  });

  it('a second tab cannot become leader while another holds the marker', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const b = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-b' });

    // Simulate another tab holding the `sm:leader` marker (its ifAvailable probe succeeded and it has
    // not yet released). While held, a second tab's non-blocking probe must fail.
    await manager.request(`sm:leader:${IDENTITY}`, { mode: 'exclusive' }, async () => {
      const got = await b.tryAcquireLeadership();
      expect(got).toBeNull();
      expect(b.state).toBe('follower');
    });

    // Now the marker is free: leadership is acquirable again.
    const fresh = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-a2' });
    expect(await fresh.tryAcquireLeadership()).not.toBeNull();
    await store.close();
  });

  it('validate() is true only while the epoch and auth epoch still match', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    let auth = 1;
    const c = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, authEpoch: () => auth });

    const grant = await c.tryAcquireLeadership();
    expect(grant).not.toBeNull();
    expect(await c.validate()).toBe(true);

    // A re-lock (auth epoch bump) invalidates the grant.
    auth = 2;
    expect(await c.validate()).toBe(false);
    await store.close();
  });

  it('authorizeLeadership throws NotLeaderError when not leader', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const c = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb });
    await expect(c.authorizeLeadership()).rejects.toBeInstanceOf(NotLeaderError);
    await store.close();
  });

  it('relinquish bumps the epoch, clears the grant, and announces vacancy', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    // Build the channel explicitly so the test can observe `leader-changed` messages on the bus.
    // A separate observer channel receives the broadcasts (the bus does not echo to the sender).
    const channel = new RevisionChannel(bus.factory, REF.scopeIdentity, 'tab-1');
    const observer = new RevisionChannel(bus.factory, REF.scopeIdentity, 'observer');
    const leaderMessages: string[] = [];
    observer.subscribe((m) => {
      if (m.type === 'leader-changed') leaderMessages.push(m.leaderTabId);
    });
    const c = new LeaderCoordinator({
      ref: REF,
      tabId: 'tab-1',
      locks: new TabLocks(manager, IDENTITY),
      channel,
      getDb,
      authEpoch: () => 1,
      now: () => 0,
    });

    const grant = await c.tryAcquireLeadership();
    expect(grant).not.toBeNull();

    await c.relinquish();
    expect(c.state).toBe('follower');
    expect(c.currentGrant).toBeNull();
    // Epoch advanced past the granted one and the old grant no longer validates.
    expect(await c.currentEpoch()).toBeGreaterThan(grant!.leaderEpoch);
    expect(await c.validate()).toBe(false);
    expect(leaderMessages).toContain('');
    await store.close();
  });

  it('createLeaderCoordinator shares the existing P06-S1 locks + channel', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const channel = new RevisionChannel(bus.factory, REF.scopeIdentity, 'tab-x');
    const locks = new TabLocks(manager, IDENTITY);
    const c = createLeaderCoordinator(
      { locks, channel },
      { ref: REF, tabId: 'tab-x', getDb, authEpoch: () => 1 },
    );
    expect(await c.tryAcquireLeadership()).not.toBeNull();
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// Frozen-tab recovery — the core P06-S2 guarantee
// ---------------------------------------------------------------------------

describe('P06-S2 — frozen-tab recovery (stale-leader prevention)', () => {
  it('a suspended former leader is fenced out after another tab takes over', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();

    const frozen = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-frozen' });
    const grant = await frozen.tryAcquireLeadership();
    expect(grant).not.toBeNull();

    // The tab is frozen (backgrounded). It must NOT act as leader while suspended.
    frozen.suspend();
    expect(frozen.state).toBe('suspended');
    await expect(frozen.authorizeLeadership()).rejects.toBeInstanceOf(NotLeaderError);

    // While frozen, another tab becomes leader. Its acquisition bumps the persisted epoch.
    const takeover = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-new' });
    const newGrant = await takeover.tryAcquireLeadership();
    expect(newGrant).not.toBeNull();
    expect(newGrant!.leaderEpoch).toBeGreaterThan(grant!.leaderEpoch);

    // The frozen tab wakes. resumeLeadership re-validates: it was displaced, so it is fenced.
    expect(await frozen.resumeLeadership()).toBe(false);
    expect(frozen.state).toBe('follower');
    expect(frozen.currentGrant).toBeNull();
    // And it can no longer authorize a leader-only action.
    await expect(frozen.authorizeLeadership()).rejects.toBeInstanceOf(NotLeaderError);

    await store.close();
  });

  it('a frozen leader whose epoch is unchanged resumes to leader', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const c = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-1' });
    await c.tryAcquireLeadership();
    c.suspend();
    expect(c.state).toBe('suspended');
    // No takeover happened while frozen → the epoch is still current.
    expect(await c.resumeLeadership()).toBe(true);
    expect(c.state).toBe('leader');
    await expect(c.authorizeLeadership()).resolves.toBeTruthy();
    await store.close();
  });

  it('authorizeLeadership surfaces StaleLeadershipError when a lagging leader still thinks it leads', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const lagging = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-lag' });
    await lagging.tryAcquireLeadership();

    // Simulate a takeover that the lagging tab did NOT observe (missed `leader-changed` because it
    // was frozen) while it still believes it is `leader` (e.g. it never called suspend()).
    const other = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-other' });
    await other.tryAcquireLeadership();

    // The lagging tab still holds a stale grant and its state machine says `leader`, but the fence
    // (persisted epoch) has advanced. Its leader-only action must be rejected, not silently run.
    expect(lagging.state).toBe('leader');
    const err = await lagging.authorizeLeadership().catch((e) => e);
    expect(err).toBeInstanceOf(StaleLeadershipError);
    expect((err as StaleLeadershipError).grantedEpoch).toBeLessThan(
      (err as StaleLeadershipError).currentEpoch,
    );

    await store.close();
  });

  it('validate() returns false for a frozen leader even before resume', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const c = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, tabId: 'tab-1' });
    await c.tryAcquireLeadership();
    c.suspend();
    // A suspended tab is not leader per the state machine, so validate is false.
    expect(await c.validate()).toBe(false);
    await store.close();
  });

  it('an auth-epoch change while frozen fences the resume', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    let auth = 1;
    const c = makeCoordinator({ locks: manager, channelFactory: bus.factory, getDb, authEpoch: () => auth });
    await c.tryAcquireLeadership();
    c.suspend();
    auth = 7; // app was re-locked while the tab was frozen
    expect(await c.resumeLeadership()).toBe(false);
    expect(c.state).toBe('follower');
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// Degraded mode
// ---------------------------------------------------------------------------

describe('P06-S2 — degraded mode (no Web Locks)', () => {
  it('still enforces leadership correctness via the persisted epoch', async () => {
    const { store, getDb } = makeDb();
    // `locks: null` ⇒ TabLocks degrades to pass-through.
    const bus = fakeChannelBus();
    const channel = new RevisionChannel(bus.factory, REF.scopeIdentity, 'tab-1');
    const c = new LeaderCoordinator({
      ref: REF,
      tabId: 'tab-1',
      locks: new TabLocks(null, IDENTITY),
      channel,
      getDb,
      authEpoch: () => 1,
      now: () => 0,
    });
    const grant = await c.tryAcquireLeadership();
    expect(grant).not.toBeNull();
    expect(await c.validate()).toBe(true);
    await expect(c.authorizeLeadership()).resolves.toBeTruthy();
    await store.close();
  });

  it('AccessGate epoch feeds the auth epoch guard', async () => {
    const { store, getDb } = makeDb();
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    const c = makeCoordinator({
      locks: manager,
      channelFactory: bus.factory,
      getDb,
      authEpoch: () => gate.currentGrant()?.epoch ?? 0,
    });
    expect(await c.tryAcquireLeadership()).not.toBeNull();
    gate.revoke();
    expect(await c.validate()).toBe(false);
    await store.close();
  });
});
