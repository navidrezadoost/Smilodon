/**
 * `@smilodon/data-hub` — public entry point (P02).
 *
 * Optional, framework-free persistence / streaming / access-gate layer for Smilodon Select.
 * Zero `@smilodon/*` runtime dependency (D1); Core behavior is never imported or modified.
 */

// W01 — foundation
export * from './errors';
export * from './types';
export * from './config';
export * from './environment';

// W02/W03 — persistence
export { IdbStore } from './storage/idb-store';
export type {
  IdbStoreOptions,
  ManifestRecord,
  PageReadOptions,
  PageReadResult,
  PageScanStats,
} from './storage/idb-store';
export { SnapshotInstaller } from './storage/installer';
export type {
  InstallResult,
  InstallerOptions,
  ApplyDeltaOptions,
  DeltaApplyResult,
  DeltaOp,
  ReclaimStatus,
  ReclaimOptions,
  ReclaimResult,
} from './storage/installer';
export { CURRENT_SCHEMA_VERSION } from './storage/schema';
export {
  fnv1a32,
  digestChunk,
  digestChunks,
  stableStringify,
} from './storage/integrity';

// W06 — access gate
export { AccessGate } from './access/access-gate';
export type { AccessGrant, AccessState, AccessGateOptions } from './access/access-gate';
export { ScopedHub } from './access/scoped-hub';
// SEC-01 — operation authorization capture (long-running async ops re-validate inside txn)
export { captureAuthorization } from './access/operation-authorization';
export type {
  OperationAuthorization,
  OperationAuthorizationSnapshot,
} from './access/operation-authorization';

// W05 — transport + worker
export { ByteBudget } from './transport/transport';
export type {
  HostTransport,
  ChunkSource,
  TransportRequest,
  TransportResponse,
} from './transport/transport';
export { BoundedQueue } from './transport/bounded-queue';
export { StreamDownloader, createHttpChunkSource } from './transport/stream-downloader';
export type { StreamDownloaderOptions, HttpChunkSourceOptions } from './transport/stream-downloader';
export { WorkerBridge } from './transport/worker-bridge';
export type { WorkerBridgeOptions, WorkerLike } from './transport/worker-bridge';
export type {
  WorkerRequest,
  WorkerResponse,
  WorkerRequestType,
  WorkerSuccess,
  WorkerFailure,
  WorkerChunkMessage,
} from './transport/protocol';

// W07 — bootstrap + cache reuse
export {
  bootstrap,
  decideReuse,
  getCachedManifest,
  lastGoodRevision,
  manifestProbeUrl,
} from './bootstrap';
export type {
  BootstrapOutcome,
  BootstrapDecision,
  BootstrapOptions,
  BootstrapResult,
  CachedManifest,
  SnapshotProvider,
} from './bootstrap';

// Normalization (ADR-005 SPI, D9 amended)
export {
  normalize,
  normalizeString,
  policyFor,
  isPrefixMatch,
  isExactMatch,
  isIndexStale,
  FA_POLICY,
  AR_POLICY,
  EN_POLICY,
} from './normalize';
export type {
  ScriptPreset,
  KafCanonical,
  NormalizationPolicy,
  NormalizedText,
} from './normalize';

// P03 — search runtime (engine SPI, built-in engines, index registry) — all @stable
export * from './search';

// P04-S2 — sparse viewport provider (opt-in, additive; Core contract mirrored structurally)
// @provisional — provider options are stable; the mirrored Core viewport surface tracks Core.
export * from './sparse';

// P05 — synchronization, revision consistency and recovery (ADR-013)
// @stable core (state machine, coordinator, backends, policies, wire, revision, freshness,
// cross-tab, leader/GC) ; @provisional ergonomics (SSE, triggers, idle-GC) — see SUPPORT.md §2.8.
export * from './sync';
