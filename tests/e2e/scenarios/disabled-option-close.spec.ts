import { expect, test, type Page, type Locator } from '@playwright/test';

const fixtureUrl = process.env.SMILODON_DISABLED_FIXTURE_URL ?? 'http://localhost:5173/vanilla-demo.html';
const optionItems = [
  { value: 'before', label: 'Before' },
  { value: 'disabled', label: 'Disabled choice', disabled: true },
  { value: 'after', label: 'After' },
];

type SelectOptions = {
  id: string;
  mode?: 'single' | 'multi';
  direction?: 'ltr' | 'rtl';
  searchable?: boolean;
  disabledOptionBehavior?: { selectable?: boolean; hoverable?: boolean; focusable?: boolean; closeOnClick?: boolean };
  customRenderer?: boolean;
};

async function createSelect(page: Page, options: SelectOptions): Promise<Locator> {
  await page.evaluate(async ({ id, mode, direction, searchable, disabledOptionBehavior, customRenderer, items }) => {
    await customElements.whenDefined('enhanced-select');
    const select = document.createElement('enhanced-select') as any;
    select.id = id;
    select.style.cssText = 'display:block;width:360px;margin:24px';
    document.body.append(select);
    select.__disabledClickDiagnostics = { closeReasons: [], events: [], callbacks: [], focusEvents: [], pointer: null };
    if (customRenderer) {
      select.optionRenderer = (item: any) => {
        const option = document.createElement('div');
        const content = document.createElement('span');
        content.className = 'nested-option-content';
        content.textContent = item.label;
        option.append(content);
        return option;
      };
    }
    select.updateConfig({
      searchable: searchable === true,
      direction: direction ?? 'ltr',
      selection: {
        mode: mode ?? 'single',
        disabledOptionBehavior,
      },
      callbacks: {
        onSelect: () => select.__disabledClickDiagnostics.callbacks.push('onSelect'),
        onChange: () => select.__disabledClickDiagnostics.callbacks.push('onChange'),
      },
    });
    select.setItems(items);
    const close = select._handleClose.bind(select);
    select._handleClose = (reason: string) => {
      select.__disabledClickDiagnostics.closeReasons.push(reason ?? 'programmatic');
      return close(reason);
    };
    for (const type of ['select', 'change']) {
      select.addEventListener(type, () => select.__disabledClickDiagnostics.events.push(type));
    }
    const input = select.shadowRoot.querySelector('input');
    input.addEventListener('blur', () => select.__disabledClickDiagnostics.focusEvents.push('blur'));
    input.addEventListener('focus', () => select.__disabledClickDiagnostics.focusEvents.push('focus'));
    document.addEventListener('pointerdown', (event) => {
      if (!event.composedPath().includes(select)) return;
      select.__disabledClickDiagnostics.pointer = {
        target: (event.target as Element | null)?.tagName ?? null,
        path: event.composedPath().slice(0, 12).map((node: any) => ({
          tag: node?.tagName ?? node?.nodeName ?? null,
          value: node?.getAttribute?.('data-value') ?? null,
          role: node?.getAttribute?.('role') ?? null,
        })),
      };
    }, true);
  }, { ...options, items: optionItems });

  return page.locator(`#${options.id}`);
}

async function openSelect(select: Locator) {
  await select.getByRole('combobox').click();
  await expect(select).toHaveAttribute('data-open', 'true');
}

async function pointerClickOption(page: Page, option: Locator, childSelector?: string) {
  await option.scrollIntoViewIfNeeded();
  const target = childSelector ? option.locator(childSelector) : option;
  const box = await target.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

async function diagnosticState(select: Locator) {
  return select.evaluate((element: any) => {
    const diagnostic = element.__disabledClickDiagnostics;
    const input = element.shadowRoot.querySelector('input');
    const disabled = element.shadowRoot.querySelector('[data-value="disabled"]');
    return {
      open: element._state.isOpen,
      selected: [...element._state.selectedItems.values()].map((item: any) => item.value),
      closeReasons: [...diagnostic.closeReasons],
      events: [...diagnostic.events],
      callbacks: [...diagnostic.callbacks],
      focusEvents: [...diagnostic.focusEvents],
      inputFocused: element.shadowRoot.activeElement === input,
      pointer: diagnostic.pointer,
      pointerEvents: disabled ? getComputedStyle(disabled).pointerEvents : null,
      activeIndex: element._state.activeIndex,
    };
  });
}

test.describe('Disabled option click policy @all', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(fixtureUrl);
  });

  for (const mode of ['single', 'multi'] as const) {
    test(`${mode} disabled click keeps the popup and selection unchanged without delayed blur close`, async ({ page }) => {
      const select = await createSelect(page, { id: `disabled-${mode}`, mode, searchable: true });
      await openSelect(select);
      const disabled = select.locator('[data-value="disabled"]');
      await expect(disabled).toHaveAttribute('aria-disabled', 'true');
      const beforeClick = await diagnosticState(select);
      await pointerClickOption(page, disabled);
      await page.waitForTimeout(250);

      await expect(select).toHaveAttribute('data-open', 'true');
      const state = await diagnosticState(select);
      expect(state.selected).toEqual([]);
      expect(state.events).toEqual(beforeClick.events);
      expect(state.callbacks).toEqual(beforeClick.callbacks);
      expect(state.closeReasons).toEqual(beforeClick.closeReasons);
      expect(state.inputFocused).toBe(true);
      expect(state.focusEvents).not.toContain('blur');
      expect(state.pointerEvents).toBe('auto');
      expect(state.pointer?.path.some((entry: { tag: string; value: string | null }) => entry.tag === 'SELECT-OPTION' || entry.value === 'disabled')).toBe(true);
    });
  }

  test('disabled click closes only when closeOnClick is explicitly true', async ({ page }) => {
    const select = await createSelect(page, {
      id: 'disabled-close-on-click',
      disabledOptionBehavior: { closeOnClick: true },
    });
    await openSelect(select);
    await pointerClickOption(page, select.locator('[data-value="disabled"]'));
    await expect(select).not.toHaveAttribute('data-open');
    const state = await diagnosticState(select);
    expect(state.selected).toEqual([]);
    expect(state.events).toEqual([]);
    expect(state.callbacks).toEqual([]);
    expect(state.closeReasons).toEqual(['disabled-option-click']);
  });

  test('a disabled option between enabled options does not select a neighbor', async ({ page }) => {
    const select = await createSelect(page, { id: 'disabled-middle' });
    await openSelect(select);
    await pointerClickOption(page, select.locator('[data-value="disabled"]'));
    await expect.poll(async () => (await diagnosticState(select)).selected).toEqual([]);
    await expect(select).toHaveAttribute('data-open', 'true');
  });

  test('normalized custom options and nested content use the same blocked-click policy', async ({ page }) => {
    const select = await createSelect(page, { id: 'disabled-custom', customRenderer: true });
    await openSelect(select);
    const disabled = select.locator('[data-value="disabled"]');
    await pointerClickOption(page, disabled, '.nested-option-content');
    await page.waitForTimeout(200);
    await expect(select).toHaveAttribute('data-open', 'true');
    const state = await diagnosticState(select);
    expect(state.selected).toEqual([]);
    expect(state.events).toEqual([]);
    expect(state.callbacks).toEqual([]);
    expect(state.inputFocused).toBe(true);
  });

  test('selectable true preserves normal selection and closeOnSelect behavior', async ({ page }) => {
    const select = await createSelect(page, { id: 'disabled-selectable', disabledOptionBehavior: { selectable: true } });
    await openSelect(select);
    await pointerClickOption(page, select.locator('[data-value="disabled"]'));
    await expect.poll(async () => (await diagnosticState(select)).selected).toEqual(['disabled']);
    await expect(select).not.toHaveAttribute('data-open');
    expect((await diagnosticState(select)).events).toContain('select');
  });

  test('default hover and focus exclusions remain in force when hit testing is enabled', async ({ page }) => {
    const select = await createSelect(page, { id: 'disabled-hover-focus' });
    await openSelect(select);
    const disabled = select.locator('[data-value="disabled"]');
    await disabled.hover();
    const state = await diagnosticState(select);
    const classes = await disabled.getAttribute('class');
    expect(classes).not.toContain('smilodon-option--disabled-hoverable');
    expect(classes).not.toContain('smilodon-option--disabled-focusable');
    expect(state.activeIndex).not.toBe(1);
    await select.getByRole('combobox').press('Escape');
    await expect(select).not.toHaveAttribute('data-open');
  });

  test('explicit hoverable and focusable overrides remain effective', async ({ page }) => {
    const select = await createSelect(page, {
      id: 'disabled-hover-focus-opt-in',
      disabledOptionBehavior: { hoverable: true, focusable: true },
    });
    await openSelect(select);
    const disabled = select.locator('[data-value="disabled"]');
    await expect(disabled).toHaveClass(/smilodon-option--disabled-hoverable/);
    await expect(disabled).toHaveClass(/smilodon-option--disabled-focusable/);
    await select.getByRole('combobox').press('ArrowDown');
    expect((await diagnosticState(select)).activeIndex).not.toBe(1);
    await expect(select).toHaveAttribute('data-open', 'true');
  });

  for (const direction of ['ltr', 'rtl'] as const) {
    test(`${direction.toUpperCase()} blocked click has the same semantics`, async ({ page }) => {
      const select = await createSelect(page, { id: `disabled-${direction}`, direction });
      await openSelect(select);
      await pointerClickOption(page, select.locator('[data-value="disabled"]'));
      await expect(select).toHaveAttribute('data-open', 'true');
      expect((await diagnosticState(select)).selected).toEqual([]);
    });
  }

  test('outside pointer and Escape continue to close the popup', async ({ page }) => {
    const select = await createSelect(page, { id: 'disabled-close-controls' });
    await openSelect(select);
    await page.locator('body').click({ position: { x: 8, y: 8 } });
    await expect(select).not.toHaveAttribute('data-open');

    await openSelect(select);
    await select.getByRole('combobox').press('Escape');
    await expect(select).not.toHaveAttribute('data-open');
  });
});
