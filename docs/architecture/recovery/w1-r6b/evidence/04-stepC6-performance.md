# W1-R6B · C6 — Performance (Chromium, R6B vs R6A parent)

Harness: reused `tests/performance/w1-r6a-acknowledged-request-bench.spec.ts` (real Chromium) —
it drives the exact acknowledged round-trip (search → completion → projection re-render) that R6B moved.
Pointed at the R6A parent UMD (`99e6b91`) and the R6B UMD.

| N | R6A parent (p50/p95 ms, nodes, reqs) | R6B (p50/p95 ms, nodes, reqs) |
|---|-------------------------------------|-------------------------------|
| 100 | 0.2 / 1.1, 20 nodes, 21 reqs | 0.2 / 0.6, 20 nodes, 21 reqs |
| 1k | 0.2 / 0.3, 20 nodes, 21 reqs | 0.2 / 0.3, 20 nodes, 21 reqs |
| 10k | 0.4 / 0.5, 20 nodes, 21 reqs | 0.4 / 0.9, 20 nodes, 21 reqs |

Identical request counts (21) and DOM nodes (20) at every size; p50 identical; p95 within run-to-run
noise. No material regression. This is a structure-preserving extraction, not a speed claim.
Raw data: `perf-w1-r6a-parent.json`, `perf-w1-r6b.json`.
