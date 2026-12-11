import { test, expect } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/** Native-default IdleGcScheduler timer-ownership result published by the driver page (SM-199). */
interface TimerPhase {
  readonly callbacks: number;
  readonly gc: number;
  readonly liveNow: number;
}
interface TimerOwnershipResult {
  readonly ok: boolean;
  readonly browser: { readonly ua: string };
  readonly cycles: {
    readonly timeoutsCreated: number;
    readonly intervalsCreated: number;
    readonly maxLive: number;
    readonly liveNow: number;
    readonly gcPasses: number;
  } | null;
  readonly afterStop: TimerPhase | null;
  readonly afterDispose: TimerPhase | null;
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
 * Exercises the DEFAULT (native) scheduler in the shipped bundle — the browser's real timers, no fakes
 * and no one-shot consumer workaround — and asserts actual timer-handle accounting and callback
 * counts (not private flags):
 *   - at most ONE scheduler-owned timer is ever simultaneously live;
 *   - zero scheduler-owned timers survive dispose();
 *   - zero automatic GC operations run after stop() and after dispose();
 *   - at most one already-armed one-shot callback may fire after stop() (it then declines to re-arm).
 *
 * Runs under every configured engine (Chromium / Firefox / WebKit) via the qualification config.
 */
test('SM-199 native-default IdleGcScheduler owns at most one timer and releases it on shutdown', async ({ page }, testInfo) => {
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto('/qualification/idle-gc-timer-ownership.html');
  await page.waitForFunction(
    () => window.__IDLE_GC_TIMER_OWNERSHIP__ && typeof window.__IDLE_GC_TIMER_OWNERSHIP__.ok === 'boolean',
    undefined,
    { timeout: 60_000 },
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

  expect(result.errors, 'driver reported errors: ' + (result.errors.join(' | ') || '(none)')).toEqual([]);
  expect(result.cycles, 'driver never reached the cycle phase').not.toBeNull();
  expect(result.afterStop).not.toBeNull();
  expect(result.afterDispose).not.toBeNull();

  // The default scheduler must use the one-shot default (self-rearming setTimeout) — zero intervals.
  expect(result.cycles!.intervalsCreated, 'default scheduler must not create repeating intervals').toBe(0);
  // At most ONE scheduler-owned timer simultaneously live, across many completed cycles.
  expect(result.cycles!.maxLive).toBeLessThanOrEqual(1);
  // The cadence actually advanced (it is not a no-op).
  expect(result.cycles!.gcPasses).toBeGreaterThan(0);
  // Zero automatic GC operations and zero live timers after stop()/dispose(); at most one in-flight
  // one-shot callback fires after stop() and it declines to re-arm.
  expect(result.afterStop!.gc).toBe(0);
  expect(result.afterStop!.callbacks).toBeLessThanOrEqual(1);
  expect(result.afterStop!.liveNow).toBe(0);
  expect(result.afterDispose!.gc).toBe(0);
  expect(result.afterDispose!.callbacks).toBe(0);
  expect(result.afterDispose!.liveNow).toBe(0);
  expect(result.ok).toBe(true);
});
