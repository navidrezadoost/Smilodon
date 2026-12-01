# W1-R8 — Step A6: Performance

Parent: `b6da56f10b1b8e85ac2b020b1e27faed110add24` (W1-R7 / core 1.23.3).

## Harness

- `tests/performance/w1-r8-option-rendering-bench.spec.ts`
- `tests/performance/w1-r8-perf.config.ts` (project `perf-chromium`, workers 1)
- Env-agnostic: `W1R8_PERF_UMD` selects the UMD bundle, `W1R8_PERF_OUT` the output.
- Measures the render round-trip of N options over 30 reps at sizes 100/1000/3000
  for **both** paths:
  - `builtin` — default `SelectOption` path (the code R8 extracts);
  - `custom` — `optionRenderer` path (delegated to the R7 realizer).

Runs:
- Parent `b6da56f` UMD → `perf-parent.json`
- W1-R8 UMD → `perf-r8.json`

## Results (ms)

### builtin

| size | metric | parent | R8 | delta |
|------|--------|--------|-----|-------|
| 100  | p50 | 2.00 | 2.00 | 0 |
| 100  | p95 | 2.60 | 2.80 | +0.20 |
| 1000 | p50 | 2.10 | 1.90 | −0.20 |
| 1000 | p95 | 2.60 | 2.50 | −0.10 |
| 3000 | p50 | 2.70 | 2.90 | +0.20 |
| 3000 | p95 | 3.90 | 3.70 | −0.20 |
| all  | nodes | 100/80/80 | 100/80/80 | 0 |

### custom

| size | metric | parent | R8 | delta |
|------|--------|--------|-----|-------|
| 100  | p50 | 0.90 | 0.90 | 0 |
| 100  | p95 | 1.60 | 1.50 | −0.10 |
| 1000 | p50 | 1.30 | 1.10 | −0.20 |
| 1000 | p95 | 1.90 | 1.40 | −0.50 |
| 3000 | p50 | 2.00 | 1.90 | −0.10 |
| 3000 | p95 | 2.60 | 2.70 | +0.10 |
| all  | nodes | 100/80/80 | 100/80/80 | 0 |

## Verdict

**Parity.** Rendered node counts are identical on both paths at all sizes.
p50/p95 deltas are within ±0.5 ms at a sub-4 ms absolute scale (noise). Moving
the single-option builder into `OptionRealizer` introduces no measurable
regression on either the built-in or custom path.

Raw data: `perf-parent.json`, `perf-r8.json`.
