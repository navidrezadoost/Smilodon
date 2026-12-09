import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

/**
 * Issue #191 — Acknowledged local-page search contract (patched build; regression
 * applies to `@smilodon/core@1.25.1` and earlier).
 *
 * Reproduces the reported consumer scenario against the *real published build*
 * (Core UMD) through the real public element API:
 *
 *   dataLoading: { protocol: 'acknowledged', searchMode: 'local',
 *                  paginationMode: 'page', fetchLimit: 6 }
 *
 * KEY CONTRACT FACTS established from source + real-build evidence:
 *
 *  1. In acknowledged LOCAL mode a search issues NO coordinator request.
 *     `onSearch` fires as a notification-only callback whose `request` argument
 *     is `undefined`; typing only advances the coordinator query generation via
 *     `DataRequestCoordinator.setQuery` and never re-fetches data.
 *
 *  2. A `succeeded`/`exhausted` completion REPLACES `snapshot.items` with the
 *     returned records (this is the accepted-dataset contract for every
 *     completed request, not a load-more-only rule). A host that answers the
 *     pagination load-more with query-filtered rows therefore NARROWS the
 *     accepted set.
 *
 *  3. LOCAL mode never captures browse state (`browseState`) and never restores
 *     it. Clearing the query leaves the accepted dataset as-is; the host
 *     restores browse data explicitly via `replaceDataSet()`.
 *
 *  4. EVERY clear path (Ctrl+X, Backspace, clear control, programmatic
 *     `clearSearch()`) must keep the coordinator query/generation in sync with
 *     the component query and must apply the query-generation invalidation rule:
 *     an in-flight completion for the cleared query becomes `stale`.
 *     (Regression: Core <= 1.25.1 left the coordinator query stale for the clear
 *     control and programmatic `clearSearch()`, so a cleared query's in-flight
 *     completion was still `accepted` — Issue #191.)
 *
 * ⇒ After clear, typing a NEW query filters the *current accepted set*. Because
 *   local mode does not restore browse data, a narrowed set stays narrowed until
 *   the host calls `replaceDataSet()`. This harness records the exact observed
 *   state at every step.
 */

const here = dirname(fileURLToPath(import.meta.url));
const coreUmd = process.env.ISSUE_191_UMD || resolve(here, '../../../packages/core/dist/index.umd.min.js');

type OptionRecord = { value: string; label: string; group: string };

const DATASET: OptionRecord[] = [
  { value: 'r1', label: 'Rooyan Pharmaceutical', group: 'Rooyan' },
  { value: 'r2', label: 'Rooyan Darou', group: 'Rooyan' },
  { value: 'r3', label: 'Rooyan Alborz', group: 'Rooyan' },
  { value: 'd1', label: 'Dana Pharma', group: 'Dana' },
  { value: 'd2', label: 'Dana Laboratories', group: 'Dana' },
  { value: 'd3', label: 'Dana Health', group: 'Dana' },
  { value: 'd4', label: 'Dana Therapeutics', group: 'Dana' },
  { value: 'd5', label: 'Dana Biotech', group: 'Dana' },
  ...Array.from({ length: 42 }, (_, i) => ({ value: `x${i + 1}`, label: `Other Pharma ${i + 1}`, group: 'Other' })),
];

const PAGE_SIZE = 6;
const FIRST_PAGE_VALUES = DATASET.slice(0, PAGE_SIZE).map((i) => i.value);
const ROOYAN_VALUES = ['r1', 'r2', 'r3'];
const DANA_VALUES = ['d1', 'd2', 'd3', 'd4', 'd5'];

async function boot(page: Page) {
  await page.setContent('<!doctype html><html><head></head><body style="height:900px"></body></html>');
  await page.addScriptTag({ path: coreUmd });
  await page.waitForFunction(() => Boolean(customElements.get('enhanced-select')));
}

type InstallOptions = {
  initial: OptionRecord[];
  searchMode?: 'local' | 'remote';
  selectExisting?: boolean;
  searchable?: boolean;
  /** When true, `window.__filterOnLoadMore` filters load-more rows (consumer repro). */
  filterOnLoadMore?: boolean;
};

/**
 * Installs a searchable grouped SingleSelect on the real acknowledged protocol.
 * `window.__answerFiltered` returns the whole dataset filtered by the request's
 * `normalizedQuery` (exhausted) — the reported consumer behavior.
 */
async function installSelect(page: Page, options: InstallOptions) {
  await page.evaluate(({ initial, searchMode, selectExisting, searchable, dataset, pageSize }) => {
    const w = window as any;
    w.__dataset = dataset;
    w.__events = [];
    document.querySelector('#local-page')?.remove();
    const el = document.createElement('enhanced-select') as any;
    el.id = 'local-page';
    document.body.appendChild(el);
    el.updateConfig({
      searchable,
      multiple: false,
      groupBy: 'group',
      clearControl: { enabled: true, clearSearch: true, clearSelection: true, hideWhenEmpty: false },
      infiniteScroll: { enabled: true, pageSize },
      dataLoading: {
        protocol: 'acknowledged',
        searchMode,
        paginationMode: 'page',
        fetchLimit: pageSize,
        ...(searchMode === 'remote' ? { minSearchCharacters: 1 } : {}),
      },
      callbacks: {
        // Local mode: onSearch fires with request === undefined (notification only).
        onSearch: (query: string, request: any) =>
          w.__events.push({ type: 'search', query, hasRequest: Boolean(request) }),
        onLoadMore: (page: number, request: any) =>
          w.__events.push({ type: 'loadMore', page, normalizedQuery: request?.normalizedQuery }),
      },
    });
    el.setItems(initial);
    if (selectExisting) el.setSelectedValues(['r2']);
    w.__answerFiltered = (request: any) => {
      const q = String(request.normalizedQuery ?? '').trim().toLowerCase();
      const filtered = q
        ? (w.__dataset as OptionRecord[]).filter((item) => item.label.toLowerCase().includes(q))
        : (w.__dataset as OptionRecord[]);
      return { requestId: request.requestId, queryGeneration: request.queryGeneration, status: 'exhausted', items: filtered, hasMore: false };
    };
    el.startDataLoading();
  }, {
    initial: options.initial,
    searchMode: options.searchMode ?? 'local',
    selectExisting: options.selectExisting === true,
    searchable: options.searchable !== false,
    dataset: DATASET,
    pageSize: PAGE_SIZE,
  });
  await settle(page);
}

async function settle(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const el = document.querySelector('#local-page') as any;
    const s = el.getDataLoadingState();
    return !s.busy && s.activeRequest === null;
  })).toBe(true);
  await page.waitForTimeout(60);
}

type Evidence = {
  label: string;
  coordinatorQuery: string;
  componentQuery: string;
  inputValue: string;
  acceptedValues: string[];
  renderedValues: string[];
  selectedValues: string[];
  hasMore: boolean;
  status: string;
  queryGeneration: number;
  activeRequest: { kind: string; normalizedQuery: string; queryGeneration: number; requestId: string } | null;
};

async function snapshot(page: Page, label: string): Promise<Evidence> {
  await settle(page);
  return page.evaluate((lbl) => {
    const el = document.querySelector('#local-page') as any;
    const c = el._dataRequestCoordinator.getSnapshot();
    const root = el.shadowRoot as ShadowRoot;
    return {
      label: lbl,
      coordinatorQuery: c.query,
      componentQuery: el._state.searchQuery,
      inputValue: (root.querySelector('[part="input"]') as HTMLInputElement)?.value ?? '',
      acceptedValues: c.items.map((i: OptionRecord) => i.value),
      renderedValues: Array.from(root.querySelectorAll('[part="option"]')).map((o) => o.getAttribute('data-value') ?? ''),
      selectedValues: el.getSelectedValues() as string[],
      hasMore: c.hasMore,
      status: c.status,
      queryGeneration: c.queryGeneration,
      activeRequest: c.activeRequest
        ? {
            kind: c.activeRequest.kind,
            normalizedQuery: c.activeRequest.normalizedQuery,
            queryGeneration: c.activeRequest.queryGeneration,
            requestId: c.activeRequest.requestId,
          }
        : null,
    } as Evidence;
  }, label);
}

function check<T>(actual: T, expected: T, hint: string, evidence?: Evidence) {
  // `expect(value, message)` resolves to a matcher set without `.toEqual` under
  // the root strict tsconfig, so compare directly and surface the hint/evidence
  // only when the assertion fails.
  try {
    // Cast to `unknown`: `expect` on a bare generic `T` resolves to a matcher
    // object without `.toEqual` under the root strict tsconfig.
    expect(actual as unknown).toEqual(expected);
  } catch (err) {
    const detail = `${hint}${evidence ? `\n${JSON.stringify(evidence, null, 2)}` : ''}`;
    if (err instanceof Error) err.message = `${detail}\n${err.message}`;
    throw err;
  }
}

/** Waits (bounded) until a coordinator request is in flight, or `hasMore` allows one. */
async function waitActiveOrEligible(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const el = document.querySelector('#local-page') as any;
    const coord = el._dataRequestCoordinator;
    const waitActive = async (ms: number) => {
      const start = performance.now();
      while (performance.now() - start < ms) {
        if (coord.getSnapshot().activeRequest) return true;
        await new Promise((r) => setTimeout(r, 15));
      }
      return false;
    };
    const hasActive = await waitActive(300);
    if (!hasActive && coord.getSnapshot().hasMore) {
      el._loadMoreItems('manual');
      await waitActive(1000);
    }
  });
}

/** Like `snapshot` but reads raw state WITHOUT settling — for while a request is in flight. */
async function snapshotInFlight(page: Page, label: string): Promise<Evidence> {
  await waitActiveOrEligible(page);
  return page.evaluate((lbl) => {
    const el = document.querySelector('#local-page') as any;
    const c = el._dataRequestCoordinator.getSnapshot();
    const root = el.shadowRoot as ShadowRoot;
    return {
      label: lbl,
      coordinatorQuery: c.query,
      componentQuery: el._state.searchQuery,
      inputValue: (root.querySelector('[part="input"]') as HTMLInputElement)?.value ?? '',
      acceptedValues: c.items.map((i: OptionRecord) => i.value),
      renderedValues: Array.from(root.querySelectorAll('[part="option"]')).map((o) => o.getAttribute('data-value') ?? ''),
      selectedValues: el.getSelectedValues() as string[],
      hasMore: c.hasMore,
      status: c.status,
      queryGeneration: c.queryGeneration,
      activeRequest: c.activeRequest
        ? {
            kind: c.activeRequest.kind,
            normalizedQuery: c.activeRequest.normalizedQuery,
            queryGeneration: c.activeRequest.queryGeneration,
            requestId: c.activeRequest.requestId,
          }
        : null,
    } as Evidence;
  }, label);
}

const inputLocator = (page: Page) => page.locator('#local-page [part="input"]');

async function typeQuery(page: Page, text: string) {
  const input = inputLocator(page);
  await input.click();
  await input.fill('');
  if (text) await input.pressSequentially(text);
  await page.waitForTimeout(120);
}

async function answerActiveFiltered(page: Page): Promise<{ kind: string; result: string } | null> {
  // Deterministic across browsers: the sentinel IntersectionObserver may not have
  // fired yet (Firefox is slower). If no request is active but pagination is
  // still eligible, trigger the load-more through the public path, then answer.
  const answered = await page.evaluate(async () => {
    const el = document.querySelector('#local-page') as any;
    const coord = el._dataRequestCoordinator;
    const waitActive = async (ms: number) => {
      const start = performance.now();
      while (performance.now() - start < ms) {
        if (coord.getSnapshot().activeRequest) return true;
        await new Promise((r) => setTimeout(r, 15));
      }
      return false;
    };
    let hasActive = await waitActive(300);
    if (!hasActive && coord.getSnapshot().hasMore) {
      // Public load-more trigger (same entry the visible button uses).
      el._loadMoreItems('manual');
      hasActive = await waitActive(1000);
    }
    const request = coord.getSnapshot().activeRequest;
    if (!request) return null;
    const result = el.completeDataRequest((window as any).__answerFiltered(request));
    return { kind: request.kind, result } as const;
  });
  if (answered) await page.waitForTimeout(150);
  return answered;
}

async function nativeCutClear(page: Page) {
  const input = inputLocator(page);
  await input.click();
  await input.press('Control+a');
  await input.press('Control+x');
  if (await input.inputValue()) await input.press('Delete');
  await expect(input).toHaveValue('');
  await page.waitForTimeout(80);
}

async function backspaceClear(page: Page) {
  const input = inputLocator(page);
  await input.click();
  await input.press('End');
  for (let i = 0; i < 'rooyan'.length; i += 1) await input.press('Backspace');
  await expect(input).toHaveValue('');
  await page.waitForTimeout(80);
}

async function clearControlClear(page: Page) {
  await page.locator('#local-page [part="clear-button"]').click();
  await expect(inputLocator(page)).toHaveValue('');
  await page.waitForTimeout(80);
}

async function programmaticClear(page: Page) {
  await page.evaluate(() => (document.querySelector('#local-page') as any).clearSearch());
  await page.waitForTimeout(80);
}

const isOpen = (page: Page) => page.evaluate(() => Boolean((document.querySelector('#local-page') as any)._state.isOpen));
const openPopup = (page: Page) => page.evaluate(() => (document.querySelector('#local-page') as any).open());
const closePopup = (page: Page) => page.evaluate(() => (document.querySelector('#local-page') as any).close());
const selectedLabelText = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('#local-page')!.shadowRoot!;
    const label = root.querySelector('[part="selected-label"], [part="single-selected"]') as HTMLElement | null;
    return label?.textContent?.trim() ?? null;
  });
const eventsOfType = (page: Page, type: string) =>
  page.evaluate((t) => (window as any).__events.filter((e: any) => e.type === t), type);

/**
 * Triggers the public clear button/API for a path, then reports the disposition
 * of an in-flight completion captured *before* the clear. Used by the
 * generation-invalidation regression test.
 */
async function captureActiveForClear(
  page: Page,
  clear: (p: Page) => Promise<void>,
): Promise<{ captured: { requestId: string; queryGeneration: number } | null; result: string | null }> {
  const captured = await page.evaluate(() => {
    const el = document.querySelector('#local-page') as any;
    const req = el._dataRequestCoordinator.getSnapshot().activeRequest;
    return req ? { requestId: req.requestId, queryGeneration: req.queryGeneration } : null;
  });
  await clear(page);
  // Complete the OLD (pre-clear) request and observe its disposition.
  const result = captured
    ? await page.evaluate((old) => {
        const el = document.querySelector('#local-page') as any;
        return el.completeDataRequest({
          requestId: old.requestId,
          queryGeneration: old.queryGeneration,
          status: 'exhausted',
          items: (window as any).__dataset.filter((i: OptionRecord) => i.label.toLowerCase().includes('rooyan')),
          hasMore: false,
        });
      }, captured)
    : null;
  await page.waitForTimeout(120);
  return { captured, result };
}

test.describe('Issue #191 — acknowledged local-page search', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
  });

  test('REPRODUCTION: search "rooyan", host narrows set via load-more, clear, then "dana" yields empty list', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE), selectExisting: true });

    // 1. Initial browse page.
    let ev = await snapshot(page, 'initial');
    check(ev.acceptedValues, FIRST_PAGE_VALUES, 'initial accepted dataset', ev);
    check(ev.selectedValues, ['r2'], 'existing selection retained', ev);

    // 2. Type "rooyan": LOCAL mode issues NO *search* request. The only real
    // request that can be in flight is the `hasMore` pagination load-more.
    await typeQuery(page, 'rooyan');
    const active = await page.evaluate(() => (document.querySelector('#local-page') as any)._dataRequestCoordinator.getSnapshot().activeRequest);
    if (active) check(active.kind, 'loadMore', 'local search issues no SEARCH request (only load-more)', undefined);
    const searchEvents = await page.evaluate(() => (window as any).__events.filter((e: any) => e.type === 'search'));
    check(searchEvents.every((e: any) => e.hasRequest === false), true, 'onSearch fired with request=undefined in local mode');
    // The local presentation filter already narrows the visible list to Rooyan,
    // over the still-unmodified first page (no settle: a load-more is in flight).
    const renderedWhileTyping = await page.evaluate(() => {
      const host = document.querySelector('#local-page') as any;
      const nodes = host.shadowRoot.querySelectorAll('[part="option"]') as NodeListOf<Element>;
      return Array.from(nodes).map((o) => o.getAttribute('data-value') ?? '');
    });
    check(renderedWhileTyping, ROOYAN_VALUES, 'rooyan filtered locally from current page', undefined);

    // 3. Pagination load-more fires (hasMore) carrying normalizedQuery='rooyan'.
    const lm = await answerActiveFiltered(page);
    check(lm, { kind: 'loadMore', result: 'accepted' }, 'rooyan load-more answered');
    ev = await snapshot(page, 'after rooyan load-more (filtered completion)');
    // completeDataRequest REPLACES snapshot.items with the filtered rows:
    check(ev.acceptedValues, ROOYAN_VALUES, 'accepted set NARROWED by filtered completion', ev);
    check(ev.hasMore, false, 'rooyan exhausted', ev);

    // 4. Clear with native Ctrl+X.
    await nativeCutClear(page);
    ev = await snapshot(page, 'after Ctrl+X clear');
    check(ev.inputValue, '', 'input cleared', ev);
    check(ev.componentQuery, '', 'component query cleared', ev);
    // DEFECT SURFACE: coordinator query/items are NOT restored; the narrowed set remains.
    check(ev.acceptedValues, ROOYAN_VALUES, 'accepted set still narrowed (no restore)', ev);
    check(ev.renderedValues, ROOYAN_VALUES, 'rendered still narrowed', ev);

    // 5. Type "dana": local filter runs over the STALE narrowed Rooyan set.
    await typeQuery(page, 'dana');
    ev = await snapshot(page, 'typed dana');
    check(ev.coordinatorQuery, 'dana', 'coordinator query advanced to dana', ev);
    check(ev.acceptedValues, ROOYAN_VALUES, 'dataset STILL the narrowed rooyan set', ev);
    // DEFECT: the user sees an empty list even though "Dana" rows exist in the host dataset.
    check(ev.renderedValues, [], 'Dana renders EMPTY (bug: stale dataset)', ev);
  });

  test('every clear path syncs the coordinator query and leaves the narrowed dataset intact (no browse restore in local mode)', async ({ page }) => {
    const clears: Array<{ name: string; clear: (p: Page) => Promise<void> }> = [
      { name: 'Ctrl+X', clear: nativeCutClear },
      { name: 'Backspace', clear: backspaceClear },
      { name: 'clear control', clear: clearControlClear },
      { name: 'clearSearch()', clear: programmaticClear },
    ];

    for (const path of clears) {
      await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
      await typeQuery(page, 'rooyan');
      await answerActiveFiltered(page);
      let ev = await snapshot(page, `${path.name}: rooyan`);
      check(ev.acceptedValues, ROOYAN_VALUES, `${path.name}: narrowed to rooyan`, ev);
      check(ev.coordinatorQuery, 'rooyan', `${path.name}: coordinator query = rooyan`, ev);
      const generationBeforeClear = ev.queryGeneration;

      await path.clear(page);
      ev = await snapshot(page, `${path.name}: after clear`);
      check(ev.inputValue, '', `${path.name}: input empty`, ev);
      check(ev.componentQuery, '', `${path.name}: component query cleared`, ev);
      // FACT 4: coordinator query is in sync with the component query after clear.
      check(ev.coordinatorQuery, '', `${path.name}: coordinator query cleared (in sync)`, ev);
      // Clearing advances the query generation (invalidation epoch).
      check(ev.queryGeneration > generationBeforeClear, true, `${path.name}: generation advanced on clear`, ev);
      check(ev.activeRequest, null, `${path.name}: no request left in flight`, ev);
      // No browse restore in local mode — the dataset stays narrowed.
      check(ev.acceptedValues, ROOYAN_VALUES, `${path.name}: dataset NOT restored`, ev);
      check(ev.renderedValues, ROOYAN_VALUES, `${path.name}: rendered NOT restored`, ev);
    }
  });

  test('REGRESSION (Core <= 1.25.1): a cleared query\'s in-flight completion becomes stale on EVERY clear path', async ({ page }) => {
    // The defect: the clear control and programmatic clearSearch() used to skip
    // the coordinator, leaving its query/generation stale, so the cleared
    // query's in-flight load-more completion was still `accepted` — committing
    // stale filtered rows over a cleared query. Every clear path must invalidate.
    const clears: Array<{ name: string; clear: (p: Page) => Promise<void> }> = [
      { name: 'Ctrl+X', clear: nativeCutClear },
      { name: 'Backspace', clear: backspaceClear },
      { name: 'clear control', clear: clearControlClear },
      { name: 'clearSearch()', clear: programmaticClear },
    ];

    for (const path of clears) {
      await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
      // Type without answering so the pagination load-more is in flight.
      await typeQuery(page, 'rooyan');
      let ev = await snapshotInFlight(page, `${path.name}: in flight`);
      check(ev.activeRequest?.kind, 'loadMore', `${path.name}: load-more in flight`, ev);

      const { captured, result } = await captureActiveForClear(page, path.clear);
      check(captured !== null, true, `${path.name}: captured an in-flight request`, ev);
      // Fail-before / pass-after: previously `accepted` (stale query still live).
      check(result, 'stale', `${path.name}: old completion invalidated -> stale`, undefined);

      ev = await snapshot(page, `${path.name}: after stale completion`);
      check(ev.coordinatorQuery, '', `${path.name}: coordinator still cleared`, ev);
      check(ev.acceptedValues, FIRST_PAGE_VALUES, `${path.name}: stale completion did NOT commit filtered rows`, ev);
    }
  });

  test('WORKAROUND: host restores browse via replaceDataSet() then local search over fresh seed works', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
    await typeQuery(page, 'rooyan');
    await answerActiveFiltered(page);
    let ev = await snapshot(page, 'rooyan narrowed');
    check(ev.acceptedValues, ROOYAN_VALUES, 'narrowed to rooyan', ev);

    await nativeCutClear(page);
    // Restore the FULL dataset (hasMore:false so no sentinel load-more interferes).
    const applied = await page.evaluate(async () => {
      const el = document.querySelector('#local-page') as any;
      return el.replaceDataSet({ items: (window as any).__dataset, initialPage: 1, hasMore: false });
    });
    check(applied, { status: 'applied' }, 'replaceDataSet result');

    await typeQuery(page, 'dana');
    ev = await snapshot(page, 'dana over restored full dataset');
    check(ev.renderedValues, DANA_VALUES, 'dana renders correctly over a restored dataset', ev);
  });

  test('CONTRAST: acknowledged remote search restores the browse snapshot on clear', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE), searchMode: 'remote' });
    // Remote: typing "rooyan" issues a real search request; answer it filtered.
    await typeQuery(page, 'rooyan');
    const search = await answerActiveFiltered(page);
    check(search?.kind, 'search', 'remote issues a real search request');
    let ev = await snapshot(page, 'B: rooyan');
    check(ev.acceptedValues, ROOYAN_VALUES, 'remote rooyan accepted', ev);

    await nativeCutClear(page);
    ev = await snapshot(page, 'B: after clear');
    // Remote retains + restores browse state — the opposite of local mode.
    check(ev.acceptedValues, FIRST_PAGE_VALUES, 'remote RESTORES browse snapshot on clear', ev);
  });

  // ---- Section 3: bounded correctness — interaction boundaries of the fix ----

  test('CORRECTNESS: programmatic clearSearch() while closed does NOT open the popup and does NOT emit onSearch', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
    // Establish a real non-empty query via a typed search, then close the popup.
    await typeQuery(page, 'rooyan');
    await answerActiveFiltered(page);
    await closePopup(page);
    await expect.poll(() => isOpen(page)).toBe(false);
    const searchBeforeClear = (await eventsOfType(page, 'search')).length;

    await page.evaluate(() => (document.querySelector('#local-page') as any).clearSearch());
    await page.waitForTimeout(120);

    // Previous popup-opening contract preserved: clearing does not open a closed popup.
    check(await isOpen(page), false, 'popup stays closed after programmatic clearSearch()');
    // No NEW onSearch notification emitted by the clear itself.
    check((await eventsOfType(page, 'search')).length, searchBeforeClear, 'clearSearch() emits no onSearch');
    // Coordinator synchronized: query cleared, generation advanced past the typed query.
    const ev = await snapshot(page, 'after closed clear');
    check(ev.coordinatorQuery, '', 'coordinator query cleared', ev);
    check(ev.componentQuery, '', 'component query cleared', ev);
  });

  test('CORRECTNESS: clearing preserves the selected option identity and selected-label presentation', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE), selectExisting: true });
    const before = await page.evaluate(() => {
      const el = document.querySelector('#local-page') as any;
      return { selected: el.getSelectedValues() as string[], label: el.shadowRoot.querySelector('[part="selected-label"], [part="single-selected"]')?.textContent?.trim() ?? null };
    });
    check(before.selected, ['r2'], 'selection present before clear');

    await typeQuery(page, 'rooyan');
    await answerActiveFiltered(page);
    await programmaticClear(page);

    const after = await page.evaluate(() => {
      const el = document.querySelector('#local-page') as any;
      return { selected: el.getSelectedValues() as string[], label: el.shadowRoot.querySelector('[part="selected-label"], [part="single-selected"]')?.textContent?.trim() ?? null };
    });
    check(after.selected, ['r2'], 'selection identity preserved across clearSearch()');
    check(after.label, before.label, 'selected-label presentation unchanged across clearSearch()');
  });

  test('CORRECTNESS: non-searchable acknowledged component — clearSearch() keeps coordinator query empty and issues no request', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE), searchable: false });
    await programmaticClear(page);
    await page.waitForTimeout(80);
    const ev = await snapshot(page, 'non-searchable after clear');
    check(ev.coordinatorQuery, '', 'coordinator query empty', ev);
    check(ev.activeRequest, null, 'no request issued', ev);
    // No pagination load-more fired by the clear.
    check((await eventsOfType(page, 'loadMore')).length, 0, 'no load-more issued by clear');
  });

  test('CORRECTNESS: repeated clearSearch() on an already-empty query is idempotent (no notification/request/generation churn)', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
    // Ensure empty to start.
    await programmaticClear(page);
    const gen = (await snapshot(page, 'baseline empty')).queryGeneration;
    const searchCount = (await eventsOfType(page, 'search')).length;
    const loadMoreCount = (await eventsOfType(page, 'loadMore')).length;

    await programmaticClear(page);
    await programmaticClear(page);
    const ev = await snapshot(page, 'after repeated clears');
    check(ev.coordinatorQuery, '', 'still empty', ev);
    check(ev.queryGeneration, gen, 'no generation churn on repeated empty clear', ev);
    check((await eventsOfType(page, 'search')).length, searchCount, 'no extra onSearch on repeated empty clear');
    check((await eventsOfType(page, 'loadMore')).length, loadMoreCount, 'no extra load-more on repeated empty clear');
  });

  test('CORRECTNESS: the next eligible pagination request after clear carries the empty normalized query and the post-clear generation', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
    await typeQuery(page, 'rooyan');
    // Answer the rooyan load-more with filtered rows but keep hasMore:true, so a
    // pagination request remains eligible after the clear.
    const answered = await page.evaluate(async () => {
      const el = document.querySelector('#local-page') as any;
      const coord = el._dataRequestCoordinator;
      const waitActive = async (ms: number) => {
        const start = performance.now();
        while (performance.now() - start < ms) {
          if (coord.getSnapshot().activeRequest) return true;
          await new Promise((r) => setTimeout(r, 15));
        }
        return false;
      };
      if (!(await waitActive(300)) && coord.getSnapshot().hasMore) {
        el._loadMoreItems('manual');
        await waitActive(1000);
      }
      const req = coord.getSnapshot().activeRequest;
      if (!req) return null;
      const items = (window as any).__dataset.filter((i: OptionRecord) => i.label.toLowerCase().includes('rooyan'));
      return { kind: req.kind, result: el.completeDataRequest({ requestId: req.requestId, queryGeneration: req.queryGeneration, status: 'succeeded', items, hasMore: true }) };
    });
    check(answered, { kind: 'loadMore', result: 'accepted' }, 'rooyan partial load-more accepted');
    const preClear = await snapshot(page, 'rooyan hasMore:true');
    check(preClear.hasMore, true, 'pagination still eligible before clear', preClear);

    await programmaticClear(page);
    const afterClear = await snapshot(page, 'after clear');
    check(afterClear.coordinatorQuery, '', 'coordinator cleared', afterClear);

    // Explicit public trigger of the next eligible pagination request.
    const triggered = await page.evaluate(async () => {
      const el = document.querySelector('#local-page') as any;
      const coord = el._dataRequestCoordinator;
      el._loadMoreItems('manual');
      const start = performance.now();
      while (performance.now() - start < 1000 && !coord.getSnapshot().activeRequest) {
        await new Promise((r) => setTimeout(r, 15));
      }
      const req = coord.getSnapshot().activeRequest;
      return req ? { kind: req.kind, normalizedQuery: req.normalizedQuery, queryGeneration: req.queryGeneration } : null;
    });
    expect(triggered, 'a pagination request was emitted').not.toBeNull();
    if (!triggered) return;
    check(triggered.normalizedQuery, '', 'next pagination request carries empty normalized query');
    check(triggered.queryGeneration, afterClear.queryGeneration, 'next pagination request carries the post-clear generation');
    // Leaves no in-flight request behind for subsequent tests.
    await page.evaluate(() => {
      const el = document.querySelector('#local-page') as any;
      const req = el._dataRequestCoordinator.getSnapshot().activeRequest;
      if (req) el.completeDataRequest({ requestId: req.requestId, queryGeneration: req.queryGeneration, status: 'exhausted', items: [], hasMore: false });
    });
  });

  test('CORRECTNESS: clearSearch() while a projection is pending defers and settles to a cleared coordinator query', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
    await typeQuery(page, 'rooyan');
    const answered = await answerActiveFiltered(page); // triggers a projection
    check(answered, { kind: 'loadMore', result: 'accepted' }, 'load-more accepted (projection begins)');

    // Call clearSearch() immediately — may land during projection settlement;
    // the fix must not leave a retained non-empty query. Wait for the deferred
    // value to drain and assert the converged state (empty + advanced generation).
    await page.evaluate(() => (document.querySelector('#local-page') as any).clearSearch());
    await settle(page);
    const ev = await snapshot(page, 'after deferred clear settles');
    check(ev.coordinatorQuery, '', 'deferred clear converged to empty coordinator query', ev);
    check(ev.componentQuery, '', 'component query empty', ev);
    check(ev.inputValue, '', 'input empty', ev);
    check(ev.activeRequest, null, 'no request left in flight', ev);
  });

  test('CORRECTNESS: search-notification and request counts are stable across a single clear', async ({ page }) => {
    await installSelect(page, { initial: DATASET.slice(0, PAGE_SIZE) });
    await typeQuery(page, 'rooyan');
    await answerActiveFiltered(page);
    const searchBefore = (await eventsOfType(page, 'search')).length;
    const loadMoreBefore = (await eventsOfType(page, 'loadMore')).length;

    await programmaticClear(page);
    const searchAfter = (await eventsOfType(page, 'search')).length;
    const loadMoreAfter = (await eventsOfType(page, 'loadMore')).length;
    check(searchAfter, searchBefore, 'clearSearch() adds no onSearch notification');
    check(loadMoreAfter, loadMoreBefore, 'clearSearch() adds no pagination request');
  });
});
