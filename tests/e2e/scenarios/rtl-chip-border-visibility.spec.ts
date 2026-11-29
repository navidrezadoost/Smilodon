import { expect, test } from '@playwright/test';

const fixture = 'http://localhost:5173/vanilla-demo.html';
const persianLabel = 'داروسازی ابوریحان';

for (const direction of ['ltr', 'rtl'] as const) {
  for (const height of [40, 48] as const) {
    for (const clearControl of [false, true]) {
      for (const arrowPosition of ['absolute', 'static'] as const) {
        test(`issue #136: ${direction} ${height}px clear=${clearControl} arrow=${arrowPosition} keeps chip borders visible @all`, async ({ page }) => {
          await page.goto(fixture);
          const id = `issue136-${direction}-${height}-${clearControl}-${arrowPosition}`;
          await page.evaluate(async ({ id, direction, height, clearControl, arrowPosition, persianLabel }) => {
            await customElements.whenDefined('enhanced-select');
            const select = document.createElement('enhanced-select') as any;
            select.id = id;
            select.style.width = '360px';
            select.style.setProperty('--select-multi-input-horizontal-height', `${height}px`);
            select.style.setProperty('--select-arrow-container-position', arrowPosition);
            select.style.setProperty('--select-badge-enter-animation', 'none');
            select.updateConfig({
              direction,
              selection: { mode: 'multi' },
              clearControl: { enabled: clearControl, hideWhenEmpty: true },
              multiSelectDisplay: { mode: 'horizontal', overflowX: 'auto', overflowY: 'hidden' },
            });
            document.body.append(select);
            select.setItems([{ value: 'persian', label: persianLabel }]);
            await select.setSelectedValues(['persian']);
            select.style.setProperty('--select-badge-border', '2px solid rgb(0, 0, 0)');
          }, { id, direction, height, clearControl, arrowPosition, persianLabel });

          const host = page.locator(`#${id}`);
          const chip = host.locator('.selection-badge');
          await expect(chip).toHaveCount(1);
          const measurements = await host.evaluate(async (select: any) => {
            const root = select.shadowRoot as ShadowRoot;
            const shell = root.querySelector<HTMLElement>('.input-container')!;
            const viewport = root.querySelector<HTMLElement>('.input-content')!;
            const badge = root.querySelector<HTMLElement>('.selection-badge')!;
            await Promise.all(badge.getAnimations().map((anim) => anim.finished.catch(() => undefined)));
            await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            const c = shell.getBoundingClientRect();
            const v = viewport.getBoundingClientRect();
            const b = badge.getBoundingClientRect();
            const cs = getComputedStyle(badge);
            const shellStyle = getComputedStyle(shell);
            return {
              chipTop: b.top,
              chipBottom: b.bottom,
              viewportTop: v.top,
              viewportBottom: v.bottom,
              shellTop: c.top,
              shellBottom: c.bottom,
              topBorder: parseFloat(cs.borderTopWidth),
              bottomBorder: parseFloat(cs.borderBottomWidth),
              topPadding: parseFloat(shellStyle.paddingTop),
              bottomPadding: parseFloat(shellStyle.paddingBottom),
            };
          });
          expect(measurements.topBorder).toBeGreaterThanOrEqual(1);
          expect(measurements.bottomBorder).toBeGreaterThanOrEqual(1);
          expect(measurements.chipTop).toBeGreaterThanOrEqual(measurements.viewportTop - 0.5);
          expect(measurements.chipBottom).toBeLessThanOrEqual(measurements.viewportBottom + 0.5);
          expect(measurements.chipTop).toBeGreaterThanOrEqual(measurements.shellTop - 0.5);
          expect(measurements.chipBottom).toBeLessThanOrEqual(measurements.shellBottom + 0.5);
          expect(measurements.topPadding).toBe(0);
          expect(measurements.bottomPadding).toBe(0);
        });
      }
    }
  }
}
