# W1-R10A — Component Structure & DOM Reference Ownership — Implementation Report

**Increment:** W1-R10A (first of the R10 three-part directive).
**Commit subject:** `refactor(core): isolate component structure ownership`
**Parent:** `2c164f23e188e9a3adc0d1bef055c256c5ceddf2` (W1-R9 consolidated).
**Core version:** 1.23.3 (unchanged; no bump).
**Scope:** local only; no push/merge/rebase/tag/publish.

---

## 1. Objective

Give the component a single explicit owner of its **static shadow-DOM structure construction,
assembly, and structural DOM reference acquisition** — so that the twelve scattered `_create*()`
builders and the hand-written `_assembleDOM` hierarchy no longer live inline in a 6,377-line component.

This is the first responsibility class (browser presentation — *structural*) established by the R10
preliminary inventory (see `evidence/01-stepA2-ownership.md`).

## 2. Preliminary inventory (Step A2)

- Baseline: `2c164f2`; EnhancedSelect = **6,377 lines**; `enhanced/` = 16 modules / 5,445 lines.
- Existing subsystem owners enumerated and preserved (engine, PopupPresentation, RenderScheduler,
  render-planning, dom-realizer, option realizers, GuardedVirtualizationController,
  GlobalStyleMirroring, SelectedValueResolver, keyboard-intents, AcknowledgedRequestController,
  ConnectionLifecycleCoordinator, InteractiveEventBinding, ConfigurationLifecycleCoordinator).
- Remaining responsibilities classified; **structural construction** selected as the R10A scope.
  Dynamic option realization, group headers, tooltip/chip *behaviour*, popup display lifecycle,
  virtualization spacers, and style mirroring were explicitly **excluded** (R10B/R10C or existing owners).

## 3. Design (Step A3–A4)

New module `packages/core/src/components/enhanced/component-structure.ts` (405 lines):

- `buildStructure(config, onArrowSlotChange, mirroredStylesScopeClass): StructuralRefs` — constructs
  the 13 static elements deterministically from an explicit `StructureBuildConfig`
  (`uniqueId`, `placeholder`, `enabled`, `searchable`, `styles`, `clearControl`).
- `assembleStructure(shadow, refs, uniqueId)` — the fixed shadow hierarchy + listbox-id/`aria-owns`
  wiring, in the exact historical order.
- `StructuralRefs` — a **typed structural-reference contract** returned to the component, so the
  component keeps a single authoritative reference to each element (`this._structure`).
- The module **never receives the component instance**; the only host interaction is the injected
  `onArrowSlotChange` callback (the component maps it to `data-custom-arrow`), following the
  `dom-realizer.ts` precedent.

**Component wiring (`enhanced-select.ts`):**
- Constructor now calls `buildStructure(...)` once and assigns every structural field from the typed
  refs (`_container`, `_inputContainer`, `_inputContent`, `_input`, `_selectedLabelTooltip`,
  `_selectedLabelTooltipTextMeasure`, `_arrowContainer`, `_clearControl`, `_clearControlIcon`,
  `_dropdown`, `_optionsContainer`, `_liveRegion`, `_errorDescription`) and stores `this._structure`.
- `_assembleDOM()` delegates to `assembleStructure(...)`; the behavioural post-assembly sync
  (`_syncInputContainerMode`, `_syncClearControlState`) stays in the component.
- The twelve `_create*()` methods (`_createContainer`, `_createInputContainer`, `_createInputContent`,
  `_createInput`, `_createSelectedLabelTooltip`, `_createSelectedLabelTooltipTextMeasure`,
  `_createDropdown`, `_createOptionsContainer`, `_createLiveRegion`, `_createErrorDescription`,
  `_createArrowContainer`, `_createClearControl`) were **removed** from the component.
- Behavioural/config reconciliation (`_syncDropdownConfigInlineStyles`, `_initializeStyles`,
  `_syncInputContainerMode`, `_syncMultiSelectDisplayConfig`, `_syncClearControlState`,
  `_syncArrowContainerFlowState`, …) remain in the component — they are not structural construction.

## 4. Files changed

| File | Change | sha256 |
|------|--------|--------|
| `packages/core/src/components/enhanced/component-structure.ts` | **new** (405 lines) | `8ef9c47cce8a5e73a2c5c476b6da05d9db8b62ed6775559e55e88ac9712bcf70` |
| `packages/core/src/components/enhanced-select.ts` | **+55 / −282** (6,377 → 6,150 lines) | `14648e52f4358901e18eeaf6495165510155024dc5dd99061244f89997a9fbf3` |
| `packages/core/tests/w1-r10a-component-structure.spec.ts` | **new** (10 tests, 200 lines) | `4733eb25028232099ac39bd838c75b9caed9310d9c296b85548adad1440118fc` |
| `tests/performance/w1-r10a-structure-bench.spec.ts` + `w1-r10a-perf.config.ts` | **new** perf harness | — |
| `docs/architecture/recovery/w1-r10a/evidence/*` | **new** evidence | — |

## 5. Boundary / non-goals honoured

- Did not transfer **option realization** (OptionRealizer) or **group headers** (dom-realizer) — dynamic.
- Did not move tooltip/chip *behaviour* (R10B) or popup geometry (R10C).
- Did not touch **PopupPresentation** (popup display lifecycle) or **GuardedVirtualizationController**
  (window/spacers) — the structure module only builds the empty `.options-container`/`.select-dropdown`
  shells those owners populate.
- Did not introduce a templating library or dependency. No public API/dependency/version change.
- The component is a facade over the structure owner — it did not relocate the monolith.

## 6. Qualification

- **10 new tests** (4 builder unit + 1 assembly + 5 integration) — green. (`evidence/02-stepA5-tests.md`).
- **Structural DOM parity:** candidate shadow signature **byte-identical** to parent
  (`evidence/02a-structural-dom-*.json`, `diff` empty).
- **Full gates:** core unit 96 / 1378 / 1; data-loading 48; SSR 10; contracts 73 / 6; root tsc 31
  (identical identities); core tsc 53 (identical identities); lint 0 err / 6 warn; build clean.
- **Performance:** parity on construction / firstConnect / reconnect (≤ 0.035 ms mean delta); DOM node
  counts identical (47 total, 1 each). (`evidence/03-stepA6-performance.md`).
- **Mutation:** 11 / 11 detected, 0 survived, 0 equivalent, 0 timed out, restore_ok. A test gap
  (sibling order) was found by a surviving mutant and closed by strengthening the spec (M10b).
  (`evidence/04-stepA7-regression.md`).

## 7. Follow-on

R10A qualified → proceeding automatically to W1-R10B (selected-value presentation ownership).
W1-R10C remains authorized; W1-R11 is not.
