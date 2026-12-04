import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { resetSelectConfig } from '../src/config/global-config.js';
import type { ItemPresentationResolver } from '../src/data-loading/presentation-refresh.js';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type Item = { value: string; label: string };

function buildItems(count: number): Item[] {
  return Array.from({ length: count }, (_, index) => ({
    value: `k${index}`,
    label: `Label ${index}`,
  }));
}

function faResolver(calls: { count: number }): ItemPresentationResolver {
  return (record) => {
    calls.count += 1;
    return { item: { ...(record.item as Item), label: `FA ${record.value}` } };
  };
}

async function seedAll(select: EnhancedSelect, items: Item[]): Promise<void> {
  select.updateConfig({
    searchable: true,
    selection: { mode: 'multi', closeOnSelect: false },
    infiniteScroll: { enabled: true, pageSize: items.length, initialPage: 1 },
  });
  select.setItems(items.slice());
  (select as any)._enableAcknowledgedDataLoadingForTest(
    {
      dataLoading: { protocol: 'acknowledged', searchMode: 'local', paginationMode: 'page', fetchLimit: items.length },
      infiniteScroll: { pageSize: items.length, initialPage: 1 },
    },
    { hasMore: false },
  );
  document.body.appendChild(select);
  await (select as any)._setAcknowledgedDataLoadingReadyForTest();
}

describe('W1-P1.6 Issue #144 — presentation refresh performance (lightweight)', () => {
  beforeEach(() => resetSelectConfig());
  afterEach(() => {
    document.body.replaceChildren();
    resetSelectConfig();
  });

  for (const count of [60, 600, 1000]) {
    it(`refreshes ${count} accepted records with one resolver call each and bounded duration`, async () => {
      const select = document.createElement('enhanced-select') as EnhancedSelect;
      const items = buildItems(count);
      await seedAll(select, items);
      expect((select as any)._dataRequestCoordinator.getSnapshot().items).toHaveLength(count);

      const calls = { count: 0 };
      const started = performance.now();
      const result = await select.refreshItemPresentation(faResolver(calls), { revision: 1 });
      const durationMs = performance.now() - started;

      expect(result).toEqual({ status: 'applied', revision: 1 });
      // Exactly one resolver invocation per accepted record — no quadratic re-scan.
      expect(calls.count).toBe(count);
      const accepted = (select as any)._dataRequestCoordinator.getSnapshot().items as Item[];
      expect(accepted.every((item) => item.label === `FA ${item.value}`)).toBe(true);
      // Generous upper bound (CI-tolerant): refresh must not be quadratic at 1000 rows.
      expect(durationMs).toBeLessThan(5000);
      // eslint-disable-next-line no-console
      console.info(`[perf] refresh ${count} records: ${durationMs.toFixed(1)}ms`);
    });
  }
});
