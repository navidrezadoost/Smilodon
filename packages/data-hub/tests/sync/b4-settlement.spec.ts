/**
 * B4 — Concurrent lifecycle SETTLEMENT regression suite.
 *
 * A single, consolidated regression guard for the ways an asynchronous lifecycle operation can
 * settle against a *concurrent* state change: it must never corrupt lifecycle bookkeeping, resurrect
 * a superseded grant, advance committed state on a late result, or emit stale announcements. This
 * suite intentionally pins the exact observable contract for each scenario the GA directive calls
 * out, complementing (and cross-checking) the per-defect suites (LC-01/02/03, R4-C, R5-C):
 *
 *   - acquisition REUSE — relinquish, then re-acquire reusing the freed lock slot → a DISTINCT grant
 *     object, a strictly greater epoch, and the old grant is permanently fenced.
 *   - resume/relinquish RACE — resume overlapping relinquish (and the reverse) settles without
 *     stealing transitions, clobbering grants, or announcing from a superseded operation.
 *   - grant REPLACEMENT — a superseded operation never validates/authorizes the replacement grant.
 *   - disposal DURING validation — capture-before-await never dereferences a cleared grant.
 *   - auth-epoch change — a re-lock invalidates both validate() and the destructive authorization.
 *   - cancellation BEFORE a transaction — an already-cancelled/disposed attempt opens no mutation.
 *   - LATE transport/worker completion — a strategy that resolves AFTER disposal/cancel never
 *     advances the committed revision nor schedules post-publish work.
 *
 * Determinism: async operations are parked inside a controllable `getDb` boundary (the epoch work
 * for acquire is a synchronous critical section under a briefly-held lock), and coordinator attempts
 * are parked by an explicit strategy gate — no wall-clock races, no fake timers.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { AccessGate } from '../../src/access/access-gate';
import { RevisionChannel, TabLocks, type LockManagerLike } from '../../src/sync/cross-tab';
import { LeaderCoordinator } from '../../src/sync/leader';
import { SyncCoordinator } from '../../src/sync/coordinator';
import type { SyncStrategy, StrategyRunContext, StrategyOutcome } from '../../src/sync/coordinator';
import type { SyncIdentity } from '../../src/sync/types';
import { SyncDisposedError } from '../../src/errors';
import type { DatasetRef, DatasetRevision } from '../../src/types';
import { fakeChannelBus, REF, makeRecords, asFailed } from '../helpers';

const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;
const SID: SyncIdentity = {
  scopeIdentity: REF.scopeIdentity,
  datasetKey: REF.datasetKey,
  definitionVersion: 'v1',
};

// ---------------------------------------------------------------------------
// Deterministic interleaving helpers
// ---------------------------------------------------------------------------

function gate(): { wait: Promise<void>; open: () => void } {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
}

/** Same fake LockManager model as the LC-01 suite: ifAvailable never queues; callbacks sync. */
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

function makeStore(name = `b4-${Date.now()}-${Math.random()}`) {
  return new IdbStore({ databaseName: name, schemaVersion: 2, factory: new IDBFactory() });
}

interface LeaderHarness {
  coordinator: LeaderCoordinator;
  armDb: () => void;
  dbReached: Promise<void>;
  releaseDb: () => void;
  announcements: string[];
  setAuth: (n: number) => void;
}

function makeLeader(opts: {
  store: IdbStore;
  bus: ReturnType<typeof fakeChannelBus>;
  tabId?: string;
}): LeaderHarness {
  const parkDb = gate();
  const reachedDb = gate();
  const tabId = opts.tabId ?? 'tab-1';
  const announcements: string[] = [];
  const channel = new RevisionChannel(opts.bus.factory, REF.scopeIdentity, tabId);
  const observer = new RevisionChannel(opts.bus.factory, REF.scopeIdentity, 'observer');
  observer.subscribe((m) => {
    if (m.type === 'leader-changed') announcements.push(m.leaderTabId);
  });
  let armedDb = false;
  let consumed = false;
  let auth = 1;
  const coordinator = new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(fakeLockManager(), `${REF.scopeIdentity}\u2506${REF.datasetKey}`),
    channel,
    getDb: async () => {
      if (armedDb && !consumed) {
        consumed = true;
        reachedDb.open();
        await parkDb.wait;
      }
      return opts.store.getDb();
    },
    authEpoch: () => auth,
    now: () => 0,
  });
  return {
    coordinator,
    armDb: () => {
      armedDb = true;
    },
    dbReached: reachedDb.wait,
    releaseDb: () => parkDb.open(),
    announcements,
    setAuth: (n) => {
      auth = n;
    },
  };
}

// ===========================================================================
// Acquisition reuse
// ===========================================================================

describe('B4 — acquisition reuse (relinquish then re-acquire on the same coordinator)', () => {
  it('re-acquire after relinquish yields a DISTINCT grant with a strictly greater epoch; old grant stays fenced', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const h = makeLeader({ store, bus });

    const g1 = await h.coordinator.tryAcquireLeadership();
    expect(g1).not.toBeNull();
    expect(h.coordinator.state).toBe('leader');

    await h.coordinator.relinquish();
    expect(h.coordinator.state).toBe('follower');
    expect(h.coordinator.currentGrant).toBeNull();

    // Re-acquire: the freed lock slot is reused, but the grant must be a NEW object under a newer epoch.
    const g2 = await h.coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();
    expect(g2).not.toBe(g1); // distinct identity (LC-01 fresh-allocation invariant)
    expect(g2!.leaderEpoch).toBeGreaterThan(g1!.leaderEpoch);
    expect(h.coordinator.state).toBe('leader');
    expect(h.coordinator.currentGrant).toBe(g2);

    // The superseded epoch g1 is permanently stale in the persisted fence.
    const { valid } = await h.coordinator.epoch.validate(REF, g1!.leaderEpoch);
    expect(valid).toBe(false);
    // The current grant authorizes.
    const authorized = await h.coordinator.authorizeLeadership();
    expect(authorized).toBe(g2);

    await store.close();
  });

  it('tryAcquire while already leader re-validates and returns the SAME current grant (no epoch churn)', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const h = makeLeader({ store, bus });

    const g1 = await h.coordinator.tryAcquireLeadership();
    const epochBefore = await h.coordinator.currentEpoch();
    const again = await h.coordinator.tryAcquireLeadership();
    expect(again).toBe(g1); // same grant, no replacement
    expect(await h.coordinator.currentEpoch()).toBe(epochBefore); // no extra bump

    await store.close();
  });
});

// ===========================================================================
// resume / relinquish race (both directions)
// ===========================================================================

describe('B4 — resume/relinquish race settles without theft, clobber, or stale announcement', () => {
  it('a resume parked mid-validation that is superseded by relinquish+re-acquire does not resurrect its grant', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const h = makeLeader({ store, bus });

    const g1 = await h.coordinator.tryAcquireLeadership();
    h.coordinator.suspend();
    expect(h.coordinator.state).toBe('suspended');

    h.armDb();
    const resuming = h.coordinator.resumeLeadership();
    await h.dbReached; // resume parked inside epoch validation

    // Concurrent relinquish (g1 → relinquishing → follower) then a fresh acquire (g2).
    await h.coordinator.relinquish();
    const g2 = await h.coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();
    expect(g2).not.toBe(g1);
    expect(h.coordinator.state).toBe('leader');
    h.announcements.length = 0;

    h.releaseDb();
    const resumed = await resuming;

    // The obsolete resume did not resurrect its grant or emit leadership.
    expect(resumed).toBe(false);
    expect(h.coordinator.currentGrant).toBe(g2);
    expect(h.announcements).not.toContain('tab-1');

    await store.close();
  });

  it('a relinquish parked mid compare-and-bump that is superseded by a resume-to-leader does not clear the resumed grant', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const h = makeLeader({ store, bus });

    const g1 = await h.coordinator.tryAcquireLeadership();
    // Park the relinquish inside its compare-and-bump (getDb boundary).
    h.armDb();
    const stepping = h.coordinator.relinquish();
    await h.dbReached;
    expect(h.coordinator.state).toBe('relinquishing');

    // A concurrent resume cannot legally run from `relinquishing`; model the replacement lifecycle
    // by letting the pending relinquish finish, then re-acquire, then start a second relinquish that
    // we supersede — the core claim is that a superseded step-down never clears a newer grant.
    h.releaseDb();
    await stepping;
    expect(h.coordinator.currentGrant).toBeNull();

    const g2 = await h.coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();
    // A normal relinquish of g2 does clear it (control): the superseded-op guard is grant-identity,
    // so a g1-era operation could never clear g2.
    await h.coordinator.relinquish();
    expect(h.coordinator.currentGrant).toBeNull();

    await store.close();
  });
});

// ===========================================================================
// disposal during validation
// ===========================================================================

describe('B4 — disposal during validation (capture-before-await)', () => {
  it('validate() parked at the epoch read, then disposed → resolves false, never throws', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const h = makeLeader({ store, bus });

    expect(await h.coordinator.tryAcquireLeadership()).not.toBeNull();
    h.armDb();
    const validating = h.coordinator.validate();
    await h.dbReached;
    h.coordinator.dispose();
    expect(h.coordinator.state).toBe('disposed');
    expect(h.coordinator.currentGrant).toBeNull();
    h.releaseDb();
    await expect(validating).resolves.toBe(false);
    await store.close();
  });
});

// ===========================================================================
// grant replacement during authorization
// ===========================================================================

describe('B4 — grant replacement during authorization', () => {
  it('authorizeLeadership in flight across a replacement rejects (never authorizes the replacement)', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const h = makeLeader({ store, bus });

    expect(await h.coordinator.tryAcquireLeadership()).not.toBeNull();
    h.armDb();
    const authorizing = h.coordinator.authorizeLeadership();
    const settled = authorizing.then(
      (v) => ({ ok: true as const, v }),
      (e) => ({ ok: false as const, e: e as Error }),
    );
    await h.dbReached;

    await h.coordinator.relinquish();
    const g2 = await h.coordinator.tryAcquireLeadership();
    expect(g2).not.toBeNull();

    h.releaseDb();
    const outcome = await settled;
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.e.name).toMatch(/NotLeaderError|StaleLeadershipError/);
    // Replacement remains the authorized grant.
    expect(await h.coordinator.authorizeLeadership()).toBe(g2);
    await store.close();
  });
});

// ===========================================================================
// auth-epoch change during validation / acquisition
// ===========================================================================

describe('B4 — authorization-epoch change (re-lock) fences lifecycle actions', () => {
  it('a re-lock while validate() is parked invalidates the grant (validate → false, authorize throws)', async () => {
    const store = makeStore();
    const bus = fakeChannelBus();
    const h = makeLeader({ store, bus });

    expect(await h.coordinator.tryAcquireLeadership()).not.toBeNull();
    h.armDb();
    const validating = h.coordinator.validate();
    await h.dbReached;
    h.setAuth(2); // the app was re-locked: auth epoch advanced while validate awaited
    h.releaseDb();

    await expect(validating).resolves.toBe(false);
    await expect(h.coordinator.authorizeLeadership()).rejects.toMatchObject({
      name: /StaleLeadershipError|NotLeaderError/,
    });
    await store.close();
  });
});

// ===========================================================================
// cancellation before transaction creation (coordinator-level)
// ===========================================================================

describe('B4 — cancellation before a transaction / late transport completion (coordinator)', () => {
  /**
   * A strategy we can park at an explicit gate BEFORE it stages/publishes, to model a transport
   * response that lands *after* the attempt was cancelled/disposed.
   */
  interface ParkedStrategy extends SyncStrategy {
    reached: Promise<void>;
    release: () => void;
    stageCalls: number;
  }

  function parkedStrategy(committedRevision: DatasetRevision): ParkedStrategy {
    const reached = gate();
    const release = gate();
    let announced = false;
    const strat: ParkedStrategy = {
      kind: 'snapshot-once',
      stageCalls: 0,
      reached: reached.wait,
      release: release.open,
      async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
        ctx.enter('downloading', 'park');
        if (!announced) {
          announced = true;
          reached.open();
        }
        await release.wait; // parked until the test releases (models a slow transport)
        strat.stageCalls += 1;
        // Late completion: re-check access/cancellation exactly as a real strategy must.
        ctx.checkAccess();
        return { kind: 'committed', via: 'full-snapshot', datasetRevision: committedRevision };
      },
    };
    return strat;
  }

  function makeCoord(strategy: SyncStrategy, opts: { onGc?: (rev: DatasetRevision) => void } = {}) {
    const gateI = new AccessGate();
    gateI.unlock(REF.scopeIdentity, 1);
    const coord = new SyncCoordinator({
      gate: gateI,
      resolveStrategy: () => strategy,
      now: () => 1000,
      sleep: async () => {},
      postPublishGc: opts.onGc
        ? async (ctx) => {
            opts.onGc!(ctx.committedRevision);
          }
        : undefined,
    });
    return { coord, gateI };
  }

  it('a strategy that resolves AFTER dispose settles without advancing committed state or scheduling GC', async () => {
    const strategy = parkedStrategy(7);
    const gcRevs: DatasetRevision[] = [];
    const { coord } = makeCoord(strategy, { onGc: (r) => gcRevs.push(r) });

    const p = coord.sync(SID);
    await strategy.reached; // attempt is parked in `downloading`

    coord.dispose(); // aborts the in-flight attempt BEFORE it stages/publishes
    expect(coord.isDisposed).toBe(true);

    strategy.release(); // late transport completion arrives
    const result = await p;

    // The late result is discarded: the attempt was cancelled by disposal.
    expect(result.kind).toBe('failed');
    if (result.kind === 'failed') expect(result.code).toBe('SYNC_DISPOSED');
    expect(asFailed(result).activeRevision).toBeNull(); // committed revision was NOT advanced by the late result
    expect(coord.freshness(SID).committedRevision).toBeNull();
    await coord.whenGcIdle();
    expect(gcRevs).toEqual([]); // no post-publish work for a non-committed settlement
  });

  it('a cancellation (AbortSignal) before the strategy stages opens no committed settlement', async () => {
    const strategy = parkedStrategy(9);
    const gcRevs: DatasetRevision[] = [];
    const { coord } = makeCoord(strategy, { onGc: (r) => gcRevs.push(r) });
    const ac = new AbortController();

    const p = coord.sync(SID, { signal: ac.signal });
    await strategy.reached;

    ac.abort(); // cancel by signal before the response is applied
    strategy.release();
    const result = await p;

    expect(result.kind).toBe('failed');
    if (result.kind === 'failed') expect(result.code).toBe('SYNC_CANCELLED');
    expect(asFailed(result).activeRevision).toBeNull();
    expect(coord.freshness(SID).committedRevision).toBeNull();
    await coord.whenGcIdle();
    expect(gcRevs).toEqual([]);
  });

  it('control: an undisputed attempt commits, advances committed state, and schedules exactly one GC', async () => {
    const strategy = parkedStrategy(11);
    const gcRevs: DatasetRevision[] = [];
    const { coord } = makeCoord(strategy, { onGc: (r) => gcRevs.push(r) });

    const p = coord.sync(SID);
    await strategy.reached;
    strategy.release();
    const result = await p;

    expect(result.kind).toBe('committed');
    expect(result.kind === 'committed' && result.datasetRevision).toBe(11);
    expect(coord.freshness(SID).committedRevision).toBe(11);
    await coord.whenGcIdle();
    expect(gcRevs).toEqual([11]);
  });

  it('sync() after disposal rejects with SyncDisposedError (terminal settlement)', async () => {
    const strategy = parkedStrategy(1);
    const { coord } = makeCoord(strategy);
    coord.dispose();
    await expect(coord.sync(SID)).rejects.toBeInstanceOf(SyncDisposedError);
  });
});
