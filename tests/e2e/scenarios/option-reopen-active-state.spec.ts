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
    expect(state.ariaActiveDescendant).not.toBeNull();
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
