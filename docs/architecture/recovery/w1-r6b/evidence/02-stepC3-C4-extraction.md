# W1-R6B · C3–C4 — Extraction & Behavior Preservation

## C3 — Extraction result

New module: `packages/core/src/components/enhanced/acknowledged-snapshot-projector.ts` (380 lines)
— `AcknowledgedSnapshotProjector` + `AcknowledgedSnapshotProjectorDeps` + `AcknowledgedProjectionDiagnostic` + `AcknowledgedProjectionState`.

The projector is now the single explicit owner of the acknowledged snapshot-projection lifecycle:
accepted-snapshot projection + apply, projection attempt identity, pending-projection operations and the
running guard, render-cycle settlement, failure and retry handling, supersession detection and attempt
invalidation. It sequences DOM projection of an **already-accepted** `DataRequestCoordinator` snapshot and
owns no request/selection state.

The `AcknowledgedRequestController` retains request orchestration (readiness/start, deferred-start,
search/config intents, dispatch, connection lifecycle) and deferred-intent reconciliation; it supplies an
`onProjectionSettled` callback so intents stay owned where they live. The controller now holds ONE
`private readonly projector` and delegates all projection entry points to it.

### Size delta (behavior-identical extraction)
| File | before (99e6b91) | after |
|------|------------------|-------|
| `acknowledged-request-controller.ts` | 1011 | 867 (−144) |
| `acknowledged-snapshot-projector.ts` | — | 380 (new) |
| `enhanced-select.ts` | 6590 | 6590 (unchanged) |

Controller diff: `+75 / −219`. Component untouched (its delegating methods now reach the projector
through the controller; the double hop is behavior-identical).

sha256 (working tree):
- `acknowledged-request-controller.ts` → `99d381e48673d776fa222555ac287e21ce8719981a9ac85ee2903c5f2f2a44fc`
- `acknowledged-snapshot-projector.ts` → `a17cf150cca994155a881cfd50dda610a98aec9a35d43c4d2a8c2ac05a41c37c`

## C4 — Public protocol + projection behavior preserved

- No public API, config type, DTO, dependency, version, or bundle/adapter change. Core version stays 1.23.3.
- `DataRequestCoordinator` remains the request authority; engine/registry/render-scheduler remain authorities.
- No second request or selection state machine introduced (verified by spec: projector owns no
  coordinator/engine/registry/selection fields).
- Attempt identity is preserved: initial completion resets attempt via `beginAttempt`, first projection
  reports `attempt: 1`, retry reports `attempt: 2`.
- Failure stays pending (recovery required); retry re-projects against the coordinator's latest snapshot.
- Superseded render cycle (wait resolves `false`) is treated as failure → projection stays pending, no publish.
- Recovery across a failed projection + reconnect keeps the originating request identity (attempt identity
  is NOT cleared on plain disconnect — required for the reconnect-recovery path).

### Behavior-preservation proof (this increment, before new tests)
| Suite | Result |
|-------|--------|
| Core unit | 88 files / 1291 passed / 1 skipped (== baseline) |
| data-loading | 3 files / 48 passed (== baseline) |
| SSR | 2 files / 10 passed (== baseline) |
| contracts | 73 passed / 6 skipped (== baseline) |
| tsc root / core | 31 / 53 (== baseline; zero errors in touched files) |
| ESLint (global) | 0 errors / 6 warnings (== baseline) |
| build | exit 0 (RN bundle restored, never staged) |

One regression surfaced during extraction — `phase-2f` "preserves request identity across projection
recovery" failed because an initial attempt to invalidate attempt identity on disconnect broke the
recovery path. Fixed by keeping attempt identity across plain disconnect (matches the pre-R6B behavior).
