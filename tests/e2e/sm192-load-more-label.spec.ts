import { expect, test } from '@playwright/test';

/**
 * SM-192-LOAD-MORE-01 — bounded browser fixture.
 *
 * Verifies the acknowledged Load More label contract against the shipped Core
 * runtime:
 *   1. default label with fetchLimit: 6 and omitted itemsPerLoad -> "Load 3 more"
 *   2. explicit numeric configuration -> "Load N more"
 *   3. explicit non-numeric label -> verbatim
 *   4. terminal page with zero additional matching records
 *   5. existing exhaustion behavior (control removed when hasMore:false)
 *   6. unchanged acknowledged request limit (fetchLimit carried on every request)
 *
 * Documentation-only issue: this fixture asserts the current contract; it does
 * not modify production behavior.
 */

const playgroundUrl = 'http://localhost:5173/vanilla-demo.html';

interface FixtureOptions {
  id: string;
  /** loadMore config forwarded to the element; omit label to exercise the default. */
  loadMore: Record<string, unknown>;
  /** Requested page size used for dataLoading.fetchLimit and infiniteScroll.pageSize. */
  fetchLimit: number;
  /** When true, omit dataLoading.fetchLimit so the request limit falls back to pageSize. */
  omitFetchLimit?: boolean;
}

async function setup(page: import('@playwright/test').Page, options: FixtureOptions) {
  await page.goto(playgroundUrl);
  await page.waitForLoadState('networkidle');
  await page.evaluate(async (opts) => {
    await customElements.whenDefined('enhanced-select');
    const select = document.createElement('enhanced-select') as any;
    select.id = opts.id;
    select.updateConfig({
      searchable: true,
      loadMore: { enabled: true, ...opts.loadMore },
      infiniteScroll: { enabled: true, pageSize: opts.fetchLimit },
      selection: { mode: 'multi', closeOnSelect: false },
    });
    select.setItems(
      Array.from({ length: opts.fetchLimit }, (_, index) => ({
        id: `initial-${index + 1}`,
        value: `initial-${index + 1}`,
        label: `Initial ${index + 1}`,
      })),
    );
    document.body.appendChild(select);
    const options = select.shadowRoot.querySelector('.options-container') as HTMLElement;
    options.style.height = '96px';
    options.style.maxHeight = '96px';
    options.style.overflowY = 'auto';
    select.open();

    (window as any).__sm192Loads = [];
    select.addEventListener('loadMore', (event: CustomEvent) => {
      (window as any).__sm192Loads.push(event.detail.request);
    });
    select._enableAcknowledgedDataLoadingForTest(
      {
        dataLoading: {
          protocol: 'acknowledged',
          searchMode: 'local',
          paginationMode: 'page',
          ...(opts.omitFetchLimit ? {} : { fetchLimit: opts.fetchLimit }),
        },
        infiniteScroll: { pageSize: opts.fetchLimit, initialPage: 1 },
      },
      { hasMore: true },
    );
    await select._setAcknowledgedDataLoadingReadyForTest();
  }, options);
  return page.locator(`#${options.id}`);
}

/**
 * Activate the load-more trigger on the already-resolved trigger element.
 *
 * The acknowledged request starts synchronously from the button's click
 * handler, and that first render replaces the trigger with the busy bucket.
 * A Playwright pointer/keyboard action (`click()` / `press()`) waits for the
 * locator to resolve and stay stable before acting, so on slower engines the
 * render caused by the first pointer event can detach the resolved element
 * mid-action; Playwright then keeps retrying the action against a trigger
 * that has been replaced by the busy state. Resolving the element once and
 * invoking its native click activation is race-free: the button's own click
 * listener still runs the same acknowledged load-more path.
 */
async function activateLoadMore(button: import('@playwright/test').Locator): Promise<void> {
  const handle = await button.elementHandle({ timeout: 5000 });
  if (!handle) throw new Error('load-more trigger was not rendered');
  await handle.evaluate((element) => (element as HTMLElement).click());
  await handle.dispose();
}

/** Force one acknowledged render (the same path the component uses) and read the button label. */
async function readButtonLabel(select: import('@playwright/test').Locator): Promise<string | null> {
  return select.evaluate((element: any) => {
    element._renderOptions();
    const button = element.shadowRoot.querySelector('.load-more-button') as HTMLElement | null;
    return button ? button.textContent : null;
  });
}

test.describe('SM-192 Load More label contract', () => {
  test('1. default label with fetchLimit:6 and omitted itemsPerLoad -> Load 3 more', async ({ page }) => {
    const select = await setup(page, { id: 'sm192-default', loadMore: {}, fetchLimit: 6 });
    expect(await readButtonLabel(select)).toBe('Load 3 more');
  });

  test('2. explicit numeric itemsPerLoad -> Load N more', async ({ page }) => {
    const select = await setup(page, {
      id: 'sm192-numeric',
      loadMore: { itemsPerLoad: 6 },
      fetchLimit: 6,
    });
    expect(await readButtonLabel(select)).toBe('Load 6 more');
  });

  test('3. explicit non-numeric label -> verbatim', async ({ page }) => {
    const select = await setup(page, {
      id: 'sm192-nonnumeric',
      loadMore: { label: 'Load more' },
      fetchLimit: 6,
    });
    expect(await readButtonLabel(select)).toBe('Load more');
  });

  test('explicit label takes precedence over numeric itemsPerLoad', async ({ page }) => {
    const select = await setup(page, {
      id: 'sm192-precedence',
      loadMore: { label: 'Load more', itemsPerLoad: 6 },
      fetchLimit: 6,
    });
    expect(await readButtonLabel(select)).toBe('Load more');
  });

  test('6. load-more request carries dataLoading.fetchLimit regardless of itemsPerLoad', async ({ page }) => {
    // itemsPerLoad deliberately differs from fetchLimit to prove independence.
    const select = await setup(page, {
      id: 'sm192-request-limit',
      loadMore: { itemsPerLoad: 2, label: 'Load more' },
      fetchLimit: 6,
    });
    expect(await readButtonLabel(select)).toBe('Load more');

    await activateLoadMore(select.locator('.load-more-button'));

    const loads = () => page.evaluate(() => (window as any).__sm192Loads);
    await expect.poll(async () => (await loads()).length).toBe(1);
    const request = (await loads())[0];
    expect(request.kind).toBe('loadMore');
    expect(request.fetchLimit).toBe(6);
    expect(request.position).toMatchObject({ mode: 'page', page: 2 });
  });

  test('fallback: omitted dataLoading.fetchLimit falls back to infiniteScroll.pageSize', async ({ page }) => {
    const select = await setup(page, {
      id: 'sm192-fallback',
      loadMore: {},
      fetchLimit: 6,
      omitFetchLimit: true,
    });
    expect(await readButtonLabel(select)).toBe('Load 3 more');

    await activateLoadMore(select.locator('.load-more-button'));
    const loads = () => page.evaluate(() => (window as any).__sm192Loads);
    await expect.poll(async () => (await loads()).length).toBe(1);
    expect((await loads())[0].fetchLimit).toBe(6);
  });

  test('4+5. terminal page with zero additional matches exhausts and removes the control', async ({ page }) => {
    const select = await setup(page, { id: 'sm192-terminal', loadMore: { label: 'Load more' }, fetchLimit: 6 });
    expect(await readButtonLabel(select)).toBe('Load more');

    await activateLoadMore(select.locator('.load-more-button'));

    const loads = () => page.evaluate(() => (window as any).__sm192Loads);
    await expect.poll(async () => (await loads()).length).toBe(1);
    const request = (await loads())[0];

    // Terminal completion adds NO new matching records and marks exhausted.
    const completion = await select.evaluate(async (element: any, req) => {
      return element._completeDataRequestForTest({
        requestId: req.requestId,
        queryGeneration: req.queryGeneration,
        status: 'exhausted',
        items: [],
        hasMore: false,
      });
    }, request);
    expect(completion).toBe('accepted');

    const snapshot = await select.evaluate((element: any) => {
      element.open();
      return {
        ...element._dataRequestCoordinator.getSnapshot(),
        hasButton: Boolean(element.shadowRoot.querySelector('.load-more-button')),
        selectedCount: element.getSelectedValues().length,
      };
    });
    expect(snapshot.hasMore).toBe(false);
    expect(snapshot.status).toBe('exhausted');
    // Existing exhaustion contract: no further continuation control is offered.
    expect(snapshot.hasButton).toBe(false);
    // No additional selectable results were produced and none auto-selected.
    expect(snapshot.selectedCount).toBe(0);
  });

  test('documented public config (updateConfig + startDataLoading) yields the non-numeric label and fetchLimit:6 request', async ({ page }) => {
    await page.goto(playgroundUrl);
    await page.waitForLoadState('networkidle');
    const evidence = await page.evaluate(async () => {
      await customElements.whenDefined('enhanced-select');
      const select = document.createElement('enhanced-select') as any;
      select.id = 'sm192-public';
      // The README example verbatim (loadMore.label: 'Load more').
      select.updateConfig({
        dataLoading: {
          protocol: 'acknowledged',
          searchMode: 'remote',
          paginationMode: 'page',
          fetchLimit: 6,
        },
        infiniteScroll: { enabled: true, pageSize: 6 },
        loadMore: { enabled: true, label: 'Load more' },
        searchable: false,
      });
      document.body.appendChild(select);

      const searches: any[] = [];
      const loads: any[] = [];
      const projections: any[] = [];
      select.addEventListener('search', (event: CustomEvent) => searches.push(event.detail.request));
      select.addEventListener('loadMore', (event: CustomEvent) => loads.push(event.detail.request));
      select.addEventListener('dataProjection', (event: CustomEvent) => projections.push(event.detail));

      const settle = async (generation: number) => {
        const started = Date.now();
        while (Date.now() - started < 10000) {
          if (projections.some((p) => p.status === 'complete' && p.queryGeneration === generation)) return true;
          await new Promise((resolve) => setTimeout(resolve, 16));
        }
        return false;
      };

      select.startDataLoading();
      // The acknowledged remote load opens with an initial browse request.
      const started = Date.now();
      while (searches.length === 0 && Date.now() - started < 10000) {
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
      const first = searches[0];
      const firstGen = first.queryGeneration;
      const firstResult = select.completeDataRequest({
        requestId: first.requestId,
        queryGeneration: first.queryGeneration,
        status: 'succeeded',
        items: Array.from({ length: 6 }, (_, i) => ({ value: `p1-${i + 1}`, label: `Page1 ${i + 1}` })),
        hasMore: true,
      });
      await settle(firstGen);

      select.open();
      const button = select.shadowRoot.querySelector('.load-more-button') as HTMLButtonElement | null;
      const label = button ? button.textContent : null;

      button?.click();
      const loadStarted = Date.now();
      while (loads.length === 0 && Date.now() - loadStarted < 10000) {
        await new Promise((resolve) => setTimeout(resolve, 16));
      }
      const load = loads[0];

      return {
        initialRequest: { kind: first.kind, fetchLimit: first.fetchLimit },
        firstResult,
        label,
        loadMoreRequest: load && { kind: load.kind, fetchLimit: load.fetchLimit, page: (load.position && load.position.page) ?? null },
      };
    });

    expect(evidence.initialRequest.fetchLimit).toBe(6);
    expect(evidence.firstResult).toBe('accepted');
    expect(evidence.label).toBe('Load more');
    expect(evidence.loadMoreRequest).toMatchObject({ kind: 'loadMore', fetchLimit: 6, page: 2 });
  });
});
