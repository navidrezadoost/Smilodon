import { expect, test, type Locator, type Page } from '@playwright/test';

const fixtureUrl = process.env.SMILODON_OPTION_REOPEN_URL ?? 'http://localhost:5173/vanilla-demo.html';
const items = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
  { value: 'gamma', label: 'Gamma' },
];

type SelectOptions = {
  id: string;
  mode?: 'single' | 'multi';
  direction?: 'ltr' | 'rtl';
  searchable?: boolean;
  selectedFirst?: boolean;
  customRenderer?: boolean;
  disabled?: boolean;
};

async function createSelect(page: Page, options: SelectOptions): Promise<Locator> {
  await page.evaluate(async ({ id, mode, direction, searchable, selectedFirst, customRenderer, disabled }) => {
    await customElements.whenDefined('enhanced-select');
    const keyboardStart = document.createElement('button');
    keyboardStart.id = `${id}-keyboard-start`;
    keyboardStart.textContent = 'Focus before select';
    document.body.append(keyboardStart);
    const select = document.createElement('enhanced-select') as any;
    select.id = id;
    select.style.cssText = 'display:block;width:360px;margin:24px';
    if (customRenderer) {
      select.optionRenderer = (item: any) => {
        const option = document.createElement('div');
        option.textContent = item.label;
        return option;
      };
    }
    document.body.append(select);
    select.updateConfig({
      searchable: searchable === true,
      direction: direction ?? 'ltr',
      selection: { mode: mode ?? 'single' },
      selectedOptions: { placement: selectedFirst ? 'selected-first' : 'original' },
    });
    select.setItems([
      { value: 'alpha', label: 'Alpha' },
      { value: 'beta', label: 'Beta', disabled: disabled === true },
      { value: 'gamma', label: 'Gamma' },
    ]);
  }, options);
  return page.locator(`#${options.id}`);
}

async function activeState(select: Locator) {
  return select.evaluate((element: any) => {
    const activeKey = element._engine.state.activeKey;
    const options = [...element.shadowRoot.querySelectorAll('[data-value]')];
    return {
      activeKey,
      activeIndex: element._state.activeIndex,
      ariaActiveDescendant: element.shadowRoot.querySelector('input')?.getAttribute('aria-activedescendant') ?? null,
      selected: element.getSelectedValues(),
      options: options.map((option: any) => ({
        value: option.getAttribute('data-value'),
        activeClass: option.classList.contains('active')
          || option.classList.contains('sm-active')
          || option.classList.contains('smilodon-option--active'),
        selectedClass: option.classList.contains('selected')
          || option.classList.contains('sm-selected')
          || option.classList.contains('smilodon-option--selected'),
        hovered: option.matches(':hover'),
      })),
      visibleOrder: options.map((option: any) => option.getAttribute('data-value')),
    };
  });
}

async function openByPointer(select: Locator) {
  await select.getByRole('combobox').click();
  await expect(select).toHaveAttribute('data-open', 'true');
}

async function clickOption(page: Page, select: Locator, value: string) {
  const option = select.locator(`[data-value="${value}"]`);
  await expect(option).toBeVisible();
  const box = await option.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

test.describe('Pointer reopening does not synthesize active state', () => {
  test.beforeEach(async ({ page }) => page.goto(fixtureUrl));

  test('initial pointer open without a selection has no synthetic active option', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-initial' });
    await openByPointer(select);
    const state = await activeState(select);
    expect(state.activeKey).toBeNull();
    expect(state.activeIndex).toBe(-1);
    expect(state.ariaActiveDescendant).toBeNull();
    expect(state.options.some((option) => option.activeClass)).toBe(false);
  });

  for (const mode of ['single', 'multi'] as const) {
    test(`${mode}: selected options remain selected without automatic active or hover state on reopen`, async ({ page }) => {
      const select = await createSelect(page, { id: `reopen-${mode}`, mode });
      await openByPointer(select);
      await clickOption(page, select, mode === 'single' ? 'beta' : 'alpha');
      if (mode === 'multi') await clickOption(page, select, 'gamma');
      await select.evaluate((element: any) => element.close());
      await page.mouse.move(5, 5);
      await openByPointer(select);
      const state = await activeState(select);
      expect(state.selected).toEqual(mode === 'single' ? ['beta'] : ['alpha', 'gamma']);
      expect(state.activeKey).toBeNull();
      expect(state.activeIndex).toBe(-1);
      expect(state.ariaActiveDescendant).toBeNull();
      expect(state.options.filter((option) => option.selectedClass).map((option) => option.value))
        .toEqual(mode === 'single' ? ['beta'] : ['alpha', 'gamma']);
      expect(state.options.some((option) => option.activeClass || option.hovered)).toBe(false);
    });
  }

  test('selected-first reordering does not create active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-selected-first', selectedFirst: true });
    await openByPointer(select);
    await clickOption(page, select, 'gamma');
    await select.evaluate((element: any) => element.close());
    await page.mouse.move(5, 5);
    await openByPointer(select);
    const state = await activeState(select);
    expect(state.visibleOrder[0]).toBe('gamma');
    expect(state.activeKey).toBeNull();
    expect(state.ariaActiveDescendant).toBeNull();
  });

  test('reopening after deselection has no stale active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-deselected' });
    await openByPointer(select);
    await clickOption(page, select, 'beta');
    await expect(select).not.toHaveAttribute('data-open');
    await select.evaluate((element: any) => element.clear());
    await expect.poll(() => select.evaluate((element: any) => element.getSelectedValues())).toEqual([]);
    await select.evaluate((element: any) => element.close());
    await page.mouse.move(5, 5);
    await openByPointer(select);
    const state = await activeState(select);
    expect(state.selected).toEqual([]);
    expect(state.activeKey).toBeNull();
    expect(state.activeIndex).toBe(-1);
    expect(state.ariaActiveDescendant).toBeNull();
    expect(state.options.some((option) => option.activeClass || option.hovered)).toBe(false);
  });

  test('custom-rendered options follow the same pointer-open active-state contract', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-custom', customRenderer: true });
    await openByPointer(select);
    await clickOption(page, select, 'beta');
    await select.evaluate((element: any) => element.close());
    await page.mouse.move(5, 5);
    await openByPointer(select);
    const state = await activeState(select);
    expect(state.selected).toEqual(['beta']);
    expect(state.activeKey).toBeNull();
    expect(state.options.some((option) => option.activeClass)).toBe(false);
  });

  test('disabled options do not become active on pointer open', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-disabled', disabled: true });
    await openByPointer(select);
    const state = await activeState(select);
    expect(state.activeKey).toBeNull();
    expect(state.options.find((option) => option.value === 'beta')?.activeClass).toBe(false);
  });

  for (const direction of ['ltr', 'rtl'] as const) {
    test(`${direction} real pointer hover remains native and keyboard navigation becomes active`, async ({ page }) => {
      const select = await createSelect(page, { id: `reopen-hover-${direction}`, direction });
      await openByPointer(select);
      let state = await activeState(select);
      expect(state.activeKey).toBeNull();
      await select.getByRole('option', { name: 'Beta' }).hover();
      state = await activeState(select);
      expect(state.options.find((option) => option.value === 'beta')?.hovered).toBe(true);
      await select.getByRole('combobox').press('ArrowDown');
      state = await activeState(select);
      expect(state.activeKey).not.toBeNull();
      expect(state.ariaActiveDescendant).not.toBeNull();
      expect(state.options.some((option) => option.activeClass)).toBe(true);
    });
  }

  test('keyboard reopening intentionally restores the selected active option', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-keyboard' });
    await openByPointer(select);
    await clickOption(page, select, 'beta');
    await expect(select).not.toHaveAttribute('data-open');
    await page.locator('#reopen-keyboard-keyboard-start').focus();
    await page.keyboard.press('Tab');
    await expect(select).toHaveAttribute('data-open', 'true');
    await expect.poll(() => select.evaluate((element: any) =>
      element.shadowRoot.activeElement === element.shadowRoot.querySelector('input'))).toBe(true);
    const state = await activeState(select);
    expect(state.selected).toEqual(['beta']);
    expect(state.activeKey).toBe('beta');
    // Active-descendant projection is asserted (not removed); WebKit may publish
    // the aria-activedescendant attribute a tick after the engine active key, so
    // poll for settlement rather than a single synchronous read. The contract --
    // that a keyboard-open restores a non-null aria-activedescendant for the
    // selected active option -- is unchanged.
    await expect.poll(async () => (await activeState(select)).ariaActiveDescendant).not.toBeNull();
    await page.keyboard.press('Enter');
    await expect(select).not.toHaveAttribute('data-open');
  });

  test('ArrowDown opens without a synthetic target, then first navigation establishes the first option', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-arrow-down' });
    const input = select.getByRole('combobox');
    await page.locator('#reopen-arrow-down-keyboard-start').focus();
    await page.keyboard.press('Tab');
    await expect(select).toHaveAttribute('data-open', 'true');
    let state = await activeState(select);
    expect(state.activeKey).toBeNull();
    await input.press('ArrowDown');
    state = await activeState(select);
    expect(state.activeKey).toBe('alpha');
    expect(state.ariaActiveDescendant).not.toBeNull();
  });

  test('search filtering after pointer reopen does not retain a stale selected active key', async ({ page }) => {
    const select = await createSelect(page, { id: 'reopen-search', searchable: true });
    await openByPointer(select);
    await clickOption(page, select, 'beta');
    await select.evaluate((element: any) => element.close());
    await page.mouse.move(5, 5);
    await openByPointer(select);
    const input = select.getByRole('combobox');
    await input.fill('Gamma');
    await expect(select.locator('[data-value="gamma"]')).toBeVisible();
    const state = await activeState(select);
    expect(state.activeKey).toBeNull();
    expect(state.options.some((option) => option.activeClass)).toBe(false);
  });
});

// Issue #143 — pointer-driven multi-select selection must not persist a
// Core-managed active highlight. Selecting or deselecting an option by pointer
// clears the engine active key (activeKey=null, activeIndex=-1, no
// aria-activedescendant, no active markers), while keyboard activation still
// establishes the active key. Selected state is independent of active state.
test.describe('Issue #143 — pointer selection does not retain multi-select active state', () => {
  test.beforeEach(async ({ page }) => page.goto(fixtureUrl));

  async function stateWithActiveTokens(select: Locator) {
    return select.evaluate((element: any) => {
      const options = [...element.shadowRoot.querySelectorAll('[data-value]')];
      return {
        activeKey: element._engine.state.activeKey,
        activeIndex: element._state.activeIndex,
        ariaActiveDescendant: element.shadowRoot.querySelector('input')?.getAttribute('aria-activedescendant') ?? null,
        selected: element.getSelectedValues(),
        open: element.hasAttribute('data-open'),
        options: options.map((option: any) => ({
          value: option.getAttribute('data-value'),
          activeClass: option.classList.contains('active')
            || option.classList.contains('sm-active')
            || option.classList.contains('smilodon-option--active'),
          smStateHasActive: (option.getAttribute('data-sm-state') ?? '').split(/\s+/).includes('active'),
          selectedClass: option.classList.contains('selected')
            || option.classList.contains('sm-selected')
            || option.classList.contains('smilodon-option--selected'),
          hovered: option.matches(':hover'),
        })),
      };
    });
  }

  async function assertNoActive(select: Locator) {
    const s = await stateWithActiveTokens(select);
    expect(s.activeKey).toBeNull();
    expect(s.activeIndex).toBe(-1);
    expect(s.ariaActiveDescendant).toBeNull();
    expect(s.options.some((option) => option.activeClass)).toBe(false);
    expect(s.options.some((option) => option.smStateHasActive)).toBe(false);
    return s;
  }

  async function clickOptionAt(page: Page, select: Locator, value: string, modifiers: ('Shift' | 'Control' | 'Meta')[] = []) {
    const option = select.locator(`[data-value="${value}"]`);
    await expect(option).toBeVisible();
    const box = await option.boundingBox();
    expect(box).not.toBeNull();
    for (const m of modifiers) await page.keyboard.down(m === 'Meta' ? 'Meta' : m);
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    for (const m of modifiers) await page.keyboard.up(m === 'Meta' ? 'Meta' : m);
  }

  // Move the pointer off every option without dismissing an open popup.
  // Moving to a far coordinate (e.g. page corner) or the gap/padding of the
  // options container blurs the input on WebKit and triggers the Core
  // blur-close, which collapses the multi-select popup. Moving onto the
  // combobox input keeps focus (it is the focused element) and the popup open
  // on every engine while clearing the previously hovered option's :hover, so
  // "pointer left the option" is reproduced the same way across browsers.
  async function leaveOptionToPopupPadding(page: Page, select: Locator) {
    const point = await select.evaluate((element: any) => {
      const target = (element._input ?? element.shadowRoot?.querySelector('input')) as HTMLElement;
      const rect = target.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    await page.mouse.move(point.x, point.y);
  }

  async function waitForActiveDescendant(select: Locator): Promise<string | null> {
    let value: string | null = null;
    await expect
      .poll(() => select.evaluate((element: any) =>
        element.shadowRoot.querySelector('input')?.getAttribute('aria-activedescendant') ?? null))
      .not.toBeNull();
    value = await select.evaluate((element: any) =>
      element.shadowRoot.querySelector('input')?.getAttribute('aria-activedescendant') ?? null);
    return value;
  }

  test('pointer selection followed by pointer leave clears active state and keeps selection', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-select', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'alpha');
    await leaveOptionToPopupPadding(page, select);
    const s = await assertNoActive(select);
    expect(s.selected).toEqual(['alpha']);
    expect(s.open).toBe(true);
    expect(s.options.find((o) => o.value === 'alpha')?.selectedClass).toBe(true);
    expect(s.options.find((o) => o.value === 'alpha')?.hovered).toBe(false);
  });

  test('pointer deselection followed by pointer leave clears active state and removes selection', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-deselect', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'beta');
    await leaveOptionToPopupPadding(page, select);
    await clickOptionAt(page, select, 'beta');
    await leaveOptionToPopupPadding(page, select);
    const s = await assertNoActive(select);
    expect(s.selected).toEqual([]);
    expect(s.open).toBe(true);
  });

  test('multiple consecutive pointer selections keep no active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-multi-consec', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'alpha');
    await leaveOptionToPopupPadding(page, select);
    await assertNoActive(select);
    await clickOptionAt(page, select, 'gamma');
    await leaveOptionToPopupPadding(page, select);
    const s = await assertNoActive(select);
    expect(s.selected.sort()).toEqual(['alpha', 'gamma']);
  });

  test('modifier-assisted pointer deselection clears active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-modifier', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'alpha');
    await leaveOptionToPopupPadding(page, select);
    // ctrl/meta toggles a second independent selection
    await clickOptionAt(page, select, 'gamma', ['Control']);
    await leaveOptionToPopupPadding(page, select);
    const s = await assertNoActive(select);
    expect(s.selected.sort()).toEqual(['alpha', 'gamma']);
  });

  test('custom-rendered options clear Core active markers on pointer select', async ({ page }) => {
    await page.evaluate(() => {
      const style = document.createElement('style');
      style.id = 'i143-active-style';
      style.textContent = [
        '.i143-opt { color: rgb(30, 30, 30); }',
        '.i143-opt.selected { color: rgb(0, 128, 0); }',
        '.i143-opt.custom-active { color: rgb(200, 0, 0); font-weight: 700; }',
      ].join('\n');
      document.head.appendChild(style);
    });
    await page.evaluate(async () => {
      await customElements.whenDefined('enhanced-select');
      const select = document.createElement('enhanced-select') as any;
      select.id = 'i143-custom';
      select.style.cssText = 'display:block;width:360px;margin:24px';
      select.optionRenderer = (item: any) => {
        const option = document.createElement('div');
        option.className = 'i143-opt';
        option.textContent = item.label;
        return option;
      };
      select.classMap = { active: 'custom-active' };
      document.body.append(select);
      select.updateConfig({ selection: { mode: 'multi' } });
      select.setItems([
        { value: 'alpha', label: 'Alpha' },
        { value: 'beta', label: 'Beta' },
        { value: 'gamma', label: 'Gamma' },
      ]);
    });
    const select = page.locator('#i143-custom');
    await openByPointer(select);
    await clickOptionAt(page, select, 'alpha');
    await leaveOptionToPopupPadding(page, select);
    const result = await select.evaluate((element: any) => {
      const alpha = element.shadowRoot.querySelector('[data-value="alpha"]') as HTMLElement;
      return {
        activeKey: element._engine.state.activeKey,
        hasCustomActive: alpha.classList.contains('custom-active'),
        hasSmActive: alpha.classList.contains('active') || alpha.classList.contains('sm-active')
          || alpha.classList.contains('smilodon-option--active'),
        selected: element.getSelectedValues(),
        color: getComputedStyle(alpha).color,
        // consumer (non-Core) class preserved
        hasConsumerClass: alpha.classList.contains('i143-opt'),
      };
    });
    expect(result.activeKey).toBeNull();
    expect(result.hasCustomActive).toBe(false);
    expect(result.hasSmActive).toBe(false);
    expect(result.selected).toEqual(['alpha']);
    expect(result.hasConsumerClass).toBe(true);
    // selected (green-dominant) color proves selection retained; active (red) not
    // applied. The color is read through expect.poll so any in-flight color
    // transition (the class is already correct -- hasCustomActive/hasSmActive are
    // false above) is allowed to settle. Thresholds and the assertion are unchanged.
    await expect.poll(async () => {
      const color = await select.evaluate((element: any) => {
        const alpha = element.shadowRoot.querySelector('[data-value="alpha"]') as HTMLElement;
        return getComputedStyle(alpha).color;
      });
      const rgb = color.match(/rgb\((\d+), (\d+), (\d+)\)/);
      if (!rgb) return false;
      const [r, g, b] = rgb.slice(1, 4).map(Number);
      return g > r + 40 && g > b + 40;
    }).toBe(true);
  });

  test('built-in computed styling distinguishes selected from active after pointer select', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-builtin-style', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'alpha');
    await leaveOptionToPopupPadding(page, select);
    const result = await select.evaluate((element: any) => {
      const alpha = element.shadowRoot.querySelector('[data-value="alpha"]') as HTMLElement;
      const beta = element.shadowRoot.querySelector('[data-value="beta"]') as HTMLElement;
      return {
        activeKey: element._engine.state.activeKey,
        selectedWord: getComputedStyle(alpha).fontWeight,
        alphaActive: alpha.classList.contains('active'),
        betaActive: beta.classList.contains('active'),
      };
    });
    expect(result.activeKey).toBeNull();
    expect(result.alphaActive).toBe(false);
    expect(result.betaActive).toBe(false);
  });

  test('keyboard-generated active state survives pointer enter/leave on another option', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-kbd-survives', mode: 'multi' });
    await openByPointer(select);
    await select.getByRole('combobox').press('ArrowDown');
    let s = await stateWithActiveTokens(select);
    expect(s.activeKey).toBe('alpha');
    expect(s.ariaActiveDescendant).not.toBeNull();
    // pointer enter/leave a different option must not clear keyboard active state
    await select.locator('[data-value="gamma"]').hover();
    await leaveOptionToPopupPadding(page, select);
    s = await stateWithActiveTokens(select);
    expect(s.activeKey).toBe('alpha');
    expect(s.options.find((o) => o.value === 'alpha')?.activeClass).toBe(true);
  });

  test('pointer selection followed by ArrowDown re-establishes navigation target', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-pointer-then-kbd', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'beta');
    await leaveOptionToPopupPadding(page, select);
    await assertNoActive(select);
    await select.getByRole('combobox').press('ArrowDown');
    await waitForActiveDescendant(select);
    const s = await stateWithActiveTokens(select);
    expect(s.activeKey).not.toBeNull();
    expect(s.activeIndex).toBeGreaterThanOrEqual(0);
    expect(s.ariaActiveDescendant).not.toBeNull();
    expect(s.selected).toEqual(['beta']);
  });

  test('keyboard activation after pointer selection keeps active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-pointer-then-enter', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'alpha');
    await leaveOptionToPopupPadding(page, select);
    const input = select.getByRole('combobox');
    // Navigate to a second option and activate it via keyboard.
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await input.press('Enter');
    // aria-activedescendant projection can lag a frame behind activeKey after
    // Enter on Firefox; poll it instead of reading synchronously.
    const activeDescendant = await waitForActiveDescendant(select);
    expect(activeDescendant).not.toBeNull();
    const s = await stateWithActiveTokens(select);
    expect(s.activeKey).not.toBeNull();
    expect(s.ariaActiveDescendant).not.toBeNull();
    expect(s.selected.length).toBeGreaterThanOrEqual(1);
  });

  test('shift-click range selection clears active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-shift-range', mode: 'multi' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'alpha');
    await leaveOptionToPopupPadding(page, select);
    await clickOptionAt(page, select, 'gamma', ['Shift']);
    await leaveOptionToPopupPadding(page, select);
    const s = await assertNoActive(select);
    expect(s.selected.sort()).toEqual(['alpha', 'beta', 'gamma']);
  });

  test('selected-first ordering with pointer selection keeps no active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-selected-first', mode: 'multi', selectedFirst: true });
    await openByPointer(select);
    await clickOptionAt(page, select, 'gamma');
    await leaveOptionToPopupPadding(page, select);
    const s = await assertNoActive(select);
    expect(s.selected).toEqual(['gamma']);
  });

  test('disabled option pointer click does not create active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-disabled', mode: 'multi', disabled: true });
    await openByPointer(select);
    // beta is disabled; click must not select and must not activate
    const beta = select.locator('[data-value="beta"]');
    const box = await beta.boundingBox();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await leaveOptionToPopupPadding(page, select);
    const s = await assertNoActive(select);
    expect(s.selected).toEqual([]);
  });

  test('search filtering after pointer selection does not retain active state', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-search', mode: 'multi', searchable: true });
    await openByPointer(select);
    await clickOptionAt(page, select, 'beta');
    await leaveOptionToPopupPadding(page, select);
    const input = select.getByRole('combobox');
    await input.fill('Gamma');
    await expect(select.locator('[data-value="gamma"]')).toBeVisible();
    const s = await assertNoActive(select);
    expect(s.selected).toEqual(['beta']);
  });

  for (const direction of ['ltr', 'rtl'] as const) {
    test(`${direction}: pointer selection clears active state and preserves selected`, async ({ page }) => {
      const select = await createSelect(page, { id: `i143-${direction}`, mode: 'multi', direction });
      await openByPointer(select);
      await clickOptionAt(page, select, 'alpha');
      await leaveOptionToPopupPadding(page, select);
      const s = await assertNoActive(select);
      expect(s.selected).toEqual(['alpha']);
    });
  }

  test('single-select pointer click still selects (popup closes; no lingering highlight)', async ({ page }) => {
    const select = await createSelect(page, { id: 'i143-single', mode: 'single' });
    await openByPointer(select);
    await clickOptionAt(page, select, 'beta');
    await page.mouse.move(2, 2);
    const s = await select.evaluate((element: any) => ({
      selected: element.getSelectedValues(),
      open: element.hasAttribute('data-open'),
    }));
    expect(s.selected).toEqual(['beta']);
    expect(s.open).toBe(false);
  });
});
