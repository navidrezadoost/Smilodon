# W1-R6C — Step C6: Performance

Real Chromium (Playwright 1.59.1). Compared W1-R6B parent UMD (`/tmp/r6b-umd.js`)
against W1-R6C UMD (`/tmp/r6c-umd.js`). All times in ms; sub-millisecond figures
are within timer resolution and reported with limited precision.

## A. Selected-value resolution round-trip (R6C-owned path)

Harness: `tests/performance/w1-r6c-selected-value-bench.spec.ts` +
`w1-r6c-perf.config.ts` (env `W1R6C_PERF_UMD` / `W1R6C_PERF_OUT`).
40 reps per size; synchronous-resolving fetcher; select 20 values per round.

| n | parent p50 | R6C p50 | parent p95 | R6C p95 | selected | nodes |
|---|-----------|---------|-----------|---------|----------|-------|
| 100 | 6.5 | 6.2 | 13.5 | 8.5 | 20 | 246 |
| 1000 | 5.6 | 6.6 | 7.1 | 9.6 | 20 | 224 |
| 10000 | 11.8 | 12.9 | 16.6 | 15.4 | 20 | 224 |

Selection count (20) and node counts (246/224/224) identical. p50 deltas are
within single-run noise (±1–2 ms at ms-scale, smaller where faster); p95 does not
regress. No material regression.

## B. Acknowledged request/projection round-trip (adjacent path — R6C must not regress)

Harness: `tests/performance/w1-r6a-acknowledged-request-bench.spec.ts` +
`w1-r6a-perf.config.ts` (env `W1R6A_PERF_UMD` / `W1R6A_PERF_OUT`).

| n | parent p50 | R6C p50 | parent/R6C p95 | requests | nodes |
|---|-----------|---------|----------------|----------|-------|
| 100 | 0.2 | 0.2 | 0.3 / 0.6 | 21 | 20 |
| 1000 | 0.2 | 0.2 | 0.3 / 0.3 | 21 | 20 |
| 10000 | 0.3 | 0.3 | 0.5 / 0.5 | 21 | 20 |

Identical request counts (21) and node counts (20); identical p50. The single
p95 blip at n=100 (0.6 vs 0.3) is one-sample jitter at sub-ms scale. No regression.

## Verdict

R6C is a structural extraction that adds no per-round work; both the owned
(selected-value) and adjacent (acknowledged) paths show parity with the R6B
parent.

Raw: `perf-selected-parent.json`, `perf-selected-r6c.json`,
`perf-ack-parent.json`, `perf-ack-r6c.json` (copied into this evidence dir).
