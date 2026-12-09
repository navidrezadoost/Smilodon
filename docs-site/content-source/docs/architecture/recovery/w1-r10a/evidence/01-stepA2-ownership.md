# W1-R10A — Step A2: EnhancedSelect Inventory & Ownership Map

**Parent:** `2c164f23e188e9a3adc0d1bef055c256c5ceddf2` (W1-R9 consolidated)
**File:** `packages/core/src/components/enhanced-select.ts` — **6377 lines**
**Subsystem dir:** `packages/core/src/components/enhanced/` — 16 modules, 5445 lines

## Existing subsystem owners (do NOT re-extract)

| Concern | Existing owner (prior wave) | Module |
|---|---|---|
| Selection/active identity | Headless engine | `engine/*`, `SelectEngineBridge` |
| Selected-record retention | `SelectedRecordCache` | `enhanced/selection-compatibility.ts` |
| Visual popup lifecycle (display/inert/exit) | `PopupPresentation` | `platform/web/popup-presentation.ts` |
| Render planning | `buildLegacy/Virtual/GroupedRenderPlan` | `enhanced/render-planning.ts` |
| Render scheduling | `RenderScheduler` | `enhanced/render-scheduler.ts` |
| Group header + option decoration (structural) | `buildGroupHeader`/`decorateBuiltInOption` | `enhanced/dom-realizer.ts` |
| Option realization (dynamic) | `OptionRealizer` / `CustomOptionRealizer` | `enhanced/option-realizer.ts` |
| Virtualization window/spacers/observers | `GuardedVirtualizationController` | `enhanced/guarded-virtualization.ts` |
| Global style mirroring | `GlobalStyleMirroring` | `enhanced/global-style-mirroring.ts` |
| Selected-value async resolution | `SelectedValueResolver` | `enhanced/selected-value-resolver.ts` |
| Keyboard intent interpretation | `resolveKeyboardIntent` | `enhanced/keyboard-intents.ts` |
| Data request orchestration | `AcknowledgedRequestController` | `enhanced/acknowledged-request-controller.ts` |
| Accessibility derivation | `computeAccessibilityEffects` | `engine/accessibility.ts` |
| Connection-scoped listeners | `ConnectionLifecycleCoordinator` (R9A) | `enhanced/connection-lifecycle.ts` |
| Interactive listener lifetime | `InteractiveEventBinding` (R9B) | `enhanced/interactive-event-binding.ts` |
| Config/attribute reconciliation order | `ConfigurationLifecycleCoordinator` (R9C) | `enhanced/configuration-lifecycle.ts` |

## Remaining component fields — responsibility classification

### Browser presentation — STRUCTURAL (R10A candidate)
| Field / method | Responsibility | Depends on | Resource |
|---|---|---|---|
| `_shadow` | shadow root host | — | lifecycle of element |
| `_container` | `.select-container` root | config.styles | structural |
| `_inputContainer` | `.input-container` (part=button) | config.styles.input | structural |
| `_inputContent` | `.input-content` host for chips+input | — | structural |
| `_input` | `<input part=input>` | config (placeholder/enabled/searchable/styles) | structural |
| `_dropdown` | `.select-dropdown` (part=listbox) | config.styles.dropdown | structural (owned further by PopupPresentation for visual) |
| `_optionsContainer` | `.options-container` (+mirror scope class) | mirroring const | structural (owned further by GuardedVirtualization for window/spacers) |
| `_arrowContainer` | `.dropdown-arrow-container` + slotchange listener | config.clearControl? no; slot semantics | structural + one slotchange listener |
| `_clearControl` / `_clearControlIcon` | clear button + icon | config.clearControl | structural (+reconcile via R9C) |
| `_selectedLabelTooltip` / `_selectedLabelTooltipTextMeasure` | tooltip DOM (hidden/measure) | uniqueId | structural (behavior owned by B-selected presentation) |
| `_liveRegion` | role=status offscreen | uniqueId | structural |
| `_errorDescription` | offscreen description | uniqueId | structural |
| `_create*(…)` (16 methods) | element construction | config | pure construction |
| `_assembleDOM()` | fixed hierarchy + aria-owns wiring | created elements | structural |
| `_initializeStyles()` | inject stylesheet first child | DEFAULT_STYLES | structural |

### Browser presentation — selected-value / chips / labels (R10B candidate)
`_renderSelectedChips, _createChip, _updateChip, _beginChipExit, _finishChipExit, _cancelChipExit,
_moveFocusOutOfChip, _clearChipPresentation, _getActiveChipBadges/RemoveButtons, _syncMultiSelectPlaceholderVisibility,
_selectedLabel* (truncation/tooltip/tooltip position/measure), _scheduleLatestChipScroll, _cancelLatestChipScroll`
→ display derivation from R6C/selection-compatibility; DOM realization of badges; measurement.

### Browser presentation — popup geometry & scroll (R10C candidate)
`_resolveDropdownPlacement, _syncDropdownPlacement, _updateDropdownVisibility, _liftStackingAncestors,
_restoreLiftedAncestors, _createsStackingContext, _captureOptionsViewportAnchor, _restorePreservedOptionsViewport,
_scheduleOpenSelectedScroll, _cancelOpenSelectedScroll, _scrollToSelected, multi-scroll drag (_begin/_update/_end)`
→ geometry decisions + DOM geometry execution + scroll coordination. NOTE PopupPresentation (R4B) owns visual
display lifecycle; GuardedVirtualization owns the window; this cluster owns placement decisions/execution.

### Semantic engine coordination / lifecycle / interaction (already owned or component glue)
`setItems, setSelectedValues, clear, open, close, connectedCallback, disconnectedCallback, attributeChangedCallback,
updateConfig, _attachEventListeners, _initializeObservers, _handle*Event, _renderOptions (dispatch), _dispatch*`
→ remains component façade (delegates to existing owners).

### Compatibility projection / shared utility
`_state.selectedIndices/selectedItems/activeIndex, _getItemValue/_getItemLabel, _projectedSelectedKeysSnapshot`
→ compatibility projection consumed by presentation; not a new owner.

## R10A scope decision (Step A2→A3)

R10A owns **static structure construction + structural DOM reference acquisition + assembly + structural
validation**. It does NOT transfer:
- option realization (OptionRealizer) or group headers (dom-realizer) — dynamic realization;
- tooltip/chip *behavior* (belongs to R10B);
- popup display lifecycle (PopupPresentation);
- virtualization spacers (GuardedVirtualization);
- style *mirroring* (GlobalStyleMirroring) — but does inject the local stylesheet.

**Boundary chosen:** a `ComponentStructure` builder that constructs the element skeleton from explicit
construction inputs (uniqueId, config slices) and returns a typed `StructuralRefs` contract. The component
keeps single authoritative fields pointing at those refs (no duplicate acquisition). This matches the existing
`dom-realizer.ts` precedent (explicit inputs, never `this`).

## Dependency direction after R10A
`enhanced-select.ts` → `enhanced/component-structure.ts` (new) → (types only). Structure module imports no
engine/render/registry/state; inputs are construction primitives.
