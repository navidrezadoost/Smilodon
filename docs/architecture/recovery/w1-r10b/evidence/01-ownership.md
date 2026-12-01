# W1-R10B — Ownership (selected-value / chip presentation)

## Extracted ownership

New module: `packages/core/src/components/enhanced/selected-presentation.ts`

Owns exactly:
1. **Chip DOM realization** — mount / update-in-place / reorder / exit DOM for
   `.selection-badge` nodes and their `.selection-badge-label` + `[part="chip-remove"]`
   descendants. A `ChipPresenter` class holds the element map and renders the
   desired projected entries.
2. **Chip exit-animation resource lifetime** — the per-chip `Animation[]` set, the
   bounded fallback `window.setTimeout`, and the `Promise.allSettled(animation.finished)`
   completion. Cancellation on re-mount (`cancelExit`), on `clear`, and on
   disconnect (component calls `presenter.clear`).
3. **Two pure planning helpers** — `planChipRender(currentKeys, desiredKeys)` and
   `deriveMultiSelectPlaceholder(input)`, so the deterministic mount/exit/reorder
   and placeholder decisions are testable with no DOM.

## Retained by the component (NOT extracted)

- **Selection identity / records** — owned by R3 (`selection-compatibility.ts`,
  `SelectedRecordCache`) and R6C (`selected-value-resolver.ts`). Not re-extracted.
  The presenter receives already-projected `ChipEntry[]`.
- **Scroll generation** (`_latestChipScrollGeneration` / `_latestChipScrollFrame`
  / `_scheduleLatestChipScroll` / `_cancelLatestChipScroll`) — interaction/scroll
  execution; component-owned.
- **Focus restoration / movement** (`_moveFocusOutOfChip`, `_updateInputDisplay`
  focus-relocation block) — interaction execution; the presenter *invokes*
  `moveFocusOutOfChip` before beginning an exit but does not implement it.
- **Selected-label tooltip subsystem** (~16 methods) — entangled with
  component-owned resource lifecycle (`_lifecycleTimers`, `_setLifecycleTimeout`,
  `_requestLifecycleFrame`) and broad engine/state reads. The presenter touches it
  only through `onExitBeginLabel` (clear description + reset triggers) and the
  post-exit `onExitFinished` reconciliation the component wires to
  `_observeSelectedLabelTooltipTargets` / `_refreshSelectedLabelTooltipMeasurements`.
  Deliberately NOT extracted to avoid duplicating resource authority (G8/G9).
- **Placeholder input element** — structure owner R10A.
- **`_selectedLabelKeys` WeakMap** — the component's label→key map; the presenter
  registers entries via `onLabelCreated` but does not own the map.
- **`_lastRenderedChipKeys`** — tracks prior *selection* keys (used for newly-added
  auto-scroll), not presentation nodes; component-owned.

## Component changes (enhanced-select.ts, 6150 → 6001 lines; +58 / −207)

Removed fields:
- `_chipElements` (Map<SelectKey, HTMLSpanElement>)
- `_chipExitStates` (Map<SelectKey, { badge, animations, timer }>)

Removed methods (moved into `ChipPresenter`):
- `_cancelChipExit`, `_finishChipExit`, `_beginChipExit`, `_createChip`, `_updateChip`

Delegating methods (kept, now thin):
- `_getActiveChipBadges()` → `this._chipPresenter.getActiveBadges(this._inputContent)`
- `_getActiveChipRemoveButtons()` → `this._chipPresenter.getActiveRemoveButtons(...)`
- `_renderSelectedChips(entries)` → `this._chipPresenter.render(this._inputContent, this._input, entries)`
- `_clearChipPresentation()` → tooltip-trigger cleanup (component) + `this._chipPresenter.clear(...)`

Retained verbatim in the component:
- `_moveFocusOutOfChip`, `_syncMultiSelectPlaceholderVisibility`, and the
  `_updateInputDisplay` focus-relocation block (now resolving the focused chip via
  `this._chipPresenter.keyForBadge` / `getBadge`).

## Injected effects (ChipPresenterEffects)

getLabel, showRemoveButton, isMultiMode, classNames, removeButtonIcon,
setIconContent, onLabelCreated, onRemove, isConnected, onExitFinished,
moveFocusOutOfChip, onExitBeginLabel, onAfterRender.
