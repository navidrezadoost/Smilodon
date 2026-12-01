# W1-R6A — Request Coordination & Intent Ownership

**Commit subject:** `refactor(core): isolate acknowledged request orchestration`
**Parent:** W1-R5C `6c97ebc7bfb1a5f53812c24ba8a59d7920898871` ("refactor(core): isolate guarded virtualization lifecycle")
**Scope:** W1-R6A only. `DataRequestCoordinator` remains the single request authority. No public API/type/flag/default/adapter/bundle/version change. W1-R6B not begun.

> Per program rule, this report does not embed its own commit SHA; the W1-R6A hash is reported out-of-band.

## 1. Objective
Give acknowledged (opt-in) data-loading its orchestration glue a single explicit owner without relocating `DataRequestCoordinator` authority, changing default (legacy) data loading, or moving selection/active identity off the headless engine.

## 2. What changed

### New subsystem
`packages/core/src/components/enhanced/acknowledged-request-controller.ts` (1011 lines) —
`AcknowledgedRequestController` (+ `AcknowledgedRequestDeps`, `AcknowledgedCoordinationState`,
`AcknowledgedProjectionDiagnostic`). One explicit owner of the orchestration *around* the coordinator:
- readiness/start lifecycle and start-task coalescing;
- deferred-start (consumed from `connectedCallback`);
- latest-wins search-intent coalescing (single latest query during/after projection);
- deferred config reconciliation on `updateConfig`;
- project / retry / settle projection lifecycle + in-flight projection guard;
- test seams.

It **does not** own request identity, query generations, pagination position, cancellation, config
acceptance, or resource limits — those stay in `DataRequestCoordinator`
(`packages/core/src/components/enhanced/data-loading/request-coordinator.ts`, unchanged). DOM/render
effects are injected through `AcknowledgedRequestDeps`: the controller decides *when/why*, the component
decides *how to render/emit*. This mirrors the W1-R5C explicit-injection style that moved guarded
lifecycle out while leaving virtualizer math untouched.

### Component rewiring (`packages/core/src/components/enhanced-select.ts`)
- 7220 → **6592 lines**; diff vs parent `+111 / −741`.
- Replaced ~20 `_acknowledged*` / `_dataRequestCoordinator` fields with one
  `private _acknowledged = new AcknowledgedRequestController({...})`.
- Extracted method bodies became thin delegates. Integration touchpoints rewritten:
  `connectedCallback` (deferred-start via `_acknowledged.consumeDeferredStart()`),
  `disconnectedCallback` (`_acknowledged.disconnect()`), `updateConfig` acknowledged block →
  `_acknowledged.onConfigUpdated(prev, searchEligibilityBecameInactive)`, `_handleSearch` →
  `_acknowledged.handleSearchIntent(query)` first then legacy tail, and
  `startDataLoading` / `getDataLoadingState` / `completeDataRequest` +
  `_enableAcknowledgedDataLoadingForTest` / `_setAcknowledgedDataLoadingReadyForTest` /
  `_completeDataRequestForTest` → delegate.
- Removed dead imports (`DataSearchMode`, local `AcknowledgedProjectionDiagnostic` interface).
  `_hasEverConnected` stays in the component.

## 3. Coordinator authority preserved (C4)
- The `DataRequestCoordinator` is NOT relocated and NOT duplicated. Identity/generation/pagination/
  cancellation/config acceptance/resource limits remain solely in the coordinator.
- Acknowledged protocol stays opt-in; legacy stays default; guarded virtualization stays private/disabled.
- No public API, config type, DTO, dependency, version, or bundle/adapter change. Core version stays 1.23.3.

## 4. Compatibility & test surface (C4)
Historical private members stay reachable at the same member path via thin delegating compatibility
accessors (no state duplicated): `_dataRequestCoordinator` (get), `_acknowledgedReady` (get),
`_acknowledgedProjectionPending` (get), `_acknowledgedProjectionSettling` (get),
`_acknowledgedStartTask` (get), `_acknowledgedSearchMode` (get),
`_acknowledgedPendingSearchQuery` (get/set — setter routes to the controller). Test seams preserved:
`_enableAcknowledgedDataLoadingForTest`, `_setAcknowledgedDataLoadingReadyForTest`,
`_completeDataRequestForTest`, `_failNextAcknowledgedProjectionForTest`, `_retryAcknowledgedProjectionForTest`.

## 5. Tests (C5)
New `packages/core/tests/w1-r6a-request-controller.spec.ts` — 6 tests (all pass):
single coordinator-handle owner (accessor delegates); coordinator remains authority for identity/
generation/pagination; readiness + projection-pending accessors delegate; latest-wins pending-search
coalescing across the boundary; deterministic teardown on disconnect through the controller;
double-enable rejected through the controller seam.

Bounded mutation probes (`/tmp/r6a_mutation.sh`; each under a hard `timeout --signal=KILL` bound;
source restored byte-identical, sha256 verified after each):
| Probe | Mutation | Result |
|-------|----------|--------|
| M1 | Neutralize latest-wins coalescing | **ASSERTION-FAILURE (1 failed)** |
| M2 | Break controller teardown ownership | **ASSERTION-FAILURE (1 failed)** |
| M3 | Synchronous infinite loop (hang) | **TIMEOUT (bounded 30s, rc=137) — reported separately** |
Timeout is reported separately from deterministic assertion failures. Final sha256
`enhanced-select.ts` + controller == baseline after every probe. Post-restore re-run of new spec +
`phase-2e-acknowledged-data-loading.spec.ts`: **27 passed**.

## 6. Performance (C6) — Chromium, R6A vs R5C parent
Acknowledged round-trip harness (`tests/performance/w1-r6a-acknowledged-request-bench.spec.ts`).
Identical request counts (21) and DOM nodes (20) at N=100 / 1k / 10k; latency p50 within noise
(0.2 / 0.2 / 0.4 ms both revisions; p95 identical to ~0.1 ms). No material regression — this is a
structure-preserving extraction, not a speed claim.

## 7. Regression gates (C7) — vs parent 6c97ebc
| Gate | Result |
|------|--------|
| Full build | exit 0 (coreBundle restored, never staged) |
| Core unit | **88 files / 1291 passed / 1 skipped** (parent 87/1285/1; +1 file/+6 = new spec) |
| Data-loading | 48/48 |
| SSR | 10/10 |
| Contracts | 73 / 6 skipped |
| tsc root / core | **31 / 53** (baselines; zero new errors in touched files) |
| Lint | 0 errors / 6 pre-existing warnings |
| Browser parity (acknowledged) | identical request/node counts + latency within noise at 100/1k/10k |
Skips unchanged. Public APIs/events unchanged. Default (legacy) data loading unchanged. Guarded scope
untouched: guarded virtualization + render-planning + dom-realizer + render-scheduler files UNCHANGED;
only `enhanced-select.ts` modified (tracked); new files are additive.

## 8. Acceptance criteria
1. Coordinator remains sole request authority ✔ (not relocated/duplicated).
2. One explicit orchestration owner for acknowledged glue ✔.
3. Selection/active identity engine-owned, unchanged ✔.
4. Default (legacy) data loading + public API/events unchanged ✔.
5. Deferred/coalesced intent semantics (latest-wins query, deferred start/config, retry-from-canonical-snapshot) preserved exactly ✔.
6. Teardown cancels coordinator and resets presentation flags deterministically ✔.
7. All test seams keep working at the same member path ✔.
8. Browser + deterministic tests ✔; bounded mutation probes with timeout reported separately ✔.
9. No material perf regression ✔. No public API/dep/version/adapter change ✔.
10. One focused local commit + reproducible evidence ✔.

## 9. Remaining risks / watchpoints
- Compatibility accessors preserve the private test contract; if a later wave migrates the harness to
  `_acknowledged.*` directly, the forwarding accessors can be removed.
- The controller owns *orchestration* only; any future change that would move identity/generation/
  pagination into it must re-open a coordinator-authority review (this is the explicit boundary).
- Perf harness validates the acknowledged round-trip behaviorally; a future change to projection
  ordering should add an explicit request-order assertion beyond count parity.

## 10. Evidence
All reproducible artifacts under `docs/architecture/recovery/w1-r6a/evidence/`:
`00-baseline.txt`, `01-stepC2-ownership-map.md`, `02-stepC3-C4-extraction.md`,
`03-stepC5-tests-mutations.md`, `04-stepC6-performance.md`, `05-stepC7-regression.txt`,
`perf-w1-r5c-parent.json`, `perf-w1-r6a.json`.
