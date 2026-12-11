/**
 * SM-199 — IdleGcScheduler native-default integration (REAL Node.js timers, no fakes).
 *
 * Runs the DEFAULT scheduler against Node's REAL `setTimeout`/`setInterval` and asserts ACTUAL native
 * handle ownership and callback counts. The instrumentation is a **faithful observational wrapper**:
 *
 *  - it returns the REAL native handle (never a synthetic object) so the scheduler and Node see the
 *    exact same handle and native semantics (including `unref()` and the event loop's liveness);
 *  - `clearTimeout`/`clearInterval` delegate to the ORIGINAL native functions for EVERY handle (a
 *    real handle, or anything untracked), so a cancellation genuinely releases the native resource;
 *  - it preserves callback arguments and is distinguishable-fired / canceled / pending: a record is
 *    removed from the live set when the callback fires or is canceled;
 *  - it never wraps the spec's OWN `sleep()` (a separately captured native `setTimeout`).
 *
 * §5 PUBLISHED-PACKAGE NEGATIVE CONTROL: an OPT-IN test (gated behind `SM199_NEGATIVE_CONTROL=1`,
 * so it does NOT run in every unit suite) drives the ACTUAL published `@smilodon/data-hub@1.0.0`
 * archive (integrity-verified) in an ISOLATED child process via the bounded negative-control harness.
 * It reports native timers vs. reclamation SEPARATELY — correcting the earlier handwritten model
 * (which omitted the published `started` guard and conflated delivery with reclamation).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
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

const COMPLETE = {
  status: 'complete',
  reclaimedRevisions: [],
  deletedRecordRows: 0,
  deletedNavRows: 0,
  deferred: 0,
  interruptedRevisions: [],
} as const;

// ---- Faithful observational instrumentation over the REAL native timers ----
const orig = {
  setTimeout: globalThis.setTimeout,
  setInterval: globalThis.setInterval,
  clearTimeout: globalThis.clearTimeout,
  clearInterval: globalThis.clearInterval,
};
const sleep = (ms: number) => new Promise<void>((r) => orig.setTimeout(r, ms)); // uninstrumented

type Kind = 'timeout' | 'interval';
interface Rec {
  readonly kind: Kind;
  readonly callback: unknown;
  state: 'pending' | 'fired' | 'canceled';
}
// Real native handle -> record. Only handles OUR wrappers created are tracked; every clear delegates
// to the native function regardless.
const tracked = new Map<unknown, Rec>();
const acc = { timeouts: 0, intervals: 0, canceled: 0, fired: 0, maxLive: 0, liveNow: 0, callbacks: 0 };
function refresh() {
  let live = 0;
  for (const r of tracked.values()) if (r.state === 'pending') live += 1;
  acc.liveNow = live;
  if (live > acc.maxLive) acc.maxLive = live;
}
function resetAcc() {
  tracked.clear();
  acc.timeouts = acc.intervals = acc.canceled = acc.fired = acc.maxLive = acc.liveNow = acc.callbacks = 0;
}

function install() {
  (globalThis as unknown as { setTimeout: unknown }).setTimeout = function (
    fn: (...a: unknown[]) => unknown,
    ms: number,
    ...rest: unknown[]
  ) {
    const rec: Rec = { kind: 'timeout', callback: fn, state: 'pending' };
    const w = function (this: unknown, ...a: unknown[]) {
      acc.callbacks += 1;
      acc.fired += 1;
      if (rec.state === 'pending') rec.state = 'fired';
      refresh();
      return fn.apply(this, a); // preserve `this` and args
    };
    const rh = orig.setTimeout(w as never, ms, ...(rest as never[]));
    tracked.set(rh, rec);
    acc.timeouts += 1;
    refresh();
    return rh; // the REAL handle
  };
  (globalThis as unknown as { setInterval: unknown }).setInterval = function (
    fn: (...a: unknown[]) => unknown,
    ms: number,
    ...rest: unknown[]
  ) {
    const rec: Rec = { kind: 'interval', callback: fn, state: 'pending' };
    const w = function (this: unknown, ...a: unknown[]) {
      acc.callbacks += 1;
      return fn.apply(this, a);
    };
    const rh = orig.setInterval(w as never, ms, ...(rest as never[]));
    tracked.set(rh, rec);
    acc.intervals += 1;
    refresh();
    return rh;
  };
  (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = (h: unknown) => {
    orig.clearTimeout(h as never); // ALWAYS delegate to native
    const rec = tracked.get(h);
    if (rec && rec.state === 'pending') {
      rec.state = 'canceled';
      acc.canceled += 1;
      refresh();
    }
  };
  (globalThis as unknown as { clearInterval: unknown }).clearInterval = (h: unknown) => {
    orig.clearInterval(h as never);
    const rec = tracked.get(h);
    if (rec && rec.state === 'pending') {
      rec.state = 'canceled';
      acc.canceled += 1;
      refresh();
    }
  };
}
function restore() {
  (globalThis as unknown as { setTimeout: unknown }).setTimeout = orig.setTimeout;
  (globalThis as unknown as { setInterval: unknown }).setInterval = orig.setInterval;
  (globalThis as unknown as { clearTimeout: unknown }).clearTimeout = orig.clearTimeout;
  (globalThis as unknown as { clearInterval: unknown }).clearInterval = orig.clearInterval;
}

function makeScheduler(reclaim: () => Promise<unknown>, intervalMs = 5) {
  return new IdleGcScheduler({
    resolveLeader: () => ({ coordinator: leaderStub(), reclaim }),
    targets: [{ identity: ID }],
    intervalMs,
  });
}

describe('SM-199 — IdleGcScheduler native-default integration (real Node.js timers)', () => {
  beforeEach(() => {
    resetAcc();
    install();
  });
  afterEach(() => {
    restore();
  });

  it('instrumentation self-check: a canceled native timer NEVER fires; a live one does', async () => {
    let fired = 0;
    const canceledHandle = globalThis.setTimeout(() => (fired += 1), 10);
    globalThis.clearTimeout(canceledHandle); // cancel before it is due
    const liveHandle = globalThis.setTimeout(() => (fired += 1), 5);
    expect(liveHandle).not.toBe(canceledHandle);
    await sleep(40); // well past both deadlines
    expect(fired).toBe(1); // only the live timer fired; the canceled one did not
    expect(acc.canceled).toBe(1);
    expect(acc.liveNow).toBe(0);
  });

  it('default native timer is a one-shot setTimeout (never a repeating interval); ≤ 1 live across cycles', async () => {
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
    let passes = 0;
    const sched = makeScheduler(async () => {
      passes += 1;
      return COMPLETE;
    });
    sched.start();
    await sleep(60);
    sched.stop();
    expect(acc.liveNow).toBe(0); // the owned one-shot was natively canceled
    const after = passes;
    const callbacksAfter = acc.callbacks;
    await sleep(80);
    expect(passes).toBe(after); // zero automatic GC operations after stop
    expect(acc.callbacks).toBe(callbacksAfter); // and zero further native callback invocations
    sched.dispose();
  });

  it('dispose() releases timers; zero automatic passes run afterward', async () => {
    let passes = 0;
    const sched = makeScheduler(async () => {
      passes += 1;
      return COMPLETE;
    });
    sched.start();
    await sleep(60);
    sched.dispose();
    expect(acc.liveNow).toBe(0); // owned one-shot natively canceled at dispose
    const after = passes;
    const callbacksAtDispose = acc.callbacks;
    await sleep(80);
    expect(passes).toBe(after); // zero further GC passes
    expect(acc.callbacks).toBe(callbacksAtDispose); // and ZERO native callbacks after dispose
  });

  it('repeated start/stop cycles on real timers do not accumulate resources', async () => {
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

  // §5: the published-package negative control is a QUALIFICATION artifact, not a unit-suite test —
  // it downloads/unpacks the real 1.0.0 archive and is therefore gated behind an explicit opt-in so
  // it does NOT run in every `npm test` / CI unit suite. Enable with `SM199_NEGATIVE_CONTROL=1`.
  const runNegativeControl = process.env.SM199_NEGATIVE_CONTROL === '1';
  it.skipIf(!runNegativeControl)(
    'PUBLISHED-PACKAGE NEGATIVE CONTROL (isolated subprocess): real 1.0.0 archive leaks repeating timers, but the started guard means ZERO new passes/reclamations after stop',
    { timeout: 150_000, retry: 0 },
    () => {
      // §5: replaces the earlier HANDWRITTEN buggy model (which omitted the published `started`
      // guard and conflated native delivery with reclamation). This drives the ACTUAL published
      // 1.0.0 archive (integrity-verified) via the bounded negative-control harness, in a child so
      // leaked intervals cannot pollute this worker.
      const here = dirname(fileURLToPath(import.meta.url));
      const childPath = resolve(here, 'fixtures/sm199-published-negative-control-child.mjs');
      const res = spawnSync(process.execPath, [childPath], {
        encoding: 'utf8',
        timeout: 140_000,
      });
      // A timeout/kill is a harness failure, not a product finding.
      expect(res.error, `child failed to run: ${res.error?.message ?? ''}`).toBeUndefined();
      expect(res.status, `child exited ${res.status}; stderr: ${res.stderr}`).toBe(0);
      const out = JSON.parse(res.stdout.trim().split('\n').pop() as string) as {
        source: string;
        identity: { name: string; version: string; integrity: string | null };
        native: {
          timersCreatedDuringRun: { timeouts: number; intervals: number };
          maxLiveDuringRun: number;
          liveAfterStop: number;
          liveAfterDispose: number;
          nativeCallbacksAfterStop: number;
          nativeCallbacksAfterDispose: number;
        };
        scheduler: {
          passInitiationsAtStop: number;
          newPassInitiationsAfterStop: number;
          reclaimInvocationsAtStop: number;
          reclaimInvocationsAfterStop: number;
          newPassInitiationsAfterDispose: number;
        };
        interpretation: { leakedRepeatingTimers: boolean; passesKeepRunningAfterStop: boolean };
      };

      // It is the actual published artifact, not a stand-in.
      expect(out.source).toBe('published-npm-archive');
      expect(out.identity.name).toBe('@smilodon/data-hub');
      expect(out.identity.version).toBe('1.0.0');

      // The DEFECT as shipped: repeating `setInterval`s are created and leak past stop/dispose.
      expect(out.native.timersCreatedDuringRun.intervals).toBeGreaterThan(0);
      expect(out.native.timersCreatedDuringRun.timeouts).toBe(0); // published used setInterval
      expect(out.native.liveAfterStop).toBeGreaterThan(0); // handles survive stop
      expect(out.native.liveAfterDispose).toBeGreaterThan(0); // and dispose
      expect(out.native.nativeCallbacksAfterStop).toBeGreaterThan(0); // still delivering callbacks
      expect(out.interpretation.leakedRepeatingTimers).toBe(true);

      // The CORRECTION to the earlier misleading model: because the published callback contains a
      // `started` guard, those leaked intervals start NO new pass and reclaim NOTHING after stop.
      expect(out.scheduler.newPassInitiationsAfterStop).toBe(0);
      expect(out.scheduler.reclaimInvocationsAfterStop).toBe(0);
      expect(out.scheduler.newPassInitiationsAfterDispose).toBe(0);
      expect(out.interpretation.passesKeepRunningAfterStop).toBe(false);
    },
  );
});
