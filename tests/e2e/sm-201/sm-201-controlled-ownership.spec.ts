import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

/**
 * SM-201 — React controlled-selection ownership, native browser qualification.
 *
 * Drives a real controlled `@smilodon/react` `Select` in Chromium, Firefox and
 * WebKit. Assertions read independent sources of truth:
 *   - `native`      : Core public `getSelectedValues()` (native getter)
 *   - `rendered`    : the `aria-selected` options in the shadow DOM
 *   - `onChangeLog` : the consumer proposals the parent observed
 *   - `sameElement` : whether the enhanced-select host was remounted
 *   - `activeTag`   : the focused element inside the shadow root
 */

const here = dirname(fileURLToPath(import.meta.url));
const bundlePath = resolve(here, 'react-fixture.bundle.js');

function ensureBundle() {
  if (existsSync(bundlePath)) return;
  execFileSync('node', [resolve(here, 'build-react-fixture.mjs')], { stdio: 'inherit' });
}

async function boot(page: Page) {
  ensureBundle();
  await page.setContent(
    '<!doctype html><html><body style="height:900px"><div id="root"></div></body></html>',
  );
  await page.addScriptTag({ path: bundlePath });
  await page.waitForFunction(() => typeof (window as any).__sm201 !== 'undefined');
}

async function mountSingle(page: Page, mode: string, initial = 'alpha') {
  await page.evaluate(([m, i]) => (window as any).__sm201.single(m, i), [mode, initial]);
  await page.waitForFunction(() => {
    const el = document.querySelector('enhanced-select') as any;
    return Boolean(el) && (el.getSelectedValues?.()?.length ?? 0) > 0;
  });
}

async function mountMulti(page: Page, mode: string, initial: string[]) {
  await page.evaluate(([m, i]) => (window as any).__sm201.multi(m, i), [mode, initial]);
  await page.waitForFunction(() => {
    const el = document.querySelector('enhanced-select') as any;
    return Boolean(el) && (el.getSelectedValues?.()?.length ?? 0) > 0;
  });
}

async function probe(page: Page) {
  return page.evaluate(() => (window as any).__sm201.probe());
}

async function openAndClick(page: Page, index: number) {
  await page.evaluate(() => (window as any).__sm201.open());
  await page.waitForFunction(
    (i) => {
      const el = document.querySelector('enhanced-select') as any;
      return (el?.shadowRoot?.querySelectorAll('select-option[data-index]').length ?? 0) > i;
    },
    index,
  );
  await page.evaluate((i) => (window as any).__sm201.clickOption(i), index);
}

const settle = (page: Page) => page.waitForTimeout(120);

test.describe('SM-201 controlled selection ownership (native)', () => {
  test('single — silent rejection restores the committed value', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    await openAndClick(page, 1); // beta
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.rendered).toEqual(['alpha']);
    expect(p.onChangeLog).toEqual(['beta']);
    expect(p.sameElement).toBe(true);
  });

  test('single — immediate acceptance commits', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'accept', 'alpha');
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['beta']);
    expect(p.rendered).toEqual(['beta']);
    expect(p.onChangeLog).toEqual(['beta']);
  });

  test('single — deferred acceptance does not prematurely commit', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'defer', 'alpha');
    await openAndClick(page, 1);
    // Immediately after the proposal, before the deferred commit, native must be alpha.
    const immediate = await probe(page);
    expect(immediate.native).toEqual(['alpha']);
    await page.waitForTimeout(500);
    const settled = await probe(page);
    expect(settled.native).toEqual(['beta']);
    expect(settled.onChangeLog).toEqual(['beta']);
  });

  test('single — deferred rejection keeps the committed value', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'deferReject', 'alpha');
    await openAndClick(page, 1);
    await page.waitForTimeout(400);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.rendered).toEqual(['alpha']);
    expect(p.onChangeLog).toEqual(['beta']);
  });

  test('single — external committed replacement does not fire onChange', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    await page.evaluate(() => (window as any).__sm201.setCommitted('gamma'));
    await page.waitForFunction(() => {
      const el = document.querySelector('enhanced-select') as any;
      return JSON.stringify(el.getSelectedValues?.()) === JSON.stringify(['gamma']);
    });
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['gamma']);
    expect(p.onChangeLog).toEqual([]);
  });

  test('multi — rejected addition restores the committed set', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha']);
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.onChangeLog).toEqual([['alpha', 'beta']]);
    expect(p.sameElement).toBe(true);
  });

  test('multi — accepted addition commits', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'accept', ['alpha']);
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect([...p.native].sort()).toEqual(['alpha', 'beta']);
    expect(p.onChangeLog).toHaveLength(1);
  });

  test('focus is preserved through restoration', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    await openAndClick(page, 1);
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    // Focus must not be stolen away by restoration (should be the input).
    expect(p.activeTag).toBe('input');
  });

  test('keyboard selection respects controlled ownership on rejection', async ({ page }) => {
    await boot(page);
    await mountSingle(page, 'reject', 'alpha');
    const input = page.locator('enhanced-select [part="input"]');
    await input.click();
    await page.evaluate(() => (window as any).__sm201.open());
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('Enter');
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['alpha']);
    expect(p.rendered).toEqual(['alpha']);
  });
});
