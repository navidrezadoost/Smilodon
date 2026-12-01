import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

/**
 * W1-R2 — Global style mirroring & theme lifecycle: real-Chromium evidence.
 *
 * This spec is intentionally SELF-CONTAINED (no playground/dev-server): it
 * loads the built UMD core directly so it validates mirroring behavior in a
 * real browser independent of the e2e harness. jsdom covers the fallback text
 * parser; this covers CSSOM serialization + computed styling.
 */

const here = dirname(fileURLToPath(import.meta.url));
const coreUmd = resolve(here, '../../../packages/core/dist/index.umd.min.js');

async function boot(page: Page) {
  await page.setContent(`<!doctype html><html><head></head><body></body></html>`);
  await page.addScriptTag({ path: coreUmd });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));
}

test.describe('W1-R2 style mirroring (real Chromium)', () => {
  test('mirrors a global document stylesheet into the shadow root and applies it', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const s = document.createElement('style');
      // custom rendering path activates mirroring
      s.textContent = '.wc-probe { color: rgb(10, 200, 30); font-weight: 700; }';
      document.head.appendChild(s);

      const el = document.createElement('enhanced-select') as any;
      el.setAttribute('id', 'probe');
      (el as any).optionRenderer = (item: any) => {
        const d = document.createElement('div');
        d.className = 'wc-probe';
        d.textContent = item.label;
        return d;
      };
      el.setItems([{ value: 'a', label: 'Alpha' }]);
      document.body.appendChild(el);
    });

    // The mirrored container + style node must exist in the shadow root.
    await expect(page.locator('#probe')).toBeVisible();
    const mirrored = await page.evaluate(() => {
      const el = document.getElementById('probe') as any;
      const container = el.shadowRoot.querySelector('div[data-smilodon-global-styles]');
      const styles = Array.from(el.shadowRoot.querySelectorAll('style[data-smilodon-global-style]'))
        .map((s: any) => s.textContent).join('\n');
      return { hasContainer: Boolean(container), styles };
    });
    expect(mirrored.hasContainer).toBe(true);
    expect(mirrored.styles).toContain('.wc-probe');
    // Scoped selector must reference the scope class (real CSSOM serialization)
    expect(mirrored.styles).toContain('smilodon-mirrored-styles-scope');

    // Computed style of the custom option proves the mirrored CSS actually applies.
    const color = await page.evaluate(() => {
      const el = document.getElementById('probe') as any;
      // custom-renderer options may render .wc-probe directly or under a container
      const node = el.shadowRoot.querySelector('.wc-probe') as HTMLElement | null;
      return node ? getComputedStyle(node).color : null;
    });
    expect(color).toBe('rgb(10, 200, 30)');
  });

  test('projects dark theme onto the options container and reverts (real Chromium)', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      el.setAttribute('id', 'theme-probe');
      el.optionRenderer = (item: any) => {
        const d = document.createElement('div');
        d.textContent = item.label;
        return d;
      };
      el.setItems([{ value: 'a', label: 'Alpha' }]);
      document.body.appendChild(el);
    });

    const darkState = async () => page.evaluate(() => {
      const el = document.getElementById('theme-probe') as any;
      const opts = el.shadowRoot.querySelector('.options-container') as HTMLElement;
      return {
        dark: opts.classList.contains('dark'),
        darkMode: opts.classList.contains('dark-mode'),
        attr: opts.getAttribute('data-theme'),
      };
    });

    expect((await darkState()).dark).toBe(false);

    await page.evaluate(() => {
      const el = document.getElementById('theme-probe') as any;
      el.setAttribute('class', 'dark');
    });
    await page.waitForTimeout(50);
    const dark = await darkState();
    expect(dark.dark).toBe(true);
    expect(dark.darkMode).toBe(true);
    expect(dark.attr).toBe('dark');

    await page.evaluate(() => {
      const el = document.getElementById('theme-probe') as any;
      el.removeAttribute('class');
    });
    await page.waitForTimeout(50);
    const light = await darkState();
    expect(light.dark).toBe(false);
    expect(light.attr).toBeNull();
  });

  test('does not duplicate the mirrored container across disconnect/reconnect (real Chromium)', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      const el = document.createElement('enhanced-select') as any;
      el.setAttribute('id', 'cycle-probe');
      el.optionRenderer = (item: any) => {
        const d = document.createElement('div');
        d.textContent = item.label;
        return d;
      };
      document.body.appendChild(el);
    });
    await page.waitForTimeout(50);

    for (let i = 0; i < 3; i += 1) {
      await page.evaluate(() => {
        const el = document.getElementById('cycle-probe') as any;
        el.remove();
        document.body.appendChild(el);
      });
      await page.waitForTimeout(30);
    }

    const count = await page.evaluate(() => {
      const el = document.getElementById('cycle-probe') as any;
      return el.shadowRoot.querySelectorAll('div[data-smilodon-global-styles]').length;
    });
    expect(count).toBe(1);
  });
});
