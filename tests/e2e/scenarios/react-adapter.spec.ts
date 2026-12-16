import { expect, test } from '@playwright/test';

const fixtureUrl = 'http://localhost:5173/react-certification.html';

// The acknowledged manual load-more control is replaced by the busy bucket in the same
// synchronous render pass that sets `isBusy` in response to its activation. Playwright's
// locator.click()/focus() re-resolve the locator and wait for actionability across that
// replacement, so under load (notably WebKit) they can race the detach and retry against a
// vanished button. Resolve the element once and dispatch the activation inside one evaluate
// so the event is delivered to the element the test actually observed. Wait until the
// previous completion's busy-bucket min-display hold has finished first: when that hold
// expires the deferred hide callback re-renders the options and recreates the button, and
// a handle resolved before that rebuild would be detached by the time it is clicked.
async function activateLoadMoreByClick(
  button: import('@playwright/test').Locator,
  page: import('@playwright/test').Page,
): Promise<void> {
  await expect(page.locator('enhanced-select').locator('.busy-bucket')).toHaveCount(0);
  const handle = await button.elementHandle({ timeout: 5000 });
  if (!handle) throw new Error('load-more button handle is unavailable');
  try {
    await handle.evaluate((element) => {
      if (!(element instanceof HTMLElement)) throw new Error('load-more trigger is not an HTMLElement');
      element.click();
    });
  } finally {
    await handle.dispose();
  }
}

// Keyboard activation of the manual load-more control. The component rebuilds the options
// view (and therefore recreates the `.load-more-button` node) on a *deferred* render that
// fires once the configured busy-bucket `minDisplayTime` hold elapses after a request
// completes (`BusyPresentationOwner.sync` schedules the hide timer, whose callback calls
// `_renderOptions`). If focus+Enter lands while that render is about to swap the button,
// the focused node is detached and the real Enter is delivered to whatever now holds focus
// (the search input), toggling an option instead of requesting a page. Wait first until no
// busy bucket is rendered (the min-display hold has completed and its rebuild render has
// run), then focus and press Enter only after confirming the button actually owns focus in
// the shadow tree. Every attempt still uses a real (trusted) Enter key — synthetic
// KeyboardEvents do not activate a native button.
async function activateLoadMoreByKeyboard(
  button: import('@playwright/test').Locator,
  page: import('@playwright/test').Page,
  loadMoreCount: () => Promise<number>,
  expectedCount: number,
): Promise<void> {
  const deadline = Date.now() + 5000;
  for (;;) {
    // The busy bucket is only rendered while `_busyPresentation.visible`; it is removed by
    // the deferred rebuild render, so its absence means that render has already happened.
    await expect(page.locator('enhanced-select').locator('.busy-bucket')).toHaveCount(0);
    const handle = await button.elementHandle({ timeout: 5000 });
    if (!handle) throw new Error('load-more button handle is unavailable');
    try {
      const focused = await handle.evaluate((element) => {
        if (!(element instanceof HTMLElement)) throw new Error('load-more trigger is not an HTMLElement');
        element.focus();
        const root = element.getRootNode();
        return root instanceof ShadowRoot ? root.activeElement === element : document.activeElement === element;
      });
      if (focused) {
        // Only press Enter when the button itself owns focus; otherwise the key would go
        // to the search input and toggle the active option.
        await page.keyboard.press('Enter');
      }
    } finally {
      await handle.dispose();
    }
    if ((await loadMoreCount()) >= expectedCount) return;
    if (Date.now() > deadline) {
      throw new Error(`keyboard activation of the load-more trigger did not request page ${expectedCount}`);
    }
    // Give the component a frame to process the key before re-checking.
    await page.waitForTimeout(20);
  }
}

async function waitForReactReady(page: import('@playwright/test').Page) {
  const params = new URL(page.url()).searchParams;
  if (params.get('scenario') === 'issue-121-tooltip') {
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.host()?.isConnected ?? false))
      .toBe(true);
    return;
  }
  await expect.poll(() => page.evaluate(() => {
    return window.__smilodonReactCertification?.state()?.connected ?? false;
  })).toBe(true);
  if (params.get('scenario') !== 'issue-82-active-class'
    && params.get('scenario') !== 'issue-119-custom-arrow'
    && params.get('scenario') !== 'issue-121-tooltip'
    && params.get('protocol') !== 'legacy') {
    await expect.poll(async () => (await readEvents(page)).some((event) => event.type === 'search'))
      .toBe(true);
  }
}

async function readEvents(page: import('@playwright/test').Page) {
  return page.evaluate(() => window.__smilodonReactCertification?.events ?? []);
}

test.describe('React adapter browser certification @react-adapter', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(fixtureUrl);
    await waitForReactReady(page);
  });

  test('Issue #121: controlled selected-label tooltip survives unrelated React rerenders @react-adapter', async ({ page }) => {
    await page.goto(`${fixtureUrl}?scenario=issue-121-tooltip`);
    await waitForReactReady(page);
    const host = page.locator('enhanced-select.react-certification-select');
    const input = host.locator('[part="input"]');
    const popup = host.locator('[role="tooltip"]');
    await expect(page.locator('#controlled-value')).toHaveText('issue121-long');
    await input.hover();
    await expect(popup).toBeVisible();
    await expect(popup).toHaveText('International Pharmaceutical Distribution Company — Central Branch');

    await page.evaluate(() => window.__smilodonReactCertification?.update({ placeholder: 'Updated by React' }));

    await expect(page.locator('#controlled-value')).toHaveText('issue121-long');
    await expect(input).toHaveValue('International Pharmaceutical Distribution Company — Central Branch');
    await expect(popup).toBeVisible();
    await expect(popup).toHaveText('International Pharmaceutical Distribution Company — Central Branch');
    expect(await page.evaluate(() => window.__smilodonReactCertification?.selectedValues())).toEqual(['issue121-long']);
  });

  test('Issue #119: nested custom arrow clicks toggle once and report one callback per transition', async ({ page }) => {
    await page.goto(`${fixtureUrl}?scenario=issue-119-custom-arrow`);
    await waitForReactReady(page);
    await page.evaluate(() => window.__smilodonReactCertification?.clearEvents());

    const host = page.locator('enhanced-select');
    const icon = host.locator('[slot="arrow"] [data-testid="issue119-custom-chevron"]');
    const path = icon.locator('path');
    await expect(icon).toBeAttached();
    await expect(host).toHaveAttribute('data-custom-arrow', 'true');
    await expect(host).not.toHaveAttribute('data-open');

    await path.click();
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'open').length)
      .toBe(1);
    expect((await readEvents(page)).filter((event) => event.type === 'close')).toHaveLength(0);

    await path.click();
    await expect(host).not.toHaveAttribute('data-open');
    await expect.poll(async () => (await readEvents(page)).filter((event) =>
      event.type === 'open' || event.type === 'close').map((event) => event.type))
      .toEqual(['open', 'close']);
    await page.waitForTimeout(200);
    await expect(host).not.toHaveAttribute('data-open');
    expect((await readEvents(page)).filter((event) =>
      event.type === 'open' || event.type === 'close').map((event) => event.type))
      .toEqual(['open', 'close']);

    await path.click();
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect.poll(async () => (await readEvents(page)).filter((event) =>
      event.type === 'open' || event.type === 'close').map((event) => event.type))
      .toEqual(['open', 'close', 'open']);
    expect((await readEvents(page)).filter((event) => event.type === 'change')).toHaveLength(0);
    await expect(page.locator('#controlled-value')).toHaveText('apple');
  });

  test('SM-ARROW-REOPEN-01: pointer selection then arrowIcon reopen stays open with one onOpen and no extra onChange', async ({ page }) => {
    await page.goto(`${fixtureUrl}?scenario=issue-119-custom-arrow`);
    await waitForReactReady(page);

    // Resolve the acknowledged remote page for an empty query so the real
    // fixture options become selectable through the pointer path. The
    // issue-119 fixture is intentionally excluded from waitForReactReady's
    // search-event gate, so poll for the request before reading it.
    const readRequest = () => page.evaluate(() =>
      window.__smilodonReactCertification!.events
        .filter((event) => event.type === 'searchEvent')
        .map((event) => (event.detail as { request?: { requestId: string; queryGeneration: number } }).request)
        .filter((request): request is { requestId: string; queryGeneration: number } => Boolean(request))
        .at(-1) ?? null);
    await expect.poll(readRequest).not.toBeNull();
    const request = await readRequest();
    expect(request).toBeTruthy();
    await page.evaluate((req) => window.__smilodonReactCertification!.complete({
      requestId: req!.requestId,
      queryGeneration: req!.queryGeneration,
      status: 'succeeded',
      items: [
        { value: 'apple', label: 'Apple' },
        { value: 'banana', label: 'Banana' },
        { value: 'cherry', label: 'Cherry' },
      ],
      hasMore: true,
      nextCursor: 'arrow-reopen-cursor',
    }), request).then((result) => expect(result).toBe('accepted'));

    const host = page.locator('enhanced-select');
    const input = host.locator('input');
    const path = host.locator('[slot="arrow"] svg path');
    await page.evaluate(() => window.__smilodonReactCertification!.clearEvents());

    // Genuine pointer selection (never setSelectedValues) through the real option.
    await input.click();
    await expect(host.locator('select-option', { hasText: 'Banana' })).toBeVisible();
    await host.locator('select-option', { hasText: 'Banana' }).click();
    await expect(page.locator('#controlled-value')).toHaveText('banana');
    await expect.poll(() => host.getAttribute('data-open')).toBeNull();
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'change').length).toBe(1);
    expect((await readEvents(page)).filter((event) => event.type === 'open')).toHaveLength(1);
    expect((await readEvents(page)).filter((event) => event.type === 'close')).toHaveLength(1);

    // Arrow reopen — observe stability across the blur-close/settlement window
    // in-page so the synchronous open activation is not missed.
    await page.evaluate(() => {
      const el = document.querySelector('enhanced-select')!;
      const shadow = el.shadowRoot!;
      const input2 = shadow.querySelector('input')!;
      const dropdown = shadow.querySelector('.select-dropdown') as HTMLElement;
      const state = () => `${el.getAttribute('data-open') === 'true'}/${input2.getAttribute('aria-expanded') === 'true'}/${getComputedStyle(dropdown).display !== 'none'}`;
      (window as any).__smReactObs = { transitions: [] as string[], done: false };
      const onClick = async () => {
        el.removeEventListener('click', onClick, true);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const start = performance.now();
        let last = '';
        while (performance.now() - start < 500) {
          const key = state();
          if (key !== last) { (window as any).__smReactObs.transitions.push(key); last = key; }
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        (window as any).__smReactObs.done = true;
      };
      el.addEventListener('click', onClick, true);
    });
    await path.click();
    await page.waitForFunction(() => (window as any).__smReactObs?.done === true, undefined, { timeout: 5000 });
    const transitions = await page.evaluate(() => (window as any).__smReactObs.transitions as string[]);
    expect(transitions).toEqual(['true/true/true']);

    // Exactly one onOpen for the activation, no additional onClose/onChange.
    expect((await readEvents(page)).filter((event) => event.type === 'open')).toHaveLength(2);
    expect((await readEvents(page)).filter((event) => event.type === 'close')).toHaveLength(1);
    expect((await readEvents(page)).filter((event) => event.type === 'change')).toHaveLength(1);
    await expect(page.locator('#controlled-value')).toHaveText('banana');
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(await page.evaluate(() => window.__smilodonReactCertification?.selectedValues())).toEqual(['banana']);
  });

  test('renders through the React package with controlled value, callback mapping, and className', async ({ page }) => {
    const host = page.locator('enhanced-select.react-certification-select');
    await expect(host).toHaveAttribute('class', 'react-certification-select');
    await expect(page.locator('#controlled-value')).toHaveText('apple');

    const initialRequest = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    const accepted = await page.evaluate((request) => window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: 'succeeded',
      items: [{ value: 'apple', label: 'Apple' }, { value: 'banana', label: 'Banana' }, { value: 'cherry', label: 'Cherry' }],
      hasMore: true,
      nextCursor: 'selection-cursor',
    }), initialRequest);
    expect(accepted).toBe('accepted');

    await host.locator('input').click();
    await host.locator('select-option').nth(1).click();
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'change').length)
      .toBe(1);
    const change = (await readEvents(page)).find((event) => event.type === 'change');
    expect(change?.value).toBe('banana');
    await expect(page.locator('#controlled-value')).toHaveText('banana');
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.selectedValues()))
      .toEqual(['banana']);
  });

  test('Issue #120: forwards independent content and arrow padding tokens through the React host @react-adapter', async ({ page }) => {
    const host = page.locator('enhanced-select.react-certification-select');
    await host.evaluate((element) => {
      element.style.setProperty('--select-input-content-padding', '3px 7px');
      element.style.setProperty('--select-dropdown-arrow-container-padding', '2px 5px');
    });
    const result = await host.evaluate((element) => {
      const root = element.shadowRoot!;
      const content = getComputedStyle(root.querySelector('.input-content')!);
      const arrow = getComputedStyle(root.querySelector('.dropdown-arrow-container')!);
      return {
        content: [content.paddingTop, content.paddingRight, content.paddingBottom, content.paddingLeft],
        arrow: [arrow.paddingTop, arrow.paddingRight, arrow.paddingBottom, arrow.paddingLeft],
      };
    });
    expect(result).toEqual({
      content: ['3px', '7px', '3px', '7px'],
      arrow: ['2px', '5px', '2px', '5px'],
    });
  });

  test('keeps stale custom active classes off pointer reopening and restores active identity on programmatic and keyboard-origin reopening (Issue #82)', async ({ page }) => {
    await page.goto(`${fixtureUrl}?scenario=issue-82-active-class`);
    await waitForReactReady(page);

    const host = page.locator('enhanced-select');
    const dana = host.locator('[data-index="1"]');
    const tehran = host.locator('[data-index="3"]');
    await host.evaluate((element) => {
      const style = document.createElement('style');
      style.textContent = `
        .option { background-color: rgb(240, 240, 240) !important; }
        .option.issue82-active { background-color: rgb(20, 180, 60) !important; }
      `;
      element.shadowRoot?.append(style);
    });

    const input = host.locator('input');
    // (A) Dana becomes active through keyboard navigation and receives the custom active class.
    await input.click();
    await input.press('ArrowDown');
    await input.press('ArrowDown');
    await expect(dana).toHaveClass(/issue82-active/);
    await expect.poll(() => dana.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(20, 180, 60)');

    // (B) Selecting Tehran Darou by pointer updates selected identity; single-select closes.
    await tehran.click();
    await expect(host).not.toHaveAttribute('data-open');
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.selectedValues()))
      .toEqual(['tehran']);

    // (C) Pointer reopening preserves Tehran's selected state WITHOUT synthesizing active identity.
    await input.click();
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect(tehran).toHaveAttribute('aria-selected', 'true');
    await expect(tehran).not.toHaveClass(/issue82-active/);
    expect(await host.locator('[data-sm-state~="active"]').count()).toBe(0);
    expect(await host.locator('[data-sm-state~="selected"]').count()).toBe(1);
    await expect.poll(() => tehran.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(240, 240, 240)');
    // (C2) Pointer reopening leaves no stale accessibility reference: without an active option
    //      aria-activedescendant must be absent (a vanished visual class alone is insufficient).
    await expect(input).not.toHaveAttribute('aria-activedescendant');

    // (D) Dana retains no stale active styling (issue #82 guarantee).
    await expect(dana).toHaveAttribute('aria-selected', 'false');
    await expect(dana).not.toHaveClass(/(?:^|\s)(?:active|sm-active|smilodon-option--active|issue82-active)(?:\s|$)/);
    await expect.poll(async () =>
      (await dana.getAttribute('data-sm-state'))?.split(/\s+/).includes('active') ?? false,
    ).toBe(false);
    await expect.poll(() => dana.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(240, 240, 240)');

    // (E) No option receives an invalid synthetic active class after pointer reopen.
    expect(await host.locator('.issue82-active').count()).toBe(0);

    // (H) Navigation alone does not mutate selection: the first ArrowDown after pointer
    //     reopen establishes a legitimate active option without changing the selection.
    await input.press('ArrowDown');
    expect(await host.locator('[data-sm-state~="active"]').count()).toBe(1);
    await expect(host.locator('[data-sm-state~="active"]')).toHaveAttribute('data-index', '0');
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.selectedValues()))
      .toEqual(['tehran']);

    // (F) PROGRAMMATIC reopening: the adapter's public open() API restores the selected option as
    //     the active target. This exercises the programmatic origin only — it is NOT a keyboard
    //     opening and is labelled accordingly.
    await input.press('Escape');
    await expect(host).not.toHaveAttribute('data-open');
    await page.evaluate(() => window.__smilodonReactCertification?.open());
    await expect(host).toHaveAttribute('data-open', 'true');
    await expect(tehran).toHaveClass(/issue82-active/);
    await expect.poll(() => tehran.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(20, 180, 60)');
    expect(await host.locator('[data-sm-state~="active"]').count()).toBe(1);
    await expect(host.locator('[data-sm-state~="active"]')).toHaveAttribute('data-index', '3');
    // (G) aria-activedescendant resolves to the actual active option (programmatic reopening).
    await expect.poll(async () => {
      const activeDescendant = await input.getAttribute('aria-activedescendant');
      if (!activeDescendant) return null;
      return host.locator(`#${activeDescendant}`).getAttribute('data-index');
    }).toBe('3');
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.selectedValues()))
      .toEqual(['tehran']);
    // Dana remains inactive throughout.
    await expect(dana).not.toHaveClass(/issue82-active/);

    // (K) GENUINE KEYBOARD-ORIGIN reopening: close to a focused, closed popup and reopen using
    //     only real keyboard input (ArrowDown on the focused closed input). This exercises the
    //     keyboard-origin open path — NOT the programmatic open() API, which (F) covers separately.
    await input.press('Escape');
    await expect(host).not.toHaveAttribute('data-open');
    await expect(input).toBeFocused();
    await expect(input).not.toHaveAttribute('aria-activedescendant');
    // A real keyboard transition, not a programmatic substitution.
    await input.press('ArrowDown');
    await expect(host).toHaveAttribute('data-open', 'true');
    // Selection identity is unchanged by keyboard-origin reopening.
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.selectedValues()))
      .toEqual(['tehran']);
    await expect(tehran).toHaveAttribute('aria-selected', 'true');
    // Exactly one option is active, and it is the selected option (index 3).
    expect(await host.locator('[data-sm-state~="active"]').count()).toBe(1);
    await expect(host.locator('[data-sm-state~="active"]')).toHaveAttribute('data-index', '3');
    // Tehran — and only Tehran — receives the custom active class.
    await expect(tehran).toHaveClass(/issue82-active/);
    expect(await host.locator('.issue82-active').count()).toBe(1);
    await expect.poll(() => tehran.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(20, 180, 60)');
    // Dana stays inactive under keyboard-origin reopening.
    await expect(dana).not.toHaveClass(/issue82-active/);
    await expect(dana).not.toHaveAttribute('data-sm-state', /(?:^|\s)active(?:\s|$)/);
    await expect.poll(() => dana.evaluate((element) => getComputedStyle(element).backgroundColor))
      .toBe('rgb(240, 240, 240)');
    // aria-activedescendant resolves to Tehran (index 3) via genuine keyboard origin.
    await expect.poll(async () => {
      const activeDescendant = await input.getAttribute('aria-activedescendant');
      if (!activeDescendant) return null;
      return host.locator(`#${activeDescendant}`).getAttribute('data-index');
    }).toBe('3');
  });

  test('preserves legacy callback arguments without acknowledged request metadata', async ({ page }) => {
    await page.goto(`${fixtureUrl}?protocol=legacy`);
    await waitForReactReady(page);
    await page.evaluate(() => window.__smilodonReactCertification?.clearEvents());
    await page.locator('enhanced-select input').fill('Ban');

    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'search').length)
      .toBe(1);
    const event = (await readEvents(page)).find((entry) => entry.type === 'search');
    expect(event?.searchQuery).toBe('Ban');
    expect(event?.count).toBe(1);
    expect(event?.request).toBeNull();
    expect(event?.results).toHaveLength(1);
  });

  test('opens exactly one initial request in React Strict Mode', async ({ page }) => {
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'search').length)
      .toBe(1);
    await page.waitForTimeout(150);
    const requests = (await readEvents(page)).filter((event) => event.type === 'search');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.request).toMatchObject({
      kind: 'search',
      query: '',
      position: { mode: 'cursor', ordinal: 1 },
      fetchLimit: 3,
    });
    const events = await readEvents(page);
    const eventNotificationIndex = events.findIndex((event) => event.type === 'searchEvent');
    const reactCallbackIndex = events.findIndex((event) => event.type === 'search');
    expect(eventNotificationIndex).toBeGreaterThanOrEqual(0);
    expect(eventNotificationIndex).toBeLessThan(reactCallbackIndex);
    expect((events[eventNotificationIndex]?.detail as { request?: unknown }).request)
      .toEqual(requests[0]?.request);
  });

  test('dispatches the exact empty remote query when search is cleared', async ({ page }) => {
    const initialRequest = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    await page.evaluate(() => window.__smilodonReactCertification?.dispatchSearch('pear'));
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'search').length)
      .toBe(2);
    await page.evaluate(() => window.__smilodonReactCertification?.dispatchSearch(''));
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'search').length)
      .toBe(3);

    const requests = (await readEvents(page))
      .filter((event) => event.type === 'search')
      .map((event) => event.request as { requestId: string; queryGeneration: number; query: string });
    expect(requests.map((request) => request.query)).toEqual(['', 'pear', '']);
    expect(new Set(requests.map((request) => request.requestId)).size).toBe(3);
    expect(requests[2]?.queryGeneration).toBeGreaterThan(initialRequest.queryGeneration);
  });

  test('rejects invalid config atomically and suppresses duplicate pending search intents', async ({ page }) => {
    await page.goto(`${fixtureUrl}?uncontrolled=1`);
    await waitForReactReady(page);
    const firstRequest = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
    };
    expect(firstRequest?.requestId).toBeTruthy();

    await page.evaluate(() => {
      const api = window.__smilodonReactCertification!;
      api.dispatchSearch('pear');
      api.dispatchSearch('pear');
    });
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'search').length)
      .toBe(2);

    await page.evaluate(() => window.__smilodonReactCertification?.update({
      config: {
        placeholder: 'Unrelated update retained',
        dataLoading: { protocol: 'acknowledged', searchMode: 'invalid' } as never,
      },
    }));
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'configError').length)
      .toBe(1);
    await expect(page.locator('enhanced-select input')).toHaveAttribute('placeholder', 'Unrelated update retained');

    await page.evaluate(() => window.__smilodonReactCertification?.update({
      config: {
        placeholder: 'Repeated invalid update retained',
        dataLoading: { protocol: 'acknowledged', searchMode: 'invalid' } as never,
      },
    }));
    await expect(page.locator('enhanced-select input')).toHaveAttribute('placeholder', 'Repeated invalid update retained');
    expect((await readEvents(page)).filter((event) => event.type === 'configError')).toHaveLength(1);

    await page.evaluate(() => window.__smilodonReactCertification?.update({
      config: {
        placeholder: 'Changed invalid update retained',
        dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 0 } as never,
      },
    }));
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'configError').length)
      .toBe(2);
    await page.evaluate(() => window.__smilodonReactCertification?.update({
      config: {
        placeholder: 'Repeated changed-invalid update retained',
        dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 0 } as never,
      },
    }));
    await expect(page.locator('enhanced-select input')).toHaveAttribute('placeholder', 'Repeated changed-invalid update retained');
    expect((await readEvents(page)).filter((event) => event.type === 'configError')).toHaveLength(2);

    const state = await page.evaluate(() => window.__smilodonReactCertification?.state());
    const searches = (await readEvents(page)).filter((event) => event.type === 'search');
    expect(searches).toHaveLength(2);
    expect(state?.activeRequest?.requestId).toBe((searches[1]?.request as { requestId: string }).requestId);
  });

  test('rejects stale completion and projects a valid completion once with its original identity', async ({ page }) => {
    const initialRequest = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    await page.evaluate(() => window.__smilodonReactCertification?.dispatchSearch('pear'));
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'search').length)
      .toBe(2);
    const currentRequest = (await readEvents(page)).filter((event) => event.type === 'search')[1]?.request as {
      requestId: string;
      queryGeneration: number;
    };

    const staleResult = await page.evaluate((request) => window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: 'exhausted',
      items: [{ value: 'old', label: 'Old result' }],
      hasMore: false,
    }), initialRequest);
    expect(staleResult).toBe('stale');

    const accepted = await page.evaluate((request) => window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: 'exhausted',
      items: [{ value: 'pear', label: 'Pear' }],
      hasMore: false,
    }), currentRequest);
    expect(accepted).toBe('accepted');
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'projection').length)
      .toBe(1);
    const projection = (await readEvents(page)).find((event) => event.type === 'projection')?.detail as {
      requestId: string;
      queryGeneration: number;
      status: string;
    };
    expect(projection).toMatchObject({
      requestId: currentRequest.requestId,
      queryGeneration: currentRequest.queryGeneration,
      status: 'complete',
    });
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.state()?.busy))
      .toBe(false);
  });

  test('forwards cursor pagination and observes exhaustion without consuming a duplicate position', async ({ page }) => {
    const searchRequest = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    const firstCompletion = await page.evaluate((request) => window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: 'succeeded',
      items: [{ value: 'apple', label: 'Apple' }, { value: 'banana', label: 'Banana' }],
      hasMore: true,
      nextCursor: 'cursor-1',
    }), searchRequest);
    expect(firstCompletion).toBe('accepted');
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'projection').length)
      .toBe(1);

    await page.evaluate(() => window.__smilodonReactCertification?.open());
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'loadMore').length)
      .toBe(1);
    const loadRequest = (await readEvents(page)).find((event) => event.type === 'loadMore')?.request as {
      requestId: string;
      queryGeneration: number;
      fetchLimit: number;
      position: { mode: string; cursor?: string; ordinal: number };
    };
    expect(loadRequest).toBeTruthy();
    expect(loadRequest).toMatchObject({
      fetchLimit: 3,
      position: { mode: 'cursor', cursor: 'cursor-1', ordinal: 2 },
    });
    const notifications = await readEvents(page);
    const loadMoreEvent = notifications.find((event) => event.type === 'loadMoreEvent')?.detail as {
      request?: unknown;
    };
    expect(loadMoreEvent.request).toEqual(loadRequest);
    expect(notifications.findIndex((event) => event.type === 'loadMoreEvent'))
      .toBeLessThan(notifications.findIndex((event) => event.type === 'loadMore'));

    const exhausted = await page.evaluate((request) => window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: 'exhausted',
      items: [{ value: 'cherry', label: 'Cherry' }],
      hasMore: false,
    }), loadRequest);
    expect(exhausted).toBe('accepted');
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.state()?.status))
      .toBe('exhausted');
    expect(await page.evaluate(() => window.__smilodonReactCertification?.state()?.hasMore)).toBe(false);
  });

  test('projects React busy slots through Shadow DOM and retains them during a large load-more projection', async ({ page }) => {
    await page.goto(`${fixtureUrl}?scenario=busy-bucket&busy-mode=replace`);
    await waitForReactReady(page);

    const initialRequest = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    expect(await page.evaluate((request) => window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: 'succeeded',
      items: [
        { value: 'apple', label: 'Apple' },
        { value: 'banana', label: 'Banana' },
        { value: 'cherry', label: 'Cherry' },
      ],
      hasMore: true,
      nextCursor: 'cursor-one',
    }), initialRequest)).toBe('accepted');
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.state()?.busy))
      .toBe(false);

    await page.evaluate(() => window.__smilodonReactCertification?.open());
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'loadMore').length)
      .toBe(1);
    const loadRequest = (await readEvents(page)).find((event) => event.type === 'loadMore')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    const host = page.locator('enhanced-select');
    const listbox = host.locator('[role="listbox"]');
    const bucket = host.locator('.busy-bucket');
    await expect(bucket).toBeVisible();
    await expect(listbox).toHaveAttribute('aria-busy', 'true');
    await expect(bucket).toHaveClass(/busy-bucket--replace/);
    await expect(bucket.locator('[part="loading-icon"]')).toBeHidden();
    await expect(bucket.locator('[part="loading-message"]')).toBeHidden();
    await expect(host.locator('[slot="loading-content"]')).toContainText('Loading another page');
    expect(await host.locator('[slot="loading-icon"]').count()).toBe(1);
    expect(await host.locator('[slot="loading-content"]').count()).toBe(1);

    // The busy bucket outlives the logical request by the configured
    // `busyBucket.minDisplayTime` hold (1000 ms, counted from the load-more
    // dispatch). The second page's projection is fast, so DOM assertions made
    // one Playwright round trip at a time after `complete()` race the hold's
    // expiry: under CI load each locator poll took 30–100 ms and the deferred
    // hide render removed the bucket between two assertions. Instead, record
    // the presentation state once per animation frame in-page while the hold
    // resolves, then assert on the recorded frames: every frame that still
    // shows the bucket must show it in its retained replace-mode shape, and at
    // least one frame must show the acknowledged state (rows projected,
    // `aria-busy` cleared, bucket still mounted).
    type Frame = {
      bucket: boolean;
      ariaBusy: string | null;
      optionCount: number;
      replaceClass: boolean;
      loadingContentText: string;
      loadingIconSlotted: boolean;
      spinnerHidden: boolean;
      loadingMessageVisible: boolean;
      contentHidden: boolean;
    };
    const nextPage = Array.from({ length: 360 }, (_, index) => ({
      value: `page-two-${index}`,
      label: `Page two option ${index}`,
    }));
    const frames: Frame[] = await page.evaluate(async ({ request, items }) => {
      const selection = document.querySelector('enhanced-select') as HTMLElement;
      const shadow = selection.shadowRoot!;
      const read = (): Frame => {
        const listboxEl = shadow.querySelector('[role="listbox"]');
        const bucketEl = shadow.querySelector('.busy-bucket');
        const contentSlot = bucketEl?.querySelector('slot[name="loading-content"]') as HTMLSlotElement | null;
        const iconSlot = bucketEl?.querySelector('slot[name="loading-icon"]') as HTMLSlotElement | null;
        const spinner = bucketEl?.querySelector('.busy-icon [part="loading-spinner"]') as HTMLElement | null;
        const message = (bucketEl?.querySelector('.busy-message') ?? null) as HTMLElement | null;
        const content = (bucketEl?.querySelector('.busy-content') ?? null) as HTMLElement | null;
        return {
          bucket: bucketEl !== null,
          ariaBusy: listboxEl?.getAttribute('aria-busy') ?? null,
          optionCount: shadow.querySelectorAll('[part="option"]').length,
          replaceClass: Boolean(bucketEl?.classList.contains('busy-bucket--replace')),
          // The custom `loadingContent` is assigned to the busy-content slot
          // from the host's light DOM.
          loadingContentText: (contentSlot?.assignedNodes({ flatten: true }) ?? [])
            .map((node) => node.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim(),
          loadingIconSlotted: (iconSlot?.assignedNodes({ flatten: true }) ?? []).length > 0,
          spinnerHidden: !spinner?.getClientRects().length,
          loadingMessageVisible: Boolean(message?.getClientRects().length),
          contentHidden: !content || content.hasAttribute('hidden'),
        };
      };
      const accepted = window.__smilodonReactCertification!.complete({
        requestId: request.requestId,
        queryGeneration: request.queryGeneration,
        status: 'exhausted',
        items,
        hasMore: false,
      });
      if (accepted !== 'accepted') return [];
      const recorded: Frame[] = [read()];
      const startedAt = performance.now();
      await new Promise<void>((resolve) => {
        const tick = () => {
          try {
            const frame = read();
            recorded.push(frame);
            // Settled: the hold expired, the bucket is gone and the projected
            // rows are present.
            if (!frame.bucket && frame.optionCount > 300) { resolve(); return; }
            if (performance.now() - startedAt > 6000) { resolve(); return; }
          } catch {
            // A read racing a DOM detach should not fail the run; the frame
            // loop settles on the timeout and the assertions below report the
            // last recorded state.
            resolve();
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      return recorded;
    }, { request: loadRequest, items: nextPage });

    // The projection was acknowledged: all rows landed while `aria-busy` was
    // cleared and the bucket was still mounted for the remainder of the hold.
    const acknowledged = frames.find((frame) => frame.bucket && frame.ariaBusy === null);
    expect(acknowledged).toBeDefined();
    expect(acknowledged!.optionCount).toBeGreaterThan(300);
    expect(acknowledged!.replaceClass).toBe(true);
    expect(acknowledged!.loadingContentText).toContain('Loading another page');
    expect(acknowledged!.contentHidden).toBe(false);
    expect(acknowledged!.spinnerHidden).toBe(true);
    // Replace mode paints the icon and fallback message rows away with CSS
    // rather than toggling `hidden`; neither row has a layout box.
    expect(acknowledged!.loadingMessageVisible).toBe(false);
    expect(acknowledged!.loadingIconSlotted).toBe(true);

    // Every frame that still showed the bucket did so in the retained
    // replace-mode presentation.
    const withBucket = frames.filter((frame) => frame.bucket);
    expect(withBucket.length).toBeGreaterThan(0);
    expect(withBucket.some((frame) => frame.ariaBusy === 'true')).toBe(true);
    for (const frame of withBucket) {
      expect(frame.replaceClass).toBe(true);
      expect(frame.loadingContentText).toContain('Loading another page');
      expect(frame.contentHidden).toBe(false);
      expect(frame.spinnerHidden).toBe(true);
      expect(frame.loadingMessageVisible).toBe(false);
    }

    // And the deferred hide finally removed the bucket while keeping the rows.
    const finalFrame = frames[frames.length - 1];
    expect(finalFrame.bucket).toBe(false);
    expect(finalFrame.optionCount).toBeGreaterThan(300);

    // Re-assert the live end state after the hold has elapsed.
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.state()?.busy))
      .toBe(false);
    await expect.poll(async () => host.locator('[part="option"]').count()).toBeGreaterThan(300);
    await expect(listbox).not.toHaveAttribute('aria-busy', 'true');
    await expect(bucket).toHaveCount(0, { timeout: 2000 });
  });

  test('removes the icon row from layout when spinner and custom icon are absent', async ({ page }) => {
    await page.goto(`${fixtureUrl}?scenario=busy-bucket&busy-icon=none`);
    await waitForReactReady(page);

    const host = page.locator('enhanced-select');
    const bucket = host.locator('.busy-bucket');
    await host.evaluate((element) => {
      const select = element as HTMLElement & {
        _state: { isSearching: boolean };
        _setBusy(busy: boolean): void;
        setItems(items: Array<{ value: string; label: string }>): void;
      };
      select._state.isSearching = false;
      select.setItems([{ value: 'apple', label: 'Apple' }]);
    });
    await page.evaluate(() => window.__smilodonReactCertification?.open());
    await host.evaluate((element) => {
      const select = element as HTMLElement & { _setBusy(busy: boolean): void };
      select._setBusy(true);
    });
    const icon = bucket.locator('.busy-icon');
    await expect(bucket).toBeVisible();
    await expect(bucket.locator('[part="loading-spinner"]')).toHaveCount(0);
    await expect(host.locator('[slot="loading-icon"]')).toHaveCount(0);
    await expect(icon).toBeHidden();

    const iconBox = await icon.boundingBox();
    expect(iconBox).toBeNull();
    await expect(bucket.locator('[part="loading-message"]')).toBeVisible();
  });

  test('composes external loading, consumer aria-busy, and core busy independently', async ({ page }) => {
    const host = page.locator('enhanced-select');
    const listbox = host.locator('[role="listbox"]');
    const request = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };

    await page.evaluate(() => window.__smilodonReactCertification?.update({ loading: true, consumerBusy: false }));
    await expect(host).toHaveAttribute('aria-busy', 'true');
    await expect(listbox).toHaveAttribute('aria-busy', 'true');

    const accepted = await page.evaluate((activeRequest) => window.__smilodonReactCertification?.complete({
      requestId: activeRequest.requestId,
      queryGeneration: activeRequest.queryGeneration,
      status: 'exhausted',
      items: [],
      hasMore: false,
    }), request);
    expect(accepted).toBe('accepted');
    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.state()?.busy))
      .toBe(false);
    await expect(listbox).toHaveAttribute('aria-busy', 'true');

    await page.evaluate(() => window.__smilodonReactCertification?.update({ loading: false, consumerBusy: true }));
    await expect(host).toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => window.__smilodonReactCertification?.update({ consumerBusy: false }));
    await expect(host).toHaveAttribute('aria-busy', 'false');
    await expect(listbox).not.toHaveAttribute('aria-busy', 'true');
  });

  test('keeps selected identity across a hybrid result that omits the selected item', async ({ page }) => {
    await page.goto(`${fixtureUrl}?mode=hybrid`);
    await waitForReactReady(page);
    const request = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    await page.evaluate((activeRequest) => window.__smilodonReactCertification?.complete({
      requestId: activeRequest.requestId,
      queryGeneration: activeRequest.queryGeneration,
      status: 'exhausted',
      items: [{ value: 'banana', label: 'Banana' }],
      hasMore: false,
    }), request);

    await expect.poll(() => page.evaluate(() => window.__smilodonReactCertification?.selectedValues()))
      .toEqual(['apple']);
  });

  test('preserves keyboard focus semantics and detaches listeners across React unmount/remount', async ({ page }) => {
    const host = page.locator('enhanced-select');
    const input = host.locator('input');
    const initialRequest = (await readEvents(page)).find((event) => event.type === 'search')?.request as {
      requestId: string;
      queryGeneration: number;
    };
    await page.evaluate((request) => window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: 'succeeded',
      items: [{ value: 'apple', label: 'Apple' }, { value: 'banana', label: 'Banana' }, { value: 'cherry', label: 'Cherry' }],
      hasMore: true,
      nextCursor: 'keyboard-cursor',
    }), initialRequest);
    await input.click();
    await input.focus();
    await input.press('ArrowDown');
    const activeDescendant = await input.getAttribute('aria-activedescendant');
    expect(activeDescendant).toBeTruthy();
    await expect(host.locator(`#${activeDescendant}`)).toBeVisible();

    const detachedHost = await page.evaluateHandle(() => window.__smilodonReactCertification?.host());
    await page.evaluate(() => window.__smilodonReactCertification?.unmount());
    await page.evaluate((handle) => {
      const hostElement = handle as HTMLElement | null;
      hostElement?.dispatchEvent(new CustomEvent('search', {
        detail: { query: 'after-unmount', results: [], count: 0 },
      }));
    }, detachedHost);
    expect((await readEvents(page)).filter((event) => event.type === 'search')).toHaveLength(1);

    await page.evaluate(() => window.__smilodonReactCertification?.remount());
    await waitForReactReady(page);
    await expect.poll(async () => (await readEvents(page)).filter((event) => event.type === 'search').length)
      .toBe(2);
    await page.waitForTimeout(150);
    expect((await readEvents(page)).filter((event) => event.type === 'search')).toHaveLength(2);
  });
});

test('keeps acknowledged pages and latest-chip scroll through fresh equivalent React props @react-adapter', async ({ page }) => {
  await page.addInitScript(() => {
    window.IntersectionObserver = class implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = '0px';
      readonly thresholds: readonly number[] = [];
      observe(_target: Element): void {}
      unobserve(_target: Element): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] { return []; }
    };
  });
  await page.goto(`${fixtureUrl}?scenario=issue-107`);
  await waitForReactReady(page);
  const host = page.locator('enhanced-select');
  const events = async () => readEvents(page);
  const requestFrom = async (type: string, occurrence: number) => {
    const event = (await events()).filter((entry) => entry.type === type)[occurrence];
    return event?.request as { requestId: string; queryGeneration: number };
  };
  const complete = async (
    request: { requestId: string; queryGeneration: number },
    items: Array<{ value: string; label: string; metadata: { ordinal: number } }>,
  ) => page.evaluate(({ request, items }) => window.__smilodonReactCertification?.complete({
    requestId: request.requestId,
    queryGeneration: request.queryGeneration,
    status: 'succeeded',
    items,
    hasMore: true,
  }), { request, items });
  const waitForProjection = async (count: number) => {
    await expect.poll(async () => (await events()).filter((event) => event.type === 'projection').length)
      .toBe(count);
  };

  const firstPage = Array.from({ length: 6 }, (_, index) => ({
    value: `issue107-${index + 1}`,
    label: `Issue 107 option ${index + 1}`,
    metadata: { ordinal: index + 1 },
  }));
  const firstRequest = await requestFrom('search', 0);
  expect(await complete(firstRequest, firstPage)).toBe('accepted');
  await waitForProjection(1);
  await page.evaluate(() => window.__smilodonReactCertification?.open());

  const cumulative = [...firstPage];
  for (let pageNumber = 2; pageNumber <= 3; pageNumber += 1) {
    await activateLoadMoreByClick(host.locator('.load-more-button'), page);
    await expect.poll(async () => (await events()).filter((event) => event.type === 'loadMore').length)
      .toBe(pageNumber - 1);
    const pageRequest = await requestFrom('loadMore', pageNumber - 2);
    const nextPage = Array.from({ length: 6 }, (_, index) => {
      const ordinal = (pageNumber - 1) * 6 + index + 1;
      return {
        value: `issue107-${ordinal}`,
        label: `Issue 107 option ${ordinal}`,
        metadata: { ordinal },
      };
    });
    cumulative.push(...nextPage);
    expect(await complete(pageRequest, cumulative)).toBe('accepted');
    await waitForProjection(pageNumber);
  }

  await expect.poll(() => host.evaluate((element: any) => element.loadedItems.length)).toBe(18);
  await page.locator('#issue107-rerender').click();
  await expect.poll(() => host.evaluate((element: any) => element.loadedItems.length)).toBe(18);
  await expect(host.locator('select-option')).toHaveCount(18);

  await page.evaluate(() => window.__smilodonReactCertification?.open());
  await host.evaluate((element: any) => {
    const latestOption = element.shadowRoot?.querySelector('[data-value="issue107-18"]') as HTMLElement | null;
    if (!latestOption) throw new Error('The third-page option is not rendered');
    latestOption.click();
  });
  await expect(page.locator('#issue107-selected')).toHaveText('issue107-18');
  await expect.poll(() => host.evaluate((element: any) => {
    const viewport = element._inputContent as HTMLElement;
    const chip = viewport.querySelectorAll<HTMLElement>('.selection-badge').item(0);
    if (!chip) return false;
    const viewportBounds = viewport.getBoundingClientRect();
    const chipBounds = chip.getBoundingClientRect();
    return chipBounds.left >= viewportBounds.left - 1 && chipBounds.right <= viewportBounds.right + 1;
  })).toBe(true);
  await expect.poll(() => host.evaluate((element: any) => element.loadedItems.length)).toBe(18);
  expect(await page.evaluate(() => window.__smilodonReactCertification?.state()?.nextEligiblePosition))
    .toEqual({ mode: 'page', page: 4 });
});

test('keeps later-page custom React content through controlled selection and equivalent source rerenders @react-adapter', async ({ page }) => {
  // This test drives every page through the manual load-more control (`completeDataRequest`
  // per page), so the automatic sentinel must not request a page on its own. With acknowledged
  // page mode + infiniteScroll the 6-row first page fills most of the dropdown, so the sentinel
  // enters the scroller viewport as soon as the dropdown opens and the contract (§Sentinel
  // rearm: "A successful record-bearing page may use the normal sentinel policy to fill the
  // viewport") legitimately auto-triggers a loadMore request that replaces the button with the
  // busy bucket. Stub the observer as a no-op (same pattern as the issue-107 test above) so the
  // button is the only trigger; every functional assertion below stays unchanged.
  await page.addInitScript(() => {
    window.IntersectionObserver = class implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = '0px';
      readonly thresholds: readonly number[] = [];
      observe(_target: Element): void {}
      unobserve(_target: Element): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] { return []; }
    };
  });
  await page.goto(`${fixtureUrl}?scenario=issue-112`);
  await waitForReactReady(page);
  const host = page.locator('enhanced-select');
  const events = async () => readEvents(page);
  const requestFrom = async (type: string, occurrence: number) => {
    const event = (await events()).filter((entry) => entry.type === type)[occurrence];
    return event?.request as { requestId: string; queryGeneration: number };
  };
  const cumulative = Array.from({ length: 6 }, (_, index) => ({
    value: `issue112-${index + 1}`,
    label: `Issue 112 option ${index + 1}`,
  }));
  const completePage = async (
    request: { requestId: string; queryGeneration: number },
    items: Array<{ value: string; label: string }>,
    finalPage: boolean,
  ) => page.evaluate(({ request, items, finalPage }) => {
    const completion = finalPage
      ? { status: 'exhausted' as const, hasMore: false as const }
      : { status: 'succeeded' as const, hasMore: true as const };
    return window.__smilodonReactCertification?.complete({
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      ...completion,
      items,
    });
  }, { request, items, finalPage });
  const waitForRenderedItems = async (count: number) => {
    await expect(host.locator('[role="option"]')).toHaveCount(count);
    for (let index = 1; index <= count; index += 1) {
      await expect(host.locator(`[data-testid="issue112-custom-issue112-${index}"]`))
        .toHaveText(`Custom Issue 112 option ${index}`);
    }
  };

  const firstRequest = await requestFrom('search', 0);
  expect(await completePage(firstRequest, cumulative, false)).toBe('accepted');
  await expect.poll(async () => (await events()).filter((event) => event.type === 'projection').length)
    .toBe(1);
  await page.evaluate(() => window.__smilodonReactCertification?.open());
  await waitForRenderedItems(6);

  for (let pageNumber = 2; pageNumber <= 3; pageNumber += 1) {
    const loadMore = host.locator('.load-more-button');
    // The load-more trigger is appended only once the acknowledged projection
    // settles (`(!isBusy) && hasMore`). The options above can render a frame
    // before busy clears — especially under CI load — so wait for the trigger
    // itself to exist before focusing it instead of assuming it is already
    // present. This is the actual precondition for `.focus()`.
    await expect(loadMore).toBeAttached();
    await activateLoadMoreByKeyboard(
      loadMore,
      page,
      async () => (await events()).filter((event) => event.type === 'loadMore').length,
      pageNumber - 1,
    );
    await expect.poll(async () => (await events()).filter((event) => event.type === 'loadMore').length)
      .toBe(pageNumber - 1);
    const request = await requestFrom('loadMore', pageNumber - 2);
    const nextPage = Array.from({ length: 6 }, (_, index) => {
      const ordinal = (pageNumber - 1) * 6 + index + 1;
      return {
        value: `issue112-${ordinal}`,
        label: `Issue 112 option ${ordinal}`,
      };
    });
    cumulative.push(...nextPage);
    expect(await completePage(request, cumulative, pageNumber === 3)).toBe('accepted');
    await expect.poll(async () => (await events()).filter((event) => event.type === 'projection').length)
      .toBe(pageNumber);
    await page.evaluate(() => window.__smilodonReactCertification?.open());
    await waitForRenderedItems(pageNumber * 6);
  }

  // The final page's acknowledged completion starts a busy-bucket min-display hold
  // (`busyBucket.minDisplayTime`, 200 ms by default). When that hold elapses the deferred
  // hide callback re-renders the options and recreates every option row. A pointer click
  // dispatched while that rebuild is in flight lands on a row that is detached before the
  // click event is delivered, so the selection proposal is silently lost (and the
  // controlled assertion below sees only the original selection). Wait for the busy
  // presentation to finish tearing down before clicking the next option.
  await expect(host.locator('.busy-bucket')).toHaveCount(0);
  await page.evaluate(() => window.__smilodonReactCertification?.open());
  await host.locator('[data-value="issue112-8"]').click();
  await expect(page.locator('#issue112-selected')).toHaveText('issue112-1,issue112-8');
  await expect(host.locator('[data-value="issue112-1"][aria-selected="true"]')).toBeAttached();
  await expect(host.locator('[data-value="issue112-8"][aria-selected="true"]')).toBeAttached();
  await waitForRenderedItems(18);

  await page.locator('#issue112-rerender').click();
  await expect(page.locator('#issue112-selected')).toHaveText('issue112-1,issue112-8');
  await waitForRenderedItems(18);
});
