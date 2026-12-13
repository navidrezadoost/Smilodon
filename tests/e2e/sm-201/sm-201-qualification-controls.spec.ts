import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

/**
 * SM-201 — focused negative controls for the Q2 qualification corrections.
 *
 * These tests do NOT broaden product coverage beyond the SM-201 invariants already
 * covered by sm-201-controlled-ownership.spec.ts. They prove that the two correction
 * mechanisms FAIL ON DEFECT (do not silently pass when the host is unsafe, when the
 * public API is missing, or when the deferred barrier is misused).
 */

const here = dirname(fileURLToPath(import.meta.url));
const bundlePath = resolve(here, 'react-fixture.bundle.js');

function ensureBundle() {
  if (existsSync(bundlePath)) return;
  execFileSync('node', [resolve(here, 'build-react-fixture.mjs')], { stdio: 'inherit' });
}

async function boot(page: Page) {
  ensureBundle();
  await page.setContent('<!doctype html><html><body><div id="root"></div></body></html>');
  await page.addScriptTag({ path: bundlePath });
  await page.waitForFunction(() => typeof (window as any).__sm201 !== 'undefined');
}

test.describe('SM-201 qualification controls (Correction A — safe readiness)', () => {
  test('host absent → safe pending observation (no throw)', async ({ page }) => {
    await boot(page);
    const check = await page.evaluate(() => ({
      r: (window as any).__sm201Ready(true, ['alpha']),
      hostPresent: !!document.querySelector('enhanced-select'),
    }));
    expect(check.hostPresent).toBe(false);
    expect(check.r).toBe(false);
  });

  test('host present but public API unavailable → safe pending (no throw)', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
      const host = document.createElement('enhanced-select');
      document.body.appendChild(host);
      return (window as any).__sm201Ready(true, ['alpha']);
    });
    expect(r).toBe(false);
  });

  test('host ready → successful observation only when native state matches', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => (window as any).__sm201.single('accept', 'alpha'));
    await page.waitForFunction((w) => (window as any).__sm201Ready(true, w), ['alpha']);
    expect(await page.evaluate(() => (window as any).__sm201Ready(true, ['beta']))).toBe(false);
    expect(await page.evaluate(() => (window as any).__sm201Ready(false, null))).toBe(true);
  });

  test('unexpected public-API exception surfaces (not swallowed as pending)', async ({ page }) => {
    await boot(page);
    const threw = await page.evaluate(() => {
      const host = document.createElement('enhanced-select') as any;
      host.getSelectedValues = () => {
        throw new Error('simulated API fault');
      };
      document.body.appendChild(host);
      try {
        (window as any).__sm201Ready(true, ['alpha']);
        return false;
      } catch {
        return true;
      }
    });
    expect(threw).toBe(true);
  });

  test('host never ready → bounded failure (waitReady times out)', async ({ page }) => {
    await boot(page);
    await expect(
      page.waitForFunction((w) => (window as any).__sm201Ready(true, w), ['alpha'], { timeout: 500 }),
    ).rejects.toThrow();
  });
});

test.describe('SM-201 qualification controls (Correction B — deferred barrier)', () => {
  async function bootBarrier(
    page: Page,
    multiple: boolean,
    initial: string | string[],
    kind: 'accept' | 'reject',
  ) {
    await boot(page);
    await page.evaluate(
      ([m, i, k]) => (window as any).__sm201.deferBarrier(m, i, k),
      [multiple, initial, kind] as [boolean, string | string[], 'accept' | 'reject'],
    );
    await page.waitForFunction(
      (w) => (window as any).__sm201Ready(true, w),
      multiple ? (initial as string[]) : [initial as string],
    );
  }

  async function clickOptionIndex(page: Page, index: number) {
    await page.evaluate(() => (window as any).__sm201.open());
    await page.waitForFunction(
      (i) =>
        (document.querySelector('enhanced-select') as any)?.shadowRoot?.querySelectorAll(
          'select-option[data-index]',
        ).length > i,
      index,
    );
    await page.evaluate((i) => (window as any).__sm201.clickOption(i), index);
  }

  test('barrier blocks commit until explicit release, then converges (single)', async ({ page }) => {
    await bootBarrier(page, false, 'alpha', 'accept');
    await clickOptionIndex(page, 1);
    const blocked = await page.evaluate(() => (window as any).__sm201.probe());
    expect(blocked.onChangeLog).toEqual(['beta']);
    expect(blocked.native).toEqual(['alpha']);
    expect(await page.evaluate(() => (window as any).__sm201.pendingDeferred())).toBe(true);

    const released = await page.evaluate(() => (window as any).__sm201.releaseDeferred());
    expect(released).toBe('accept');
    await page.waitForFunction((w) => (window as any).__sm201Ready(true, w), ['beta']);
    const settled = await page.evaluate(() => (window as any).__sm201.probe());
    expect(settled.native).toEqual(['beta']);
    expect(settled.onChangeLog).toEqual(['beta']);
  });

  test('deferred rejection preserves previous value with exactly one callback', async ({ page }) => {
    await bootBarrier(page, false, 'alpha', 'reject');
    await clickOptionIndex(page, 1);
    const released = await page.evaluate(() => (window as any).__sm201.releaseDeferred());
    expect(released).toBe('reject');
    const p = await page.evaluate(() => (window as any).__sm201.probe());
    expect(p.native).toEqual(['alpha']);
    expect(p.onChangeLog).toEqual(['beta']);
  });

  test('releaseDeferred with no pending proposal resolves none (no spurious commit)', async ({ page }) => {
    await bootBarrier(page, false, 'alpha', 'accept');
    const r = await page.evaluate(() => (window as any).__sm201.releaseDeferred());
    expect(r).toBe('none');
    const p = await page.evaluate(() => (window as any).__sm201.probe());
    expect(p.native).toEqual(['alpha']);
    expect(p.onChangeLog).toEqual([]);
  });
});
