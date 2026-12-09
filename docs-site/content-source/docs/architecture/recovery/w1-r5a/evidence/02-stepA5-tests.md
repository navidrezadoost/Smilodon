# W1-R5A — Step A5 Tests, Mutation Probes, Planning Perf

## Deterministic tests
`packages/core/tests/w1-r5a-render-planning.spec.ts` — 17 tests, all pass.

Coverage matrix (independent expected values, no reliance on the component):
- empty dataset, single item, multiple items
- filtering (subset + display/source index remap)
- reordering via filteredIndices
- selected-first projection (flat only), grouped-presentation suppression
- stable key/index mappings (display vs source vs registry)
- missing records (filtered index without a key dropped)
- duplicate keys (key→index resolves to last/winning source index)
- virtual-window projection (window slice, clamp bounds, empty window)
- grouped source construction (group order, per-group selected-first, missing-option drop)
- projection purity (no input mutation) + determinism (same inputs → equal outputs) + fresh objects
- `buildVirtualRenderPlan` does not mutate previous plan

## Mutation probes (module `render-planning.ts`)
Temporarily mutated the module, ran the spec, then restored byte-identically.

| Mutation | Fault injected | Result |
|---|---|---|
| M1 | selected-first order reversed | 1 failed (selected-first test) |
| M2 | `sourceIndexByKey` used display index instead of registry index | 3 failed |
| M3 | filtering ignored `filteredIndices` (used all registry keys) | 2 failed |

After restore: `diff -q` → identical; 17/17 pass. Probes confirm the tests
detect ordering, index-mapping, and filtering regressions.

## Planning performance (derivation only; no DOM mounted)

Measured with esbuild-bundled harness (median of 14 samples per size: 7 plain +
7 selected-first); `perf.now()` around a single `buildLegacyRenderPlan` call.

| records | p50 (ms) | p95 (ms) | per-item (µs) |
|---:|---:|---:|---:|
| 100 | 0.041 | 0.090 | 0.41 |
| 1,000 | 0.173 | 0.523 | 0.17 |
| 10,000 | 2.028 | 2.427 | 0.20 |
| 100,000 | 29.627 | 33.837 | 0.30 |

Near-linear; ~0.2–0.4 µs/item. 100k plan derivation ~30 ms with zero DOM work
(no 100k nodes mounted). This is plan-derivation cost only and does not imply
rendering throughput.
