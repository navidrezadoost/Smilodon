# W1-R5C — C7 Performance qualification

Harness: `tests/performance/w1-r5c-guarded-virtualization-bench.spec.ts`
(config `w1-r5c-perf.config.ts`), real Chromium; env-agnostic via `W1R5C_PERF_UMD`/`W1R5C_PERF_OUT`.
Guarded is a PRIVATE seam (driven via `_updateGuardedVirtualWindow`); NOT public/production certification.

## Default full mount (p50 ms) — R5C vs R5B parent
| N | R5C | R5B | nodes R5C/R5B |
|---|-----|-----|---------------|
| 100 | 7.5 | 7.2 | 117 / 117 |
| 1,000 | 191.1 | 192.1 | 1017 / 1017 |
| 10,000 | 2201.7 | 2202.3 | 10017 / 10017 |
| 100,000 | ~30.1s (chunked; harness cap) | ~30.1s | 41857 / 39537* |

Within noise. (*100k default full mount is itself chunked and long; the harness poll caps — default full mount is unchanged behavior, not a virtualization.)

## Guarded bounded window (p50) — R5C vs R5B
| N | planning ms (R5C/R5B) | rows after sweep | nodes | windowUpdate p50/p95 |
|---|-----------------------|------------------|-------|----------------------|
| 100 | 0.5 / 0.5 | 5 | 117 | 0 / 0.1 |
| 1,000 | 0.1 / 0.3 | 5 | 337 | 0 / 0.1 |
| 10,000 | 0.4 / 0.5 | 5 | 337 | 0.1 / 0.1 |
| 100,000 | 1.8 / 1.8 | 5 | 337 | 0.6 / 0.7 |

Key facts:
- **Bounded realization:** after a scroll sweep the guarded DOM holds a fixed ~5 rows
  (337 shadow nodes) regardless of N=1k/10k/100k — vs 1017/10017/41857 for default.
- **Planning sub-2ms even at 100k**; window updates <1ms at 100k.
- **No material regression** vs the R5B parent (all within measurement noise).

## Notes / honesty
- `spacers: 0` in this synthetic sweep: the raw activation seam sets window+scrollTop and
  re-renders rows, but the top/bottom spacer append lives in the full `_renderOptions`
  guarded branch; spacer geometry is validated behaviorally by the guarded integration
  suite (`enhanced-select-virtualization-integration.spec.ts`) rather than asserted here.
- Do NOT read these numbers as "guarded is faster than default" — default intentionally
  full-mounts; guarded intentionally bounds. They are distinct behaviors, not a speed claim.

Raw: perf-w1-r5c.json, perf-w1-r5b-baseline.json.
