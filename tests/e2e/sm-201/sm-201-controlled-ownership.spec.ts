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

  test('multi — rejected removal of an existing chip restores the committed set', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha', 'beta']);
    // Remove the first chip; the parent rejects the resulting proposal.
    await page.evaluate(() => (window as any).__sm201.removeChip(0));
    await settle(page);
    const p = await probe(page);
    expect([...p.native].sort()).toEqual(['alpha', 'beta']);
    expect([...p.rendered].sort()).toEqual(['alpha', 'beta']);
    // Exactly one proposal, a removal proposal ([beta] or [alpha]).
    expect(p.onChangeLog).toHaveLength(1);
    expect(p.sameElement).toBe(true);
  });

  test('multi — deferred acceptance of an addition does not prematurely commit', async ({ page }) => {
    await boot(page);
    await page.evaluate(
      () => (window as any).__sm201.multi('defer', ['alpha'], 400),
    );
    await page.waitForFunction(() => {
      const el = document.querySelector('enhanced-select') as any;
      return Boolean(el) && (el.getSelectedValues?.()?.length ?? 0) > 0;
    });
    await openAndClick(page, 1); // beta
    const immediate = await probe(page);
    expect([...immediate.native].sort()).toEqual(['alpha']);
    await page.waitForTimeout(700);
    const settled = await probe(page);
    expect([...settled.native].sort()).toEqual(['alpha', 'beta']);
    expect(settled.onChangeLog).toHaveLength(1);
    expect(settled.sameElement).toBe(true);
  });

  test('controlled imperative clear() rejection restores and proposes empty once', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha']);
    await page.evaluate(() => (window as any).__sm201.clear());
    await settle(page);
    const p = await probe(page);
    // Rejected clear: committed selection restored, one empty proposal.
    expect([...p.native].sort()).toEqual(['alpha']);
    expect([...p.rendered].sort()).toEqual(['alpha']);
    expect(p.onChangeLog).toHaveLength(1);
    expect(p.onChangeLog[0]).toEqual([]);
    expect(p.sameElement).toBe(true);
  });

  test('controlled imperative clear() acceptance commits empty', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'accept', ['alpha']);
    await page.evaluate(() => (window as any).__sm201.clear());
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual([]);
    expect(p.onChangeLog).toHaveLength(1);
    expect(p.onChangeLog[0]).toEqual([]);
    expect(p.sameElement).toBe(true);
  });

  test('native identity — the enhanced-select host is never remounted', async ({ page }) => {
    await boot(page);
    const seen: boolean[] = [];
    const record = async () => seen.push((await probe(page)).hostIsEnhanced);
    await mountSingle(page, 'reject', 'alpha');
    await record();
    await openAndClick(page, 1);
    await settle(page);
    await record();
    await page.evaluate(() => (window as any).__sm201.setCommitted('gamma'));
    await page.waitForFunction(() => {
      const el = document.querySelector('enhanced-select') as any;
      return JSON.stringify(el.getSelectedValues?.()) === JSON.stringify(['gamma']);
    });
    await record();
    expect(seen).toEqual([true, true, true]);
    const p = await probe(page);
    expect(p.native).toEqual(['gamma']);
    expect(p.sameElement).toBe(true);
  });

  test('external sync — committed replacement does not duplicate callbacks', async ({ page }) => {
    await boot(page);
    await mountMulti(page, 'reject', ['alpha']);
    await page.evaluate(() => (window as any).__sm201.setCommitted(['beta', 'gamma']));
    await page.waitForFunction(() => {
      const el = document.querySelector('enhanced-select') as any;
      return JSON.stringify([...(el.getSelectedValues?.() ?? [])].sort()) === JSON.stringify(['beta', 'gamma']);
    });
    await settle(page);
    const p = await probe(page);
    expect([...p.native].sort()).toEqual(['beta', 'gamma']);
    expect(p.onChangeLog).toHaveLength(0);
    expect(p.sameElement).toBe(true);
  });

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`rejected proposal restores under ${dir.toUpperCase()} direction`, async ({ page }) => {
      await boot(page);
      await mountSingle(page, 'reject', 'alpha');
      await page.evaluate((d) => (window as any).__sm201.setDir(d), dir);
      await page.waitForFunction(() => {
        const el = document.querySelector('enhanced-select') as any;
        return Boolean(el) && (el.getSelectedValues?.()?.length ?? 0) > 0;
      });
      await openAndClick(page, 1);
      await settle(page);
      const p = await probe(page);
      expect(p.dir).toBe(dir);
      expect(p.native).toEqual(['alpha']);
      expect(p.rendered).toEqual(['alpha']);
      expect(p.onChangeLog).toEqual(['beta']);
      expect(p.sameElement).toBe(true);
    });
  }

  test('pagination — acknowledged page append preserves accepted pages and selection', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => (window as any).__sm201.paginated(['p1-1']));
    await page.waitForFunction(() => {
      const el = document.querySelector('enhanced-select') as any;
      return JSON.stringify(el.getSelectedValues?.()) === JSON.stringify(['p1-1']);
    });
    const initialCount = await page.evaluate(() => (window as any).__sm201.loadedItemCount());
    expect(initialCount).toBe(2); // page 1 only

    // Append page 2 (acknowledged remote pagination).
    await page.evaluate(() => (window as any).__sm201.paginate());
    await page.waitForFunction(() => (window as any).__sm201.loadedItemCount() === 4);
    await settle(page);
    const finalCount = await page.evaluate(() => (window as any).__sm201.loadedItemCount());
    expect(finalCount).toBe(4); // page 1 preserved + page 2 appended
    const p = await probe(page);
    // Selection survives the append; no consumer callback during pagination.
    expect(p.native).toEqual(['p1-1']);
    expect(p.onChangeLog).toEqual([]);
    expect(p.sameElement).toBe(true);
  });

  test('hydration — server-side selection resolves without firing onChange', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const fetcher = async (values: string[]) =>
        values.map((value) => ({ value, label: value.toUpperCase() }));
      (window as any).__sm201.hydrated('reject', ['delta'], fetcher);
    });
    await page.waitForFunction(() => {
      const el = document.querySelector('enhanced-select') as any;
      return JSON.stringify(el.getSelectedValues?.()) === JSON.stringify(['delta']);
    });
    await settle(page);
    const p = await probe(page);
    expect(p.native).toEqual(['delta']);
    expect(p.onChangeLog).toHaveLength(0);
    expect(p.sameElement).toBe(true);
  });
});
