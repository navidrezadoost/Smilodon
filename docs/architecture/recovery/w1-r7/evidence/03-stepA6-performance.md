# W1-R7 — Step A6: Performance

Parent: `c9b2fce76e92738d5bddaf00ec41b7b7901ac2e4` (W1-R6C / core 1.23.3).

## Harness

- `tests/performance/w1-r7-custom-option-bench.spec.ts`
- `tests/performance/w1-r7-perf.config.ts` (project `perf-chromium`, workers 1)
- Env-agnostic: `W1R7_PERF_UMD` selects the UMD bundle, `W1R7_PERF_OUT` the output file.
- Measures the render round-trip of N custom options produced by an `optionRenderer`
  (including re-render of cached elements that re-normalize through the realizer),
  over 30 reps at sizes 100/1000/3000.

Runs:
- Parent `c9b2fce` UMD → `/tmp/r7-parent-umd.js` → `perf-parent.json`
- W1-R7 UMD → `/tmp/r7-umd.js` → `perf-r7.json`

## Results (ms)

| size | metric | parent (c9b2fce) | R7 | delta |
|------|--------|------------------|-----|-------|
| 100  | p50    | 0.80 | 0.80 | 0 |
| 100  | p95    | 1.70 | 1.50 | −0.20 |
| 100  | mean   | 1.00 | 0.97 | −0.03 |
| 100  | nodes  | 100  | 100  | 0 |
| 1000 | p50    | 1.20 | 1.10 | −0.10 |
| 1000 | p95    | 1.40 | 1.40 | 0 |
| 1000 | mean   | 1.22 | 1.17 | −0.05 |
| 1000 | nodes  | 80   | 80   | 0 |
| 3000 | p50    | 2.00 | 2.00 | 0 |
| 3000 | p95    | 2.60 | 2.70 | +0.10 |
| 3000 | mean   | 2.14 | 2.12 | −0.02 |
| 3000 | nodes  | 80   | 80   | 0 |

## Verdict

**Parity.** Rendered node counts are identical at all sizes. p50 is identical
(100: 0.80, 1000: 1.10 vs 1.20, 3000: 2.00). p95 deltas are within sub-millisecond
noise at sub-3 ms absolute scale (3000 p95 +0.10 ms). Moving per-element
normalization into a dedicated collaborator introduces no measurable regression.

Raw data: `perf-parent.json`, `perf-r7.json`.
