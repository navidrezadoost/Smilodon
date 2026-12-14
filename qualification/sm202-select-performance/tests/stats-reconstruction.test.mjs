// SM-202 A-R1 §6 — statistics reconstruction tests.
//
// A report's statistics must be independently reconstructable from its raw
// observations (deterministic, documented quantile method), and invalids must be
// excluded from the valid set while still counted. p99 must never be presented
// as certified.

import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, recomputeFromRaw, quantile, isValidObservation } from '../fixtures/stats.mjs';

/** Deterministic pseudo-random durations (no Math.random in tests). */
function durations(n) {
  const out = [];
  let x = 1234567;
  for (let i = 0; i < n; i += 1) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out.push(+(5 + (x % 500) / 10).toFixed(2)); // 5..55 ms
  }
  return out;
}

test('median/p95 match the documented R-type-7 linear-interpolation method', () => {
  // Known hand-computed example: sorted = [1,2,3,4]
  //  median (q=.5): pos=1.5 -> 2 + .5*(3-2) = 2.5
  //  p95 (q=.95):   pos=2.85 -> 3 + .85*(4-3) = 3.85
  const s = computeStats([4, 1, 3, 2]);
  assert.equal(s.median, 2.5);
  assert.equal(s.p95, 3.85);
  assert.equal(s.min, 1);
  assert.equal(s.max, 4);
  assert.equal(s.quantileMethod, 'r-type-7-linear-interpolation');
});

test('quantile of a single value is that value', () => {
  assert.equal(quantile([7], 0.5), 7);
  assert.equal(quantile([7], 0.95), 7);
});

test('invalids are excluded from the valid set but counted', () => {
  const raw = [
    { valid: true, durationMs: 10 },
    { valid: false, durationMs: 9999, invalidReason: 'bad' },
    { error: 'boom', durationMs: 5 },
    { valid: true, durationMs: 20, timedOut: true },
    { valid: true, durationMs: 30, warmup: true }, // warm-up excluded
    { valid: true, durationMs: 40 },
  ];
  const s = computeStats(raw);
  // valid measured: 10, 40 -> count 2; invalid: the other 4
  assert.equal(s.count, 2);
  assert.equal(s.invalid, 4);
  assert.equal(s.median, 25);
});

test('isValidObservation rejects failed/timedOut/errored/warmup', () => {
  assert.equal(isValidObservation({ valid: true, durationMs: 1 }), true);
  assert.equal(isValidObservation({ valid: false, durationMs: 1 }), false);
  assert.equal(isValidObservation({ timedOut: true, durationMs: 1 }), false);
  assert.equal(isValidObservation({ error: 'x', durationMs: 1 }), false);
  assert.equal(isValidObservation({ warmup: true, durationMs: 1 }), false);
  assert.equal(isValidObservation({ durationMs: NaN }), false);
});

test('§6 stats are deterministically reconstructable from raw (recompute == compute)', () => {
  const raw = durations(137).map((d) => ({ valid: true, durationMs: d }));
  const a = computeStats(raw);
  const b = recomputeFromRaw(raw);
  assert.deepEqual(a, b, 'recomputed stats must equal the reported stats');
  assert.deepEqual(a.samples, b.samples);
});

test('§6 recompute is order-independent (raw order does not change stats)', () => {
  const raw = durations(50).map((d) => ({ valid: true, durationMs: d }));
  const shuffled = [...raw].reverse();
  assert.deepEqual(computeStats(raw), recomputeFromRaw(shuffled));
});

test('§7 p99 is reported but never certified', () => {
  const raw = durations(100).map((d) => ({ valid: true, durationMs: d }));
  const s = computeStats(raw);
  assert.equal(s.p99Certified, false);
  assert.equal(typeof s.p99, 'number');
});
