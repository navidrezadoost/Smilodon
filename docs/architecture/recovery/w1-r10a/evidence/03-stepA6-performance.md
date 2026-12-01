# W1-R10A — Step A6: Performance Qualification

Goal: confirm the `component-structure.ts` extraction does not regress construction, first connect,
or reconnect latency, and introduces no duplicate DOM nodes.

## Method
- Real built UMD compared: parent `2c164f2` (`/tmp/r10-parent-umd.js`) vs R10A
  (`/tmp/r10a-umd.js`), real Chromium (Playwright `chromium-1248`).
- Harness `tests/performance/w1-r10a-structure-bench.spec.ts` + config
  `tests/performance/w1-r10a-perf.config.ts` (env `W1R10A_PERF_UMD`, `W1R10A_PERF_OUT`).
- `construction`: create element + `setItems(10)` (shadow built in constructor), discard.
- `firstConnect`: create + `setItems(20)`, append + remove.
- `reconnect`: re-append + re-remove a persisted, already-connected element.
- `domNodes`: query counts on one connected 30-item instance.

## Results (ms)

| Operation | Parent p50 | R10A p50 | Parent p95 | R10A p95 | Parent mean | R10A mean |
|-----------|-----------:|---------:|-----------:|---------:|------------:|----------:|
| construction | 0.40 | 0.40 | 0.70 | 0.60 | 0.492 | 0.458 |
| firstConnect | 2.00 | 2.00 | 2.50 | 2.40 | 2.083 | 2.074 |
| reconnect | 1.00 | 1.00 | 1.20 | 1.20 | 1.053 | 1.041 |

DOM nodes (connected 30-item instance): **total 47, containers 1, dropdowns 1, optionsContainers 1** —
identical parent vs candidate.

Raw: `perf-parent.json`, `perf-r10a.json`.

## Verdict
**Parity.** All p50/mean deltas ≤ 0.035 ms (within single-tick noise); candidate is marginally lower on
mean. DOM node counts identical (no duplicated structural elements). The extraction moves the same
`createElement`/`appendChild` calls into a module function invoked once per construction — no added work.
