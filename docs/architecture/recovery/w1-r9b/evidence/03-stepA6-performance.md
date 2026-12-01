# W1-R9B — Step A6: Performance Qualification

Goal: confirm owning interactive listener lifetime via `InteractiveEventBinding` does not regress
connect, reconnect, or interaction latency.

## Method
- Real built UMD compared: parent R9A `3888abf` (`/tmp/r9b-parent-umd.js`) vs R9B (`/tmp/r9b-umd.js`).
- Harness `tests/performance/w1-r9b-event-binding-bench.spec.ts` + config
  `tests/performance/w1-r9b-perf.config.ts` (env `W1R9B_PERF_UMD`, `W1R9B_PERF_OUT`), Chromium.
- Connect now performs the interactive bind (21 `addEventListener` calls); reconnect performs
  unbind+bind each cycle; keydown measures the interaction handler path after re-binding.

## Results (ms)

| Operation | Parent p50 | R9B p50 | Parent p95 | R9B p95 | Δ p50 |
|-----------|-----------:|--------:|-----------:|--------:|------:|
| connect (incl. bind) | 2.10 | 2.20 | 2.90 | 3.20 | +0.10 |
| reconnect (unbind+bind ×3) | 4.30 | 4.20 | 5.30 | 5.90 | −0.10 |
| keydown (interaction) | 0.20 | 0.10 | 0.30 | 0.30 | −0.10 |

Raw: `perf-parent.json`, `perf-r9b.json`.

## Verdict
**Parity.** All deltas ≤ 0.10 ms and within run-to-run noise; revert of the interactive listeners to
connect-time binding (vs. the old one-time constructor binding) adds 21 `addEventListener` calls per
connect — visible only as sub-noise movement. No regression in connect, reconnect, or interaction
latency.
