# W1-R6A · C3–C4 — Extraction & Behavior Preservation

## C3 — Extraction result

New module: `packages/core/src/components/enhanced/acknowledged-request-controller.ts` (1011 lines)
— `AcknowledgedRequestController` + `AcknowledgedRequestDeps` + `AcknowledgedCoordinationState`.

The controller owns the acknowledged orchestration glue that previously lived inline in `EnhancedSelect`:
readiness/start lifecycle, start-task coalescing, deferred-start, latest-wins search intent coalescing,
deferred config reconciliation, and the project/retry/settle projection lifecycle + test seams.
The `DataRequestCoordinator` continues to own request identity, query generations, pagination position,
cancellation, config acceptance and resource limits. The component injects all DOM/engine/render effects
through `AcknowledgedRequestDeps`; the controller decides *when/why*, the component decides *how*.

### Size delta (behavior-identical extraction)
| File | before (6c97ebc) | after |
|------|------------------|-------|
| `enhanced-select.ts` | 7220 | 6592 (−628) |
| `acknowledged-request-controller.ts` | — | 1011 (new) |

`enhanced-select.ts` diff: `111 insertions(+), 741 deletions(-)`.

sha256 (working tree):
- `enhanced-select.ts` → `a6e43be12b54c287f43f7672ea2851ef74661c10b231c6e1b2e802feb6daec93`
- `acknowledged-request-controller.ts` → `e6b4b40cb64c4331a001dc54763d9f68b6dcf5abe974c9860ce91982763fb9cf`

## C4 — Public protocol + acknowledged behavior preserved

- No public API, config type, DTO, dependency, version, or bundle/adapter change. Core version stays 1.23.3.
- Acknowledged stays opt-in; legacy stays default; guarded virtualization untouched.
- Coordinator remains the single authority (no duplicated identity/generation/pagination logic).
- Historical private members stay reachable at the same member path via compatibility accessors:
  `_dataRequestCoordinator` (get), `_acknowledgedReady` (get), `_acknowledgedProjectionPending` (get),
  `_acknowledgedProjectionSettling` (get), `_acknowledgedStartTask` (get), `_acknowledgedSearchMode` (get),
  `_acknowledgedPendingSearchQuery` (get/set). Test seams kept: `_enableAcknowledgedDataLoadingForTest`,
  `_setAcknowledgedDataLoadingReadyForTest`, `_completeDataRequestForTest`, `_failNextAcknowledgedProjectionForTest`,
  `_retryAcknowledgedProjectionForTest`.

### Behavior-preservation proof (this increment)
| Suite | Result |
|-------|--------|
| Core unit | 87 files / 1285 passed / 1 skipped (== baseline) |
| data-loading | 3 files / 48 passed (== baseline) |
| SSR | 2 files / 10 passed (== baseline) |
| tsc root / core | 31 / 53 (== baseline; zero errors in touched files) |
| ESLint (global) | 0 errors / 6 warnings (== baseline) |

The unit harness exercises the coordinator, the acknowledged protocol, deferred/coalesced intent,
retry-from-canonical-snapshot, teardown, and all test seams — all green with the controller in place.
