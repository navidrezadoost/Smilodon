/**
 * W1-R5A — deterministic render-planning unit tests.
 *
 * Exercises the pure planner directly with independently-constructed expected
 * values (no reliance on the component). Covers empty/single/multi, filtering,
 * reordering, grouping, selected-first projection, stable key/index mappings,
 * missing records, duplicate keys, virtual windows, and projection purity.
 */
import { describe, expect, it } from 'vitest';
import type { SelectKey } from '../src/engine/contracts.js';
import {
  buildGroupedSource,
  buildLegacyRenderPlan,
  buildVirtualRenderPlan,
  type RenderPlanGroup,
} from '../src/components/enhanced/render-planning';

// Independent registry builder: given keys in source order, produce the maps the
// planner consumes (index → key, key → index). Duplicate keys resolve to the
// LAST occurrence for key→index, mirroring the item registry's winner semantics.
function lookups(keys: SelectKey[]) {
  const indexToKey = new Map<number, SelectKey>();
  const keyToIndex = new Map<SelectKey, number>();
  keys.forEach((key, index) => {
    indexToKey.set(index, key);
    keyToIndex.set(key, index); // later wins
  });
  return { indexToKey, keyToIndex };
}

function allIndices(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i);
}

describe('buildLegacyRenderPlan', () => {
  it('empty dataset yields an empty plan', () => {
    const plan = buildLegacyRenderPlan({
      ...lookups([]),
      filteredIndices: [],
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
    expect(plan.mode).toBe('legacy-full');
    expect(plan.filteredKeys).toEqual([]);
    expect(plan.filteredIndices).toEqual([]);
    expect(plan.intendedRenderKeys).toEqual([]);
    expect(plan.displayIndexByKey.size).toBe(0);
    expect(plan.sourceIndexByKey.size).toBe(0);
  });

  it('single item preserves source and display index 0', () => {
    const plan = buildLegacyRenderPlan({
      ...lookups(['a']),
      filteredIndices: [0],
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
    expect(plan.filteredKeys).toEqual(['a']);
    expect(plan.filteredIndices).toEqual([0]);
    expect(plan.displayIndexByKey.get('a')).toBe(0);
    expect(plan.sourceIndexByKey.get('a')).toBe(0);
  });

  it('multiple items keep source order when not selected-first', () => {
    const keys = ['a', 'b', 'c', 'd'];
    const plan = buildLegacyRenderPlan({
      ...lookups(keys),
      filteredIndices: allIndices(4),
      selectedKeys: new Set(['c']),
      projectSelectedFirst: false,
    });
    expect(plan.filteredKeys).toEqual(['a', 'b', 'c', 'd']);
    expect(plan.filteredIndices).toEqual([0, 1, 2, 3]);
    // display indexes are positions; source indexes are registry positions
    expect([...plan.displayIndexByKey]).toEqual([['a', 0], ['b', 1], ['c', 2], ['d', 3]]);
    expect([...plan.sourceIndexByKey]).toEqual([['a', 0], ['b', 1], ['c', 2], ['d', 3]]);
  });

  it('filtering produces a subset with remapped display indexes but original source indexes', () => {
    const keys = ['a', 'b', 'c', 'd', 'e'];
    // Pretend the filter selected source positions 1,3,4 → keys b,d,e
    const plan = buildLegacyRenderPlan({
      ...lookups(keys),
      filteredIndices: [1, 3, 4],
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
    expect(plan.filteredKeys).toEqual(['b', 'd', 'e']);
    expect(plan.filteredIndices).toEqual([1, 3, 4]);
    // display index is position within the filtered list
    expect(plan.displayIndexByKey.get('b')).toBe(0);
    expect(plan.displayIndexByKey.get('d')).toBe(1);
    expect(plan.displayIndexByKey.get('e')).toBe(2);
    // source index preserves the registry index
    expect(plan.sourceIndexByKey.get('b')).toBe(1);
    expect(plan.sourceIndexByKey.get('d')).toBe(3);
    expect(plan.sourceIndexByKey.get('e')).toBe(4);
  });

  it('selected-first projection moves selected to the front stably (flat list only)', () => {
    const keys = ['a', 'b', 'c', 'd'];
    const plan = buildLegacyRenderPlan({
      ...lookups(keys),
      filteredIndices: allIndices(4),
      selectedKeys: new Set(['b', 'd']),
      projectSelectedFirst: true,
    });
    // selected (b,d in original relative order) then unselected (a,c)
    expect(plan.filteredKeys).toEqual(['b', 'd', 'a', 'c']);
    // source indexes still point at original registry positions
    expect(plan.sourceIndexByKey.get('b')).toBe(1);
    expect(plan.sourceIndexByKey.get('d')).toBe(3);
    expect(plan.sourceIndexByKey.get('a')).toBe(0);
    expect(plan.sourceIndexByKey.get('c')).toBe(2);
    // display indexes are the NEW presented positions
    expect(plan.displayIndexByKey.get('b')).toBe(0);
    expect(plan.displayIndexByKey.get('d')).toBe(1);
    expect(plan.displayIndexByKey.get('a')).toBe(2);
    expect(plan.displayIndexByKey.get('c')).toBe(3);
  });

  it('selected-first is NOT applied when grouped presentation is present', () => {
    const keys = ['a', 'b', 'c'];
    const grouped: RenderPlanGroup[] = [
      { group: { label: 'G', options: [] }, groupIndex: 0, orderedKeys: ['a', 'b', 'c'] },
    ];
    const plan = buildLegacyRenderPlan({
      ...lookups(keys),
      filteredIndices: allIndices(3),
      groupedPresentation: grouped,
      selectedKeys: new Set(['c']),
      projectSelectedFirst: true,
    });
    // grouped order wins; not flat-selected-first
    expect(plan.filteredKeys).toEqual(['a', 'b', 'c']);
    expect(plan.groupedPresentation).toBe(grouped);
  });

  it('missing records (filtered index with no key) are dropped', () => {
    const plan = buildLegacyRenderPlan({
      ...lookups(['a', 'b']),
      filteredIndices: [0, 5, 1], // 5 has no key
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
    expect(plan.filteredKeys).toEqual(['a', 'b']);
    expect(plan.filteredIndices).toEqual([0, 1]);
    expect(plan.sourceIndexByKey.has(5 as any)).toBe(false);
  });

  it('duplicate keys resolve key→index to the winning (last) source index', () => {
    // source: a(0), b(1), a(2)  → key 'a' resolves to index 2
    const { indexToKey, keyToIndex } = lookups(['a', 'b', 'a']);
    expect(keyToIndex.get('a')).toBe(2);
    const plan = buildLegacyRenderPlan({
      indexToKey,
      keyToIndex,
      filteredIndices: [0, 1, 2],
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
    // filteredKeys preserves the presented order (a,b,a) from indexToKey
    expect(plan.filteredKeys).toEqual(['a', 'b', 'a']);
    // sourceIndexByKey uses the winning index for the duplicated key
    expect(plan.sourceIndexByKey.get('b')).toBe(1);
    expect(plan.sourceIndexByKey.get('a')).toBe(2);
  });

  it('reordering via filteredIndices reorders presented keys deterministically', () => {
    const keys = ['a', 'b', 'c'];
    const { indexToKey, keyToIndex } = lookups(keys);
    const plan = buildLegacyRenderPlan({
      indexToKey,
      keyToIndex,
      filteredIndices: [2, 0, 1],
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
    expect(plan.filteredKeys).toEqual(['c', 'a', 'b']);
    expect(plan.displayIndexByKey.get('c')).toBe(0);
    expect(plan.sourceIndexByKey.get('c')).toBe(2);
  });
});

describe('buildVirtualRenderPlan', () => {
  function basePlan(keys: string[]) {
    return buildLegacyRenderPlan({
      ...lookups(keys),
      filteredIndices: allIndices(keys.length),
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
  }

  it('windows intended render keys and filtered indices to [start,end)', () => {
    const plan = basePlan(['a', 'b', 'c', 'd', 'e']);
    const win = buildVirtualRenderPlan(plan, 1, 4, lookups(['a', 'b', 'c', 'd', 'e']).keyToIndex);
    expect(win.mode).toBe('virtual-window');
    expect(win.intendedRenderKeys).toEqual(['b', 'c', 'd']);
    expect(win.filteredIndices).toEqual([1, 2, 3]);
    // full ordering + maps retained
    expect(win.filteredKeys).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(win.displayIndexByKey.get('e')).toBe(4);
  });

  it('clamps out-of-range window bounds', () => {
    const plan = basePlan(['a', 'b', 'c']);
    const win = buildVirtualRenderPlan(plan, -5, 99, lookups(['a', 'b', 'c']).keyToIndex);
    expect(win.intendedRenderKeys).toEqual(['a', 'b', 'c']);
  });

  it('empty window yields no intended keys', () => {
    const plan = basePlan(['a', 'b']);
    const win = buildVirtualRenderPlan(plan, 2, 2, lookups(['a', 'b']).keyToIndex);
    expect(win.intendedRenderKeys).toEqual([]);
    expect(win.filteredIndices).toEqual([]);
  });
});

describe('buildGroupedSource', () => {
  const items = [{ id: 'x' }, { id: 'y' }, { id: 'z' }, { id: 'w' }];
  const keys = ['x', 'y', 'z', 'w'];

  it('maps group options to keys preserving group order', () => {
    const groups = [
      { label: 'One', options: [items[0], items[2]] }, // x,z
      { label: 'Two', options: [items[1]] },            // y
    ];
    const result = buildGroupedSource(groups, items, lookups(keys).indexToKey, new Set(), false);
    expect(result.map((g) => g.orderedKeys)).toEqual([['x', 'z'], ['y']]);
    expect(result.map((g) => g.groupIndex)).toEqual([0, 1]);
  });

  it('applies selected-first per group independently when requested', () => {
    const groups = [
      { label: 'One', options: [items[0], items[2]] }, // x,z
      { label: 'Two', options: [items[1], items[3]] }, // y,w
    ];
    const selected = new Set(['z', 'w']);
    const result = buildGroupedSource(groups, items, lookups(keys).indexToKey, selected, true);
    // per-group: selected moved to front; group order preserved
    expect(result.map((g) => g.orderedKeys)).toEqual([['z', 'x'], ['w', 'y']]);
  });

  it('drops options not present in loadedItems', () => {
    const groups = [{ label: 'One', options: [items[0], { id: 'ghost' }] }]; // only x resolvable
    const result = buildGroupedSource(groups, items, lookups(keys).indexToKey, new Set(), false);
    expect(result[0].orderedKeys).toEqual(['x']);
  });
});

describe('projection purity / determinism', () => {
  it('does not mutate inputs and returns fresh objects', () => {
    const keys = ['a', 'b', 'c'];
    const { indexToKey, keyToIndex } = lookups(keys);
    const filteredIndices = [0, 1, 2];
    const selectedKeys = new Set(['b']);
    const groupedPresentation: RenderPlanGroup[] = [];

    const snapIndex = new Map(indexToKey);
    const snapFiltered = [...filteredIndices];
    const snapSelected = new Set(selectedKeys);

    const plan1 = buildLegacyRenderPlan({
      indexToKey, keyToIndex, filteredIndices, groupedPresentation,
      selectedKeys, projectSelectedFirst: true,
    });
    const plan2 = buildLegacyRenderPlan({
      indexToKey, keyToIndex, filteredIndices, groupedPresentation,
      selectedKeys, projectSelectedFirst: true,
    });

    // inputs unchanged
    expect([...indexToKey]).toEqual([...snapIndex]);
    expect(filteredIndices).toEqual(snapFiltered);
    expect([...selectedKeys]).toEqual([...snapSelected]);
    expect(selectedKeys.size).toBe(1);

    // deterministic: same inputs → same outputs
    expect(plan1.filteredKeys).toEqual(plan2.filteredKeys);
    expect(plan1.filteredIndices).toEqual(plan2.filteredIndices);
    expect([...plan1.displayIndexByKey]).toEqual([...plan2.displayIndexByKey]);
    expect([...plan1.sourceIndexByKey]).toEqual([...plan2.sourceIndexByKey]);

    // fresh objects (not shared references to inputs)
    expect(plan1.filteredKeys).not.toBe(filteredIndices);
    expect(plan1.displayIndexByKey).not.toBe(plan2.displayIndexByKey);
    expect(plan1.intendedRenderKeys).not.toBe(plan1.filteredKeys);
  });

  it('buildVirtualRenderPlan does not mutate the previous plan', () => {
    const plan = buildLegacyRenderPlan({
      ...lookups(['a', 'b', 'c']),
      filteredIndices: [0, 1, 2],
      selectedKeys: new Set(),
      projectSelectedFirst: false,
    });
    const beforeKeys = [...plan.filteredKeys];
    const beforeIntended = [...plan.intendedRenderKeys];
    buildVirtualRenderPlan(plan, 1, 2, lookups(['a', 'b', 'c']).keyToIndex);
    expect(plan.filteredKeys).toEqual(beforeKeys);
    expect(plan.intendedRenderKeys).toEqual(beforeIntended);
  });
});
