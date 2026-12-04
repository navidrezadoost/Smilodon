import { expect, test, type Locator, type Page } from '@playwright/test';

const fixtureUrl = `${process.env.SMILODON_PLAYGROUND_URL ?? 'http://localhost:5173'}/vanilla-demo.html`;

async function mountSelect(
  page: Page,
  selected: string[] = ['alpha'],
  options: { mode?: 'horizontal' | 'wrap' | 'vertical'; direction?: 'ltr' | 'rtl' } = {},
) {
  await page.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
  await page.evaluate(async ({ values, options }) => {
    const style = document.createElement('style');
    style.textContent = `
      @keyframes finalChipExit { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(-8px); } }
      enhanced-select::part(chip-exiting) { animation: finalChipExit 600ms linear both; }
      @keyframes finalChipShortExit { from { opacity: 1; } to { opacity: 0; } }
      @keyframes finalChipLongExit { from { opacity: 1; } to { opacity: 0; } }
    `;
    document.head.append(style);
    const host = document.createElement('enhanced-select') as any;
    host.id = 'final-chip-placeholder-select';
    host.style.width = '240px';
    host.updateConfig({
      placeholder: 'Choose a product',
      selection: { mode: 'multi', showRemoveButton: true },
      direction: options.direction ?? 'ltr',
      multiSelectDisplay: { mode: options.mode ?? 'horizontal', overflowX: 'auto', scrollToLatestChip: false },
    });
    host.setItems([
      { value: 'alpha', label: 'Alpha Pharmaceutical Company' },
      { value: 'beta', label: 'Beta Medical Group' },
    ]);
    document.body.append(host);
    await host.setSelectedValues(values);
  }, { values: selected, options });
  return page.locator('#final-chip-placeholder-select');
}

function chipByLabel(host: Locator, label: string) {
  return host.locator('[part="chip"]').filter({ hasText: label });
}

async function capture(host: Locator) {
  return host.evaluate((element: any) => {
    const root = element.shadowRoot;
    const input = root.querySelector('input.select-input') as HTMLInputElement;
    const content = root.querySelector('.input-content') as HTMLElement;
    const chips = Array.from(root.querySelectorAll('.selection-badge')) as HTMLElement[];
    const rect = input.getBoundingClientRect();
    return {
      selectedValues: element.getSelectedValues(),
      domChipCount: chips.length,
      exitingChipCount: chips.filter((chip) => chip.dataset.motion === 'exiting').length,
      placeholderText: input.placeholder,
      inputValue: input.value,
      inputRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      scrollLeft: content.scrollLeft,
      animations: chips.flatMap((chip) => chip.getAnimations().map((animation: Animation) => ({
        // W1-R19C.6 (Option A): chip motion is driven by presenter-owned WAAPI
        // animations, which have no `animationName`. Identify an owned animation
        // by having keyframes, and keep the (now usually undefined) CSS name for
        // diagnostics.
        name: (animation as CSSAnimation).animationName,
        owned: ((animation.effect as KeyframeEffect | null)?.getKeyframes?.() ?? []).length > 0,
        state: animation.playState,
        currentTime: animation.currentTime,
        endTime: animation.effect?.getComputedTiming().endTime,
      }))),
    };
  });
}

test.describe('final multi-select chip placeholder lifecycle', () => {
  test('shows the placeholder only after the final chip exit completes', async ({ page }) => {
    const host = await mountSelect(page);
    const chip = chipByLabel(host, 'Alpha Pharmaceutical');
    const before = await capture(host);

    await chip.locator('[part="chip-remove"]').click();
    const during = await capture(host);
    console.log('final-chip-placeholder transition', JSON.stringify({ before, during }));

    expect(before.selectedValues).toEqual(['alpha']);
    expect(during.selectedValues).toEqual([]);
    expect(during.domChipCount).toBe(1);
    expect(during.exitingChipCount).toBe(1);
    expect(during.placeholderText).toBe('');
    expect(during.animations.some((animation) => animation.owned && animation.state === 'running')).toBe(true);

    await page.waitForTimeout(250);
    const midpoint = await capture(host);
    console.log('final-chip-placeholder midpoint', JSON.stringify(midpoint));
    expect(midpoint.domChipCount).toBe(1);
    expect(midpoint.placeholderText).toBe('');

    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 1500 });
    const after = await capture(host);
    console.log('final-chip-placeholder completed', JSON.stringify(after));
    expect(after.domChipCount).toBe(0);
    expect(after.placeholderText).toBe('Choose a product');
    expect(after.scrollLeft).toBe(0);
  });

  test('cancels the exit and keeps the placeholder hidden when the chip is reselected', async ({ page }) => {
    const host = await mountSelect(page);
    const chip = chipByLabel(host, 'Alpha Pharmaceutical');
    await chip.evaluate((node) => { (window as any).__finalChipIdentity = node; });
    await chip.locator('[part="chip-remove"]').click();
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(1);

    await host.evaluate(async (element: any) => element.setSelectedValues(['alpha']));

    const restored = await chipByLabel(host, 'Alpha Pharmaceutical');
    expect(await restored.evaluate((node) => node === (window as any).__finalChipIdentity)).toBe(true);
    await expect(host.locator('[part="chip"]')).toHaveCount(1);
    await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0);
    expect((await capture(host)).placeholderText).toBe('');
  });

  test('waits for the last of multiple exiting chips before restoring the placeholder', async ({ page }) => {
    const host = await mountSelect(page, ['alpha', 'beta']);
    await page.waitForTimeout(350);
    await host.evaluate((element: any) => {
      const style = document.createElement('style');
      style.textContent = `
        @keyframes finalChipShortExit { from { opacity: 1; } to { opacity: 0; } }
        @keyframes finalChipLongExit { from { opacity: 1; } to { opacity: 0; } }
        .selection-badge[data-motion="exiting"][data-test-exit="short"] { animation: finalChipShortExit 160ms linear both !important; }
        .selection-badge[data-motion="exiting"][data-test-exit="long"] { animation: finalChipLongExit 900ms linear both !important; }
      `;
      element.shadowRoot.append(style);
      const chips = Array.from(element.shadowRoot.querySelectorAll('.selection-badge')) as HTMLElement[];
      chips[0].dataset.testExit = 'short';
      chips[1].dataset.testExit = 'long';
    });

    await host.evaluate(async (element: any) => element.setSelectedValues([]));
    const exits = host.locator('[part="chip-exiting"]');
    await expect(exits).toHaveCount(2);
    const during = await capture(host);
    console.log('multiple final-chip exits', JSON.stringify(during));
    expect(during.placeholderText).toBe('');

    await expect(exits).toHaveCount(1, { timeout: 600 });
    const oneExitRemains = await capture(host);
    console.log('one final-chip exit remains', JSON.stringify(oneExitRemains));
    expect(oneExitRemains.placeholderText).toBe('');

    await expect(exits).toHaveCount(0, { timeout: 1500 });
    const after = await capture(host);
    expect(after.placeholderText).toBe('Choose a product');
    expect(after.scrollLeft).toBe(0);
  });

  for (const mode of ['wrap', 'vertical'] as const) {
    test(`delays placeholder restoration in RTL ${mode} presentation`, async ({ page }) => {
      const host = await mountSelect(page, ['alpha'], { mode, direction: 'rtl' });
      const chip = chipByLabel(host, 'Alpha Pharmaceutical');
      await chip.locator('[part="chip-remove"]').click();

      const during = await capture(host);
      expect(during.selectedValues).toEqual([]);
      expect(during.domChipCount).toBe(1);
      expect(during.exitingChipCount).toBe(1);
      expect(during.placeholderText).toBe('');
      expect(await host.evaluate((element: any) => element._config.multiSelectDisplay.mode)).toBe(mode);
      expect(await host.evaluate((element: any) => element._config.direction)).toBe('rtl');

      await expect(host.locator('[part="chip-exiting"]')).toHaveCount(0, { timeout: 1500 });
      expect((await capture(host)).placeholderText).toBe('Choose a product');
    });
  }
});
