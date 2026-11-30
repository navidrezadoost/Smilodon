import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import type { SelectKey } from '../src/engine/contracts';

/**
 * W1-R3B — Selection reconciliation characterization.
 *
 * Pins the OBSERVABLE contract at the engine + projection boundary for every
 * reconciliation scenario in the directive. Expected values are written
 * independently (literal), never derived from the implementation under test.
 *
 * These snapshots are captured on the W1-R3A baseline FIRST (Step 3), then the
 * identical spec must pass byte-for-byte after the W1-R3B extraction.
 */

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type Item = { id: string; value: string; label: string; disabled?: boolean };
const items = (): Item[] => [
  { id: 'a', value: 'Apple', label: 'Apple' },
  { id: 'b', value: 'Banana', label: 'Banana' },
  { id: 'c', value: 'Cherry', label: 'Cherry' },
];

function engineSelected(sel: EnhancedSelect): string[] {
  return [...((sel as any)._engine.state.selectedKeys as ReadonlySet<SelectKey>)].map(String).sort();
}
function engineActive(sel: EnhancedSelect): string | null {
  const k = (sel as any)._engine.state.activeKey as SelectKey | null;
  return k === null ? null : String(k);
}
function projIndices(sel: EnhancedSelect): number[] {
  return [...((sel as any)._state.selectedIndices as Set<number>)].sort((x, y) => x - y);
}
function projItems(sel: EnhancedSelect): string[] {
  return [...((sel as any)._state.selectedItems as Map<number, unknown>).values()].map((i: any) => i?.value ?? String(i));
}
function projActive(sel: EnhancedSelect): number {
  return (sel as any)._state.activeIndex as number;
}
/** Full reconciliation snapshot — the exact tuple a transition publishes. */
function snap(sel: EnhancedSelect) {
  return {
    engineSelected: engineSelected(sel),
    engineActive: engineActive(sel),
    projIndices: projIndices(sel),
    projItems: projItems(sel),
    projActive: projActive(sel),
  };
}
function click(sel: EnhancedSelect, index: number): void {
  const opt = sel.shadowRoot?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  expect(opt).toBeTruthy();
  opt!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
}

describe('W1-R3B reconciliation characterization', () => {
  let sel: EnhancedSelect;
  beforeEach(() => {
    sel = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(sel);
  });
  afterEach(() => { sel.remove(); });

  it('S1 identity: stable keys retain selection across reorder + filtering', () => {
    sel.updateConfig({ selection: { mode: 'multi' } });
    sel.setItems(items());
    click(sel, 1); // Banana
    expect(snap(sel)).toMatchObject({ engineSelected: ['b'], projIndices: [1], projItems: ['Banana'] });

    // Reorder: b moves to index 0
    sel.setItems([items()[1], items()[0], items()[2]]);
    expect(snap(sel)).toMatchObject({ engineSelected: ['b'], projIndices: [0], projItems: ['Banana'] });

    // Filter to just b + c (b remains, index 0)
    sel.setItems([items()[1], items()[2]]);
    expect(snap(sel)).toMatchObject({ engineSelected: ['b'], projIndices: [0], projItems: ['Banana'] });
  });

  it('S2 detached records: selection survives, projection excludes, values stay resolvable', () => {
    sel.updateConfig({ selection: { mode: 'multi' } });
    sel.setItems(items());
    click(sel, 0); // Apple
    sel.setItems([]); // detach all
    expect(engineSelected(sel)).toEqual(['a']);
    expect(projIndices(sel)).toEqual([]); // not present in registry
    expect(projItems(sel)).toEqual([]);
    expect(sel.getSelectedValues()).toEqual(['Apple']); // resolved from cache
  });

  it('S3 reappearance: updated registry record reflected, identity unchanged', () => {
    sel.setItems([items()[0]]);
    click(sel, 0); // Apple
    sel.setItems([]); // detach
    const replacement = { id: 'a', value: 'Apple2', label: 'Apple Two' };
    sel.setItems([replacement]);
    expect(engineSelected(sel)).toEqual(['a']);
    expect(projIndices(sel)).toEqual([0]);
    expect(sel.getSelectedValues()).toEqual(['Apple2']); // refreshed record
  });

  it('S4 clear + replace: exact published tuple', () => {
    sel.updateConfig({ selection: { mode: 'multi' } });
    sel.setItems(items());
    click(sel, 0); click(sel, 2);
    expect(snap(sel)).toMatchObject({ engineSelected: ['a', 'c'], projIndices: [0, 2] });
    sel.clear();
    expect(snap(sel)).toMatchObject({ engineSelected: [], projIndices: [], projItems: [] });
  });

  it('S5 active-key reconciliation after item removal', () => {
    sel.setItems(items());
    sel.open();
    const input = sel.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(engineActive(sel)).toBe('b');
    expect(projActive(sel)).toBe(1);
    // Remove b: engine clears active when the active key is no longer registered.
    sel.setItems([items()[0], items()[2]]);
    expect(engineActive(sel)).toBe(null);
    expect(projActive(sel)).toBe(-1);
  });

  it('S6 disabled item changes: active disabled -> cleared per engine policy', () => {
    const withDisabled: Item[] = [
      { id: 'a', value: 'Apple', label: 'Apple' },
      { id: 'b', value: 'Banana', label: 'Banana', disabled: true },
    ];
    sel.setItems(withDisabled);
    sel.open();
    const input = sel.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    // b is disabled so active lands on a
    expect(engineActive(sel)).toBe('a');
    // disabling a via new registry clears active if it was a
    sel.setItems([{ ...withDisabled[0], disabled: true }, withDisabled[1]]);
    expect(engineActive(sel)).toBe(null);
    expect(projActive(sel)).toBe(-1);
  });

  it('S7 duplicate-key policy: throw leaves prior state intact (atomicity)', () => {
    sel.updateConfig({ selection: { mode: 'multi' } });
    sel.setItems(items());
    click(sel, 0); // a
    const before = snap(sel);
    expect(() => sel.setItems([items()[0], { id: 'a', value: 'Dup', label: 'Dup' }])).toThrow();
    // prior registry + engine + projection unchanged
    expect(snap(sel)).toEqual(before);
    expect(sel.getSelectedValues()).toEqual(['Apple']);
  });

  it('S8 programmatic vs user selection: same engine identity, user event order', () => {
    sel.updateConfig({ selection: { mode: 'multi' } });
    sel.setItems(items());
    const order: string[] = [];
    sel.addEventListener('select', () => order.push('select'));
    sel.addEventListener('change', () => order.push('change'));
    click(sel, 0); // user
    expect(engineSelected(sel)).toEqual(['a']);
    expect(order).toEqual(['select', 'change']);
    // programmatic replacement to c only
    return sel.setSelectedValues(['Cherry']).then(() => {
      expect(engineSelected(sel)).toEqual(['c']);
      expect(projIndices(sel)).toEqual([2]);
    });
  });

  it('S9 required policy: clear keeps last required selection (engine governed)', () => {
    sel.updateConfig({ selection: { mode: 'single' } });
    sel.setItems(items());
    click(sel, 0);
    sel.setRequired(true);
    sel.clear();
    expect(engineSelected(sel)).toEqual(['a']);
    expect(projIndices(sel)).toEqual([0]);
  });

  it('S11 cache prune on deselect then detach: deselected record is not retained', () => {
    sel.updateConfig({ selection: { mode: 'multi' } });
    sel.setItems(items());
    click(sel, 0); // a
    click(sel, 2); // c
    click(sel, 0); // deselect a  -> selected = c only
    expect(engineSelected(sel)).toEqual(['c']);
    const cache = (sel as any)._selectedRecordCache as { has(k: SelectKey): boolean; size: number };
    // After deselect, a must already be pruned from the retained cache.
    expect(cache.has('a')).toBe(false);
    expect(cache.has('c')).toBe(true);
    // Detach all: c persists via cache; a must NOT reappear.
    sel.setItems([]);
    expect(sel.getSelectedValues()).toEqual(['Cherry']);
    expect(cache.has('a')).toBe(false);
  });

  it('S10 instance isolation: projections never cross-talk', () => {
    const other = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(other);
    try {
      sel.updateConfig({ selection: { mode: 'multi' } });
      other.updateConfig({ selection: { mode: 'multi' } });
      sel.setItems(items());
      other.setItems(items());
      click(sel, 0);
      click(other, 2);
      expect(snap(sel)).toMatchObject({ engineSelected: ['a'], projIndices: [0] });
      expect(snap(other)).toMatchObject({ engineSelected: ['c'], projIndices: [2] });
    } finally {
      other.remove();
    }
  });
});
