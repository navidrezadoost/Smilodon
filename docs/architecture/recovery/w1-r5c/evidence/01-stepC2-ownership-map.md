# W1-R5C — C2 Guarded virtualization ownership map

Parent: W1-R5B `8e17e41`. Source reviewed: `packages/core/src/components/enhanced-select.ts`
(7490 lines), `packages/core/src/utils/virtualizer.ts` (393 lines, the reused `Virtualizer`).

Prior reports read: `w1-r5a/IMPLEMENTATION-REPORT.md`, `w1-r5b/IMPLEMENTATION-REPORT.md`.

## Activation reality (C4 finding up front)
`_guardedVirtualizationRequested` is the single activation flag. It is set **only** inside
`_updateGuardedVirtualWindow(...)` (line 6482). That method is **never called by product
code** — only by tests via `(select as any)._updateGuardedVirtualWindow(...)`
(`enhanced-select-virtualization-integration.spec.ts`, `selected-options-virtualization.spec.ts`,
`selected-options-visual-navigation.spec.ts`). There is **no** public config/flag/auto
activation. ⇒ Guarded virtualization is already fully private and disabled by default. C4 is
"sustain", not "introduce".

## State currently owned by EnhancedSelect (21 fields, ~340–362)
| Field | Role | Ownership class |
|-------|------|-----------------|
| `_guardedVirtualWindow` | {startIndex,endIndex} window | **S** state |
| `_guardedVirtualizer` | `Virtualizer` instance | **S** state |
| `_guardedVirtualizationRequested` | activation flag | **S** state |
| `_guardedVirtualizerKeys` | filtered-key snapshot (change detection) | **S** state |
| `_guardedMeasurementQuery` | filter-identity guard | **S** state |
| `_guardedOptionResizeObserver` | ResizeObserver | **S** state |
| `_guardedObservedOptions` | Set<HTMLElement> | **S** state |
| `_guardedObserverSeenOptions` | WeakSet<HTMLElement> (reuse detection) | **S** state |
| `_guardedOptionMeasurements` | WeakMap<HTMLElement,meta> | **S** state |
| `_guardedMeasurementGeneration` | invalidation counter | **S** state |
| `_guardedVirtualScrollTop` | logical scroll | **S** state |
| `_guardedVirtualViewportHeight` | viewport | **S** state |
| `_guardedVirtualOverscan` | overscan | **S** state |
| `_guardedVirtualWindowRafId` | scheduled frame id | **S** state |
| `_guardedScrollListenerAttached` | listener flag | **S** state |
| `_onGuardedVirtualScroll` | stable listener fn | **S** state |
| `_lifecycleRafs` / `_requestLifecycleFrame` / `_cancelGuardedVirtualWindowUpdate` | RAF ownership (shared w/ component lifecycle) | **D** dependency |

## Methods that are *microstate-only* (delegate cleanly) → **E** extract
- `_resolveGuardedEstimatedItemHeight`
- `_resolveGuardedViewportHeight`
- `_clampGuardedScrollPosition`
- `_createGuardedSpacer`, `_appendGuardedTopSpacer`, `_appendGuardedBottomSpacer`
- `_resolveGuardedOverscan`
- `_applyGuardedWindowUpdate`
- `_scheduleGuardedVirtualWindowUpdate`, `_cancelGuardedVirtualWindowUpdate`
- `_applyGuardedScrollResult`
- `_createGuardedOptionResizeObserver`, `_captureGuardedScrollAnchor`
- `_syncGuardedOptionResizeTargets`, `_teardownGuardedOptionResizeObserver`
- `_ensureGuardedVirtualizer`, `_destroyGuardedVirtualizer`, `_invalidateGuardedMeasurements`
- `_materializeGuardedVirtualKey`

## Methods that are *render-pipeline coupled* → **C** keep in component (delegate helpers)
- `_updateGuardedVirtualWindow` — sets `_renderPlan`, `_optionsContainer.scrollTop`, calls `_renderOptions` (activation seam only).
- `_renderOptions` integration (6928–7020, 7106–7158) — `_renderPlan` rewrite, scroll capture/restore, spacer append, empty-state, busy/load-more, accessibility sync. Interleaved with non-guarded rendering; extracting whole would blur the boundary and risk default-path regression.
- `_setActive` / reveal (3777, 4610) — engine-owned active/selection identity; guarded path only *triggers materialization* when an option is absent. Identity stays engine-owned (C5).

## `Virtualizer` contract reused (unchanged)
constructor(container, itemsLength, itemGetter, options); `computeWindow`, `updateWindow`,
`cumulativeOffset`, `scrollToKey`, `measureItem`, `destroy`. **No replacement.**

## Selected design (minimal risk, clear owner)
Extract the ~18 **microstate-only** methods + **15 lifecycle fields** into a cohesive
`GuardedVirtualizationController` (explicit dependencies: options container, render-plan reader,
registry reader, frame requester, on-request-render callback, on-invalidated callback). The
component retains render-pipeline coupling and the private activation seam, delegating to the
controller. Net effect: one explicit lifecycle owner (instance, scroll listener, ResizeObserver,
measurement generations, RAF, spacers, cleanup) while default rendering and engine-owned
identity are untouched.
