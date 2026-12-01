# W1-R5B — B8 Performance qualification

## Purpose
Confirm the DOM-realization (`dom-realizer.ts`) + render-scheduling (`render-scheduler.ts`)
extraction introduced **no** performance regression vs the W1-R5A baseline, and that the
default path stays a linear full mount with constant overhead — **not** memory-bounded
virtualization (chunked completion only paces realization; every item ends mounted).

## Harness
`tests/performance/w1-r5b-render-execution-bench.spec.ts` (config `w1-r5b-perf.config.ts`),
real Chromium, environment-agnostic via `W1R5B_PERF_UMD` / `W1R5B_PERF_OUT`.
Workloads: initial full mount (open→settle) at N∈{100,500,1000,2000}; repeated filtering
(600↔60); repeated dataset replacement (400 fresh each cycle); shadow-DOM node count.

## Results (p50 ms unless noted)
| Workload | W1-R5B | W1-R5A baseline | Δ |
|----------|--------|-----------------|-----|
| initial N=100 | 6.30 | 6.50 | −0.20 |
| initial N=500 | 94.30 | 93.90 | +0.40 |
| initial N=1000 | 192.40 | 192.40 | 0.00 |
| initial N=2000 | 387.60 | 387.90 | −0.30 |
| repeated filter (p50 / p95) | 3.70 / 113.70 | 4.00 / 113.90 | ~0 |
| dataset replacement (p50 / p95) | 66.50 / 67.30 | 66.40 / 68.20 | ~0 |
| DOM nodes N=100 / 500 / 1000 / 2000 | 117 / 517 / 1017 / 2017 | 117 / 517 / 1017 / 2017 | identical |

## Analysis
- **Scalability:** initial mount is linear: ~0.19 ms/item (6.3→387.6 ms for 100→2000). No
  super-linear blow-up → per-cycle scheduling bookkeeping (RenderScheduler) adds no
  O(N²) overhead.
- **DOM realization:** shadow node count == **N + 17** (constant 17-node chrome) at every
  size → the default path fully realizes the dataset; no windowing/bounding.
- **Parity:** every R5B number is within measurement noise of the R5A baseline; DOM node
  counts are byte-identical. G11 (no perf regression) satisfied.

## Raw
`perf-w1-r5b.json`, `perf-w1-r5a-baseline.json` (this directory).
