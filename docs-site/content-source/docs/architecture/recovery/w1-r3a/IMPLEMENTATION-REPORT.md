# W1-R3A — Selection Compatibility Projection Extraction — Implementation Report

Status: IMPLEMENTED (local, uncommitted at authoring time).
Branch: `codex/w1-r3a-selection-projection`.
Required parent: W1-R2 commit `32185ad53864b15a03f1fecc9cda51e98f9c0df2` (Core 1.23.3).
Architectural reference: Kyle Simpson (YDKJS) — explicit ownership, one source of truth,
compatibility projections as deterministic derivations, no hidden second authority.

> This report is intentionally SHA-independent. A committed file cannot contain its own
> commit hash; the final commit SHA is reported out-of-band by the operator.

---

## 1. Objective

Extract the selection/active **compatibility projection** concern out of
`enhanced-select.ts` (a ~7.7k-line component) into a focused, DOM-free internal module,
without changing public behavior, engine authority, or the `SelectState` shape. This is a
pure architectural recovery step: move the "project engine identity → legacy representation"
logic into one owned place while the component keeps engine dispatch, effects, DOM/ARIA sync,
and event emission.

## 2. What was extracted

New module: `packages/core/src/components/enhanced/selection-compatibility.ts`
(281 lines, DOM-free — imports only `type` symbols from `engine/`).

Owned responsibilities:
- `SelectedRecordCache` — the **single owner** of detached selected-record retention
  (replaces the former `_selectedRecordsByKey` `Map` field). Methods: `resolve`, `retain`,
  `forget`, `has`, `size`, `keys`, `reconcile`, and the production `reconcileAndProject`.
  - `reconcileAndProject(selectedKeys, registry)` is the production single-pass path: prune
    retained cache to the selected set, then — in one pass over `selectedKeys` — refresh the
    cache and build `selectedIndices`/`selectedItems`. Semantically identical to
    `reconcile()` + `projectSelection()` but one loop over selected keys (see §10).
- Pure functions: `resolveSelectedEntries`, `projectSelection`, `projectActive`,
  `projectedSelectedKeysSnapshot`, `projectedActiveKeySnapshot`, `assertSelectionProjection`,
  `assertActiveProjection`, `buildRetainedRecord`.
- Types: `SelectionRecord`, `SelectionProjection`, `ActiveProjection`, `LegacySelectedEntry`,
  `RegistryView`, `RegistryLike`.

The component (`enhanced-select.ts`) still owns:
- Engine dispatch (`_dispatchSelection`, `_dispatchActiveKey`) and all effect running.
- `SelectState` writes (`this._state.selectedIndices = …`, `selectedItems`, `activeIndex`).
- DOM/ARIA sync (`_syncLegacyActiveAria` → `_syncComboboxAccessibility`).
- Public event emission, keyboard navigation, compatibility shims
  (`_mirrorLegacyActive`, `_mirrorLegacySelection`).

## 3. Ownership map (summary)

The engine remains the sole semantic authority. No compatibility value authorizes a
transition. Full map: `evidence/01-ownership-map.md`.

| State / responsibility | Authority / owner |
|---|---|
| `selectedKeys`, `activeKey` | Existing engine (`SelectEngineBridge`) — sole identity authority |
| Item identity / registry | Existing `ItemRegistry` (`keyToRecord`, `indexToKey`, `keyToIndex`) |
| Selected-record retention | `SelectedRecordCache` (single instance-scoped owner, module) |
| `selectedIndices`, `selectedItems` | Derived projection (`reconcileAndProject` production; `projectSelection` standalone) |
| `activeIndex` | Derived projection (`projectActive`) |
| DOM option presentation | Existing web platform layer (stays in component) |
| Public events | Existing component coordination (stays in component) |

Detached-record ownership is single-owner: only `SelectedRecordCache` retains records for
keys that are/were selected; `reconcile`/`reconcileAndProject` prune deselected keys and
never add a key the engine does not consider selected.

## 4. Dependency-direction verification

- Module is **DOM-free**: no `document`, `window`, `HTMLElement`, `shadowRoot`,
  `customElements`, or `addEventListener` references.
- Module imports **only type symbols** from `../../engine/` (`SelectKey`, `ItemRecord`,
  `ItemRegistry`); no runtime import of the component, no reverse import, no import cycle.
- Module is **not exported from any public barrel** (`index.ts`); it is internal.
- No changes to public types, `.d.ts`, or barrels.
- SSR import-safety preserved (`vitest.ssr` 10/10).

## 5. Changed files

Tracked modification:
- `packages/core/src/components/enhanced-select.ts` — **44 insertions / 69 deletions**
  (7732 → 7707 lines, −25). Replaces `_selectedRecordsByKey` field and the inline
  projection loops with delegation to the module; import block updated; local
  `LegacySelectedEntry` interface removed (now imported).

New files:
- `packages/core/src/components/enhanced/selection-compatibility.ts` — 281 lines.
- `packages/core/tests/enhanced-select-selection-compatibility.spec.ts` — 414 lines, 24 tests (A–J + 2 fused-equivalence).
- `tests/e2e/scenarios/w1-r3a-selection-projection.spec.ts` — 196 lines, 9 tests (self-contained UMD; supports `W1R3A_UMD` override for baseline parity).
- `tests/e2e/w1-r3a/playwright.config.ts` — 15 lines.
- `tests/performance/w1-r3a-selection-projection-bench.spec.ts` — 131 lines.
- `tests/performance/w1-r3a-perf.config.ts` — 9 lines.
- `docs/architecture/recovery/w1-r3a/**` — evidence (baseline, ownership map, mutation probes,
  qualification, performance) + this report.

Explicitly NOT in scope / not staged: `packages/react-native/src/generated/coreBundle.ts`
(stale tracked generated artifact from W1-R2; restored to HEAD, excluded).

## 6. Identity & compatibility regression evidence

Focused spec `enhanced-select-selection-compatibility.spec.ts` (24 tests), grouped:
- **A** selection projection (incl. fused == reconcile+project equivalence; detached-key
  retention/exclusion) — 4 tests
- **B** active projection — 2
- **C** reordering (identity stable, index re-derived) — 2
- **D** missing selected records (persist + resolve while detached) — 2
- **E** cache refresh / cleanup / prune — 3
- **F** duplicate-key policy (reject, prior selection intact) — 1
- **G** policy boundaries (maxSelections / disabled / required not bypassed by projection) — 3
- **H** event parity (select→change ordering & detail; clear emits change) — 2
- **I** compatibility assertions (throw on divergence) — 4
- **J** instance isolation (no shared cache/state) — 1

Mutation probes (test-strength; `evidence/02-mutation-probes.md`), all caught, module restored
byte-identical after each:
| Probe | Target (production path) | Failures |
|---|---|---|
| M1 | `projectActive` always `-1` | 15/24 |
| M2' | fused `reconcileAndProject` never prunes | 2/24 |
| M3' | fused `reconcileAndProject` includes detached records | 2/24 |
| M4 | fused `reconcileAndProject` drops index/item build | 14/24 |

Note (honest): mutating the standalone `reconcile()`/`projectSelection()` no longer fails
the suite because production calls the fused method; a dedicated equivalence test plus the
fused-path probes (M2'/M3'/M4) keep test strength meaningful on the real path.

## 7. Public-event parity

Preserved and asserted in group H: `select` then `change` ordering; `change` detail carries
`{ selectedItems, selectedValues, selectedIndices }`; `clear()` empties selection and emits
`change` (the `clear` event is emitted only via the clear-control UI path, unchanged). Real
Chromium spec (9/9) additionally confirms chips render, reorder keeps identity, detached
values persist across dataset replacement, and active navigation does not implicitly select.

## 8. Qualification (evidence/03-qualification.txt)

Node v24.13.1 / npm 11.8.0, measured against W1-R2 baseline `32185ad`:

| Gate | Baseline | W1-R3A | Delta |
|---|---|---|---|
| ws:build:core | OK | OK | — |
| full workspace build | OK | OK | — |
| core unit (vitest) | 1125 pass / 1 skip (76 files) | 1149 pass / 1 skip (77 files) | +24 |
| data-loading | 48 | 48 | 0 |
| contracts (post full-build) | 73 pass / 6 skip | 73 pass / 6 skip | 0 |
| lint | 0 err / 6 warn | 0 err / 6 warn | 0 |
| root tsc --noEmit | 31 errors | 31 errors (none in changed files) | 0 |
| W1-R3A real-Chromium spec | — | 9/9 | — |
| W1-R3A spec vs W1-R2 UMD | 9/9 | 9/9 | parity |
| W1-R2 style-mirroring spec | 3/3 | 3/3 | 0 |
| SSR import-safety | 10/10 | 10/10 | 0 |

Pre-existing / environmental (not W1-R3A regressions, reproduced on unchanged W1-R2
worktree): Playwright playground specs (dev-server does not render in this sandbox), WebKit
(binary missing). No assertions weakened, no diagnostics suppressed, no skips added.

## 9. Browser & framework compatibility

Real Chromium self-contained UMD spec passes 9/9 on both the W1-R3A bundle and the W1-R2
baseline bundle (parity). SSR import-safety 10/10 confirms the extraction introduces no
module-evaluation-time DOM access. Framework contract suite (react/solid/vue) unchanged
(73 pass / 6 skip).

## 10. Performance (evidence/04-performance.txt / .json)

Method: real Chromium, 8 runs/variant, INNER=200 inner reps/sample, median of per-call ms.
Consistency invariant (`engineKeys == legacyCount == entryCount == selected`) held on all
16 runs.

Finding recorded honestly: an intermediate extraction (call `reconcile()` then
`projectSelection()`) iterated `selectedKeys` **three** times and produced a **reproducible
~1.34× projection regression** at n=10000 / 5000-selected (non-overlapping ranges). This was
**not accepted**. Fixed with the fused `reconcileAndProject` (single pass). Final results:

| case | base (ms) | after (ms) | ratio |
|---|---|---|---|
| n10000/large projection (5000) | 0.306 | 0.310 | 1.01× |
| n10000/large entries (5000) | 0.061 | 0.056 | 0.92× |
| e2e setSelectedValues 1k (500) | 33.55 | 31.60 | 0.94× |

Conclusion: projection cost back to parity (single pass); entry resolution and end-to-end
selection at parity or marginally better within noise. No material regression.

## 11. Known risks & unresolved questions

- **Dual projection functions**: `reconcileAndProject` (production) and standalone
  `reconcile`/`projectSelection` coexist. The latter are API-compatibility + equivalence-test
  only; drift between them is caught by the equivalence test. A future cleanup could remove
  the standalone pair if consumers don't need them, or make the standalone pair delegate to
  the fused method's primitives.
- **`coreBundle.ts` staleness** (W1-R2 finding) remains out of scope here; regenerating it is
  a separate step.
- tsc carries 31 pre-existing errors in test files (unchanged from baseline); none touch
  W1-R3A files.
- Playground e2e and WebKit remain environmental limitations in this sandbox; real-browser
  coverage comes from the self-contained UMD specs.

## 12. Recommended W1-R3B scope (candidate, not executed)

- Optionally collapse the standalone `reconcile`/`projectSelection` into thin delegations or
  remove them if no external consumers.
- Investigate/regenerate the stale `packages/react-native/src/generated/coreBundle.ts`.
- Evaluate extracting the active-DOM sync (`_syncLegacyActiveAria` → `_syncComboboxAccessibility`)
  — but note that layer is DOM-bound and belongs to the web platform layer, not this module.

All of the above require separate GO; W1-R3A stops here.
