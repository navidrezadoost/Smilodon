/**
 * SM-199-IDLE-GC-01-R2 — synchronous reentrant lifecycle boundaries.
 *
 * The reviewed candidate (4cb964a) validates the generation only ONCE before entering `tick()`'s
 * target loop, and re-arms without binding the re-arm to the tick's owning generation. That leaves
 * these holes, each reproduced here with a SYNCHRONOUS host callback (distinct from the asynchronous
 * `onOutcome`, which runs after the timer callback returns):
 *
 *  1. `isAuthorized` stops the scheduler during target #1 → target #2 must not enter a new pass.
 *  2. `resolveLeader` stops / restarts the scheduler before the reclamation hook is entered.
 *  3. A synchronously-observed skipped outcome calls stop / stop→start.
 *  4. An obsolete tick returns from synchronous host-callback processing after a newer lifecycle has
 *     armed its timer → it must not clear/replace that timer.
 *  5. The valid new-generation timer retains its exact handle identity.
 *  6. A reentrant `runOnStart` pass does not overwrite ownership established by a newer `start`.
 *
 * Each test is deterministic (injected timer + synchronous stubs); no wall-clock timing is involved.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IdleGcScheduler } from '../../src/sync/idle-gc';
import type { LeaderCoordinator } from '../../src/sync/leader';
import type { SyncIdentity } from '../../src/sync/types';

const A: SyncIdentity = { scopeIdentity: 't', datasetKey: 'a', definitionVersion: 'v1' };
const B: SyncIdentity = { scopeIdentity: 't', datasetKey: 'b', definitionVersion: 'v1' };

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

/** Controllable one-shot scheduler; retains every scheduled callback by handle id. */
function controllableTimer() {
  const pending = new Map<number, () => void>();
  const retained = new Map<number, () => void>();
  let nextId = 1;
  return {
    schedule: (_ms: number, fn: () => void): unknown => {
      const id = nextId++;
      pending.set(id, fn);
      retained.set(id, fn);
      return id;
    },
    cancel(handle: unknown): void {
      pending.delete(handle as number);
    },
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
    fire(handle: unknown): void {
      const fn = retained.get(handle as number);
      pending.delete(handle as number);
      fn?.();
    },
    fireOwned(): void {
      const ids = [...pending.keys()];
      if (ids.length !== 1) throw new Error(`expected exactly one owned handle, saw ${ids.length}`);
      this.fire(ids[0]);
    },
    /** Deliver a PREVIOUSLY scheduled callback (as if a misbehaving host fired a canceled handle). */
    deliverRetained(handle: unknown): void {
      const fn = retained.get(handle as number);
      if (!fn) throw new Error(`no retained callback for handle ${String(handle)}`);
      fn();
    },
  };
}
type Timer = ReturnType<typeof controllableTimer>;

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('R2 §1 — isAuthorized stops the scheduler during target #1 (synchronous)', () => {
  it('a stop from isAuthorized during target A prevents target B from entering a pass', async () => {
    const timer = controllableTimer();
    const reclaimer: Record<'a' | 'b', number> = { a: 0, b: 0 };
    let sched!: IdleGcScheduler;
    let stopped = false;
    sched = new IdleGcScheduler({
      resolveLeader: (id) => ({
        coordinator: leaderStub(),
        reclaim: async () => {
          reclaimer[id.datasetKey as 'a' | 'b'] += 1;
          return COMPLETE;
        },
      }),
      targets: [{ identity: A }, { identity: B }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
      isAuthorized: (id) => {
        // Synchronously stop while authorizing the FIRST target's pass.
        if (id.datasetKey === 'a' && !stopped) {
          stopped = true;
          sched.stop();
        }
        return true;
      },
    });
    sched.start();
    timer.fireOwned(); // tick → A authorized (stops), then B must NOT enter
    await flush();
    expect(stopped).toBe(true);
    // A stopped during its own authorization, BEFORE it entered the in-flight (hook) boundary, so its
    // pass is not entered; the invariant under test is that B does not enter afterwards either.
    expect(reclaimer.a).toBe(0);
    expect(reclaimer.b).toBe(0); // B must not enter a new pass after the synchronous stop
    expect(timer.ownedCount).toBe(0); // stop released the timer; obsolete tick did not re-arm
    sched.dispose();
  });
});

describe('R2 §2 — resolveLeader stops / restarts before the hook is entered (synchronous)', () => {
  it('a stop from resolveLeader prevents the target pass from entering and clears the timer', async () => {
    const timer = controllableTimer();
    let reclaimerEntered = 0;
    let sched!: IdleGcScheduler;
    let fired = false;
    sched = new IdleGcScheduler({
      resolveLeader: () => {
        if (!fired) {
          fired = true;
          sched.stop(); // synchronous stop before the reclaim hook runs
        }
        return {
          coordinator: leaderStub(),
          reclaim: async () => {
            reclaimerEntered += 1;
            return COMPLETE;
          },
        };
      },
      targets: [{ identity: A }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
    });
    sched.start();
    timer.fireOwned();
    await flush();
    expect(reclaimerEntered).toBe(0); // the pass must not enter after a synchronous stop
    expect(timer.ownedCount).toBe(0);
    sched.dispose();
  });

  it('a stop→start from resolveLeader keeps exactly the new lifecycle timer and blocks the obsolete pass', async () => {
    const timer = controllableTimer();
    let reclaimerEntered = 0;
    let sched!: IdleGcScheduler;
    let restarted = false;
    sched = new IdleGcScheduler({
      resolveLeader: () => {
        if (!restarted) {
          restarted = true;
          sched.stop();
          sched.start(); // arms a NEW generation timer synchronously
        }
        return {
          coordinator: leaderStub(),
          reclaim: async () => {
            reclaimerEntered += 1;
            return COMPLETE;
          },
        };
      },
      targets: [{ identity: A }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
    });
    sched.start();
    const genAHandle = timer.lastOwnedId!;
    timer.fireOwned(); // tick A (gen A) → resolveLeader stop→start (gen B)
    await flush();
    // The obsolete gen-A tick must not run a pass and must not re-arm over gen B's timer.
    expect(reclaimerEntered).toBe(0);
    expect(timer.ownedIds).toEqual([timer.lastOwnedId]); // exactly one owned timer
    expect(timer.ownedIds[0]).not.toBe(genAHandle); // and it is the NEW generation handle
    sched.dispose();
    expect(timer.ownedCount).toBe(0);
  });
});

describe('R2 §3 — a synchronously-observed skipped outcome calls stop / stop→start', () => {
  it('a synchronously-observed skipped outcome (isAuthorized=false) that stops does not run later targets', async () => {
    const timer = controllableTimer();
    const entered: Record<'a' | 'b', number> = { a: 0, b: 0 };
    let sched!: IdleGcScheduler;
    let stopped = false;
    // A is skipped SYNCHRONOUSLY (isAuthorized=false → record() runs synchronously inside tick()),
    // and the synchronous outcome observer stops the scheduler before B is processed.
    sched = new IdleGcScheduler({
      resolveLeader: (id) => ({
        coordinator: leaderStub(),
        reclaim: async () => {
          entered[id.datasetKey as 'a' | 'b'] += 1;
          return COMPLETE;
        },
      }),
      targets: [{ identity: A }, { identity: B }],
      intervalMs: 1_000,
      schedule: timer.schedule,
      cancel: timer.cancel,
      isAuthorized: (id) => id.datasetKey !== 'a', // A is not authorized → skipped synchronously
      onOutcome: (rec) => {
        if (rec.identity.datasetKey === 'a' && rec.outcome === 'skipped' && !stopped) {
          stopped = true;
          sched.stop();
        }
      },
    });
    sched.start();
    timer.fireOwned();
    expect(stopped).toBe(true); // onOutcome fired synchronously during the tick, before flush
    await flush();
    expect(entered.a).toBe(0); // A skipped — no reclamation
    expect(entered.b).toBe(0); // B must not enter after the synchronous stop
    expect(timer.ownedCount).toBe(0);
    sched.dispose();
  });
});

describe('R2 §4/§5 — obsolete tick returns after a newer lifecycle armed its timer', () => {
  it('a SYNCHRONOUS restart inside the tick does not let the obsolete re-arm replace the new timer', async () => {
    // The restart is triggered SYNCHRONOUSLY inside the tick (from isAuthorized), so the obsolete
    // timer callback is still on the stack: after it returns from processing, its re-arm must NOT
    // cancel/replace the newer lifecycle's timer. (An ASYNC reclaim restart lands after the obsolete
    // re-arm already ran, so it does not exercise this boundary — see the comment in the test file.)
    const timer = controllableTimer();
    let sched!: IdleGcScheduler;
    let restarted = false;
    let genBHandle: number | undefined;
    const schedule = (ms: number, fn: () => void): unknown => timer.schedule(ms, fn);
    sched = new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leaderStub(), reclaim: async () => COMPLETE }),
      targets: [{ identity: A }, { identity: B }], // B keeps the tick loop alive after A is authorized
      intervalMs: 1_000,
      schedule,
      cancel: timer.cancel,
      isAuthorized: (id) => {
        if (id.datasetKey === 'a' && !restarted) {
          restarted = true;
          sched.stop();
          sched.start(); // SYNCHRONOUS restart while the obsolete timer callback is still running
          genBHandle = timer.ownedIds[0]; // the newer lifecycle's timer, captured in place
        }
        return true;
      },
    });
    sched.start();
    const genA = timer.ownedIds[0];
    timer.fire(genA); // obsolete gen-A callback: isAuthorized restarts mid-tick, then the tick returns
    expect(genBHandle).toBeDefined();
    expect(genBHandle).not.toBe(genA);
    // §4/§5: after the obsolete callback returns, the NEW lifecycle's timer is still the sole owner.
    expect(timer.ownedIds).toEqual([genBHandle]);
    await flush();
    expect(timer.ownedIds).toEqual([genBHandle]); // still unchanged after the obsolete tick fully returns
    sched.dispose();
  });
});

describe('R2 §6 — reentrant runOnStart does not overwrite a newer start’s ownership', () => {
  it('runOnStart pass that synchronously restarts (via resolveLeader) keeps the newer start’s timer', async () => {
    const timer = controllableTimer();
    let sched!: IdleGcScheduler;
    let restarted = false;
    let genBHandle: number | undefined;
    sched = new IdleGcScheduler({
      resolveLeader: () => {
        // SYNCHRONOUS restart during the runOnStart pass (before the hook is entered).
        if (!restarted) {
          restarted = true;
          sched.stop();
          sched.start(); // newer start arms the new lifecycle's timer synchronously
          genBHandle = timer.ownedIds[0];
        }
        return { coordinator: leaderStub(), reclaim: async () => COMPLETE };
      },
      targets: [{ identity: A }],
      intervalMs: 1_000,
      runOnStart: true,
      schedule: timer.schedule,
      cancel: timer.cancel,
    });
    sched.start(); // gen-A runOnStart tick → resolveLeader restarts (gen B) synchronously
    expect(genBHandle).toBeDefined();
    // The obsolete runOnStart's start() must not overwrite the newer start's timer.
    expect(timer.ownedIds).toEqual([genBHandle]);
    await flush();
    expect(timer.ownedIds).toEqual([genBHandle]);
    sched.dispose();
  });
});
