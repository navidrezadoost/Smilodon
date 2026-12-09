# W1-R6A · C6 — Performance qualification

Harness: `tests/performance/w1-r6a-acknowledged-request-bench.spec.ts`
(config `tests/performance/w1-r6a-perf.config.ts`), real Chromium; env-agnostic via
`W1R6A_PERF_UMD` / `W1R6A_PERF_OUT`. Runs the acknowledged protocol round-trip
(type → coordinator search request → host completion → projection) at N=100/1k/10k,
20 reps each. Acknowledged is an opt-in protocol; not public certification.

## Acknowledged request→projection round-trip (ms) — R6A vs R5C parent
| N | R6A p50 | R5C p50 | R6A p95 | R5C p95 | R6A mean | R5C mean | nodes (both) |
|---|---------|---------|---------|---------|----------|----------|--------------|
| 100 | 0.2 | 0.2 | 0.5 | 0.6 | 0.225 | 0.385 | 20 |
| 1,000 | 0.2 | 0.2 | 0.3 | 0.3 | 0.185 | 0.205 | 20 |
| 10,000 | 0.4 | 0.4 | 0.6 | 0.5 | 0.385 | 0.395 | 20 |

Key facts:
- **Statistically identical** across sizes; all deltas fall inside sub-millisecond measurement noise.
- DOM node counts identical (20) — extraction did not alter what is mounted.
- Request counts identical (21 = initial browse + 20 typed queries) — no extra/duplicated
  coordinator dispatches introduced by the orchestration boundary.
- Consistent with the goal: a behavior-identical extraction (move orchestration glue out of the
  component into `AcknowledgedRequestController`; coordinator authority unchanged) with **no material
  performance regression**.

Raw: `perf-w1-r6a.json`, `perf-w1-r5c-parent.json` (this directory).
