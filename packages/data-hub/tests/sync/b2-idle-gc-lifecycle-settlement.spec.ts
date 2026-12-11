/**
 * SM-199 — IdleGcScheduler lifecycle-settlement regressions (Findings A, B, C).
 *
 * The follow-up to the first SM-199 candidate found three lifecycle gaps the original ownership tests
 * did not exercise:
 *
 *  A. **Generation guard was inert.** `generation` was declared and read but never advanced by
 *     `start()`/`stop()`, so an obsolete timer callback (fired across a stop→start, or a re-delivered
 *     callback of an already-consumed handle) could run a pass and take timer ownership from the new
 *     lifecycle. These tests deliver a *previously-scheduled* callback AFTER stop→start and assert it
 *     does not run a pass and cannot replace the new lifecycle's valid timer.
 *
 *  B. **Dirty follow-up could start after stop.** `runTarget`'s settlement launched a coalesced
 *     follow-up whenever `!disposed`, ignoring whether the scheduler had been stopped (also present in
 *     published 1.0.0). The dirty mark is now generation-keyed, so a follow-up requested under a
 *     lifecycle that has since stopped/restarted never runs.
 *
 *  C. **Reentrant lifecycle boundaries.** A callback that observes the pass from a host hook
 *     (`onOutcome`) must not, after `stop()`/`dispose()`/restart, proceed to additional targets or
 *     re-arm into the new generation.
 *
 * A controllable custom scheduler is used (not fakes of the global timer) so a test can *retain* a
 * scheduled callback, cancel/consume it, and later deliver it — exactly the "canceled callback fires"
 * scenario the native instrumentation must forbid. Handle ownership is asserted by identity.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IdleGcScheduler } from '../../src/sync/idle-gc';
import type { LeaderCoordinator } from '../../src/sync/leader';
import type { SyncIdentity } from '../../src/sync/types';

const ID: SyncIdentity = { scopeIdentity: 'tenant-a', datasetKey: 'customers', definitionVersion: 'v1' };
const ID2: SyncIdentity = { scopeIdentity: 'tenant-a', datasetKey: 'orders', definitionVersion: 'v1' };

const COMPLETE = {
  status: 'complete',
  reclaimedRevisions: [],
  deletedRecordRows: 0,
  deletedNavRows: 0,
  deferred: 0,
  interruptedRevisions: [],
} as const;

function leaderStub(): LeaderCoordinator {
  return {
    isLeader: () => true,
    tryAcquireLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    authorizeLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    grantForReclaim: async () => ({ leaderEpoch: 1, metaKey: 'k', onStale: () => new Error('stale') }),
  } as unknown as LeaderCoordinator;
}

/**
 * A controllable one-shot scheduler that RETAINS every scheduled callback by handle, so a test can
 * deliver a callback AFTER it was canceled — the scenario native `clearTimeout` makes impossible, and
 * exactly what the generation guard must defend against if a host scheduler misbehaves.
 */
function controllableTimer() {
  const pending = new Map<number, () => void>(); // live (armed, not yet fired/canceled) callbacks
  const retained = new Map<number, () => void>(); // ALL callbacks ever scheduled, by handle id
  let nextId = 1;
  const schedule = (_ms: number, fn: () => void): unknown => {
    const id = nextId++;
    pending.set(id, fn);
    retained.set(id, fn);
    return id;
  };
  const cancel = (handle: unknown): void => {
    pending.delete(handle as number);
  };
  return {
    schedule,
    cancel,
    /** Owned (armed) handle ids, in scheduling order. */
    get ownedIds(): number[] {
      return [...pending.keys()];
    },
    get ownedCount(): number {
      return pending.size;
    },
    get lastOwnedId(): number | undefined {
      const ids = [...pending.keys()];
      return ids[ids.length - 1];
    },
    /** Deliver the currently-armed callback for `handle` (it fires). */
    fire(handle: unknown): void {
      const fn = retained.get(handle as number);
      pending.delete(handle as number);
      fn?.();
    },
    /** Fire whatever single handle is currently owned (fails if not exactly one). */
    fireOwned(): void {
      const ids = [...pending.keys()];
      if (ids.length !== 1) throw new Error(`expected exactly one owned handle, saw ${ids.length}`);
      this.fire(ids[0]);
    },
    /** Re-deliver a PREVIOUSLY scheduled callback (as if a canceled/consumed timer fired late). */
    deliverRetained(handle: unknown): void {
      const fn = retained.get(handle as number);
      if (!fn) throw new Error(`no retained callback for handle ${String(handle)}`);
      fn();
    },
  };
}

/** A reclaim that counts entries and (optionally) blocks until `hold.promise` resolves. */
function reclaim(entered: { n: number }, hold?: { promise: Promise<void> }) {
  return async () => {
    entered.n += 1;
    if (hold) await hold.promise;
    return COMPLETE;
  };
}

function makeScheduler(
  timer: ReturnType<typeof controllableTimer>,
  opts: {
    targets?: readonly SyncIdentity[];
    reclaims?: Record<string, () => Promise<unknown>>;
    intervalMs?: number;
    runOnStart?: boolean;
  },
) {
  const targets = opts.targets ?? [ID];
  return new IdleGcScheduler({
    resolveLeader: (identity) => {
      const r = opts.reclaims?.[identity.datasetKey];
      return { coordinator: leaderStub(), reclaim: r ?? (async () => COMPLETE) };
    },
    targets: targets.map((identity) => ({ identity })),
    intervalMs: opts.intervalMs ?? 1_000,
    runOnStart: opts.runOnStart,
    schedule: timer.schedule,
    cancel: timer.cancel,
  });
}

const flush = () => vi.advanceTimersByTimeAsync(0); // drain microtasks

// Fake timers here only drive async microtask flushing (`flush`) and the one fake-timer guard test;
// the scheduler's cadence is exercised through the injected `controllableTimer`, not the global timer.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('SM-199 Finding A — obsolete timer callback cannot take ownership (generation advances)', () => {
  it('a fired callback from generation A, delivered AFTER stop→start, does not run a pass or re-arm', async () => {
    const timer = controllableTimer();
    const id = { entered: { n: 0 } };
    const sched = makeScheduler(timer, { reclaims: { customers: reclaim(id.entered) } });

    sched.start();
    const genAHandle = timer.lastOwnedId!;
    expect(timer.ownedCount).toBe(1);

    // Capture A's callback (A's timer is still "owned" at this instant), then stop() cancels it and
    // start() arms a NEW generation-B timer.
    sched.stop();
    sched.start();
    const genBHandle = timer.lastOwnedId!;
    expect(genBHandle).not.toBe(genAHandle);
    expect(timer.ownedCount).toBe(1); // exactly one owned timer — B's

    const passesBefore = id.entered.n;

    // Deliver the OBSOLETE generation-A callback now (as a misbehaving host scheduler might).
    timer.deliverRetained(genAHandle);
    await flush();

    // It must not run a pass, and must not have replaced/cleared B's owned timer.
    expect(id.entered.n).toBe(passesBefore);
    expect(timer.ownedIds).toEqual([genBHandle]); // B still solely owns the one live timer

    // And B still works: firing B's handle ticks normally.
    timer.fire(genBHandle);
    await flush();
    expect(id.entered.n).toBe(passesBefore + 1);
    expect(timer.ownedCount).toBe(1);
    sched.dispose();
    expect(timer.ownedCount).toBe(0);
  });

  it('a re-delivered callback of an already-consumed handle is ignored (cannot run a second pass)', async () => {
    const timer = controllableTimer();
    const id = { entered: { n: 0 } };
    const sched = makeScheduler(timer, { reclaims: { customers: reclaim(id.entered) } });
    sched.start();
    // Capture callback A, then consume it. A fired handle keeps its captured generation, while the
    // fire re-arms a fresh handle that captures the CURRENT generation — so a re-delivery of A (the
    // consumed handle) is recognised as stale by the generation guard.
    const handle = timer.lastOwnedId!;
    timer.fireOwned(); // consume once → one pass + a fresh re-arm
    await flush(); // let the async pass settle
    expect(id.entered.n).toBe(1);
    const afterFirst = timer.lastOwnedId!;
    expect(afterFirst).not.toBe(handle);
    // Re-deliver the SAME (now-consumed) callback a second time.
    timer.deliverRetained(handle);
    await flush();
    expect(id.entered.n).toBe(1); // no second pass
    expect(timer.ownedIds).toEqual([afterFirst]); // the fresh timer is untouched
    sched.dispose();
  });
});

describe('SM-199 Finding B — a dirty follow-up cannot start a pass after stop()/restart', () => {
  it('start → block first pass → coalesced tick → stop() → release → NO new automatic pass', async () => {
    const timer = controllableTimer();
    let release!: () => void;
    const hold = { promise: new Promise<void>((r) => (release = r)) };
    const id = { entered: { n: 0 } };
    const sched = makeScheduler(timer, { reclaims: { customers: reclaim(id.entered, hold) } });

    sched.start();
    timer.fireOwned(); // pass #1 enters and blocks
    await flush();
    expect(id.entered.n).toBe(1);

    // A second tick arrives while pass #1 is in flight → coalesced (one follow-up queued).
    timer.fireOwned();
    await flush();
    expect(id.entered.n).toBe(1); // still just the in-flight pass; the tick only marked dirty

    // Stop, THEN release the in-flight pass. The coalesced follow-up must NOT run after stop().
    sched.stop();
    release();
    await sched.whenIdle();
    await flush();
    expect(id.entered.n).toBe(1); // zero new automatic GC operations after stop

    await vi.advanceTimersByTimeAsync(10_000);
    expect(id.entered.n).toBe(1);
    sched.dispose();
  });

  it('an ordinary in-flight coalesced tick still runs exactly one follow-up during normal operation', async () => {
    // Sanity: the fix must NOT break coalescing while the scheduler stays started.
    const timer = controllableTimer();
    let release!: () => void;
    const hold = { promise: new Promise<void>((r) => (release = r)) };
    const id = { entered: { n: 0 } };
    const sched = makeScheduler(timer, { reclaims: { customers: reclaim(id.entered, hold) } });
    sched.start();
    timer.fireOwned(); // pass #1 blocks
    await flush();
    timer.fireOwned(); // tick while in flight → dirty
    timer.fireOwned(); // ANOTHER tick → still just one follow-up (coalesce, not a queue)
    await flush();
    expect(id.entered.n).toBe(1);
    release();
    await sched.whenIdle();
    await flush();
    expect(id.entered.n).toBe(2); // exactly one follow-up ran
    sched.dispose();
  });

  it('stop→restart WHILE a dirty pass is pending: the old dirty intent does not run under the new lifecycle', async () => {
    const timer = controllableTimer();
    let releaseOld!: () => void;
    const hold = { promise: new Promise<void>((r) => (releaseOld = r)) };
    const id = { entered: { n: 0 } };
    const sched = makeScheduler(timer, { reclaims: { customers: reclaim(id.entered, hold) } });
    sched.start();
    timer.fireOwned(); // pass #1 (gen A) blocks
    await flush();
    timer.fireOwned(); // coalesced tick in gen A (dirty)
    await flush();
    expect(id.entered.n).toBe(1);

    // Restart BEFORE the old pass settles.
    sched.stop();
    sched.start(); // generation B
    releaseOld(); // old pass (gen A) settles now
    await sched.whenIdle();
    await flush();
    expect(id.entered.n).toBe(1); // gen-A dirty intent did NOT run under gen B

    // With a valid new-generation tick, the new lifecycle works normally.
    timer.fireOwned();
    await flush();
    expect(id.entered.n).toBe(2);
    sched.dispose();
  });

  it('R2 §3 — concurrent: A in-flight, stop→start B, valid B tick while A in flight → exactly one B follow-up, no overlap, no obsolete dirty', async () => {
    // Generation A has an in-flight pass. Before it settles we stop and start generation B, then
    // deliver a VALID generation-B tick while A is STILL in flight. Releasing A must yield EXACTLY one
    // generation-B follow-up — the legitimate current-generation demand is not discarded — with no
    // overlapping passes and no obsolete (generation-A) dirty intent taking effect.
    const timer = controllableTimer();
    let inFlight = 0;
    let maxConcurrent = 0;
    let releases: Array<() => void> = [];
    const entered = { n: 0 };
    const reclaimHold = () => {
      entered.n += 1;
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      let release!: () => void;
      const p = new Promise<void>((r) => (release = r));
      releases.push(release);
      return p;
    };
    const sched = makeScheduler(timer, {
      reclaims: {
        customers: async () => {
          await reclaimHold();
          inFlight -= 1;
          return COMPLETE;
        },
      },
    });

    sched.start(); // generation A
    timer.fireOwned(); // A's pass #1 enters and blocks (in flight)
    await flush();
    expect(entered.n).toBe(1);

    // Stop and start generation B BEFORE A settles.
    sched.stop();
    sched.start();
    expect(timer.ownedCount).toBe(1); // exactly one (B) timer owned

    // Deliver a VALID generation-B tick while A is STILL in flight. A is still the in-flight pass for
    // the SAME identity, so this coalesces onto it — but under generation B, so it is legitimate
    // current-generation demand, not obsolete gen-A demand.
    timer.fireOwned();
    await flush();
    expect(entered.n).toBe(1); // still just A's in-flight pass; B's tick coalesced onto it

    // Release A. The settlement must launch EXACTLY ONE generation-B follow-up.
    const releaseA = releases.shift()!;
    releaseA();
    await flush();
    expect(entered.n).toBe(2); // exactly one B follow-up started
    expect(maxConcurrent).toBe(1); // never overlapping passes

    // Release the B follow-up and drain; no further passes (no obsolete dirty intent, no queue).
    const releaseB = releases.shift()!;
    releaseB();
    await sched.whenIdle();
    await flush();
    expect(entered.n).toBe(2);
    expect(maxConcurrent).toBe(1);
    sched.dispose();
  });

  it('dispose while a dirty follow-up is pending never runs it', async () => {
    const timer = controllableTimer();
    let release!: () => void;
    const hold = { promise: new Promise<void>((r) => (release = r)) };
    const id = { entered: { n: 0 } };
    const sched = makeScheduler(timer, { reclaims: { customers: reclaim(id.entered, hold) } });
    sched.start();
    timer.fireOwned();
    await flush();
    timer.fireOwned(); // dirty
    await flush();
    sched.dispose(); // dispose with a dirty follow-up pending
    release();
    await sched.whenIdle();
    await flush();
    expect(id.entered.n).toBe(1);
    expect(timer.ownedCount).toBe(0);
  });

  it('multiple targets coalesce independently: a stop during one in-flight pass does not run either follow-up', async () => {
    const timer = controllableTimer();
    let releaseA!: () => void;
    const holdA = { promise: new Promise<void>((r) => (releaseA = r)) };
    const a = { entered: { n: 0 } };
    const b = { entered: { n: 0 } };
    const sched = makeScheduler(timer, {
      targets: [ID, ID2],
      reclaims: { customers: reclaim(a.entered, holdA), orders: reclaim(b.entered) },
    });
    sched.start();
    timer.fireOwned(); // both targets tick; customers blocks, orders completes
    await flush();
    // The cadence re-armed a new timer; fire it again while customers is in flight → coalesce.
    timer.fireOwned();
    await flush();
    expect(a.entered.n).toBe(1);
    sched.stop();
    releaseA();
    await sched.whenIdle();
    await flush();
    expect(a.entered.n).toBe(1); // no follow-up for customers after stop
    sched.dispose();
  });
});

describe('SM-199 Finding C — reentrant lifecycle from host hooks', () => {
  it('stop() from onOutcome (during callback execution) re-arms nothing and runs no extra passes', async () => {
    const timer = controllableTimer();
    let entered = 0;
    let stopped = false;
    const sched: IdleGcScheduler = new IdleGcScheduler({
      resolveLeader: () => ({
        coordinator: leaderStub(),
        reclaim: async () => {
          entered += 1;
          return COMPLETE;
        },
      }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
      onOutcome: () => {
        if (!stopped) {
          stopped = true;
          sched.stop(); // reentrant stop during the pass's synchronous outcome observation
        }
      },
    });
    sched.start();
    timer.fireOwned();
    await flush();
    expect(stopped).toBe(true);
    expect(timer.ownedCount).toBe(0); // the tick observed stop() and did not re-arm
    const after = entered;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(entered).toBe(after);
    sched.dispose();
  });

  it('dispose() from onOutcome re-arms nothing and leaves zero owned timers', async () => {
    const timer = controllableTimer();
    let entered = 0;
    let disposed = false;
    const sched: IdleGcScheduler = new IdleGcScheduler({
      resolveLeader: () => ({
        coordinator: leaderStub(),
        reclaim: async () => {
          entered += 1;
          return COMPLETE;
        },
      }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
      onOutcome: () => {
        if (!disposed) {
          disposed = true;
          sched.dispose();
        }
      },
    });
    sched.start();
    timer.fireOwned();
    await flush();
    expect(disposed).toBe(true);
    expect(timer.ownedCount).toBe(0);
    expect(sched.isDisposed).toBe(true);
  });

  it('a reentrant stop() observed during start() (runOnStart) leaves zero owned timers', async () => {
    const timer = controllableTimer();
    let entered = 0;
    let stopped = false;
    const sched: IdleGcScheduler = new IdleGcScheduler({
      resolveLeader: () => ({
        coordinator: leaderStub(),
        reclaim: async () => {
          entered += 1;
          return COMPLETE;
        },
      }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      runOnStart: true,
      schedule: timer.schedule,
      cancel: timer.cancel,
      onOutcome: () => {
        if (!stopped) {
          stopped = true;
          sched.stop();
        }
      },
    });
    sched.start(); // runOnStart runs a pass whose outcome stops the scheduler synchronously
    await flush();
    expect(stopped).toBe(true);
    expect(timer.ownedCount).toBe(0); // start()'s arm() is a no-op once started is false
    const after = entered;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(entered).toBe(after);
    sched.dispose();
  });

  it('a re-arm schedule() throw is contained (recorded) and owns no timer', async () => {
    let scheduleCalls = 0;
    const sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leaderStub(), reclaim: async () => COMPLETE }),
      targets: [{ identity: ID }],
      intervalMs: 1_000,
      // First arm succeeds; the automatic re-arm after the tick throws.
      schedule: (_ms, fn) => {
        scheduleCalls += 1;
        if (scheduleCalls === 1) return setTimeout(fn, 1_000);
        throw new Error('schedule failed on re-arm');
      },
      cancel: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
    sched.start();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000); // tick fires, pass runs, re-arm throws
    // The contained failure is recorded in the existing bounded diagnostics log (no public `errors`).
    expect(sched.log.some((r) => r.reason === 'schedule-error')).toBe(true);
    expect(vi.getTimerCount()).toBe(0); // nothing owned after a contained re-arm failure
    sched.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
