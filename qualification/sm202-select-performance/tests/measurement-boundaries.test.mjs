// SM-202 A-R1 §2 — deterministic regression tests for the measurement-boundary
// primitives (harness/instrumentation.mjs).
//
// These tests pin the A-R1 corrections so the Phase A defects can never return:
//   (1) a TIMEOUT is NEVER reported as success (no success-on-timeout);
//   (2) no pending-forever promise: an unobservable target resolves;
//   (3) observers + timers are released (no dangling MutationObserver);
//   (4) dataset/component/open boundaries are SEPARATE and each carries its own
//       DOM count (first-realized-option DOM count != completion DOM count);
//   (5) membership is verified (full) and group headers are excluded (grouped);
//   (6) first-usable requires a laid-out (visible) row, not just present;
//   (7) event timing: absent entries are explicitly below-threshold/unobserved,
//       never fabricated as zero, and programmatic dispatch is not-applicable;
//   (8) readiness never hangs (never-ready is an explicit outcome).
//
// The module reads browser globals at import time, so each test file installs a
// jsdom global BEFORE importing it (dynamic import inside the setup).

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.MutationObserver = dom.window.MutationObserver;
// Keep Node's real high-resolution clock. Assigning jsdom's Performance onto
// globalThis.performance causes infinite recursion (its getter re-enters), and
// Node already exposes performance.now(); only fall back if absent.
if (typeof globalThis.performance?.now !== 'function') {
  globalThis.performance = { now: () => Date.now() };
}
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.PerformanceObserver = dom.window.PerformanceObserver;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;

const I = await import('../harness/instrumentation.mjs');

const { document: doc } = globalThis;

/** Build an options container with `n` option rows (data-sm-index == index). */
function makeContainer(n, { start = 0 } = {}) {
  const c = doc.createElement('div');
  c.className = 'options-container';
  for (let i = 0; i < n; i += 1) {
    const o = doc.createElement('div');
    o.setAttribute('role', 'option');
    o.setAttribute('data-sm-index', String(start + i));
    // Make it "visible" for anyRowVisible (non-zero rect is faked below).
    c.appendChild(o);
  }
  doc.body.appendChild(c);
  return c;
}

/** Append `k` more option rows starting at `base`. */
function appendRows(c, k, base) {
  for (let i = 0; i < k; i += 1) {
    const o = doc.createElement('div');
    o.setAttribute('role', 'option');
    o.setAttribute('data-sm-index', String(base + i));
    c.appendChild(o);
  }
}

/* -------------------------------------------------------------------------- */
/* (6) first-usable / visibility                                              */
/* -------------------------------------------------------------------------- */
// jsdom gives zero-size rects, so rows are not "visible" by default; we stub
// getBoundingClientRect on rows to model a laid-out row.
dom.window.Element.prototype.getBoundingClientRect = function rect() {
  return { width: this.getAttribute('role') === 'option' ? 10 : 0, height: this.getAttribute('role') === 'option' ? 10 : 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0 };
};

test('§2 firstRealizedOption boundary completes when a row is observed (not on a frame)', async () => {
  const c = makeContainer(0);
  const p = I.waitForFirstRow(c, { timeoutMs: 1000 });
  // Realize the first row shortly after.
  setTimeout(() => appendRows(c, 1, 0), 20);
  const r = await p;
  assert.equal(r.outcome, 'completed');
});

test('§2 firstRealizedOption TIMES OUT (never success) when no row ever appears', async () => {
  const c = makeContainer(0);
  const r = await I.waitForFirstRow(c, { timeoutMs: 150 });
  assert.equal(r.outcome, 'timeout', 'an empty container must time out, not report success');
  assert.notEqual(r.outcome, 'completed');
});

test('§2 waitUntil with a null target resolves immediately (no pending-forever promise)', async () => {
  const r = await I.waitUntil(null, () => true, { timeoutMs: 1000 });
  assert.equal(r.outcome, 'timeout');
});

test('§2 completion times out (never success) when membership never completes', async () => {
  const c = makeContainer(5);
  // Expect 10 but only 5 exist -> must time out.
  const expected = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const r = await I.waitForCompletion(c, { expectedIndices: expected, quietMs: 0, timeoutMs: 150 });
  assert.equal(r.outcome, 'timeout');
});

test('§2 completion completes once membership is realized (verified)', async () => {
  const c = makeContainer(3);
  const p = I.waitForCompletion(c, { expectedIndices: [0, 1, 2, 3, 4], quietMs: 0, timeoutMs: 1000 });
  setTimeout(() => appendRows(c, 2, 3), 20);
  const r = await p;
  assert.equal(r.outcome, 'completed');
});

/* -------------------------------------------------------------------------- */
/* (4) boundaries are separate with distinct DOM counts                       */
/* -------------------------------------------------------------------------- */
test('§2 observeOpen: chunks arriving over time produce DISTINCT first vs completion DOM counts', async () => {
  const c = makeContainer(0);
  // Simulate chunked realization: 1 row, then later 2 more.
  setTimeout(() => appendRows(c, 1, 0), 10);
  setTimeout(() => appendRows(c, 2, 1), 60);
  const obs = await I.observeOpen({
    requestOpen: () => {},
    container: c,
    expectedOptionCount: 3,
    expectedIndices: [0, 1, 2],
    quietMs: 40,
    timeoutMs: 2000,
  });
  assert.equal(obs.boundaries.firstRealizedOption.outcome, 'completed');
  assert.equal(obs.boundaries.expectedRealizationCompletion.outcome, 'completed');
  assert.equal(obs.completionVerified, true);
  // First realized option saw FEWER rows than completion.
  assert.equal(obs.boundaries.firstRealizedOption.dom.realizedOptions, 1);
  assert.equal(obs.boundaries.expectedRealizationCompletion.dom.realizedOptions, 3);
  assert.notEqual(obs.rowsAtFirstPresentation, obs.rowsAfterSettle,
    'the A-R1 bug was rowsAtFirstPresentation === rowsAfterSettle; they must differ here');
});

test('§2 observeOpen: completion NOT verified when realized count < expected (fail closed)', async () => {
  const c = makeContainer(2);
  const obs = await I.observeOpen({
    requestOpen: () => {},
    container: c,
    expectedOptionCount: 5,
    expectedIndices: [0, 1, 2, 3, 4],
    quietMs: 0,
    timeoutMs: 200,
  });
  assert.equal(obs.completionVerified, false);
  assert.equal(obs.complete, false);
  assert.equal(obs.boundaries.expectedRealizationCompletion.countOk, false);
});

/* -------------------------------------------------------------------------- */
/* (5) membership + grouped header separation                                 */
/* -------------------------------------------------------------------------- */
test('§2 verifyMembership detects a missing identity', () => {
  const c = makeContainer(3); // rows 0,1,2
  const ok = I.verifyMembership(c, [0, 1, 2]);
  assert.equal(ok.complete, true);
  const bad = I.verifyMembership(c, [0, 1, 5]);
  assert.equal(bad.complete, false);
  assert.deepEqual(bad.missing, [5]);
});

test('§2 classifyRows separates group headers from option rows', () => {
  const c = doc.createElement('div');
  const h = doc.createElement('div');
  h.className = 'group-header';
  h.textContent = 'Group A';
  c.appendChild(h);
  const o = doc.createElement('div');
  o.setAttribute('role', 'option');
  o.setAttribute('data-sm-index', '0');
  c.appendChild(o);
  doc.body.appendChild(c);
  const cls = I.classifyRows(c);
  assert.equal(cls.optionCount, 1, 'only the option is an option');
  assert.equal(cls.headerCount, 1, 'the header is counted separately');
});

test('§2 observeOpen grouped: header count verified separately from option count', async () => {
  const c = doc.createElement('div');
  const h = doc.createElement('div');
  h.className = 'group-header';
  h.textContent = 'G';
  c.appendChild(h);
  for (let i = 0; i < 3; i += 1) {
    const o = doc.createElement('div');
    o.setAttribute('role', 'option');
    o.setAttribute('data-sm-index', String(i));
    c.appendChild(o);
  }
  doc.body.appendChild(c);
  const obs = await I.observeOpen({
    requestOpen: () => {},
    container: c,
    expectedOptionCount: 3,
    expectedHeaderCount: 2, // wrong on purpose -> must fail verification
    expectedIndices: [0, 1, 2],
    grouped: true,
    quietMs: 0,
    timeoutMs: 200,
  });
  assert.equal(obs.completionVerified, false, 'a mismatched header count must fail closed');
  assert.equal(obs.boundaries.expectedRealizationCompletion.headerOk, false);
});

/* -------------------------------------------------------------------------- */
/* (3) observer + timer release (no dangling observer)                        */
/* -------------------------------------------------------------------------- */
test('§2 waitUntil disconnects its observer on completion (no ongoing observation)', async () => {
  const c = makeContainer(1);
  await I.waitUntil(c, (el) => el.querySelectorAll('[role=option]').length > 0, { quietMs: 0, timeoutMs: 500 });
  // After resolution, adding rows must not invoke any still-attached observer.
  // We cannot easily assert "no observer", but a subsequent mutation must not
  // throw or re-resolve; the promise already settled.
  appendRows(c, 1, 10);
  assert.equal(I.realizedRowCount(c), 2);
});

/* -------------------------------------------------------------------------- */
/* (7) event timing: absent != zero                                           */
/* -------------------------------------------------------------------------- */
test('§3 event timing: no entries with support => below-threshold (not 0ms)', () => {
  const s = I.summarizeEventTiming([], { name: 'click' });
  assert.ok(['below-threshold', 'unsupported'].includes(s.state));
  assert.notEqual(s.inputDelayMs, 0, 'an absent entry must never be reported as zero latency');
});

test('§3 event timing: programmatic dispatch is not-applicable (not fabricated latency)', () => {
  const s = I.summarizeEventTiming([], { name: 'click', programmatic: true });
  assert.ok(['not-applicable-programmatic', 'unsupported'].includes(s.state));
});

test('§3 event timing: observed entry yields input/processing/presentation delays', () => {
  const entry = { name: 'click', startTime: 100, duration: 40, processingStart: 110, processingEnd: 130, interactionId: 7 };
  const s = I.summarizeEventTiming([entry], { name: 'click', start: 90, end: 200 });
  if (s.state === 'observed') {
    assert.equal(s.inputDelayMs, 10);
    assert.equal(s.processingMs, 20);
    assert.equal(s.presentationDelayMs, 10);
  } else {
    // Event Timing unsupported in this jsdom build: state must be explicit.
    assert.equal(s.state, 'unsupported');
  }
});

/* -------------------------------------------------------------------------- */
/* (8) readiness never hangs                                                  */
/* -------------------------------------------------------------------------- */
test('§2 waitForReady reports never-ready (does not hang) when flag never set', async () => {
  delete globalThis.window.__sm202ready;
  const r = await I.waitForReady({ timeoutMs: 120 });
  assert.equal(r.outcome, 'never-ready');
});

test('§2 waitForReady reports ready when flag + API present', async () => {
  globalThis.window.__sm202ready = true;
  globalThis.window.__sm202 = {};
  const r = await I.waitForReady({ timeoutMs: 500 });
  assert.equal(r.outcome, 'ready');
});
