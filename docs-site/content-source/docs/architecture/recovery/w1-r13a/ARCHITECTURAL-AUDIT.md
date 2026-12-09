# W1-R13A — Architectural Integrity & Compatibility Audit

**Directive:** W1-R13 · **Increment:** R13A (audit only; NO production behavior change)
**Baseline SHA (full):** `96ce472af6c07dcb9b783cfb0bdf311571390e0e`
**Branch:** `codex/w1-r13a-architecture-audit` · **Worktree:** `/tmp/smilodon-w1r13a`
**Core version:** 1.23.3 · **State:** LOCAL ONLY

This audit determines whether the recovery through W1-R12 is structurally sound and
behaviorally compatible. It does not modify production behavior. Evidence lives in
`evidence/`.

---

## A1 — Source provenance

See `evidence/00-provenance.txt`. Baseline full SHA `96ce472af6c07dcb9b783cfb0bdf311571390e0e`
(resolved from required parent `96ce472`). R12 chain `5064844 → 933c633 → c2896d1 →
a55d31e → b16c53f → 96ce472`. R12 manifest (29 entries) and physical archive
(88627 B, sidecar `75a742fe…`) present and intact. Historical comparison baseline
`bf1738746d1822897438a88ecd91fd3d67e1d222` available in isolated worktree
`/tmp/smilodon-w1r1-base`. Toolchain: node v24.13.1, npm 11.8.0. Worktree clean.

## A2 — Baseline reproduction

See `evidence/01-baseline-qualification.txt` and `evidence/00-{core,root}-tsc-ids.txt`.

| Check | Result |
|-------|--------|
| `ws:build:core` | exit 0 |
| `test:unit` (unit + discovery + data-loading) | exit 0 · 102 files / 1477 passed / 1 skipped · data-loading 48 |
| `test:contracts` | exit 0 · 7 files / 73 passed / 6 skipped (after 6-package build) |
| SSR (`vitest.ssr.config.ts`) | exit 0 · 2 files / 10 passed |
| engine (`vitest.engine.config.ts`) | exit 0 · 3 files / 122 passed |
| `lint` | exit 0 · 0 errors / 6 warnings |
| root `tsc --noEmit` | **exit 2 · 31 errors — FAILING WITH INHERITED DIAGNOSTICS** |
| core `tsc --noEmit` | **exit 2 · 53 errors — FAILING WITH INHERITED DIAGNOSTICS** |

The root/core TypeScript commands are **recorded as failing** (inherited), not as a
pass. Their diagnostic **identities** (file + message, line:col stripped) are byte-for-byte
identical to the frozen R12 baselines, so the candidate adds no new diagnostic. The
six-package build is an environment precondition for contracts (adapter resolution);
`react-native/src/generated/coreBundle.ts` was reverted after building.

## A3 — Responsibility-to-owner matrix

Sizes are current LOC. "Authority" = owner of the decision/state; "effect" = who
mutates DOM/resources; "lifetime" = who disposes.

| # | Responsibility | Authority (state/decision) | Effect executor | Resource lifetime | Public façade | Key deps |
|---|----------------|---------------------------|-----------------|-------------------|---------------|----------|
| 1 | Headless selection engine | `engine/select-machine.ts` (+`select-state`,`selection-policy`) | pure (returned effects) | n/a (pure) | via `SelectEngineBridge` | `engine/*` |
| 2 | ItemRegistry | `engine/item-registry.ts` (118) | — | per-instance registry | `setItems` | `engine/contracts` |
| 3 | Selection reconciliation/projection | engine + `selection-compatibility.ts` `SelectedRecordCache` (281) | engine dispatch | component | selection getters | engine |
| 4 | DataRequestCoordinator | `data-loading/request-coordinator.ts` (1269) | — | per-request controller | `startDataLoading`/`completeDataRequest` | data-loading types |
| 5 | Acknowledged snapshot projection | `enhanced/acknowledged-request-controller.ts` (867) + `acknowledged-snapshot-projector.ts` (380) | engine apply | `_acknowledged` | `getDataLoadingState` | engine, data-loading |
| 6 | Async selected-value resolution | `enhanced/selected-value-resolver.ts` (119) | `setSelectedValues` async | resolver | `setSelectedValues` | engine |
| 7 | Render planning | `enhanced/render-planning.ts` (190) | computes plan | per-render | internal | engine, config |
| 8 | RenderScheduler | `enhanced/render-scheduler.ts` (136) | schedules/waits | `_renderScheduler` | `waitForRenderCycle` | — |
| 9 | DOM / option realization | `enhanced/dom-realizer.ts` (117) + `option-realizer.ts` (159) | `EnhancedSelect.renderOptions` | component | — | types |
| 10 | Custom option realization | `enhanced/custom-option-realizer.ts` (262) | `_customOptions` | customOptions | — | renderers/contracts |
| 11 | Guarded virtualization | `enhanced/guarded-virtualization.ts` (513) (PRIVATE, default-off) | `_guarded` + `utils/virtualizer` | `_guarded` | NOT public | engine/virtualization |
| 12 | Popup presentation & accessibility | `platform/web/popup-presentation.ts` (176) + `platform/web/accessibility-effects.ts` (136) + `engine/accessibility.ts` (231) | `_popupPresentation` | component | open/close | engine |
| 13 | Popup geometry | `enhanced/popup-geometry.ts` (194) | `_popupGeometry` | `_popupGeometry` | `_syncDropdownPlacement` | DOM |
| 14 | Open-selected scroll orchestration | `enhanced/open-selected-scroll.ts` (233) | `_openSelectedScroll` | controller timers | internal | DOM |
| 15 | Keyboard & pointer execution | `enhanced/keyboard-intents.ts` (155) + `navigation-executor.ts` (101) + inline pointer handlers | `_navigationExecutor`; inline | `_interactiveEvents` | keydown/handlers | engine |
| 16 | Component connection lifecycle | `enhanced/connection-lifecycle.ts` (86) | `_connectionLifecycle` | coordinator | connected/disconnectedCallback | DOM |
| 17 | Interactive event binding | `enhanced/interactive-event-binding.ts` (73) | `_interactiveEvents` | binding | — | DOM |
| 18 | Configuration reconciliation | `enhanced/configuration-lifecycle.ts` (85) | `_configurationLifecycle` | coordinator | `updateConfig` | config |
| 19 | Stylesheet & global-style mirroring | `enhanced/global-style-mirroring.ts` (462) + `default-styles.ts` (1560) + `component-structure.ts` (405) | `_styleMirroring` | `_styleMirroring` | attribute/class | DOM |
| 20 | Selected-value presentation & tooltips | `enhanced/selected-presentation.ts` `ChipPresenter` (754) | `_chipPresenter` | presenter | chips/tooltip | DOM |
| 21 | Busy & empty-state presentation | `enhanced/busy-presentation.ts` `BusyPresentationOwner` (127) | `_busyPresentation` + component bucket DOM | owner timer + component observer | `startDataLoading`/`getEmptyStateContext` | config |

### Duplicated ownership / coupling findings (A3)

- **No competing semantic authority.** Selection identity is engine-owned everywhere;
  the component and controllers read it and dispatch intents. Busy *logical* state is
  engine-owned; `BusyPresentationOwner` owns only the *visible* deferred state machine
  and reads `isBusy` — a derived effect, not a second authority. Tooltip visibility is
  `ChipPresenter`-owned; the component injects DOM refs only.
- **No circular dependencies** (A4).
- **Redundant forwarding (P2).** `EnhancedSelect` exposes 35 single-statement
  delegation-only private methods forwarding to owners (`this._guarded.*`,
  `this._acknowledged.*`, `this._renderScheduler.*`, …). A subset are load-bearing for
  the established internal observability contract (perf/lifecycle probes reference
  e.g. `_cancelOpenSelectedScroll`, `_ensureGuardedVirtualizer`, `_waitForRenderCycle`);
  others have no external referent. This is maintainability debt, not incorrectness;
  the directive forbids production changes in R13A, so it is logged (P2), not changed.
- **Excessive coupling (watchpoint).** `EnhancedSelect` directly depends on 19 engine
  symbols and coordinates ~14 owners. This is the intended façade role; the concern is
  volume, not layering violations (dependencies point component→owner→engine).

## A4 — Module dependency graph

See `evidence/04-dependency-graph.txt` (generator: `evidence/depgraph.mjs`, TypeScript
AST-based as of W1-R14C).

- **67 source files, 165 per-statement import edges** (79 type-only, 86 runtime);
  156 distinct from→to pairs; **0 unresolved relative imports**.
- **Runtime cycles: 0.** (Checked over runtime edges only.)

> **W1-R14C correction (F-R14B-03).** The figures originally reported here (135 edges,
> 63 type-only, 72 runtime) came from a line-anchored regex in the R13A generator that
> required `import`/`export` and `from '…'` on the **same line**. That regex silently
> dropped every **multi-line** import/re-export (e.g. `import type { …` closed by
> `} from '../x.js'` on a later line). The graph contains **30 multi-line statements**
> (25 unique from→to pairs); adding them yields the corrected AST total (165
> per-statement; 156 distinct pairs). The independent AST audit's **159** sits in this
> corrected range under its own dedup convention. **This is not an architecture
> regression**: the "extra" edges are references that already existed in source and
> were merely uncounted; module count (67), the acyclic property, and the inward
> coupling direction are all unchanged. The legacy 135 remains reproducible via
> `DEPGRAPH_LEGACY=1 node evidence/depgraph.mjs`.
- **Group coupling:** components→engine 19, components→data-loading 7, components→config 6,
  components→utils 8, components→platform 4, platform→engine 9 — all acyclic and
  pointing inward (these per-direction counts also rise under the AST rewrite because
  multi-line imports into these groups are now counted; direction is unchanged).
- **Type-only usage is idiomatic:** pure-type modules (`engine/contracts.ts`) are imported
  with `import type` throughout; `SelectEngineBridge` imports the engine with a mix of
  `import type` (state/effect/event shapes) and one runtime value import
  (`transition`, `createInitialSelectState`).
- **No top-level browser-global initializers** in `src/` (no module-init `document`/
  `window`/`customElements`/`HTMLElement` access outside functions/`typeof`).
- **Internal-only modules:** `enhanced/*` are NOT re-exported from `index.ts`, so the
  public export surface does not drift.

### SSR/import-time note (pre-existing, documented)

The package **entry** import throws `ReferenceError: HTMLElement is not defined` in a
genuine no-DOM Node process (the custom element class extends `HTMLElement` at
declaration time). This is a **known, pre-existing, documented limitation** owned by
`w1-p1-6-t3-ssr-import-safety.spec.ts` (API-075), which records the failure as a
limitation rather than claiming SSR safety. It is unchanged by recovery work and is
**not** a new dependency regression. The pure engine is import-safe (framework-
independence spec, 10/10 in the node SSR project).

## A5 — Public compatibility inventory

See `evidence/05-compatibility-inventory.txt`.

Public-surface files (`index.ts`, `types.ts`, `types/`, `config/`,
`data-loading/public-*`) are **byte-identical** to the pinned baseline `bf17387`.
Source drift is entirely internal (1 modified component + 23 added internal modules).

| Contract area | Classification |
|---------------|----------------|
| Public TS declarations | Identical |
| Package exports | Identical |
| Observed attributes | Identical |
| Configuration defaults | Identical |
| Public methods (27) | Identical |
| Events / callbacks | Identical (contracts suite 73/6) |
| Custom-element registration | Identical |
| Data-loading protocols | Identical |

No potential compatibility regression identified at the declaration/export level.
Runtime compatibility is qualified in R13B — declarations alone are not treated as
runtime proof.

## A6 — Façade objective evaluation

| Metric | Value |
|--------|-------|
| `enhanced-select.ts` LOC | **5567** |
| Class fields | 318 |
| Methods (all) | 205 |
| Public methods | 27 |
| Delegation-only methods | 35 |
| Owner-call density (this._owner) | engine 53, guarded 47, chipPresenter 36, acknowledged 35, others ≤9 |

The façade is **not** near the ~900-line objective, but the objective is re-assessed on
**responsibility ownership, not a line count**. Per A3, each of the 21 responsibilities
has a single authority with no competing state; the residual component is a genuine
orchestrator over 14 owners plus 19 engine symbols. Reducing the file to ~900 lines
would require either (a) moving orchestration itself (creating a "component manager",
explicitly forbidden) or (b) genericizing cross-cutting glue (forbidden). The 35
delegation-only methods are the most defensible LOC lever (via inlining or a typed
owner accessor), but they are a P2 maintainability item, not a structural defect.

**Recommendation:** the façade is structurally sound for its responsibilities; treat the
numeric target as advisory, pursue delegation-only consolidation only as bounded P2
work with test-contract preservation, and do **not** introduce a generic manager.

## A7 — Findings ranked by severity and reproducibility

| ID | Sev | Finding | Repro | Owner | Disposition |
|----|-----|---------|-------|-------|-------------|
| R13A-F1 | P2 | 35 delegation-only private methods in `EnhancedSelect` (some load-bearing for internal test contract) | Deterministic (source inspection) | EnhancedSelect façade | Logged; candidate for bounded P2 later; NOT changed in R13A |
| R13A-F2 | P2 | High direct coupling of the façade to 14 owners + 19 engine symbols | Deterministic | EnhancedSelect façade | Advisory; layering is correct; monitor |
| R13A-F3 | P3 | SSR entry import throws `HTMLElement is not defined` in no-DOM Node (pre-existing, documented API-075 limitation) | Deterministic (`node -e` import) | package entry | Informational; pre-existing, out of recovery scope; documented |
| R13A-F4 | P3 | Root/Core tsc fail with inherited diagnostics (31/53) | Deterministic | whole repo | Informational; identities unchanged; no new diagnostics |

No P0/P1 findings in R13A. No provenance blocker. **Proceed to W1-R13B.**

## Gate status (R13A)

G01 provenance ✅ · G02 isolation ✅ · G03 ownership ✅ (no competing authority) ·
G04 dependencies ✅ (0 cycles) · G05 public contracts ✅ (identical) · G11 build ✅ ·
G12 diagnostics ✅ (no new) · G17 architecture ✅ (no new manager/dup state machine) ·
G20 version ✅ (1.23.3). Async/browser/perf/mutation gates are R13B.
