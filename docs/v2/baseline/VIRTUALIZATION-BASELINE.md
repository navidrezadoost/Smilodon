# P00 — Virtualization & Geometry Baseline

**Baseline SHA:** `9c43739` · **Captured:** 2026-12-06 · **Scope:** audit of the existing
virtualization/geometry path (no production change). Maps the v2 viewport risks in the
architecture spec onto concrete v1 code.

## 1. Current public virtualization behavior

- **Public config flag:** `virtualize?: boolean` in `packages/core/src/config/global-config.ts:341`,
  default `true` (`:460`). v2 must **not** change this default (P07 DoD / L14).
- **Guarded seam:** the enhanced select owns `_guardedVirtualizer` and
  `_guardedVirtualWindow` (tests reach them via private access in
  `selected-options-virtualization.spec.ts`, `enhanced-select-virtualization-integration.spec.ts`).
  It is exercised in private/guarded tests, **not** a public certification by itself
  (charter P00-W04).
- **Fenwick prefix index:** `utils/fenwick-tree.ts` backs `Virtualizer.cumulativeOffset`
  and `computeWindow` (`utils/virtualizer.ts`).

## 2. Render plan is dense (main-thread) today

`buildLegacyRenderPlan()` (`components/enhanced/render-planning.ts`) constructs, for the
**entire** filtered set, all of:

- `filteredIndices: number[]`
- `filteredKeys: SelectKey[]`
- `displayIndexByKey: Map<SelectKey, number>`
- `sourceIndexByKey: Map<SelectKey, number>`
- `groupedPresentation: Array<{group, groupIndex, orderedKeys}>`

`buildVirtualRenderPlan()` windows only `intendedRenderKeys`/`filteredIndices` but keeps
the full `filteredKeys` and copies both maps. So even in "virtual-window" mode the full
key array and maps remain on the main thread.

**v2 implication (C10 / spec §10 risk 1):** the viewport mode cannot populate these dense
structures from 100k records on the main thread. It requires a parallel sparse/row-aware
plan with per-window `VirtualRow` (`OptionRow | GroupHeaderRow`), `totalRows` (headers +
options) distinct from `totalOptions`, and `getRowWindow`/`locateKey` semantics. This is a
**target of P04/P07**, not something P00 changes.

## 3. Height geometry

`Virtualizer` (`utils/virtualizer.ts`):

- `measuredHeights: Map<index, height>` (sparse — only measured rows).
- Primary backing array: `FenwickTree` of `Float64Array(size + 1)`.
  At 100k sparse Fenwick the primary array is ~800 KB; measured-height map and render
  state add more (spec §5.4). v2 must evaluate fixed vs sparse-delta Fenwick vs segmented
  tree (ADR-010 / OD-03).
- `createFenwickTree(size)` populates every index with `estimatedItemHeight` at init
  (`for i in [0,size): tree.add(i, estimatedItemHeight)`), then overlays measured heights.
  Initial construction is therefore O(n log n) per list build.

## 4. Fenwick resize — focused observation (finding)

**Observation (no fix applied).** `FenwickTree.resize(newSize)` copies the 1-indexed
backing cells verbatim into a larger `Float64Array` without recomputing aggregate cells.
If the tree grew **after** point updates, an aggregate cell that must cover a newly added
index can retain a stale partial sum, so a later `add()` into the grown region is not
reflected in `sum()`.

- Reproduced by `packages/core/tests/p00-fenwick-resize.spec.ts`:
  build size 3 with `[10,20,30]`, `resize(5)`, `add(3,40)` → `sum(3)` reads **130**
  (expected logical **190**).
- Shrink and grow-without-prior-updates cases are correct (spec passes those).

**Disposition in the committed baseline (expected-failure, not a green assertion).**
The grow-after-update reproduction is asserted with Vitest **`it.fails`**. This keeps
CI green today (4 pass / 1 expected-fail / 0 failed) while leaving the reproduction
executable. When `resize()` is eventually repaired, that case will start to fail — the
intended signal to convert it to a plain `it` asserting `190`. The defect is **not**
asserted as a passing expectation, **not** silently skipped, and **not** repaired in
production code during P00.

**Production impact: NONE observed.** `Virtualizer.setItemsLength()`
(`virtualizer.ts:329-353`) does **not** call `resize()`; it discards and rebuilds via
`createFenwickTree(newLength)` (line 352 → 381). A repo-wide search for `.resize(`
across all package `src` trees returns **zero** production call-sites; the only caller is
`p00-fenwick-resize.spec.ts`. Therefore the Select's current virtualizer is not exposed to
this bug. Per the P00 directive, this is reported as a **standalone method limitation**,
with an executed expected-failure test, and **not** patched in P00.

**Required decision — ADR-010 (P01 WS4).** Before any v2 code relies on `FenwickTree`
resize (e.g. an incremental height index), ADR-010 must choose one of: repair `resize()`
(recompute aggregates on grow), or mark it `@internal`/unsupported and forbid reliance;
alongside the broader reuse/repair/extend/replace decision for Fenwick vs segmented/
fixed-height geometry.

## 5. Existing test coverage of geometry

| Concern | Test(s) |
|---|---|
| Large-N window/offset math | `packages/core/tests/stress.spec.ts` (1M items, `cumulativeOffset(50000) === 2_000_000`) |
| Window/render/spacers | `enhanced-select-virtualization-integration.spec.ts` (spacer heights from prefix offsets), `selected-options-virtualization.spec.ts` (10k options, selection at 0/5000/9999) |
| Scroll-to-index/key | `virtualizer.spec.ts`, `w1-r5c-guarded-virtualization.spec.ts` |
| End key & grouping in browser | E2E `selected-options-virtualization.spec.ts`, `selected-options-keyboard-order.spec.ts` (Chromium+Firefox) |
| **Fenwick.resize** | **was untested** → now `p00-fenwick-resize.spec.ts` |

## 6. `FenwickTree` API summary

`constructor(size)`, `add(i, delta)`, `sum(i)`, `rangeSum(l, r)`, `update(i, old, new)`,
`lowerBound(target)`, `reset()`, `resize(newSize)` *(see §4)*, `getSize()`,
`exportState()`, `fromState()`. `lowerBound` is O(log n) via the standard Fenwick
binary-lifting search and is the basis of `indexAtOffset`.

## 7. Worker alternative exists but is not the v2 target

`utils/worker-manager.ts` offloads transform/search/filter into a `Blob`-URL worker that
uses `new Function` for user predicates/comparators/transformers (lines 78-79, 136-311).
This is exactly the pattern the Data Hub worker must **avoid** (CSP-safe, no
`unsafe-eval`, no Blob-generated code, module worker). Recorded for P02/P03 cross-check,
not changed.
