/**
 * SM-199 — IdleGcScheduler native-default integration (REAL Node.js timers, no fakes).
 *
 * Unlike the deterministic fake-timer suite (`b2-idle-gc-timer-ownership.spec.ts`), this spec runs the
 * DEFAULT scheduler against Node's REAL `setTimeout`/`setInterval` and asserts ACTUAL handle ownership
 * and callback counts. Instrumentation DELEGATES to the native functions and only OBSERVES: it records
 * create/cancel and removes a handle from the live set when it FIRES (a one-shot that fired is no
 * longer live) or is canceled. Scheduling semantics are unchanged; the spec's own `sleep()` uses a
 * separately captured native `setTimeout` so it never pollutes the accounting.
 *
 * Node is the "bounded subprocess" environment recommended by the issue: it must own ≤ 1 live timer,
 * release it on stop()/dispose(), and run zero automatic passes after shutdown.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { IdleGcScheduler } from '../../src/sync/idle-gc';
import type { LeaderCoordinator } from '../../src/sync/leader';
import type { SyncIdentity } from '../../src/sync/types';

const ID: SyncIdentity = { scopeIdentity: 'tenant-a', datasetKey: 'customers', definitionVersion: 'v1' };

const leaderStub = () =>
  ({
    isLeader: () => true,
    tryAcquireLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    authorizeLeadership: async () => ({ tabId: 't', leaderEpoch: 1, authEpoch: 1 }),
    grantForReclaim: async () => ({ leaderEpoch: 1, metaKey: 'k', onStale: () => new Error('stale') }),
  }) as unknown as LeaderCoordinator;

// ---- Observational instrumentation over the REAL native timers ----
const orig = {
  setTimeout: globalThis.setTimeout,
  setInterval: globalThis.setInterval,
  clearTimeout: globalThis.clearTimeout,
  clearInterval: globalThis.clearInterval,
};
const sleep = (ms: number) => new Promise<void>((r) => orig.setTimeout(r, ms)); // uninstrumented

type Handle = { kind: 'timeout' | 'interval' };
const live = new Set<Handle>();
// Logical handle -> REAL native handle, so clearTimeout/clearInterval actually CANCEL the native
// timer. Without delegating the cancel, a "canceled" timer would keep firing natively and the
// ownership accounting would be wrong (a fired-but-canceled handle would appear to leak).
const real = new Map<Handle, unknown>();
const acc = { intervals: 0, timeouts: 0, cancelled: 0, fired: 0, maxLive: 0, liveNow: 0, callbacks: 0 };
function refresh() {
  acc.liveNow = live.size;
  if (live.size > acc.maxLive) acc.maxLive = live.size;
}
function resetAcc() {
  live.clear();
  real.clear();
  acc.intervals = acc.timeouts = acc.cancelled = acc.fired = acc.maxLive = acc.liveNow = acc.callbacks = 0;
}

const COMPLETE = {
  status: 'complete',
  reclaimedRevisions: [],
  deletedRecordRows: 0,
  deletedNavRows: 0,
  deferred: 0,
  interruptedRevisions: [],
} as const;

describe('SM-199 — IdleGcScheduler native-default integration (real Node.js timers)', () => {
  beforeAll(() => {
    (globalThis as unknown as { setTimeout: unknown }).setTimeout = function (
      fn: (...a: unknown[]) => unknown,
      ms: number,
      ...rest: unknown[]
    ) {
      const h: Handle = { kind: 'timeout' };
      const w = function (this: unknown, ...a: unknown[]) {
        acc.callbacks += 1;
        acc.fired += 1;
        live.delete(h);
        real.delete(h);
        refresh();
        return fn.apply(this, a);
      };
      const rh = orig.setTimeout(w as never, ms, ...(rest as never[]));
      real.set(h, rh);
      live.add(h);
      acc.timeouts += 1;
      refresh();
      return h;
    };
    (globalThis as unknown as { setInterval: unknown }).setInterval = function (
      fn: (...a: unknown[]) => unknown,
      ms: number,
      ...rest: unknown[]
    ) {
      const h: Handle = { kind: 'interval' };
      const w = function (this: unknown, ...a: unknown[]) {
        acc.callbacks += 1;
        return fn.apply(this, a);
      };
      const rh = orig.setInterval(w as never, ms, ...(rest as never[]));
      real.set(h, rh);
      live.add(h);
      acc.intervals += 1;
      refresh();
      return h;
    };
    (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = (h: unknown) => {
      const hh = h as Handle | undefined;
      if (hh && (hh.kind === 'timeout' || hh.kind === 'interval')) {
        const rh = real.get(hh);
        if (rh !== undefined) orig.clearTimeout(rh as never); // actually cancel the native timer
        real.delete(hh);
        if (live.delete(hh)) acc.cancelled += 1;
        refresh();
      }
    };
    (globalThis as unknown as { clearInterval: unknown }).clearInterval = (h: unknown) => {
      const hh = h as Handle | undefined;
      if (hh && hh.kind === 'interval') {
        const rh = real.get(hh);
        if (rh !== undefined) orig.clearInterval(rh as never);
        real.delete(hh);
        if (live.delete(hh)) acc.cancelled += 1;
        refresh();
      }
    };
  });

  afterAll(() => {
    (globalThis as unknown as { setTimeout: unknown }).setTimeout = orig.setTimeout;
    (globalThis as unknown as { setInterval: unknown }).setInterval = orig.setInterval;
    (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = orig.clearTimeout;
    (globalThis as unknown as { clearInterval: unknown }).clearInterval = orig.clearInterval;
  });

  function makeScheduler(reclaim: () => Promise<unknown>, intervalMs = 5) {
    return new IdleGcScheduler({
      resolveLeader: () => ({ coordinator: leaderStub(), reclaim }),
      targets: [{ identity: ID }],
      intervalMs,
    });
  }

  it('default native timer is a one-shot setTimeout (never a repeating interval); ≤ 1 live across cycles', async () => {
    resetAcc();
    let passes = 0;
    const sched = makeScheduler(async () => {
      passes += 1;
      return COMPLETE;
    });
    sched.start();
    await sleep(120); // ~24 cycles at 5ms
    expect(acc.intervals).toBe(0); // default must not create repeating intervals
    expect(acc.timeouts).toBeGreaterThan(0);
    expect(acc.maxLive).toBeLessThanOrEqual(1); // bounded to one owned one-shot at a time
    expect(passes).toBeGreaterThan(0);
    sched.dispose();
    expect(acc.liveNow).toBe(0); // no owned timer survives dispose
  });

  it('stop() releases scheduler-owned timers; zero automatic passes run afterward', async () => {
    resetAcc();
    let passes = 0;
    const sched = makeScheduler(async () => {
      passes += 1;
      return COMPLETE;
    });
    sched.start();
    await sleep(60);
    sched.stop();
    expect(acc.liveNow).toBe(0); // the owned one-shot was canceled
    const after = passes;
    await sleep(80);
    expect(passes).toBe(after); // zero automatic GC operations after stop
    sched.dispose();
  });

  it('dispose() releases timers; zero automatic passes run afterward', async () => {
    resetAcc();
    let passes = 0;
    const sched = makeScheduler(async () => {
      passes += 1;
      return COMPLETE;
    });
    sched.start();
    await sleep(60);
    sched.dispose();
    expect(acc.liveNow).toBe(0);
    const after = passes;
    await sleep(80);
    expect(passes).toBe(after);
  });

  it('repeated start/stop cycles on real timers do not accumulate resources', async () => {
    resetAcc();
    const sched = makeScheduler(async () => COMPLETE, 2);
    let maxLive = 0;
    for (let i = 0; i < 40; i++) {
      sched.start();
      maxLive = Math.max(maxLive, acc.liveNow);
      await sleep(6);
      sched.stop();
      expect(acc.liveNow).toBe(0); // all scheduler-owned timers released each cycle
    }
    expect(maxLive).toBeLessThanOrEqual(1);
    sched.dispose();
    expect(acc.liveNow).toBe(0);
  });

  it('in-flight settlement does not resurrect scheduling after dispose', async () => {
    resetAcc();
    let entered = 0;
    let release: (() => void) | null = null;
    const sched = makeScheduler(async () => {
      entered += 1;
      if (entered === 1) await new Promise<void>((r) => (release = r));
      return COMPLETE;
    }, 5);
    sched.start();
    await sleep(20); // the first pass entered and is blocked
    expect(release).not.toBeNull();
    const entriesAtDispose = entered;
    sched.dispose();
    release!(); // settle the in-flight pass AFTER disposal
    await sleep(40);
    expect(entered).toBe(entriesAtDispose); // settlement did not start another pass
    expect(acc.liveNow).toBe(0);
  });
});
