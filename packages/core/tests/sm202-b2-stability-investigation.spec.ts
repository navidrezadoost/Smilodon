/**
 * TL-SM202-B2-STABILITY-001 — Investigation-only spec (NOT a permanent identity).
 *
 * Verifies that the SM-202 B2 per-chunk option-ARIA sync keeps every realized
 * row consistent with the component's semantic state at every inter-chunk
 * boundary (not only at terminal state), using deterministic frame control.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EnhancedSelect } from '../src/components/enhanced-select';
import { applyAccessibilityEffects } from '../src/platform/web/accessibility-effects';
import { deriveAccessibilityState, computeAccessibilityEffects } from '../src/engine/accessibility';

if (!customElements.get('enhanced-select')) {
  customElements.define('enhanced-select', EnhancedSelect);
}

type Item = { value: string; label: string; disabled?: boolean };

function makeItems(count: number, offset = 0): Item[] {
  return Array.from({ length: count }, (_, i) => ({
    value: `value-${i + offset}`,
    label: `Option ${i + offset}`,
    disabled: i === 4,
  }));
}

function rowsWithIndex(select: EnhancedSelect): HTMLElement[] {
  return Array.from(select.shadowRoot!.querySelectorAll<HTMLElement>('[data-index]'));
}

function combobox(select: EnhancedSelect): HTMLInputElement {
  return select.shadowRoot!.querySelector<HTMLInputElement>('input')!;
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

interface RowState {
  selected: boolean;
  disabled: boolean;
  role: string | null;
}

function domRowState(row: HTMLElement): RowState {
  return {
    selected: row.getAttribute('aria-selected') === 'true',
    disabled: row.getAttribute('aria-disabled') === 'true',
    role: row.getAttribute('role'),
  };
}

/**
 * Reference projection: build the expected per-row option-ARIA from the
 * component's semantic state using the same production accessibility
 * projector as the (non-chunked) full sync, applied to a detached scratch DOM.
 */
function computeReference(select: EnhancedSelect): {
  rowsByIndex: Map<number, RowState>;
  activeKey: string | null;
} {
  const anySelect = select as unknown as {
    _engine: { state: any };
    _itemRegistry: { indexToKey: Map<number, string>; records: Array<{ index: number; key: string; disabled: boolean }> };
    _config: { searchable: boolean };
    _dropdown: HTMLElement;
  };
  const engineState = anySelect._engine.state;
  const registry = anySelect._itemRegistry;

  const scratch = document.createElement('div');
  const byKey = new Map<string, HTMLElement>();
  for (const record of registry.records) {
    const el = document.createElement('div');
    el.setAttribute('data-index', String(record.index));
    el.id = `ref-option-${record.index}`;
    scratch.appendChild(el);
    byKey.set(record.key, el);
  }

  const accessibilityState = deriveAccessibilityState(
    {
      popup: engineState.popup,
      disabled: engineState.disabled,
      activeKey: engineState.activeKey,
      selectedKeys: engineState.selectedKeys,
      dataStatus: engineState.dataStatus,
      selection: engineState.selection,
    } as any,
    { searchable: anySelect._config.searchable, readonly: !anySelect._config.searchable },
  );
  const effects = computeAccessibilityEffects(accessibilityState, {
    controlsId: anySelect._dropdown?.id || null,
    optionKeys: [...byKey.keys()],
  }).filter((effect) => effect.type === 'SYNC_OPTION_ARIA');
  applyAccessibilityEffects(effects, {
    getOptionByKey: (key) => byKey.get(String(key)) ?? null,
  });

  const rowsByIndex = new Map<number, RowState>();
  for (const record of registry.records) {
    rowsByIndex.set(record.index, domRowState(byKey.get(record.key)!));
  }
  return { rowsByIndex, activeKey: engineState.activeKey };
}

function mismatchMessage(select: EnhancedSelect, cycle: string): string | null {
  const reference = computeReference(select);
  for (const row of rowsWithIndex(select)) {
    const index = Number(row.getAttribute('data-index'));
    const expected = reference.rowsByIndex.get(index);
    if (!expected) continue;
    const actual = domRowState(row);
    if (actual.selected !== expected.selected || actual.disabled !== expected.disabled || actual.role !== expected.role) {
      return `${cycle}: index ${index} actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`;
    }
  }
  return null;
}

function assertConsistent(select: EnhancedSelect, cycle: string): void {
  const message = mismatchMessage(select, cycle);
  if (message) throw new Error(message);
}

/**
 * TL-SM202-B2-STABILITY-002 Step D — independent oracle.
 *
 * `computeReference` is the production accessibility projector applied to the
 * engine state (a strong internal reference). The independent oracle below is
 * derived ONLY from externally supplied inputs (the items passed to `setItems`
 * and the externally selected value), so agreement proves the DOM against the
 * caller's data rather than against the component's own engine state.
 */
function independentExpectedAria(
  index: number,
  selectedValue: string | null,
  items: Item[],
): { role: string; selected: boolean; disabled: boolean } {
  const item = items[index];
  return {
    role: 'option',
    selected: item.value === selectedValue,
    disabled: Boolean(item.disabled),
  };
}

function assertIndependentOracle(
  select: EnhancedSelect,
  items: Item[],
  selectedValue: string | null,
  label: string,
): void {
  for (const row of rowsWithIndex(select)) {
    const index = Number(row.getAttribute('data-index'));
    const expected = independentExpectedAria(index, selectedValue, items);
    const actual = domRowState(row);
    if (actual.selected !== expected.selected || actual.disabled !== expected.disabled || actual.role !== expected.role) {
      throw new Error(`${label}: index ${index} independent=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
    }
  }
}

function pickMounted(select: EnhancedSelect, index: number): HTMLElement {
  const el = select.shadowRoot!.querySelector<HTMLElement>(`[data-index="${index}"]`);
  if (!el) throw new Error(`row ${index} not mounted`);
  return el;
}

function clickOption(select: EnhancedSelect, index: number): void {
  pickMounted(select, index).dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
}

function keydown(select: EnhancedSelect, key: string, init: KeyboardEventInit = {}): void {
  combobox(select).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...init }));
}

interface BoundaryCheck {
  label: string;
  mounted: number;
  ok: boolean;
  error?: string;
}

describe('TL-SM202-B2-STABILITY-001 intermediate-state consistency', () => {
  let select: EnhancedSelect;
  let originalRaf: typeof globalThis.requestAnimationFrame;
  let originalCancelRaf: typeof globalThis.cancelAnimationFrame;
  /** Frames queued for a future frame. */
  let nextFrame: Array<{ id: number; cb: FrameRequestCallback }>;
  /** Frames captured at the start of the frame currently being flushed. */
  let currentFrame: Array<{ id: number; cb: FrameRequestCallback }>;
  let rafSeq: number;
  let cancelled: Set<number>;
  let boundaryChecks: BoundaryCheck[];
  let checkBoundaries: boolean;

  beforeEach(() => {
    boundaryChecks = [];
    checkBoundaries = true;
    nextFrame = [];
    currentFrame = [];
    rafSeq = 0;
    cancelled = new Set();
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
    document.body.appendChild(select);
  });

  afterEach(() => {
    select.remove();
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
    vi.restoreAllMocks();
  });

  function pendingFrameCount(): number {
    return nextFrame.length + currentFrame.filter((f) => !cancelled.has(f.id)).length;
  }

  /**
   * Run one browser frame: capture the callbacks queued so far, flush them
   * FIFO (newly scheduled callbacks land in nextFrame, i.e. the next frame),
   * then check observable row consistency for the resulting state.
   */
  function runFrame(label: string): boolean {
    if (nextFrame.length === 0) return false;
    currentFrame = nextFrame;
    nextFrame = [];
    let ran = 0;
    for (const entry of currentFrame) {
      if (cancelled.has(entry.id)) continue;
      entry.cb(0);
      ran += 1;
    }
    currentFrame = [];
    if (!checkBoundaries) return ran > 0;
    const error = mismatchMessage(select, label);
    boundaryChecks.push({ label, mounted: rowsWithIndex(select).length, ok: error === null, error: error ?? undefined });
    if (error) throw new Error(error);
    return ran > 0;
  }

  /** Flush frames (each `runFrame` call is one browser frame) until none remain. */
  function drainFrames(label: string, maxFrames = 40): number {
    let frames = 0;
    while (nextFrame.length > 0 && frames < maxFrames) {
      runFrame(`${label} frame ${frames}`);
      frames += 1;
    }
    return frames;
  }

  function assertTerminalMatchesReference(select: EnhancedSelect): void {
    const reference = computeReference(select);
    for (const row of rowsWithIndex(select)) {
      const index = Number(row.getAttribute('data-index'));
      expect(domRowState(row)).toEqual(reference.rowsByIndex.get(index)!);
    }
  }

  it('Scenario 1: every inter-chunk boundary is consistent; terminal equals the full-sync reference', async () => {
    const count = 450; // 6 chunks: 80,80,80,80,80,50
    select.setItems(makeItems(count));
    select.open();
    await flushMicrotasks();

    // First chunk mounts synchronously; remaining chunks are frame-scheduled.
    expect(rowsWithIndex(select).length).toBe(80);
    expect(pendingFrameCount()).toBeGreaterThan(0);
    assertConsistent(select, 'after first chunk');

    const sizes: number[] = [rowsWithIndex(select).length];
    while (nextFrame.length > 0) {
      runFrame(`boundary after chunk ${sizes.length}`);
      sizes.push(rowsWithIndex(select).length);
    }

    expect(sizes).toEqual([80, 160, 240, 320, 400, 450]);
    expect(boundaryChecks.length).toBe(5);
    expect(boundaryChecks.every((check) => check.ok)).toBe(true);
    assertTerminalMatchesReference(select);
    assertIndependentOracle(select, makeItems(count), null, 'scenario 1 terminal independent oracle');
  });

  it('Scenario 2: selection made in chunk 1 while chunks 2..N are pending; supersession stays consistent', async () => {
    select.updateConfig({ selection: { mode: 'single' } });
    select.setItems(makeItems(450));
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);

    // Chunk 1 is mounted and interactive while 370 rows are still pending.
    clickOption(select, 10);
    await flushMicrotasks();

    // The selection render begins a new cycle whose chunk 1 mounts synchronously.
    expect(pickMounted(select, 10).getAttribute('aria-selected')).toBe('true');
    expect(rowsWithIndex(select).length).toBeGreaterThanOrEqual(80);
    assertConsistent(select, 'after mid-chunk selection');

    // Stale frames from the superseded cycle run first: they must be no-ops.
    const mountedAfterSelection = rowsWithIndex(select).length;
    drainFrames('post-selection');
    expect(rowsWithIndex(select).length).toBe(450);

    expect(pickMounted(select, 10).getAttribute('aria-selected')).toBe('true');
    expect(
      rowsWithIndex(select).filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset.value),
    ).toEqual(['value-10']);
    assertTerminalMatchesReference(select);
    expect(mountedAfterSelection).toBeLessThanOrEqual(80);
  });

  it('Scenario 3: setItems replacement during an in-flight chunked render', async () => {
    select.setItems(makeItems(450));
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);

    select.setItems(makeItems(360, 1000));
    await flushMicrotasks();

    expect(rowsWithIndex(select).length).toBe(80);
    assertConsistent(select, 'after replacement first chunk');
    expect(pickMounted(select, 0).dataset.value).toBe('value-1000');

    drainFrames('post-replacement');
    expect(rowsWithIndex(select).length).toBe(360);
    assertTerminalMatchesReference(select);
    expect(rowsWithIndex(select).some((r) => r.dataset.value === 'value-1')).toBe(false);
  });

  it('Scenario 4: search query change during an in-flight chunked render', async () => {
    select.updateConfig({ searchable: true });
    select.setItems(makeItems(500));
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);

    const input = combobox(select);
    input.value = 'Option 1';
    input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await flushMicrotasks();

    drainFrames('post-search');
    const rows = rowsWithIndex(select);
    expect(rows.length).toBeGreaterThan(0);
    assertTerminalMatchesReference(select);
    // "Option 1" matches 1, 10-19, 100-199 (111 items).
    expect(rows.length).toBe(111);
  });

  it('Scenario 5: close + reopen during an in-flight chunked render', async () => {
    select.setItems(makeItems(450));
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);

    // Close does not cancel the already-scheduled chunk frames: the list
    // continues to realize in the background while the popup is closed.
    select.close();
    await flushMicrotasks();
    const rowsAtClose = rowsWithIndex(select).length;
    expect(rowsAtClose).toBeLessThanOrEqual(160);
    assertConsistent(select, 'after close (chunks still pending)');

    const framesAfterClose = drainFrames('after-close');
    expect(framesAfterClose).toBeGreaterThan(0);
    expect(rowsWithIndex(select).length).toBe(450);
    assertTerminalMatchesReference(select);

    // All 450 rows are now realized and the cycle completed, so reopen takes
    // the B1 warm-reuse branch (no chunked rebuild).
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(450);
    assertConsistent(select, 'reopen (warm reuse)');
    drainFrames('post-reopen');
    expect(rowsWithIndex(select).length).toBe(450);
    assertTerminalMatchesReference(select);
  });

  it('Scenario 6: mapped active option is consistent at every boundary (aria-activedescendant + aria-selected)', async () => {
    select.updateConfig({ selection: { mode: 'single' }, searchable: true });
    select.setItems(makeItems(450));
    await select.setSelectedValues(['value-400']);
    select.open();
    await flushMicrotasks();

    // scrollToSelected fast-forward: first chunk spans indices 0..420.
    expect(rowsWithIndex(select).length).toBe(420);
    assertConsistent(select, 'fast-forward first chunk');

    // Real keyboard navigation inside chunk 1 establishes an active option.
    keydown(select, 'ArrowDown');
    await flushMicrotasks();
    const anySelect = select as any;
    expect(anySelect._engine.state.activeKey).toBe('value-401');
    assertConsistent(select, 'after ArrowDown mid-chunks');

    // While the remaining chunks are still pending, aria-selected + the active
    // descendant must agree with one another and stay stable.
    const readActive = () => {
      const id = combobox(select).getAttribute('aria-activedescendant');
      const row = id ? select.shadowRoot!.querySelector<HTMLElement>(`[id="${id}"]`) : null;
      const selected = rowsWithIndex(select).filter((r) => r.getAttribute('aria-selected') === 'true');
      return { id, row, selected };
    };
    for (let frame = 0; nextFrame.length > 0 && frame < 40; frame += 1) {
      runFrame(`active-boundary ${frame}`);
      const { row, selected } = readActive();
      expect(selected.length).toBe(1);
      // Active row need not be the selected row, but a mapped active row must
      // carry option ARIA if it is mounted.
      if (row) expect(row.getAttribute('role')).toBe('option');
    }
    expect(rowsWithIndex(select).length).toBe(450);
    assertTerminalMatchesReference(select);
  });

  it('Scenario 7: disabled state from items is consistent at every boundary', async () => {
    const items = makeItems(400);
    items[4].disabled = true;
    items[244].disabled = true;
    items[399].disabled = true;
    select.setItems(items);
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);
    assertConsistent(select, 'disabled chunk 1');

    drainFrames('disabled');
    expect(rowsWithIndex(select).length).toBe(400);
    expect(pickMounted(select, 4).getAttribute('aria-disabled')).toBe('true');
    expect(pickMounted(select, 244).getAttribute('aria-disabled')).toBe('true');
    expect(pickMounted(select, 399).getAttribute('aria-disabled')).toBe('true');
    expect(pickMounted(select, 5).hasAttribute('aria-disabled')).toBe(false);
    assertTerminalMatchesReference(select);
    assertIndependentOracle(select, items, null, 'scenario 7 terminal independent oracle');
  });

  it('Scenario 8 (CORRECTED, TL-SM202-B2-STABILITY-002): external ARIA drift on a chunk-1 row persists post-B2; pre-B2 re-normalized it; drift requires unsupported direct DOM mutation', async () => {
    /**
     * RECONCILIATION NOTE (TL-SM202-B2-STABILITY-002).
     *
     * The original STABILITY-001 Scenario 8 observed that externally mutating
     * `aria-selected`/`role` on an already-synced row was not corrected by later
     * chunks or the terminal sync, and labelled the observation as B2 behaviour.
     * That was incomplete: the pre-B2 predecessor (PR #229 merge, c5e8d0e) ran a
     * full-container `_syncRenderedOptionAccessibility()` after every chunk, so
     * it re-wrote the drifted row on the next chunk. Measured pre-B2 vs post-B2
     * (identical deterministic sequence, see
     * sm202-b2-stability-002-experiment.spec.ts):
     *   - pre-B2  after one more chunk: {role:'option', ariaSelected:'false', ariaDisabled:null}
     *   - post-B2 after one more chunk: {role:null, ariaSelected:'true', ariaDisabled:null}
     *   - both terminal / neighbour rows: canonical
     *
     * The drift is produced ONLY by direct external DOM mutation of option ARIA.
     * Documented contract (PHASE-3-ACCESSIBILITY-ENGINE §29, §18): the DOM owner
     * is `EnhancedSelect`/`SelectOption`; Core/adapter own option `role`,
     * `aria-selected`, `aria-disabled`; no supported API hands ARIA ownership to
     * an external writer. Under supported APIs (select, setItems, updateConfig,
     * keyboard, open/close, search) rows are consistent at every boundary and
     * terminal state in both revisions. Therefore this is NOT a supported-API
     * regression; it is a documented narrowing of an unsupported-mutation
     * re-normalization side effect.
     */
    select.setItems(makeItems(400));
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);

    // Simulate an external actor (e.g. devtools or an integration that bypasses
    // the component API) mutating an already-synced row.
    const row = pickMounted(select, 10);
    row.setAttribute('aria-selected', 'true'); // semantically wrong: nothing is selected
    row.removeAttribute('role');

    checkBoundaries = false;
    drainFrames('drift');
    checkBoundaries = true;

    expect(rowsWithIndex(select).length).toBe(400);
    // Post-B2 chunked path: earlier rows are not re-scanned by later chunks and
    // there is no terminal full re-scan, so the unsupported mutation persists.
    expect(pickMounted(select, 10)).toBe(row);
    expect(domRowState(row)).toEqual({ selected: true, disabled: false, role: null });
    expect(computeReference(select).rowsByIndex.get(10)).toEqual({ selected: false, disabled: false, role: 'option' });

    // Neighbouring rows (never mutated) remain canonical, and a supported API
    // operation (a fresh render cycle) restores the drifted row.
    expect(domRowState(pickMounted(select, 11))).toEqual({ selected: false, disabled: false, role: 'option' });
    expect(domRowState(pickMounted(select, 81))).toEqual({ selected: false, disabled: false, role: 'option' });
    select.setItems(makeItems(400));
    await flushMicrotasks();
    expect(domRowState(pickMounted(select, 10))).toEqual({ selected: false, disabled: false, role: 'option' });
    checkBoundaries = false;
    drainFrames('post-setItems');
    checkBoundaries = true;
    assertTerminalMatchesReference(select);
  });

  it('Scenario 9: setItems reorder with identical identities mid-chunk', async () => {
    const items = makeItems(450);
    select.setItems(items);
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);

    select.setItems(items.slice().reverse());
    await flushMicrotasks();
    expect(rowsWithIndex(select)[0].dataset.value).toBe('value-449');
    assertConsistent(select, 'reorder first chunk');

    drainFrames('reorder');
    expect(rowsWithIndex(select).length).toBe(450);
    expect(rowsWithIndex(select)[0].dataset.value).toBe('value-449');
    expect(rowsWithIndex(select)[449].dataset.value).toBe('value-0');
    assertTerminalMatchesReference(select);
  });

  it('Scenario 10: disconnect mid-chunk cancels pending frames and leaves no rows or tasks', async () => {
    select.setItems(makeItems(450));
    select.open();
    await flushMicrotasks();
    expect(rowsWithIndex(select).length).toBe(80);

    select.remove();
    expect(rowsWithIndex(select).length).toBe(0);
    // Disconnect cancels every queued lifecycle frame.
    expect(nextFrame.every((frame) => cancelled.has(frame.id))).toBe(true);

    // Flushing the cancelled frames must not mutate the DOM or throw.
    drainFrames('after-disconnect');
    expect(rowsWithIndex(select).length).toBe(0);
    expect((select as any)._lifecycleRafs.size).toBe(0);
    expect((select as any)._lifecycleTimers.size).toBe(0);
  });

  it('Scenario 11: waitFor on a superseded render cycle resolves false and the watermark stays monotonic', async () => {
    select.setItems(makeItems(450));
    select.open();
    await flushMicrotasks();

    const scheduler = (select as any)._renderScheduler as {
      current: number;
      completed: number;
      waitFor: (id: number) => Promise<boolean>;
      pendingCount: number;
    };
    const inFlightCycle = scheduler.current;
    const settled = scheduler.waitFor(inFlightCycle);

    // Supersede with a fresh render (non-chunked: 100 items).
    select.setItems(makeItems(100));
    expect(await settled).toBe(false);
    expect(scheduler.completed).toBeGreaterThanOrEqual(inFlightCycle + 1);
    expect(scheduler.pendingCount).toBe(0);
    expect(rowsWithIndex(select).length).toBe(100);
    assertTerminalMatchesReference(select);
  });

  it('Scenario 12: deferred open-selected scroll runs after chunking without disturbing row ARIA', async () => {
    select.updateConfig({ selection: { mode: 'single' } });
    select.setItems(makeItems(450));
    await select.setSelectedValues(['value-400']);
    select.open();
    await flushMicrotasks();
    // scrollToSelected fast-forward mounts through the selected row.
    expect(rowsWithIndex(select).length).toBe(420);
    assertConsistent(select, 'before open-scroll');

    const frames = drainFrames('open-scroll');
    expect(frames).toBeGreaterThan(0);
    expect(rowsWithIndex(select).length).toBe(450);
    assertConsistent(select, 'after open-scroll');
    assertTerminalMatchesReference(select);
  });
});
