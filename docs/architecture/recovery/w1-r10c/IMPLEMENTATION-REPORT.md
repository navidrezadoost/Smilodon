# W1-R10C — Popup Geometry Coordination Ownership

**Increment:** W1-R10C (third and final of R10A → R10B → R10C)
**Branch:** `codex/w1-r10c-popup-geometry`
**Parent:** `dba0516` refactor(core): isolate selected-value presentation ownership (W1-R10B)
**Commit subject:** `refactor(core): isolate popup geometry coordination`
**Core version:** unchanged (1.23.3) — parity-preserving refactor only.
**Scope:** LOCAL ONLY (no push / merge / rebase / tag / version bump / publish).

---

## 1. Objective

Isolate **popup geometry coordination ownership** out of the monolithic
`EnhancedSelect`, completing the R10 ownership split begun in R10A (component
structure) and R10B (selected-value presentation). The goal is a narrow,
explicit coordinator that:

- owns **dropdown placement resolution + `data-placement` reflection**, and
- owns **stacking-context ancestor lifting/restoring** (the inline
  `position`/`z-index` promotion resource lifetime that lets the open dropdown
  escape clipped/stacked ancestors),

while owning **no** popup open/closed state authority, **no** scroll/display
orchestration, and **no** virtualization authority.

This is a structural refactor: placement output, stacking promotion, DOM output,
and all interaction behaviour are preserved byte-for-byte.

## 2. What was extracted

New module `packages/core/src/components/enhanced/popup-geometry.ts` (194 lines):

- **`createsStackingContext(style)`** — pure predicate for the stacking-context
  rule set (fixed/sticky, positioned z-index, opacity, transform, filter,
  backdrop-filter, perspective, mix-blend-mode, isolation, contain, will-change).
- **`resolveDropdownPlacement(mode, geometry)`** — placement decision
  (`bottom`/`top`/`auto`) reading only browser geometry (container rect, viewport
  height, dropdown scrollHeight + computed max-height).
- **`PopupGeometryCoordinator`** — owns `resolvedPlacement` and `liftedAncestors`.
  Methods: `syncPlacement`, `applyPlacementAttribute`, `liftStackingAncestors`,
  `restore`; getters `placement`, `liftedCount`.

### Deliberately NOT extracted (documented ownership decision)

- **`_updateDropdownVisibility()`** — couples `data-open` + engine-gated
  `display` + accessibility sync; retained as component-integration authority. It
  now delegates lift/restore/placement to the coordinator.
- **Open-selected scroll orchestration** (`_scheduleOpenSelectedScroll` /
  `_cancelOpenSelectedScroll` / `_scrollToSelected`) and **multi-select drag
  scroll** — entangled with component lifecycle timers, engine state (`isOpen`,
  selectedKeys), the render plan, and `GuardedVirtualizationController`. Moving
  them would duplicate resource/scroll authority (G8/G9) for no ownership gain.
- **`PopupPresentation` (R4B)** and **`GuardedVirtualizationController`** — left
  as-is; not re-extracted.

## 3. Component changes (`enhanced-select.ts`, 6001 → 5944 lines; +23 / −80)

Removed:
- fields `_resolvedDropdownPlacement`, `_liftedAncestors`
- methods `_resolveDropdownPlacement`, `_createsStackingContext`, and the bodies
  of `_liftStackingAncestors` / `_restoreLiftedAncestors`

Added:
- `_popupGeometry` (`PopupGeometryCoordinator` instance) constructed in the field
  initializer with deps `host`, `dropdown`, `container`, `placementMode`.

Kept, now thin delegators:
- `_syncDropdownPlacement`, `_liftStackingAncestors`, `_restoreLiftedAncestors`.

Close path: `_handleClose` uses `this._popupGeometry.applyPlacementAttribute()`.

## 4. Files

| File | Change | sha256 |
|------|--------|--------|
| `packages/core/src/components/enhanced/popup-geometry.ts` | **new** (194 lines) | `d1b1985fa78fbf5eae47546d6263cc7cc7f7073733bd2c71d597b266a95398ef` |
| `packages/core/src/components/enhanced-select.ts` | modified (6001→5944; +23/−80) | `b8cd540f52a190ebc29cd5d8e253f2362afe2ded3fe34fd53d6c6f96cf4cb01e` |
| `packages/core/tests/w1-r10c-popup-geometry.spec.ts` | **new** (12 tests, 208 lines) | `301c080da2348952738a83124e099f0770bfcc167e42b8b76049afe9f0e54f1c` |

## 5. Gates (all green)

| Gate | Parent dba0516 | R10C | Verdict |
|------|----------------|------|---------|
| Core unit | 97 / 1397 / 1 | 98 / 1409 / 1 | PASS (+1 file, +12 tests) |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 / 6 | 0 / 6 | UNCHANGED |
| Build | clean | clean | PASS |

Typecheck error identifiers diffed parent↔R10C: identical (empty diff both root
and core).

## 6. Geometry parity

Placement + stacking marker/z-index/position output across four scenarios
(bottom-plain, top, auto, nested) is **byte-identical** parent vs R10C after
normalization (no per-instance ids involved). Evidence:
`evidence/geometry-parent.json`, `evidence/geometry-r10c.json`.

## 7. Performance

Open/close geometry churn (nested stacking context, 100 rounds): parent
12.19 ms/round, R10C 12.60 ms/round — parity (no regression). Geometry work is
DOM-mutation bound and performs the same lifts/restores. Evidence:
`evidence/perf-parent.json`, `evidence/perf-r10c.json`.

## 8. Mutation qualification

9 / 9 decisive probes detected (auto placement, fixed/sticky detection, marker
set, z-index restore, position promotion, z-index application, explicit mode,
data-placement reflection, resolved placement). Full detail:
`evidence/03-regression.md`.

One test gap found and closed: the initial 11-test set let M5 (position
promotion) survive because jsdom reports `getComputedStyle().position === ''` for
plain elements. Test 9 (explicit inline `position:static` + transform for a
stacking context → promoted to `relative` on lift → restored to `static`) now
decisively kills M5. All restores verified (diff + sha256).

## 9. Ownership & resource inventory

- **Presented**: resolved placement value; the lifted-ancestor list (each entry =
  element + original inline `position`/`zIndex` + prior marker presence). Restored
  on close and on re-lift (idempotent). Lifting always `restore()`s first, so no
  double-lift accumulation; disconnect goes through the close path which restores.
- **Not presented**: popup open state (engine), display/`data-open`
  (component + `PopupPresentation` R4B), open-selected/option scroll (component +
  virtualization), render plan, focus. No new listeners; no resource leaks.

## 10. Remaining debt / notes

- `_updateDropdownVisibility` remains the single integration point that couples
  lift/placement to `data-open`/`display`/accessibility — intentional to keep
  interaction authority in the component.
- Open-selected scroll orchestration remains the largest un-extracted interaction
  cluster (candidate for a future W1-R11, with proper resource-lifecycle
  ownership rather than duplication).
- R10 consolidated report (commit chain, remaining inventory, W1-R11 candidates)
  is produced after this increment.

## 11. Verdict

W1-R10C complete: popup geometry coordination (placement + stacking promotion) is
isolated behind an injected coordinator with explicit inputs and zero popup-state
or scroll authority. All gates green, geometry byte-identical, perf parity, all
decisive mutations caught. Local commit only.
