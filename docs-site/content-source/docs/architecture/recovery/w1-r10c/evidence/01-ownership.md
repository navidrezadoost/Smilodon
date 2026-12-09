# W1-R10C — Ownership (popup geometry coordination)

## Extracted ownership

New module: `packages/core/src/components/enhanced/popup-geometry.ts` (194 lines)

Owns exactly:
1. **Dropdown placement resolution** — `resolveDropdownPlacement(mode, geometry)`,
   a pure-ish (reads browser geometry only) decision returning `'bottom' | 'top'`
   from the config mode (`bottom` / `top` / `auto`) plus viewport-fit measurement
   (available space below the container vs. desired dropdown height clamped by
   computed max-height).
2. **Placement reflection** — writes the `data-placement` attribute on the
   dropdown (`syncPlacement` on open, `applyPlacementAttribute` re-asserts on
   close). Stored placement (`resolvedPlacement`) is coordinator state.
3. **Stacking-context detection** — `createsStackingContext(style)` pure predicate
   (fixed/sticky, positioned z-index, opacity, transform, filter, backdrop-filter,
   perspective, mix-blend-mode, isolation, contain, will-change).
4. **Stacking-context ancestor lifting/restoring** — `PopupGeometryCoordinator`
   walks the host's ancestors up to `<body>`, records original inline
   `position`/`zIndex` for every stacking-context ancestor, promotes
   static→relative and applies the open-ancestor z-index var, marks with
   `data-smilodon-open-ancestor`; `restore()` faithfully reverts every mutation.
   `liftedCount` is the observable resource invariant.

## Retained by the component (NOT extracted)

- **Open/closed popup state** — owned by the engine (`_state.isOpen`). The
  coordinator is invoked *in response* to state transitions; it never decides
  whether the popup is open.
- **`_updateDropdownVisibility()`** — couples `data-open` attribute + engine-gated
  `display` toggling + `_syncComboboxAccessibility()`; component-integration
  authority retained. It now delegates lifting/restoring/placement to the
  coordinator.
- **`_scheduleOpenSelectedScroll` / `_cancelOpenSelectedScroll` /
  `_scrollToSelected` / multi-select drag scroll** — open-selected scroll and
  option-in-container scrolling are interaction execution, entangled with
  component lifecycle timers (`_setLifecycleTimeout` / `_requestLifecycleFrame`),
  engine state (`isOpen`, selectedKeys), the render plan, and
  `GuardedVirtualizationController`. Deliberately NOT extracted (would duplicate
  resource/scroll authority — G8/G9).
- **`PopupPresentation` (R4B)** — owns the visual display lifecycle
  (show/hide panel, exit animations); not re-extracted.
- **`GuardedVirtualizationController`** — owns the virtual window/spacers; not
  re-extracted.

## Component changes (enhanced-select.ts, 6001 → 5944 lines; +23 / −80)

Removed fields:
- `_resolvedDropdownPlacement` (now coordinator `resolvedPlacement`)
- `_liftedAncestors` (now coordinator `liftedAncestors`)

Removed methods (moved into `popup-geometry.ts`):
- `_resolveDropdownPlacement` (→ `resolveDropdownPlacement`)
- `_liftStackingAncestors` body (→ `PopupGeometryCoordinator.liftStackingAncestors`)
- `_restoreLiftedAncestors` body (→ `PopupGeometryCoordinator.restore`)
- `_createsStackingContext` (→ `createsStackingContext`)

Added:
- `_popupGeometry` (`PopupGeometryCoordinator` instance) constructed in the field
  initializer, wired to `this`, `this._dropdown`, and the effective container.

Delegating methods (kept, now thin):
- `_syncDropdownPlacement()` → `this._popupGeometry.syncPlacement()`
- `_liftStackingAncestors()` → `this._popupGeometry.liftStackingAncestors()`
- `_restoreLiftedAncestors()` → `this._popupGeometry.restore()`

Close path: `_handleClose` now calls `this._popupGeometry.applyPlacementAttribute()`
(was an inline `data-placement` set from the removed field).

## Injected deps (PopupGeometryDeps)

host (the <enhanced-select>), dropdown (carries data-placement), container (host
edge measured for auto placement), placementMode (read on demand from config).
