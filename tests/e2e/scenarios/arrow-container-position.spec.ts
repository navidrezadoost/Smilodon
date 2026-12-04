import { expect, test, type Page } from '@playwright/test';

const fixtureUrl = 'http://localhost:5173/vanilla-demo.html';
const items = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
  { value: 'gamma', label: 'Gamma' },
];

type SelectOptions = {
  id: string;
  mode?: 'single' | 'multi';
  direction?: 'ltr' | 'rtl';
  position?: 'absolute' | 'static' | 'relative';
  clearControl?: boolean;
  horizontal?: boolean;
  slottedArrow?: boolean;
  width?: number;
  selectedValues?: string[];
  layout?: 'wrap' | 'vertical' | 'horizontal';
};

async function addSelect(page: Page, options: SelectOptions) {
  await page.evaluate(async ({ id, mode, direction, position, clearControl, horizontal, slottedArrow, width, selectItems, selectedValues, layout }) => {
    await customElements.whenDefined('enhanced-select');
    const host = document.createElement('enhanced-select') as any;
    host.id = id;
    host.style.cssText = `display:block;width:${width ?? 360}px;margin:12px 0;`;
    if (position) host.style.setProperty('--select-arrow-container-position', position);
    if (slottedArrow) {
      const icon = document.createElement('span');
      icon.slot = 'arrow';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '⌄';
      host.append(icon);
    }
    document.body.append(host);
    host.updateConfig({
      selection: { mode: mode ?? 'single' },
      direction: direction ?? 'ltr',
      clearControl: { enabled: clearControl === true, hideWhenEmpty: true },
      multiSelectDisplay: (layout ?? (horizontal ? 'horizontal' : 'wrap')) === 'horizontal'
        ? { mode: 'horizontal', overflowX: 'auto', overflowY: 'hidden', dragScroll: true }
        : { mode: layout ?? 'wrap' },
    });
    host.setItems(selectItems);
    if (selectedValues?.length) await host.setSelectedValues(selectedValues);
    return host.id;
  }, { ...options, selectItems: items });

  const host = page.locator(`#${options.id}`);
  await expect(host.locator('.dropdown-arrow-container')).toBeAttached();
  return host;
}

async function arrowMetrics(host: ReturnType<Page['locator']>) {
  return host.evaluate((element) => {
    const shadow = element.shadowRoot;
    const arrow = shadow?.querySelector<HTMLElement>('.dropdown-arrow-container');
    const shell = shadow?.querySelector<HTMLElement>('.input-container');
    const content = shadow?.querySelector<HTMLElement>('.input-content');
    const input = shadow?.querySelector<HTMLElement>('.select-input');
    if (!arrow || !shell || !content || !input) return null;
    const arrowRect = arrow.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const inputRect = input.getBoundingClientRect();
    return {
      position: getComputedStyle(arrow).position,
      arrow: { left: arrowRect.left, right: arrowRect.right, top: arrowRect.top, bottom: arrowRect.bottom, width: arrowRect.width, height: arrowRect.height },
      shell: { left: shellRect.left, right: shellRect.right, top: shellRect.top, bottom: shellRect.bottom, width: shellRect.width, height: shellRect.height },
      content: { left: contentRect.left, right: contentRect.right, width: contentRect.width },
      input: { left: inputRect.left, right: inputRect.right, width: inputRect.width, height: inputRect.height },
      padding: getComputedStyle(shell).padding,
      flowInsetLeft: parseFloat(getComputedStyle(shell).borderLeftWidth) + parseFloat(getComputedStyle(shell).paddingLeft),
      clear: (() => {
        const clear = shadow?.querySelector<HTMLElement>('.clear-control-button');
        if (!clear || clear.hidden) return null;
        const rect = clear.getBoundingClientRect();
        return { left: rect.left, right: rect.right, width: rect.width };
      })(),
    };
  });
}

test.describe('Arrow container positioning CSS token @all', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(fixtureUrl);
  });

  const matrix = [
    { mode: 'single', direction: 'ltr', position: undefined, expected: 'absolute' },
    { mode: 'single', direction: 'ltr', position: 'static', expected: 'static' },
    { mode: 'single', direction: 'rtl', position: undefined, expected: 'absolute' },
    { mode: 'single', direction: 'rtl', position: 'static', expected: 'static' },
    { mode: 'multi', direction: 'ltr', position: undefined, expected: 'absolute' },
    { mode: 'multi', direction: 'ltr', position: 'static', expected: 'static' },
    { mode: 'multi', direction: 'rtl', position: undefined, expected: 'absolute' },
    { mode: 'multi', direction: 'rtl', position: 'static', expected: 'static' },
  ] as const;

  for (const [index, scenario] of matrix.entries()) {
    test(`matrix ${index + 1}: ${scenario.mode} ${scenario.direction}, ${scenario.position ?? 'unset'} @all`, async ({ page }) => {
      const host = await addSelect(page, {
        id: `issue114-matrix-${index}`,
        mode: scenario.mode,
        direction: scenario.direction,
        position: scenario.position,
      });
      const metrics = await arrowMetrics(host);
      expect(metrics?.position).toBe(scenario.expected);
      expect(metrics?.arrow.width).toBeGreaterThan(0);
      expect(metrics?.arrow.height).toBeGreaterThan(0);
      expect(metrics!.arrow.left).toBeGreaterThanOrEqual(metrics!.shell.left - 1);
      expect(metrics!.arrow.right).toBeLessThanOrEqual(metrics!.shell.right + 1);
      expect(metrics!.input.width).toBeGreaterThan(0);
      if (scenario.position === undefined) {
        if (scenario.direction === 'rtl') {
          expect(Math.abs(metrics!.arrow.left - metrics!.shell.left)).toBeLessThanOrEqual(1.5);
        } else {
          expect(Math.abs(metrics!.arrow.right - metrics!.shell.right)).toBeLessThanOrEqual(1.5);
        }
      } else {
        // Static flex layout keeps the arrow on its directional side.
        const midpoint = (metrics!.shell.left + metrics!.shell.right) / 2;
        if (scenario.direction === 'rtl') expect(metrics!.arrow.right).toBeLessThan(midpoint);
        else expect(metrics!.arrow.left).toBeGreaterThan(midpoint);
      }

      const arrow = host.locator('.dropdown-arrow-container');
      const beforeHover = await arrow.boundingBox();
      await arrow.hover();
      const afterHover = await arrow.boundingBox();
      expect(afterHover).not.toBeNull();
      expect(afterHover!.x).toBeCloseTo(beforeHover!.x, 1);
      expect(afterHover!.y).toBeCloseTo(beforeHover!.y, 1);
      expect(afterHover!.width).toBeCloseTo(beforeHover!.width, 1);
      expect(afterHover!.height).toBeCloseTo(beforeHover!.height, 1);
      await arrow.click();
      await expect(host).toHaveAttribute('data-open', 'true');
      await arrow.click();
      await expect(host).not.toHaveAttribute('data-open');
    });
  }

  test('relative works and a host override stays isolated to that instance', async ({ page }) => {
    await page.addStyleTag({ content: '.issue114-relative { --select-arrow-container-position: relative; }' });
    const first = await addSelect(page, { id: 'issue114-relative', position: 'relative' });
    await first.evaluate((element) => element.classList.add('issue114-relative'));
    await first.evaluate((element) => element.style.removeProperty('--select-arrow-container-position'));
    const second = await addSelect(page, { id: 'issue114-default' });
    await expect.poll(async () => (await arrowMetrics(first))?.position).toBe('relative');
    await expect.poll(async () => (await arrowMetrics(second))?.position).toBe('absolute');
  });

  test('dynamic set, change, and removal update computed style without rebuilding the select', async ({ page }) => {
    const host = await addSelect(page, { id: 'issue114-dynamic' });
    const position = () => arrowMetrics(host).then((metrics) => metrics?.position);
    await expect.poll(position).toBe('absolute');
    await host.evaluate((element) => element.style.setProperty('--select-arrow-container-position', 'static'));
    await expect.poll(position).toBe('static');
    await host.evaluate((element) => element.style.setProperty('--select-arrow-container-position', 'relative'));
    await expect.poll(position).toBe('relative');
    await host.evaluate((element) => element.style.removeProperty('--select-arrow-container-position'));
    await expect.poll(position).toBe('absolute');
  });

  test('inherited position token changes resync RTL flow marker and arrow geometry', async ({ page }) => {
    await page.addStyleTag({ content: `
      .issue115-layout-normal { --select-arrow-container-position: absolute; }
      .issue115-layout-compact { --select-arrow-container-position: static; }
    ` });
    const host = await addSelect(page, { id: 'issue115-inherited-position', direction: 'rtl', width: 360 });
    const layout = await page.evaluate(() => {
      const wrapper = document.createElement('div');
      wrapper.className = 'issue115-layout-normal';
      const host = document.querySelector('#issue115-inherited-position')!;
      host.parentElement!.insertBefore(wrapper, host);
      wrapper.append(host);
      return true;
    });
    expect(layout).toBe(true);

    const metrics = () => arrowMetrics(host);
    await expect.poll(async () => (await metrics())?.position).toBe('absolute');
    await expect(host).not.toHaveAttribute('data-smilodon-arrow-in-flow');
    const absoluteGeometry = await metrics();

    await page.locator('.issue115-layout-normal').evaluate((element) => {
      element.classList.replace('issue115-layout-normal', 'issue115-layout-compact');
    });
    await expect(host).toHaveAttribute('data-smilodon-arrow-in-flow');
    await expect.poll(async () => (await metrics())?.position).toBe('static');
    const flowGeometry = await metrics();
    expect(flowGeometry!.arrow.left - flowGeometry!.shell.left).toBeCloseTo(flowGeometry!.flowInsetLeft, 0);
    expect(flowGeometry!.arrow.left).not.toBeCloseTo(absoluteGeometry!.arrow.left, 0);

    await page.locator('.issue115-layout-compact').evaluate((element) => {
      element.classList.replace('issue115-layout-compact', 'issue115-layout-normal');
    });
    await expect(host).not.toHaveAttribute('data-smilodon-arrow-in-flow');
    await expect.poll(async () => (await metrics())?.position).toBe('absolute');
    const restoredGeometry = await metrics();
    expect(restoredGeometry!.arrow.left).toBeCloseTo(absoluteGeometry!.arrow.left, 0);
  });

  for (const position of ['static', 'relative'] as const) {
    test(`RTL ${position} arrow spacing removes the absolute-position reservation with and without clear`, async ({ page }) => {
      const withoutClear = await addSelect(page, {
        id: `issue-rtl-arrow-${position}-no-clear`, mode: 'multi', direction: 'rtl',
        position, width: 360, selectedValues: ['alpha', 'beta'],
      });
      const noClearMetrics = await arrowMetrics(withoutClear);
      expect(noClearMetrics?.position).toBe(position);
      expect(noClearMetrics?.padding).toBe('10px 14px 10px 10px');
      // Keep the flow arrow inside the 10px RTL content inset rather than 52px.
      // The exact inset is border-left + padding-left; WebKit renders the 1.5px
      // default border faithfully (11.5) while Chromium/Firefox snap it to 1px
      // (11), so assert against the engine's own computed inset rather than a
      // hard-coded pixel that assumes one engine's border rounding.
      expect(noClearMetrics!.arrow.left - noClearMetrics!.shell.left).toBeCloseTo(noClearMetrics!.flowInsetLeft, 0);
      expect(noClearMetrics!.arrow.right).toBeLessThan(noClearMetrics!.input.left);
      await withoutClear.locator('.dropdown-arrow-container').click();
      await expect(withoutClear).toHaveAttribute('data-open', 'true');
      await withoutClear.locator('.dropdown-arrow-container').click();
      await expect(withoutClear).not.toHaveAttribute('data-open');

      const withClear = await addSelect(page, {
        id: `issue-rtl-arrow-${position}-with-clear`, mode: 'multi', direction: 'rtl',
        position, clearControl: true, width: 360, selectedValues: ['alpha', 'beta'],
        slottedArrow: true,
      });
      const clearMetrics = await arrowMetrics(withClear);
      expect(clearMetrics?.position).toBe(position);
      expect(clearMetrics?.clear).not.toBeNull();
      expect(clearMetrics!.arrow.left).toBeGreaterThanOrEqual(clearMetrics!.clear!.right);
      expect(clearMetrics!.arrow.left - clearMetrics!.clear!.right).toBeCloseTo(8, 0);
      await withClear.locator('[slot="arrow"]').click();
      await expect(withClear).toHaveAttribute('data-open', 'true');

      const hiddenClear = await addSelect(page, {
        id: `issue-rtl-arrow-${position}-hidden-clear`, mode: 'multi', direction: 'rtl',
        position, clearControl: true, width: 360,
      });
      const hiddenMetrics = await arrowMetrics(hiddenClear);
      expect(hiddenMetrics?.clear).toBeNull();
      expect(hiddenMetrics!.arrow.left - hiddenMetrics!.shell!.left).toBeCloseTo(hiddenMetrics!.flowInsetLeft, 0);
    });
  }

  for (const position of ['static', 'relative'] as const) {
    for (const direction of ['ltr', 'rtl'] as const) {
      for (const layout of ['wrap', 'vertical', 'horizontal'] as const) {
        test(`${direction.toUpperCase()} ${position} arrow stays at the action edge in ${layout} multi-select with one and several chips`, async ({ page }) => {
        for (const selectedValues of [['alpha'], ['alpha', 'beta', 'gamma']]) {
          const host = await addSelect(page, {
            id: `issue-rtl-arrow-${position}-${layout}-${selectedValues.length}`,
            mode: 'multi', direction, position, layout, width: selectedValues.length === 1 ? 220 : 520,
            selectedValues,
          });
          const metrics = await arrowMetrics(host);
          expect(metrics?.position).toBe(position);
          if (direction === 'rtl') {
            // The inline (left/right) RTL action insets are unchanged by layout: 14px right / 10px left.
            // Block padding is pinned to 0 only for horizontal multi-select so chips render fully inside
            // the fixed-height viewport (issue #136); wrap/vertical keep the 10px block inset.
            const [top, right, bottom, left] = metrics!.padding.split(' ');
            expect(right).toBe('14px');
            expect(left).toBe('10px');
            if (layout === 'horizontal') {
              expect(top).toBe('0px');
              expect(bottom).toBe('0px');
            } else {
              expect(top).toBe('10px');
              expect(bottom).toBe('10px');
            }
            expect(metrics!.arrow.left - metrics!.shell.left).toBeCloseTo(metrics!.flowInsetLeft, 0);
            expect(metrics!.arrow.right).toBeLessThan(metrics!.content.left);
          } else {
            expect(metrics!.arrow.left).toBeGreaterThan(metrics!.shell.left + metrics!.shell.width / 2);
            expect(metrics!.content.right).toBeLessThan(metrics!.arrow.left);
          }
          await host.locator('.dropdown-arrow-container').click();
          await expect(host).toHaveAttribute('data-open', 'true');
          await host.locator('.dropdown-arrow-container').click();
          await expect(host).not.toHaveAttribute('data-open');
          await host.evaluate((element) => element.remove());
        }
      });
      }
    }
  }

  test('flow-position spacing follows runtime position changes and honors flow padding overrides', async ({ page }) => {
    const host = await addSelect(page, {
      id: 'issue-rtl-arrow-dynamic-flow', mode: 'multi', direction: 'rtl',
      width: 220, selectedValues: ['alpha'],
    });
    const metrics = () => arrowMetrics(host);
    expect((await metrics())?.position).toBe('absolute');
    expect(Math.abs((await metrics())!.arrow.left - (await metrics())!.shell.left)).toBeLessThanOrEqual(1.5);

    await host.evaluate((element) => element.style.setProperty('--select-arrow-container-position', 'static'));
    await host.evaluate((element) => element.style.setProperty('--select-dropdown-arrow-container-padding', '4px'));
    await expect.poll(async () => (await metrics())?.arrow.left! - (await metrics())?.shell.left!).toBeCloseTo((await metrics())!.flowInsetLeft, 0);
    await host.evaluate((element) => element.style.setProperty('--select-input-padding-rtl-flow', '10px 14px 10px 18px'));
    expect((await metrics())?.padding).toBe('10px 14px 10px 18px');
    expect((await metrics())!.arrow.left - (await metrics())!.shell.left).toBeCloseTo((await metrics())!.flowInsetLeft, 0);

    await host.evaluate((element) => element.style.setProperty('--select-arrow-container-position', 'relative'));
    await expect.poll(async () => (await metrics())?.position).toBe('relative');
    expect((await metrics())!.arrow.left - (await metrics())!.shell.left).toBeCloseTo((await metrics())!.flowInsetLeft, 0);
    await host.evaluate((element) => {
      element.style.removeProperty('--select-arrow-container-position');
      element.style.removeProperty('--select-input-padding-rtl-flow');
    });
    await expect.poll(async () => (await metrics())?.position).toBe('absolute');
    expect(Math.abs((await metrics())!.arrow.left - (await metrics())!.shell.left)).toBeLessThanOrEqual(1.5);

    await host.evaluate((element) => element.style.setProperty('--select-arrow-container-position', 'static'));
    await host.evaluate((element: any) => element.updateConfig({ direction: 'ltr' }));
    await expect(host).toHaveAttribute('data-smilodon-arrow-in-flow');
    expect((await metrics())!.arrow.left).toBeGreaterThan((await metrics())!.shell.left + (await metrics())!.shell.width / 2);
    await host.evaluate((element: any) => element.updateConfig({ direction: 'rtl' }));
    expect((await metrics())?.padding).toBe('10px 14px 10px 10px');
  });

  for (const position of ['static', 'relative'] as const) {
  test(`RTL populated single-select ${position} positioning composes custom arrow, border, padding, clear control, and keyboard interaction`, async ({ page }) => {
    const host = await addSelect(page, {
      id: `issue-rtl-arrow-single-custom-${position}`, mode: 'single', direction: 'rtl',
      position, clearControl: true, width: 360,
      selectedValues: ['alpha'], slottedArrow: true,
    });
    await host.evaluate((element) => {
      element.style.setProperty('--select-input-padding-with-clear-rtl-flow', '10px 14px 10px 18px');
      element.style.setProperty('--select-dropdown-arrow-container-padding', '4px');
      element.style.setProperty('--select-input-border', '3px solid rgb(12, 34, 56)');
    });
    const metrics = await arrowMetrics(host);
    expect(metrics?.position).toBe(position);
    expect(metrics?.padding).toBe('10px 14px 10px 18px');
    expect(metrics?.clear).not.toBeNull();
    expect(metrics!.arrow.left - metrics!.shell.left).toBeCloseTo(55, 0);
    expect(metrics!.arrow.left - metrics!.clear!.right).toBeCloseTo(18, 0);
    const styles = await host.evaluate((element) => {
      const shell = element.shadowRoot!.querySelector<HTMLElement>('.input-container')!;
      const arrow = element.shadowRoot!.querySelector<HTMLElement>('.dropdown-arrow-container')!;
      const slot = arrow.querySelector<HTMLSlotElement>('slot[name="arrow"]')!;
      return {
        border: getComputedStyle(shell).border,
        arrowPadding: getComputedStyle(arrow).padding,
        customArrowAssigned: slot.assignedElements().length === 1,
      };
    });
    expect(styles.border).toMatch(/^3px solid /);
    expect(styles.arrowPadding).toBe('4px');
    expect(styles.customArrowAssigned).toBe(true);

    const input = host.locator('.select-input');
    await input.focus();
    await input.press('ArrowDown');
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await input.press('Escape');
    await expect(host).not.toHaveAttribute('data-open');
    await expect(input).toHaveAttribute('aria-expanded', 'false');
  });
  }

  test('RTL horizontal multi-select keeps the flow arrow outside overflowing selected chips', async ({ page }) => {
    const host = await addSelect(page, {
      id: 'issue-rtl-arrow-horizontal-overflow', mode: 'multi', direction: 'rtl',
      position: 'static', layout: 'horizontal', width: 220,
      selectedValues: ['alpha', 'beta', 'gamma'],
    });
    const layout = await host.evaluate((element) => {
      const content = element.shadowRoot!.querySelector<HTMLElement>('.input-content')!;
      const arrow = element.shadowRoot!.querySelector<HTMLElement>('.dropdown-arrow-container')!;
      const shell = element.shadowRoot!.querySelector<HTMLElement>('.input-container')!;
      return {
        scrollWidth: content.scrollWidth,
        clientWidth: content.clientWidth,
        arrowLeft: arrow.getBoundingClientRect().left,
        shellLeft: shell.getBoundingClientRect().left,
        paddingLeft: getComputedStyle(shell).paddingLeft,
        flowInsetLeft: parseFloat(getComputedStyle(shell).borderLeftWidth) + parseFloat(getComputedStyle(shell).paddingLeft),
      };
    });
    expect(layout.scrollWidth).toBeGreaterThan(layout.clientWidth);
    expect(layout.paddingLeft).toBe('10px');
    expect(layout.arrowLeft - layout.shellLeft).toBeCloseTo(layout.flowInsetLeft, 0);
  });

  test('clear control and horizontal multi-select keep their default action geometry and interactions', async ({ page }) => {
    const host = await addSelect(page, {
      id: 'issue114-horizontal-clear', mode: 'multi', clearControl: true, horizontal: true, width: 240,
    });
    await host.locator('.dropdown-arrow-container').click();
    await host.getByRole('option', { name: 'Alpha' }).click();
    await expect.poll(() => host.evaluate((element: any) => element.getSelectedValues())).toEqual(['alpha']);
    // Multi-select keeps the popup open after a pointer selection so the user
    // can keep picking; the trigger row (arrow + clear control) is measured
    // while the dropdown stays open. Asserting the popup had closed here only
    // held because option presses blurred the input to <body> and the delayed
    // blur-close raced the selection (Issue #143/#169).
    await expect(host).toHaveAttribute('data-open', 'true');
    const arrowRect = await host.locator('.dropdown-arrow-container').boundingBox();
    const clearRect = await host.locator('.clear-control-button').boundingBox();
    expect(arrowRect).not.toBeNull();
    expect(clearRect).not.toBeNull();
    expect(arrowRect!.x + arrowRect!.width).toBeLessThanOrEqual(clearRect!.x + 1.5);
    await host.locator('.clear-control-button').click();
    await expect.poll(() => host.evaluate((element: any) => element.getSelectedValues())).toEqual([]);
    await host.locator('.dropdown-arrow-container').click();
    await expect(host).not.toHaveAttribute('data-open');
  });

  test('a slotted arrow inherits the token and keeps Core arrow click behavior', async ({ page }) => {
    const host = await addSelect(page, { id: 'issue114-slotted', position: 'static', slottedArrow: true });
    await expect(host).toHaveAttribute('data-custom-arrow', 'true');
    await expect.poll(async () => (await arrowMetrics(host))?.position).toBe('static');
    await host.locator('[slot="arrow"]').click();
    await expect(host).toHaveAttribute('data-open', 'true');
  });
});
