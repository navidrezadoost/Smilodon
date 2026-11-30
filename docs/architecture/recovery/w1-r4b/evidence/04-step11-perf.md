# W1-R4B — Step 11 Perf/Resource Evidence

Real Chromium (Playwright), UMD-driven; bench spec
`tests/performance/w1-r4b-popup-presentation-bench.spec.ts`, config
`tests/performance/w1-r4b-perf.config.ts`. INNER=100 ops/sample, REPS=15.

| workload (per-op ms)        | W1-R4A baseline p50 | W1-R4B p50 | W1-R4A p95 | W1-R4B p95 |
|-----------------------------|--------------------:|-----------:|-----------:|-----------:|
| open/close cycle            | 24.51 | 24.58 | 47.74 | 48.19 |
| reopen-during-exit          | 26.20 | 26.23 | 49.15 | 50.41 |
| mount/unmount (+open/close) | 7.68  | 6.90  | 9.20  | 9.28  |

Conclusion: differences are within run-to-run noise (!0.3% on the dominant
workloads; mount/unmount slightly faster). The extraction moves the same DOM
work behind a dedicated subsystem and introduces no measurable regression.

Resource posture: the subsystem owns exactly one timer + one animationend
listener during an active exit; both are released on animationend, immediate
exit, cancel, or disconnect. Verified by the `isClean()` assertions in
`w1-r4b-popup-presentation-*.spec.ts` (after disconnect/cycles the subsystem
holds no resources; no lingering timer, listener, or `data-motion` marker).

Raw output: `perf-w1-r4b.json`, `perf-w1-r4a-baseline.json` (this directory).
