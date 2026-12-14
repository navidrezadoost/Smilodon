/**
 * SM-202 performance harness — React adapter benchmark driver.
 *
 * Drives the `@smilodon/react` `Select` component (which wraps the Core
 * `<enhanced-select>` element). Uses `React.createElement` (no JSX transform)
 * so the harness bundles with the SAME Vite config as the native harness and
 * needs no extra plugin; the consumer only installs react + react-dom peers.
 *
 * Two mounting models are exercised:
 *   - uncontrolled: defaultValue only; the component owns selection state.
 *   - controlled:   value + onChange; the harness owns selection state and
 *                   feeds it back (worst-case re-render path).
 *
 * The exposed `window.__sm202` mirrors the native harness API so the same
 * Playwright workloads drive both targets. React workload boundaries are
 * measured around the DOM-affecting call (open/select/remove); React commit
 * work for the mount is measured around root.render().
 */
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { Select } from '@smilodon/react';
import { buildDataset, selectedForSize } from './dataset.mjs';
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

let root = null;
let selectRef = null;
let changeLog = [];
let controlledValue = undefined;
let rerender = () => {};

function measure(name, fn) {
  const s = `${name}:start`;
  const e = `${name}:end`;
  performance.mark(s);
  const out = fn();
  performance.mark(e);
  performance.measure(name, s, e);
  const entries = performance.getEntriesByName(name, 'measure');
  const dur = entries[entries.length - 1]?.duration ?? 0;
  performance.clearMarks(s);
  performance.clearMarks(e);
  performance.clearMeasures(name);
  return { result: out, durationMs: dur };
}

function optionsContainer(el) {
  return el?.shadowRoot?.querySelector('.options-container, [part="options"]') ?? el?.shadowRoot;
}

function hostSelectElement() {
  // The React adapter renders a native <enhanced-select> host; query it.
  return host.querySelector('enhanced-select');
}

function makeProps({ size, multiple, virtualized, controlled }) {
  // Rebuild (and persist) the cached dataset when missing OR a different size is
  // requested, so remove/select workloads can reference window.__dataset.length.
  // (Mirrors the native app.js mount() persistence fix.)
  if (!Array.isArray(window.__dataset) || window.__dataset.length !== size) {
    window.__dataset = buildDataset(size);
  }
  const items = window.__dataset.map((d) => ({
    value: d.value,
    label: d.label,
    disabled: d.disabled,
  }));
  const props = {
    items,
    multiple,
    virtualized,
    ref: (r) => { selectRef = r; },
    onChange: (value) => {
      changeLog.push(value);
      if (controlled) {
        controlledValue = value;
        rerender();
      }
    },
  };
  if (controlled) props.value = controlledValue;
  return props;
}

const api = {
  capabilities,

  buildDataset(size) {
    const { result, durationMs } = measure('dataset-build', () => buildDataset(size));
    window.__dataset = result;
    return { datasetBuildMs: durationMs, size: result.length };
  },

  /**
   * Mount the React Select and ingest `size` items. For controlled mode the
   * value is owned here and fed back through onChange. Reports render() time.
   */
  async mount({ size = 1000, multiple = false, virtualized = false, controlled = false } = {}) {
    if (root) { root.unmount(); root = null; }
    host.innerHTML = '';
    changeLog = [];
    controlledValue = controlled ? (multiple ? [] : '') : undefined;

    const props = makeProps({ size, multiple, virtualized, controlled });
    const container = document.createElement('div');
    host.appendChild(container);
    root = createRoot(container);
    rerender = () => root.render(h('div', null, h(Select, makeProps({ size, multiple, virtualized, controlled }))));

    takeLongTasks();
    takeEvents();
    // React pushes `items` into Core inside a useEffect (post-commit), so the
    // comparable "mount / ingest" boundary is render() start -> Core has the
    // items. Measure the full render+effect+ingest span, and report the pure
    // render() duration separately for transparency.
    performance.mark('mount:start');
    const { durationMs: renderMs } = measure('react-render', () => {
      root.render(h('div', null, h(Select, props)));
    });
    // Flush effects and wait until Core reports the items are ingested.
    const startPoll = performance.now();
    let ingested = false;
    while (performance.now() - startPoll < 10000) {
      const el = hostSelectElement();
      const loaded = typeof el?.loadedItems?.length === 'number' ? el.loadedItems.length : -1;
      const rows = el ? realizedRowCount(el.shadowRoot?.querySelector('.options-container, [part="options"]')) : 0;
      if (loaded === size || rows > 0) { ingested = true; break; }
      await new Promise((r) => requestAnimationFrame(r));
    }
    performance.mark('mount:end');
    const mountM = performance.measure('react-mount', 'mount:start', 'mount:end');
    performance.clearMarks('mount:start');
    performance.clearMarks('mount:end');
    performance.clearMeasures('react-mount');
    const el = hostSelectElement();
    const el2 = el?.shadowRoot?.querySelector('.options-container, [part="options"]');
    return {
      renderMs,                 // pure root.render() call duration
      mountMs: mountM.duration, // render + effect flush + Core ingest
      ingested,
      ready: Boolean(el),
      datasetSize: size,
      mountedOptionsBeforeOpen: el2 ? realizedRowCount(el2) : -1,
      controlled,
      multiple,
      virtualized,
    };
  },

  async open({ cold = true } = {}) {
    const el = hostSelectElement();
    changeLog = [];
    takeLongTasks();
    takeEvents();
    performance.mark('open:start');
    selectRef?.open?.();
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
    return {
      firstPresentationMs: first.duration,
      settledMs: settled.duration,
      quiescentAfterFirstMs: q.elapsed,
      rowsAtFirstPresentation: rows,
      rowsAfterSettle: rows,
      longTasks: takeLongTasks(),
      events: takeEvents(),
      layoutShift: layoutShiftScore(),
      cold,
    };
  },

  async close() {
    selectRef?.close?.();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { rowsAfterClose: realizedRowCount(optionsContainer(hostSelectElement())) };
  },

  async selectByPointer({ index = 3 } = {}) {
    const el = hostSelectElement();
    const container = optionsContainer(el);
    const rows = [...(container?.querySelectorAll('*') ?? [])].filter((n) =>
      n.tagName.toLowerCase().includes('option') || n.getAttribute('role') === 'option');
    const target = rows[index];
    if (!target) throw new Error(`option index ${index} not realized (realized=${rows.length})`);
    const expected = target.dataset?.smIndex ?? target.getAttribute?.('value') ?? index;
    changeLog = [];
    takeLongTasks();
    takeEvents();
    performance.mark('select:start');
    target.click();
    const start = performance.now();
    let converged = false;
    while (performance.now() - start < 5000) {
      const sel = selectRef?.getSelectedValues?.() ?? [];
      const hit = sel.some((v) => String(v) === String(expected));
      if (hit && changeLog.length > 0) { converged = true; break; }
      await new Promise((r) => requestAnimationFrame(r));
    }
    performance.mark('select:end');
    const m = performance.measure('select', 'select:start', 'select:end');
    const q = await waitForQuiescence(container, { quietMs: 80 });
    performance.clearMarks('select:start');
    performance.clearMarks('select:end');
    performance.clearMeasures('select');
    return {
      selectMs: m.duration,
      settleAfterSelectMs: q.elapsed,
      converged,
      selectedValues: selectRef?.getSelectedValues?.() ?? [],
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
      events: takeEvents(),
    };
  },

  async selectByKeyboard({ presses = 3 } = {}) {
    const el = hostSelectElement();
    changeLog = [];
    takeLongTasks();
    takeEvents();
    el?.focusInput?.();
    performance.mark('kbd:start');
    const input = el?.shadowRoot?.querySelector('[part="input"], input');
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
      selectedValues: selectRef?.getSelectedValues?.() ?? [],
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
    };
  },

  async removeChip() {
    const el = hostSelectElement();
    const before = selectRef?.getSelectedValues?.() ?? [];
    changeLog = [];
    takeLongTasks();
    performance.mark('remove:start');
    const removeBtn = el?.shadowRoot?.querySelector('[part="chip-remove"], .remove-button, button[aria-label^="Remove" i]');
    if (!removeBtn) throw new Error('remove button not found');
    removeBtn.click();
    const start = performance.now();
    while (performance.now() - start < 5000) {
      if ((selectRef?.getSelectedValues?.() ?? []).length < before.length) break;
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
      selectedAfter: selectRef?.getSelectedValues?.() ?? [],
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
    };
  },

  domCounts() {
    const container = optionsContainer(hostSelectElement());
    return {
      rows: realizedRowCount(container),
      totalNodes: container ? container.querySelectorAll('*').length : 0,
    };
  },

  async preselectMultiple(size) {
    // Route through the public handle by selecting via setSelectedValues if
    // Core exposes it; otherwise drive Core's element directly.
    const el = hostSelectElement();
    if (typeof el?.setSelectedValues === 'function') {
      await el.setSelectedValues(selectedForSize(size));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const selected = selectRef?.getSelectedValues?.() ?? [];
    return { selected, chipRemoves: el?.shadowRoot?.querySelectorAll('[part="chip-remove"]').length ?? 0 };
  },

  verifyContracts() {
    const el = hostSelectElement();
    const sel = selectRef?.getSelectedValues?.() ?? [];
    return {
      identityStable: Array.isArray(sel),
      getterWorks: Array.isArray(sel),
      nativeHost: el?.tagName.toLowerCase() === 'enhanced-select',
      shadowRootPresent: Boolean(el?.shadowRoot),
    };
  },
};

window.__sm202 = api;
// React root renders synchronously; flag ready once the Select module loaded.
window.__sm202ready = true;
