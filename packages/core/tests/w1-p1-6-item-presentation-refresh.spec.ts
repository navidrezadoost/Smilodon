import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { resetSelectConfig } from '../src/config/global-config.js';
import type {
  ItemPresentationResolver,
  PresentationRefreshResult,
} from '../src/data-loading/presentation-refresh.js';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type LocalizedItem = { value: string; label: string };

/** Stable identities (value = canonical key) with EN/FA presentations. */
const EN: LocalizedItem[] = [
  { value: 'a', label: 'Apple' },
  { value: 'b', label: 'Banana' },
  { value: 'c', label: 'Cherry' },
  { value: 'd', label: 'Date' },
  { value: 'e', label: 'Elderberry' },
  { value: 'f', label: 'Fig' },
  { value: 'g', label: 'Grape' },
  { value: 'h', label: 'Honeydew' },
  { value: 'i', label: 'Kiwi' },
  { value: 'j', label: 'Lemon' },
  { value: 'k', label: 'Mango' },
  { value: 'l', label: 'Nectarine' },
  { value: 'm', label: 'Orange' },
  { value: 'n', label: 'Papaya' },
  { value: 'o', label: 'Quince' },
  { value: 'p', label: 'Raspberry' },
  { value: 'q', label: 'Strawberry' },
  { value: 'r', label: 'Tangerine' },
];

const FA_LABELS: Record<string, string> = {
  a: 'سیب', b: 'موز', c: 'گیلاس', d: 'خرما', e: 'انگورفرنگی', f: 'انجیر',
  g: 'انگور', h: 'طالبی', i: 'کیوی', j: 'لیمو', k: 'انبه', l: 'شلیل',
  m: 'پرتقال', n: 'پاپایا', o: 'به', p: 'تمشک', q: 'توت‌فرنگی', r: 'نارنگی',
};

/** The app-owned resolver: identity-stable, relabels to the target locale. */
function localeResolver(lang: 'en' | 'fa'): ItemPresentationResolver {
  return (record) => {
    const item = record.item as LocalizedItem;
    const nextLabel = lang === 'fa' ? FA_LABELS[item.value] : EN.find((e) => e.value === item.value)!.label;
    if (nextLabel === record.label) return { unchanged: true };
    return { item: { ...item, label: nextLabel } };
  };
}

type LoadMoreDetail = { page: number; items: unknown[]; request: { requestId: string; queryGeneration: number } };

function createLocalPageSelect(seed: LocalizedItem[], multi = true): EnhancedSelect {
  const select = document.createElement('enhanced-select') as EnhancedSelect;
  select.updateConfig({
    searchable: true,
    selection: { mode: multi ? 'multi' : 'single', closeOnSelect: false },
    infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
  });
  select.setItems(seed.slice());
  (select as any)._enableAcknowledgedDataLoadingForTest(
    { dataLoading: { protocol: 'acknowledged', searchMode: 'local', paginationMode: 'page', fetchLimit: 6 }, infiniteScroll: { pageSize: 6, initialPage: 1 } },
    { hasMore: true },
  );
  document.body.appendChild(select);
  return select;
}

function collectLoads(select: EnhancedSelect): LoadMoreDetail[] {
  const loads: LoadMoreDetail[] = [];
  select.addEventListener('loadMore', (event) =>
    loads.push((event as CustomEvent<LoadMoreDetail>).detail),
  );
  return loads;
}

async function markReady(select: EnhancedSelect): Promise<void> {
  await (select as any)._setAcknowledgedDataLoadingReadyForTest();
}

async function complete(
  select: EnhancedSelect,
  request: LoadMoreDetail['request'],
  completion: Record<string, unknown>,
): Promise<string> {
  return (select as any)._completeDataRequestForTest({
    requestId: request.requestId,
    queryGeneration: request.queryGeneration,
    ...completion,
  });
}

async function loadCumulativePage(
  select: EnhancedSelect,
  loads: LoadMoreDetail[],
  cumulative: LocalizedItem[],
  endStatus: 'succeeded' | 'exhausted',
): Promise<void> {
  const before = loads.length;
  await (select as any)._loadMoreItems('manual');
  await vi.waitFor(() => {
    if (loads.length <= before) throw new Error('waiting for loadMore');
  }, { timeout: 2000 });
  const request = loads[loads.length - 1].request;
  const result = await complete(select, request, {
    status: endStatus,
    items: cumulative.slice(),
    hasMore: endStatus === 'succeeded',
  });
  expect(result).toBe('accepted');
}

function coordinatorItems(select: EnhancedSelect): unknown[] {
  return (select as any)._dataRequestCoordinator.getSnapshot().items as unknown[];
}
function registryRecords(select: EnhancedSelect): Array<{ key: string; label: string }> {
  return (select as any)._itemRegistry.records;
}
function selectedLabel(select: EnhancedSelect): string {
  return (select.getSelectedItems()[0] as LocalizedItem | undefined)?.label ?? '<none>';
}
function chipLabels(select: EnhancedSelect): string[] {
  return Array.from(
    (select as any)._inputContent.querySelectorAll('.selection-badge .selection-badge-label'),
  ).map((node) => (node as HTMLElement).textContent?.trim() ?? '');
}

/**
 * Bounded settlement for a refresh promise. Resolves with its result, or rejects
 * with an explicit timeout error if the promise never settles — so an
 * unresolved (leaked) refresh Promise fails the test loudly instead of hanging.
 */
function settleWithin<T>(promise: Promise<T>, label: string, timeoutMs = 2000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`refresh "${label}" did not settle within ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** Wait (bounded) until the projector has no in-flight projection task. */
async function awaitProjectionSettled(select: EnhancedSelect): Promise<void> {
  await (select as any)._waitForAcknowledgedProjectionForTest();
  await vi.waitFor(() => {
    const projectorInFlight = (select as any)._acknowledged.acknowledgedProjectionPending;
    if (projectorInFlight) throw new Error('projection still pending');
  }, { timeout: 2000 });
}

/** Dispatch a load-more completion WITHOUT awaiting projection (leaves it in flight). */
async function dispatchLoadMoreInFlight(
  select: EnhancedSelect,
  loads: LoadMoreDetail[],
  cumulative: LocalizedItem[],
  endStatus: 'succeeded' | 'exhausted' = 'succeeded',
): Promise<void> {
  const before = loads.length;
  await (select as any)._loadMoreItems('manual');
  await vi.waitFor(() => {
    if (loads.length <= before) throw new Error('waiting for loadMore');
  }, { timeout: 2000 });
  const request = loads[loads.length - 1].request;
  const result = (select as any)._acceptDataRequestForTest({
    requestId: request.requestId,
    queryGeneration: request.queryGeneration,
    status: endStatus,
    items: cumulative.slice(),
    hasMore: endStatus === 'succeeded',
  });
  expect(result).toBe('accepted');
}

async function loadThreePagesWithSelection(
  select: EnhancedSelect,
  endStatus: 'succeeded' | 'exhausted' = 'succeeded',
): Promise<LoadMoreDetail[]> {
  const loads = collectLoads(select);
  await markReady(select);
  await loadCumulativePage(select, loads, EN.slice(0, 12), 'succeeded');
  await loadCumulativePage(select, loads, EN.slice(0, 18), endStatus);
  expect(coordinatorItems(select)).toHaveLength(18);
  select.setSelectedValues(['i']); // Kiwi on page 3
  expect(selectedLabel(select)).toBe('Kiwi');
  return loads;
}

describe('W1-P1.6 Issue #144 — item presentation refresh', () => {
  beforeEach(() => resetSelectConfig());
  afterEach(() => {
    document.body.replaceChildren();
    resetSelectConfig();
  });

  // Documented PRE-FIX defect (not an endorsed contract). `setItems`/`setGroupedItems`
  // remain the legacy source-sync path: they rebuild the registry from their
  // argument only and deliberately do NOT touch the coordinator's cumulative
  // accepted set. The two cases below pin that legacy divergence so the defect
  // is traceable — the COHERENT replacement is exercised by the companion tests
  // and by `replaceDataSet` / `refreshItemPresentation` below.
  describe('legacy setItems() source sync diverges from the coordinator (pre-fix defect)', () => {
    it('legacy setItems(seed-sized FA list) drops registry to 6 while coordinator keeps 18 (documented defect)', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      // Consumer emulates the React prop-sync with only the initial seed.
      select.setItems(EN.slice(0, 6).map((item) => ({ ...item, label: FA_LABELS[item.value] })));

      // Pre-fix defect (pinned honestly, NOT an accepted success state):
      // coordinator keeps 18 accepted records but the registry drops to 6, and
      // the coordinator still holds the OLD (English) label — divergence.
      expect(coordinatorItems(select)).toHaveLength(18);
      expect(registryRecords(select)).toHaveLength(6);
    });

    it('legacy setItems(full FA list) refreshes the view but leaves the coordinator on the old locale (documented defect)', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      select.setItems(EN.slice(0, 18).map((item) => ({ ...item, label: FA_LABELS[item.value] })));

      const accepted = coordinatorItems(select) as LocalizedItem[];
      // Pre-fix defect: registry refreshed, coordinator not — labels disagree.
      expect(accepted.find((i) => i.value === 'i')!.label).toBe('Kiwi');
      expect(registryRecords(select).find((r) => r.key === 'i')!.label).toBe(FA_LABELS.i);
    });

    it('coherent replacement (replaceDataSet) keeps registry and coordinator identical', async () => {
      // The endorsed replacement path: a wholesale dataset change goes through
      // replaceDataSet, which commits the coordinator's accepted set and projects
      // it back so the registry and coordinator NEVER diverge (contrast with the
      // pinned legacy defect above).
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      const faSeed = EN.slice(0, 6).map((item) => ({ ...item, label: FA_LABELS[item.value] }));
      const result = await select.replaceDataSet({ items: faSeed, initialPage: 1, hasMore: true });
      expect(result).toEqual({ status: 'applied' });

      const accepted = coordinatorItems(select) as LocalizedItem[];
      const registry = registryRecords(select);
      expect(accepted).toHaveLength(6);
      expect(registry).toHaveLength(accepted.length);
      expect(registry.map((r) => r.key)).toEqual(accepted.map((i) => i.value));
      expect(registry.map((r) => r.label)).toEqual(accepted.map((i) => i.label));
      // Every visible label is the new locale — no residual EN record.
      expect(accepted.every((i) => i.label === FA_LABELS[i.value])).toBe(true);
    });
  });

  describe('refreshItemPresentation — fixes the defect', () => {
    it('applies FA labels to all accepted records and preserves pagination (non-exhausted)', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);
      const beforeState = select.getDataLoadingState();

      const result: PresentationRefreshResult = await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 });

      expect(result).toEqual({ status: 'applied', revision: 1 });
      // Membership/order/pagination preserved; every label refreshed.
      const accepted = coordinatorItems(select) as LocalizedItem[];
      expect(accepted).toHaveLength(18);
      expect(accepted.map((i) => i.value)).toEqual(EN.slice(0, 18).map((i) => i.value));
      expect(accepted.every((i) => i.label === FA_LABELS[i.value])).toBe(true);
      // Registry stays coherent with the coordinator.
      expect(registryRecords(select).map((r) => r.label)).toEqual(accepted.map((i) => i.label));
      // Pagination metadata unchanged.
      expect(select.getDataLoadingState().hasMore).toBe(beforeState.hasMore);
      // Selected label refreshed; identity/selection unchanged.
      expect(selectedLabel(select)).toBe(FA_LABELS.i);
      expect(select.getSelectedValues()).toEqual(['i']);
      expect(chipLabels(select)).toContain(FA_LABELS.i);
    });

    it('switches FA -> EN back (both directions)', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 })).status).toBe('applied');
      expect(selectedLabel(select)).toBe(FA_LABELS.i);

      expect((await select.refreshItemPresentation(localeResolver('en'), { revision: 2 })).status).toBe('applied');
      expect(selectedLabel(select)).toBe('Kiwi');
      expect((coordinatorItems(select) as LocalizedItem[]).every((i) => !Object.values(FA_LABELS).includes(i.label))).toBe(true);
    });

    it('preserves exhausted pagination without restarting', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select, 'exhausted');
      expect(select.getDataLoadingState().hasMore).toBe(false);

      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 })).status).toBe('applied');
      expect(select.getDataLoadingState().hasMore).toBe(false);
      expect(selectedLabel(select)).toBe(FA_LABELS.i);
    });

    it('preserves a detached selected label refresh in multi-select (selected still in accepted set)', async () => {
      const select = createLocalPageSelect(EN);
      const loads = collectLoads(select);
      await markReady(select);
      await loadCumulativePage(select, loads, EN.slice(0, 12), 'succeeded');
      await loadCumulativePage(select, loads, EN.slice(0, 18), 'succeeded');
      select.setSelectedValues(['i', 'b']);
      expect([...select.getSelectedValues()].sort()).toEqual(['b', 'i']);

      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 })).status).toBe('applied');
      const labels = chipLabels(select);
      expect(labels).toContain(FA_LABELS.i);
      expect(labels).toContain(FA_LABELS.b);
      // No selection change: same identity set preserved by the refresh.
      expect([...select.getSelectedValues()].sort()).toEqual(['b', 'i']);
    });

    it('rejects a non-monotonic / duplicate revision as stale without mutation', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);
      await select.refreshItemPresentation(localeResolver('fa'), { revision: 5 });

      const duplicate = await select.refreshItemPresentation(localeResolver('en'), { revision: 5 });
      expect(duplicate).toEqual({ status: 'stale' });
      // Stale refresh must not have changed labels back to EN.
      expect(selectedLabel(select)).toBe(FA_LABELS.i);
    });

    it('reports invalid and performs no mutation when the resolver reports an error', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      const failing: ItemPresentationResolver = () => ({ error: 'unauthorized translation' });
      const result = await select.refreshItemPresentation(failing, { revision: 1 });
      expect(result.status).toBe('invalid');
      // No authoritative mutation: still English, still 18 records.
      expect(selectedLabel(select)).toBe('Kiwi');
      expect((coordinatorItems(select) as LocalizedItem[]).find((i) => i.value === 'i')!.label).toBe('Kiwi');
    });

    it('returns unsupported before acknowledged readiness', async () => {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      select.updateConfig({ dataLoading: { protocol: 'acknowledged', searchMode: 'local', fetchLimit: 6 } });
      document.body.appendChild(select);
      const result = await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 });
      expect(result.status).toBe('unsupported');
    });

    it('emits no select/change/remove events on a presentation-only refresh', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);
      const events: string[] = [];
      for (const name of ['select', 'change', 'remove', 'clear']) {
        select.addEventListener(name, () => events.push(name));
      }
      await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 });
      expect(events).toEqual([]);
    });
  });

  describe('single-select locale switching', () => {
    it('refreshes the single selected input display EN -> FA -> EN', async () => {
      const select = createLocalPageSelect(EN, false);
      const loads = collectLoads(select);
      await markReady(select);
      await loadCumulativePage(select, loads, EN.slice(0, 12), 'succeeded');
      await loadCumulativePage(select, loads, EN.slice(0, 18), 'succeeded');
      select.setSelectedValues(['k']); // Mango

      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 })).status).toBe('applied');
      expect(selectedLabel(select)).toBe(FA_LABELS.k);
      expect((await select.refreshItemPresentation(localeResolver('en'), { revision: 2 })).status).toBe('applied');
      expect(selectedLabel(select)).toBe('Mango');
    });
  });

  describe('replaceDataSet — atomic dataset replacement (local page)', () => {
    it('replaces accepted data + pagination metadata and preserves selection retention', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      const fresh = [
        { value: 'i', label: 'Kiwi (fresh)' },
        { value: 'x', label: 'Xigua' },
      ];
      const result = await select.replaceDataSet({ items: fresh, initialPage: 1, hasMore: false });
      expect(result).toEqual({ status: 'applied' });

      const accepted = coordinatorItems(select) as LocalizedItem[];
      expect(accepted.map((i) => i.value)).toEqual(['i', 'x']);
      expect(select.getDataLoadingState().hasMore).toBe(false);
      // Selected 'i' retained by identity and shows the new record's label.
      expect(select.getSelectedValues()).toEqual(['i']);
      expect(selectedLabel(select)).toBe('Kiwi (fresh)');
    });

    it('rejects invalid input without any mutation', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);
      const before = coordinatorItems(select).length;

      const bad = await select.replaceDataSet({ items: [] as unknown[], initialPage: 0, hasMore: true });
      expect(bad.status).toBe('invalid');
      expect(coordinatorItems(select)).toHaveLength(before);
      expect(selectedLabel(select)).toBe('Kiwi');
    });

    it('is unsupported for remote search mode', async () => {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      select.updateConfig({ dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 6 } });
      (select as any)._enableAcknowledgedDataLoadingForTest({ dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 6 } });
      document.body.appendChild(select);
      await markReady(select);
      const result = await select.replaceDataSet({ items: [], initialPage: 1, hasMore: false });
      expect(result.status).toBe('unsupported');
    });

    it('advances the query generation so a pre-replacement completion is stale', async () => {
      const select = createLocalPageSelect(EN);
      const loads = collectLoads(select);
      await markReady(select);
      await loadCumulativePage(select, loads, EN.slice(0, 12), 'succeeded');

      // Start a new load-more, then replace the dataset before completing it.
      await (select as any)._loadMoreItems('manual');
      await vi.waitFor(() => { if (loads.length < 2) throw new Error('waiting'); }, { timeout: 2000 });
      const pending = loads[loads.length - 1].request;

      await select.replaceDataSet({ items: EN.slice(0, 6), initialPage: 1, hasMore: true });

      const stale = await complete(select, pending, {
        status: 'succeeded',
        items: EN.slice(0, 12),
        hasMore: true,
      });
      expect(stale).toBe('stale');
      expect(coordinatorItems(select)).toHaveLength(6);
    });
  });

  describe('core-level consistency regression', () => {
    it('registry and coordinator accepted items stay identical (length, key, label) after refresh', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 });

      const accepted = coordinatorItems(select) as LocalizedItem[];
      const registry = registryRecords(select);
      expect(registry).toHaveLength(accepted.length);
      expect(registry.map((r) => r.key)).toEqual(accepted.map((item) => item.value));
      expect(registry.map((r) => r.label)).toEqual(accepted.map((item) => item.label));
    });
  });


  describe('mandated corrective cases (#144 review)', () => {
    it('M4: a real load-more after refresh requests page 4 and accepts localized cumulative data', async () => {
      const select = createLocalPageSelect(EN);
      const loads = await (async () => {
        const l = collectLoads(select);
        await markReady(select);
        await loadCumulativePage(select, l, EN.slice(0, 12), 'succeeded');
        await loadCumulativePage(select, l, EN.slice(0, 18), 'succeeded');
        return l;
      })();
      expect(coordinatorItems(select)).toHaveLength(18);

      // Refresh presentation to FA.
      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 })).status).toBe('applied');

      // A genuine subsequent load-more must request page 4 (next eligible),
      // not re-request page 2.
      const before = loads.length;
      await (select as any)._loadMoreItems('manual');
      await vi.waitFor(() => { if (loads.length <= before) throw new Error('waiting page 4'); }, { timeout: 2000 });
      const request = loads[loads.length - 1].request as any;
      expect(request.position).toEqual({ mode: 'page', page: 4 });

      // Host returns cumulative localized data (24 records, FA).
      const cumulativeFA = EN.slice(0, 18).concat([
        { value: 's', label: 'Ugli' }, { value: 't', label: 'Vanilla' },
        { value: 'u', label: 'Watermelon' }, { value: 'v', label: 'Ximenia' },
        { value: 'w', label: 'Yam' }, { value: 'x', label: 'Zucchini' },
      ]).map((item) => ({ ...item, label: (localeResolver === localeResolver && FA_LABELS[item.value]) || item.label }));
      const r = await complete(select, request, { status: 'succeeded', items: cumulativeFA, hasMore: true });
      expect(r).toBe('accepted');
      const accepted = coordinatorItems(select) as LocalizedItem[];
      expect(accepted).toHaveLength(24);
      // Earlier pages keep FA labels after the localized cumulative completion.
      expect(accepted.find((i) => i.value === 'i')!.label).toBe(FA_LABELS.i);
    });

    it('M6: a previous-locale completion arriving after a refresh is stale and the refreshed labels are unchanged', async () => {
      const select = createLocalPageSelect(EN);
      const loads = collectLoads(select);
      await markReady(select);
      await loadCumulativePage(select, loads, EN.slice(0, 12), 'succeeded');

      // Start page-3 load in the EN generation, then refresh to FA before it completes.
      await (select as any)._loadMoreItems('manual');
      await vi.waitFor(() => { if (loads.length < 2) throw new Error('waiting'); }, { timeout: 2000 });
      const pending = loads[loads.length - 1].request;

      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 })).status).toBe('applied');
      const nextBefore = coordinatorItems(select).length;
      expect(nextBefore).toBe(12);

      // The refresh invalidated the in-flight EN-generation request; its
      // completion (still carrying EN labels for 18 records) MUST be stale and
      // MUST NOT overwrite the just-applied FA presentation.
      const outcome = await complete(select, pending, {
        status: 'succeeded',
        items: EN.slice(0, 18),
        hasMore: true,
      });
      expect(outcome).toBe('stale');
      const accepted = coordinatorItems(select) as LocalizedItem[];
      expect(accepted).toHaveLength(12); // unchanged: no stale page was applied
      expect(accepted.every((i) => i.label === FA_LABELS[i.value])).toBe(true);
      expect(select.getDataLoadingState().hasMore).toBe(true);

      // A valid current-generation request at the correct next page (page 3)
      // must succeed and carry localized cumulative data.
      const before = loads.length;
      await (select as any)._loadMoreItems('manual');
      await vi.waitFor(() => { if (loads.length <= before) throw new Error('waiting page 3'); }, { timeout: 2000 });
      const current = loads[loads.length - 1].request as any;
      expect(current.position).toEqual({ mode: 'page', page: 3 });
      const cumulativeFA = EN.slice(0, 18).map((item) => ({ ...item, label: FA_LABELS[item.value] }));
      const ok = await complete(select, current, { status: 'succeeded', items: cumulativeFA, hasMore: true });
      expect(ok).toBe('accepted');
      const after = coordinatorItems(select) as LocalizedItem[];
      expect(after).toHaveLength(18);
      expect(after.every((i) => i.label === FA_LABELS[i.value])).toBe(true);
    });

    it('M7: an actual deferred selected-record lookup that resolves after a refresh cannot restore stale labels', async () => {
      // Real deferred fetchSelectedItems lookup whose stale resolution must NOT
      // overwrite a refreshed, DETACHED selected record. Detachment is the case
      // where the fetched (old-locale) record would otherwise win over the
      // retained refreshed presentation.
      const fetchResolvers: Array<(items: unknown[]) => void> = [];
      let fetchCalls = 0;
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      select.updateConfig({
        searchable: true,
        selection: { mode: 'multi', closeOnSelect: false },
        infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
        serverSide: {
          enabled: true,
          fetchSelectedItems: (values: unknown[]) => {
            const call = fetchCalls;
            fetchCalls += 1;
            return new Promise<unknown[]>((resolve) => {
              fetchResolvers[call] = () => resolve(
                values.map((value) => EN.find((e) => e.value === value)!),
              );
            });
          },
        } as any,
      });
      select.setItems(EN.slice(0, 6));
      (select as any)._enableAcknowledgedDataLoadingForTest(
        { dataLoading: { protocol: 'acknowledged', searchMode: 'local', paginationMode: 'page', fetchLimit: 6 }, infiniteScroll: { pageSize: 6, initialPage: 1 } },
        { hasMore: true },
      );
      document.body.appendChild(select);
      await markReady(select);

      // First lookup establishes the 'i' selection (resolved immediately).
      const first = select.setSelectedValues(['i']);
      await vi.waitFor(() => { if (!fetchResolvers[0]) throw new Error('waiting fetch 0'); }, { timeout: 2000 });
      fetchResolvers[0](null as never);
      await first;
      await vi.waitFor(() => { expect(selectedLabel(select)).toBe('Kiwi'); }, { timeout: 2000 });

      // Replace the dataset so 'i' becomes DETACHED (still selected, absent from
      // the accepted set), then refresh its presentation to FA.
      await select.replaceDataSet({ items: EN.slice(0, 6), initialPage: 1, hasMore: true });
      expect(select.getSelectedValues()).toEqual(['i']);
      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 })).status).toBe('applied');
      expect(selectedLabel(select)).toBe(FA_LABELS.i);

      // Start a deferred selected-record re-sync whose fetch is IN FLIGHT before
      // the refresh and resolves with the OLD-locale (EN) record AFTER it. The
      // refresh advances the shared async selection generation at commit time,
      // so this lookup's generation is superseded: it must be dropped entirely
      // — no stale record retained AND no spurious change event emitted.
      const lookup = select.setSelectedValues(['i']);
      await vi.waitFor(() => { if (!fetchResolvers[1]) throw new Error('waiting fetch 1'); }, { timeout: 2000 });

      // Refresh to FA while the lookup is still in flight.
      expect((await select.refreshItemPresentation(localeResolver('fa'), { revision: 2 })).status).toBe('applied');
      expect(selectedLabel(select)).toBe(FA_LABELS.i);

      const changes: string[] = [];
      select.addEventListener('change', () => changes.push('change'));

      // Now let the stale EN lookup resolve.
      fetchResolvers[1](null as never);
      await lookup;

      // The detached record must still present the refreshed FA label, and the
      // superseded lookup must NOT emit a spurious change event.
      await vi.waitFor(() => { expect(selectedLabel(select)).toBe(FA_LABELS.i); }, { timeout: 2000 });
      expect(selectedLabel(select)).toBe(FA_LABELS.i);
      expect(chipLabels(select)).toContain(FA_LABELS.i);
      expect(changes).toEqual([]);
    });

    it('M8: a genuinely detached selected record (absent from accepted set) receives its updated label', async () => {
      const select = createLocalPageSelect(EN);
      const loads = collectLoads(select);
      await markReady(select);
      await loadCumulativePage(select, loads, EN.slice(0, 6), 'succeeded');
      // Select a record that IS in the accepted set first, so it is retained.
      select.setSelectedValues(['a']);

      // Now shrink the accepted set so 'a' becomes DETACHED (still selected but
      // absent from the current accepted dataset) via a smaller cumulative page.
      // Use replaceDataSet with a set that excludes 'a'.
      await select.replaceDataSet({
        items: [{ value: 'c', label: 'Cherry' }],
        initialPage: 1,
        hasMore: false,
      });
      // 'a' remains selected (retention) but is detached from the accepted set.
      expect(select.getSelectedValues()).toEqual(['a']);
      const detachedBefore = selectedLabel(select);

      const result = await select.refreshItemPresentation(localeResolver('fa'), { revision: 1 });
      expect(result.status).toBe('applied');
      // Detached record now carries the FA label even though it is not accepted.
      expect(selectedLabel(select)).toBe(FA_LABELS.a);
      expect(selectedLabel(select)).not.toBe(detachedBefore);
    });

    it('detached selected-record resolver error rejects the refresh as invalid with NO partial commit', async () => {
      const select = createLocalPageSelect(EN);
      const loads = collectLoads(select);
      await markReady(select);
      await loadCumulativePage(select, loads, EN.slice(0, 6), 'succeeded');
      select.setSelectedValues(['a']);
      // Detach 'a' (retained selection absent from the accepted set).
      await select.replaceDataSet({ items: [{ value: 'c', label: 'Cherry' }], initialPage: 1, hasMore: false });
      expect(select.getSelectedValues()).toEqual(['a']);

      const acceptedBefore = coordinatorItems(select).map((i) => ({ ...(i as LocalizedItem) }));
      const labelBefore = selectedLabel(select);

      // Resolver errors ONLY for the detached record 'a'; accepted records 'c'
      // resolve cleanly. Because detached validation runs BEFORE the commit, the
      // whole refresh must be rejected and NEITHER the accepted set NOR the
      // detached label may partially change.
      const resolver: ItemPresentationResolver = (record) =>
        record.key === 'a' ? { error: 'detached resolver failure' } : { unchanged: true };

      const result = await select.refreshItemPresentation(resolver, { revision: 1 });
      expect(result.status).toBe('invalid');
      // Accepted set unchanged (no partial commit).
      expect(coordinatorItems(select).map((i) => ({ ...(i as LocalizedItem) }))).toEqual(acceptedBefore);
      // Detached label unchanged (not a misleading half-refresh).
      expect(selectedLabel(select)).toBe(labelBefore);
    });

    it('a relabel preserves group membership and rejects a group-changing replacement', async () => {
      type GroupedItem = { value: string; label: string; group: string };
      const seed: GroupedItem[] = [
        { value: 'a', label: 'Apple', group: 'fruit' },
        { value: 'b', label: 'Banana', group: 'fruit' },
        { value: 'c', label: 'Carrot', group: 'veg' },
      ];
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      select.updateConfig({
        searchable: true,
        selection: { mode: 'multi', closeOnSelect: false },
        infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
      });
      select.setItems(seed.slice());
      (select as any)._enableAcknowledgedDataLoadingForTest(
        { dataLoading: { protocol: 'acknowledged', searchMode: 'local', paginationMode: 'page', fetchLimit: 6 }, infiniteScroll: { pageSize: 6, initialPage: 1 } },
        { hasMore: true },
      );
      document.body.appendChild(select);
      await markReady(select);

      const groupsOf = () => (coordinatorItems(select) as GroupedItem[]).map((i) => ({ value: i.value, group: i.group }));

      // Group-preserving relabel succeeds and keeps every group intact.
      const relabel: ItemPresentationResolver = (record) => {
        const item = record.item as GroupedItem;
        return { item: { ...item, label: `${item.label}!` } };
      };
      const ok = await select.refreshItemPresentation(relabel, { revision: 1 });
      expect(ok).toEqual({ status: 'applied', revision: 1 });
      expect(groupsOf()).toEqual(seed.map((i) => ({ value: i.value, group: i.group })));
      expect((coordinatorItems(select) as GroupedItem[]).every((i) => i.label.endsWith('!'))).toBe(true);

      // A relabel that MOVES a record between groups must be rejected without
      // mutation (group membership is a stable identity requirement).
      const before = coordinatorItems(select).map((i) => ({ ...(i as GroupedItem) }));
      const move: ItemPresentationResolver = (record) => {
        const item = record.item as GroupedItem;
        if (item.value === 'a') return { item: { ...item, group: 'veg' } };
        return { unchanged: true };
      };
      const rejected = await select.refreshItemPresentation(move, { revision: 2 });
      expect(rejected.status).toBe('invalid');
      expect(coordinatorItems(select).map((i) => ({ ...(i as GroupedItem) }))).toEqual(before);
    });

    it('refreshItemPresentation is unsupported for non-local-page modes and performs no mutation', async () => {
      const remote = document.createElement('enhanced-select') as EnhancedSelect;
      remote.updateConfig({ dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 6 } });
      (remote as any)._enableAcknowledgedDataLoadingForTest({ dataLoading: { protocol: 'acknowledged', searchMode: 'remote', fetchLimit: 6 } });
      document.body.appendChild(remote);
      await markReady(remote);
      const remoteBefore = (remote as any)._dataRequestCoordinator.getSnapshot().items.length;
      const remoteResult = await remote.refreshItemPresentation(localeResolver('fa'), { revision: 1 });
      expect(remoteResult).toEqual({ status: 'unsupported', reason: 'refreshItemPresentation supports acknowledged local-page pagination only' });
      expect((remote as any)._dataRequestCoordinator.getSnapshot().items.length).toBe(remoteBefore);

      const cursor = document.createElement('enhanced-select') as EnhancedSelect;
      cursor.updateConfig({ dataLoading: { protocol: 'acknowledged', searchMode: 'local', paginationMode: 'cursor', fetchLimit: 6 } });
      (cursor as any)._enableAcknowledgedDataLoadingForTest({ dataLoading: { protocol: 'acknowledged', searchMode: 'local', paginationMode: 'cursor', fetchLimit: 6 } });
      document.body.appendChild(cursor);
      await markReady(cursor);
      const cursorResult = await cursor.refreshItemPresentation(localeResolver('fa'), { revision: 1 });
      expect(cursorResult.status).toBe('unsupported');
    });

    it('M9: identity-changing and disabled-changing replacements are rejected without mutation', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      // Identity-changing: resolver returns a different value.
      const identityChanging: ItemPresentationResolver = (record) => {
        const item = record.item as LocalizedItem;
        return { item: { ...item, value: `${item.value}-renamed`, label: `${item.label}!` } };
      };
      const r1 = await select.refreshItemPresentation(identityChanging, { revision: 1 });
      expect(r1.status).toBe('invalid');
      expect(selectedLabel(select)).toBe('Kiwi');

      // Disabled-changing: flips disabled semantics.
      const disabledChanging: ItemPresentationResolver = (record) => ({
        item: { ...(record.item as LocalizedItem), label: `${record.label}*`, disabled: true },
      });
      const r2 = await select.refreshItemPresentation(disabledChanging, { revision: 2 });
      expect(r2.status).toBe('invalid');
      expect((coordinatorItems(select) as LocalizedItem[]).find((i) => i.value === 'i')!.label).toBe('Kiwi');
    });

    it('M10: equal-length snapshots with different identities cannot contaminate one another', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);
      // A resolver that tries to inject a DIFFERENT identity at the same slot
      // (equal length, wrong identity) must be rejected.
      const slotSwap: ItemPresentationResolver = (record) => {
        const item = record.item as LocalizedItem;
        // Swap identity deterministically (equal length preserved).
        const ident = item.value === 'a' ? 'b' : item.value === 'b' ? 'a' : item.value;
        return { item: { ...item, value: ident, label: FA_LABELS[item.value] ?? item.label } };
      };
      const r = await select.refreshItemPresentation(slotSwap, { revision: 1 });
      expect(r.status).toBe('invalid');
      // No contamination: identities unchanged, still EN.
      expect((coordinatorItems(select) as LocalizedItem[]).map((i) => i.value)).toEqual(EN.slice(0, 18).map((i) => i.value));
      expect(selectedLabel(select)).toBe('Kiwi');
    });

    it('M11 (deterministic): overlapping refresh revisions settle and the newest valid (different) locale wins', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      // First locale is FA, final requested/winning locale is EN — the two ends
      // differ so convergence is unambiguous. rev1 is issued on an idle
      // instance and its projection is genuinely in flight (projector.inFlight)
      // when rev2/rev3 are issued, so they are deterministically QUEUED and the
      // newest-valid drain logic is exercised (not a no-op fast path).
      const first = localeResolver('fa');
      const middle = localeResolver('fa');
      const last = localeResolver('en');

      const rev1 = settleWithin(select.refreshItemPresentation(first, { revision: 1 }), 'rev1');
      // rev1's applyRefreshRevision is synchronous up to project() (which sets
      // inFlight before returning), so the projector is already in flight here.
      expect((select as any)._acknowledged.acknowledgedProjectionPending).toBe(true);
      const rev2 = settleWithin(select.refreshItemPresentation(middle, { revision: 2 }), 'rev2');
      const rev3 = settleWithin(select.refreshItemPresentation(last, { revision: 3 }), 'rev3');

      const [r1, r2, r3] = await Promise.all([rev1, rev2, rev3]);
      // rev1 may apply then be superseded (stale) or report applied; rev2 is
      // strictly superseded by rev3 → stale; rev3 (newest, EN) must apply.
      expect(['applied', 'stale']).toContain(r1.status);
      expect(r2.status).toBe('stale');
      expect(r3).toEqual({ status: 'applied', revision: 3 });

      // Exact final labels are observable: EN for every accepted record.
      const accepted = coordinatorItems(select) as LocalizedItem[];
      expect(accepted).toHaveLength(18);
      expect(accepted.every((i) => i.label === EN.find((e) => e.value === i.value)!.label)).toBe(true);
      expect(selectedLabel(select)).toBe('Kiwi');
    });

    it('settles a refresh queued during an ordinary pagination projection', async () => {
      const select = createLocalPageSelect(EN);
      const loads = collectLoads(select);
      await markReady(select);
      await loadCumulativePage(select, loads, EN.slice(0, 12), 'succeeded');
      select.setSelectedValues(['a']);

      // Begin a load-more request, then dispatch its completion WITHOUT
      // awaiting, and queue the refresh SYNCHRONOUSLY in the same tick so the
      // pagination projection is observed strictly in flight (pending=true) —
      // no microtask boundary lets it settle before the refresh is queued.
      await (select as any)._loadMoreItems('manual');
      await vi.waitFor(() => { if (!loads.length) throw new Error('waiting for loadMore'); }, { timeout: 2000 });
      const request = loads[loads.length - 1].request;
      const acceptResult = (select as any)._acceptDataRequestForTest({
        requestId: request.requestId,
        queryGeneration: request.queryGeneration,
        status: 'succeeded',
        items: EN.slice(0, 18),
        hasMore: true,
      });
      expect(acceptResult).toBe('accepted');
      // Projection is in flight synchronously (no await since accept).
      expect((select as any)._acknowledged.acknowledgedProjectionPending).toBe(true);
      // Queue the refresh while the PAGINATION projection (not a refresh) is in
      // flight — synchronously, before any microtask lets it settle.
      const refresh = settleWithin(
        select.refreshItemPresentation(localeResolver('fa'), { revision: 1 }),
        'refresh-during-pagination',
        5000,
      );

      const result = await refresh;
      expect(result).toEqual({ status: 'applied', revision: 1 });
      await awaitProjectionSettled(select);
      const accepted = coordinatorItems(select) as LocalizedItem[];
      expect(accepted).toHaveLength(18);
      expect(accepted.every((i) => i.label === FA_LABELS[i.value])).toBe(true);
      expect(selectedLabel(select)).toBe(FA_LABELS.a);
    });

    it('settles a refresh queued while a previously queued refresh is being drained', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      // rev1 is issued on an idle instance and its projection is in flight.
      // rev2 is then QUEUED (a pending refresh retained behind rev1). While rev2
      // is being DRAINED (refreshSettling=true), rev3 is issued from inside
      // rev2's resolver — i.e. genuinely *during the drain*, not merely queued
      // behind the in-flight projection. Only the drain loop re-checking the
      // retained pending after each apply lets rev3 settle.
      const rev1 = settleWithin(select.refreshItemPresentation(localeResolver('fa'), { revision: 1 }), 'r1');
      expect((select as any)._acknowledged.acknowledgedProjectionPending).toBe(true);

      const rev3Promise: { current: Promise<PresentationRefreshResult> | null } = { current: null };
      let firedRev3 = false;
      const rev2Resolver: ItemPresentationResolver = (record) => {
        // Fire rev3 synchronously the first time rev2's staging runs (i.e.
        // while rev2 is being applied inside the drain loop).
        if (!firedRev3) {
          firedRev3 = true;
          rev3Promise.current = settleWithin(
            select.refreshItemPresentation(localeResolver('en'), { revision: 3 }),
            'r3',
            5000,
          );
        }
        const item = record.item as LocalizedItem;
        const nextLabel = FA_LABELS[item.value];
        if (nextLabel === record.label) return { unchanged: true };
        return { item: { ...item, label: nextLabel } };
      };
      const rev2 = settleWithin(select.refreshItemPresentation(rev2Resolver, { revision: 2 }), 'r2', 5000);

      const results = await Promise.all([rev1, rev2]);
      expect(firedRev3).toBe(true);
      expect(rev3Promise.current).not.toBeNull();
      // rev3 was reached only through a second drain iteration.
      const r3 = await rev3Promise.current!;
      expect(results).toHaveLength(2);
      expect(r3).toEqual({ status: 'applied', revision: 3 });
      await awaitProjectionSettled(select);
      const accepted = coordinatorItems(select) as LocalizedItem[];
      expect(accepted.every((i) => i.label === EN.find((e) => e.value === i.value)!.label)).toBe(true);
    });

    it('settles a pending refresh as stale when the dataset is replaced while it is pending', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      // rev1 applies/in-flight; rev2 queued. A replacement supersedes rev2.
      const rev1 = settleWithin(select.refreshItemPresentation(localeResolver('fa'), { revision: 1 }), 'r1');
      expect((select as any)._acknowledged.acknowledgedProjectionPending).toBe(true);
      const rev2 = settleWithin(select.refreshItemPresentation(localeResolver('en'), { revision: 2 }), 'r2', 5000);
      const replace = select.replaceDataSet({
        items: [{ value: 'x', label: 'Xigua' }, { value: 'y', label: 'Yam' }],
        initialPage: 1,
        hasMore: false,
      });
      const [r1, r2, rr] = await Promise.all([rev1, rev2, replace]);
      // Every promise MUST settle — that is the non-negotiable invariant here.
      expect(['applied', 'stale']).toContain(r1.status);
      expect(['applied', 'stale', 'invalid']).toContain(r2.status);
      expect(['applied', 'stale', 'invalid']).toContain(rr.status);
      // Coherence of outcomes:
      //  - if the replacement was refused (a projection was in flight) the
      //    queued refresh is drained after it → rev2 may still apply; and
      //  - if the replacement applied, the queued refresh was superseded → stale.
      if (rr.status === 'applied') {
        expect(r2.status).toBe('stale');
      }
      await awaitProjectionSettled(select);
    });

    it('settles a pending refresh as stale when the component disconnects while it is pending', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      const rev1 = settleWithin(select.refreshItemPresentation(localeResolver('fa'), { revision: 1 }), 'r1');
      expect((select as any)._acknowledged.acknowledgedProjectionPending).toBe(true);
      const rev2 = settleWithin(select.refreshItemPresentation(localeResolver('en'), { revision: 2 }), 'r2', 5000);
      // Disconnect while rev2 is queued; it must settle (stale), not hang.
      select.remove();
      const [r1, r2] = await Promise.all([rev1, rev2]);
      expect(['applied', 'stale']).toContain(r1.status);
      expect(r2.status).toBe('stale');
    });

    it('M12: refresh and replacement remain coherent during projection settlement', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      // Kick a refresh, and immediately request a replacement while the
      // refresh projection may be settling. Regardless of interleaving, the
      // final accepted dataset must equal exactly one of the two operations.
      const refreshP = select.refreshItemPresentation(localeResolver('fa'), { revision: 1 });
      const replaceP = select.replaceDataSet({
        items: [{ value: 'x', label: 'Xigua' }, { value: 'y', label: 'Yam' }],
        initialPage: 1,
        hasMore: false,
      });
      const [refreshResult, replaceResult] = await Promise.all([refreshP, replaceP]);

      const accepted = coordinatorItems(select) as LocalizedItem[];
      if (replaceResult.status === 'applied') {
        // Replacement won: exactly its dataset is authoritative.
        expect(accepted.map((i) => i.value)).toEqual(['x', 'y']);
      } else {
        // Replacement was refused (stale during settle): refresh's 18 remain.
        expect(accepted).toHaveLength(18);
      }
      expect(refreshResult.status === 'applied' || refreshResult.status === 'stale').toBe(true);
    });
  });

  describe('refresh performance (#144 measurement)', () => {
    // Synchronous staging cost vs. total projection-settlement duration for
    // refreshItemPresentation at the mandated sizes. Measurements are printed
    // (and asserted only loosely) so the numbers are visible in CI logs without
    // making the run flaky on shared runners.
    for (const size of [60, 600, 1000]) {
      it(`measures refresh of ${size} accepted items`, async () => {
        const seed: LocalizedItem[] = Array.from({ length: size }, (_, i) => ({
          value: `v${i}`,
          label: `Item ${i}`,
        }));
        const select = createLocalPageSelect(seed);
        await markReady(select);

        const resolver: ItemPresentationResolver = (record) => {
          const item = record.item as LocalizedItem;
          return { item: { ...item, label: `${item.label} \u2713` } };
        };

        const totalStart = performance.now();
        const result = await select.refreshItemPresentation(resolver, { revision: 1 });
        const totalMs = performance.now() - totalStart;

        expect(result).toEqual({ status: 'applied', revision: 1 });
        expect((coordinatorItems(select) as LocalizedItem[]).length).toBe(size);
        // Informational: staging is synchronous within the coordinator; the
        // awaited promise additionally covers projection settlement.
        // eslint-disable-next-line no-console
        console.log(
          `[#144 perf] size=${size} refresh_settle_total_ms=${totalMs.toFixed(2)}`,
        );
        // Guard against pathological regressions only (very generous bound).
        expect(totalMs).toBeLessThan(size * 50);
      });
    }
  });
});
