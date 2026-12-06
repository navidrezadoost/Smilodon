# P04-S1 — Additive Sparse Viewport Foundation — Delivery Report

**Workstream:** P04-S1 (V2-GATE-007 `P04_S1_GO`)
**Branch / worktree:** `v2/p00-baseline` in `/tmp/smilodon-p00`
**Base commit:** `7cbca82` (P03 gate closure + Core rendering dependency audit)
**Date:** 2026-12-06
**Status:** `IMPLEMENTED` + focused `INTEGRATION_QUALIFIED` (Chromium). **RATIFIED — `V2-GATE-008`**
(`SPARSE_VIEWPORT_FOUNDATION_INTEGRATION_ACCEPTED`; see `docs/v2/p03/GATE-DECISION-RECORD.md` §I).
Nothing pushed/merged/published/version-bumped.

> Claim discipline: this report distinguishes **IMPLEMENTED** (code + unit proof), **INTEGRATION_QUALIFIED**
> (real-browser qualification in a tested scope), and **RELEASE_QUALIFIED** (multi-engine, cross-browser,
> packaging-isolated). P04-S1 reaches IMPLEMENTED and a narrow INTEGRATION_QUALIFIED scope only. Engineers
> propose; the Technical Lead ratifies.

---

## 1. Scope delivered

The directive's ten steps map to concrete artefacts:

| Step | Deliverable | File(s) |
| ---- | ----------- | ------- |
| 1 | Close P03 gate | `docs/v2/p03/GATE-DECISION-RECORD.md` §H (committed in `7cbca82`) |
| 2 | Audit Core rendering dependencies | `docs/v2/p04/AUDIT-DEPENDENCY-MAP.md` (committed in `7cbca82`) |
| 3 | `ViewportDataSource` contract | `src/sparse/viewport-data-source.ts` |
| 4 | Deterministic mock provider | `src/sparse/testing/mock-viewport-data-source.ts` |
| 5 | Opt-in sparse viewport controller | `src/sparse/sparse-viewport-controller.ts` |
| 6 | Deep random-access navigation | `src/sparse/sparse-navigation.ts` |
| 7 | Selected-first + grouped presentation | mock provider + tests |
| 8 | Viewport geometry strategies | `src/sparse/geometry.ts` |
| 9 | Focused qualification | §6–§8 below + `docs/v2/p04/evidence/sparse-browser/` |
| 10 | This report | `docs/v2/p04/P04-S1-REPORT.md` |

### Changed-file inventory

```
packages/core/package.json                              # exports["@smilodon/core/sparse"]
packages/core/rollup.config.js                          # +2 inputs: dist/sparse.js (ESM), dist/sparse.cjs (CJS)
packages/core/tsconfig.build.json                       # exclude src/sparse/testing from shipped types
packages/core/src/sparse/index.ts                       # public subpath entry (no mock)
packages/core/src/sparse/viewport-data-source.ts        # contract + errors + pure helpers
packages/core/src/sparse/sparse-viewport-controller.ts  # candidate controller
packages/core/src/sparse/sparse-navigation.ts           # SparseNavigator
packages/core/src/sparse/geometry.ts                    # Fixed / Fenwick / SparseHeight
packages/core/src/sparse/testing/mock-viewport-data-source.ts  # test-only mock (NOT exported)
packages/core/tests/p04-sparse-contract.spec.ts         # 17 tests
packages/core/tests/p04-sparse-viewport.spec.ts         # 29 tests
docs/v2/p04/evidence/sparse-browser/{entry.ts,run.mjs,result.txt}  # real-browser smoke
```

**The legacy `@smilodon/core` entry is untouched.** `src/index.ts` and
`src/components/enhanced-select.ts` are byte-identical to base `9c43739` (verified), and the published
main bundles `dist/index.js` / `dist/index.cjs` are **byte-identical** to the pre-P04 build
(§5). The sparse path is reachable only via an explicit `@smilodon/core/sparse` import.

---

## 2. Candidate API

```ts
// @smilodon/core/sparse  (dependency-free; providers are injected)

// --- contract ---
interface ViewportDataSource {
  openQuery(opts?): Promise<QuerySnapshot>;
  getCounts(snapshot, signal?): Promise<ViewportCounts>;
  getRows(snapshot, range: RowRange, signal?): Promise<RowWindow>;
  locateOption(snapshot, optionKey, signal?): Promise<OptionLocation>;
  navigationIndex?(snapshot): NavigationIndex;   // optional capability
  release(snapshot): void;
}

interface NavigationIndex {
  firstSelectable(signal?): Promise<number | null>;    // logical row index
  lastSelectable(signal?): Promise<number | null>;     // "End" target, final visual order
  nextSelectable(optionIndex, signal?): Promise<number | null>;
  previousSelectable(optionIndex, signal?): Promise<number | null>;
}

// errors: StaleSnapshotError, AccessDeniedError, ViewportAbortedError,
//         InvalidRangeError, WindowLengthError
// helpers: clampRowRange, assertWindowLength, throwIfAborted, MAX_WINDOW_LIMIT

// --- controller ---
class SparseViewportController {
  attachSnapshot(snapshot, revision, logicalRowCount): void;
  totalHeight(): number;                 // scrollbar height from logical count, no rows
  rowAtOffset(scrollTop): number;
  offsetOfRow(rowIndex): number;
  seekToOffset(scrollTop): Promise<MaterializedWindow | null>;
  seekToRow(rowIndex): Promise<MaterializedWindow | null>;
  setSelectedKeys(keys): void;
  isSelected(key): boolean;
  selectedRowsInWindow(): ViewportRow[];
  captureAnchor(): ScrollAnchor | null;
  anchorTargetOffset(): number | null;
  disconnect(): void;                    // releases snapshot, idempotent
}

// --- navigation ---
class SparseNavigator {                  // throws NavigationUnavailableError if no navigationIndex
  firstRow(); lastRow(); nextRow(optionIndex); previousRow(optionIndex): Promise<RowTarget | null>;
}

// --- geometry (injected) ---
class FixedHeightGeometry implements GeometryIndex {}
class FenwickGeometry   implements GeometryIndex {}
class SparseHeightGeometry implements GeometryIndex {}
```

`SelectKey` from the engine contracts is preserved end-to-end; `ViewportRow.optionKey: SelectKey | null`.
No `@smilodon/data-hub` runtime dependency: the sparse bundle imports nothing external (§5).

---

## 3. Ownership / dependency map

Source: `docs/v2/p04/AUDIT-DEPENDENCY-MAP.md`. Load-bearing findings that shaped the design:

- The legacy render path materialises **all** of `filteredKeys` / `displayIndexByKey` / `sourceIndexByKey`
  in `buildLegacyRenderPlan` — O(N) on every rebuild.
- `createVisualNavigationModel` builds all-key maps (O(N)).
- **`_getSelectableOptionIndices()` flat-maps the entire `filteredKeys`** — O(N) navigation enumeration.
  This is the Step-6 limitation the `NavigationIndex` capability is designed to *expose and avoid*
  rather than silently tolerate.

The sparse path never reproduces any of these full maps: it holds only the current window's rows and
delegates geometry to an injected `GeometryIndex`.

---

## 4. Guarantees proven (per controller contract)

| # | Guarantee | Where proven |
| - | --------- | ------------ |
| 1 | Geometry/scrollbar sized from logical count (no key array) | viewport spec ×2; SB-01 (real `scrollHeight`) |
| 2 | Only window + bounded overscan materialised | viewport spec; SB-01/02/03; §7 trace |
| 3 | Stable option keys independent of row position | viewport spec; SB-02/03 |
| 4 | Group headers distinguished from selectable options | viewport spec; SB-06 |
| 5 | Selection identity independent of mounted DOM | viewport spec |
| 6 | Async windows generation-validated | viewport spec |
| 7 | Old windows never overwrite newer scope | viewport spec (deterministic gate) |
| 8 | Scroll anchors preserved across compatible updates | controller API + unit |
| 9 | Snapshots + in-flight work released on `disconnect()` | viewport spec |

---

## 5. Compatibility assessment

- **`SelectKey` preserved** — `ViewportRow.optionKey` is a `SelectKey`; the controller's
  `selectedKeys: Set<SelectKey>` uses the same identity as the legacy engine.
- **Main bundle unchanged** — after a full `npm run build`, `dist/index.js` and `dist/index.cjs`
  md5 are **identical** to the pre-P04 build:
  - `dist/index.js`  `0b38d40cd5a062e82192faa46d08d25c`
  - `dist/index.cjs` `783c535183656d3b5ba03d909dbabc53`
- **No default activation** — `grep sparse` across `src/**` outside `src/sparse/` returns nothing;
  `src/index.ts` contains zero `sparse` references; `enhanced-select.ts` unchanged vs base.
- **Opt-in only** — importing `@smilodon/core/sparse` is the only way to reach the path.
- **Dependency-free sparse bundle** — `dist/sparse.js` has no `@smilodon/*` / `data-hub` / `EnhancedSelect` /
  `indexedDB` references (grep count 0).
- **No published mock** — `src/sparse/testing` is excluded from `tsconfig.build.json`, so no mock
  `.d.ts`/`.js` ships; the public `src/sparse/index.d.ts` re-exports no mock; the bundled `sparse.js`
  contains zero mock code (tree-shaken).

---

## 6. Unit test results

All commands run with `NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1`.

| Suite | Command | Result |
| ----- | ------- | ------ |
| Sparse contract + viewport | `npx vitest run packages/core/tests/p04-sparse-{contract,viewport}.spec.ts --config packages/core/vitest.config.ts` | **46/46 pass** (17 + 29) |
| Full Core (jsdom) | `npx vitest run packages/core/tests --config packages/core/vitest.config.ts` | **1595 pass, 1 expected fail, 1 skipped** (109 files) |
| Data-loading | `npx vitest run --config packages/core/vitest.data-loading.config.ts` | **48/48 pass** |
| SSR / Node | `npx vitest run --config packages/core/vitest.ssr.config.ts` | **10/10 pass** |
| Typecheck | `npm run typecheck` (test + src + build) | **clean (exit 0)** |

The single **expected fail** is the pre-existing `FenwickTree.resize()` defect (`it.fails`, ADR-010),
conserved untouched. The 1 skip is a pre-existing environment skip. **No legacy test changed behaviour.**

### Step 8 finding — Fenwick exact-boundary semantics

`FenwickTree.lowerBound(target)` returns the **preceding** row when `target` lands exactly on a row
boundary. The legacy `Virtualizer.indexAtOffset` compensates with a forward-advance loop
(`while (index < len-1 && cumulativeOffset(index+1) <= target) index++`). `FenwickGeometry.rowAtOffset`
now applies the same correction so offset→row returns the row whose start offset ≤ target. Fixed and
Sparse geometry do not need it. This is a genuine Step-8 correctness result, not a controller defect;
it is documented in `geometry.ts` and covered by the variable-height + deep-seek tests.

---

## 7. Measured bounds (informational, 100,000 logical options)

Cold deep-seek trace (5 seeks: rows 0 → 50,000 → 1,000 → 80,000 → 99,999):

```
seeks=5  getRows=5  maxWindow=18  totalMaterialized=77  maxMaterialized=18  logicalRows=100000  wallMs≈0.45
```

- **maxWindow = 18** = 10 visible (320px ÷ 32px) + overscan 4 above + 4 below.
- **totalMaterialized = 77** across five far-apart seeks — versus 100,000 for a full materialise (≈1300×).
- **No page walk**: each seek is exactly one bounded `getRows`, independent of distance from the prior
  window. DOM row count is bounded by the window, not N, in real-browser scenarios (SB-02/SB-03).

---

## 8. Real-browser qualification (Chromium)

Harness: `docs/v2/p04/evidence/sparse-browser/` — esbuild-bundles the **real source** controller + mock
into one hermetic browser ESM, served on a blank host page, driven by Playwright Chromium using a real
scroll container whose `scrollHeight` is produced by the controller geometry.

```
node docs/v2/p04/evidence/sparse-browser/run.mjs
# result.txt: Chromium 147.0.7727.15 — 6/6 passed; consoleErrors=0
```

| ID | Scenario | Result |
| -- | -------- | ------ |
| SB-01 | scrollHeight from geometry, 100k rows, sizing materialises ≤18 rows | PASS |
| SB-02 | real deep scroll to 50% and 99% lands correct window; bounded | PASS |
| SB-03 | 5 far-apart seeks = 5 bounded reads, no page walk | PASS |
| SB-04 | first/last selectable skip disabled edges (head 3 / tail 2) | PASS |
| SB-05 | fixed / fenwick / sparse geometry round-trip deep rows | PASS |
| SB-06 | grouped selected-first: structural headers, in-group promotion | PASS |

**Scope:** Chromium only. Firefox and WebKit were not exercised; this is **not** RELEASE_QUALIFIED.

---

## 9. Outstanding architectural questions

1. **Enumeration limitation.** Addressed at the contract level via the optional `NavigationIndex`
   capability: providers that can answer first/last/next/previous in sub-linear time declare it, and
   `SparseNavigator` **throws `NavigationUnavailableError`** rather than performing an unbounded scan
   when absent. Whether the eventual data-hub provider can implement `navigationIndex` without a
   full-mask index is a P04-S2 question, not settled here.
2. **Worker typed-array projections.** Not measured in P04-S1. The mock computes rows by index (no
   monolithic array) but does not emulate a worker-owned typed-array store; a real provider's memory
   profile is unmeasured.
3. **Fenwick boundary semantics.** Resolved internally for the sparse geometry, but the underlying
   `FenwickTree.lowerBound` contract (preceding-row-at-boundary) remains a sharp edge for future
   consumers; recommend documenting it on `lowerBound` in a follow-up (not in this slice).
4. **`measure()` policy.** The controller currently records measured option rows at the estimated height
   (a neutral measurement); true per-row measurement from the DOM is a rendering-layer concern deferred
   to binding integration.

---

## 10. Recommendation for P04-S2

**Ratified (`V2-GATE-008`):** P04-S1 is **IMPLEMENTED + INTEGRATION_QUALIFIED** (Chromium,
`@smilodon/core/sparse`) with the explicit caveats: single-engine, opt-in module, dependency-free,
main bundle byte-identical, no default activation (see `GATE-DECISION-RECORD.md` §I). Recommended
P04-S2 inputs:

1. Implement `NavigationIndex` for the real `@smilodon/data-hub` provider (IndexedDB-backed counts +
   a bounded eligibility index) and re-run SB-03/SB-04 against the real provider.
2. Decide `measure()` semantics and wire real row-height measurement at the rendering boundary.
3. Cross-engine qualification (Firefox/WebKit) before any RELEASE_QUALIFIED claim.
4. Keep the legacy `@smilodon/core` path frozen; sparse remains a parallel, opt-in entry.

---

## Reproduction

```bash
# from the v2 worktree root with NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1
cd packages/core && npm run typecheck && npm run build
# main bundles must stay byte-identical:
md5sum dist/index.js dist/index.cjs        # 0b38d40c...  / 783c5351...
# sparse bundles produced:
ls dist/sparse.js dist/sparse.cjs
cd ../..
npx vitest run packages/core/tests --config packages/core/vitest.config.ts
npx vitest run --config packages/core/vitest.data-loading.config.ts
npx vitest run --config packages/core/vitest.ssr.config.ts
node docs/v2/p04/evidence/sparse-browser/run.mjs
```
