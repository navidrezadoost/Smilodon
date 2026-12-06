# P04-S3 — Variable-Height Geometry and Scroll-Anchor Consistency

- **Directive:** `V2-P04-S3_IMPLEMENTATION_AUTHORIZED` (review gate `V2-GATE-010`, disposition `CONDITIONAL_GO`)
- **Program:** Smilodon 2.0, P04-S3 (workstreams W00–W09)
- **Status:** Implementation complete; regression gate (W08) GREEN; **MEASURED_GEOMETRY_ACCEPTANCE pending review**
- **Environment:** Node v24.13.1, TypeScript 5.9.3, Vitest 4.1.12, Playwright 1.59.1 / Chromium 147.0.7727.15,
  esbuild; CPU AMD Ryzen 9 7845HX.

---

## 1. Source / baseline SHA

| Item | Value |
| --- | --- |
| Baseline (P04-S2 complete) | `8801249` — `feat(p04): P04-S2 real data-hub sparse viewport provider` |
| P04-S3 S3 range | `8801249` → `76a2d96` (6 commits, W00–W07) |
| Branch / worktree | `v2/p00-baseline` @ `/tmp/smilodon-p00` |
| Primary worktree state at close | `fix/single-select-arrow-reopen` @ `9c43739`, clean (untouched) |

Commit list for P04-S3:

```
76a2d96 perf(p04): P04-S3 W07 geometry benchmarks (5k/50k/100k)
b8c5271 test(p04): P04-S3 W06 GM-01..GM-16 coverage (synthetic + real browser)
bca4ce5 feat(p04): P04-S3 W05 real DOM ResizeObserver measurement adapter
3fe5fc7 feat(p04): P04-S3 W04 scroll-anchor coordination
36d8103 feat(p04): P04-S3 W01-W03 geometry ownership, measurement contract, height index
fad5e41 feat(p04): P04-S3 W00 off-thread nav build + P04-S2 performance addendum
```

## 2. Changed files

**Production source**

| File | Change |
| --- | --- |
| `packages/core/src/sparse/measurement.ts` | **NEW** — measurement contract types, `GeometryController`, sanitizers (W02) |
| `packages/core/src/sparse/measured-geometry.ts` | **NEW** — `SparseMeasuredGeometry` variable-height index (W03) |
| `packages/core/src/sparse/scroll-anchor.ts` | **NEW** — `ScrollAnchorCoordinator` (W04) |
| `packages/core/src/sparse/resize-observer-adapter.ts` | **NEW** — `ResizeObserverMeasurementAdapter` (W05) |
| `packages/core/src/sparse/index.ts` | Export new sparse symbols |
| `packages/data-hub/src/sparse/offthread-build.ts` | **NEW** — off-thread/cooperative nav build (W00) |
| `packages/data-hub/src/sparse/nav-build.ts` | Refactor to resumable phased build machine (W00) |
| `packages/data-hub/src/sparse/data-hub-sparse-provider.ts` | Use off-thread build (W00) |
| `packages/data-hub/src/sparse/index.ts` | Export off-thread symbols |
| `packages/data-hub/src/transport/protocol.ts` | Add `buildNavProjection` request type (W00) |
| `packages/data-hub/src/worker/worker-entry.ts` | Handle `buildNavProjection` (W00) |

**Tests / evidence / docs**

| File | Change |
| --- | --- |
| `packages/core/tests/p04-w02-measurement.spec.ts` | Contract tests (W02) |
| `packages/core/tests/p04-w03-measured-geometry.spec.ts` | Height-index tests (W03) |
| `packages/core/tests/p04-w04-scroll-anchor.spec.ts` | Anchor tests (W04) |
| `packages/core/tests/p04-w05-resize-adapter.spec.ts` | Adapter tests (W05) |
| `packages/core/tests/p04-w06-gm-coverage.spec.ts` | GM-01..GM-16 consolidated coverage (W06) |
| `packages/data-hub/tests/sparse/offthread-build.spec.ts` | Off-thread build tests (W00) |
| `docs/v2/p04/P04-S3-W01-GEOMETRY-OWNERSHIP-ADR.md` | ADR-011 (W01) |
| `docs/v2/p04/P04-S2-PERFORMANCE-ADDENDUM.md` | P04-S2 performance addendum (W00) |
| `docs/v2/p04/evidence/w00-performance/` | Real-browser perf evidence (W00) |
| `docs/v2/p04/evidence/w06-browser/` | Real variable-height DOM evidence (W06) |
| `docs/v2/p04/evidence/w07-geometry/` | Node geometry benchmarks (W07) |

**Diff stat (source+docs):** 29 files, +3977 / −105.

## 3. Geometry ownership (ADR-011)

`docs/v2/p04/P04-S3-W01-GEOMETRY-OWNERSHIP-ADR.md` (ADR-011) fixes ownership with these invariants:

- **DOM is the only producer of true heights.** Core geometry stores measured heights but never reads
  `getBoundingClientRect`; the Data Hub never depends on the DOM.
- **Single scroll-position authority.** Exactly one **scroll coordinator** may write `scrollTop`. The
  renderer, virtualization/controller and measurement adapter all express *intents*; only the
  coordinator applies corrections, once per animation frame.
- **Native scroll anchoring is disabled** on the coordinator-managed container (`overflow-anchor: none`)
  because native anchoring keys on recycled DOM nodes; the coordinator keys on stable row keys instead.
- **Measurement is a batch** carrying `QuerySnapshotId` + layout generation, keyed by stable row key
  (never DOM node, never bare index).
- **Pixel geometry lives only in `core/sparse`.** Data Hub owns persistent logical row identity; core
  owns estimates, measured corrections, and all cumulative offsets.

## 4. Measurement contract (W02)

`packages/core/src/sparse/measurement.ts`:

```ts
RowMeasurement   { rowKey: string; heightPx: number; kind?: 'option' | 'header' }
MeasurementBatch { snapshotId: string; layoutGeneration: number; revision: number;
                   measurements: RowMeasurement[] }
MeasurementApplyResult { applied: number; rejected: number; reason?: string }
GeometryController {
  reset(config): void
  invalidate(): void                         // bump layout generation
  reportMeasurements(batch): MeasurementApplyResult
  measure(rowIndex: number, heightPx: number): void   // internal fast path
}
isValidHeight(px): boolean                   // finite, > 0, within sane bounds
sanitizeMeasurements(rows): RowMeasurement[] // drops invalid heights/keys
```

Ten documented requirements are enforced (valid positive heights only; key-stable identity; batch
stamped with snapshot+generation; stale generation rejected wholesale; no dense row materialization;
monotonic revision; dispose safety; SSR-safe; no DOM access; deterministic apply order).

## 5. Height-index design (W03)

`SparseMeasuredGeometry` (`measured-geometry.ts`) implements **both** `GeometryController` and
`GeometryIndex`:

- Separate **baseline estimates** per row class: `estimatedHeaderHeight`, `estimatedOptionHeight`.
- `offset(i) = Σ_{p<i} est(class(p)) + Σ_{p<i, measured}(measured − est(class(p)))`, computed via a
  **Fenwick tree of per-ordinal deltas** (not a dense row array). O(log k) update/query.
- **O(log n)** inverse `rowAtOffset` via Fenwick descent.
- `reset` / `invalidate` / `reportMeasurements` / `measure` / `dispose`. Stale batches (generation
  mismatch) are rejected without mutating state.
- The known `FenwickTree.resize()` defect (ADR-010) is neither fixed nor relied upon — any row-count
  change does a fresh rebuild.

## 6. Anchor correctness (W04 + W06 evidence)

`ScrollAnchorCoordinator` (`scroll-anchor.ts`):

- Captures an anchor as **stable row key + snapshot + displacement within the row**.
- `capture` / `reconcile` / `revealTarget` / `clear`.
- Reconciliation rule: a measurement change **above** the anchor keeps the anchor's on-screen position
  fixed by applying the delta once; a change **below** is a no-op.
- Explicit fallbacks: `fallback-retain-offset` and `fallback-nearest` when the anchor row is no longer in
  the window (e.g. snapshot change).

Correctness is demonstrated both synthetically (W04 spec, W06 GM suite) and in a **real browser** with
**real variable-height DOM** (W06 `w06-browser`): wrapped labels and padded header rows, Chromium
147.0.7727.15 — **6/6 scenarios pass, 0 console errors**, covering anchor stability across measurement
corrections and recycled nodes.

## 7. Real-browser measurement tests (W06)

- `packages/core/tests/p04-w06-gm-coverage.spec.ts` — consolidated GM-01..GM-16 (15 tests): includes
  GM-08 (50k flat), GM-09 (100k far-order), GM-10 (invalidate/generation guard), GM-14 (recycled DOM
  node), plus variable-height anchoring and snapshot-change fallbacks.
- `docs/v2/p04/evidence/w06-browser/` — real DOM variable-height harness (Chromium 147.0.7727.15):
  GM-01/02, GM-03, GM-05/06, GM-07, GM-12, GM-16 → **6/6 pass, consoleErrors=0**.

## 8. Performance (W07 + W00 addendum)

### W07 geometry benchmarks (Node v24.13.1, `docs/v2/p04/evidence/w07-geometry/`)

```
size   | init(ms) | update p50/p95(ms) | offset p50/p95(µs) | inverse p50/p95(µs) | anchor p50/p95(µs) | totalHeight | heap(MB)
5000   | 0.594    | 0.004 / 0.035      | 0.24 / 0.491       | 0.602 / 0.691       | 0.591 / 0.671      | 179,169     | 6.372
50000  | 6.088    | 0.013 / 0.023      | 0.451 / 1.032      | 1.412 / 5.329       | 1.443 / 1.803      | 1,619,536   | 15.219
100000 | 11.305   | 0.013 / 0.019      | 0.470 / 1.172      | 5.460 / 6.803       | 1.052 / 1.503      | 3,219,536   | 26.112
```

- Offset lookup is sub-µs at all sizes (O(log k)); inverse lookups scale gently to ~5.5 µs p50 at 100k.
- Per-update p95 < 35 µs; heap grows ~6 / 15 / 26 MB — consistent with the sparse correction structure,
  **no dense row array**.

### W00 nav-build addendum (Chromium 147.0.7727.15, `docs/v2/p04/evidence/w00-performance/`)

Honest, load-bearing finding: the **P04-S2 synchronous projection build is NOT a Long Task** on this
hardware at the tested sizes (≤ 21.3 ms at 100k; `longTasks: none`). Warm deep-seek is p50 0.6 ms /
p95 ≤ 1.2 ms; projection ≈ 13 B/row. The off-thread (Worker) build is therefore a **robustness
safeguard** for larger/lower-end targets, not a fix for an observed main-thread stall. Worker build
transfers the projection structurally (100k → 11.7 MB transferred) and keeps the main thread idle; the
cooperative-main fallback yields generously but is slower in wall-clock (833.6 ms at 100k) as expected.

Details and full table: `docs/v2/p04/P04-S2-PERFORMANCE-ADDENDUM.md`.

## 9. P04-S2 gap closure

P04-S2 delivered a real data-hub sparse provider with fixed-height assumptions and a scalar/placeholder
`measure`. P04-S3 closes those gaps:

- **Variable height:** `SparseMeasuredGeometry` replaces the fixed estimate with per-class baselines plus
  measured corrections (no dense array).
- **Batch measurement crossing the DOM boundary:** W02 contract + W05 `ResizeObserverMeasurementAdapter`
  (observes only mounted rows, unobserves on recycle, coalesces once/frame, stamps generation so a
  mid-flight invalidation is rejected as stale).
- **Single scroll authority:** W04 coordinator + ADR-011 remove the historical "record intent, DOM sets
  scrollTop, everyone corrects" ambiguity.
- **Off-thread nav build:** W00 moves projection build off the main thread (Worker path with
  cooperative-main fallback) — see §8 for the honest size of the benefit.

## 10. Legacy compatibility

- **Sparse path remains opt-in.** No default-mode activation; core legacy virtualizer untouched.
- **P04-S1 frozen `NavigationIndex` contract unchanged.**
- **`GeometryIndex` is extended, not broken:** scalar `measure(rowIndex, heightPx)` is retained as the
  internal fast path; the public batch input (`reportMeasurements`) is additive.
- **Data Hub remains zero-`@smilodon/*` runtime dependency** and DOM-free (ADR-011 §2.1).
- `FenwickTree.resize()` is neither fixed nor relied upon (ADR-010 stands).

## 11. Known limitations / deviations (honest)

1. **Sync nav build is not a Long Task** at ≤100k on this hardware. The off-thread build is a safeguard,
   not a correction of an observed stall. Lower-end devices / larger datasets may differ and are not yet
   measured.
2. **Docs-fixture typecheck noise.** `tsc --noEmit` reports errors in `docs/v2/p04/evidence/**` fixtures
   (bundled by esbuild at run time, not part of the TS program's intended surface). Baseline had 18 such
   errors; P04-S3 adds 14 more of the identical benign pattern (new W00/W06 fixtures). **No package
   source errors were introduced.**
3. **Pre-existing `transport.spec.ts` nit.** `packages/data-hub/tests/transport.spec.ts(382,32)` —
   `Property 'init' does not exist on type 'WorkerRequest'`. This is **pre-existing at baseline `8801249`**
   (identical line), the test passes at runtime (23/23), and was not introduced by P04-S3.
4. **Vitest "Errors 1" summary artifact.** The core suite's summary shows `Errors 1` on some runs, caused
   by the pre-existing `memory-lifecycle.spec.ts` test that *intentionally* throws `Error('boom')` inside
   `expect(() => pool.acquire(...))` to verify pool rollback. All tests pass; the artifact is a known
   Vitest pool-reporting quirk, not a failure.

## 12. Recommended P04-S4 scope

- **Wire W02–W05 into the opt-in sparse controller end to end** (install `SparseMeasuredGeometry` +
  `ScrollAnchorCoordinator` + `ResizeObserverMeasurementAdapter`; set `overflow-anchor: none` on the
  managed container when coordinator anchoring is active) and measure first-paint + measurement
  correction cost in a real browser at 10k/50k.
- **Lower-end / larger-dataset off-thread validation** (confirm the W00 safeguard matters where the sync
  build would exceed a Long Task).
- **Prevent scroll-anchoring regressions** with a browser scenario matrix (Home/End, selected reveal,
  snapshot change, recycled nodes) on Chromium + Firefox + WebKit.
- **Optional:** clean up the `transport.spec.ts` `init` type nit and separate docs-fixture tsconfig so
  `tsc --noEmit` reports zero evidence noise.

---

## W08 regression gate — results

| Gate | Command / evidence | Result |
| --- | --- | --- |
| Core unit | `vitest --config packages/core/vitest.config.ts` | **1640 passed**, 1 expected fail, 1 skipped (114 files); `Errors 1` = benign artifact (§11.4) |
| Selected-first + grouped | `evidence/sparse-browser` (Chromium 147.0.7727.15) | **6/6 passed**, consoleErrors=0 |
| Data-loading config | `vitest --config packages/core/vitest.data-loading.config.ts` | **48 passed** (3 files) |
| Contracts (react/solid/vue/svelte/vanilla/parity/busy) | `vitest --config tests/contracts/vitest.config.ts` | **73 passed**, 6 skipped (7 files) |
| Sparse unit + real browser | `evidence/w06-browser` (Chromium 147.0.7727.15) | **6/6 passed**, consoleErrors=0 |
| P04-S2 real-provider nav | `evidence/datahub-provider` (Chromium 147.0.7727.15) | **12/12 passed**, consoleErrors=0 |
| Data-hub storage/security/nav | `vitest --config packages/data-hub/vitest.config.ts` | **166 passed** (15 files) |
| Core SSR import-safety | `vitest --config packages/core/vitest.ssr.config.ts` | **10 passed** |
| Strict TypeScript | `tsc --noEmit` | Package sources: **0 new errors**; 1 pre-existing (§11.3); docs-fixture noise only (§11.2) |
| Lint | `eslint` on all changed `packages/` source | **exit 0** (clean) |
| Full workspace build | `npm run build` | **exit 0** (12 workspaces; vite production build succeeded; `coreBundle.ts` regenerated then reverted) |

**Gate verdict: GREEN.** No package-source regressions; all real-browser evidence reproduces; tree at
`76a2d96` is clean of unintentional changes (evidence `result.txt` timestamps restored to committed form).

---

Generated with [Continue](https://continue.dev)

Co-Authored-By: Continue <noreply@continue.dev>
