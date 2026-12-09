# W1-R6A · C2 — Request Coordination & Intent Ownership Map

Parent: `6c97ebc7bfb1a5f53812c24ba8a59d7920898871` (W1-R5C).
Baseline file: `enhanced-select.ts` = 7220 lines.

## 1. Authority boundaries today

| Concern | Current owner | Location | Verdict (R6A) |
|---------|--------------|----------|----------------|
| Request identity, query generations, pagination position, cancellation, config acceptance, resource limits | `DataRequestCoordinator` | `data-loading/request-coordinator.ts` (1269 L) | **STAYS the authority.** Not relocated. |
| Coordinator lifecycle + **deferred-effects orchestration** (start task, deferred-start, start coalescing, deferred config/query coalescing, projection guard/task, retry, test seams, acknowledgment readiness) | `EnhancedSelect` (~20 fields + ~14 methods + connection/update/search touchpoints) | `enhanced-select.ts` | **EXTRACT** into `AcknowledgedRequestController` (new module) |
| DOM projection apply (rebuild registry, render, input display, busy presentation, accessibility, scroll, load-more trigger) | `EnhancedSelect` | `enhanced-select.ts` | **STAYS in component** (pure DOM/render coupling, injected as deps). |
| Selection / active identity | engine | `engine/*` | Unchanged / untouched. |

The coordinator is kept as the single authority. R6A moves only the *orchestration glue* that surrounds it
(out of `EnhancedSelect`) into a new controller, exactly as W1-R5C moved the *guarded lifecycle* out while
leaving virtualizer math untouched.

## 2. Fields extracted (component → `AcknowledgedRequestController`)

| Field | Type | Role |
|-------|------|------|
| `_dataRequestCoordinator` | `DataRequestCoordinator \| null` | coordinator handle |
| `_acknowledgedSearchMode` | `DataSearchMode \| null` | last acknowledged search mode (read by render filter) |
| `_acknowledgedReady` | `boolean` | readiness gate |
| `_acknowledgedDeferredStart` | `boolean` | deferred start flag |
| `_acknowledgedStartTask` | `Promise<void> \| null` | in-flight start task |
| `_clearAcknowledgedCoordinatorAfterProjection` | `boolean` | teardown-after-projection |
| `_acknowledgedConfigUpdatePending` | `boolean` | deferred config flag |
| `_acknowledgedDeferredModeChange` | `boolean` | deferred mode-transition flag |
| `_acknowledgedProjectionPending` | `boolean` | projection in progress |
| `_acknowledgedProjectionSettling` | `boolean` | settlement in progress |
| `_acknowledgedPendingSearchQuery` | `string \| null` | latest-wins coalesced search intent |
| `_acknowledgedProjectionFailureStageForTest` | `'before-publish' \| 'after-publish' \| null` | test injection |
| `_acknowledgedProjectionRunning` | `boolean` | projection guard |
| `_acknowledgedProjectionTask` | `Promise<void> \| null` | active projection |
| `_acknowledgedProjectionScrollTop` | `number` | scroll restore |
| `_acknowledgedLastRequest` | `DataRequest \| null` | last dispatched request |
| `_acknowledgedProjectionCommitsPosition` | `boolean` | position commit flag |
| `_acknowledgedProjectionRequest` | `DataRequest \| null` | current projection request |
| `_acknowledgedProjectionAttempt` | `number` | retry attempt counter |
| `_acknowledgedProjectionDiagnostic` | `AcknowledgedProjectionDiagnostic \| null` | failure diagnostic |

## 3. Methods extracted (component → `AcknowledgedRequestController`)

Full-body moves (bodies preserved verbatim modulo `this._X` → `this.X`):
`_ensureDataRequestCoordinator`, `_startAcknowledgedDataLoading`, `startDataLoading`, `_enableAcknowledgedDataLoadingForTest`,
`_setAcknowledgedDataLoadingReadyForTest`, `_dispatchAcknowledgedActions`, `_dispatchAcknowledgedEvent`,
`_completeDataRequestForTest`, `_failNextAcknowledgedProjectionForTest`, `_retryAcknowledgedProjectionForTest`,
`_retryAcknowledgedProjection`, `_acknowledgedSnapshotDiffersFromLoadedItems`, `_reconcileAcknowledgedSnapshot`,
`_projectAcknowledgedSnapshot`, `_applyAcknowledgedSnapshot`, `_recordAcknowledgedProjectionFailure`,
`_dispatchDataProjectionNotification`, `_dispatchPendingAcknowledgedSearchIntent`, `_finishAcknowledgedProjectionSettlement`.

Extended moves: `completeDataRequest`, `_handleSearch`'s acknowledged branch logic, and the acknowledged
teardown/config-reconciliation blocks currently inline in `disconnectedCallback` and `updateConfig`.
The DOM-only parts of `completeDataRequest`/`_handleSearch`/`updateConfig`/`disconnectedCallback` **stay**
in the component; the controller exposes focused methods (see §5).

## 4. Injected deps (controller → component) — "effects" the controller invokes but does not own

Coordination owns *when/why*; the component owns *how to render/emit*. Deps mirror R5C's explicit-injection style:

- Query/read: `getSearchQuery`, `setSearchQuery(q)`, `getLoadedItems`, `getDataLoadingConfig`, `createCoordinatorConfig()`,
  `getInfiniteScrollConfig`, `getCallbacks`.
- Render/presentation effects: `renderOptions`, `waitForRenderCycle()`, `rebuildItemRegistryFromStaged`, `groupItems`,
  `getDuplicateKeyPolicy`, `updateInputDisplay`, `isActivelyEditingSearchInput`, `syncClearControlState`,
  `syncListboxAccessibility`, `syncRenderedOptionAccessibility`, `syncLegacyActiveAria`, `syncBusyPresentation`,
  `beginBusyPresentation`, `cancelBusyPresentation`, `shouldRenderLoadMoreTrigger`, `addLoadMoreTrigger`, `removeBusyBucket`.
- Scroll/state: `getOptionsContainerScrollTop`, `setOptionsContainerScrollTop`, `getState/setState` bridge for
  `isBusy/isSearching/preserveScrollPosition/lastScrollPosition/currentPage/groupedItems`.
- Misc: `initializeObservers`, `handleSearch`, `emit`, `track`, `dispatchEvent`, `handleError`, `handleDataLoadingConfigError`, `isConnected()`.

## 5. Component-side call-site adaptations (behavior must be identical)

- `disconnectedCallback` → `this._acknowledged.disconnect()` (returns void; clears busy/search/preserve).
- `updateConfig` → extract acknowledged-reconciliation into `controller.applyConfigTransition(prev, prevDeferredReset)`; keep config validation/merge in component.
- `_handleSearch` → keep searchable/legacy logic; delegate the acknowledged branches to `controller.handleSearch(query)`.
- `_loadMoreItems`, `_requestKeyboardLoadMore`, observer callbacks, `_renderOptions` filter, `getDataLoadingState` →
  read via controller getters (which delegate to the same coordinator). No semantic change.
- `_syncClearControlState`, `_updateInputDisplay`, `_getSelectedLabelTooltipContent`, `clearSearch` →
  `controller.pendingSearchQuery` / `controller.searchMode` getters.

## 6. Test-surface preservation (MANDATORY)

Tests read/write these private members on the element directly (unit + e2e):
`_enableAcknowledgedDataLoadingForTest`, `_setAcknowledgedDataLoadingReadyForTest`, `_completeDataRequestForTest`,
`_failNextAcknowledgedProjectionForTest`, `_retryAcknowledgedProjectionForTest`, `_dataRequestCoordinator` (get),
`_acknowledgedReady` (get), `_acknowledgedProjectionPending` (get), `_acknowledgedStartTask` (get),
`_acknowledgedPendingSearchQuery` (get+set).

Strategy (mirrors R5C compatibility accessors): the controller becomes the single owner; the component keeps
thin delegating forwarding members with the identical names so tests and the render coupling keep working without change.
`_acknowledgedPendingSearchQuery` gets a real get/set accessor (setter routes to the controller).

## 7. Invariants that MUST hold after extraction

1. Coordinator remains the sole authority for identity/generation/pagination/cancellation — no duplicated logic.
2. Acknowledged protocol stays opt-in; legacy remains default; guarded stays private/disabled.
3. Every extracted body is behavior-identical (same coordinator calls, same order, same emissions, same state writes).
4. No public API, config type, DTO, dependency, version, or adapter/bundle change.
5. Deferred/coalesced intent semantics (latest-wins query, single-latest-query on mode change, retry-from-canonical-snapshot) are preserved exactly.
6. Teardown (`disconnect`) still cancels coordinator and resets presentation flags deterministically.
7. All test seams keep working at the same member path with the same observable results.
