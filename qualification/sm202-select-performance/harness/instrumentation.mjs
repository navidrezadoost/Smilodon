/**
 * SM-202 performance harness — browser measurement primitives.
 *
 * Provides explicit readiness/completion signalling (NOT fixed sleeps) plus
 * User Timing, Long Task and Event Timing observation where the engine supports
 * them. Unsupported metrics are reported as `null` with a reason, never
 * fabricated (§6/§7).
 *
 * The benchmark page exposes `window.__sm202` with:
 *   - mount/open/select workloads that each wrap the operation in
 *     performance.mark/measure,
 *   - readiness promises resolving on real conditions (first option node
 *     present; render-cycle settle via MutationObserver quiescence),
 *   - DOM-node counting helpers.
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
    }).observe({ type: 'event', buffered: false, durationThreshold: 16 });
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

/** Count currently mounted option elements. */
export function mountedOptionCount(root) {
  return root.querySelectorAll('enhanced-select-option, [data-smool-option], option, .option').length;
}

/** Count direct child nodes that look like realized option rows. */
export function realizedRowCount(container) {
  if (!container) return 0;
  let n = 0;
  for (const child of container.children) {
    const tag = child.tagName.toLowerCase();
    if (tag.includes('option') || child.getAttribute('role') === 'option') n += 1;
  }
  return n;
}

/**
 * Resolve when the options container stops mutating for `quietMs` (render
 * cycle settle) or `timeoutMs` elapses. Uses MutationObserver, not a fixed
 * sleep, to detect *actual* completion of deferred/chunked rendering (§6).
 */
export function waitForQuiescence(container, { quietMs = 150, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    let quietTimer = null;
    const start = performance.now();
    const observer = new MutationObserver(() => {
      if (quietTimer) clearTimeout(quietTimer);
      quietTimer = setTimeout(done, quietMs);
    });
    const done = () => {
      observer.disconnect();
      if (quietTimer) clearTimeout(quietTimer);
      resolve({ settled: true, elapsed: performance.now() - start });
    };
    observer.observe(container, { childList: true, subtree: true, attributes: false });
    quietTimer = setTimeout(done, quietMs);
    setTimeout(() => { if (observer) done(); }, timeoutMs);
  });
}

/** Resolve when the container has at least one realized option row. */
export function waitForFirstRow(container, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const check = () => {
      if (realizedRowCount(container) > 0) {
        resolve({ elapsed: performance.now() - start });
        return true;
      }
      if (performance.now() - start > timeoutMs) {
        reject(new Error('timeout waiting for first option row'));
        return true;
      }
      return false;
    };
    if (check()) return;
    const observer = new MutationObserver(() => { if (check()) observer.disconnect(); });
    observer.observe(container, { childList: true, subtree: true });
  });
}

export const capabilities = {
  longTask: Boolean(supportsLongTask),
  eventTiming: Boolean(supportsEventTiming),
  layoutShift: Boolean(supportsLayoutShift),
};
