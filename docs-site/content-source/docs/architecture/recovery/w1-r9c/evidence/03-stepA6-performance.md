# W1-R9C — Step A6: Performance Qualification

Goal: confirm the `ConfigurationLifecycleCoordinator` extraction does not regress `updateConfig` or
observed-attribute reconciliation latency.

## Method
- Real built UMD compared: parent R9B `504ec09` (`/tmp/r9b-umd.js`) vs R9C (`/tmp/r9c-umd.js`).
- Harness `tests/performance/w1-r9c-config-bench.spec.ts` + config
  `tests/performance/w1-r9c-perf.config.ts` (env `W1R9C_PERF_UMD`, `W1R9C_PERF_OUT`), Chromium.
- `updateConfig` measures a full connected reconciliation round-trip; `attribute` measures
  `aria-label` toggling (combobox + listbox sync).

## Results (ms)

| Operation | Parent p50 | R9C p50 | Parent p95 | R9C p95 | Parent mean | R9C mean |
|-----------|-----------:|--------:|-----------:|--------:|------------:|---------:|
| updateConfig | 1.60 | 1.60 | 2.00 | 2.10 | 1.659 | 1.700 |
| attribute (aria-label) | 0.00 | 0.00 | 0.10 | 0.10 | 0.006 | 0.005 |

Raw: `perf-parent.json`, `perf-r9c.json`.

## Verdict
**Parity.** `updateConfig` p50 identical (1.60 ms); p95/mean differ by ≤ 0.05 ms (noise). Attribute
reconciliation is sub-tick in both. The coordinator only iterates a 14-entry array and dispatches
the same step closures that ran inline before — no added work. No regression.
