/**
 * SM-202 performance harness — native Core benchmark driver (A-R1).
 *
 * Imports the target `@smilodon/core` build (published or packed, resolved by the
 * Vite build's node_modules — the SAME source is used for both). Exposes
 * `window.__sm202` for Playwright to drive.
 *
 * A-R1 corrections (§2–§4):
 *   - Boundaries come from `observeOpen` / `observeInteraction` in
 *     instrumentation.mjs: explicit outcomes, separate DOM counts per boundary,
 *     membership verification, no success-on-timeout.
 *   - The driver exposes BOTH an `observe*Programmatic` path (synthetic dispatch;
 *     its command duration is reported as `automationCommandMs`, never as input
 *     latency) and in-page helpers the Playwright driver uses for the TRUSTED
 *     input path (`startTrustedOpen` / `converge*` / `snapshot*`). The runner
 *     records the trusted input delay from Playwright's real pointer/keyboard.
 *   - A validity gate (`assertSelected` / `assertRemoved` / `assertKeyboard`)
 *     checks the ACTUAL selected identity, callback count and payload — not
 *     merely `Array.isArray`. A failed invariant returns `{ valid:false, reason }`
 *     so the runner can invalidate the observation (§4).
 *
 * The dataset is installed on `window.__sm202.plan` by `prepare()`, and its
 * option identities (indices; == values for this fixture) are what completion is
 * verified against.
 */
import '@smilodon/core';
import {
  buildDataset,
  buildGroupedDataset,
  flattenGrouped,
  selectedForSize,
} from './dataset.mjs';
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

/** Track every consumer proposal (onChange) for exactly-once semantics. */
let changeLog = [];
/** Plan for the current mount: identity + config the assertions check against. */
let plan = null;

function optionsContainer(el) {
  return el?.shadowRoot?.querySelector('.options-container, [part="options"]') ?? el?.shadowRoot;
}

function makeSelect({
  multiple = false,
  virtualize = true,
  searchable = false,
  direction = 'ltr',
  selectedFirst = false,
} = {}) {
  const el = document.createElement('enhanced-select');
  el.id = 'bench-select';
  host.innerHTML = '';
  host.appendChild(el);
  el.updateConfig({
    searchable,
    // SelectionMode is 'single' | 'multi' (see @smilodon/core contracts).
    selection: { mode: multiple ? 'multi' : 'single', closeOnSelect: false },
    virtualize,
    // Secondary scenario config (§9): RTL direction and selected-first ordering.
    // `selectedOptions.placement` is 'original' | 'selected-first' (global-config).
    direction,
    selectedOptions: { placement: selectedFirst ? 'selected-first' : 'original' },
  });
  el.addEventListener('change', (e) => {
    const detail = e.detail || {};
    changeLog.push(detail.selectedValues ?? detail.value ?? null);
  });
  return el;
}

/** Measure a synchronous span with a single performance.measure. */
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

function expectedIndicesFor(size) {
  const out = new Array(size);
  for (let i = 0; i < size; i += 1) out[i] = i;
  return out;
}

/** Snapshot selected state + capture the "received input" instant. */
function snapshot(el) {
  return {
    selectedValues: el.getSelectedValues(),
    changeCount: changeLog.length,
    changePayloads: changeLog.slice(),
  };
}

/** A row's selection identity: fixture value == smIndex (== dataset index). */
function rowIdentity(row) {
  const raw = row?.dataset?.smIndex ?? row?.getAttribute?.('data-sm-index') ?? row?.getAttribute?.('value');
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** Option rows currently realized, in DOM order. */
function optionRows(el) {
  const container = optionsContainer(el);
  return [...container.querySelectorAll('*')].filter((n) => {
    const tag = n.tagName.toLowerCase();
    return tag.includes('option') || n.getAttribute('role') === 'option';
  });
}

const api = {
  capabilities,

  /**
   * Build the dataset + plan for `size` items. `virtualizeAllowed:false` is
   * recorded to prove programmatic perf runs never activate windowed rendering
   * (§13): the harness relies on the default chunked path only.
   *
   * When `grouped` is supplied (`{groupCount, perGroup}`), the plan is built from
   * a grouped dataset; `indices` is the flattened option identity order and
   * `headerCount` the number of group headers (used for completion verification).
   */
  prepare({ size = 1000, grouped = null } = {}) {
    if (grouped) {
      const { result, durationMs } = measureSync('dataset-build', () => buildGroupedDataset(grouped.groupCount, grouped.perGroup));
      const flat = flattenGrouped(result);
      window.__dataset = null;
      window.__groupedDataset = result;
      plan = {
        size: flat.optionCount,
        grouped,
        groupedItems: result,
        headerCount: flat.headerCount,
        optionCount: flat.optionCount,
        values: flat.indices,
        disabled: [],
        indices: flat.indices,
        virtualizeAllowed: false,
      };
      window.__sm202plan = plan;
      return { datasetBuildMs: durationMs, size: flat.optionCount, grouped: true, headerCount: flat.headerCount };
    }
    const { result, durationMs } = measureSync('dataset-build', () => buildDataset(size));
    window.__dataset = result;
    window.__groupedDataset = null;
    plan = {
      size,
      grouped: null,
      values: result.map((d) => d.value),
      disabled: result.filter((d) => d.disabled).map((d) => d.value),
      indices: expectedIndicesFor(size),
      virtualizeAllowed: false, // diagnostic guard: never enable private windowing
    };
    // Convenience global for remove/select setup.
    window.__sm202plan = plan;
    return { datasetBuildMs: durationMs, size: result.length };
  },

  /** Mount + ingest: component creation + option ingestion as separate boundaries. */
  async mount({
    size = 1000,
    multiple = false,
    virtualize = true,
    searchable = false,
    direction = 'ltr',
    selectedFirst = false,
    grouped = null,
  } = {}) {
    if (!plan || plan.size !== size || (grouped && !plan.grouped) || (!grouped && plan.grouped)) {
      api.prepare({ size, grouped });
    }
    changeLog = [];
    takeLongTasks();
    takeEvents();
    // componentCreation: instantiate + configure the element.
    const create = measureSync('component-create', () => makeSelect({ multiple, virtualize, searchable, direction, selectedFirst }));
    const el = create.result;
    // optionIngestion: setItems (registry) — distinct from component creation.
    const ingest = measureSync('set-items', () => {
      if (grouped) {
        const groups = window.__groupedDataset.map((g) => ({
          label: g.label,
          options: g.options.map((d) => ({ value: d.value, label: d.label, disabled: d.disabled })),
        }));
        el.setGroupedItems(groups);
      } else {
        el.setItems(window.__dataset.map((d) => ({ value: d.value, label: d.label, disabled: d.disabled })));
      }
    });
    // readiness: element usable (customElements upgraded, connected).
    return {
      componentCreateMs: create.durationMs,
      setItemsMs: ingest.durationMs,        // ingestion boundary
      ready: Boolean(el.isConnected),
      datasetSize: window.__sm202plan.optionCount ?? window.__sm202plan.size,
      grouped: Boolean(grouped),
      direction,
      selectedFirst,
      mountedOptionsBeforeOpen: realizedRowCount(optionsContainer(el)),
    };
  },

  /**
   * Programmatic open (DIAGNOSTIC path): open() then observe the nine boundaries.
   * `firstPresentationMs`/`settledMs` are retained for compatibility but now come
   * from the corrected boundary observer.
   */
  async open({ cold = true } = {}) {
    const el = document.getElementById('bench-select');
    changeLog = [];
    takeLongTasks();
    takeEvents();
    const obs = await observeOpen({
      requestOpen: () => el.open(),
      container: optionsContainer(el),
      expectedOptionCount: window.__sm202plan.optionCount ?? window.__sm202plan.size,
      expectedIndices: window.__sm202plan.indices,
      grouped: Boolean(window.__sm202plan.grouped),
      expectedHeaderCount: window.__sm202plan.headerCount ?? 0,
      timeoutMs: 30000,
    });
    // requestOpen is invoked by observeOpen synchronously at its start; mark now.
    return {
      ...obs,
      longTasks: takeLongTasks(),
      events: takeEvents(),
      layoutShift: layoutShiftScore(),
      cold,
    };
  },

  /** Close the dropdown (returns rows after close). */
  async close() {
    const el = document.getElementById('bench-select');
    el.close?.();
    return { rowsAfterClose: realizedRowCount(optionsContainer(el)) };
  },

  /** Ready the el for a trusted open driven by Playwright. */
  async startTrustedOpen({ cold = true } = {}) {
    changeLog = [];
    takeLongTasks();
    takeEvents();
    return { started: true, cold };
  },

  /**
   * After a TRUSTED open input has been delivered by Playwright (real click on the
   * control), observe the nine boundaries starting immediately.
   */
  async observeAfterOpenInput({ cold = true } = {}) {
    const el = document.getElementById('bench-select');
    const obs = await observeOpen({
      // The user input already invoked open(); requestOpen is a no-op marker here.
      requestOpen: () => {},
      container: optionsContainer(el),
      expectedOptionCount: window.__sm202plan.optionCount ?? window.__sm202plan.size,
      expectedIndices: window.__sm202plan.indices,
      grouped: Boolean(window.__sm202plan.grouped),
      expectedHeaderCount: window.__sm202plan.headerCount ?? 0,
      timeoutMs: 30000,
    });
    return {
      ...obs,
      longTasks: takeLongTasks(),
      events: takeEvents(),
      layoutShift: layoutShiftScore(),
      cold,
    };
  },

  /**
   * Arm for a trusted pointer/keyboard interaction: reset changeLog + timers.
   * Playwright then sends a REAL pointer/keyboard event; `converge*` observes the
   * in-page selection convergence window.
   */
  armInteraction() {
    changeLog = [];
    takeLongTasks();
    takeEvents();
    return { armed: true };
  },

  /**
   * TRUSTED interaction boundary (§3). Playwright delivers a real pointer/keyboard
   * event, records the browser time it finished dispatching (`inputTimeMs`, from
   * `performance.now()` read by the page at dispatch), then calls this with the
   * convergence predicate kind. Convergence latency = now() - inputTimeMs: the
   * time from trusted input to the selection state reflecting it. This is NEVER
   * mixed with the programmatic `automationCommandMs`.
   *
   * @param {'selected'|'removed'|'changed'} kind
   * @param {number|string|null} value
   * @param {number} inputTimeMs  performance.now() captured at input delivery
   */
  async observeTrustedConvergence(kind, value, inputTimeMs) {
    const el = document.getElementById('bench-select');
    const t0 = typeof inputTimeMs === 'number' ? inputTimeMs : performance.now();
    const predicate = {
      selected: () => el.getSelectedValues().some((v) => String(v) === String(value)),
      removed: () => !el.getSelectedValues().some((v) => String(v) === String(value)),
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

  /** Option row identities currently realized (for Playwright to locate/index). */
  listOptionRows() {
    const el = document.getElementById('bench-select');
    return optionRows(el).map((row, i) => {
      const r = typeof row.getBoundingClientRect === 'function' ? row.getBoundingClientRect() : null;
      return {
        domIndex: i,
        identity: rowIdentity(row),
        disabled: typeof row.hasAttribute === 'function'
          && (row.hasAttribute('disabled') || row.getAttribute('aria-disabled') === 'true'),
        rect: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null,
      };
    });
  },

  /** Screen-space rect of the control's open affordance (for trusted open click). */
  openAnchorRect() {
    const el = document.getElementById('bench-select');
    if (!el) return null;
    const target = el.shadowRoot?.querySelector('[part="trigger"], [part="control"], button, [tabindex]') ?? el;
    const r = target.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  },

  /** Convergence helper for trusted pointer select: selectedValues includes `value`. */
  convergeSelected(value, timeoutMs = 5000) {
    const el = document.getElementById('bench-select');
    return pollUntil(() => el.getSelectedValues().some((v) => String(v) === String(value)), timeoutMs);
  },

  /** Convergence helper for trusted removal: selected no longer includes `value`. */
  convergeRemoved(value, timeoutMs = 5000) {
    const el = document.getElementById('bench-select');
    return pollUntil(() => !el.getSelectedValues().some((v) => String(v) === String(value)), timeoutMs);
  },

  /** Convergence helper for trusted keyboard select: any change proposed. */
  convergeChanged(timeoutMs = 5000) {
    return pollUntil(() => changeLog.length > 0, timeoutMs);
  },

  /**
   * Focus the search/trigger input and return the currently-active option
   * identity (if any) so the runner knows which value a trusted Enter should
   * select. Used to build the trusted-keyboard validity expectation (§3/§4).
   */
  armKeyboard() {
    const el = document.getElementById('bench-select');
    changeLog = [];
    takeLongTasks();
    takeEvents();
    el.focusInput?.();
    const input = el.shadowRoot?.querySelector('[part="input"], input');
    input?.focus?.();
    const active = el.shadowRoot?.querySelector('[data-active="true"], [aria-selected="true"][data-sm-index], .option.active, .active');
    return { armed: true, activeIdentity: active ? rowIdentity(active) : null };
  },

  /** Snapshot for the validity gate + event-timing correlation inputs. */
  async snapshotWait() {
    const el = document.getElementById('bench-select');
    // wait for DOM quiescence after input (separate from convergence).
    const container = optionsContainer(el);
    const q = await pollUntil(() => realizedRowCount(container) > 0, 5000);
    return {
      snapshot: snapshot(el),
      rowsAtEnd: realizedRowCount(container),
      containerPresent: Boolean(container),
      domReady: q.outcome,
    };
  },

  /**
   * Programmatic selectByPointer (DIAGNOSTIC): synthetic dispatch via element.click().
   * Its dispatch cost is `automationCommandMs`; never mixed into trusted latency.
   */
  async selectProgrammatic({ index = 3 } = {}) {
    const el = document.getElementById('bench-select');
    const rows = optionRows(el);
    const target = rows[index];
    if (!target) throw new Error(`option index ${index} not realized (realized=${rows.length})`);
    const expected = rowIdentity(target) ?? index;
    const obs = await observeInteraction({
      dispatch: () => target.click(),
      converged: () => el.getSelectedValues().some((v) => String(v) === String(expected)) && changeLog.length > 0,
      container: optionsContainer(el),
    });
    return {
      ...obs,
      selectMs: obs.selectionConvergenceMs, // legacy name == convergence boundary
      converged: obs.converged,
      selectedValues: el.getSelectedValues(),
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
      eventTiming: summarizeEventTiming(takeEvents(), { name: 'click', programmatic: true }),
    };
  },

  /** Programmatic keyboard (DIAGNOSTIC): synthetic KeyboardEvent dispatch. */
  async keyboardProgrammatic({ presses = 3 } = {}) {
    const el = document.getElementById('bench-select');
    changeLog = [];
    takeLongTasks();
    takeEvents(); // clear; read after
    el.focusInput?.();
    const input = el.shadowRoot?.querySelector('[part="input"], input');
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
    return {
      ...obs,
      keyboardMs: obs.selectionConvergenceMs,
      selectedValues: el.getSelectedValues(),
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
    };
  },

  /** Programmatic removeChip (DIAGNOSTIC): synthetic click on chip-remove. */
  async removeProgrammatic() {
    const el = document.getElementById('bench-select');
    const before = el.getSelectedValues();
    changeLog = [];
    takeLongTasks();
    const removeBtn = el.shadowRoot?.querySelector('[part="chip-remove"], .remove-button, button[aria-label^="Remove" i]');
    if (!removeBtn) throw new Error('remove button not found');
    const target = before[0];
    const obs = await observeInteraction({
      dispatch: () => removeBtn.click(),
      converged: () => el.getSelectedValues().length < before.length,
      container: optionsContainer(el),
    });
    return {
      ...obs,
      removeMs: obs.selectionConvergenceMs,
      selectedBefore: before,
      selectedAfter: el.getSelectedValues(),
      removedValue: target,
      changeCount: changeLog.length,
      longTasks: takeLongTasks(),
    };
  },

  /** DOM counts at the current state. */
  domCounts() {
    const el = document.getElementById('bench-select');
    const container = optionsContainer(el);
    return {
      rows: realizedRowCount(container),
      totalNodes: container ? container.getElementsByTagName('*').length : 0,
      classified: classifyRows(container),
    };
  },

  /** Set multiple selections deterministically (setup for remove workload). */
  async preselectMultiple(size) {
    const el = document.getElementById('bench-select');
    await el.setSelectedValues(selectedForSize(size));
    const selected = el.getSelectedValues();
    const chipRemoves = el.shadowRoot?.querySelectorAll('[part="chip-remove"]').length ?? 0;
    return { selected, chipRemoves };
  },

  /* ------------------------------------------------------------------------ */
  /* Validity gate (§4): assert ACTUAL identities, not just Array.isArray     */
  /* ------------------------------------------------------------------------ */

  /** Pointer/keyboard SELECT validity: exactly the expected single value added. */
  assertSelected(identity) {
    const el = document.getElementById('bench-select');
    const sel = el.getSelectedValues();
    const reasons = [];
    if (!Array.isArray(sel)) reasons.push('getSelectedValues did not return an array');
    const hit = sel.some((v) => String(v) === String(identity));
    if (!hit) reasons.push(`selection does not include expected value ${identity} (got ${JSON.stringify(sel)})`);
    if (changeLog.length !== 1) reasons.push(`expected exactly 1 change callback, got ${changeLog.length}`);
    // payload must carry the selected identity
    const payloadOk = changeLog.some((p) => p != null && (String(p) === String(identity)
      || (Array.isArray(p) && p.some((x) => String(x) === String(identity)))));
    if (changeLog.length > 0 && !payloadOk) reasons.push(`change payload did not carry ${identity} (got ${JSON.stringify(changeLog)})`);
    return { valid: reasons.length === 0, reasons, selectedValues: sel, changeCount: changeLog.length };
  },

  /** REMOVE validity: exactly the expected value removed, others remain, 1 callback. */
  assertRemoved(removedValue, selectedBefore) {
    const el = document.getElementById('bench-select');
    const after = el.getSelectedValues();
    const reasons = [];
    const remainingExpected = (selectedBefore ?? []).filter((v) => String(v) !== String(removedValue));
    if (after.some((v) => String(v) === String(removedValue))) reasons.push(`removed value ${removedValue} still selected`);
    for (const v of remainingExpected) {
      if (!after.some((x) => String(x) === String(v))) reasons.push(`remaining value ${v} lost after remove`);
    }
    if (after.length !== remainingExpected.length) {
      reasons.push(`expected ${remainingExpected.length} remaining, got ${after.length}`);
    }
    if (changeLog.length !== 1) reasons.push(`expected exactly 1 change callback on remove, got ${changeLog.length}`);
    return { valid: reasons.length === 0, reasons, selectedAfter: after, changeCount: changeLog.length };
  },

  /** Keyboard validity: an EXACT expected option identity is selected. */
  assertKeyboard(expectedValue) {
    const el = document.getElementById('bench-select');
    const sel = el.getSelectedValues();
    const reasons = [];
    if (expectedValue == null) {
      reasons.push('no expected keyboard option identity was supplied');
    } else if (!sel.some((v) => String(v) === String(expectedValue))) {
      reasons.push(`keyboard did not select expected value ${expectedValue} (got ${JSON.stringify(sel)})`);
    }
    if (changeLog.length !== 1) reasons.push(`expected exactly 1 change callback on keyboard select, got ${changeLog.length}`);
    return { valid: reasons.length === 0, reasons, selectedValues: sel, changeCount: changeLog.length };
  },

  /** Disabled-option enforcement probe (§4 / §9): expected no selection change. */
  assertDisabledIgnored(value, selectedBefore) {
    const el = document.getElementById('bench-select');
    const after = el.getSelectedValues();
    const reasons = [];
    if (after.some((v) => String(v) === String(value))) reasons.push(`disabled option ${value} became selected`);
    if (changeLog.length !== 0) reasons.push(`disabled option produced ${changeLog.length} change callback(s), expected 0`);
    if (JSON.stringify(after) !== JSON.stringify(selectedBefore)) reasons.push('selection changed after interacting with a disabled option');
    return { valid: reasons.length === 0, reasons, selectedAfter: after, changeCount: changeLog.length };
  },

  /**
   * Native host identity probe (§4 / §9): the enhanced-select host is never
   * remounted across an interaction. Returns the host node identity token.
   */
  hostIdentity() {
    const el = document.getElementById('bench-select');
    if (!el) return { present: false };
    // Assign a stable token on first observation, then report whether it persists.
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
customElements.whenDefined('enhanced-select').then(() => {
  window.__sm202ready = true;
});

/* Profiling-window helpers (§12): arm/take long-task + max-interaction-task for
 * a single phase, so the runner can attribute scripting/long-task cost to that
 * phase only (quiet waits between phases are excluded). */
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
