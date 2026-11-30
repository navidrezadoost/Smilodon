# W1-R9A — Step A6: Performance Qualification

Goal: confirm the connection-lifecycle extraction does **not** regress connect/reconnect cost.

## Method
- Real built UMD bundle compared for parent (`ae4189b`, `/tmp/r8-parent-umd-for-r9a.js`) vs R9A (`/tmp/r9a-umd.js`).
- Harness: `tests/performance/w1-r9a-lifecycle-bench.spec.ts` + config `tests/performance/w1-r9a-perf.config.ts`
  (env `W1R9A_PERF_UMD`, `W1R9A_PERF_OUT`). Chromium via Playwright.
- Units: milliseconds per operation; p50 / p95 / mean reported.

## Results (ms)

| Operation | Parent p50 | R9A p50 | Parent p95 | R9A p95 | Δ p50 |
|-----------|-----------:|--------:|-----------:|--------:|------:|
| connect (single) | 3.10 | 2.30 | 4.40 | 3.20 | −0.80 |
| reconnect | 4.50 | 4.40 | 5.30 | 5.40 | −0.10 |
| connect_large | 9.60 | 9.70 | 16.00 | 12.30 | +0.10 |

Raw: `perf-parent.json`, `perf-r9a.json`.

## Verdict
**Parity.** Every delta is within run-to-run noise; `connect` even trends slightly faster and
`connect_large` p95 improves. The coordinator adds one object per component and a plain function
call on connect/disconnect — no per-listener overhead, no extra DOM work. No regression.

Note: these are microsecond-to-millisecond scale connect timings; wall-clock parity at this scale
across two independently built bundles is the meaningful signal, not the fractional deltas.
