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

  describe('baseline reproduction: legacy setItems() does NOT refresh coherently', () => {
    it('setItems(seed-sized FA list) discards cumulative accepted pages (the reported bug)', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      // Consumer emulates the React prop-sync with only the initial seed.
      select.setItems(EN.slice(0, 6).map((item) => ({ ...item, label: FA_LABELS[item.value] })));

      // Defect: coordinator keeps 18 accepted records but the registry drops to 6,
      // and the coordinator still holds the OLD (English) label — divergence.
      expect(coordinatorItems(select)).toHaveLength(18);
      expect(registryRecords(select)).toHaveLength(6);
    });

    it('setItems(full FA list) rebuilds the view but leaves the coordinator on the old locale (divergence)', async () => {
      const select = createLocalPageSelect(EN);
      await loadThreePagesWithSelection(select);

      select.setItems(EN.slice(0, 18).map((item) => ({ ...item, label: FA_LABELS[item.value] })));

      const accepted = coordinatorItems(select) as LocalizedItem[];
      // Registry refreshed, coordinator not: labels disagree.
      expect(accepted.find((i) => i.value === 'i')!.label).toBe('Kiwi');
      expect(registryRecords(select).find((r) => r.key === 'i')!.label).toBe(FA_LABELS.i);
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
});
