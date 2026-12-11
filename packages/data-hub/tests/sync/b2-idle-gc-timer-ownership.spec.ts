/**
 * SM-199 — IdleGcScheduler native timer ownership (regression).
 *
 * The default (native) scheduler used `setInterval` while `arm()` re-armed inside the callback, so
 * every already-scheduled handle was orphaned on each tick: handles accumulated without bound and
 * scheduled callbacks kept firing after `stop()`/`dispose()`. The default is now a one-shot,
 * self-rearming `setTimeout`; the scheduler owns at most ONE pending timer handle at a time.
 *
 * These tests use `vi.useFakeTimers()` with the REAL default scheduler (no `schedule`/`cancel`
 * injection) so they assert *actual* native handle ownership and *actual* callback counts via
 * `vi.getTimerCount()` and pass-entry counters — not private boolean flags. `vi.getTimerCount()` is 0
 * in every test's baseline because no other timers are armed at these points.
 *
 * Custom schedule/cancel injection compatibility is verified separately, unchanged.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IdleGcScheduler } from '../../src/sync/idle-gc';
import type { LeaderCoordinator } from '../../src/sync/leader';
import type { SyncIdentity } from '../../src/sync/types';

const ID: SyncIdentity = {
  scopeIdentity: 'tenant-a',
  datasetKey: 'customers',
  definitionVersion: 'v1',
};

const COMPLETE = {
  status: 'complete',
  reclaimedRevisions: [],
  deletedRecordRows: 0,
  deletedNavRows: 0,
  deferred: 0,
  interruptedRevisions: [],
} as const;

/** An always-leader coordinator stub (exercises the real runLeaderGc path). */
function leaderStub(): LeaderCoordinator {
  return {
    isLeader: () => true,
    tryAcquireLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    authorizeLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    grantForReclaim: async () => ({
      leaderEpoch: 1,
      metaKey: 'k',
      onStale: () => new Error('stale'),
    }),
  } as unknown as LeaderCoordinator;
}

/**
 * A controllable reclaim. Records how many passes ENTERED (automatic GC operations) and, when
 * `hold` is set, keeps a pass in flight until `release()` is called (to model deferred settlement).
 */
function controlledReclaim() {
  let entered = 0;
  let settle: (() => void) | null = null;
  let holding = false;
  const reclaim = async () => {
    entered += 1;
    if (holding) await new Promise<void>((r) => (settle = r));
    return COMPLETE;
  };
  return {
    reclaim,
    get entered() {
      return entered;
    },
    hold() {
      holding = true;
    },
    release() {
      holding = false;
      const s = settle;
      settle = null;
      s?.();
    },
    get inFlight() {
      return settle !== null;
    },
  };
}

function makeScheduler(reclaim: () => Promise<unknown>, intervalMs = 1_000) {
  return new IdleGcScheduler({
    resolveLeader: () => ({ coordinator: leaderStub(), reclaim }),
    targets: [{ identity: ID }],
    intervalMs,
  });
}

const tick = () => vi.advanceTimersByTimeAsync(0); // let microtasks settle

describe('SM-199 — IdleGcScheduler native timer ownership (default native scheduler)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('first start owns exactly one native timer', () => {
    const rc = controlledReclaim();
    const sched = makeScheduler(rc.reclaim);
    expect(vi.getTimerCount()).toBe(0);
    sched.start();
    expect(vi.getTimerCount()).toBe(1);
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('repeated start() does not accumulate timers (idempotent)', () => {
    const rc = controlledReclaim();
    const sched = makeScheduler(rc.reclaim);
    sched.start();
    sched.start();
    sched.start();
    expect(vi.getTimerCount()).toBe(1);
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('multiple completed scheduling cycles keep at most ONE live timer (never accumulate)', async () => {
    const rc = controlledReclaim();
    const sched = makeScheduler(rc.reclaim, 1_000);
    sched.start();
    let maxLive = vi.getTimerCount();
    for (let i = 0; i < 200; i++) {
      await vi.advanceTimersByTimeAsync(1_000);
      maxLive = Math.max(maxLive, vi.getTimerCount());
    }
    expect(maxLive).toBe(1); // bounded to exactly one pending timer across 200 cycles
    expect(rc.entered).toBe(200); // every cycle ran one pass (the cadence actually advances)
    expect(sched.isStarted).toBe(true);
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stop() before the next tick cancels the owned timer and no callback fires afterward', async () => {
    const rc = controlledReclaim();
    const sched = makeScheduler(rc.reclaim, 1_000);
    sched.start();
    await vi.advanceTimersByTimeAsync(1_000); // one cycle
    expect(vi.getTimerCount()).toBe(1); // next tick armed
    sched.stop();
    expect(vi.getTimerCount()).toBe(0); // pending timer canceled
    const enteredAtStop = rc.entered;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(rc.entered).toBe(enteredAtStop); // zero automatic GC operations after stop
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stop() during callback execution does not re-arm', async () => {
    const rc = controlledReclaim();
    let stoppedInPass = false;
    const sched = makeScheduler(async () => {
      const r = await rc.reclaim();
      if (!stoppedInPass) {
        stoppedInPass = true;
        sched.stop(); // stop from inside the pass (i.e. during callback execution)
      }
      return r;
    }, 1_000);
    sched.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stoppedInPass).toBe(true);
    expect(vi.getTimerCount()).toBe(0); // the callback observed stop() and did not re-arm
    const enteredAfter = rc.entered;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(rc.entered).toBe(enteredAfter);
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stop() during deferred asynchronous settlement: timer is released, settlement does not resurrect scheduling', async () => {
    const rc = controlledReclaim();
    rc.hold(); // the next pass blocks inside reclaim (deferred settlement)
    const sched = makeScheduler(rc.reclaim, 1_000);
    sched.start();
    await vi.advanceTimersByTimeAsync(1_000); // pass enters and blocks; the next tick is armed
    expect(rc.inFlight).toBe(true);
    expect(vi.getTimerCount()).toBe(1); // still exactly one owned timer while the pass is in flight
    sched.stop();
    expect(vi.getTimerCount()).toBe(0); // stop() canceled the owned timer
    rc.release(); // let the in-flight settlement complete
    await tick();
    expect(vi.getTimerCount()).toBe(0); // settlement did NOT re-arm after stop()
    const enteredAfter = rc.entered;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(rc.entered).toBe(enteredAfter); // zero new GC operations after stop
    sched.dispose();
  });

  it('restart WHILE an old generation is still settling: restart happens before the old pass resolves', async () => {
    // SM-199 (test validity): the restart must genuinely occur BEFORE the old in-flight pass settles,
    // so the overlap (new generation active while the old one is still in flight) is actually
    // exercised — a restart after settlement only tests the simple sequential case.
    let releaseOld!: () => void;
    let oldEntered = 0;
    let newEntered = 0;
    let phase: 'old' | 'new' = 'old';
    const sched = makeScheduler(async () => {
      if (phase === 'old') {
        oldEntered += 1;
        await new Promise<void>((r) => (releaseOld = r)); // block until we explicitly settle
      } else {
        newEntered += 1;
      }
      return COMPLETE;
    }, 1_000);

    sched.start();
    await vi.advanceTimersByTimeAsync(1_000); // pass A enters and blocks
    expect(oldEntered).toBe(1);

    // RESTART BEFORE the old pass settles: stop + start back-to-back (old pass still in flight).
    sched.stop();
    phase = 'new';
    sched.start(); // new lifecycle B starts while A is STILL in flight
    expect(vi.getTimerCount()).toBe(1); // exactly one owned timer for the new start

    // Now settle the OLD pass; its settlement must not re-arm or start any new pass under B.
    releaseOld();
    await tick();
    expect(vi.getTimerCount()).toBe(1); // A's settlement did not touch B's owned timer
    expect(newEntered).toBe(0); // A's settlement did not run a pass

    // The new lifecycle ticks normally.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(newEntered).toBe(1);
    expect(vi.getTimerCount()).toBe(1);
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dispose() before the next tick cancels the timer and no callback fires', async () => {
    const rc = controlledReclaim();
    const sched = makeScheduler(rc.reclaim);
    sched.start();
    expect(vi.getTimerCount()).toBe(1);
    const enteredAtDispose = rc.entered;
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(rc.entered).toBe(enteredAtDispose);
    expect(sched.isDisposed).toBe(true);
  });

  it('dispose() during in-flight work: no new pass, no re-arm after settlement', async () => {
    const rc = controlledReclaim();
    rc.hold();
    const sched = makeScheduler(rc.reclaim, 1_000);
    sched.start();
    await vi.advanceTimersByTimeAsync(1_000); // pass in flight
    expect(rc.inFlight).toBe(true);
    const enteredBefore = rc.entered;
    sched.dispose();
    rc.release();
    await tick();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(rc.entered).toBe(enteredBefore); // zero new GC operations after dispose
  });

  it('repeated stop and dispose are idempotent and never leak a timer', () => {
    const rc = controlledReclaim();
    const sched = makeScheduler(rc.reclaim);
    sched.start();
    for (let i = 0; i < 50; i++) {
      sched.stop();
      expect(vi.getTimerCount()).toBe(0);
    }
    sched.dispose();
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => sched.stop()).not.toThrow();
  });

  it('repeated start/stop cycles do not accumulate resources (bounded deterministic stress)', async () => {
    const rc = controlledReclaim();
    const sched = makeScheduler(rc.reclaim, 500);
    let maxLive = 0;
    for (let cycle = 0; cycle < 200; cycle++) {
      sched.start();
      maxLive = Math.max(maxLive, vi.getTimerCount());
      await vi.advanceTimersByTimeAsync(500); // one cycle
      maxLive = Math.max(maxLive, vi.getTimerCount());
      sched.stop();
      expect(vi.getTimerCount()).toBe(0);
    }
    expect(maxLive).toBe(1); // never more than one owned timer across 200 start/stop cycles
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('multiple independent scheduler instances each own at most one timer and release on dispose', async () => {
    const a = makeScheduler(controlledReclaim().reclaim, 1_000);
    const b = makeScheduler(controlledReclaim().reclaim, 1_000);
    const c = makeScheduler(controlledReclaim().reclaim, 1_000);
    a.start();
    b.start();
    c.start();
    expect(vi.getTimerCount()).toBe(3); // one per instance, independent
    await vi.advanceTimersByTimeAsync(1_000);
    expect(vi.getTimerCount()).toBe(3); // still one each after a cycle
    a.dispose();
    expect(vi.getTimerCount()).toBe(2);
    b.stop();
    expect(vi.getTimerCount()).toBe(1);
    c.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('work rejection during a pass never re-arms after stop and never leaks a timer', async () => {
    let entered = 0;
    const sched = makeScheduler(async () => {
      entered += 1;
      throw new Error('reclaim failed');
    }, 1_000);
    sched.start();
    await vi.advanceTimersByTimeAsync(1_000); // pass throws; supervisor records a skip
    expect(vi.getTimerCount()).toBe(1); // recovers and re-arms one tick
    sched.stop();
    expect(vi.getTimerCount()).toBe(0);
    const after = entered;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(entered).toBe(after);
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('scheduling failure (resolveLeader throws) yields no pass and no leaked re-arm', async () => {
    // resolveLeader throwing is caught in hookFor → the target is skipped; the cadence still owns
    // exactly one timer and cancels cleanly on dispose.
    const sched = new IdleGcScheduler({
      resolveLeader: () => {
        throw new Error('no coordinator');
      },
      targets: [{ identity: ID }],
      intervalMs: 1_000,
    });
    sched.start();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(vi.getTimerCount()).toBe(1);
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('SM-199 — custom schedule/cancel injection remains supported', () => {
  function manualTimer() {
    let pending: (() => void) | null = null;
    let armed = 0;
    let cancelled = 0;
    const schedule = (_ms: number, fn: () => void): unknown => {
      pending = fn;
      armed += 1;
      return { id: armed };
    };
    const cancel = (handle: unknown): void => {
      if (handle) cancelled += 1;
      pending = null;
    };
    return {
      schedule,
      cancel,
      fire(): void {
        const fn = pending;
        pending = null;
        fn?.();
      },
      get isArmed() {
        return pending !== null;
      },
      get armedCount() {
        return armed;
      },
      get cancelledCount() {
        return cancelled;
      },
    };
  }

  it('honors an injected schedule/cancel pair for arming and cancellation', async () => {
    const timer = manualTimer();
    const rc = controlledReclaim();
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leaderStub(), reclaim: rc.reclaim }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
    });
    sched.start();
    expect(timer.isArmed).toBe(true);
    expect(timer.armedCount).toBe(1);
    timer.fire(); // fire the armed tick → runs a pass and re-arms via the injected schedule
    await sched.whenIdle();
    expect(rc.entered).toBe(1);
    expect(timer.isArmed).toBe(true);
    expect(timer.armedCount).toBe(2); // re-armed exactly once
    sched.dispose();
    expect(timer.isArmed).toBe(false);
    expect(timer.cancelledCount).toBeGreaterThanOrEqual(1); // owned handle canceled
  });

  it('an injected timer still never produces more than one armed handle per cycle', async () => {
    const timer = manualTimer();
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leaderStub(), reclaim: controlledReclaim().reclaim }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
    });
    sched.start();
    for (let i = 0; i < 20; i++) {
      timer.fire();
      await sched.whenIdle();
      expect(timer.isArmed).toBe(true); // exactly one pending handle between cycles
    }
    sched.dispose();
    expect(timer.isArmed).toBe(false);
  });
});
