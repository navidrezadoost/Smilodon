# P00 — Public Contract Ledger (frozen observable behavior)

**Baseline SHA:** `9c437394886f6b9b6a6a8eb38b80aadc5c2ad23d0b` · **Captured:** 2026-12-06

This ledger freezes the *observable* v1 behaviors that v2 must not regress
(INV-02). Each row names the owning source path, the default, and at least one live
executable test. Test suite results in this baseline are all green (see
`TEST-BASELINE.md`); no row is an untested assertion unless explicitly marked.

## Core selection / option identity

| # | Contract | Owner (source) | Default | Live test evidence |
|---|---|---|---|---|
| L01 | Custom element registration (`enhanced-select`, `select-option`) | `packages/core/src/components/select-option.ts:648`, `enhanced-select.ts` | registered on import | `w1-p1-4-t3-api-event-lifecycle.spec.ts` |
| L02 | Public `select-option` event | `packages/core/src/components/enhanced-select.ts` | emitted on selection | `w1-p1-4-t3-api-event-lifecycle.spec.ts`, `enhanced-select-virtualization-integration.spec.ts` |
| L03 | Selection identity is key-based (not label/ordinal) | `engine/contracts.ts`, registry | key identity | `w1-p1-2-t2r-identity-evidence.spec.ts` |
| L04 | Active key / `aria-activedescendant` | `components/enhanced/interactive-event-binding.ts`, `web-accessibility-effects.spec.ts` | owned mounted target | `web-accessibility-effects.spec.ts`, `w1-r4a-keyboard-contracts.spec.ts`, E2E `accessibility-focus.spec.ts` |

## Selected-options projection (selected-first)

| # | Contract | Owner (source) | Default | Live test evidence |
|---|---|---|---|---|
| L05 | Selected-first is a **presentation-only** stable partition; never reorders caller array/selection/group membership | `utils/selected-options-projection.ts`, `components/enhanced/render-planning.ts` | `placement: 'original'` (default order retained) | `selected-options-projection.spec.ts`, `w1-r5a-render-planning.spec.ts` |
| L06 | Grouped: promote selected **only within original group**; group order/identity stable; headers structural & nonselectable | `buildGroupedSource()` in `render-planning.ts`, `projectSelectedOptionGroups()` | per-group promotion when enabled | `w1-r5a-render-planning.spec.ts`, E2E `selected-options-grouped-order.spec.ts` |
| L07 | **Open-time snapshot**: policy + selected membership + `scrollToSelected` captured at open; changes while open do not reorder that opening; next open re-snapshots | `enhanced-select.ts:2786`, `:3305`, `docs/architecture/SELECTED-OPTIONS-PROJECTION.md` | snapshot on open | E2E `selected-options-keyboard-order.spec.ts`, `selected-target-order.spec.ts` |
| L08 | `scrollToSelected.onOpen` policies `preserve` / `reveal` / `align` (Issue #116) | `components/enhanced/open-selected-scroll.ts` | — | `w1-r11a-open-selected-scroll.spec.ts`, E2E `selected-options-open-scroll-policies.spec.ts` |
| L09 | Selected-key target resolution independent of index | `utils/selected-target-resolver.ts`, `components/enhanced/selected-value-resolver.ts` | — | `selected-target-resolver.spec.ts`, `w1-r6c-selected-value-resolver.spec.ts`, `selected-target-rendering.spec.ts` |

## Data loading (acknowledged path — must remain untouched)

| # | Contract | Owner (source) | Default | Live test evidence |
|---|---|---|---|---|
| L10 | `onSearch`/`onLoadMore` public config | `data-loading/public-types.ts:33-34`, `public-config.ts` | — | `phase-2f-public-facade.spec.ts`, `phase-2e-acknowledged-data-loading.spec.ts`, `data-loading/public-config.spec.ts` |
| L11 | Acknowledged `completeDataRequest` (cumulative completion) | `components/enhanced/acknowledged-request-controller.ts`, `acknowledged-snapshot-projector.ts`, `data-loading/request-coordinator.ts` | — | `w1-r6a-request-controller.spec.ts`, `w1-r6b-snapshot-projector.spec.ts`, `data-loading/request-coordinator.spec.ts` |
| L12 | Cancellation / stale-response guard | `data-loading/request-coordinator.ts`, `presentation-refresh.ts` | stale results dropped | `w1-p1-5-t3-lifecycle-stale-async-guard.spec.ts`, E2E `w1-p1-6-presentation-refresh.spec.ts` |
| L13 | Min-search-characters behavior | `data-loading/public-config.ts` | per config | `data-loading/min-search-characters.spec.ts` |

## Virtualization (legacy public behavior)

| # | Contract | Owner (source) | Default | Live test evidence |
|---|---|---|---|---|
| L14 | Public `virtualize` config option | `config/global-config.ts:341`, default `true` at `:460` | **`true`** | `virtualizer.spec.ts`, `stress.spec.ts`, `virtualization-contract.spec.ts` |
| L15 | Legacy render plan is **dense** (`filteredKeys`, `filteredIndices`, `displayIndexByKey`, `sourceIndexByKey` all materialized) | `components/enhanced/render-planning.ts` | `mode: 'legacy-full'` | `w1-r5a-render-planning.spec.ts` |
| L16 | Guarded virtualizer (`_guardedVirtualizer`), `scrollToIndex`, `scrollToKey` | `components/enhanced/guarded-virtualization.ts`, `utils/virtualizer.ts` | guarded/private seam | `w1-r5c-guarded-virtualization.spec.ts`, `selected-options-virtualization.spec.ts`, `enhanced-select-virtualization-integration.spec.ts` |
| L17 | Fenwick prefix index for variable heights | `utils/fenwick-tree.ts`, `utils/virtualizer.ts` | — | `stress.spec.ts` (1M items), P00 `p00-fenwick-resize.spec.ts` |
| L18 | `Virtualizer.setItemsLength` **rebuilds** the Fenwick tree (does not call `resize`) | `utils/virtualizer.ts:329-353,381` | — | `virtualizer.spec.ts` (see VIRTUALIZATION-BASELINE) |

## Framework adapters

| # | Contract | Owner (source) | Live test evidence |
|---|---|---|---|
| L19 | React controlled state, fresh prop identities, cancellation | `packages/react/src/**` | `tests/contracts/react.contract.spec.ts` (50), `react-busy-bucket.contract.spec.ts` |
| L20 | Vue/Svelte/Solid/Vanilla parity | `packages/{vue,svelte,solid,vanilla}/src/**` | `tests/contracts/{vue,svelte,solid,vanilla}.contract.spec.ts` |
| L21 | Adapter selected-options parity across frameworks | shared | `tests/contracts/selected-options-adapter-parity.contract.spec.ts`, E2E `selected-options-adapter-{lifecycle,parity}.spec.ts` |
| L22 | SSR import safety (no DOM access at module import) | `packages/core/src/index.ts` + adapters | `packages/core/tests/w1-p1-6-t3-ssr-import-safety.spec.ts` (isolated project) |
| L23 | React Native: type/WebView bridge only, **native runtime NOT qualified** | `packages/react-native/src/**` | `scripts/test-react-native-native-types.mjs` (type-level), `docs/architecture/REACT-NATIVE-*` |

## v2 seam candidate (NOT implemented — target of P04)

| # | Contract | Status |
|---|---|---|
| L24 | Opt-in `ViewportDataSource` bridging to a sparse/row-aware render path | Proposed (C01/C10). Legacy L15 dense path must remain the default for `virtualize: true`. |
| L25 | Data Hub must be an **optional** package; Core must not import it | Invariant INV-01/INV-11; enforced by dependency test in P01. |

## Cross-cutting v1 facts that constrain v2

- **Dense main-thread structures exist today** (L15): v2's viewport mode cannot fill
  `filteredKeys`/`displayIndexByKey` from 100k objects on the main thread; it needs the
  parallel sparse path (spec §10 risk 1, C10).
- **`WorkerManager` (`utils/worker-manager.ts`) uses `Blob` + `new Function`** (lines
  78-79, 136-174, 266-311). This produces the `eval` warning in the build. The v2
  Data Hub worker must NOT use this pattern (CSP-safe module worker; §8). This is **not**
  a v1 defect to fix in P00.
- **`FenwickTree.resize()` has a latent correctness bug** when growing after point
  updates (see VIRTUALIZATION-BASELINE §4), but production code does not call it.
