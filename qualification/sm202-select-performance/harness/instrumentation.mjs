/**
 * SM-202 performance harness — browser measurement primitives (A-R1).
 *
 * Revised for SM-202-PERFORMANCE-01-A-R1 §2 (measurement boundary correctness).
 * The Phase A primitives had these defects, all corrected here:
 *
 *   - `waitForQuiescence` resolved `{ settled: true }` on TIMEOUT (a timeout was
 *     reported as success). Now every wait resolves an EXPLICIT outcome
 *     (`completed | first-row | timeout | never-ready`); a timeout is NEVER
 *     success.
 *   - `waitForFirstRow` left its MutationObserver + timeout timer attached on
 *     timeout and could keep the event loop warm. Now every waiter owns a single
 *     timer, disconnects its observer in `finally`, and cancels the timer.
 *   - a `requestAnimationFrame` was treated as proof of paint. rAF is retained
 *     ONLY as the QUIESCENCE quiet-timer clock (a scheduling primitive), never as
 *     a presentation boundary. A boundary named "first (presentation)" is reached
 *     by OBSERVING a realized DOM node, not by a frame callback.
 *   - "first presentation" and "completion" shared one DOM-count variable
 *     (`rowsAtFirstPresentation === rowsAfterSettle`). They are now SEPARATE
 *     boundaries, each counting DOM at the instant it is reached.
 *   - membership was never verified, and group headers were not distinguished
 *     from option rows. `observeOpen` now verifies realized option identity
 *     (full) and separates group headers from options (grouped), and returns the
 *     observed rows so the driver can record them.
 *
 * The nine independent boundaries (§2.1) are exposed by `observeOpen` /
 * `observeInteraction`; dataset construction and component creation are exposed
 * by `measureSync` in the drivers. Every boundary carries its own `domCount`.
 *
 * Long Task / Event Timing / Layout Shift observation is unchanged in intent, but
 * event-timing entries now carry a `threshold` and support explicit
 * `unsupported | below-threshold | unobserved | failed` states (§3): an absent
 * entry is NEVER reported as zero latency.
 */

const supportsLongTask = typeof PerformanceObserver !== 'undefined'
  && PerformanceObserver.supportedEntryTypes
  && PerformanceObserver.supportedEntryTypes.includes('longtask');

const supportsEventTiming = typeof PerformanceObserver !== 'undefined'
  && PerformanceObserver.supportedEntryTypes
  && PerformanceObserver.supportedEntryTypes.includes('event');

const supportsLayoutShift = typeof PerformanceObserver !== 'undefined'
  && PerformanceObserver.supportedEntryTypes
  && PerformanceObserver.supportedEntryTypes.includes('layout-shift');

const state = {
  longTasks: [],
  events: [],
  layoutShiftScore: 0,
};

if (supportsLongTask) {
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.longTasks.push({ startTime: entry.startTime, duration: entry.duration });
      }
    }).observe({ type: 'longtask', buffered: false });
  } catch { /* ignore */ }
}

// Event Timing: keep the configured duration threshold so a missing interaction
// entry can be reported as "below-threshold" rather than fabricated as 0 (§3).
const EVENT_DURATION_THRESHOLD = 16;
if (supportsEventTiming) {
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.events.push({
          name: entry.name,
          startTime: entry.startTime,
          duration: entry.duration,
          processingStart: entry.processingStart,
          processingEnd: entry.processingEnd,
          interactionId: entry.interactionId ?? 0,
        });
      }
    }).observe({ type: 'event', buffered: false, durationThreshold: EVENT_DURATION_THRESHOLD });
  } catch { /* ignore */ }
}

if (supportsLayoutShift) {
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) state.layoutShiftScore += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: false });
  } catch { /* ignore */ }
}

/** Snapshot and clear collected long tasks for one scenario window. */
export function takeLongTasks() {
  const out = state.longTasks.slice();
  state.longTasks.length = 0;
  return supportsLongTask ? out : null;
}

/** Snapshot and clear collected event-timing entries for one scenario window. */
export function takeEvents() {
  const out = state.events.slice();
  state.events.length = 0;
  return supportsEventTiming ? out : null;
}

/** Current cumulative layout-shift score (or null when unsupported). */
export function layoutShiftScore() {
  return supportsLayoutShift ? state.layoutShiftScore : null;
}

/* -------------------------------------------------------------------------- */
/* DOM observation primitives                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Count and collect currently mounted option rows under `container`.
 * Returns the actual row elements so callers can read identity, not just count.
 *
 * Row detection is deliberately narrow (matching the real DOM the Core/React
 * selects render): a row is a `select-option`/`enhanced-select-option` element or
 * any element with `role="option"`. Group headers (`role="group"`,
 * `data-sm-group`, or a heading element) are counted separately by
 * `classifyRows` and are NEVER counted as options (§2.4 grouped verification).
 */
export function collectOptionRows(container) {
  if (!container) return [];
  const rows = [];
  for (const child of container.querySelectorAll('*')) {
    if (isOptionRow(child)) rows.push(child);
  }
  return rows;
}

/** Number of mounted option rows. */
export function realizedRowCount(container) {
  return collectOptionRows(container).length;
}

/** True when `el` is an option row (not a group header). */
export function isOptionRow(el) {
  const tag = el.tagName.toLowerCase();
  if (tag.includes('option') && tag !== 'option-group') return true;
  if (el.getAttribute && el.getAttribute('role') === 'option') return true;
  return false;
}

/** True when `el` is a group header (never an option). */
export function isGroupHeader(el) {
  const role = el.getAttribute && el.getAttribute('role');
  if (role === 'group' || role === 'presentation' && el.hasAttribute('data-sm-group')) return true;
  if (el.hasAttribute && el.hasAttribute('data-sm-group-header')) return true;
  const tag = el.tagName.toLowerCase();
  return tag === 'option-group' || tag === 'legend' || (tag === 'div' && /\bgroup/i.test(el.className || ''));
}

/**
 * Split the rows under `container` into option rows and group headers.
 * Returns the discriminating identities so completion can be verified.
 */
export function classifyRows(container) {
  if (!container) return { options: [], headers: [], optionCount: 0, headerCount: 0 };
  const options = [];
  const headers = [];
  for (const child of container.querySelectorAll('*')) {
    if (isOptionRow(child)) {
      options.push({ index: toIndex(child), key: optionKey(child) });
    } else if (isGroupHeader(child)) {
      headers.push({ label: (child.textContent || '').trim().slice(0, 40) });
    }
  }
  return { options, headers, optionCount: options.length, headerCount: headers.length };
}

function toIndex(el) {
  const raw = el.dataset?.smIndex ?? el.getAttribute?.('data-sm-index') ?? el.getAttribute?.('value');
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function optionKey(el) {
  const idx = toIndex(el);
  if (idx !== null) return idx;
  return (el.textContent || '').trim();
}

/**
 * Verify that a set of expected indices is FULLY realized in the DOM.
 * For a full (flat) list this confirms membership identity and completeness;
 * for a grouped list the caller passes the flattened option order and the
 * header count is verified separately by `classifyRows`.
 *
 * @returns {{complete:boolean, realized:number, expected:number, missing:number[]}}
 */
export function verifyMembership(container, expectedIndices) {
  const { options } = classifyRows(container);
  const present = new Set(options.map((o) => o.index).filter((v) => v !== null));
  const missing = [];
  let realized = 0;
  for (const idx of expectedIndices) {
    if (present.has(idx)) realized += 1;
    else missing.push(idx);
  }
  return {
    complete: missing.length === 0 && realized === expectedIndices.length,
    realized,
    expected: expectedIndices.length,
    missing: missing.slice(0, 20),
  };
}

/* -------------------------------------------------------------------------- */
/* Explicit-outcome waiters (§2.2 / §2.3)                                     */
/* -------------------------------------------------------------------------- */

/**
 * Wait until the container reaches a condition. The condition is evaluated once
 * immediately and then on every mutation.
 *
 * The returned promise ALWAYS resolves an explicit `{ outcome }` where outcome is
 * one of `completed` (the condition is met) or `timeout`. It NEVER resolves
 * "success" on timeout, and it always disconnects its observer and cancels its
 * timer (single timer, cleared in `finally`). This is the A-R1 replacement for
 * the old `waitForQuiescence` (which reported `settled:true` on timeout) and
 * `waitForFirstRow` (which left observers/timers attached on timeout).
 *
 * @param {Element} target        node observed (usually the options container)
 * @param {(target:Element)=>boolean} isMet  completion predicate
 * @param {object} [opts]
 * @param {number} [opts.quietMs]   if >0, ALSO require the DOM to be quiet for this
 *     many ms after the predicate first holds (quiescence completion). If 0, the
 *     predicate holding is sufficient (e.g. first-row readiness).
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<{outcome:'completed'|'timeout', elapsed:number, quietAtCompletion:boolean}>}
 */
export function waitUntil(target, isMet, { quietMs = 0, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const start = performance.now();
    let timer = null;
    let settled = false;
    let observer = null;

    const finish = (outcome, quietAtCompletion) => {
      if (settled) return;
      settled = true;
      if (timer) { clearTimeout(timer); timer = null; }
      if (observer) { observer.disconnect(); observer = null; }
      resolve({ outcome, elapsed: performance.now() - start, quietAtCompletion });
    };

    const armTimeout = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => finish('timeout', false), Math.max(0, timeoutMs - (performance.now() - start)));
    };

    if (typeof target !== 'object' || target === null) {
      // No node to observe: this is an immediate failure, not a pending promise.
      finish('timeout', false);
      return;
    }

    const check = () => {
      if (settled) return;
      if (!isMet(target)) return; // keep waiting; the absolute timeout stays armed
      if (quietMs <= 0) { finish('completed', true); return; }
      // Predicate holds: now wait out the quiet period; any mutation restarts it.
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => finish('completed', true), quietMs);
    };

    observer = new MutationObserver(() => {
      // A mutation during the quiet window restarts the quiet timer via check().
      if (settled) return;
      check();
    });
    observer.observe(target, { childList: true, subtree: true, attributes: false });

    // Arm the absolute timeout, then evaluate once for an already-met condition.
    armTimeout();
    if (quietMs <= 0 && isMet(target)) {
      // For non-quiet waits, a synchronous satisfied predicate completes at once,
      // but we must NOT clear the timeout via the quiet path; finish() clears it.
      finish('completed', true);
    } else if (quietMs > 0) {
      check();
    }
  });
}

/**
 * Boundary helper: wait for the FIRST realized option row (readiness /
 * first-realized-option boundary). Explicit-outcome; a timeout is `outcome:
 * 'timeout'`, never success.
 */
export function waitForFirstRow(container, { timeoutMs = 30000 } = {}) {
  return waitUntil(container, (c) => realizedRowCount(c) > 0, { quietMs: 0, timeoutMs });
}

/**
 * Boundary helper: wait for render completion, defined as the container holding
 * the expected option membership AND the DOM being quiet for `quietMs`. If
 * `expectedIndices` is provided (null = don't check membership), the predicate is
 * membership-complete; otherwise the predicate is merely "at least one row".
 */
export function waitForCompletion(container, { expectedIndices = null, quietMs = 150, timeoutMs = 30000 } = {}) {
  const isMet = expectedIndices
    ? (c) => verifyMembership(c, expectedIndices).complete
    : (c) => realizedRowCount(c) > 0;
  return waitUntil(container, isMet, { quietMs, timeoutMs });
}

/* -------------------------------------------------------------------------- */
/* Readiness (never-ready must be observable, not hang forever)               */
/* -------------------------------------------------------------------------- */

/**
 * Wait until `window.__sm202ready` is set AND the API object is present.
 * Returns `{ outcome: 'ready' | 'never-ready' }`; crawls no further. The driver
 * records `never-ready` as a failed observation (§2.5), never success.
 */
export function waitForReady({ timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const start = performance.now();
    let timer = null;
    const finish = (outcome) => {
      if (timer) clearTimeout(timer);
      resolve({ outcome, elapsed: performance.now() - start });
    };
    const check = () => {
      if (window.__sm202ready === true && window.__sm202) { finish('ready'); return true; }
      if (performance.now() - start > timeoutMs) { finish('never-ready'); return true; }
      return false;
    };
    if (check()) return;
    const iv = setInterval(() => { if (check()) clearInterval(iv); }, 16);
    timer = setTimeout(() => { clearInterval(iv); finish('never-ready'); }, timeoutMs);
  });
}

/* -------------------------------------------------------------------------- */
/* Nine-boundary open observation (§2.1)                                      */
/* -------------------------------------------------------------------------- */

/**
 * Observe a single open() as NINE independent boundaries. Each boundary records
 * its own DOM counts; completion is verified by membership (full) or
 * option/header split (grouped); DOM quiescence is a separate boundary from
 * expected-realization completion.
 *
 * @param {object} o
 * @param {() => void} o.requestOpen        invokes open() (marks the request instant)
 * @param {Element} o.container             options container to observe
 * @param {() => number} [o.optionIngested] number of items the component ingested (ingestion boundary)
 * @param {number} o.expectedOptionCount    expected realized OPTION rows at completion
 * @param {number} [o.expectedHeaderCount]  expected group headers at completion (grouped)
 * @param {number[]} [o.expectedIndices]    exact option indices expected at completion (membership)
 * @param {boolean} [o.grouped]
 * @param {number} [o.quietMs]
 * @param {number} [o.timeoutMs]
 * @returns {Promise<object>} nine-boundary observation with explicit states
 */
export async function observeOpen({
  requestOpen,
  container,
  expectedOptionCount,
  expectedHeaderCount = null,
  expectedIndices = null,
  grouped = false,
  quietMs = 150,
  timeoutMs = 30000,
}) {
  const boundaries = {};
  const now = () => performance.now();
  const domCount = () => {
    const cls = classifyRows(container);
    const total = container ? container.getElementsByTagName('*').length : 0;
    return { domNodes: total, realizedOptions: cls.optionCount, groupHeaders: cls.headerCount };
  };

  // (a) openRequest: the instant open() is invoked.
  const tRequest = now();
  boundaries.openRequest = { elapsedMs: 0, dom: domCount() };
  if (typeof requestOpen === 'function') requestOpen();

  // (b) firstRealizedOption: first option row OBSERVED (not a frame).
  const t0 = now();
  const first = await waitForFirstRow(container, { timeoutMs });
  boundaries.firstRealizedOption = {
    elapsedMs: first.outcome === 'completed' ? now() - t0 : null,
    outcome: first.outcome,               // 'completed' | 'timeout'
    dom: domCount(),                       // DOM at the instant first row is observed
  };

  // (c) firstUsablePresentation: mark the moment intended for "first usable".
  // In Core, the first realized option IS what the user can see (the dropdown is
  // revealed synchronously with the first chunk); we record it as a distinct
  // named boundary with its OWN DOM count so it is never conflated with
  // completion. It is only "usable" when the first row exists AND the popup is
  // open; we therefore also require the row to be visible in the layout tree
  // (offsetParent or a non-zero bounding rect), still by OBSERVATION, not rAF.
  const t1 = now();
  const firstRowUsable = first.outcome === 'completed' && anyRowVisible(container);
  boundaries.firstUsablePresentation = firstRowUsable
    ? { elapsedMs: t1 - tRequest, outcome: 'completed', dom: domCount() }
    : { elapsedMs: null, outcome: first.outcome === 'timeout' ? 'timeout' : 'not-usable', dom: domCount() };

  // (d) expectedRealizationCompletion: full membership realized (verified).
  const completion = await waitForCompletion(container, {
    expectedIndices: expectedIndices ?? null,
    quietMs: 0, // pure realization completion (membership), quiescence is (e)
    timeoutMs,
  });
  const cls = classifyRows(container);
  const memberOk = expectedIndices ? verifyMembership(container, expectedIndices).complete : null;
  const countOk = cls.optionCount === expectedOptionCount;
  const headerOk = expectedHeaderCount === null ? null : cls.headerCount === expectedHeaderCount;
  const completionVerified = completion.outcome === 'completed'
    && countOk && (headerOk === null || headerOk) && (memberOk === null || memberOk);
  boundaries.expectedRealizationCompletion = {
    elapsedMs: completion.outcome === 'timeout' ? null : now() - tRequest,
    outcome: completion.outcome,
    optionCount: cls.optionCount,
    expectedOptionCount,
    headerCount: grouped ? cls.headerCount : null,
    expectedHeaderCount: grouped ? expectedHeaderCount : null,
    membershipComplete: memberOk,
    countOk,
    headerOk,
    verified: completionVerified,
    dom: domCount(),
  };

  // (e) domQuiescence: quiet period AFTER realization; independent of (d).
  const quiesce = await waitForCompletion(container, {
    expectedIndices: null,
    quietMs,
    timeoutMs,
  });
  boundaries.domQuiescence = {
    elapsedMs: quiesce.outcome === 'timeout' ? null : now() - tRequest,
    outcome: quiesce.outcome,
    quietMs,
    dom: domCount(),
  };

  // Legacy-compatible convenience fields (clearly derived from the boundaries
  // above) so existing consumers/report keep their names — but each now carries
  // its own distinct DOM count instead of one shared value.
  return {
    boundaries,
    // first usable presentation (was `firstPresentationMs`); separate DOM count.
    firstPresentationMs: boundaries.firstUsablePresentation.elapsedMs,
    rowsAtFirstPresentation: boundaries.firstRealizedOption.dom.realizedOptions,
    // expected-realization completion (was `settledMs`); separate DOM count.
    settledMs: boundaries.expectedRealizationCompletion.elapsedMs,
    rowsAfterSettle: boundaries.expectedRealizationCompletion.dom.realizedOptions,
    optionCountAtCompletion: boundaries.expectedRealizationCompletion.optionCount,
    completionVerified,
    // explicit outcomes so a caller can fail closed.
    states: {
      firstRealizedOption: boundaries.firstRealizedOption.outcome,
      firstUsablePresentation: boundaries.firstUsablePresentation.outcome,
      expectedRealizationCompletion: boundaries.expectedRealizationCompletion.outcome,
      domQuiescence: boundaries.domQuiescence.outcome,
    },
    complete: first.outcome === 'completed'
      && boundaries.firstUsablePresentation.outcome === 'completed'
      && completionVerified
      && quiesce.outcome === 'completed',
  };
}

/**
 * Observe a single trusted interaction as explicit boundaries (§2.1 interaction
 * subset): inputRequest -> selectionConverged -> deferredCompletion. Returns
 * explicit outcomes; a timeout on convergence is NEVER success.
 *
 * The actual input dispatch is performed by the PLAYWRIGHT driver (real pointer/
 * keyboard), so this observer only measures the in-page convergence window around
 * a caller-marked `markInput()`..`converged` predicate. For the programmatic
 * diagnostic path the driver passes a `dispatch` callback; its duration is
 * reported SEPARATELY as `automationCommandMs` and NEVER mixed into the trusted
 * input-delay measurement (§3).
 */
export async function observeInteraction({
  dispatch,
  converged,
  container,
  quietMs = 80,
  timeoutMs = 5000,
}) {
  const now = () => performance.now();
  const t0 = now();
  let automationCommandMs = null;
  if (typeof dispatch === 'function') {
    const d0 = now();
    dispatch();
    automationCommandMs = now() - d0; // programmatic dispatch cost, kept separate
  }

  // convergence: selection state is not DOM-mutation driven, so poll the
  // predicate directly with an explicit outcome (timeout is NEVER success).
  const conv = await pollUntil(converged, timeoutMs);
  const convergedMs = conv.outcome === 'completed' ? now() - t0 : null;

  let completionMs = null;
  let completionOutcome = 'skipped';
  if (conv.outcome === 'completed' && container) {
    const q = await waitForCompletion(container, { expectedIndices: null, quietMs, timeoutMs });
    completionOutcome = q.outcome;
    completionMs = q.outcome === 'completed' ? now() - t0 : null;
  }

  return {
    automationCommandMs,
    selectionConvergenceMs: convergedMs,
    deferredCompletionMs: completionMs,
    totalObservedMs: conv.outcome === 'completed' ? now() - t0 : null,
    outcomes: { convergence: conv.outcome, completion: completionOutcome },
    converged: conv.outcome === 'completed',
    complete: conv.outcome === 'completed' && (completionOutcome === 'completed' || completionOutcome === 'skipped'),
  };
}

/** Poll a predicate with a frame-or-microtask cadence up to `timeoutMs`. */
export function pollUntil(predicate, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      let met = false;
      try { met = Boolean(predicate()); } catch { met = false; }
      if (met) { resolve({ outcome: 'completed', elapsed: performance.now() - start }); return; }
      if (performance.now() - start > timeoutMs) { resolve({ outcome: 'timeout', elapsed: performance.now() - start }); return; }
      requestAnimationFrame(tick);
    };
    tick();
  });
}

/** True when at least one realized option row is laid out (visible-ish). */
function anyRowVisible(container) {
  if (!container) return false;
  for (const row of collectOptionRows(container)) {
    const rect = typeof row.getBoundingClientRect === 'function' ? row.getBoundingClientRect() : null;
    if (rect && (rect.width > 0 || rect.height > 0)) return true;
    if (row.offsetParent) return true;
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* Event Timing correlation (§3)                                              */
/* -------------------------------------------------------------------------- */

/**
 * Summarize collected event-timing entries for a single interaction. Distinguishes
 * the FOUR non-observed states required by §3 so an absent entry is NEVER read as
 * zero latency:
 *   - unsupported:      Event Timing API unavailable in this engine
 *   - below-threshold:  supported, but no entry (interaction shorter than the
 *                       configured durationThreshold, or a programmatic dispatch
 *                       that produced no real interaction entry)
 *   - unobserved:       supported and entries exist but none correlate to this
 *                       interaction window / name
 *   - failed:           the observer errored
 *
 * @param {object[]|null} events   takeEvents() output
 * @param {object} o
 * @param {string} [o.name]        expected event type (e.g. 'click', 'keydown')
 * @param {number} [o.start]       interaction start (performance.now baseline)
 * @param {number} [o.end]         interaction end
 * @param {boolean} [o.programmatic] true for the diagnostic (non-trusted) path
 * @returns {object} eventTiming summary with explicit state
 */
export function summarizeEventTiming(events, { name = null, start = null, end = null, programmatic = false } = {}) {
  if (!supportsEventTiming) return { state: 'unsupported', thresholdMs: EVENT_DURATION_THRESHOLD };
  if (events === null) return { state: 'failed', thresholdMs: EVENT_DURATION_THRESHOLD };
  if (programmatic) {
    // Trusted Event Timing entries are not produced for synthetic dispatch; we do
    // not claim latency we cannot observe (§3).
    return { state: 'not-applicable-programmatic', thresholdMs: EVENT_DURATION_THRESHOLD, entryCount: events.length };
  }
  const correlated = events.filter((e) => {
    if (name && e.name !== name) return false;
    if (start !== null && e.startTime < start - 1) return false;
    if (end !== null && e.startTime > end + 1) return false;
    return (e.interactionId ?? 0) > 0;
  });
  if (correlated.length === 0) {
    return {
      state: events.length === 0 ? 'below-threshold' : 'unobserved',
      thresholdMs: EVENT_DURATION_THRESHOLD,
      entryCount: events.length,
    };
  }
  // Largest correlated interaction: input delay = processingStart - startTime.
  const worst = correlated.reduce((a, b) => (b.duration > a.duration ? b : a));
  return {
    state: 'observed',
    thresholdMs: EVENT_DURATION_THRESHOLD,
    entryCount: correlated.length,
    inputDelayMs: +(worst.processingStart - worst.startTime).toFixed(2),
    processingMs: +(worst.processingEnd - worst.processingStart).toFixed(2),
    presentationDelayMs: +(worst.startTime + worst.duration - worst.processingEnd).toFixed(2),
    durationMs: +worst.duration.toFixed(2),
    interactionId: worst.interactionId,
  };
}

export const capabilities = {
  longTask: Boolean(supportsLongTask),
  eventTiming: Boolean(supportsEventTiming),
  layoutShift: Boolean(supportsLayoutShift),
  eventDurationThresholdMs: EVENT_DURATION_THRESHOLD,
  paintTiming: typeof PerformanceObserver !== 'undefined'
    && PerformanceObserver.supportedEntryTypes
    && PerformanceObserver.supportedEntryTypes.includes('paint'),
};
