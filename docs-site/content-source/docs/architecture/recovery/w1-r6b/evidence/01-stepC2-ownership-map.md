# W1-R6B · C2 — Snapshot Projection & Recovery Ownership Map

Parent: `99e6b91dda128aa9b8b9140e26e9b0a830d30ad1` (W1-R6A).
Baseline: `enhanced-select.ts` = 6590 lines; `acknowledged-request-controller.ts` = 1011 lines.

## 1. Current state after W1-R6A

W1-R6A moved acknowledged orchestration into `AcknowledgedRequestController`. That controller now
conflates two concerns in one class:
1. **Request orchestration** — readiness/start, deferred-start, start-task coalescing, search/config
   intents, dispatch of coordinator actions, connection lifecycle.
2. **Snapshot projection lifecycle** — accepted-snapshot projection, attempt identity, projection
   running guard/task, render-cycle settlement, failure/retry, supersession, diagnostic.

W1-R6B separates (2) into an explicit owner: `AcknowledgedSnapshotProjector`.

## 2. Authority boundaries (unchanged — NOT relocated)

| Concern | Authority | Verdict (R6B) |
|---------|-----------|----------------|
| Request identity, query generation, pagination, cancellation, config acceptance, resource limits | `DataRequestCoordinator` | **STAYS.** Never duplicated. |
| Selection / active identity | engine (`item-registry` + selected-record cache) | **STAYS.** Engine-owned; projector only calls injected `rebuildItemRegistry`. |
| Render scheduling / render cycles | `RenderScheduler` | **STAYS.** Projector only awaits injected `waitForRenderCycle`/`currentRenderCycle`. |
| Deferred search + config intents (`pendingSearchQuery`, `configUpdatePending`, `deferredModeChange`, `clearCoordinatorAfterProjection`) | Controller | **STAYS in controller.** These are request-orchestration intents; settlement *triggers* their reconciliation via an injected callback. |

The projector must NOT introduce a second request or selection state machine. It sequences DOM
projection of an already-accepted coordinator snapshot.

## 3. State extracted (controller → `AcknowledgedSnapshotProjector`)

| Field | Role |
|-------|------|
| `projectionPending` | projection in progress (surfaced as `acknowledgedProjectionPending`) |
| `projectionSettling` | settlement callback running |
| `projectionRunning` | re-entrancy guard |
| `projectionTask` | active projection promise |
| `projectionScrollTop` | scroll restore value |
| `projectionRequest` | current projection request (attempt identity) |
| `projectionAttempt` | attempt counter |
| `projectionCommitsPosition` | position-commit flag |
| `projectionDiagnostic` | last failure diagnostic |
| `projectionFailureStageForTest` | test injection |
| `clearCoordinatorAfterProjection` | clear-after-projection flag (settlement consumer) |

## 4. Methods extracted (controller → projector)

`retryAcknowledgedProjection`, `acknowledgedSnapshotDiffersFromLoadedItems`, `reconcileAcknowledgedSnapshot`,
`projectAcknowledgedSnapshot`, `applyAcknowledgedSnapshot`, `recordAcknowledgedProjectionFailure`,
`dispatchDataProjectionNotification`, `finishAcknowledgedProjectionSettlement` stays in controller but is
invoked by the projector via injected `onProjectionSettled`; `hasInFlightProjection`, `failNextProjection`,
`retryProjectionForTest`.

## 5. Injected deps (projector → controller/component effects)

- Reads: `isConnected`, `state()`, `itemAdapter`, `getDuplicateKeyPolicy`, `dataLoadingConfig`,
  `isActivelyEditingSearchInput`, `currentRenderCycle`, `renderPlanFilteredKeys`, `busyPresentationVisible`,
  `dataProjectionCallback`.
- Effects: `setInputValue`, `setScrollTop`, `rebuildItemRegistry`, `groupItemsByProperty`, `renderOptions`,
  `waitForRenderCycle`, `updateInputDisplay`, `syncListboxAccessibility`, `syncRenderedOptionAccessibility`,
  `syncLegacyActiveAria`, `syncBusyPresentation`, `removeBusyBucket`, `shouldRenderLoadMoreTrigger`,
  `addLoadMoreTrigger`, `emit`, `dispatchAcknowledgedEvent`, `handleError`.
- Callbacks: `onProjectionSettled()` (controller finishes reconciliation), `consumeClearAfterProjection()`.

## 6. Compatibility (MANDATORY)

- `acknowledgedProjectionPending` / `hasInFlightProjection` stay on the controller as delegating accessors.
- `_acknowledgedProjectionPending` / `_acknowledgedProjectionSettling` component accessors keep working.
- Test seams (`failNextProjection`, `retryProjectionForTest`) stay reachable at the same member path.

## 7. Invariants

1. Coordinator remains sole request authority; engine remains sole selection authority.
2. Projector sequences DOM projection only; no request/selection decisions.
3. Behavior identical: same coordinator snapshot consumed, same effects, same order, same emissions.
4. No public API/dependency/version/adapter/bundle change.
5. Supersession (render-cycle false) and disconnect invalidation preserved exactly.
6. Test seams + accessors preserved.
