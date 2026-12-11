import { test, expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Native-default IdleGcScheduler timer-ownership result published by the driver page (SM-199). */
interface ScenarioA {
  readonly advanced: boolean;
  readonly passesBeforeStop: number;
  readonly pendingAtStop: number;
  readonly pendingAfter: number;
  readonly newPassesAfterStop: number;
  readonly callbacksAfterStop: number;
  readonly timersCreated: number;
  readonly timersCanceled: number;
  readonly isStarted: boolean;
}
interface ScenarioB {
  readonly began: boolean;
  readonly pendingAtStop: number;
  readonly pendingAfter: number;
  readonly passesSettledAtStop: number;
  readonly passesSettledAfterStop: number;
  readonly newPassesAfterSettle: number;
  readonly callbacksAfterStop: number;
  readonly isStarted: boolean;
}
interface ScenarioC {
  readonly pendingAtDispose: number;
  readonly pendingAfter: number;
  readonly newPassesAfterDispose: number;
  readonly callbacksAfterDispose: number;
  readonly isDisposed: boolean;
}
interface ScenarioD {
  readonly maxLive: number;
  readonly pendingAfter: number;
  readonly isStarted: boolean;
}
interface ScenarioE {
  readonly began: boolean;
  readonly liveAfterRestart: number;
  readonly maxLiveAfterRestart: number;
  readonly newGenerationAdvanced: boolean;
  readonly isStarted: boolean;
}
interface TimerOwnershipResult {
  readonly ok: boolean;
  readonly browser: { readonly ua: string };
  readonly selfCheck: { readonly fired: number; readonly ok: boolean } | null;
  readonly scenarios: {
    readonly A?: ScenarioA;
    readonly B?: ScenarioB;
    readonly C?: ScenarioC;
    readonly D?: ScenarioD;
    readonly E?: ScenarioE;
  };
  readonly errors: string[];
}

declare global {
  interface Window {
    __IDLE_GC_TIMER_OWNERSHIP__?: TimerOwnershipResult;
  }
}

/**
 * SM-199 — IdleGcScheduler native timer ownership in a REAL browser.
 *
 * Drives the DEFAULT (native, self-rearming one-shot setTimeout) scheduler in the shipped bundle with
 * FAITHFUL instrumentation (every clear delegates to the real native clear, so a canceled timer can
 * never fire). Asserts actual timer-handle and callback accounting:
 *   - self-check: a canceled pending timer never fires (proves faithful instrumentation);
 *   - A: after stop() before the next tick is due, zero pending/callbacks/new passes;
 *   - B: stop() while a pass is in flight — the pass settles but starts no new pass, re-arms no timer,
 *        and produces zero further callbacks;
 *   - C: dispose() while active — zero pending/callbacks/new passes, isDisposed;
 *   - D: repeated start/stop cycles never leave more than ONE timer live and retain none;
 *   - E: stop()+start() while an old-generation pass is settling never exceeds ONE live timer and the
 *        new generation's cadence advances.
 *
 * Runs under every configured engine (Chromium / Firefox / WebKit) via the qualification config.
 */
test('SM-199 native-default IdleGcScheduler owns at most one timer and releases it on shutdown', async ({ page }, testInfo) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => {
    pageErrors.push(e.message);
    console.log('[pageerror]', e.message);
  });
  await page.goto('/qualification/idle-gc-timer-ownership.html');
  await page.waitForFunction(
    () => window.__IDLE_GC_TIMER_OWNERSHIP__ && typeof window.__IDLE_GC_TIMER_OWNERSHIP__.ok === 'boolean',
    undefined,
    { timeout: 90_000 },
  );
  const result = (await page.evaluate(() => window.__IDLE_GC_TIMER_OWNERSHIP__))!;
  console.log('[IDLE-GC-TIMER-OWNERSHIP] ' + JSON.stringify(result));

  const projectName = testInfo.project.name;
  const outDir = resolve(__dirname, 'test-results');
  await mkdir(outDir, { recursive: true });
  await writeFile(
    resolve(outDir, `idle-gc-timer-ownership-${projectName}.json`),
    JSON.stringify({ project: projectName, capturedAt: new Date().toISOString(), ...result }, null, 2),
  );

  expect(pageErrors, 'page errors: ' + (pageErrors.join(' | ') || '(none)')).toEqual([]);
  expect(result.errors, 'driver reported errors: ' + (result.errors.join(' | ') || '(none)')).toEqual([]);

  // ---- Self-check: faithful instrumentation — a canceled pending timer never fires. ----
  expect(result.selfCheck, 'driver never ran the instrumentation self-check').not.toBeNull();
  expect(result.selfCheck!.fired, 'a canceled pending timer fired (instrumentation is not faithful)').toBe(0);
  expect(result.selfCheck!.ok).toBe(true);

  const s = result.scenarios;

  // ---- A: stop() before the next tick is due. ----
  expect(s.A, 'scenario A missing').toBeDefined();
  expect(s.A!.advanced, 'A: cadence must advance before stop').toBe(true);
  expect(s.A!.passesBeforeStop).toBeGreaterThan(0);
  expect(s.A!.pendingAtStop, 'A: no timer may be pending at stop').toBe(0);
  expect(s.A!.pendingAfter, 'A: no timer may be pending after stop').toBe(0);
  expect(s.A!.newPassesAfterStop, 'A: no passes may run after stop').toBe(0);
  expect(s.A!.callbacksAfterStop, 'A: no callbacks may fire after stop').toBe(0);
  expect(s.A!.timersCanceled, 'A: the armed timer must be canceled (not left to fire)').toBeGreaterThan(0);
  expect(s.A!.isStarted).toBe(false);

  // ---- B: stop() while a pass is in flight. ----
  expect(s.B, 'scenario B missing').toBeDefined();
  expect(s.B!.began, 'B: in-flight pass must begin').toBe(true);
  expect(s.B!.pendingAtStop, 'B: no timer may be pending at stop').toBe(0);
  expect(s.B!.pendingAfter, 'B: no timer pending after the in-flight pass settles').toBe(0);
  expect(s.B!.passesSettledAfterStop, 'B: the in-flight pass must settle after stop').toBeGreaterThanOrEqual(1);
  expect(s.B!.newPassesAfterSettle, 'B: no NEW pass may start after the in-flight settle').toBe(0);
  expect(s.B!.callbacksAfterStop, 'B: no callbacks may fire after stop').toBe(0);
  expect(s.B!.isStarted).toBe(false);

  // ---- C: dispose() while active. ----
  expect(s.C, 'scenario C missing').toBeDefined();
  expect(s.C!.pendingAtDispose, 'C: no timer may be pending at dispose').toBe(0);
  expect(s.C!.pendingAfter, 'C: no timer pending after dispose').toBe(0);
  expect(s.C!.newPassesAfterDispose, 'C: no passes may run after dispose').toBe(0);
  expect(s.C!.callbacksAfterDispose, 'C: no callbacks after dispose').toBe(0);
  expect(s.C!.isDisposed).toBe(true);

  // ---- D: repeated start/stop cycles. ----
  expect(s.D, 'scenario D missing').toBeDefined();
  expect(s.D!.maxLive, 'D: at most ONE timer may ever be simultaneously live').toBeLessThanOrEqual(1);
  expect(s.D!.pendingAfter, 'D: no timer retained after final dispose').toBe(0);
  expect(s.D!.isStarted).toBe(false);

  // ---- E: stop()+start() while an old generation is settling. ----
  expect(s.E, 'scenario E missing').toBeDefined();
  expect(s.E!.began, 'E: old-generation pass must begin').toBe(true);
  expect(s.E!.liveAfterRestart, 'E: exactly one timer must be live after restart').toBeLessThanOrEqual(1);
  expect(s.E!.maxLiveAfterRestart, 'E: never more than one timer live during the new generation').toBeLessThanOrEqual(1);
  expect(s.E!.newGenerationAdvanced, 'E: the new generation cadence must advance').toBe(true);
  expect(s.E!.isStarted).toBe(true);

  expect(result.ok).toBe(true);
});
