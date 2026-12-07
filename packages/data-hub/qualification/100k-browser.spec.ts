import { test, expect } from '@playwright/test';

/** The result object the qualification driver page publishes on `window`. */
interface QualificationResult {
  readonly N: number;
  readonly steps: {
    readonly ok: boolean;
    readonly error?: string;
    readonly firstPageCount: number;
    readonly deepPageCount: number;
    readonly fullScanCount: number;
    readonly installMs: number;
    readonly firstPageMs: number;
    readonly deepPageMs: number;
    readonly fullScanMs: number;
    readonly prefixSearchMs: number;
  };
}

declare global {
  interface Window {
    __QUALIFICATION__?: QualificationResult;
  }
}

/**
 * WP D — native-browser 100k qualification.
 *
 * Runs the built bundle in REAL Chromium against REAL IndexedDB at N = 100,000 records via the
 * static driver page (`qualification/100k-browser.html`). Asserts the workload completes and
 * every measured operation lands within a generous latency budget (native browser, headless CI
 * variance — budgets are ceilings, not targets; per-op numbers are logged for the release report).
 */
test('100k native-browser qualification: install + reads stay within budget', async ({ page }) => {
  page.on('console', (m) => console.log('[driver]', m.text()));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));

  await page.goto('/qualification/100k-browser.html');

  // Wait for the driver to publish its result (or error).
  await page.waitForFunction(
    () => window.__QUALIFICATION__ && typeof window.__QUALIFICATION__.steps === 'object',
    undefined,
    { timeout: 9 * 60 * 1000 },
  );

  const captured = await page.evaluate(() => window.__QUALIFICATION__);
  expect(captured, 'driver did not publish a result').toBeDefined();
  const result = captured!;
  console.log('[PERF100K-BROWSER] ' + JSON.stringify(result));

  expect(result.N).toBe(100_000);
  expect(result.steps.ok, result.steps.error ?? 'driver failed').toBe(true);

  const s = result.steps;

  // Completeness: every record must round-trip.
  expect(s.firstPageCount).toBe(100);
  expect(s.deepPageCount).toBe(100);
  expect(s.fullScanCount).toBe(100_000);

  // Budgets (milliseconds). Ceilings for headless Chromium under CI load; documented in the report.
  expect(s.installMs, 'bulk install of 100k records').toBeLessThan(120_000);
  expect(s.firstPageMs, 'first page').toBeLessThan(5_000);
  expect(s.deepPageMs, 'deep page').toBeLessThan(5_000);
  expect(s.fullScanMs, 'full ordered stream').toBeLessThan(60_000);
  expect(s.prefixSearchMs, 'prefix search first page').toBeLessThan(5_000);
});
