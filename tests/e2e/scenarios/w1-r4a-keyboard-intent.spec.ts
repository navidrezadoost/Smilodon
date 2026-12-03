import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

/**
 * W1-R4A — Keyboard intent routing: real-Chromium evidence.
 *
 * Self-contained (no playground/dev-server): loads a built UMD core directly so
 * the same assertions validate BOTH the W1-R3B baseline UMD and the W1-R4A UMD,
 * independently of the e2e harness. Point W1R4A_UMD at either build.
 */

const here = dirname(fileURLToPath(import.meta.url));
const coreUmd = process.env.W1R4A_UMD || resolve(here, '../../../packages/core/dist/index.umd.min.js');

async function boot(page: Page) {
  await page.setContent(`<!doctype html><html><head></head><body></body></html>`);
  await page.addScriptTag({ path: coreUmd });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));
}

/** Boot a select inside the browser and return a handle-producing init. */
async function setup(page: Page, opts: { searchable?: boolean; multi?: boolean } = {}) {
  await page.evaluate((o) => {
    const el = document.createElement('enhanced-select') as any;
    document.body.appendChild(el);
    if (o.searchable) el.updateConfig({ searchable: true });
    if (o.multi) el.updateConfig({ selection: { mode: 'multi' } });
    el.setItems([
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
      { value: 'c', label: 'Cherry' },
      { value: 'd', label: 'Durian', disabled: true },
      { value: 'e', label: 'Elder' },
    ]);
    (window as any).__el = el;
  }, opts);
}

/**
 * Dispatch a keydown on the combobox input, returning PD/SP observations.
 *
 * The synthetic event is built with `composed: true` to faithfully mirror a
 * real user keydown (native keyboard events are composed and therefore may
 * cross the shadow boundary). A non-composed synthetic event is NOT
 * representative: Chromium refuses to let it leave the shadow tree (so it never
 * reaches the document listener regardless of the component's behavior), while
 * Firefox ignores `composed:false` on synthetic events (it reports composed
 * and propagates). Encoding `composed:true` makes the probe engine-neutral and
 * lets the `propagated` observation reflect the component's actual
 * `stopPropagation` decision rather than an engine-specific artifact.
 */
async function key(page: Page, k: string, mods: { ctrl?: boolean; shift?: boolean } = {}) {
  return page.evaluate(({ k, mods }) => {
    const el = (window as any).__el;
    const input = el.shadowRoot.querySelector('[part="input"]');
    let propagated = false;
    const probe = () => { propagated = true; };
    document.addEventListener('keydown', probe);
    const ev = new KeyboardEvent('keydown', {
      key: k, bubbles: true, cancelable: true, composed: true,
      ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift,
    });
    input.dispatchEvent(ev);
    document.removeEventListener('keydown', probe);
    return { defaultPrevented: ev.defaultPrevented, propagated };
  }, { k, mods });
}

async function state(page: Page) {
  return page.evaluate(() => {
    const el = (window as any).__el;
    const input = el.shadowRoot.querySelector('[part="input"]');
    const ad = input.getAttribute('aria-activedescendant');
    const opt = ad ? el.shadowRoot.getElementById(ad) : null;
    return {
      open: el.hasAttribute('data-open'),
      expanded: input.getAttribute('aria-expanded'),
      activeValue: opt ? opt.getAttribute('data-value') : null,
      values: el.getSelectedValues(),
      inputValue: input.value,
    };
  });
}

test.describe('W1-R4A keyboard (real Chromium)', () => {
  test('ArrowDown on closed opens (PD true; propagates — not SP-stopped)', async ({ page }) => {
    await boot(page); await setup(page);
    const res = await key(page, 'ArrowDown');
    // ArrowDown is default-prevented (PD true) so the page does not scroll, but
    // the component intentionally does NOT stopPropagation for ArrowDown
    // (keyboard-intents: decide(move/open, PD=true, SP=false)). With a faithful
    // composed keydown the event therefore reaches ancestors (propagated:true)
    // in BOTH engines. The earlier `propagated:false` expectation only held in
    // Chromium because the synthetic event lacked `composed` and never crossed
    // the shadow boundary — an engine artifact, not component behavior.
    expect(res.defaultPrevented).toBe(true);
    expect(res.propagated).toBe(true);
    expect((await state(page)).open).toBe(true);
  });

  test('ArrowDown navigates and skips disabled option', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => (window as any).__el.open());
    await key(page, 'ArrowDown'); // a
    await key(page, 'ArrowDown'); // b
    await key(page, 'ArrowDown'); // c (d disabled)
    expect((await state(page)).activeValue).toBe('c');
  });

  test('End jumps to last selectable; Home back to first', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => (window as any).__el.open());
    await key(page, 'End');
    expect((await state(page)).activeValue).toBe('e');
    await key(page, 'Home');
    expect((await state(page)).activeValue).toBe('a');
  });

  test('Enter activation emits select then change', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => {
      const el = (window as any).__el;
      (window as any).__order = [];
      el.addEventListener('select', () => (window as any).__order.push('select'));
      el.addEventListener('change', () => (window as any).__order.push('change'));
      el.open();
    });
    await key(page, 'ArrowDown'); // a
    await key(page, 'Enter');
    const order = await page.evaluate(() => (window as any).__order);
    expect(order).toEqual(['select', 'change']);
    expect((await state(page)).values).toEqual(['a']);
  });

  test('Escape closes (PD true); Tab closes WITHOUT PD', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => (window as any).__el.open());
    const esc = await key(page, 'Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect((await state(page)).open).toBe(false);

    await page.evaluate(() => (window as any).__el.open());
    const tab = await key(page, 'Tab');
    expect(tab.defaultPrevented).toBe(false);
    expect((await state(page)).open).toBe(false);
  });

  test('Space in searchable input preserves native insertion (no PD, SP applied)', async ({ page }) => {
    await boot(page); await setup(page, { searchable: true });
    await page.evaluate(() => (window as any).__el.open());
    // The keydown helper dispatches on the searchable input (the combobox) and
    // records propagation: the component must NOT preventDefault (native
    // insertion) and MUST stopPropagation (shield ancestors).
    const res = await key(page, ' ');
    expect(res.defaultPrevented).toBe(false);
    expect(res.propagated).toBe(false);
    expect((await state(page)).open).toBe(true);
    expect((await state(page)).values).toEqual([]);
  });

  test('Shift range selects a range (multi)', async ({ page }) => {
    await boot(page); await setup(page, { multi: true });
    await page.evaluate(() => (window as any).__el.open());
    await key(page, 'ArrowDown'); // a active
    await key(page, 'ArrowDown', { shift: true }); // shift to b
    const values = (await state(page)).values.map((v: string) => v).sort();
    expect(values).toEqual(['a', 'b']);
  });

  test('Ctrl+A selects all selectable (multi non-searchable)', async ({ page }) => {
    await boot(page); await setup(page, { multi: true });
    await page.evaluate(() => (window as any).__el.open());
    await key(page, 'a', { ctrl: true });
    const values = (await state(page)).values.map((v: string) => v).sort();
    expect(values).toEqual(['a', 'b', 'c', 'e']);
  });

  test('PageDown / PageUp preventDefault', async ({ page }) => {
    await boot(page); await setup(page);
    expect((await key(page, 'PageDown')).defaultPrevented).toBe(true);
    expect((await key(page, 'PageUp')).defaultPrevented).toBe(true);
  });

  test('reconnect retains keyboard open', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => {
      const el = (window as any).__el;
      el.remove();
      document.body.appendChild(el);
    });
    await key(page, 'ArrowDown');
    expect((await state(page)).open).toBe(true);
  });
});
