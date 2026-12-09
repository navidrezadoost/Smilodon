# W1-R9A — Step A2: Lifecycle Ownership Inventory

Parent: `ae4189be58595cc5ff10d4089bb1644a6b09ca6c` (W1-R8 / core 1.23.3).

Inspection of `EnhancedSelect` (packages/core/src/components/enhanced-select.ts, 6357 lines).

## Lifecycle entry points (current owners)

| Hook | Lines | Role |
|------|-------|------|
| `constructor()` | 657–743 | Build shadow DOM, `_state`, DOM nodes, styles, `GlobalStyleMirroring`, `PopupPresentation`, instance-scoped listeners (`_attachEventListeners`), `_initializeObservers` |
| `connectedCallback()` | 744–811 | Connection-scoped acquisition + reconnect restore |
| `attributeChangedCallback()` | 813–826 | Attribute→behavior sync (see R9C) |
| `disconnectedCallback()` | 828–884 | Release connection-scoped resources |
| `adoptedCallback` | — | NOT implemented |
| `observedAttributes` | 261 | static list (see R9C) |

## Connection-scoped resources (acquired in connectedCallback, released in disconnectedCallback)

| Resource | Type | Owner now | Acquired | Released | Reconnection | Invalidation |
|----------|------|-----------|----------|----------|--------------|--------------|
| `_connectionController` (AbortController) | signal for doc/window listeners | component | connected (new each time, prior aborted) | disconnected (`abort`+undefined) | recreated each connect | abort signal |
| `document` `pointerdown` (`_onDocumentPointerDown`) | listener (signal) | component | connected | signal abort on disconnect | re-added each connect | `_connectionController` |
| `window` `resize` (`_scheduleSelectedLabelTooltipMeasure`, passive) | listener (signal) | component | connected | signal abort | re-added each connect | `_connectionController` |
| `window` `scroll` (`_scheduleSelectedLabelTooltipMeasure`, passive+capture) | listener (signal) | component | connected | signal abort | re-added each connect | `_connectionController` |
| `_inputContent` `scroll` (`_scheduleSelectedLabelTooltipMeasure`) | listener (explicit) | component | connected | explicit `removeEventListener` | re-added each connect | — |
| `_arrowPositionAncestorObserver` (MutationObserver) | observer | component | connected (`_observeArrowPositionAncestors`) | disconnected (`disconnect`) | recreated each connect | replaced on re-observe |
| `_observeSelectedLabelTooltipTargets` (scroll targets) | listeners/resize observer | component | connected | disconnected (`_hide…`, resize observer disconnect) | re-run each connect | — |
| `_selectedLabelTooltipResizeObserver` | ResizeObserver | component | connected/lazy | disconnected | recreated | — |
| `_selectedLabelTooltipMeasureFrame` (rAF) | rAF | component | lazy | disconnected (cancel) | re-created | — |
| instance registry `EnhancedSelect._instances` | Set membership | static (component) | connected (add) | disconnected (delete) | re-added | — |
| engine `CONNECT`/`DISCONNECT` effects | deterministic | engine | connected | disconnected | re-dispatched | — |
| open-state close on disconnect (`_handleClose`) | behavior | component | — | disconnected | — | engine popup |
| deferred data start (`_acknowledged.consumeDeferredStart`) | controller | AcknowledgedRequestController | connected | (consumed) | controller owns deferred flag | controller |
| `_acknowledged.disconnect()` | controller | AcknowledgedRequestController | — | disconnected | controller re-arms | controller |

## Connection-scoped cleanup helpers (called from disconnectedCallback)

| Helper | Owns | Note |
|--------|------|------|
| `_cancelOpenSelectedScroll()` | open-scroll rAF/generation | component |
| `_cancelLatestChipScroll()` | chip-scroll rAF/generation | component |
| `_clearChipPresentation()` | chip element maps/timers | component |
| `_cancelBusyPresentation()` | busy timer/generation | component |
| `_asyncGeneration += 1` | async generation counter | component (shared; also used by SelectedValueResolver) |
| `_cancelGuardedVirtualWindowUpdate()` | guarded rAF | GuardedVirtualizationController (delegated) |
| `_clearLifecycleTasks()` | `_lifecycleTimers`/`_lifecycleRafs` | component |
| `_destroyGuardedVirtualizer(true)` | guarded virtualizer | GuardedVirtualizationController (delegated) |
| `_virtualizationScope.mountedKeys = []` | scope snapshot | component |
| remove mounted option/spacer nodes | DOM children | component |
| `_resizeObserver/_intersectionObserver.disconnect()` | observers | component |
| `clearTimeout(_busyTimeout/_typeTimeout/_searchTimeout)` | timers | component |
| `_endMultiScrollDrag()` | drag state | component |
| `_arrowContainer.removeEventListener('click', _boundArrowClick)` | arrow listener | component (instance listener removed on disconnect only) |
| `_renderScheduler.reset()` | render cycles | RenderScheduler (delegated) |
| `_globalStyleMirroring.teardown()` | mirroring observers/containers | GlobalStyleMirroring (delegated) |
| `_popupPresentation.hideImmediately()` | popup exit/timer | PopupPresentation (delegated) |

## Resources NOT connection-scoped (instance-scoped, intentionally reused)

- Shadow/input/container DOM nodes and instance listeners bound ONCE in the
  constructor via `_attachEventListeners` (shadow pointer/focus/keydown, arrow,
  clear, input container, options container delegation). These are separate from
  the connection-scoped document/window listeners. (Detailed in W1-R9B.)
- `_engine`, `_state`, `_config`, `_itemRegistry`, `_renderPlan`, realizers,
  popup/mirroring subsystem instances.

## Key observation

`connectedCallback`/`disconnectedCallback` are the **coordination sequences**.
They do NOT own the internal resources of delegated controllers
(AcknowledgedRequestController, GuardedVirtualizationController, RenderScheduler,
GlobalStyleMirroring, PopupPresentation, CustomOptionRealizer, OptionRealizer).
The only truly component-owned connection-scoped resources are: the abort
controller + its 3 document/window listeners, the one explicit `_inputContent`
scroll listener, the arrow-ancestor MutationObserver, the tooltip observation
group, the instance-registry membership, and the disconnect cleanup helpers
(chip/busy/open-scroll/drag/timers/observers).

There is **already** an async invalidation mechanism (`_asyncGeneration`) and a
connection signal (`_connectionController`). Per A4, these are reused — no second
connection-generation authority is introduced.
