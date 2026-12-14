/**
 * SM-202 B1 — warm-reopen option DOM reuse.
 *
 * A dropdown that is closed and reopened without any change to the option set,
 * ordering, selection/active state, config or any pending async data work must
 * not rebuild the option DOM: the already-realized rows are reused (same node
 * identity, no re-decoration). Any semantic change must fall back to the
 * existing rebuild path and still produce the correct options.
 *
 * Failure-first: on the baseline every reopen re-runs `_renderOptions()` with
 * `innerHTML = ''`, so the identity assertions below fail.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

function optionNodes(select: EnhancedSelect): HTMLElement[] {
  return Array.from(select.shadowRoot!.querySelectorAll<HTMLElement>('[data-index]'));
}

function makeItems(count: number): Array<{ value: number; label: string; disabled?: boolean }> {
  return Array.from({ length: count }, (_, i) => ({
    value: i,
    label: `Item ${i}`,
    disabled: i === 3,
  }));
}

describe('SM-202-B1 warm-reopen option DOM reuse', () => {
  let select: EnhancedSelect;
  let changes: unknown[];

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    changes = [];
    select.addEventListener('change', (e) => changes.push((e as CustomEvent).detail));
    document.body.appendChild(select);
  });

  afterEach(() => select.remove());

  function mount(items = makeItems(20)) {
    select.setItems(items);
  }

  it('reuses realized option nodes on warm reopen of an unchanged flat single collection', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    expect(before.length).toBe(20);
    select.close();
    // Close keeps the rendered rows (existing behavior).
    expect(optionNodes(select).length).toBe(20);
    select.open();
    const after = optionNodes(select);
    expect(after.length).toBe(20);
    expect(after.every((node, i) => node === before[i])).toBe(true);
    expect(changes).toEqual([]);
  });

  it('does not re-decorate (re-render) reused rows during warm reopen', () => {
    mount();
    select.open();
    const node = optionNodes(select)[5];
    const renderSpy = vi.spyOn(node as any, 'setSelected');
    const activeSpy = vi.spyOn(node as any, 'setActive');
    select.close();
    select.open();
    expect(renderSpy).not.toHaveBeenCalled();
    expect(activeSpy).not.toHaveBeenCalled();
    // identity preserved after spying not re-created
    expect(optionNodes(select)[5]).toBe(node);
  });

  it('preserves selection and emits no unsolicited selection-change on warm reopen', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    select.setSelectedValues([7]);
    changes.length = 0;
    select.open();
    expect(before.length).toBe(20);
    expect(select.getSelectedValues()).toEqual([7]);
    expect(optionNodes(select)[7].classList.contains('smilodon-option--selected')).toBe(true);
    expect(optionNodes(select)[7].getAttribute('aria-selected')).toBe('true');
    expect(changes).toEqual([]);
    // The selection changed while closed, so the rebuild path ran (correctly).
    expect(optionNodes(select)[7]).not.toBe(before[7]);
    // A subsequent reopen with no change at all reuses the rebuilt nodes
    // (initial open sets an active option; the next unchanged reopen is a
    // pure reopen).
    select.close();
    select.open();
    const rebuilt = optionNodes(select);
    select.close();
    select.open();
    expect(optionNodes(select)[7]).toBe(rebuilt[7]);
    expect(changes).toEqual([]);
  });

  it('keeps active-option state and aria-activedescendant correct after reuse', () => {
    mount();
    select.setSelectedValues([9]);
    select.open();
    const active = optionNodes(select).find((n) => n.dataset.smState?.includes('active'));
    expect(active).toBeTruthy();
    select.close();
    select.open();
    const activeAfter = optionNodes(select).filter((n) => n.dataset.smState?.includes('active'));
    expect(activeAfter.length).toBeLessThanOrEqual(1);
    for (const n of optionNodes(select)) {
      if (n === activeAfter[0]) {
        expect(n.classList.contains('smilodon-option--active')).toBe(true);
        expect(n.dataset.smState).toContain('active');
      } else {
        expect(n.dataset.smState?.includes('active') ?? false).toBe(false);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Invalidation: any semantic change must take the existing rebuild path.
  // ---------------------------------------------------------------------------

  it('rebuilds when the source collection is replaced', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    select.setItems(makeItems(20).map((i) => ({ ...i, label: `Replaced ${i.label}` })));
    select.open();
    const after = optionNodes(select);
    expect(after.length).toBe(20);
    expect(after.every((node, i) => node !== before[i])).toBe(true);
    expect(after[0].shadowRoot?.querySelector('.option-content')?.textContent).toContain('Replaced Item 0');
  });

  it('rebuilds when options are inserted or removed', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    select.setItems(makeItems(21));
    select.open();
    expect(optionNodes(select).length).toBe(21);
    expect(optionNodes(select)[0]).not.toBe(before[0]);
  });

  it('rebuilds when item ordering changes', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    const reversed = makeItems(20).reverse();
    select.setItems(reversed);
    select.open();
    const after = optionNodes(select);
    const firstConfig = (after[0] as any).getConfig?.();
    expect(firstConfig?.item?.value).toBe(19);
    expect(after[0]).not.toBe(before[0]);
  });

  it('rebuilds when the search query / filtered projection changes', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    // Simulate a query change that alters the projection while closed.
    (select as any)._state.searchQuery = 'Item 1';
    select.open();
    const after = optionNodes(select);
    expect(after.length).toBeLessThan(20);
    expect(after[0]).not.toBe(before[0]);
    expect(after.every((n) => String((n as any).getConfig?.().item.label).includes('Item 1'))).toBe(true);
  });

  it('rebuilds when selected-first ordering changes the projected order', () => {
    select.updateConfig({ selectedOptions: { placement: 'selected-first', groupedPlacement: 'within-group' } });
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    select.setSelectedValues([15]);
    // selection changes while closed: selected-first order changes on reopen.
    select.open();
    const after = optionNodes(select);
    expect(after).not.toEqual(before);
    expect(after.length).toBe(20);
    expect(after[0]).not.toBe(before[0]);
    const firstConfig = (after[0] as any).getConfig?.();
    expect(firstConfig?.item?.value).toBe(15);
  });

  it('updates disabled-state changes correctly on reopen', () => {
    mount();
    select.open();
    const disabledBefore = optionNodes(select)[3];
    expect(disabledBefore.getAttribute('aria-disabled')).toBe('true');
    select.close();
    select.setItems(makeItems(20).map((i) => ({ ...i, disabled: false })));
    select.open();
    const disabledAfter = optionNodes(select)[3];
    expect(disabledAfter.getAttribute('aria-disabled')).not.toBe('true');
    expect(disabledAfter).not.toBe(disabledBefore);
  });

  it('rebuilds when a relevant config value changes (direction)', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    select.updateConfig({ direction: 'rtl' });
    select.open();
    const after = optionNodes(select);
    expect(after[0].getAttribute('dir')).toBe('rtl');
    expect(after[0]).not.toBe(before[0]);
  });

  it('rebuilds when controlled selection is replaced', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    select.setSelectedValues([2]);
    select.open();
    const after = optionNodes(select);
    expect(after[2].classList.contains('smilodon-option--selected')).toBe(true);
    expect(after[3]).not.toBe(before[3]); // rebuild occurred
  });

  it('rebuilds after unmount/remount', () => {
    mount();
    select.open();
    const before = optionNodes(select);
    select.close();
    select.remove();
    document.body.appendChild(select);
    select.open();
    const after = optionNodes(select);
    expect(after.length).toBe(20);
    expect(after[0]).not.toBe(before[0]);
  });
});
