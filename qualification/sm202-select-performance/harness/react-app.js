/**
 * SM-202 performance harness — React adapter benchmark driver (A-R1).
 *
 * Drives the `@smilodon/react` `Select` component (which wraps the Core
 * `<enhanced-select>` element). Uses `React.createElement` (no JSX transform) so
 * the harness bundles with the SAME Vite config as the native harness.
 *
 * A-R1 corrections (§2, §3, §4, §8):
 *   - Boundaries come from `observeOpen` / `observeInteraction` (explicit
 *     outcomes, separate DOM counts, membership verification, no
 *     success-on-timeout). Component creation + option ingestion are separate
 *     boundaries, and mount readiness waits on Core reporting the items (not a
 *     fixed rAF).
 *   - Validity gate distinguishes NATIVE state (host getSelectedValues) from
 *     COMMITTED parent state (the adapter's React value contract) so a
 *     controlled re-render cannot masquerade as acceptance.
 *   - §8 three controlled mounting models are kept DISTINCT so source
 *     replacement / redundant item ingest is never attributed to controlled
 *     selection:
 *       (A) controlled-stable-ref : a single stable `items` reference; only
 *           `value` changes across selection (value-only updates).
 *       (B) controlled-equiv-arrays : each render passes a NEW array with the
 *           same contents (equivalent-array identity churn).
 *       (C) controlled-source-replacement : the items SOURCE is replaced (new
 *           values) — measured separately, NOT reported as controlled selection.
 *
 * The exposed `window.__sm202` mirrors the native harness API so the same
 * Playwright workloads drive both targets.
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
  classifyRows,
  observeOpen,
  observeInteraction,
  summarizeEventTiming,
  pollUntil,
  waitForCompletion,
} from './instrumentation.mjs';

const host = document.getElementById('host');

let root = null;
let selectRef = null;
let changeLog = [];
let controlledValue = undefined;
/** Latest committed parent value (what the harness believes it has accepted). */
let committedValue = undefined;
let rerender = () => {};
/** Stable items reference for the controlled-stable-ref model. */
let stableItems = null;
/** Current mount config so re-renders use the SAME config (equivalence). */
let currentMount = null;

function measureSync(name, fn) {
  const s = `${name}:start`;
  const e = `${name}:end`;
  performance.mark(s);
  let out;
  let threw = null;
  try { out = fn(); } catch (err) { threw = err; } finally { performance.mark(e); }
  performance.measure(name, s, e);
  const entries = performance.getEntriesByName(name, 'measure');
  const durationMs = entries[entries.length - 1]?.duration ?? null;
  performance.clearMarks(s);
  performance.clearMarks(e);
  performance.clearMeasures(name);
  if (threw) throw threw;
  return { result: out, durationMs };
}

function optionsContainer(el) {
  return el?.shadowRoot?.querySelector('.options-container, [part="options"]') ?? el?.shadowRoot;
}

function hostSelectElement() {
  return host.querySelector('enhanced-select');
}

/** The normalized dataset items (value/label/disabled) for a size. */
function buildItems(size) {
  if (!Array.isArray(window.__dataset) || window.__dataset.length !== size) {
    window.__dataset = buildDataset(size);
  }
  return window.__dataset.map((d) => ({ value: d.value, label: d.label, disabled: d.disabled }));
}

/**
 * Build props for the current mounting model. `model`:
 *   'uncontrolled' | 'controlled-stable-ref' | 'controlled-equiv-arrays' |
 *   'controlled-source-replacement'.
 */
function makeProps(model, size, [controlledChoice]) {
  const base = {
    multiple: Boolean(currentMount?.multiple),
    virtualized: Boolean(currentMount?.virtualized),
    direction: currentMount?.direction,
    ref: (r) => { selectRef = r; },
    onChange: (value) => {
      changeLog.push(value);
      const controlled = model !== 'uncontrolled';
      if (controlled) {
        // Decide acceptance synchronously per the controlled contract: the parent
        // chooses whether to commit the proposed value.
        const accept = typeof controlledChoice === 'function' ? controlledChoice(value) : true;
        if (accept) {
          controlledValue = value;
          committedValue = value;
          if (model === 'controlled-source-replacement') {
            // (C) replace the source: build a NEW dataset and feed it as items.
            window.__dataset = buildDataset(window.__dataset.length);
            stableItems = null;
          }
        }
        rerender();
      }
    },
  };
  // items identity depends on the model.
  if (model === 'controlled-stable-ref') {
    if (!stableItems) stableItems = buildItems(size);
    base.items = stableItems; // (A) same reference across value-only updates
  } else if (model === 'controlled-equiv-arrays') {
    base.items = buildItems(size); // (B) new array each render, same contents
  } else if (model === 'controlled-source-replacement') {
    base.items = buildItems(size); // (C) may be a genuinely new source
  } else {
    base.items = buildItems(size); // uncontrolled: array built once at mount
  }
  if (model !== 'uncontrolled') base.value = controlledValue;
  return base;
}

function mountModelDescriptor(model) {
  if (model === 'uncontrolled') return { controlled: false, itemsIdentity: 'fresh-at-mount' };
  if (model === 'controlled-stable-ref') return { controlled: true, itemsIdentity: 'stable-reference' };
  if (model === 'controlled-equiv-arrays') return { controlled: true, itemsIdentity: 'new-array-same-contents' };
  if (model === 'controlled-source-replacement') return { controlled: true, itemsIdentity: 'source-replacement' };
  return { controlled: false, itemsIdentity: model };
}

function snapshot() {
  return {
    selectedValues: selectRef?.getSelectedValues?.() ?? [],
    committedValue,
    changeCount: changeLog.length,
    changePayloads: changeLog.slice(),
  };
}

function optionRows(el) {
  const container = optionsContainer(el);
  return [...(container?.querySelectorAll('*') ?? [])].filter((n) =>
    n.tagName.toLowerCase().includes('option') || n.getAttribute('role') === 'option');
}

function rowIdentity(row) {
  const raw = row?.dataset?.smIndex ?? row?.getAttribute?.('data-sm-index') ?? row?.getAttribute?.('value');
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

const api = {
  capabilities,

  prepare({ size = 1000 } = {}) {
    const { result, durationMs } = measureSync('dataset-build', () => buildDataset(size));
    window.__dataset = result;
    window.__sm202plan = {
      size,
      grouped: null,
      optionCount: size,
      headerCount: 0,
      values: result.map((d) => d.value),
      disabled: result.filter((d) => d.disabled).map((d) => d.value),
      indices: result.map((_, i) => i),
      virtualizeAllowed: false,
    };
    return { datasetBuildMs: durationMs, size: result.length };
  },

  /**
   * Mount the React Select and ingest `size` items. `controlledChoice` is a
   * predicate the runner supplies (as source text) to model controlled
   * acceptance/rejection; by default accept-all. Reports componentCreation,
   * optionIngestion and ready-to-open as SEPARATE boundaries.
   */
  async mount({
    size = 1000,
    multiple = false,
    virtualized = false,
    model = 'uncontrolled',
    controlledChoice,
    direction = 'ltr',
  } = {}) {
    if (!window.__sm202plan || window.__sm202plan.size !== size) api.prepare({ size });
    if (root) { root.unmount(); root = null; }
    host.innerHTML = '';
    changeLog = [];
    controlledValue = model === 'uncontrolled' ? undefined : (multiple ? [] : '');
    committedValue = controlledValue;
    stableItems = null;
    currentMount = { model, multiple, virtualized, direction };
    // Build the acceptance predicate from source (so Playwright can pass it).
    let choice;
    try { choice = controlledChoice ? new Function('value', `return (${controlledChoice})(value);`) : undefined; } catch { choice = undefined; }

    const container = document.createElement('div');
    host.appendChild(container);
    root = createRoot(container);
    // Wire the controlled re-render path: when a controlled onChange commits a
    // new value, re-render with the CURRENT model/controlledValue so the adapter's
    // commit effect drives native selection. (Previously a no-op, which left
    // controlled selection unapplied to the Core host — see A-R1 §8 finding.)
    rerender = () => {
      if (!root) return;
      root.render(h('div', null, h(Select, makeProps(model, size, [choice]))));
    };
    takeLongTasks();
    takeEvents();

    // componentCreation + optionIngestion around render(): the React adapter
    // pushes items into Core in a post-commit useEffect, so render() covers both.
    // We separate the pure render() call from the effect-flush/ingest wait below.
    const { durationMs: renderMs } = measureSync('react-render', () => {
      root.render(h('div', null, h(Select, makeProps(model, size, [choice]))));
    });
    // option ingestion readiness: wait until Core reports the items are ingested.
    const t0 = performance.now();
    const ready = await pollUntil(() => {
      const el = hostSelectElement();
      const loaded = typeof el?.loadedItems?.length === 'number' ? el.loadedItems.length : -1;
      return loaded === size || realizedRowCount(optionsContainer(el)) > 0;
    }, 10000);
    const ingestMs = ready.outcome === 'completed' ? performance.now() - t0 : null;
    const el = hostSelectElement();
    return {
      renderMs,
      componentCreateMs: renderMs,          // pure root.render() call
      optionIngestionMs: ingestMs,          // effect flush + Core ingest readiness
      mountMs: ready.outcome === 'completed' ? renderMs + (ingestMs ?? 0) : null,
      ingested: ready.outcome === 'completed',
      ready: Boolean(el),
      datasetSize: size,
      mountedOptionsBeforeOpen: realizedRowCount(optionsContainer(el)),
      model,
      direction,
      ...mountModelDescriptor(model),
    };
  },

  async open({ cold = true } = {}) {
    const el = hostSelectElement();
    changeLog = [];
    takeLongTasks();
    takeEvents();
    const obs = await observeOpen({
      requestOpen: () => selectRef?.open?.(),
      container: optionsContainer(el),
      expectedOptionCount: window.__sm202plan.optionCount ?? window.__sm202plan.size,
      expectedIndices: window.__sm202plan.indices,
      grouped: Boolean(window.__sm202plan.grouped),
      expectedHeaderCount: window.__sm202plan.headerCount ?? 0,
      timeoutMs: 30000,
    });
    return { ...obs, longTasks: takeLongTasks(), events: takeEvents(), layoutShift: layoutShiftScore(), cold };
  },

  async close() {
    selectRef?.close?.();
    return { rowsAfterClose: realizedRowCount(optionsContainer(hostSelectElement())) };
  },

  async startTrustedOpen({ cold = true } = {}) {
    changeLog = [];
    takeLongTasks();
    takeEvents();
    return { started: true, cold };
  },

  async observeAfterOpenInput({ cold = true } = {}) {
    const el = hostSelectElement();
    const obs = await observeOpen({
      requestOpen: () => {},
      container: optionsContainer(el),
      expectedOptionCount: window.__sm202plan.optionCount ?? window.__sm202plan.size,
      expectedIndices: window.__sm202plan.indices,
      grouped: Boolean(window.__sm202plan.grouped),
      expectedHeaderCount: window.__sm202plan.headerCount ?? 0,
      timeoutMs: 30000,
    });
    return { ...obs, longTasks: takeLongTasks(), events: takeEvents(), layoutShift: layoutShiftScore(), cold };
  },

  armInteraction() {
    changeLog = [];
    takeLongTasks();
    takeEvents();
    return { armed: true };
  },

  /**
   * TRUSTED interaction boundary (§3) — mirrors the native driver. After
   * Playwright delivers a real pointer/keyboard event, convergence latency is
   * measured from `inputTimeMs` to the selection state reflecting it, and it is
   * never mixed with the programmatic `automationCommandMs`.
   */
  async observeTrustedConvergence(kind, value, inputTimeMs) {
    const el = hostSelectElement();
    const selected = () => (selectRef?.getSelectedValues?.() ?? el?.getSelectedValues?.() ?? []);
    const t0 = typeof inputTimeMs === 'number' ? inputTimeMs : performance.now();
    const predicate = {
      selected: () => selected().some((v) => String(v) === String(value)),
      removed: () => !selected().some((v) => String(v) === String(value)),
      changed: () => changeLog.length > 0,
    }[kind];
    const conv = await pollUntil(() => (predicate ? predicate() : false), 5000);
    const convergenceMs = conv.outcome === 'completed' ? performance.now() - t0 : null;
    const container = optionsContainer(el);
    let completionMs = null;
    let completionOutcome = 'skipped';
    if (conv.outcome === 'completed' && container) {
      const q = await waitForCompletion(container, { expectedIndices: null, quietMs: 80, timeoutMs: 5000 });
      completionOutcome = q.outcome;
      completionMs = q.outcome === 'completed' ? performance.now() - t0 : null;
    }
    return {
      trusted: true,
      kind,
      value,
      trustedConvergenceMs: convergenceMs,
      deferredCompletionMs: completionMs,
      outcomes: { convergence: conv.outcome, completion: completionOutcome },
      converged: conv.outcome === 'completed',
      timedOut: conv.outcome === 'timeout',
      eventTiming: summarizeEventTiming(takeEvents(), { programmatic: false }),
    };
  },

  listOptionRows() {
    const el = hostSelectElement();
    return optionRows(el).map((row, i) => {
      const r = typeof row.getBoundingClientRect === 'function' ? row.getBoundingClientRect() : null;
      return {
        domIndex: i,
        identity: rowIdentity(row),
        disabled: typeof row.hasAttribute === 'function' && (row.hasAttribute('disabled') || row.getAttribute('aria-disabled') === 'true'),
        rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
      };
    });
  },

  /** Screen-space rect of the control's open affordance (for trusted open click). */
  openAnchorRect() {
    const el = hostSelectElement();
    if (!el) return null;
    const target = el.shadowRoot?.querySelector('[part="trigger"], [part="control"], button, [tabindex]') ?? el;
    const r = target.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  },

  convergeSelected(value, timeoutMs = 5000) {
    const el = hostSelectElement();
    return pollUntil(() => (selectRef?.getSelectedValues?.() ?? el?.getSelectedValues?.() ?? [])
      .some((v) => String(v) === String(value)), timeoutMs);
  },

  convergeRemoved(value, timeoutMs = 5000) {
    const el = hostSelectElement();
    return pollUntil(() => !(selectRef?.getSelectedValues?.() ?? el?.getSelectedValues?.() ?? [])
      .some((v) => String(v) === String(value)), timeoutMs);
  },

  convergeChanged(timeoutMs = 5000) {
    return pollUntil(() => changeLog.length > 0, timeoutMs);
  },

  /** Focus the input and report the active option identity for trusted keyboard. */
  armKeyboard() {
    const el = hostSelectElement();
    changeLog = [];
    takeLongTasks();
    takeEvents();
    el?.focusInput?.();
    const input = el?.shadowRoot?.querySelector('[part="input"], input');
    input?.focus?.();
    const active = el?.shadowRoot?.querySelector('[data-active="true"], [aria-selected="true"][data-sm-index], .option.active, .active');
    return { armed: true, activeIdentity: active ? rowIdentity(active) : null };
  },

  async snapshotWait() {
    const el = hostSelectElement();
    const q = await pollUntil(() => realizedRowCount(optionsContainer(el)) > 0, 5000);
    return { snapshot: snapshot(), rowsAtEnd: realizedRowCount(optionsContainer(el)), domReady: q.outcome };
  },

  /** Programmatic pointer select (DIAGNOSTIC; synthetic dispatch). */
  async selectProgrammatic({ index = 3 } = {}) {
    const el = hostSelectElement();
    const rows = optionRows(el);
    const target = rows[index];
    if (!target) throw new Error(`option index ${index} not realized (realized=${rows.length})`);
    const expected = rowIdentity(target) ?? index;
    const obs = await observeInteraction({
      dispatch: () => target.click(),
      converged: () => (selectRef?.getSelectedValues?.() ?? []).some((v) => String(v) === String(expected)) && changeLog.length > 0,
      container: optionsContainer(el),
    });
    return {
      ...obs,
      selectMs: obs.selectionConvergenceMs,
      converged: obs.converged,
      selectedValues: selectRef?.getSelectedValues?.() ?? [],
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
      eventTiming: summarizeEventTiming(takeEvents(), { name: 'click', programmatic: true }),
    };
  },

  async keyboardProgrammatic({ presses = 3 } = {}) {
    const el = hostSelectElement();
    changeLog = [];
    takeLongTasks();
    el?.focusInput?.();
    const input = el?.shadowRoot?.querySelector('[part="input"], input');
    const obs = await observeInteraction({
      dispatch: () => {
        for (let i = 0; i < presses; i += 1) {
          input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        }
        input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      },
      converged: () => changeLog.length > 0,
      container: optionsContainer(el),
    });
    return { ...obs, keyboardMs: obs.selectionConvergenceMs, selectedValues: selectRef?.getSelectedValues?.() ?? [], changeCount: changeLog.length, longTasks: takeLongTasks() };
  },

  async removeProgrammatic() {
    const el = hostSelectElement();
    const before = selectRef?.getSelectedValues?.() ?? [];
    changeLog = [];
    takeLongTasks();
    const removeBtn = el?.shadowRoot?.querySelector('[part="chip-remove"], .remove-button, button[aria-label^="Remove" i]');
    if (!removeBtn) throw new Error('remove button not found');
    const obs = await observeInteraction({
      dispatch: () => removeBtn.click(),
      converged: () => (selectRef?.getSelectedValues?.() ?? []).length < before.length,
      container: optionsContainer(el),
    });
    return {
      ...obs,
      removeMs: obs.selectionConvergenceMs,
      selectedBefore: before,
      selectedAfter: selectRef?.getSelectedValues?.() ?? [],
      removedValue: before[0],
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
    };
  },

  domCounts() {
    const container = optionsContainer(hostSelectElement());
    return {
      rows: realizedRowCount(container),
      totalNodes: container ? container.querySelectorAll('*').length : 0,
      classified: classifyRows(container),
    };
  },

  async preselectMultiple(size) {
    const el = hostSelectElement();
    if (typeof el?.setSelectedValues === 'function') {
      await el.setSelectedValues(selectedForSize(size));
    }
    const selected = selectRef?.getSelectedValues?.() ?? [];
    return { selected, chipRemoves: el?.shadowRoot?.querySelectorAll('[part="chip-remove"]').length ?? 0 };
  },

  /* ------------------------------------------------------------------------ */
  /* Validity gate (§4) — native state AND committed parent state separately   */
  /* ------------------------------------------------------------------------ */

  /** SELECT validity for React, splitting NATIVE vs COMMITTED parent state. */
  assertSelected(identity) {
    const el = hostSelectElement();
    const native = selectRef?.getSelectedValues?.() ?? el?.getSelectedValues?.() ?? [];
    const reasons = [];
    // NATIVE state must include the expected identity.
    if (!native.some((v) => String(v) === String(identity))) reasons.push(`native selection lacks ${identity} (got ${JSON.stringify(native)})`);
    // COMMITTED parent state (controlled): the parent must have accepted it.
    const isControlled = committedValue !== undefined;
    if (isControlled) {
      const committedArr = Array.isArray(committedValue) ? committedValue : [committedValue];
      const committedHas = committedArr.some((v) => String(v) === String(identity));
      // The parent only commits what it accepts; for accept-all it equals native.
      if (!committedHas && changeLog.length > 0) {
        // rejection model may legitimately not commit — flag only if the model
        // is accept-all (no rejection predicate). The runner knows the model.
        reasons.push(`committed parent value lacks ${identity} (got ${JSON.stringify(committedValue)})`);
      }
    }
    if (changeLog.length !== 1) reasons.push(`expected exactly 1 change callback, got ${changeLog.length}`);
    return { valid: reasons.length === 0, reasons, nativeSelection: native, committedValue, changeCount: changeLog.length };
  },

  assertRemoved(removedValue, selectedBefore) {
    const native = selectRef?.getSelectedValues?.() ?? [];
    const reasons = [];
    const remainingExpected = (selectedBefore ?? []).filter((v) => String(v) !== String(removedValue));
    if (native.some((v) => String(v) === String(removedValue))) reasons.push(`removed value ${removedValue} still selected`);
    for (const v of remainingExpected) {
      if (!native.some((x) => String(x) === String(v))) reasons.push(`remaining value ${v} lost after remove`);
    }
    if (changeLog.length !== 1) reasons.push(`expected exactly 1 change callback on remove, got ${changeLog.length}`);
    return { valid: reasons.length === 0, reasons, selectedAfter: native, changeCount: changeLog.length };
  },

  assertKeyboard(expectedValue) {
    const native = selectRef?.getSelectedValues?.() ?? [];
    const reasons = [];
    if (expectedValue == null) reasons.push('no expected keyboard option identity was supplied');
    else if (!native.some((v) => String(v) === String(expectedValue))) reasons.push(`keyboard did not select expected value ${expectedValue} (got ${JSON.stringify(native)})`);
    if (changeLog.length !== 1) reasons.push(`expected exactly 1 change callback on keyboard select, got ${changeLog.length}`);
    return { valid: reasons.length === 0, reasons, selectedValues: native, changeCount: changeLog.length };
  },

  assertDisabledIgnored(value, selectedBefore) {
    const native = selectRef?.getSelectedValues?.() ?? [];
    const reasons = [];
    if (native.some((v) => String(v) === String(value))) reasons.push(`disabled option ${value} became selected`);
    if (changeLog.length !== 0) reasons.push(`disabled option produced ${changeLog.length} change callback(s), expected 0`);
    if (JSON.stringify(native) !== JSON.stringify(selectedBefore)) reasons.push('selection changed after interacting with a disabled option');
    return { valid: reasons.length === 0, reasons, selectedAfter: native, changeCount: changeLog.length };
  },

  /**
   * Controlled ACCEPT/REJECT probe (§4): when the parent rejects, native state
   * must be restored to the committed value and NO new commit occurs. This is a
   * SEPARATE assertion the runner invokes only for the rejection model.
   */
  assertControlledRestored(expectedCommitted) {
    const native = selectRef?.getSelectedValues?.() ?? [];
    const reasons = [];
    const expected = Array.isArray(expectedCommitted) ? expectedCommitted : [expectedCommitted];
    if (JSON.stringify([...native].map(String)) !== JSON.stringify([...expected].map(String))) {
      reasons.push(`native state ${JSON.stringify(native)} not restored to committed ${JSON.stringify(expected)}`);
    }
    if (JSON.stringify(committedValue) !== JSON.stringify(expectedCommitted)) {
      reasons.push(`parent committed ${JSON.stringify(committedValue)} changed despite rejection`);
    }
    return { valid: reasons.length === 0, reasons, nativeSelection: native, committedValue };
  },

  hostIdentity() {
    const el = hostSelectElement();
    if (!el) return { present: false };
    if (!el.__sm202Identity) el.__sm202Identity = `host-${Math.random().toString(36).slice(2)}`;
    return {
      present: true,
      identity: el.__sm202Identity,
      nativeHost: el.tagName.toLowerCase() === 'enhanced-select',
      shadowRootPresent: Boolean(el.shadowRoot),
      isConnected: el.isConnected,
    };
  },
};

window.__sm202 = api;
window.__sm202ready = true;

/* Profiling-window helpers (§12): arm/take long-task + max-interaction-task for
 * a single phase, so the runner can attribute scripting/long-task cost to that
 * phase only. */
window.__sm202ArmPerf = () => {
  takeLongTasks();
  takeEvents();
};
window.__sm202TakePerf = () => {
  const longTasks = takeLongTasks() ?? [];
  const events = takeEvents() ?? [];
  const interactions = events.filter((e) => (e.interactionId ?? 0) > 0);
  const maxInteractionTaskMs = interactions.reduce((m, e) => Math.max(m, e.duration || 0), 0) || null;
  return {
    longTaskCount: longTasks.length,
    longTaskTotalMs: +longTasks.reduce((n, t) => n + (t.duration || 0), 0).toFixed(2),
    maxLongTaskMs: longTasks.reduce((m, t) => Math.max(m, t.duration || 0), 0) || null,
    maxInteractionTaskMs,
    interactionCount: interactions.length,
  };
};
