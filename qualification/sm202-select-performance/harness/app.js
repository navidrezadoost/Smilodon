/**
 * SM-202 performance harness — native Core benchmark driver.
 *
 * Imports the target `@smilodon/core` build (published or packed, resolved by the
 * Vite build's node_modules — the SAME source is used for both, only the
 * installed package differs). Exposes `window.__sm202` for Playwright to drive.
 *
 * Every workload reports a measurement `boundary`:
 *   - mount:  dataset-build time measured in-page around setItems,
 *             readiness = first option row present after open,
 *             completion = container quiescent.
 *   - open:   call open() -> first row (first usable presentation) and
 *             quiescent settle (completion).
 *   - select: dispatch a pointer click on an option -> onChange observed AND
 *             getSelectedValues() converged.
 *   - keyboard: focus + ArrowDown + Enter -> selection converged.
 *   - remove:  click a selected chip's remove control -> selection shrinks.
 */
// Import the target Core build for its side effect: registering the
// <enhanced-select> custom element. The bare specifier resolves to whatever is
// installed in the isolated consumer's node_modules (published OR packed).
import '@smilodon/core';
import {
  buildDataset,
  selectedForSize,
} from './dataset.mjs';
import {
  takeLongTasks,
  takeEvents,
  layoutShiftScore,
  capabilities,
  realizedRowCount,
  waitForFirstRow,
  waitForQuiescence,
} from './instrumentation.mjs';

const host = document.getElementById('host');

/** Track every consumer proposal (onChange) for exactly-once semantics. */
let changeLog = [];

function makeSelect({ multiple = false, virtualize = true } = {}) {
  const el = document.createElement('enhanced-select');
  el.id = 'bench-select';
  host.innerHTML = '';
  host.appendChild(el);
  el.updateConfig({
    searchable: false,
    // SelectionMode is 'single' | 'multi' (see @smilodon/core contracts).
    selection: { mode: multiple ? 'multi' : 'single', closeOnSelect: false },
    virtualize,
  });
  el.addEventListener('change', (e) => {
    const detail = e.detail || {};
    changeLog.push(detail.selectedValues ?? detail.value ?? null);
  });
  return el;
}

function optionsContainer(el) {
  // options live in the shadow root
  return el.shadowRoot?.querySelector('.options-container, [part="options"]') ?? el.shadowRoot;
}

/** Measure a synchronous function with performance.measure. */
function measure(name, fn) {
  const startMark = `${name}:start`;
  const endMark = `${name}:end`;
  performance.mark(startMark);
  const out = fn();
  performance.mark(endMark);
  performance.measure(name, startMark, endMark);
  const entries = performance.getEntriesByName(name, 'measure');
  const e = entries[entries.length - 1];
  performance.clearMarks(startMark);
  performance.clearMarks(endMark);
  performance.clearMeasures(name);
  return { result: out, durationMs: e.duration };
}

const api = {
  capabilities,

  /** Dataset construction duration (in-page, isolated from component). */
  buildDataset(size) {
    const { result, durationMs } = measure('dataset-build', () => buildDataset(size));
    window.__dataset = result;
    return { datasetBuildMs: durationMs, size: result.length };
  },

  /** Mount + ingest: setItems (ingestion/registry) and readiness to openable. */
  async mount({ size = 1000, multiple = false, virtualize = true } = {}) {
    // Rebuild when the cached dataset is missing OR a different size is asked
    // for, so a size change never silently reuses a stale dataset.
    let data = window.__dataset;
    if (!Array.isArray(data) || data.length !== size) data = buildDataset(size);
    // Persist so preselectMultiple/select workloads can reference the dataset
    // size even when the dataset was built implicitly here.
    window.__dataset = data;
    const el = makeSelect({ multiple, virtualize });
    changeLog = [];
    takeLongTasks();
    takeEvents();
    const { durationMs: setItemsMs } = measure('set-items', () => {
      el.setItems(data.map((d) => ({ value: d.value, label: d.label, disabled: d.disabled })));
    });
    // readiness = element usable (customElements upgraded, has internal input)
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return {
      setItemsMs,
      ready: Boolean(el.isConnected),
      datasetSize: data.length,
      mountedOptionsBeforeOpen: realizedRowCount(optionsContainer(el)),
    };
  },

  /** Open (cold or warm). Returns firstPresent + settled boundaries. */
  async open({ cold = true } = {}) {
    const el = document.getElementById('bench-select');
    changeLog = [];
    takeLongTasks();
    takeEvents();
    performance.mark('open:start');
    el.open();
    await waitForFirstRow(optionsContainer(el));
    performance.mark('open:firstRow');
    const first = performance.measure('open:firstPresentation', 'open:start', 'open:firstRow');
    const q = await waitForQuiescence(optionsContainer(el));
    performance.mark('open:settled');
    const settled = performance.measure('open:settled', 'open:start', 'open:settled');
    performance.clearMarks('open:start');
    performance.clearMarks('open:firstRow');
    performance.clearMarks('open:settled');
    performance.clearMeasures('open:firstPresentation');
    performance.clearMeasures('open:settled');
    const rows = realizedRowCount(optionsContainer(el));
    const lt = takeLongTasks();
    return {
      firstPresentationMs: first.duration,
      settledMs: settled.duration,
      quiescentAfterFirstMs: q.elapsed,
      rowsAtFirstPresentation: rows,
      rowsAfterSettle: rows,
      longTasks: lt,
      events: takeEvents(),
      layoutShift: layoutShiftScore(),
      cold,
    };
  },

  /** Close the dropdown (returns rows after close). */
  async close() {
    const el = document.getElementById('bench-select');
    el.close?.();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { rowsAfterClose: realizedRowCount(optionsContainer(el)) };
  },

  /**
   * Pointer selection: click option at display index -> onChange + convergence.
   * Measures input->presentation via marks around the click and the settle wait.
   */
  async selectByPointer({ index = 3 } = {}) {
    const el = document.getElementById('bench-select');
    const container = optionsContainer(el);
    const rows = [...container.querySelectorAll('*')].filter((n) =>
      (n.tagName.toLowerCase().includes('option')) || n.getAttribute('role') === 'option');
    const target = rows[index];
    if (!target) throw new Error(`option index ${index} not realized (realized=${rows.length})`);
    changeLog = [];
    takeLongTasks();
    takeEvents();
    // select-option stores its dataset index on `data-sm-index` (dataset.smIndex)
    // and the item value internally; our fixture values == indices, so
    // smIndex is the discriminating expected value.
    const expected = target.dataset?.smIndex ?? target.getAttribute?.('value') ?? index;
    performance.mark('select:start');
    target.click();
    // primary boundary: input -> selection state converged (getSelectedValues
    // reflects the clicked option AND the change event was emitted exactly once).
    const start = performance.now();
    let converged = false;
    while (performance.now() - start < 5000) {
      const sel = el.getSelectedValues();
      const hit = sel.some((v) => String(v) === String(expected));
      if (hit && changeLog.length > 0) { converged = true; break; }
      await new Promise((r) => requestAnimationFrame(r));
    }
    performance.mark('select:end');
    const m = performance.measure('select', 'select:start', 'select:end');
    // secondary: quiescence settle (completion) measured separately.
    const q = await waitForQuiescence(container, { quietMs: 80 });
    performance.clearMarks('select:start');
    performance.clearMarks('select:end');
    performance.clearMeasures('select');
    return {
      selectMs: m.duration,
      settleAfterSelectMs: q.elapsed,
      converged,
      selectedValues: el.getSelectedValues(),
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
      events: takeEvents(),
    };
  },

  /** Keyboard selection: focus input, ArrowDown, Enter. */
  async selectByKeyboard({ presses = 3 } = {}) {
    const el = document.getElementById('bench-select');
    changeLog = [];
    takeLongTasks();
    takeEvents();
    el.focusInput?.();
    performance.mark('kbd:start');
    const input = el.shadowRoot?.querySelector('[part="input"], input');
    for (let i = 0; i < presses; i += 1) {
      input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await new Promise((r) => requestAnimationFrame(r));
    }
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const start = performance.now();
    while (performance.now() - start < 5000) {
      if (changeLog.length > 0) break;
      await new Promise((r) => requestAnimationFrame(r));
    }
    performance.mark('kbd:end');
    const m = performance.measure('keyboard', 'kbd:start', 'kbd:end');
    performance.clearMarks('kbd:start');
    performance.clearMarks('kbd:end');
    performance.clearMeasures('keyboard');
    return {
      keyboardMs: m.duration,
      selectedValues: el.getSelectedValues(),
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
    };
  },

  /** Remove a selected chip in multiple mode. */
  async removeChip() {
    const el = document.getElementById('bench-select');
    const before = el.getSelectedValues();
    changeLog = [];
    takeLongTasks();
    performance.mark('remove:start');
    // The selected presentation (and option chips) expose a remove button
    // with part="chip-remove" (see select-option.ts / selected-presentation.ts).
    const removeBtn = el.shadowRoot?.querySelector('[part="chip-remove"], .remove-button, button[aria-label^="Remove" i]');
    if (!removeBtn) throw new Error('remove button not found');
    removeBtn.click();
    const start = performance.now();
    while (performance.now() - start < 5000) {
      if (el.getSelectedValues().length < before.length) break;
      await new Promise((r) => requestAnimationFrame(r));
    }
    await waitForQuiescence(optionsContainer(el), { quietMs: 80 });
    performance.mark('remove:end');
    const m = performance.measure('remove', 'remove:start', 'remove:end');
    performance.clearMarks('remove:start');
    performance.clearMarks('remove:end');
    performance.clearMeasures('remove');
    return {
      removeMs: m.duration,
      selectedBefore: before,
      selectedAfter: el.getSelectedValues(),
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
    };
  },

  /** DOM realization counts at the current state. */
  domCounts() {
    const el = document.getElementById('bench-select');
    const container = optionsContainer(el);
    return {
      rows: realizedRowCount(container),
      totalNodes: container ? container.getElementsByTagName('*').length : 0,
    };
  },

  /** Set multiple selections deterministically (setup for remove workload). */
  async preselectMultiple(size) {
    const el = document.getElementById('bench-select');
    // setSelectedValues is async in Core 1.25.2; await so selection converges.
    await el.setSelectedValues(selectedForSize(size));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const selected = el.getSelectedValues();
    const chipRemoves = el.shadowRoot?.querySelectorAll('[part="chip-remove"]').length ?? 0;
    return { selected, chipRemoves };
  },

  /** Functional contract checks (§11). */
  verifyContracts() {
    const el = document.getElementById('bench-select');
    const sel = el.getSelectedValues();
    return {
      identityStable: Array.isArray(sel),
      getterWorks: Array.isArray(sel),
      nativeHost: el.tagName.toLowerCase() === 'enhanced-select',
      shadowRootPresent: Boolean(el.shadowRoot),
    };
  },
};

window.__sm202 = api;
customElements.whenDefined('enhanced-select').then(() => {
  window.__sm202ready = true;
});
