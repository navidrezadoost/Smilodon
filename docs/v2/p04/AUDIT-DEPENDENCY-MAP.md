# P04-S1 Step 2 — Core Rendering Dependency Audit (legacy path)

**Status:** audit only — the legacy path is **not** modified by this document.
**Baseline:** `@smilodon/core` 1.24.1, worktree `/tmp/smilodon-p00`.

This records the ownership chain for every rendering dependency named in the P04-S1
directive, and classifies each operation by whether it requires a **complete ordered key
array** (full enumeration) or can operate on **logical row counts + a materialized window**.

## 1. Ownership chain (who owns what)

| Concern | Owner | Module | Notes |
|---|---|---|---|
| `RenderPlan` / `filteredKeys` | `enhanced-select.ts` (per render) | `components/enhanced/render-planning.ts` | `_createLegacyRenderPlan` → `buildLegacyRenderPlan`; rebuilt every `_renderOptions()` |
| `displayIndexByKey` / `sourceIndexByKey` | `RenderPlan` (derived) | render-planning.ts | `Map<SelectKey, number>` seeded by iterating **all** `filteredKeys` |
| `Virtualizer` | `GuardedVirtualizationController` | `utils/virtualizer.ts` via `guarded-virtualization.ts` | opt-in "guarded" mode; legacy DOM path otherwise renders all filtered indices |
| `FenwickTree` | `Virtualizer` | `utils/fenwick-tree.ts` | prefix heights for offset↔index; `resize()` is buggy (ADR-010, `it.fails`, no prod call-sites) |
| `selected-first` (flat) | `buildLegacyRenderPlan` | `utils/selected-options-projection.ts` `projectSelectedOptionKeys` | whole-array partition |
| `selected-first` (grouped) | `buildGroupedSource` | `projectSelectedOptionGroups` | independently per group |
| Active-key state | headless engine | `engine/select-state.ts` | `engine.state.activeKey`; component mutates via `_setActive(index)` |
| Selected-key state | headless engine | `engine/select-state.ts` | `engine.state.selectedKeys`; open-session snapshot `_selectedOptionsSelectionAtOpen` |
| `Home`/`End`/`PageUp`/`PageDown`/arrows | `resolveKeyboardIntent` → `NavigationExecutor` | `enhanced/keyboard-intents.ts`, `enhanced/navigation-executor.ts` | `boundary` and `move delta ±1/±10`; dispatched to `_moveActive` / `_moveToVisualBoundary` |
| ARIA option identity / active-descendant | component a11y subsystem | `engine/virtualization.ts` `getAriaActiveDescendantEligibility` | resolved from **mounted** keys only |
| `scrollToSelected` / anchor restore | `OpenSelectedScrollController` + `resolveSelectedTargetKey` | `enhanced/open-selected-scroll.ts`, `utils/selected-target-resolver.ts` | scrolls to a resolved selected key via plan indices |

## 2. Where full ordered arrays are required (legacy)

These read or build arrays/maps spanning **every** filtered key:

- `buildLegacyRenderPlan` — builds `filteredKeys`, `filteredIndices`, `displayIndexByKey`,
  `sourceIndexByKey`, `intendedRenderKeys` by iterating all keys. **O(N).**
- `buildGroupedSource` — `group.options.map(item => loadedItems.indexOf(item))` — O(groups·N).
- `buildVirtualRenderPlan` — `previous.filteredKeys.slice()` — copies the **entire** array per window build. **O(N).**
- `_deriveVirtualizationScope` / `_refreshMountedVirtualizationScope` — `dataKeys =
  records.map(...)`, `registeredKeys = Array.from(...)` — **O(N)**.
- `createVisualNavigationModel` (`_getVisualNavigationModel`) — builds `positionByKey` and
  `selectableKeys`/`selectablePositionByKey` maps over **all** keys. **O(N).**
- `_getSelectableOptionIndices()` — flat/compat path `filteredKeys.flatMap(...)` — **O(N)**;
  used by `_moveActive` (arrows + PageUp/PageDown) and boundary in the non-selected-first path.
- `resolveSelectedTargetKey` — linear scan of the full filtered array for `scrollToSelected`.
- `_scrollToSelected` and the chunked fast-forward use `displayIndexByKey` over the whole plan.

## 3. Operations that CAN use logical counts + a window (sparse target)

| Operation | Can be sparse? | Mechanism |
|---|---|---|
| Scrollbar geometry / total height | **Yes** | `logicalRowCount × rowHeight` (+ measured corrections); no key array |
| Window computation from scrollTop | **Yes** | offset→row via geometry index; row→offset via prefix |
| Active-descendant eligibility | **Yes** | already keyed off **mounted** keys (window-local) |
| Selection identity | **Yes** | engine `selectedKeys` set; independent of row array/DOM |
| Highlight of option inside window | **Yes** | map window rows → keys → ask engine if selected |
| `Home`/`End` boundary | **Yes** *(with caveat)* | first/last **eligible** row requires locating the last selectable option — needs provider support (see limitation below) |
| Arrow `move ±1` / `PageUp`/`PageDown` | **Partly** | movement within a materialized window is local; crossing a window boundary requires fetching the next eligible row from the provider (no full enumeration) |
| `locateOption(key)` for `scrollToSelected` | **Yes** | provider `locateOption` is a point query, not a scan |
| selected-first (flat) projection | **Yes** | provider orders selected-first in its emitted ordering (see Step 6/7) |
| grouped presentation | **Yes** | provider emits header/option rows with `kind` and `groupKey` |

## 4. Enumeration limitation (must be reported, not silently scanned)

The current flat-path **navigation** (`_moveActive`, `_getSelectableOptionIndices`,
`resolveVisualBoundary`, and `_scrollToSelected`'s `resolveSelectedTargetKey`) assumes a
complete ordered array. In a sparse design, locating:
- the **last selectable option** (End / final visual order), and
- the **next eligible option** when crossing a window boundary,

cannot be done by enumerating preceding rows without O(N). Per the directive, if the
candidate contract cannot efficiently locate eligible options, we must **report the
limitation and propose an explicit navigation-index capability** rather than substitute an
unbounded scan. This audit flags that capability as a **required** part of the candidate
contract (Step 3/6); the sparse prototype will use it and document the boundary.

## 5. Fenwick note (Step 8)

`Virtualizer.setItemsLength()` **rebuilds** a fresh Fenwick tree (`createFenwickTree`); it
does not call `FenwickTree.resize()`. `resize()` has no production call-sites and is covered
by `tests/p00-fenwick-resize.spec.ts` (`it.fails`, reserved to ADR-010). Per Step 8 it will
**not** be repaired opportunistically.
