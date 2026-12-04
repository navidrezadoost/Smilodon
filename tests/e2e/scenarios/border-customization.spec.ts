import { expect, test, type Locator, type Page } from '@playwright/test';
import type { EnhancedSelect } from '@smilodon/core';

const fixtureUrl = `${process.env.SMILODON_PLAYGROUND_URL ?? 'http://localhost:5173'}/vanilla-demo.html`;

async function mountSelect(
  page: Page,
  mode: 'single' | 'multi' = 'single',
  contrast: 'no-preference' | 'more' = 'no-preference',
) {
  await page.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
  // Emulate contrast BEFORE the element is created. Firefox does not invalidate
  // an element that already matches :focus-within when prefers-contrast flips on
  // after mount (engine style-invalidation gap), so a media-block rule added
  // mid-session stays unapplied. Entering the media state before mount renders
  // the same high-contrast rule deterministically in every engine.
  await page.emulateMedia({ contrast });
  await page.evaluate((selectionMode) => {
    const host = document.createElement('enhanced-select') as EnhancedSelect;
    host.id = 'border-customization-select';
    host.style.width = '280px';
    host.updateConfig({
      selection: { mode: selectionMode },
    });
    host.setItems([{ value: 'alpha', label: 'Alpha' }, { value: 'beta', label: 'Beta' }]);
    document.body.append(host);
  }, mode);
  return page.locator('#border-customization-select');
}

// The mounted host is always an <enhanced-select> custom element. Playwright's
// `evaluate` runs its callback inside the browser JS context, so the callback must be
// fully self-contained: it may NOT reference Node-side variables, closures or helpers
// (those are not serialized across the execution boundary). Each callback therefore
// narrows the DOM element to the authoritative `EnhancedSelect` type inline, once, and
// the body is type-checked against the real component surface
// (open/updateConfig/setItems/shadowRoot/...); nonexistent members are rejected.
async function readBorders(host: Locator) {
  return host.evaluate((element) => {
    const select = element as unknown as EnhancedSelect;
    const root = select.shadowRoot;
    if (!root) throw new Error('enhanced-select shadowRoot unavailable');
    const field = root.querySelector('.input-container') as HTMLElement;
    const panel = root.querySelector('.select-dropdown') as HTMLElement;
    const input = root.querySelector('.select-input') as HTMLInputElement;
    const fieldStyle = getComputedStyle(field);
    const panelStyle = getComputedStyle(panel);
    const inputStyle = getComputedStyle(input);
    return {
      field: {
        width: fieldStyle.borderTopWidth,
        style: fieldStyle.borderTopStyle,
        color: fieldStyle.borderTopColor,
      },
      fieldOutline: {
        width: fieldStyle.outlineWidth,
        style: fieldStyle.outlineStyle,
        color: fieldStyle.outlineColor,
      },
      panel: {
        width: panelStyle.borderTopWidth,
        style: panelStyle.borderTopStyle,
        color: panelStyle.borderTopColor,
      },
      inputOutline: {
        width: inputStyle.outlineWidth,
        style: inputStyle.outlineStyle,
        color: inputStyle.outlineColor,
      },
      inputDisabled: input.disabled,
    };
  });
}

test.describe('select and dropdown border customization', () => {
  for (const mode of ['single', 'multi'] as const) {
    test(`${mode} uses the default panel border and independent custom tokens`, async ({ page }) => {
      const host = await mountSelect(page, mode);
      const defaults = await readBorders(host);
      expect(defaults.panel.width).toBe('1px');
      expect(defaults.panel.style).toBe('solid');

      await host.evaluate((element) => {
        element.style.setProperty('--select-dropdown-border-width', '3px');
        element.style.setProperty('--select-dropdown-border-style', 'dashed');
        element.style.setProperty('--select-dropdown-border', 'rgb(20, 40, 60)');
        element.style.setProperty('--select-input-border', '4px dashed rgb(10, 20, 30)');
        element.style.setProperty('--select-input-hover-border', 'rgb(40, 50, 60)');
        element.style.setProperty('--select-input-focus-border', 'rgb(70, 80, 90)');
        element.style.setProperty('--select-high-contrast-focus-outline-width', '3px');
        element.style.setProperty('--select-high-contrast-focus-outline-color', 'rgb(1, 2, 3)');
      });
      await page.waitForTimeout(180);

      // border-color animates over --select-transition-fast (150ms); wait for
      // the computed border to settle to the target rather than racing the
      // transition with a fixed timeout (which is flaky on a busy test host).
      await expect
        .poll(async () => (await readBorders(host)).field, { timeout: 2000 })
        .toEqual({ width: '4px', style: 'dashed', color: 'rgb(10, 20, 30)' });
      const light = await readBorders(host);
      expect(light.panel).toEqual({ width: '3px', style: 'dashed', color: 'rgb(20, 40, 60)' });
      expect(light.field).toEqual({ width: '4px', style: 'dashed', color: 'rgb(10, 20, 30)' });

      await host.evaluate((element) => {
        (element as unknown as EnhancedSelect).open();
      });
      await page.waitForTimeout(180);
      await host.locator('.select-input').evaluate((input) => (input as HTMLInputElement).blur());
      await host.evaluate((element) => element.classList.add('dark-mode'));
      await expect
        .poll(async () => (await readBorders(host)).field.color, { timeout: 2000 })
        .toBe('rgb(10, 20, 30)');
      const dark = await readBorders(host);
      expect(dark.panel.color).toBe('rgb(20, 40, 60)');
      expect(dark.field.color).toBe('rgb(10, 20, 30)');

      await host.locator('.select-input').evaluate((input) => (input as HTMLInputElement).blur());
      await host.locator('.input-container').hover();
      await expect
        .poll(async () => (await readBorders(host)).field.color, { timeout: 2000 })
        .toBe('rgb(40, 50, 60)');

      await host.locator('.select-input').focus();
      await expect
        .poll(async () => (await readBorders(host)).field.color, { timeout: 2000 })
        .toBe('rgb(70, 80, 90)');

      // High-contrast focus ring: validate on a freshly-mounted host created
      // under prefers-contrast:more (see mountSelect note) so the media rule is
      // applied deterministically. The interactive token checks above stay in
      // the no-preference phase.
      await page.emulateMedia({ contrast: 'no-preference' });
      const hcHost = await mountSelect(page, mode, 'more');
      await hcHost.evaluate((element) => {
        element.style.setProperty('--select-dropdown-border-width', '3px');
        element.style.setProperty('--select-dropdown-border-style', 'dashed');
        element.style.setProperty('--select-dropdown-border', 'rgb(20, 40, 60)');
        element.style.setProperty('--select-input-border', '4px dashed rgb(10, 20, 30)');
        element.style.setProperty('--select-input-focus-border', 'rgb(70, 80, 90)');
        element.style.setProperty('--select-high-contrast-focus-outline-width', '3px');
        element.style.setProperty('--select-high-contrast-focus-outline-color', 'rgb(1, 2, 3)');
      });
      await hcHost.locator('.select-input').focus();
      await expect
        .poll(async () => (await readBorders(hcHost)).field.color, { timeout: 2000 })
        .toBe('rgb(70, 80, 90)');
      const highContrast = await readBorders(hcHost);
      expect(highContrast.field).toEqual({ width: '4px', style: 'dashed', color: 'rgb(70, 80, 90)' });
      expect(highContrast.fieldOutline).toEqual({ width: '3px', style: 'solid', color: 'rgb(1, 2, 3)' });

      await hcHost.evaluate((element) => {
        (element as unknown as EnhancedSelect).updateConfig({ enabled: false });
      });
      const disabled = await readBorders(hcHost);
      expect(disabled.inputDisabled).toBe(true);
      expect(disabled.panel.color).toBe('rgb(20, 40, 60)');
    });
  }

  test('updates and releases runtime styles, honors none and retains ::part styling', async ({ page }) => {
    const host = await mountSelect(page);
    await host.evaluate((element) => {
      const select = element as unknown as EnhancedSelect;
      select.style.setProperty('--select-dropdown-border-width', '3px');
      select.style.setProperty('--select-dropdown-border-style', 'dashed');
      select.style.setProperty('--select-dropdown-border', 'rgb(100, 110, 120)');
      select.open();
      select.updateConfig({
        styles: { dropdown: { borderWidth: '5px', borderStyle: 'double', borderColor: 'rgb(30, 40, 50)' } },
      });
    });

    expect((await readBorders(host)).panel).toEqual({ width: '5px', style: 'double', color: 'rgb(30, 40, 50)' });

    await host.evaluate((element) => {
      (element as unknown as EnhancedSelect).updateConfig({
        styles: { dropdown: { borderWidth: '', borderStyle: '', borderColor: '' } },
      });
    });
    expect((await readBorders(host)).panel).toEqual({ width: '3px', style: 'dashed', color: 'rgb(100, 110, 120)' });

    await host.evaluate((element) => {
      const style = document.createElement('style');
      style.id = 'border-customization-part-style';
      style.textContent = '#border-customization-select::part(listbox) { border: 4px dotted rgb(130, 140, 150) !important; }';
      document.head.append(style);
    });
    expect((await readBorders(host)).panel).toEqual({ width: '4px', style: 'dotted', color: 'rgb(130, 140, 150)' });

    await host.evaluate((element) => {
      element.style.setProperty('--select-dropdown-border-style', 'none');
    });
    // The direct ::part rule is deliberately removed to expose the token again.
    await page.evaluate(() => document.querySelector('#border-customization-part-style')?.remove());
    const borderless = await readBorders(host);
    expect(borderless.panel.width).toBe('0px');
    expect(borderless.panel.style).toBe('none');
  });

  test('restores shorthand and longhand borders without losing priorities or later edits', async ({ page }) => {
    const host = await mountSelect(page);
    const dropdown = host.locator('.select-dropdown');

    await host.evaluate((element) => {
      const select = element as unknown as EnhancedSelect;
      const panel = select.shadowRoot!.querySelector('.select-dropdown') as HTMLElement;
      panel.style.setProperty('border-width', '7px', 'important');
      select.updateConfig({ styles: { dropdown: { border: '2px dashed red' } } });
      panel.style.setProperty('border-top-color', 'rgb(9, 8, 7)', 'important');
      select.updateConfig({ styles: { dropdown: { border: '' } } });
    });

    const restoredLonghand = await dropdown.evaluate((panel) => {
      const style = (panel as HTMLElement).style;
      const computed = getComputedStyle(panel);
      return {
        width: computed.borderTopWidth,
        widthPriority: style.getPropertyPriority('border-top-width'),
        color: computed.borderTopColor,
        colorPriority: style.getPropertyPriority('border-top-color'),
      };
    });
    expect(restoredLonghand).toEqual({
      width: '7px',
      widthPriority: 'important',
      color: 'rgb(9, 8, 7)',
      colorPriority: 'important',
    });

    await host.evaluate((element) => {
      const select = element as unknown as EnhancedSelect;
      const panel = select.shadowRoot!.querySelector('.select-dropdown') as HTMLElement;
      panel.style.setProperty('border', '5px solid rgb(1, 2, 3)', 'important');
      select.updateConfig({ styles: { dropdown: { borderWidth: '3px' } } });
      select.updateConfig({ styles: { dropdown: { borderWidth: '' } } });
    });

    const restoredShorthand = await dropdown.evaluate((panel) => {
      const style = (panel as HTMLElement).style;
      const computed = getComputedStyle(panel);
      return {
        width: computed.borderTopWidth,
        widthPriority: style.getPropertyPriority('border-top-width'),
        borderStyle: computed.borderTopStyle,
        color: computed.borderTopColor,
      };
    });
    expect(restoredShorthand).toEqual({
      width: '5px',
      widthPriority: 'important',
      borderStyle: 'solid',
      color: 'rgb(1, 2, 3)',
    });
  });
});
