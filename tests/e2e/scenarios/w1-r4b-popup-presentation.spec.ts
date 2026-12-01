import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

/**
 * W1-R4B — Popup presentation ownership: real-Chromium evidence.
 *
 * Self-contained (no playground/dev-server): loads a built UMD core directly so
 * the same assertions validate the W1-R4A baseline UMD and the W1-R4B UMD.
 * Point W1R4B_UMD at either build. Exercises real CSS animation timing, which
 * jsdom cannot represent.
 */

const here = dirname(fileURLToPath(import.meta.url));
const coreUmd = process.env.W1R4B_UMD || resolve(here, '../../../packages/core/dist/index.umd.min.js');

async function boot(page: Page) {
  await page.setContent(`<!doctype html><html><head></head><body></body></html>`);
  await page.addScriptTag({ path: coreUmd });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));
}

async function setup(page: Page, opts: { reducedMotion?: boolean } = {}) {
  if (opts.reducedMotion) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
  }
  await page.evaluate(() => {
    const el = document.createElement('enhanced-select') as any;
    document.body.appendChild(el);
    el.setItems([
      { value: 'a', label: 'Apple' },
      { value: 'b', label: 'Banana' },
      { value: 'c', label: 'Cherry' },
    ]);
    (window as any).__el = el;
  });
}

async function snapshot(page: Page) {
  return page.evaluate(() => {
    const el = (window as any).__el;
    const dd = el.shadowRoot.querySelector('.select-dropdown') as HTMLElement;
    const input = el.shadowRoot.querySelector('[part="input"]') as HTMLInputElement;
    return {
      open: el.hasAttribute('data-open'),
      display: dd.style.display,
      inert: dd.hasAttribute('inert'),
      ariaHidden: dd.getAttribute('aria-hidden'),
      motion: dd.getAttribute('data-motion'),
      expanded: input.getAttribute('aria-expanded'),
    };
  });
}

test.describe('W1-R4B popup presentation (real Chromium)', () => {
  test('open makes the popup visible and interactive', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => (window as any).__el.open());
    const s = await snapshot(page);
    expect(s.open).toBe(true);
    expect(s.display).toBe('block');
    expect(s.inert).toBe(false);
    expect(s.ariaHidden).toBeNull();
    expect(s.expanded).toBe('true');
  });

  test('close goes inert immediately but keeps the panel during exit', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => (window as any).__el.open());
    await page.evaluate(() => (window as any).__el.close());
    const s = await snapshot(page);
    expect(s.open).toBe(false);
    expect(s.inert).toBe(true);
    expect(s.ariaHidden).toBe('true');
    expect(s.expanded).toBe('false');
    // Either mid-exit (still block + closing) or already settled (none).
    expect(['block', 'none']).toContain(s.display);
  });

  test('exit resolves to display:none once the animation completes', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => (window as any).__el.open());
    await page.evaluate(() => (window as any).__el.close());
    await page.waitForFunction(() => {
      const dd = (window as any).__el.shadowRoot.querySelector('.select-dropdown') as HTMLElement;
      return dd.style.display === 'none';
    }, undefined, { timeout: 3000 });
    const s = await snapshot(page);
    expect(s.display).toBe('none');
    expect(s.motion).toBeNull();
  });

  test('reopening during the exit restores interactivity and stays open', async ({ page }) => {
    await boot(page); await setup(page);
    await page.evaluate(() => (window as any).__el.open());
    await page.evaluate(() => (window as any).__el.close());
    await page.evaluate(() => (window as any).__el.open());
    // Give any stale timer/animationend a chance to mis-fire.
    await page.waitForTimeout(300);
    const s = await snapshot(page);
    expect(s.open).toBe(true);
    expect(s.display).toBe('block');
    expect(s.inert).toBe(false);
    expect(s.expanded).toBe('true');
  });

  test('reduced motion closes without a lingering visual exit', async ({ page }) => {
    await boot(page); await setup(page, { reducedMotion: true });
    await page.evaluate(() => (window as any).__el.open());
    await page.evaluate(() => (window as any).__el.close());
    const s = await snapshot(page);
    expect(s.display).toBe('none');
    expect(s.inert).toBe(true);
  });

  test('many open/close cycles leave no residual exit state', async ({ page }) => {
    await boot(page); await setup(page);
    for (let i = 0; i < 15; i++) {
      await page.evaluate(() => (window as any).__el.open());
      await page.evaluate(() => (window as any).__el.close());
    }
    // Final cycle: end open and interactive.
    await page.evaluate(() => (window as any).__el.open());
    await page.waitForTimeout(150);
    const s = await snapshot(page);
    expect(s.open).toBe(true);
    expect(s.inert).toBe(false);
    expect(s.motion).toBeNull();
  });
});
