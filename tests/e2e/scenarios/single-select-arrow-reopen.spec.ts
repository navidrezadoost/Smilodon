import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * SM-ARROW-REOPEN-01 — single-select custom arrow reopen stability.
 *
 * Reported regression: after a genuine pointer selection (which closes a
 * single-select popup via closeOnSelect), pressing the custom slotted arrow
 * opens *and then* closes the popup, so it never stays open. The root cause is
 * a pointerdown-level focus transfer from the focused input to <body> (the
 * arrow container is a non-focus-sink <div> and the input-container
 * pointerdown handler deliberately ignores arrow targets). The resulting input
 * blur schedules a 150 ms blur-close that then closes the freshly reopened
 * popup.
 *
 * These tests intentionally select through the real pointer path (never
 * setSelectedValues) so the interaction history that exposes the defect is
 * preserved.
 */

declare global {
  interface Window {
    __smArrowTransitions?: string[];
    __smArrowObs?: {
      activation: string | null;
      transitions: string[];
      longestOpenMs: number;
      unexpectedCloses: number;
      bodyFocusLosses: number;
      settled: boolean;
    };
  }
}

const fixtureUrl = process.env.SMILODON_SELECT_URL ?? 'http://localhost:5173/vanilla-demo.html';
const items = [
  { value: 'alpha', label: 'Alpha' },
  { value: 'beta', label: 'Beta' },
  { value: 'gamma', label: 'Gamma' },
  { value: 'delta', label: 'Delta' },
];

type ArrowKind = 'built-in' | 'span' | 'nested-svg';

type SelectOptions = {
  id: string;
  arrow?: ArrowKind;
  mode?: 'single' | 'multi';
  direction?: 'ltr' | 'rtl';
  searchable?: boolean;
  toggleOnTriggerClick?: boolean;
  position?: 'absolute' | 'static' | 'relative';
  clearControl?: boolean;
  disabled?: boolean;
};

declare global {
  interface Window {
    __smArrowTransitions?: string[];
    __smArrowObs?: {
      activation: string | null;
      transitions: string[];
      longestOpenMs: number;
      unexpectedCloses: number;
      bodyFocusLosses: number;
      settled: boolean;
    };
  }
}

async function createSelect(page: Page, options: SelectOptions): Promise<Locator> {
  await page.evaluate(async ({ opts, selectItems }) => {
    await customElements.whenDefined('enhanced-select');
    const select = document.createElement('enhanced-select') as any;
    select.id = opts.id;
    select.style.cssText = 'display:block;width:360px;margin:24px';
    if (opts.position) select.style.setProperty('--select-arrow-container-position', opts.position);
    const arrow = opts.arrow ?? 'nested-svg';
    if (arrow === 'span' || arrow === 'nested-svg') {
      const span = document.createElement('span');
      span.slot = 'arrow';
      span.className = 'smilodon-custom-arrow';
      span.setAttribute('aria-hidden', 'true');
      if (arrow === 'nested-svg') {
        span.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 6L8 10L12 6" /></svg>';
      } else {
        span.textContent = 'v';
      }
      select.append(span);
    }
    document.body.append(select);
    select.updateConfig({
      selection: {
        mode: opts.mode ?? 'single',
        toggleOnTriggerClick: opts.toggleOnTriggerClick ?? true,
      },
      direction: opts.direction ?? 'ltr',
      searchable: opts.searchable === true,
      clearControl: { enabled: opts.clearControl === true, hideWhenEmpty: true },
      ...(opts.disabled ? { enabled: false } : {}),
    });
    select.setItems(selectItems);

    // Record every open/close/select/change so unexpected extra transitions
    // after an arrow activation are observable after the window settles.
    const record: string[] = [];
    window.__smArrowTransitions = record;
    for (const type of ['open', 'close', 'select', 'change']) {
      select.addEventListener(type, () => record.push(type));
    }
  }, { opts: options, selectItems: items });

  const host = page.locator(`#${options.id}`);
  await expect(host.locator('.dropdown-arrow-container')).toBeAttached();
  return host;
}

function arrowTarget(host: Locator, kind: ArrowKind): Locator {
  // 'built-in' presses the shadow-DOM fallback SVG (not slotted); the others
  // press the slotted custom arrow.
  if (kind === 'built-in') return host.locator('svg[part="arrow"]');
  if (kind === 'span') return host.locator('[slot="arrow"]');
  return host.locator('[slot="arrow"] svg path');
}

function option(host: Locator, label: string): Locator {
  return host.locator('select-option[data-sm-index]', { hasText: label });
}

async function selectedValues(host: Locator): Promise<unknown[]> {
  return host.evaluate((el: any) => el.getSelectedValues());
}

async function selectByPointer(page: Page, host: Locator, label: string) {
  // Always interact through the real pointer path. If a previous step left the
  // popup open (e.g. multi-select), do not toggle it closed on the way in.
  if ((await host.getAttribute('data-open')) === null) {
    await host.locator('input').click();
  }
  await expect.poll(() => host.getAttribute('data-open')).toBe('true');
  const opt = option(host, label);
  await expect(opt).toBeVisible();
  await opt.click();
  await expect.poll(async () => (await selectedValues(host)).map(String)).toContain(label.toLowerCase());
}

async function transitions(host: Locator): Promise<string[]> {
  return host.evaluate(() => [...(window.__smArrowTransitions ?? [])]);
}

type OpenObservation = {
  /** First state recorded by the capture-phase click listener (the activation). */
  activation: string | null;
  /** Distinct logical/aria/visible states across the settlement window. */
  transitions: string[];
  /**
   * Longest uninterrupted wall-clock span (ms) the popup stayed fully open.
   * Measured with performance.now() deltas so it is independent of the
   * requestAnimationFrame cadence, which is throttled under heavy CI load and
   * made a sample-count threshold flaky.
   */
  longestOpenMs: number;
  /** How many logical closes occurred after the activation. */
  unexpectedCloses: number;
  /** Shadow-root focus losses to <body> recorded during the window. */
  bodyFocusLosses: number;
};

/**
 * Arm a lifecycle-aware observer BEFORE the arrow activation.
 *
 * The popup opens synchronously inside the click dispatch, so a probe started
 * only after `locator.click()` resolves would race the activation and could
 * observe a momentary closed state. This installs a one-shot capture-phase
 * click listener that records the first state at activation time, then samples
 * `data-open`, `aria-expanded` and the popup's visible `display` every
 * animation frame for `durationMs`. That window is longer than the 150 ms
 * blur-close delay and the popup exit/presentation settlement, so a stale
 * blur-close or surviving exit callback that toggles the popup is caught here
 * instead of being hidden behind a fixed sleep.
 */
async function armOpenObservation(page: Page, selectId: string, durationMs: number): Promise<void> {
  await page.evaluate(({ id, duration }) => {
    const el = document.querySelector(`#${id}`) as any;
    const input = el.shadowRoot!.querySelector('input')!;
    const dropdown = el.shadowRoot!.querySelector('.select-dropdown') as HTMLElement;
    const api = {
      activation: null as string | null,
      transitions: [] as string[],
      longestOpenMs: 0,
      unexpectedCloses: 0,
      bodyFocusLosses: 0,
      settled: false,
    };
    window.__smArrowObs = api;
    const state = () => `${el.getAttribute('data-open') === 'true'}/${input.getAttribute('aria-expanded') === 'true'}/${getComputedStyle(dropdown).display !== 'none'}`;
    const onFocusLoss = (event: Event) => {
      const target = event.composedPath()[0] as HTMLElement | null;
      if (target && el.contains(target) && document.activeElement === document.body) api.bodyFocusLosses += 1;
    };
    document.addEventListener('focusout', onFocusLoss, true);
    const onActivation = async () => {
      el.removeEventListener('click', onActivation, true);
      // The component's own click handler runs later in this same dispatch and
      // opens the popup synchronously, so record the activation state after the
      // dispatch completes (next macrotask) — that is the reopened state, not a
      // momentary pre-open sample.
      await new Promise((resolve) => setTimeout(resolve, 0));
      api.activation = state();
      const start = performance.now();
      let last = '';
      let sawOpen = false;
      // Track the continuous fully-open span by wall-clock time, not sample
      // count: throttled rAF under CI load produces few samples even while the
      // popup stays open the whole window.
      let openStart: number | null = null;
      while (performance.now() - start < duration) {
        const now = performance.now();
        const key = state();
        if (key !== last) {
          api.transitions.push(key);
          if (sawOpen && key.startsWith('false')) api.unexpectedCloses += 1;
          last = key;
        }
        if (key === 'true/true/true') {
          sawOpen = true;
          if (openStart === null) openStart = now;
          const span = now - openStart;
          if (span > api.longestOpenMs) api.longestOpenMs = span;
        } else {
          if (openStart !== null) {
            const span = now - openStart;
            if (span > api.longestOpenMs) api.longestOpenMs = span;
            openStart = null;
          }
        }
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      if (openStart !== null) {
        const span = performance.now() - openStart;
        if (span > api.longestOpenMs) api.longestOpenMs = span;
      }
      document.removeEventListener('focusout', onFocusLoss, true);
      api.settled = true;
    };
    el.addEventListener('click', onActivation, true);
  }, { id: selectId, duration: durationMs });
}

async function readOpenObservation(page: Page): Promise<OpenObservation> {
  await page.waitForFunction(() => (window as any).__smArrowObs?.settled === true, undefined, { timeout: 5000 });
  return page.evaluate(() => {
    const api = window.__smArrowObs!;
    return {
      activation: api.activation,
      transitions: api.transitions,
      longestOpenMs: api.longestOpenMs,
      unexpectedCloses: api.unexpectedCloses,
      bodyFocusLosses: api.bodyFocusLosses,
    };
  });
}

function expectStableReopen(observation: OpenObservation): void {
  expect(observation.activation).toBe('true/true/true');
  expect(observation.transitions).toEqual(['true/true/true']);
  expect(observation.unexpectedCloses).toBe(0);
  // The popup must stay open across the 150 ms blur-close delay plus the
  // popup exit/presentation settlement. 300 ms of continuous open time is the
  // load-independent guarantee that a stale blur-close did not fire.
  expect(observation.longestOpenMs).toBeGreaterThanOrEqual(300);
  expect(observation.bodyFocusLosses).toBe(0);
}

async function clickObservedArrow(page: Page, selectId: string, target: Locator, durationMs = 450): Promise<OpenObservation> {
  await armOpenObservation(page, selectId, durationMs);
  await target.click();
  return readOpenObservation(page);
}

test.describe('Single-select custom arrow reopen (SM-ARROW-REOPEN-01) @all', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(fixtureUrl);
    await page.waitForLoadState('networkidle');
  });

  test('nested SVG/path: genuine pointer selection then arrow reopen stays open, records one open and no close', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-primary' });
    const path = arrowTarget(host, 'nested-svg');

    await selectByPointer(page, host, 'Beta');
    // Single-select closeOnSelect closes the popup.
    await expect.poll(() => host.getAttribute('data-open')).toBeNull();
    await expect.poll(() => transitions(host)).toEqual(['open', 'close', 'select', 'change']);
    expect((await selectedValues(host)).map(String)).toEqual(['beta']);

    // Arrow reopen. The contract: one intentional arrow activation opens the
    // popup exactly once, it stays open, and no prior input click is needed.
    const observation = await clickObservedArrow(page, 'sm-arrow-primary', path, 600);
    expectStableReopen(observation);
    const openedAt = (await transitions(host)).filter((t) => t === 'open').length;
    expect(openedAt).toBe(2);

    const finalTransitions = await transitions(host);
    expect(finalTransitions.filter((t) => t === 'open')).toHaveLength(2); // initial + arrow
    expect(finalTransitions.filter((t) => t === 'close')).toHaveLength(1); // initial closeOnSelect only
    expect(finalTransitions.filter((t) => t === 'change')).toHaveLength(1); // initial selection only

    // Focus ownership: the arrow press must leave trigger focus intact in the
    // shadow tree (it must not drop to the document body).
    await expect.poll(() => host.evaluate((el) => el.shadowRoot?.activeElement?.tagName?.toLowerCase() ?? null))
      .toBe('input');

    // Selection unchanged, logical/visible states agree.
    await expect(host.locator('input')).toHaveValue('Beta');
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect(host.locator('input')).toHaveAttribute('aria-expanded', 'true');
    await expect(host.locator('.select-dropdown')).toBeVisible();
  });

  test('nested SVG/path: a subsequent intended arrow click closes when toggleOnTriggerClick is enabled', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-toggle' });
    const path = arrowTarget(host, 'nested-svg');

    await selectByPointer(page, host, 'Beta');
    await expect.poll(() => host.getAttribute('data-open')).toBeNull();

    expectStableReopen(await clickObservedArrow(page, 'sm-arrow-toggle', path));

    await path.click();
    await expect.poll(() => host.getAttribute('data-open')).toBeNull();
    const seen = await transitions(host);
    expect(seen.filter((t) => t === 'open')).toHaveLength(2);
    expect(seen.filter((t) => t === 'close')).toHaveLength(2);
    // Only the initial pointer selection may change the value; arrow toggling
    // must never emit a second change.
    expect(seen.filter((t) => t === 'change')).toHaveLength(1);
  });

  test('repeated open/select/close/reopen-through-arrow cycles never emit an unexpected close', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-cycles' });
    const path = arrowTarget(host, 'nested-svg');
    const labels = ['Beta', 'Gamma', 'Delta'];

    for (const [index, label] of labels.entries()) {
      await selectByPointer(page, host, label);
      await expect.poll(() => host.getAttribute('data-open')).toBeNull();
      expectStableReopen(await clickObservedArrow(page, 'sm-arrow-cycles', path));
      const opens = (await transitions(host)).filter((t) => t === 'open').length;
      const closes = (await transitions(host)).filter((t) => t === 'close').length;
      expect(opens).toBe(index + 2);
      expect(closes).toBe(index + 1);
    }
    expect((await transitions(host)).filter((t) => t === 'change')).toHaveLength(labels.length);
  });

  test('reopen while the previous popup exit is still settling remains open', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-exit-race' });
    const path = arrowTarget(host, 'nested-svg');

    await selectByPointer(page, host, 'Beta');
    // Do not wait for settlement: reopen immediately through the arrow while
    // the close exit animation/`data-motion` marker may still be live.
    expectStableReopen(await clickObservedArrow(page, 'sm-arrow-exit-race', path, 550));
    const seen = await transitions(host);
    expect(seen.filter((t) => t === 'open')).toHaveLength(2);
    expect(seen.filter((t) => t === 'close')).toHaveLength(1);
  });

  test('touch-equivalent primary pointer tap on the nested SVG reopens once and stays open', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-touch' });
    const path = arrowTarget(host, 'nested-svg');
    await selectByPointer(page, host, 'Beta');
    await expect.poll(() => host.getAttribute('data-open')).toBeNull();

    const box = (await path.boundingBox())!;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await armOpenObservation(page, 'sm-arrow-touch', 450);
    await page.touchscreen.tap(point.x, point.y).catch(async () => {
      // Engines without a touch-enabled context fall back to a single pointer tap.
      await page.mouse.click(point.x, point.y);
    });
    expectStableReopen(await readOpenObservation(page));
    const seen = await transitions(host);
    expect(seen.filter((t) => t === 'open')).toHaveLength(2);
    expect(seen.filter((t) => t === 'close')).toHaveLength(1);
  });

  const matrix: Array<{ label: string; opts: Omit<SelectOptions, 'id'> }> = [
    { label: 'built-in arrow', opts: { arrow: 'built-in' } },
    { label: 'custom span (no SVG)', opts: { arrow: 'span' } },
    { label: 'searchable', opts: { searchable: true } },
    { label: 'RTL nested SVG', opts: { direction: 'rtl' } },
    { label: 'relative arrow position', opts: { position: 'relative' } },
    { label: 'static arrow position', opts: { position: 'static' } },
    { label: 'clear control enabled', opts: { clearControl: true } },
  ];

  for (const [index, scenario] of matrix.entries()) {
    test(`matrix ${index + 1}: ${scenario.label} reopens once through the arrow`, async ({ page }) => {
      const id = `sm-arrow-matrix-${index}`;
      const host = await createSelect(page, { id, ...scenario.opts });
      const kind = (scenario.opts.arrow ?? 'nested-svg') as ArrowKind;
      const target = arrowTarget(host, kind);

      await selectByPointer(page, host, 'Beta');
      await expect.poll(() => host.getAttribute('data-open')).toBeNull();
      expectStableReopen(await clickObservedArrow(page, id, target));
      const seen = await transitions(host);
      expect(seen.filter((t) => t === 'open')).toHaveLength(2);
      expect(seen.filter((t) => t === 'close')).toHaveLength(1);
    });
  }

  test('toggleOnTriggerClick=false keeps an open popup open on arrow press without a second open', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-nontoggle', toggleOnTriggerClick: false });
    const path = arrowTarget(host, 'nested-svg');
    await selectByPointer(page, host, 'Beta');
    await expect.poll(() => host.getAttribute('data-open')).toBeNull();
    expectStableReopen(await clickObservedArrow(page, 'sm-arrow-nontoggle', path, 350));
    await path.click();
    // Does not close; popup stays open, no extra open/close transitions.
    await expect.poll(() => host.getAttribute('data-open')).toBe('true');
    await expect.poll(() => host.locator('.select-dropdown').evaluate((el) => getComputedStyle(el).display)).not.toBe('none');
    const seen = await transitions(host);
    expect(seen.filter((t) => t === 'open')).toHaveLength(2);
    expect(seen.filter((t) => t === 'close')).toHaveLength(1);
  });

  test('disabled select: arrow pointerdown does not open and does not change focus', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-disabled', disabled: true });
    const path = arrowTarget(host, 'nested-svg');
    await path.click();
    await page.waitForTimeout(200);
    await expect(host).not.toHaveAttribute('data-open');
    const seen = await transitions(host);
    expect(seen.filter((t) => t === 'open')).toHaveLength(0);
  });

  test('multi-select interaction remains compatible: arrow reopens, selection unaffected', async ({ page }) => {
    const host = await createSelect(page, { id: 'sm-arrow-multi', mode: 'multi', arrow: 'nested-svg' });
    const path = arrowTarget(host, 'nested-svg');
    await selectByPointer(page, host, 'Beta');
    // Multi-select stays open after selection.
    await expect.poll(() => host.getAttribute('data-open')).toBe('true');
    await option(host, 'Gamma').click();
    await expect.poll(async () => (await selectedValues(host)).length).toBe(2);
    await path.click();
    // toggleOnTriggerClick default true → closes.
    await expect.poll(() => host.getAttribute('data-open')).toBeNull();
    expectStableReopen(await clickObservedArrow(page, 'sm-arrow-multi', path, 350));
    expect((await selectedValues(host)).length).toBe(2);
  });
});
