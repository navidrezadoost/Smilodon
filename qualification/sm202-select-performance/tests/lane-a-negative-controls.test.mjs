// SM-202 A-R1-EXEC-002 — Lane A negative controls (§4 of the directive):
//   - no DOM mutation on open
//   - delayed DOM chunks (first-presentation must precede completion)
//   - quiescence before actual completion (quiet period != completion)
//   - missing option identity (fail closed)
//
// Deterministic, synthetic, short-duration; no browser, no 10,000-option render.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.MutationObserver = dom.window.MutationObserver;
if (typeof globalThis.performance?.now !== 'function') globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
globalThis.PerformanceObserver = dom.window.PerformanceObserver;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;
dom.window.Element.prototype.getBoundingClientRect = function rect() {
  return { width: this.getAttribute('role') === 'option' ? 10 : 0, height: this.getAttribute('role') === 'option' ? 10 : 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0 };
};

const I = await import('../harness/instrumentation.mjs');
const { document: doc } = globalThis;

function container() {
  const c = doc.createElement('div');
  c.className = 'options-container';
  doc.body.appendChild(c);
  return c;
}
function addRow(c, idx) {
  const o = doc.createElement('div');
  o.setAttribute('role', 'option');
  o.setAttribute('data-sm-index', String(idx));
  c.appendChild(o);
}

test('LaneA negative 1: no DOM mutation on open => timeout, never success', async () => {
  const c = container();
  const obs = await I.observeOpen({
    requestOpen: () => {}, // nothing mutates the DOM
    container: c,
    expectedOptionCount: 5,
    expectedIndices: [0, 1, 2, 3, 4],
    quietMs: 0,
    timeoutMs: 150,
  });
  assert.notEqual(obs.boundaries.expectedRealizationCompletion.outcome, 'completed');
  assert.equal(obs.completionVerified, false);
  assert.equal(obs.complete, false);
});

test('LaneA negative 2: delayed DOM chunks => first presentation precedes completion with distinct counts', async () => {
  const c = container();
  setTimeout(() => addRow(c, 0), 10);
  setTimeout(() => { addRow(c, 1); addRow(c, 2); }, 70);
  const obs = await I.observeOpen({
    requestOpen: () => {},
    container: c,
    expectedOptionCount: 3,
    expectedIndices: [0, 1, 2],
    quietMs: 40,
    timeoutMs: 2000,
  });
  assert.equal(obs.boundaries.firstRealizedOption.outcome, 'completed');
  assert.equal(obs.boundaries.firstRealizedOption.dom.realizedOptions, 1);
  assert.equal(obs.boundaries.expectedRealizationCompletion.dom.realizedOptions, 3);
  assert.notEqual(obs.rowsAtFirstPresentation, obs.rowsAfterSettle);
});

test('LaneA negative 3: quiescence before actual completion is NOT treated as complete', async () => {
  const c = container();
  // One row appears, then there is a quiet gap longer than quietMs, and only
  // THEN the remaining rows arrive. A quiet-based detector must not declare
  // completion early while membership is still incomplete.
  addRow(c, 0);
  setTimeout(() => {
    for (let i = 1; i < 4; i += 1) addRow(c, i);
  }, 90);
  const obs = await I.observeOpen({
    requestOpen: () => {},
    container: c,
    expectedOptionCount: 4,
    expectedIndices: [0, 1, 2, 3],
    quietMs: 30, // shorter than the 90ms gap
    timeoutMs: 2000,
  });
  // Completion must require the FULL membership (4), not just quiescence.
  assert.equal(obs.completionVerified, true);
  assert.equal(obs.boundaries.expectedRealizationCompletion.dom.realizedOptions, 4);
  assert.equal(obs.rowsAfterSettle, 4);
});

test('LaneA negative 4: missing option identity fails closed', () => {
  const c = container();
  for (let i = 0; i < 3; i += 1) addRow(c, i);
  const ok = I.verifyMembership(c, [0, 1, 2]);
  assert.equal(ok.complete, true);
  const bad = I.verifyMembership(c, [0, 1, 2, 3]);
  assert.equal(bad.complete, false);
  assert.deepEqual(bad.missing, [3]);
});
