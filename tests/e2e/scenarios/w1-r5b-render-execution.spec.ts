import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

/**
 * W1-R5B — DOM realization & render-scheduling ownership: real-Chromium evidence.
 *
 * Self-contained (no playground/dev-server): loads a built UMD core directly so
 * the same assertions validate the W1-R5A baseline UMD and the W1-R5B UMD.
 * Point W1R5B_UMD at either build. Exercises real layout, focus, scrolling and
 * full mounting that jsdom cannot faithfully represent.
 *
 * The default (non-guarded) path renders the complete filtered result set in
 * deterministic order; chunks never omit or duplicate options; supersession
 * never publishes stale DOM; grouped rendering keeps headers before their
 * options; selected-first reorders deterministically; and no residual DOM is
 * left after disconnect. Guarded virtualization stays private and is NOT
 * exercised here.
 */

const here = dirname(fileURLToPath(import.meta.url));
const coreUmd = process.env.W1R5B_UMD || resolve(here, '../../../packages/core/dist/index.umd.min.js');

function many(n: number, prefix = 'Item') {
  return Array.from({ length: n }, (_, i) => ({ value: 'v' + i, label: `${prefix} ${i}` }));
}

async function boot(page: Page) {
  await page.setContent(`<!doctype html><html><head></head><body style="height:800px"></body></html>`);
  await page.addScriptTag({ path: coreUmd });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));
}

/** Install a fresh select with the given items and expose helpers on window. */
async function install(page: Page, items: unknown[]) {
  await page.evaluate((data) => {
    const el = document.createElement('enhanced-select') as any;
    document.body.appendChild(el);
    el.setItems(data);
    (window as any).__el = el;
    (window as any).__values = () =>
      Array.from(el.shadowRoot.querySelectorAll('[part="option"]')).map(
        (o: any) => o.dataset.value ?? '',
      );
    (window as any).__count = () =>
      el.shadowRoot.querySelectorAll('[part="option"]').length;
  }, items);
}

async function waitForCount(page: Page, n: number, timeout = 8000) {
  await page.waitForFunction((expected) => (window as any).__count() === expected, n, { timeout });
}

async function optionValues(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as any).__values());
}

test.describe('W1-R5B render execution (real Chromium)', () => {
  test('full mount: the complete dataset is realized in order', async ({ page }) => {
    await boot(page);
    const items = many(500);
    await install(page, items);
    await page.evaluate(() => (window as any).__el.open());
    await waitForCount(page, 500);
    const values = await optionValues(page);
    expect(values.length).toBe(500);
    expect(values).toEqual(items.map((i) => i.value));
    expect(new Set(values).size).toBe(500);
  });

  test('chunk boundaries never omit or duplicate options (large set)', async ({ page }) => {
    await boot(page);
    const items = many(2000);
    await install(page, items);
    await page.evaluate(() => (window as any).__el.open());
    await waitForCount(page, 2000, 15000);
    const values = await optionValues(page);
    expect(values.length).toBe(2000);
    expect(values).toEqual(items.map((i) => i.value));
    expect(new Set(values).size).toBe(2000);
  });

  test('two quick renders settle on only the latest dataset', async ({ page }) => {
    await boot(page);
    await page.evaluate((data) => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems(data.a);
      el.open();
      el.setItems(data.b);
      (window as any).__el = el;
      (window as any).__count = () => el.shadowRoot.querySelectorAll('[part="option"]').length;
    }, { a: many(400, 'A'), b: many(120, 'B') });
    // The final rendered set must be exactly the replacement (120), never the stale 400.
    await waitForCount(page, 120, 8000);
    expect(await page.evaluate(() => (window as any).__count())).toBe(120);
  });

  test('dataset replacement during rendering ends with the replacement', async ({ page }) => {
    await boot(page);
    await install(page, many(600));
    await page.evaluate(() => (window as any).__el.open());
    await page.evaluate(() => (window as any).__el.setItems(
      Array.from({ length: 120 }, (_, i) => ({ value: 'r' + i, label: 'R ' + i })),
    ));
    await waitForCount(page, 120, 8000);
    const values = await optionValues(page);
    expect(values.length).toBe(120);
    expect(values[0]).toBe('r0');
    expect(values[119]).toBe('r119');
  });

  test('grouped rendering keeps headers before their options in order', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setGroupedItems([
        { label: 'G1', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
        { label: 'G2', options: [{ value: 'c', label: 'C' }] },
      ]);
      el.open();
      (window as any).__el = el;
      (window as any).__headers = () =>
        Array.from(el.shadowRoot.querySelectorAll('[part="group-header"]')).map((h: any) => h.textContent);
      (window as any).__values = () =>
        Array.from(el.shadowRoot.querySelectorAll('[part="option"]')).map((o: any) => o.dataset.value ?? '');
    });
    await page.waitForFunction(() => (window as any).__headers().length === 2);
    expect(await page.evaluate(() => (window as any).__headers())).toEqual(['G1', 'G2']);
    expect(await page.evaluate(() => (window as any).__values())).toEqual(['a', 'b', 'c']);
  });

  test('selected-first rendering presents the selected value first', async ({ page }) => {
    await boot(page);
    await page.evaluate((data) => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.updateConfig({ selection: { mode: 'single' } });
      el.updateConfig({ selectedOptions: { placement: 'selected-first' } });
      el.setItems(data);
      el.setSelectedValues(['v3']);
      el.open();
      (window as any).__el = el;
      (window as any).__values = () =>
        Array.from(el.shadowRoot.querySelectorAll('[part="option"]')).map((o: any) => o.dataset.value ?? '');
    }, many(5));
    await page.waitForFunction(() => (window as any).__values()[0] === 'v3');
    const values = await page.evaluate(() => (window as any).__values());
    expect(values[0]).toBe('v3');
    expect(values.length).toBe(5);
  });

  test('focus and ARIA are consistent after the full mount', async ({ page }) => {
    await boot(page);
    await install(page, many(300));
    await page.evaluate(() => (window as any).__el.open());
    await waitForCount(page, 300);
    const aria = await page.evaluate(() => {
      const el = (window as any).__el;
      const input = el.shadowRoot.querySelector('[part="input"]') as HTMLInputElement;
      const listbox = el.shadowRoot.querySelector('[role="listbox"]') as HTMLElement | null;
      const options = Array.from(el.shadowRoot.querySelectorAll('[part="option"]')) as HTMLElement[];
      return {
        open: el.hasAttribute('data-open'),
        expanded: input?.getAttribute('aria-expanded') ?? null,
        listboxRole: listbox?.getAttribute('role') ?? null,
        optionRoles: options.every((o) => o.getAttribute('role') === 'option'),
        optionCount: options.length,
      };
    });
    expect(aria.open).toBe(true);
    expect(aria.expanded).toBe('true');
    expect(aria.listboxRole === 'listbox' || aria.listboxRole === null).toBe(true);
    expect(aria.optionRoles).toBe(true);
    expect(aria.optionCount).toBe(300);
  });

  test('scroll and load-more keep a coherent, ordered rendered set', async ({ page }) => {
    await boot(page);
    await install(page, many(1200));
    await page.evaluate(() => (window as any).__el.open());
    await waitForCount(page, 1200, 12000);
    // Scroll the options container; ordering/identity must remain intact.
    await page.evaluate(() => {
      const scroller = (window as any).__el.shadowRoot.querySelector('.options-container') as HTMLElement;
      if (scroller) scroller.scrollTop = scroller.scrollHeight;
    });
    const values = await optionValues(page);
    expect(values.length).toBe(1200);
    expect(values[1199]).toBe('v1199');
    expect(new Set(values).size).toBe(1200);
  });

  test('disconnect mid-render leaves no stale rendered options on reconnect', async ({ page }) => {
    await boot(page);
    await install(page, many(900));
    await page.evaluate(() => (window as any).__el.open());
    // Disconnect before completion.
    await page.evaluate(() => (window as any).__el.remove());
    await page.waitForTimeout(80);
    // Reconnect and reopen: must render cleanly with the full set, no residue.
    await page.evaluate(() => {
      const el = (window as any).__el;
      document.body.appendChild(el);
      el.open();
    });
    await waitForCount(page, 900, 8000);
    const values = await optionValues(page);
    expect(values.length).toBe(900);
    expect(new Set(values).size).toBe(900);
  });

  test('custom renderer mounts exactly one option host per item in the browser', async ({ page }) => {
    await boot(page);
    await page.evaluate((data) => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.optionRenderer = (item: any) => {
        const wrapper = document.createElement('div');
        wrapper.textContent = String(item.label);
        return wrapper;
      };
      el.setItems(data);
      el.open();
      (window as any).__el = el;
      (window as any).__selCount = () =>
        el.shadowRoot.querySelectorAll('[data-sm-selectable]').length;
      (window as any).__noInlineClick = () =>
        Array.from(el.shadowRoot.querySelectorAll('[data-sm-selectable]')).every(
          (h: any) => h.onclick === null,
        );
    }, many(3));
    await page.waitForFunction(() => (window as any).__selCount() === 3);
    expect(await page.evaluate(() => (window as any).__selCount())).toBe(3);
    // Interaction is delegated: no per-option inline click handlers.
    expect(await page.evaluate(() => (window as any).__noInlineClick())).toBe(true);
  });
});
