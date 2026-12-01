# W1-R6B — Acknowledged Snapshot Projection & Recovery

**Commit subject:** `refactor(core): isolate acknowledged snapshot projection lifecycle`
**Parent:** W1-R6A `99e6b91dda128aa9b8b9140e26e9b0a830d30ad1` ("refactor(core): isolate acknowledged request orchestration")
**Scope:** W1-R6B only. `DataRequestCoordinator`, selection engine, item registry and render scheduler remain the authorities for their responsibilities. No public API/type/flag/default/adapter/bundle/version change. No second request or selection state machine. W1-R6C not begun at time of this report.

> Per program rule, this report does not embed its own commit SHA; the W1-R6B hash is reported out-of-band.

## 1. Objective
Give the acknowledged snapshot-projection lifecycle a single explicit owner, separate from request
orchestration, without relocating coordinator/engine authority or changing default behavior: accepted
snapshot projection, projection attempt identity, pending projection operations, render-cycle settlement,
failure/retry, deferred intents, and supersession/disconnect invalidation.

## 2. What changed

### New subsystem
`packages/core/src/components/enhanced/acknowledged-snapshot-projector.ts` (380 lines) —
`AcknowledgedSnapshotProjector` (+ `AcknowledgedSnapshotProjectorDeps`, `AcknowledgedProjectionDiagnostic`,
`AcknowledgedProjectionState`). One explicit owner of:
- accepted-snapshot projection + apply (registry rebuild, render, input display, busy presentation,
  accessibility, scroll restore, load-more trigger, empty-state reconciliation);
- projection attempt identity (`beginAttempt`, attempt counter);
- pending projection operations + re-entrancy running guard (`project`, `reconcile`);
- render-cycle settlement (`waitForRenderCycle` orchestration, incl. superseded-render failure);
- failure + retry handling (`recordFailure`, `retry`, diagnostic, `failNextProjection` seam);
- supersession detection (render-cycle `false` → failure, no publish) and attempt invalidation seam.

It sequences DOM projection of an **already-accepted** coordinator snapshot; it owns NO request identity,
query generation, pagination, cancellation, selection or active identity.

### Controller rewiring (`acknowledged-request-controller.ts`)
- 1011 → **867 lines**; diff `+75 / −219`.
- Holds ONE `private readonly projector = new AcknowledgedSnapshotProjector(this.createProjectorDeps())`.
- All projection entry points (`retryAcknowledgedProjection`, `acknowledgedSnapshotDiffersFromLoadedItems`,
  `reconcileAcknowledgedSnapshot`, `projectAcknowledgedSnapshot`, `applyAcknowledgedSnapshot`,
  `recordAcknowledgedProjectionFailure`, `dispatchDataProjectionNotification`) now delegate to the projector;
  the remaining bodies are thin delegates (kept for the component/test member paths).
- Request orchestration, deferred intents (`pendingSearchQuery`, `configUpdatePending`,
  `deferredModeChange`, `clearCoordinatorAfterProjection`) and `finishAcknowledgedProjectionSettlement`
  STAY in the controller. Settlement-triggered reconciliation is wired via the projector's
  `onProjectionSettled` → `finishAcknowledgedProjectionSettlement` callback.
- `enhanced-select.ts` UNCHANGED (its delegating methods reach the projector through the controller — the
  double hop is behavior-identical).

## 3. Authorities preserved (C4)
- `DataRequestCoordinator`: sole request authority (not relocated/duplicated).
- Selection engine + item registry + render scheduler: unchanged; projector only calls injected
  `rebuildItemRegistry` / `waitForRenderCycle` / `currentRenderCycle`.
- No second request or selection state machine (pinned by a spec that asserts the projector exposes no
  coordinator/engine/registry/selection fields).

## 4. Compatibility & test surface
- `acknowledgedProjectionPending` (controller getter) → `projector.projectionPending`.
- Component accessors `_acknowledgedProjectionPending` / `_acknowledgedProjectionSettling` keep working.
- Test seams `failNextProjection` / `retryProjectionForTest` preserved at the same member path.

## 5. Tests (C5)
New `packages/core/tests/w1-r6b-snapshot-projector.spec.ts` — 6 tests (all pass): single-owner (no
projection fields on controller), attempt identity, failure+retry (stays-pending then completes with the
originating request), supersession invalidation, coordinator authority during projection, no-second-state-machine.

Bounded mutation probes (`/tmp/r6b_mutation.sh`; hard `timeout --signal=KILL`; restore + sha256 verified):
| Probe | Mutation | Result |
|-------|----------|--------|
| M1 | Neutralize attempt increments | **ASSERTION-FAILURE (1 failed)** |
| M2 | Failure clears pending | **ASSERTION-FAILURE (1 failed)** |
| M3 | Ignore supersession | **ASSERTION-FAILURE (1 failed)** |
| M4 | Synchronous hang | **TIMEOUT (bounded 30s, rc=137) — reported separately** |
Final projector sha256 == baseline after every probe.

## 6. Performance (C6) — Chromium, R6B vs R6A parent
Reused the acknowledged round-trip bench (drives the exact projection path R6B moved). Identical request
counts (21) and DOM nodes (20) at N=100/1k/10k; p50 identical (0.2/0.2/0.4 ms); p95 within noise. No
material regression. Not a speed claim.

## 7. Regression gates (C7) — vs parent 99e6b91
| Gate | Result |
|------|--------|
| Full build | exit 0 (coreBundle restored, never staged) |
| Core unit | **89 files / 1297 passed / 1 skipped** (parent 88/1291/1; +1 file/+6 = new spec) |
| Data-loading | 48/48 |
| SSR | 10/10 |
| Contracts | 73 / 6 skipped |
| tsc root / core | **31 / 53** (baselines; zero new diagnostics) |
| Lint | 0 errors / 6 pre-existing warnings |
| Browser parity (acknowledged) | identical request/node counts + latency within noise at 100/1k/10k |
Guarded virtualization + render-planning + dom-realizer + render-scheduler files UNCHANGED.

## 8. Acceptance criteria
1. Coordinator/engine/registry/scheduler remain authorities ✔.
2. One explicit owner for accepted-snapshot projection ✔.
3. Attempt identity, pending ops, render-cycle settlement, failure/retry owned by projector ✔.
4. Deferred search/config intents preserved (controller owns them; settlement wired via callback) ✔.
5. Supersession + disconnect invalidation preserved exactly (attempt identity retained across a failed
   projection's reconnect-recovery; superseded render → failure, no publish) ✔.
6. No second request or selection state machine ✔.
7. No public API/dep/version/adapter/bundle change ✔.
8. Tests + bounded mutation probes (timeout reported separately) ✔.
9. No material perf regression ✔.
10. One focused local commit + reproducible evidence ✔.

## 9. Remaining risks / watchpoints
- The projector owns projection *mechanics* only; any future change that would move request identity or
  selection into it must re-open an authority review.
- Attempt identity is intentionally retained across plain disconnect to preserve the reconnect-recovery path;
  a future redesign of recovery must keep this invariant or update `phase-2f` accordingly.
- Perf validates behaviorally (counts + latency); a change to projection ordering should add an explicit
  request-order assertion beyond count parity.

## 10. Evidence
All reproducible artifacts under `docs/architecture/recovery/w1-r6b/evidence/`:
`00-baseline.txt`, `01-stepC2-ownership-map.md`, `02-stepC3-C4-extraction.md`,
`03-stepC5-tests-mutations.md`, `04-stepC6-performance.md`, `05-stepC7-regression.txt`,
`perf-w1-r6a-parent.json`, `perf-w1-r6b.json`.
