import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

/**
 * W1-R3A — Selection identity & compatibility projection: real-Chromium evidence.
 *
 * Self-contained (no playground/dev-server): loads the built UMD core directly so
 * it validates selection/active projection in a real browser independent of the
 * e2e harness. Asserts observable results + engine authority, not method counts.
 */

const here = dirname(fileURLToPath(import.meta.url));
const coreUmd = process.env.W1R3A_UMD || resolve(here, '../../../packages/core/dist/index.umd.min.js');

async function boot(page: Page) {
  await page.setContent(`<!doctype html><html><head></head><body></body></html>`);
  await page.addScriptTag({ path: coreUmd });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));
}

const ITEMS = [
  { value: 'apl', label: 'Apple' },
  { value: 'ban', label: 'Banana' },
  { value: 'chr', label: 'Cherry' },
  { value: 'dur', label: 'Durian', disabled: true },
];

test.describe('W1-R3A selection projection (real Chromium)', () => {
  test('single selection: click projects index and engine key agree', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems([{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }]);
      el.open();
      const opt = el.shadowRoot.querySelector('[data-index="1"]');
      opt.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      return {
        engineKeys: [...el._engine.state.selectedKeys],
        indices: [...el._state.selectedIndices],
        values: el.getSelectedValues(),
      };
    });
    expect(r.engineKeys).toEqual(['b']);
    expect(r.indices).toEqual([1]);
    expect(r.values).toEqual(['b']);
  });

  test('multi selection: two clicks select two keys, indices and values agree', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.updateConfig({ selection: { mode: 'multi' } });
      el.setItems([{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }]);
      el.open();
      const click = (i: number) =>
        el.shadowRoot.querySelector(`[data-index="${i}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      click(0); click(2);
      return { engineKeys: [...el._engine.state.selectedKeys], indices: [...el._state.selectedIndices].sort(), values: el.getSelectedValues() };
    });
    expect(r.engineKeys).toEqual(['a', 'c']);
    expect(r.indices).toEqual([0, 2]);
    expect(r.values).toEqual(['a', 'c']);
  });

  test('keyboard navigation updates active ARIA without changing selection', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems([{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }]);
      el.open();
      const input = el.shadowRoot.querySelector('[part="input"]');
      const press = (key: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      press('ArrowDown');
      press('ArrowDown');
      const activeEl = el.shadowRoot.querySelector('[data-index="1"]');
      return {
        engineActive: el._engine.state.activeKey,
        activeIndex: el._state.activeIndex,
        engineKeys: [...el._engine.state.selectedKeys],
        activeAriaSelected: activeEl?.getAttribute('aria-selected'),
        activeTabIndex: activeEl?.getAttribute('tabindex'),
      };
    });
    expect(r.engineActive).toBe('b');
    expect(r.activeIndex).toBe(1);
    expect(r.engineKeys).toEqual([]); // navigation did NOT select
  });

  test('clearing empties selection and projection', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems([{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]);
      el.open();
      el.shadowRoot.querySelector('[data-index="0"]').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      const before = [...el._engine.state.selectedKeys];
      el.clear();
      return { before, engineKeys: [...el._engine.state.selectedKeys], indices: [...el._state.selectedIndices], values: el.getSelectedValues() };
    });
    expect(r.before).toEqual(['a']);
    expect(r.engineKeys).toEqual([]);
    expect(r.indices).toEqual([]);
    expect(r.values).toEqual([]);
  });

  test('disabled option is never selected and never projected', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate((items) => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.updateConfig({ selection: { mode: 'multi' } });
      el.setItems(items);
      el.open();
      const click = (i: number) =>
        el.shadowRoot.querySelector(`[data-index="${i}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      click(0); click(3); // 3 is disabled Durian
      return { engineKeys: [...el._engine.state.selectedKeys], indices: [...el._state.selectedIndices] };
    }, ITEMS);
    expect(r.engineKeys).toEqual(['apl']);
    expect(r.indices).toEqual([0]);
  });

  test('selected chips render for multi selection', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.updateConfig({ selection: { mode: 'multi' } });
      el.setItems([{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }]);
      el.open();
      const click = (i: number) =>
        el.shadowRoot.querySelector(`[data-index="${i}"]`).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      click(0); click(1);
      return el.shadowRoot.querySelectorAll('.selection-badge').length;
    });
    expect(r).toBeGreaterThanOrEqual(2);
  });

  test('reordered dataset keeps identity and re-derives index', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems([{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }]);
      el.open();
      el.shadowRoot.querySelector('[data-index="1"]').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true })); // 'b'
      const beforeKeys = [...el._engine.state.selectedKeys];
      el.setItems([{ value: 'b', label: 'B' }, { value: 'a', label: 'A' }, { value: 'c', label: 'C' }]); // 'b' now index 0
      return { beforeKeys, afterKeys: [...el._engine.state.selectedKeys], afterIndices: [...el._state.selectedIndices] };
    });
    expect(r.beforeKeys).toEqual(['b']);
    expect(r.afterKeys).toEqual(['b']);
    expect(r.afterIndices).toEqual([0]);
  });

  test('replaced dataset retains detached selection values (reappearance refreshes)', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems([{ value: 'a', label: 'Apple' }]);
      el.open();
      el.shadowRoot.querySelector('[data-index="0"]').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      el.setItems([]); // detach
      const detachedKeys = [...el._engine.state.selectedKeys];
      const detachedValues = el.getSelectedValues();
      el.setItems([{ value: 'a', label: 'Apple v2' }]); // reappear with replacement
      return { detachedKeys, detachedValues, refreshedValues: el.getSelectedValues(), refreshedItems: el.getSelectedItems() };
    });
    expect(r.detachedKeys).toEqual(['a']);
    expect(r.detachedValues).toEqual(['a']);
    expect(r.refreshedValues).toEqual(['a']);
    expect(r.refreshedItems).toEqual([{ value: 'a', label: 'Apple v2' }]);
  });

  test('active navigation does not implicitly change selected identity (explicit)', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      document.body.appendChild(el);
      el.setItems([{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }]);
      el.open();
      el.shadowRoot.querySelector('[data-index="0"]').dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true })); // select 'a'
      const input = el.shadowRoot.querySelector('[part="input"]');
      for (let i = 0; i < 3; i += 1) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      return { selected: [...el._engine.state.selectedKeys], active: el._engine.state.activeKey };
    });
    expect(r.selected).toEqual(['a']); // unchanged by navigation
    expect(r.active).not.toBe(null);
  });
});
