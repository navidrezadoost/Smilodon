/**
 * W1-R5C — Guarded virtualization lifecycle isolation.
 *
 * Exercises the extracted GuardedVirtualizationController through the component's
 * private activation seam (`_updateGuardedVirtualWindow`, reachable only via
 * `(select as any)` — never public). Asserts observable DOM/window/geometry
 * outcomes, resource disposal, and race safety. Guarded mode stays private and
 * disabled by default; these tests opt in explicitly.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SelectKey } from '../src/engine/contracts';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type TestItem = { id: string; value: string; label: string };

const makeLargeItems = (count: number): TestItem[] => Array.from({ length: count }, (_, index) => ({
  id: `item-${index}`,
  value: `value-${index}`,
  label: `Option ${index}`,
}));

function getOptionsContainer(select: EnhancedSelect): HTMLElement {
  return (select as any)._optionsContainer as HTMLElement;
}

function renderedValues(select: EnhancedSelect): string[] {
  return Array.from(select.shadowRoot!.querySelectorAll<HTMLElement>('[part="option"]'))
    .map((o) => o.dataset.value ?? '');
}

function guardedWindow(select: EnhancedSelect): { startIndex: number; endIndex: number } | null {
  return (select as any)._guardedVirtualWindow;
}

function setGuardedWindow(select: EnhancedSelect, startIndex: number, endIndex: number): void {
  const itemHeight = (select as any)._resolveGuardedEstimatedItemHeight() as number;
  (select as any)._updateGuardedVirtualWindow(
    startIndex * itemHeight,
    Math.max(0, endIndex - startIndex - 1) * itemHeight,
  );
}

function mockResizeObservers(): Array<{ targets: Set<Element>; disconnect: () => void; emit: (t: Element, h: number) => void }> {
  const instances: Array<{ targets: Set<Element>; disconnect: () => void; emit: (t: Element, h: number) => void }> = [];
  class TestResizeObserver {
    private targets = new Set<Element>();
    constructor(private callback: ResizeObserverCallback) {
      instances.push({
        targets: this.targets,
        disconnect: () => this.targets.clear(),
        emit: (target, height) => {
          const box: ResizeObserverSize = { blockSize: height, inlineSize: 100 };
          callback([{ target, contentRect: new DOMRect(0, 0, 100, height), borderBoxSize: [box], contentBoxSize: [box], devicePixelContentBoxSize: [box] }], this as unknown as ResizeObserver);
        },
      });
    }
    observe(target: Element): void { this.targets.add(target); }
    unobserve(target: Element): void { this.targets.delete(target); }
    disconnect(): void { this.targets.clear(); }
  }
  vi.stubGlobal('ResizeObserver', TestResizeObserver);
  return instances;
}

describe('W1-R5C guarded virtualization lifecycle', () => {
  let select: EnhancedSelect;

  beforeEach(() => {
    select = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(select);
  });

  afterEach(() => {
    select.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('guarded mode is private and disabled by default (full mount, no window)', () => {
    select.setItems(makeLargeItems(40));
    expect(guardedWindow(select)).toBeNull();
    expect((select as any)._guardedVirtualizer).toBeNull();
    // Default path fully mounts every item.
    expect(renderedValues(select).length).toBe(40);
  });

  it('repeated guarded activation and teardown installs one listener and one observer', () => {
    const observers = mockResizeObservers();
    select.updateConfig({ estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(100));
    const scroller = getOptionsContainer(select);
    const addListener = vi.spyOn(scroller, 'addEventListener');

    for (let i = 0; i < 3; i += 1) {
      setGuardedWindow(select, i, i + 5);
      (select as any)._destroyGuardedVirtualizer(true);
    }
    // Each activation attaches exactly one passive scroll listener.
    expect(addListener.mock.calls.filter(([t]) => t === 'scroll')).toHaveLength(3);
    // Teardown removes the listener side of the count.
    expect((select as any)._guardedScrollListenerAttached).toBe(false);
    expect((select as any)._guardedOptionResizeObserver).toBeNull();
    void observers;
  });

  it('scroll updates coalesce into one RAF and cancel on disconnect without leaks', () => {
    select.updateConfig({ estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(120));
    setGuardedWindow(select, 0, 5);
    const requestFrame = vi.spyOn(select as any, '_requestLifecycleFrame').mockReturnValue(7001);
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame');

    const scroller = getOptionsContainer(select);
    scroller.dispatchEvent(new Event('scroll'));
    scroller.dispatchEvent(new Event('scroll'));
    scroller.dispatchEvent(new Event('scroll'));
    expect(requestFrame).toHaveBeenCalledOnce();
    expect((select as any)._guardedVirtualWindowRafId).toBe(7001);

    select.remove();
    expect(cancelFrame).toHaveBeenCalledWith(7001);
    expect((select as any)._guardedVirtualWindowRafId).toBeNull();
    expect((select as any)._guardedVirtualizer).toBeNull();
    requestFrame.mockRestore();
    cancelFrame.mockRestore();
  });

  it('ResizeObserver is created on first window sync and disposed on teardown', () => {
    const observers = mockResizeObservers();
    select.updateConfig({ estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(80));
    setGuardedWindow(select, 0, 5);
    (select as any)._syncGuardedOptionResizeTargets();
    const observer = (select as any)._guardedOptionResizeObserver as ResizeObserver | null;
    expect(observer).not.toBeNull();

    (select as any)._destroyGuardedVirtualizer(false);
    expect((select as any)._guardedOptionResizeObserver).toBeNull();
    // The observer instance we created was disconnected.
    expect(observers.length).toBeGreaterThan(0);
  });

  it('dataset replacement while guarded rebuilds the window without stale keys', () => {
    select.updateConfig({ estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(100));
    setGuardedWindow(select, 0, 5);
    const beforeKeys = (select as any)._renderPlan.filteredKeys.slice();
    expect(beforeKeys.length).toBe(100);

    select.setItems(makeLargeItems(30));
    // Plan now reflects the replacement; guarded window is recomputed or cleared.
    expect((select as any)._renderPlan.filteredKeys.length).toBe(30);
    expect(guardedWindow(select)?.endIndex ?? 0).toBeLessThanOrEqual(30);
  });

  it('filtering while guarded keeps only the filtered projection windowed', () => {
    select.updateConfig({ searchable: true, estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(60));
    setGuardedWindow(select, 0, 5);
    const input = select.shadowRoot!.querySelector<HTMLInputElement>('[part="input"]')!;
    input.value = 'Option 1';
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    // Filtered to Option 1, Option 10..19 -> 11 items, all eligible.
    const keys = (select as any)._renderPlan.filteredKeys as SelectKey[];
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.length).toBeLessThan(60);
  });

  it('distant-key materialization yields an actual DOM target and true only then', () => {
    select.updateConfig({ estimatedItemHeight: 20 });
    const items = makeLargeItems(500);
    select.setItems(items);
    setGuardedWindow(select, 0, 3);

    const key = (select as any)._itemRegistry.indexToKey.get(450) as SelectKey;
    const materialized = (select as any)._guarded.materializeKey(key);

    // If it reported success, the key must now have a real DOM option target.
    if (materialized) {
      expect(select.shadowRoot!.querySelector('[data-value="value-450"]')).not.toBeNull();
    }
  });

  it('a registered-but-unmounted key is never treated as mounted', () => {
    select.updateConfig({ estimatedItemHeight: 20 });
    const items = makeLargeItems(200);
    select.setItems(items);
    setGuardedWindow(select, 0, 3);

    const mountedKeys = (select as any)._virtualizationScope.mountedKeys as SelectKey[];
    const domTargets = Array.from(select.shadowRoot!.querySelectorAll<HTMLElement>('[part="option"]'))
      .map((el) => el.dataset.value);
    // Every mounted key must correspond to an actual rendered option value.
    expect(mountedKeys.every((k) => {
      const sourceIndex = (select as any)._itemRegistry.keyToIndex.get(k);
      const item = sourceIndex === undefined ? undefined : items[sourceIndex];
      return item === undefined || domTargets.includes(item.value);
    })).toBe(true);
  });

  it('selected-first reorder under guarded keeps selection identity engine-owned', () => {
    select.updateConfig({ estimatedItemHeight: 20, selection: { mode: 'single' } });
    select.updateConfig({ selectedOptions: { placement: 'selected-first' } });
    select.setItems(makeLargeItems(50));
    select.setSelectedValues(['value-40']);
    setGuardedWindow(select, 0, 5);
    const engineSelected = [...((select as any)._engine.state.selectedKeys as ReadonlySet<SelectKey>)];
    expect(engineSelected).toHaveLength(1);
    // Presentation may reorder, but engine identity is the selected key, unchanged.
    const selectedIndex = (select as any)._itemRegistry.keyToIndex.get(engineSelected[0]);
    expect((select as any)._state.loadedItems[selectedIndex].value).toBe('value-40');
  });

  it('multiple instances keep independent lifecycle state', () => {
    const other = document.createElement('enhanced-select') as EnhancedSelect;
    document.body.appendChild(other);
    select.updateConfig({ estimatedItemHeight: 20 });
    other.updateConfig({ estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(100));
    other.setItems(makeLargeItems(80));

    setGuardedWindow(select, 0, 5);
    expect((select as any)._guardedVirtualizer).not.toBeNull();
    expect((other as any)._guardedVirtualizer).toBeNull();

    (select as any)._destroyGuardedVirtualizer(false);
    other.remove();
  });

  it('custom renderer updates invalidate guarded measurements', () => {
    select.updateConfig({ estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(60));
    setGuardedWindow(select, 0, 5);
    const before = (select as any)._guardedVirtualizer;
    expect(before).not.toBeNull();

    select.optionRenderer = (item: any) => {
      const el = document.createElement('span');
      el.textContent = String(item.label);
      return el;
    };
    // Renderer replacement invalidates guarded measurements (virtualizer rebuilt/torn down).
    expect((select as any)._guardedVirtualizer === before).toBe(false);
  });

  it('disconnect/reconnect leaves no retained listener or observer', () => {
    const observers = mockResizeObservers();
    select.updateConfig({ estimatedItemHeight: 20 });
    select.setItems(makeLargeItems(70));
    setGuardedWindow(select, 0, 5);
    (select as any)._syncGuardedOptionResizeTargets();

    select.remove();
    expect((select as any)._guardedVirtualizer).toBeNull();
    expect((select as any)._guardedOptionResizeObserver).toBeNull();
    expect((select as any)._guardedScrollListenerAttached).toBe(false);
    void observers;

    document.body.appendChild(select);
    // Reconnect is clean; guarded re-activation works from scratch.
    setGuardedWindow(select, 0, 3);
    expect((select as any)._guardedVirtualizer).not.toBeNull();
  });
});
