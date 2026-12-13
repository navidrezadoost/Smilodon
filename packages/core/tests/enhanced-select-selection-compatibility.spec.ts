import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import {
  SelectedRecordCache,
  assertActiveProjection,
  assertSelectionProjection,
  projectActive,
  projectSelection,
  resolveSelectedEntries,
  type RegistryView,
} from '../src/components/enhanced/selection-compatibility';
import { createItemRegistry } from '../src/engine/item-registry';
import { createDefaultItemAdapter } from '../src/engine/item-adapter';
import type { SelectKey } from '../src/engine/contracts';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type TestItem = { id: string; value: string; label: string; disabled?: boolean };

const makeItems = (): TestItem[] => [
  { id: 'a', value: 'APL', label: 'Apple' },
  { id: 'b', value: 'BAN', label: 'Banana' },
  { id: 'c', value: 'CHR', label: 'Cherry' },
];

function engineSelectedKeys(select: EnhancedSelect): SelectKey[] {
  return [...((select as any)._engine.state.selectedKeys as ReadonlySet<SelectKey>)];
}
function engineActiveKey(select: EnhancedSelect): SelectKey | null {
  return (select as any)._engine.state.activeKey;
}
function selectedIndices(select: EnhancedSelect): number[] {
  return [...((select as any)._state.selectedIndices as Set<number>)].sort((a, b) => a - b);
}
function selectedItems(select: EnhancedSelect): Map<number, unknown> {
  return (select as any)._state.selectedItems as Map<number, unknown>;
}
function activeIndex(select: EnhancedSelect): number {
  return (select as any)._state.activeIndex;
}
function inputElement(select: EnhancedSelect): HTMLInputElement {
  const input = select.shadowRoot?.querySelector<HTMLInputElement>('[part="input"]');
  expect(input).toBeTruthy();
  return input!;
}
function clickOption(select: EnhancedSelect, index: number): void {
  const option = select.shadowRoot?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  expect(option).toBeTruthy();
  option!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
}
function pressKey(select: EnhancedSelect, key: string): void {
  inputElement(select).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

// ---- pure-module test harness ------------------------------------------------
const adapter = createDefaultItemAdapter({
  getValue: (item: any) => item.value,
  getLabel: (item: any) => item.label,
  isDisabled: (item: any) => Boolean(item?.disabled),
  getGroupKey: () => null,
});

function registryOf(items: TestItem[]): RegistryView {
  return createItemRegistry(items, adapter) as unknown as RegistryView;
}

describe('W1-R3A selection compatibility projection', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
  });

  afterEach(() => {
    select.remove();
  });

  // A. Selection projection -----------------------------------------------------
  describe('A. selection projection', () => {
    it('projects engine selected keys to legacy indices and item snapshots (multi)', () => {
      select.updateConfig({ selection: { mode: 'multi' } });
      select.setItems(makeItems());
      clickOption(select, 0);
      clickOption(select, 2);

      expect(engineSelectedKeys(select)).toEqual(['a', 'c']);
      expect(selectedIndices(select)).toEqual([0, 2]);
      expect(selectedItems(select)).toEqual(new Map([
        [0, makeItems()[0]],
        [2, makeItems()[2]],
      ]));
    });

    it('pure projectSelection derives indices/items in engine iteration order', () => {
      const registry = registryOf(makeItems());
      const cache = new SelectedRecordCache();
      const keys = new Set<SelectKey>(['c', 'a']);
      const projection = projectSelection(keys, registry, cache);
      // Set preserves insertion (engine iteration) order: 'c'->2 first, then 'a'->0.
      expect([...projection.selectedIndices]).toEqual([2, 0]);
      expect(projection.selectedItems.get(0)).toEqual(makeItems()[0]);
      expect(projection.selectedItems.get(2)).toEqual(makeItems()[2]);
    });

    it('reconcileAndProject matches reconcile()+projectSelection() exactly', () => {
      const registry = registryOf(makeItems());
      const keys = new Set<SelectKey>(['c', 'a']);

      const separateCache = new SelectedRecordCache();
      separateCache.reconcile(keys, registry);
      const separate = projectSelection(keys, registry, separateCache);

      const fusedCache = new SelectedRecordCache();
      const fused = fusedCache.reconcileAndProject(keys, registry);

      expect([...fused.selectedIndices]).toEqual([...separate.selectedIndices]);
      expect(fused.selectedItems).toEqual(separate.selectedItems);
      // Cache contents must match the standalone reconcile result too.
      expect([...fusedCache.keys()].sort()).toEqual([...separateCache.keys()].sort());
    });

    it('reconcileAndProject retains detached keys in cache but excludes them from the projection', () => {
      const full = registryOf(makeItems());
      const partial = registryOf([makeItems()[0]]); // only 'a' currently loaded
      const cache = new SelectedRecordCache();
      cache.reconcile(new Set<SelectKey>(['a', 'c']), full); // seed 'a' and 'c'

      const projection = cache.reconcileAndProject(new Set<SelectKey>(['a', 'c']), partial);
      // Only loaded 'a' contributes index/item; detached 'c' is excluded but retained.
      expect([...projection.selectedIndices]).toEqual([0]);
      expect(cache.has('c')).toBe(true);
      // Deselecting a detached key prunes it on the next fuse.
      cache.reconcileAndProject(new Set<SelectKey>(['a']), partial);
      expect(cache.has('c')).toBe(false);
    });
  });

  // B. Active projection --------------------------------------------------------
  describe('B. active projection', () => {
    it('projects engine active key to activeIndex without altering selection', () => {
      select.setItems(makeItems());
      select.open();
      pressKey(select, 'ArrowDown');
      pressKey(select, 'ArrowDown');

      expect(engineActiveKey(select)).toBe('b');
      expect(activeIndex(select)).toBe(1);
      expect(engineSelectedKeys(select)).toEqual([]); // navigation did not select
    });

    it('pure projectActive maps key -> index and null -> -1', () => {
      const registry = registryOf(makeItems());
      expect(projectActive('c', registry).activeIndex).toBe(2);
      expect(projectActive(null, registry).activeIndex).toBe(-1);
      expect(projectActive('missing', registry).activeIndex).toBe(-1);
    });
  });

  // C. Reordering ---------------------------------------------------------------
  describe('C. reordering', () => {
    it('keeps selection and active identity stable under reorder and re-derives index', () => {
      select.setItems(makeItems());
      clickOption(select, 1); // select 'b'
      expect(selectedIndices(select)).toEqual([1]);

      const reordered = [makeItems()[1], makeItems()[0], makeItems()[2]]; // 'b' now index 0
      select.setItems(reordered);

      expect(engineSelectedKeys(select)).toEqual(['b']);
      expect(selectedIndices(select)).toEqual([0]);
      expect(selectedItems(select).get(0)).toEqual(reordered[0]);
    });

    it('keeps active identity stable under reorder', () => {
      select.setItems(makeItems());
      select.open();
      pressKey(select, 'ArrowDown'); // active 'a' (index 0)
      pressKey(select, 'ArrowDown'); // active 'b' (index 1)
      expect(engineActiveKey(select)).toBe('b');

      select.setItems([makeItems()[1], makeItems()[0], makeItems()[2]]); // 'b' index 0
      expect(engineActiveKey(select)).toBe('b');
      expect(activeIndex(select)).toBe(0);
    });
  });

  // D. Missing selected records -------------------------------------------------
  describe('D. missing selected records', () => {
    it('persists selection + resolves values while the selected record is detached', () => {
      select.setItems(makeItems());
      clickOption(select, 0); // select 'a'
      select.setItems([]); // detach all

      expect(engineSelectedKeys(select)).toEqual(['a']);
      expect(selectedIndices(select)).toEqual([]); // not present in registry
      expect(selectedItems(select)).toEqual(new Map());
      expect(select.getSelectedValues()).toEqual(['APL']); // resolved from cache
      expect(select.getSelectedItems()).toEqual([makeItems()[0]]);
    });

    it('pure resolveSelectedEntries falls back to retained cache', () => {
      const registry = registryOf([]); // empty
      const cache = new SelectedRecordCache();
      const retained = { key: 'a', item: makeItems()[0], index: 0, label: 'Apple', value: 'APL', disabled: false, groupKey: null };
      cache.retain('a', retained);
      const entries = resolveSelectedEntries(new Set<SelectKey>(['a']), registry, cache);
      expect(entries).toEqual([{ key: 'a', index: 0, item: makeItems()[0] }]);
    });
  });

  // E. Cache refresh and cleanup ------------------------------------------------
  describe('E. cache refresh and cleanup', () => {
    it('refreshes the retained record when a detached key reappears with a replacement', () => {
      select.setItems([makeItems()[0]]);
      clickOption(select, 0);
      select.setItems([]);

      const replacement = { id: 'a', value: 'NEW', label: 'New item' };
      select.setItems([replacement]);

      expect(engineSelectedKeys(select)).toEqual(['a']);
      expect(select.getSelectedValues()).toEqual(['NEW']);
      expect(select.getSelectedItems()).toEqual([replacement]);
    });

    it('prunes retained records on deselection and clearing', () => {
      select.updateConfig({ selection: { mode: 'multi' } });
      select.setItems(makeItems());
      clickOption(select, 0);
      clickOption(select, 1);
      clickOption(select, 0); // deselect 'a'

      expect(engineSelectedKeys(select)).toEqual(['b']);
      expect(selectedIndices(select)).toEqual([1]);

      select.clear();
      expect(engineSelectedKeys(select)).toEqual([]);
      expect(select.getSelectedValues()).toEqual([]);
      expect((select as any)._selectedRecordCache.size).toBe(0);
    });

    it('does not clear selected identity on unrelated data changes', () => {
      select.updateConfig({ selection: { mode: 'multi' } });
      select.setItems(makeItems());
      clickOption(select, 0);
      // Change an unrelated config that does not touch selection.
      select.updateConfig({ placeholder: 'Pick' });
      expect(engineSelectedKeys(select)).toEqual(['a']);
    });
  });

  // F. Duplicate-key policies ---------------------------------------------------
  describe('F. duplicate-key policies', () => {
    it('rejects a duplicate-key registry update and leaves the prior selection intact', () => {
      select.updateConfig({ selection: { mode: 'single' } });
      select.setItems(makeItems());
      clickOption(select, 0); // select 'a'
      expect(engineSelectedKeys(select)).toEqual(['a']);

      // NODE_ENV=test -> dev policy 'throw'; a duplicate must reject and not corrupt selection.
      const withDuplicate = [
        { id: 'a', value: 'APL', label: 'Apple' },
        { id: 'a', value: 'APL2', label: 'Apple2' },
      ];
      expect(() => select.setItems(withDuplicate)).toThrow();
      // Prior registry survived; projection/authority unchanged.
      expect(engineSelectedKeys(select)).toEqual(['a']);
      expect(select.getSelectedValues()).toEqual(['APL']);
    });
  });

  // G. Policy boundaries --------------------------------------------------------
  describe('G. policy boundaries', () => {
    it('projection cannot bypass maxSelections (engine drops the over-cap key)', () => {
      select.updateConfig({ selection: { mode: 'multi', maxSelections: 2 } });
      select.setItems(makeItems());
      clickOption(select, 0);
      clickOption(select, 1);
      clickOption(select, 2); // over cap

      expect(engineSelectedKeys(select).length).toBeLessThanOrEqual(2);
      expect(selectedIndices(select).length).toBe(engineSelectedKeys(select).length);
    });

    it('projection cannot bypass disabled items (disabled option never selected)', () => {
      const items: TestItem[] = [
        { id: 'a', value: 'APL', label: 'Apple' },
        { id: 'b', value: 'BAN', label: 'Banana', disabled: true },
      ];
      select.updateConfig({ selection: { mode: 'multi' } });
      select.setItems(items);
      clickOption(select, 0);
      clickOption(select, 1); // disabled -> no effect

      expect(engineSelectedKeys(select)).toEqual(['a']);
      expect(selectedIndices(select)).toEqual([0]);
    });

    it('projection cannot bypass required (clear keeps last required selection)', () => {
      select.updateConfig({ selection: { mode: 'single' } });
      select.setItems(makeItems());
      clickOption(select, 0);
      select.setRequired(true);
      select.clear();

      expect(engineSelectedKeys(select)).toEqual(['a']);
      expect(selectedIndices(select)).toEqual([0]);
    });
  });

  // H. Event parity -------------------------------------------------------------
  describe('H. event parity', () => {
    it('preserves change event detail and select-then-change ordering', () => {
      select.updateConfig({ selection: { mode: 'multi' } });
      select.setItems(makeItems());
      const order: string[] = [];
      const changes: any[] = [];
      select.addEventListener('select', () => order.push('select'));
      select.addEventListener('change', (e) => {
        order.push('change');
        changes.push((e as CustomEvent).detail);
      });

      clickOption(select, 1);

      expect(order).toEqual(['select', 'change']);
      // SM-201: pointer proposals carry additive `reason` provenance; the
      // selection payload itself is unchanged.
      expect(changes.at(-1)).toEqual({
        selectedItems: [makeItems()[1]],
        selectedValues: ['BAN'],
        selectedIndices: [1],
        reason: 'pointer',
      });
    });

    it('SM-201: user proposals carry a reason but no operationId', () => {
      select.updateConfig({ selection: { mode: 'multi' } });
      select.setItems(makeItems());
      const changes: any[] = [];
      select.addEventListener('change', (e) => changes.push((e as CustomEvent).detail));
      clickOption(select, 1);
      const detail = changes.at(-1);
      expect(detail.reason).toBe('pointer');
      expect('operationId' in detail).toBe(false);
    });

    it('preserves clear behavior: clear() empties selection and emits change', () => {
      select.setItems(makeItems());
      clickOption(select, 0);
      const events: string[] = [];
      select.addEventListener('change', () => events.push('change'));
      select.clear();
      // clear() dispatches CLEAR_SELECTION_REQUEST then emits change (the 'clear'
      // event is emitted only via the clear-control UI path, unchanged).
      expect(events).toContain('change');
      expect(engineSelectedKeys(select)).toEqual([]);
      expect(selectedIndices(select)).toEqual([]);
    });
  });

  // I. Compatibility assertions -------------------------------------------------
  describe('I. compatibility assertions', () => {
    it('detects a deliberately inconsistent selection projection', () => {
      const registry = registryOf(makeItems());
      // Claim index 1 selected but supply no matching selectedItem -> inconsistent.
      const projection = { selectedIndices: new Set([1]), selectedItems: new Map<number, unknown>() };
      expect(() => assertSelectionProjection(projection, new Set<SelectKey>(['b']), registry, 'test')).toThrow(
        /Selection projection failed/,
      );
    });

    it('detects a projection containing a key absent from the engine', () => {
      const registry = registryOf(makeItems());
      const projection = { selectedIndices: new Set([0]), selectedItems: new Map<number, unknown>([[0, makeItems()[0]]]) };
      expect(() => assertSelectionProjection(projection, new Set<SelectKey>(), registry, 'test')).toThrow(
        /Selection projection failed/,
      );
    });

    it('detects an inconsistent active projection', () => {
      const registry = registryOf(makeItems());
      expect(() => assertActiveProjection({ activeIndex: 2 }, 'a', registry, 'test')).toThrow(
        /Active projection failed/,
      );
    });

    it('accepts a consistent projection', () => {
      const registry = registryOf(makeItems());
      const projection = { selectedIndices: new Set([0]), selectedItems: new Map<number, unknown>([[0, makeItems()[0]]]) };
      expect(() => assertSelectionProjection(projection, new Set<SelectKey>(['a']), registry, 'test')).not.toThrow();
      expect(() => assertActiveProjection({ activeIndex: 1 }, 'b', registry, 'test')).not.toThrow();
    });
  });

  // J. Instance isolation -------------------------------------------------------
  describe('J. instance isolation', () => {
    it('does not share selected-record caches or projected state between instances', () => {
      const other = document.createElement('enhanced-select') as EnhancedSelect;
      document.body.appendChild(other);
      try {
        select.updateConfig({ selection: { mode: 'multi' } });
        other.updateConfig({ selection: { mode: 'multi' } });
        select.setItems(makeItems());
        other.setItems(makeItems());

        clickOption(select, 0);
        clickOption(other, 2);

        expect(engineSelectedKeys(select)).toEqual(['a']);
        expect(engineSelectedKeys(other)).toEqual(['c']);
        expect(selectedIndices(select)).toEqual([0]);
        expect(selectedIndices(other)).toEqual([2]);

        // Detach select's item; its cache retention must not leak to other.
        select.setItems([]);
        expect(select.getSelectedValues()).toEqual(['APL']);
        expect(other.getSelectedValues()).toEqual(['CHR']);
        expect((select as any)._selectedRecordCache).not.toBe((other as any)._selectedRecordCache);
      } finally {
        other.remove();
      }
    });
  });
});
