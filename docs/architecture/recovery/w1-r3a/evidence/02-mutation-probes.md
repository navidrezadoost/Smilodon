# W1-R3A — Mutation probes (test-strength evidence)

Each probe injects a regression into `selection-compatibility.ts`, runs the focused spec
(`packages/core/tests/enhanced-select-selection-compatibility.spec.ts`, 24 tests), records
failures, then restores the module (verified byte-identical afterward via `diff`).

The suite has 24 tests: 22 A–J behavioral cases + 2 fused-equivalence cases (added in
Step 10 when the production path became `reconcileAndProject`).

| Probe | Injected regression (target) | Detector group | Failures |
|---|---|---|---|
| M1  | `projectActive` always returns `-1` (production, still called by component) | B (active) + downstream | 15 / 24 |
| M2' | Fused `reconcileAndProject` never prunes deselected keys (production path) | E (cleanup) | 2 / 24 |
| M3' | Fused `reconcileAndProject` includes detached (cache-only) records in the projection (production path) | D (missing records) | 2 / 24 |
| M4  | Fused `reconcileAndProject` drops index/item construction (returns empty projection) | A (projection) + wide | 14 / 24 |

Restoration verified: `diff` of module vs backup empty (IDENTICAL) after every probe.

## Note on standalone reconcile / projectSelection (Step 10 change)
The component's production projection path is now the fused
`SelectedRecordCache.reconcileAndProject` (single pass). Standalone `reconcile()` and
`projectSelection()` remain exported for API compatibility and are exercised only by the
"fused matches reconcile+project" equivalence test. Mutating those standalone functions
is therefore NOT a meaningful behavioral regression detector (verified: they pass 24/24
when mutated), so the production-path probes M2'/M3'/M4 target the fused method instead.
This is recorded honestly: the earlier M2/M3 (which mutated the standalone functions)
were only detectors while the component called them directly; that is no longer the case.

Conclusion: the suite genuinely fails on regressions in projection authority (M1),
cache cleanup (M2'), detached-record exclusion (M3'), and index/item construction (M4)
on the real production path — not merely method-call counts.
