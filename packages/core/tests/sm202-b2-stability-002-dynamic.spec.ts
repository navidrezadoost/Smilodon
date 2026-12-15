/**
 * TL-SM202-B2-STABILITY-002 — Step C (diagnostic, NOT a permanent identity).
 *
 * Dynamic disabled-state update mid-chunk through the SUPPORTED item-update
 * API (`select.setItems(items)` with a toggled `disabled` flag) while the
 * chunked render is incomplete. Two rows are targeted:
 *
 *   (a) a row already MOUNTED in chunk 1 (index 10), and
 *   (b) a row that belongs to a LATER chunk and is not yet realized (index 244).
 *
 * The spec first records HOW the supported API reacts mid-chunk (does the
 * update start a new render cycle, or mutate the in-flight cycle in place?),
 * then checks the observable contract after the update settles:
 *   - option ARIA (`role`, `aria-selected`, `aria-disabled`) versus an
 *     INDEPENDENT oracle derived only from the externally supplied items and
 *     the externally supplied selected value,
 *   - selectable behavior: clicking a disabled row produces no selection and
 *     no `change` event,
 *   - engine consistency: `selectedKeys`, `selection.disabledKeys`, and the
 *     projected `selectedIndices` agree with the same external inputs.
 *
 * Environment: Vitest + jsdom with a deterministic requestAnimationFrame frame
 * model (simulated rendering environment, not a hosted browser certification).
 * No production code is touched. Run with:
 *   npx vitest run --config packages/core/vitest.config.ts \
 *     packages/core/tests/sm202-b2-stability-002-dynamic.spec.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type Item = { value: string; label: string; disabled?: boolean };

/** 450 items => chunk boundaries 80, 160, 240, 320, 400, 450. */
const ITEM_COUNT = 450;
const MOUNTED_TARGET = 10;
const LATER_CHUNK_TARGET = 244;

function makeItems(): Item[] {
  return Array.from({ length: ITEM_COUNT }, (_, i) => ({
    value: `value-${i}`,
    label: `Option ${i}`,
    disabled: i === 4,
  }));
}

/**
 * Independent oracle: derived only from external items + external selected
 * value (+ the external `disabledOptionBehavior.selectable` setting).
 * Documented contract (PHASE-3-ACCESSIBILITY-ENGINE §29): `aria-disabled`
 * reflects the *blocked* disabled state; a selectable-disabled option omits it.
 */
function expectedRowAria(
  item: Item,
  selectedValue: string,
  selectable = false,
): { role: string; selected: string; disabled: string | null } {
  return {
    role: 'option',
    selected: String(item.value === selectedValue),
    disabled: item.disabled && !selectable ? 'true' : null,
  };
}

function optionRows(select: EnhancedSelect): HTMLElement[] {
  return Array.from(select.shadowRoot!.querySelectorAll<HTMLElement>('[data-index]'));
}

function rowAt(select: EnhancedSelect, index: number): HTMLElement | null {
  return select.shadowRoot!.querySelector<HTMLElement>(`[data-index="${index}"]`);
}

function mountedRow(select: EnhancedSelect, index: number): HTMLElement {
  const row = rowAt(select, index);
  if (!row) throw new Error(`row ${index} is not mounted`);
  return row;
}

function ariaOf(row: HTMLElement): { role: string | null; selected: string | null; disabled: string | null } {
  return {
    role: row.getAttribute('role'),
    selected: row.getAttribute('aria-selected'),
    disabled: row.getAttribute('aria-disabled'),
  };
}

function selectedRows(select: EnhancedSelect): number[] {
  return optionRows(select)
    .filter((row) => row.getAttribute('aria-selected') === 'true')
    .map((row) => Number(row.getAttribute('data-index')));
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('TL-SM202-B2-STABILITY-002 Step C — dynamic disabled-state update mid-chunk via supported setItems', () => {
  let select: EnhancedSelect;
  let originalRaf: typeof globalThis.requestAnimationFrame;
  let originalCancelRaf: typeof globalThis.cancelAnimationFrame;
  let nextFrame: Array<{ id: number; cb: FrameRequestCallback }>;
  let rafSeq: number;
  let cancelled: Set<number>;
  let changeEvents: Array<{ value: string; reason: string }>;

  beforeEach(() => {
    nextFrame = [];
    rafSeq = 0;
    cancelled = new Set();
    changeEvents = [];
    originalRaf = globalThis.requestAnimationFrame;
    originalCancelRaf = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafSeq += 1;
      nextFrame.push({ id: rafSeq, cb });
      return rafSeq;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = ((id: number) => {
      cancelled.add(id);
    }) as typeof cancelAnimationFrame;

    select = document.createElement('enhanced-select') as EnhancedSelect;
    select.addEventListener('change', (event: Event) => {
      const detail = (event as CustomEvent).detail as { value?: string; reason?: string } | undefined;
      changeEvents.push({ value: String(detail?.value), reason: String(detail?.reason) });
    });
    document.body.appendChild(select);
  });

  afterEach(() => {
    select.remove();
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
    vi.restoreAllMocks();
  });

  function runOneFrame(): number {
    const frame = nextFrame;
    nextFrame = [];
    let ran = 0;
    for (const entry of frame) {
      if (cancelled.has(entry.id)) continue;
      entry.cb(0);
      ran += 1;
    }
    return ran;
  }

  function drainFrames(maxFrames = 40): number[] {
    const sizes: number[] = [];
    let frames = 0;
    while (nextFrame.length > 0 && frames < maxFrames) {
      runOneFrame();
      sizes.push(optionRows(select).length);
      frames += 1;
    }
    return sizes;
  }

  /** Diagnostic accessor: internal engine/registry/scheduler snapshot. */
  function internals() {
    return select as unknown as {
      _engine: {
        state: {
          selectedKeys: Set<unknown>;
          activeKey: unknown;
          selection: { disabledKeys: Set<unknown>; multiple: boolean; required: boolean };
        };
      };
      _itemRegistry: { keyToIndex: Map<unknown, number>; records: Array<{ index: number; key: unknown; disabled: boolean }> };
      _state: { selectedIndices: Set<number>; activeIndex: number };
      _renderScheduler: { current: number; completed: number };
    };
  }

  function snapshotInternals() {
    const internal = internals();
    const engine = internal._engine.state;
    return {
      cycle: internal._renderScheduler.current,
      completed: internal._renderScheduler.completed,
      selectedKeys: [...engine.selectedKeys].map(String).sort(),
      disabledKeys: [...engine.selection.disabledKeys].map(String).sort(),
      selectedIndices: [...internal._state.selectedIndices].sort((a, b) => a - b),
      activeKey: engine.activeKey === null ? null : String(engine.activeKey),
    };
  }

  /**
   * Checks every mounted row's option ARIA against the independent oracle,
   * and the engine snapshot against the same external items + selected value.
   */
  function assertOracle(items: Item[], selectedValue: string, label: string, selectable = false): void {
    for (const row of optionRows(select)) {
      const index = Number(row.getAttribute('data-index'));
      const expected = expectedRowAria(items[index], selectedValue, selectable);
      const actual = ariaOf(row);
      if (actual.role !== expected.role || actual.selected !== expected.selected || actual.disabled !== expected.disabled) {
        throw new Error(`${label}: index ${index} actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
      }
    }
    const state = snapshotInternals();
    const expectedDisabledKeys = (selectable ? [] : items)
      .filter((item) => item.disabled)
      .map((item) => item.value)
      .sort();
    if (JSON.stringify(state.selectedKeys) !== JSON.stringify([selectedValue])) {
      throw new Error(`${label}: selectedKeys=${JSON.stringify(state.selectedKeys)} expected [${selectedValue}]`);
    }
    if (JSON.stringify(state.disabledKeys) !== JSON.stringify(expectedDisabledKeys)) {
      throw new Error(`${label}: disabledKeys=${JSON.stringify(state.disabledKeys)} expected ${JSON.stringify(expectedDisabledKeys)}`);
    }
    if (JSON.stringify(state.selectedIndices) !== JSON.stringify([Number(selectedValue.replace('value-', ''))])) {
      throw new Error(`${label}: selectedIndices=${JSON.stringify(state.selectedIndices)}`);
    }
  }

  function assertOnlyDisabledAttribute(row: HTMLElement, expected: string | null): void {
    if (expected === null) {
      expect(row.hasAttribute('aria-disabled')).toBe(false);
    } else {
      expect(row.getAttribute('aria-disabled')).toBe(expected);
    }
  }

  it('records the mechanism: supported setItems mid-chunk starts a new render cycle (chunk 1 mounts synchronously, remaining chunks frame-scheduled)', async () => {
    const items = makeItems();
    select.updateConfig({ selection: { mode: 'single', closeOnSelect: false } });
    select.setItems(items);
    await select.setSelectedValues(['value-2']);
    select.open();
    await flushMicrotasks();

    expect(optionRows(select).length).toBe(80);
    const before = snapshotInternals();
    // setItems + setSelectedValues + open each begin a render cycle.
    expect(before.cycle).toBeGreaterThan(0);
    expect(before.completed).toBeLessThan(before.cycle);
    expect(nextFrame.length).toBeGreaterThan(0);

    // Toggle disabled on a mounted row (10) and a later-chunk row (244).
    const next = items.map((item, index) => ({
      ...item,
      disabled: index === MOUNTED_TARGET || index === LATER_CHUNK_TARGET ? true : item.disabled,
    }));
    select.setItems(next);
    await flushMicrotasks();

    const after = snapshotInternals();
    // The supported API begins a fresh render cycle; the previous cycle's
    // pending chunk frames are stale (they see `isCurrent === false`).
    expect(after.cycle).toBe(before.cycle + 1);
    expect(after.completed).toBeLessThan(after.cycle);
    // The old chunk-frame callbacks are still queued for the next frame; they
    // belong to the superseded cycle and must not append rows.
    expect(nextFrame.length).toBeGreaterThanOrEqual(1);
    // Chunk 1 of the new cycle mounts synchronously; the rest are frame-scheduled.
    expect(optionRows(select).length).toBe(80);
    expect(nextFrame.length).toBeGreaterThan(0);

    // The mounted row reflects the update immediately (same mounted element).
    expect(rowAt(select, MOUNTED_TARGET)).toBe(mountedRow(select, MOUNTED_TARGET));
    assertOnlyDisabledAttribute(mountedRow(select, MOUNTED_TARGET), 'true');
    assertOracle(next, 'value-2', 'after setItems first chunk');

    // The later-chunk row is not realized yet; it must appear disabled when it mounts.
    expect(rowAt(select, LATER_CHUNK_TARGET)).toBeNull();
    const sizes = drainFrames();
    expect(sizes).toEqual([160, 240, 320, 400, 450]);
    assertOnlyDisabledAttribute(mountedRow(select, LATER_CHUNK_TARGET), 'true');
    assertOracle(next, 'value-2', 'terminal');
  });

  it('mounted row toggled disabled mid-chunk: ARIA updated at the next boundary, click blocked, no selection change', async () => {
    const items = makeItems();
    select.updateConfig({ selection: { mode: 'single', closeOnSelect: false } });
    select.setItems(items);
    await select.setSelectedValues(['value-2']);
    select.open();
    await flushMicrotasks();
    expect(optionRows(select).length).toBe(80);

    // Sanity: index 10 is selectable before the update.
    assertOnlyDisabledAttribute(mountedRow(select, MOUNTED_TARGET), null);
    expect(mountedRow(select, MOUNTED_TARGET).getAttribute('aria-selected')).toBe('false');

    const next = items.map((item, index) => ({
      ...item,
      disabled: index === MOUNTED_TARGET ? true : item.disabled,
    }));
    select.setItems(next);
    await flushMicrotasks();

    // The previously-enabled mounted row is now aria-disabled.
    const row = mountedRow(select, MOUNTED_TARGET);
    assertOnlyDisabledAttribute(row, 'true');
    assertOracle(next, 'value-2', 'after update');

    // Clicking the disabled row must not select it or emit change.
    const changeCountBefore = changeEvents.length;
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flushMicrotasks();
    expect(changeEvents.length).toBe(changeCountBefore);
    expect(snapshotInternals().selectedKeys).toEqual(['value-2']);
    expect(selectedRows(select)).toEqual([2]);
    assertOracle(next, 'value-2', 'after blocked click');

    // Complete the new render cycle; the disabled state survives, and other
    // enabled rows remain selectable.
    drainFrames();
    expect(optionRows(select).length).toBe(ITEM_COUNT);
    assertOnlyDisabledAttribute(mountedRow(select, MOUNTED_TARGET), 'true');
    assertOracle(next, 'value-2', 'terminal');
    mountedRow(select, 20).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flushMicrotasks();
    expect(snapshotInternals().selectedKeys).toEqual(['value-20']);
    expect(selectedRows(select)).toEqual([20]);
    // One new cycle (chunk 1 synchronous) is in flight after the selection.
    drainFrames();
    expect(optionRows(select).length).toBe(ITEM_COUNT);
    assertOracle(next, 'value-20', 'terminal after selection');
  });

  it('later-chunk row toggled disabled mid-chunk: disabled state is applied when the row mounts; click blocked', async () => {
    const items = makeItems();
    select.updateConfig({ selection: { mode: 'single', closeOnSelect: false } });
    select.setItems(items);
    await select.setSelectedValues(['value-2']);
    select.open();
    await flushMicrotasks();
    expect(optionRows(select).length).toBe(80);

    const next = items.map((item, index) => ({
      ...item,
      disabled: index === LATER_CHUNK_TARGET ? true : item.disabled,
    }));
    select.setItems(next);
    await flushMicrotasks();
    expect(rowAt(select, LATER_CHUNK_TARGET)).toBeNull();

    const sizes = drainFrames();
    expect(sizes).toEqual([160, 240, 320, 400, 450]);
    const row = mountedRow(select, LATER_CHUNK_TARGET);
    assertOnlyDisabledAttribute(row, 'true');
    expect(row.getAttribute('aria-selected')).toBe('false');
    assertOracle(next, 'value-2', 'terminal');

    const changeCountBefore = changeEvents.length;
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flushMicrotasks();
    expect(changeEvents.length).toBe(changeCountBefore);
    expect(snapshotInternals().selectedKeys).toEqual(['value-2']);
    expect(selectedRows(select)).toEqual([2]);
    assertOracle(next, 'value-2', 'after blocked click on later-chunk row');
  });

  it('config-driven disabled-state transition mid-chunk via updateConfig (disabledOptionBehavior.selectable) starts a new cycle and stays consistent', async () => {
    const items = makeItems(); // index 4 disabled
    select.updateConfig({ selection: { mode: 'single', closeOnSelect: false } });
    select.setItems(items);
    await select.setSelectedValues(['value-2']);
    select.open();
    await flushMicrotasks();
    expect(optionRows(select).length).toBe(80);

    // Default behavior (selectable=false): row 4 is blocked and aria-disabled=true.
    assertOnlyDisabledAttribute(mountedRow(select, 4), 'true');
    expect(snapshotInternals().disabledKeys).toContain('value-4');

    const before = snapshotInternals();
    select.updateConfig({ selection: { mode: 'single', closeOnSelect: false, disabledOptionBehavior: { selectable: true } } });
    await flushMicrotasks();
    const after = snapshotInternals();
    // Same mechanism as setItems: updateConfig begins a fresh render cycle.
    expect(after.cycle).toBe(before.cycle + 1);
    expect(optionRows(select).length).toBe(80);
    expect(nextFrame.length).toBeGreaterThan(0);

    // With selectable=true the primary disabled key is no longer in engine
    // disabledKeys, and (documented contract) a selectable-disabled option
    // omits aria-disabled.
    expect(after.disabledKeys).not.toContain('value-4');
    assertOnlyDisabledAttribute(mountedRow(select, 4), null);
    assertOracle(items, 'value-2', 'after updateConfig first chunk', true);

    // Selection of the now-selectable disabled row is accepted (supported API).
    mountedRow(select, 4).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flushMicrotasks();
    expect(snapshotInternals().selectedKeys).toEqual(['value-4']);
    drainFrames();
    expect(optionRows(select).length).toBe(ITEM_COUNT);
    assertOracle(items, 'value-4', 'terminal after selecting selectable disabled row', true);
    expect(selectedRows(select)).toEqual([4]);
  });

  it('enabled row without aria-disabled is toggled disabled mid-chunk in the same cycle (custom renderer rows follow the same contract)', async () => {
    const items = makeItems();
    select.optionRenderer = (item: unknown) => {
      const el = document.createElement('div');
      el.textContent = String((item as Item).label);
      return el;
    };
    select.updateConfig({ selection: { mode: 'single', closeOnSelect: false } });
    select.setItems(items);
    await select.setSelectedValues(['value-2']);
    select.open();
    await flushMicrotasks();
    expect(optionRows(select).length).toBe(80);
    assertOnlyDisabledAttribute(mountedRow(select, MOUNTED_TARGET), null);

    const next = items.map((item, index) => ({
      ...item,
      disabled: index === MOUNTED_TARGET || index === LATER_CHUNK_TARGET ? true : item.disabled,
    }));
    select.setItems(next);
    await flushMicrotasks();
    expect(optionRows(select).length).toBe(80);
    assertOnlyDisabledAttribute(mountedRow(select, MOUNTED_TARGET), 'true');
    drainFrames();
    expect(optionRows(select).length).toBe(ITEM_COUNT);
    assertOnlyDisabledAttribute(mountedRow(select, LATER_CHUNK_TARGET), 'true');
    assertOracle(next, 'value-2', 'custom renderer terminal');

    const changeCountBefore = changeEvents.length;
    mountedRow(select, MOUNTED_TARGET).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await flushMicrotasks();
    expect(changeEvents.length).toBe(changeCountBefore);
    expect(snapshotInternals().selectedKeys).toEqual(['value-2']);
  });
});
