import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

/**
 * Issue #191 — React consumer fixture (`@smilodon/react@1.16.0` + patched Core).
 *
 * Verifies the two documented consumer patterns through the real React public
 * API (`Select` + `SelectHandle`), not just the bare custom element:
 *
 *  Pattern A — host-filtered REMOTE search: typing issues a real request; the
 *    host completes it with filtered rows; clearing restores the browse snapshot.
 *
 *  Pattern B — explicit LOCAL-PAGE restoration: local search filters the accepted
 *    set only; after clear the host restores browse data via `replaceDataSet()`.
 *
 * The bundle is built from `react-fixture.tsx` by `build-react-fixture.mjs`
 * (esbuild, offline) on first run.
 */

const here = dirname(fileURLToPath(import.meta.url));
const bundlePath = resolve(here, 'react-fixture.bundle.js');

function ensureBundle() {
  if (existsSync(bundlePath)) return;
  execFileSync('node', [resolve(here, 'build-react-fixture.mjs')], { stdio: 'inherit' });
}

async function boot(page: Page, pattern: 'A' | 'B') {
  ensureBundle();
  await page.setContent('<!doctype html><html><head></head><body style="height:900px"><div id="root"></div></body></html>');
  await page.addScriptTag({ path: bundlePath });
  await page.waitForFunction(() => typeof (window as any).__mount === 'function');
  await page.evaluate((p) => (window as any).__mount(p), pattern);
  // Wait for the custom element to mount + initial load to settle.
  await page.waitForFunction(() => {
    const el = document.querySelector('enhanced-select') as any;
    if (!el) return false;
    const s = el.getDataLoadingState?.();
    return Boolean(s) && !s.busy && s.activeRequest === null;
  });
  await page.waitForTimeout(60);
}

const inputLocator = (page: Page) => page.locator('enhanced-select [part="input"]');

async function typeQuery(page: Page, text: string) {
  const input = inputLocator(page);
  await input.click();
  await input.fill('');
  if (text) await input.pressSequentially(text);
  await page.waitForTimeout(120);
}

async function accept(page: Page) {
  const res = await page.evaluate(() => (window as any).__answerActive());
  await page.waitForTimeout(150);
  return res;
}

async function clearControl(page: Page) {
  await page.locator('enhanced-select [part="clear-button"]').click();
  await expect(inputLocator(page)).toHaveValue('');
  await page.waitForTimeout(80);
}

async function accepted(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const el = document.querySelector('enhanced-select') as any;
    return el._dataRequestCoordinator.getSnapshot().items.map((i: { value: string }) => i.value);
  });
}

async function rendered(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelector('enhanced-select')!.shadowRoot!.querySelectorAll('[part="option"]')).map(
      (o) => o.getAttribute('data-value') ?? '',
    ),
  );
}

const FIRST_PAGE = ['r1', 'r2', 'r3', 'd1', 'd2', 'd3'];
const ROOYAN = ['r1', 'r2', 'r3'];
const DANA = ['d1', 'd2', 'd3', 'd4', 'd5'];

test.describe('Issue #191 — React consumer fixture', () => {
  test('Pattern B: local search, clear, then explicit replaceDataSet() restores browse and "dana" filters correctly', async ({ page }) => {
    await boot(page, 'B');

    let acc = await accepted(page);
    expect(acc).toEqual(FIRST_PAGE);

    // Type "rooyan": local mode issues NO request; onSearch fires with no request.
    await typeQuery(page, 'rooyan');
    const events = await page.evaluate(() => (window as any).__events.filter((e: any) => e.type === 'search'));
    expect(events.every((e: any) => e.hasRequest === false)).toBe(true);
    expect(await rendered(page)).toEqual(ROOYAN);

    // Host acts as the reported consumer: answers the pagination load-more with
    // query-filtered rows, narrowing the accepted set.
    const lm = await accept(page);
    expect(lm).toEqual({ kind: 'loadMore', result: 'accepted' });
    acc = await accepted(page);
    expect(acc).toEqual(ROOYAN);

    // Clear via the real React-rendered clear control.
    await clearControl(page);
    acc = await accepted(page);
    // No browse restore in local mode.
    expect(acc).toEqual(ROOYAN);

    // The supported restoration path: explicit replaceDataSet() via SelectHandle.
    const applied = await page.evaluate(() => (window as any).__restoreBrowse());
    expect(applied).toEqual({ status: 'applied' });
    acc = await accepted(page);
    // Restored to the full dataset seed.
    expect(acc).toHaveLength(50);
    expect(acc.slice(0, 6)).toEqual(FIRST_PAGE);

    // Now "dana" filters the restored full dataset correctly.
    await typeQuery(page, 'dana');
    expect(await rendered(page)).toEqual(DANA);
  });

  test('Pattern A: remote search issues a real request, and clearing restores the browse snapshot', async ({ page }) => {
    await boot(page, 'A');

    await typeQuery(page, 'rooyan');
    const search = await accept(page);
    expect(search?.kind).toBe('search');
    expect(await accepted(page)).toEqual(ROOYAN);

    await clearControl(page);
    expect(await accepted(page)).toEqual(FIRST_PAGE);
  });
});
