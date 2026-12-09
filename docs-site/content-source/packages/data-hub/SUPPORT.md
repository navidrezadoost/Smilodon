# @smilodon/data-hub — Capability Inventory & Support Policy (1.0.0 GA)

This document is the authoritative statement of **what is in a 1.0.0 release surface**, at what
**stability level**, under what **support commitment**, and **where the responsibility boundaries
are** the host must honour. It complements the single-file `README.md` (WP F).

## 1. Stability tiers

Every export is annotated in source with a stability tag and classified here.

| Tier | Tag | Commitment |
|------|-----|------------|
| **Stable** | `@stable` | SemVer-guarded public API. Breaking changes require a major bump. Behaviour documented here is contractual. |
| **Provisional** | `@provisional` | Public and intended for use, but the shape may change in a minor. Safe to depend on today; expect tuning. |
| **Internal** | `@internal` | Not part of the supported surface. May change without notice. Imported only by the package and its first-party adapters. |
| **Testing** | `@testing` | Test-only helper (e.g. mock backends). **Never** enters a production import graph. Imported only from `src/**/testing.ts`. |

Underlying-data behaviours that depend on the host (browser, server auth, transport) are
**host-transport responsibility** unless explicitly stated otherwise — see §5.

## 2. Capability inventory

### 2.1 Foundation — `@stable`
- `errors` (`DataHubError` and subclasses incl. `AccessDeniedError`, `RevokedError`,
  `PublicationAbortedError`, `SyncAccessBlockedError`, `SyncProtocolError`, …)
- `types` (`DatasetRef`, `SnapshotChunk`, `StoredRecord`, …)
- `config` (normalization policy ids, defaults)
- `environment` (runtime capability probes)
- `normalize` (`normalize`, `normalizeString`, `policyFor`, `isPrefixMatch`, `isExactMatch`,
  `isIndexStale`, `FA_POLICY`, `AR_POLICY`, `EN_POLICY`) + `ScriptPreset`, `KafCanonical`,
  `NormalizationPolicy`, `NormalizedText`

### 2.2 Persistence — `@stable`
- `IdbStore` (`readPage`, `streamOrdered`, `listManifests`, `getManifest`, `getDb`, lifecycle)
  + `IdbStoreOptions`, `ManifestRecord`, `PageReadOptions`, `PageReadResult`, `PageScanStats`
- `SnapshotInstaller` (`install`, `applyDelta`, `reclaimRetired`, `getActive`, `listRevisions`)
  + `InstallResult`, `InstallerOptions`, `ApplyDeltaOptions`, `DeltaApplyResult`, `DeltaOp`,
  `ReclaimStatus`, `ReclaimOptions`, `ReclaimResult`
- `CURRENT_SCHEMA_VERSION`
- Integrity helpers: `fnv1a32`, `digestChunk`, `digestChunks`, `stableStringify`

### 2.3 Access gate & authorization — `@stable`
- `AccessGate` (`unlock`, `rearm`, `lock`, `revoke`, `currentGrant`, `currentState`, `allows`)
  + `AccessGrant`, `AccessState`, `AccessGateOptions`
- `ScopedHub` (scope-bound entry points; fails closed while locked)
- `captureAuthorization` + `OperationAuthorization`, `OperationAuthorizationSnapshot`
  (SEC-01 async operation-authorization boundary).

### 2.4 Transport & worker — `@stable` (wire) / `@provisional` (worker bridge)
- `ByteBudget`, `HostTransport`/`ChunkSource`/`TransportRequest`/`TransportResponse`
- `BoundedQueue`
- `StreamDownloader`, `createHttpChunkSource` + options
- `WorkerBridge` + `WorkerBridgeOptions`, `WorkerLike` — **`@provisional`** (browser worker
  plumbing; wire shapes stable, bridging ergonomics may tune)
- Worker wire protocol types (`WorkerRequest`, `WorkerResponse`, `WorkerRequestType`,
  `WorkerSuccess`, `WorkerFailure`, `WorkerChunkMessage`) — **`@provisional`**
- Module worker bundle `dist/worker.mjs` — CSP-safe ES module worker (see §4)

### 2.5 Bootstrap & cache reuse — `@stable`
- `bootstrap`, `decideReuse`, `getCachedManifest`, `lastGoodRevision`, `manifestProbeUrl`
  + `BootstrapOutcome`, `BootstrapDecision`, `BootstrapOptions`, `BootstrapResult`,
  `CachedManifest`, `SnapshotProvider`

### 2.6 Search runtime — `@stable`
- SPI: `SearchEngineAdapter`, `SearchIndex`, `SearchCapabilities`, `SearchQueryOptions`, etc.
  + `policyId`
- Built-in engines: `indexeddbRangeEngine`, `createWorkerScanEngine`, `createModuleScanWorkerFactory`
- `IndexRegistry`, `sameIdentity`, `rowKeys`
- `createHubSearch` + `HubSearch`

### 2.7 Sparse viewport provider — `@provisional`
Opt-in, additive module mirroring the Core `@smilodon/core/sparse` `ViewportDataSource` contract
structurally (zero `@smilodon/*` runtime dependency).
- `DataHubSparseProvider`, `DataHubNavigationIndex`, `toP04S1NavigationIndex`
- Projection/build: `buildNavProjection`, `createPhasedBuild`, `buildNavProjectionOffThread`,
  `createModuleNavWorkerFactory`, `readNavProjection`, `writeNavProjection`,
  `writeNavProjectionIfLive`, `classifyNavWrite`, `gcNavProjections`
- Structural contract types: `ViewportRow`, `RowWindow`, `QuerySnapshot`, `SparseViewportDataSource`,
  `ViewportDataSource`, `NavigationIndex`, … and error types `StaleSnapshotError`,
  `ViewportAbortedError`, `InvalidRangeError`, `WindowLengthError`
- **Provisional** because it tracks an evolving Core viewport contract; the provider's own
  constructor/options are stable but the mirrored structural surface follows Core.

### 2.8 Synchronization — `@stable` (core) / `@provisional` (SSE, triggers, idle-GC ergonomics)
- `SyncStateMachine` (`SyncState`, `TransitionEvent`, `SyncStateListener`)
- `SyncCoordinator` (`SyncStrategy`, `StrategyRunContext`, `StrategyOutcome`, options,
  `PostPublishGcContext`, `PostPublishGcEvent`)
- Identity/results: `syncIdentityKey`, `SyncIdentity`, `SyncResult`, `SyncCommitResult`,
  `SyncNoChangeResult`, `SyncAccessBlockedResult`, `SyncFailedResult`, `FreshnessState`, …
- Backends: `SyncBackend`, `HostTransportBackend` (`HostTransportBackendOptions`), checkpoint
  & response types
- Policies: `SnapshotOncePolicy`, `SnapshotTtlPolicy`, `ConditionalSnapshotPolicy`,
  `IncrementalSincePolicy`, `VersionedDeltaPolicy`, `makePolicy`, `makeStrategyResolver`
  + option types
- Wire protocol: `PROTOCOL_VERSION`, `HEADERS`, path helpers, `validate*`, `chunksFromWire`,
  `Wire*` body types
- Revision consistency: `RevisionTracker`, `RevisionChangedSignal`, `IncompatibleRevisionError`,
  `assertRevisionMatches`, `assertConsistentRevisions`, `refSyncIdentityKey`
- Freshness: `FreshnessMonitor`, `assessFreshness`, `accessStatus`
- Cross-tab: `TabLocks`, `RevisionChannel`, `LeaseRegistry`, `CrossTabCoordinator`, `createCrossTab`
- Leader failover & GC: `LeaderStateMachine`, `LeaderEpoch`, `LeaderCoordinator`,
  `StaleLeadershipError`, `NotLeaderError`, `createLeaderCoordinator`, `runLeaderGc`,
  `createLeaderGatedGcHook`
- **`@provisional`**: `ServerSentNotifications`/`parseChangeNotification`/`CHANGE_EVENT_NAME`
  (SSE), `SyncTriggerScheduler`/`identityToRef`/`observeRevisionOnCommit` (triggers),
  `IdleGcScheduler`/`createIdleGcScheduler` (idle GC) — public and supported, but their
  scheduling ergonomics and event payloads may tune in a minor.

### 2.9 Testing entrypoint — `@testing`
`src/sync/testing.ts` exports `MockSyncBackend`, `mockNetworkError`, `truncatedSnapshotOutcome`
and their types. **Not** re-exported from `src/index.ts`; must be imported from the testing
sub-path so the deterministic mock can never enter a production import graph.

## 3. Explicitly NOT part of the 1.0.0 surface
- Any `src/**` module not reachable through `src/index.ts` or a documented sub-entry
  (`sync/testing.ts`, `dist/worker.mjs`). Deep imports of internal files are `@internal` and
  unsupported.
- The `MockSyncBackend` from the production entry point (intentionally omitted).

## 4. Distribution surface
- `dist/index.mjs` (ESM) and `dist/index.cjs` (CJS) — main library.
- `dist/types/index.d.ts` — TypeScript declarations.
- `dist/worker.mjs` — CSP-safe ES module worker (no `eval`/`new Function`/Blob worker).
- `package.json` `exports` maps `.` to the above; `files` ships `dist` + `README.md`.

## 5. Host-transport & security responsibility boundaries
These are **explicitly the host's responsibility**; the package does not and cannot provide them:

1. **Server-side authorization.** `AccessGate`/`ScopedHub`/operation-authorization are a
   **client-side** gate. They prevent the package from acting on obsolete/revoked state
   *within the tab*, but they are **not** a substitute for server-side authorization and
   **do not** protect against same-origin JavaScript. The server must re-authorize every request.
2. **Credential transport.** The access API carries only scope identity + epoch; **no
   credentials flow through the data-hub API**. The host attaches credentials in its
   `HostTransport` implementation. The worker never receives credentials (it uses a host
   transport bridge forwarded by the main thread).
3. **TLS / CORS / CSRF / cookie policy.** Provided by the host HTTP layer.
4. **Audit logging of network traffic.** The package does not log request/response bodies;
   hosts wishing to audit must do so in their transport.
5. **Storage-at-rest policy.** IndexedDB persistence is stored as given; encryption-at-rest, if
   required, is a host/browser responsibility.
6. **Data retention & deletion orchestration.** `reclaimRetired` reclaims *obsolete revisions*;
   eliminating a dataset entirely from the host's storage is a host decision.
