# W1-R12A — Selected-Label Tooltip Ownership

Status: **APPLICABLE — implemented**
Parent: `5064844a50f177367748b8c21469bd372e149821` (W1-R11 consolidated)
Branch: `codex/w1-r12a-selected-tooltip`
Core version: 1.23.3 (unchanged). Local only — no push/publish.

## 1. Decision (A2): extend the existing owner — do NOT add a TooltipController

The selected-label tooltip state machine was relocated into the **existing
`ChipPresenter`** (`packages/core/src/components/enhanced/selected-presentation.ts`,
introduced in W1-R10B) rather than a new `TooltipController`.

Justification (per directive — a successful increment does not require adding
a controller):

1. R10B already referenced the tooltip through its exit effects
   (`onExitBeginLabel`, and the "tooltip refresh" in `onExitFinished`). The
   presenter already had a boundary with the tooltip.
2. The R10B header explicitly **deferred** "the selected-label tooltip /
   tab-stop measurement" to this increment. That deferral is now resolved
   (comment updated in the file).
3. `ChipPresenter.clear()` documents that the tooltip is "component-owned and
   handled by the caller" — i.e. the presenter is the natural tooltip owner.
4. The tooltip is triggered by **both** the single-select input **and** multi
   chip labels (`.selection-badge-label`) — a chip-adjacent concern the
   presenter already mediates.

### Ownership boundary (A3)

The **presenter** owns the tooltip state machine: which trigger is showing,
pointer/focus trigger tracking, pointer-inside tracking, dismissed-trigger
latch, the deferred-hide timer, the resize observer, the measure frame,
show/hide/position, aria-describedby sync/remove, dismissal, observation, and
measurement scheduling.

The **component** supplies, via `ChipPresenterEffects`:
- DOM refs: `tooltipElement()`, `tooltipMeasureElement()`, `inputContent()`, `input()`;
- pure resolvers/measurement: `resolveTooltipContent(trigger)`,
  `isTooltipContentTruncated(trigger, content)`, `isLabelTruncated(trigger)`,
  `isLabelVisibleInViewport(trigger)`, `shouldObserveInput()`, `activeChipBadges()`;
- lifecycle primitives owned elsewhere: `setTimer/clearTimer` (lifecycle timer
  set), `requestFrame` (lifecycle RAF set), `isConnected`.

This preserves the existing lifecycle-timer / lifecycle-RAF ownership (R9B)
and the tab-stop measurement policy (R10A/R10B) while moving the state
machine to its owner.

## 2. Inventory relocated

Removed from `EnhancedSelect` (~20 private members, ~330 lines):
- 8 state fields: `_selectedLabelTooltipTrigger`, `…PointerTrigger`,
  `…FocusTrigger`, `…PointerInside`, `…DismissedTrigger`, `…HideTimer`,
  `…ResizeObserver`, `…MeasureFrame` (the two DOM refs
  `_selectedLabelTooltip`/`_selectedLabelTooltipTextMeasure` remain, owned by
  the R10A structure builder).
- state-machine methods: `_selectedLabelTriggerFromTarget`,
  `_handleSelectedLabelPointerOver/Out`, `_handleSelectedLabelFocusIn/Out`,
  `_showSelectedLabelTooltip`, `_positionSelectedLabelTooltip`,
  `_syncSelectedLabelTooltipDescription`, `_removeSelectedLabelTooltipDescription`,
  `_dismissSelectedLabelTooltip`, `_hideSelectedLabelTooltip`,
  `_clearSelectedLabelTooltipHideTimer`, `_scheduleSelectedLabelTooltipHide`,
  `_observeSelectedLabelTooltipTargets`, `_scheduleSelectedLabelTooltipMeasure`,
  `_refreshSelectedLabelTooltipMeasurements`.

Kept in `EnhancedSelect` (pure measurement/resolvers, injected as effects):
`_getSelectedLabelForTrigger`, `_isSelectedLabelTruncated`,
`_getSelectedLabelTooltipContent`, `_isSelectedLabelTooltipContentTruncated`,
`_isSelectedLabelVisibleInViewport`, plus a faithful
`_shouldObserveSelectedLabelTooltipInput()` (the former observe predicate).

New in `ChipPresenter`: the 8 state fields, `handlePointerOver/Out`,
`handleFocusIn/Out`, `show`, `position`, `syncDescription`,
`removeDescription`, `dismiss`, `hide`, `clearHideTimer`, `scheduleHide`,
`observeTargets`, `disconnectObservation`, `clearDismissedInput`,
`hasTriggerWithin`, `triggerFromTarget`, `showIfInputTrigger`,
`inputIsTrigger`, `scheduleMeasure`, `refreshMeasurements`, `beginExitLabel`,
and read accessors `tooltipElement`, `hasActiveTooltip`, `activeTooltipTrigger`.
Two thin public seams (`resolveTrigger`, `requestHide`) expose the trigger
resolver and deferred-hide scheduler for characterization tests/observability.

All external call sites in `EnhancedSelect` were redirected to the presenter
(connect observe, disconnect cleanup, event bindings, Escape dismiss, input
search dismissal-latch clear, handleSearch observe+refresh, dismiss-tooltip
intent, badge-clear trigger check, post-focus reconciliation, and the
acknowledged-request / render paths).

## 3. Semantics preserved

The presenter methods are byte-faithful ports of the former component methods;
only the receiver and the injected-effect indirection changed. The
`_syncSelectedLabelTooltipDescription()` call site (render path) is now
`refreshMeasurements()`, which performs the same tab-stop + tooltip reconcile
**and** re-syncs the aria-describedby of the active trigger (the description
helper was absorbed into `show`/`hide`), so the post-render description is
restored to the active trigger exactly as before.

The white-box unit spec (`selected-label-tooltip.spec.ts`) previously poked
component-private tooltip members by name; those members no longer exist on the
component. The spec was re-targeted to drive the same assertions against the
new owner's public API, keeping every assertion semantically identical (it
verifies the tooltip state machine, which moved owners; the observable DOM/aria
contract is unchanged). Two additional characterization tests were added to
close coverage gaps surfaced by mutation (see §6).

## 4. Gate results

| Gate | Baseline | R12A | Match |
|------|----------|------|-------|
| core unit | 100 / 1448 / 1 | 100 / **1450** / 1 | +2 new tests |
| data-loading | 48 | 48 | ✓ |
| SSR | 10 | 10 | ✓ |
| contracts | 73 / 6 | 73 / 6 | ✓ |
| root tsc | 31 | 31 | identities identical |
| core tsc | 53 | 53 | identities identical |
| lint | 0 / 6 | 0 / 6 | ✓ |
| build (6 pkgs) | clean | clean | ✓ |
| e2e tooltip (vanilla-chromium) | — | 19/19 | ✓ |

Full vanilla-chromium suite: R12A 3 failed / 138 passed / 5 skipped vs baseline
4 failed / 137 passed. The failing specs (`basic-selection` close + keyboard;
`selected-options-virtualization` under parallel load) are **pre-existing at the
parent** and parallelism-sensitive; R12A introduces no e2e regression. See
`evidence/05-e2e-baseline-vs-r12a.txt`.

## 5. Performance parity (real Chromium, UMD)

| Workload | Baseline (5064844) | R12A |
|----------|--------------------|------|
| tooltip show path (ms/sample) | 0.1633 | 0.1533 |
| refreshMeasurements (ms/sample) | 0.00033 | 0.00033 |

Within noise; R12A is marginally faster. See `evidence/06-perf-*.json`.

## 6. Mutation probes (decisive vs equivalent)

8 probes against `ChipPresenter`; 6 decisive kills, 2 proven behaviorally
equivalent (not test gaps). Full detail in `evidence/04-mutation.txt`:
- KILLED: M1 dismissed-guard, M2 truncation-guard, M3 aria sync, M5 chip tabIndex,
  M7 position, M8 viewport-visibility guard.
- EQUIVALENT: M4 (measure-element text clear is unobservable — always
  overwritten before read), M6 (defensive pointer-trigger clear in
  `beginExitLabel` — pointerout already nulls it before chip exit).

## 7. LOC

- `enhanced-select.ts`: 5845 → 5610 (−235)
- `selected-presentation.ts`: 387 → 750 (+363; now owns the tooltip state machine)
- net across the two files: +418 / −290

## 8. Remaining / deferred

The tooltip cluster from the R11C responsibility budget is now owned. Remaining
clusters for R12B (pointer-interaction execution: `_multiScrollDrag`,
`_suppressBlurClose`, `_suppressNextOpenClick`, `_isPointerOnInputScrollbar`,
document pointerdown) and R12C (busy presentation: `_busyPresentation*` +
sync/begin/cancel; open-time snapshot audit) are unchanged by this increment.
