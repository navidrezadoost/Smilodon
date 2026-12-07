/**
 * P04-S2 — Data Hub sparse viewport module (opt-in, additive).
 *
 * A real `@smilodon/data-hub` provider for the Core `@smilodon/core/sparse` viewport:
 * revision-consistent random-access queries + eligibility-aware navigation over real IndexedDB,
 * built lazily from a persisted navigation projection (never paging through predecessors).
 *
 * Zero `@smilodon/*` runtime dependency is preserved: the Core contract is mirrored
 * structurally in `spi.ts`. Inject a {@link DataHubSparseProvider} where a
 * `ViewportDataSource` is expected.
 *
 * @provisional — provider constructor/options are stable; the mirrored Core viewport
 * structural surface tracks the evolving Core contract (see SUPPORT.md §2.7).
 */

export type {
  SelectKeyLike,
  QuerySnapshotId,
  SnapshotRevision,
  ViewportRowKind,
  ViewportRow,
  ViewportCounts,
  RowRange,
  OptionLocation,
  RowWindow,
  OpenQueryOptions,
  QuerySnapshot,
  NavigationIndex,
  SparseViewportDataSource,
  ViewportDataSource,
} from './spi';
export {
  StaleSnapshotError,
  ViewportAbortedError,
  InvalidRangeError,
  WindowLengthError,
  clampRowRange,
  throwIfAborted,
  MAX_WINDOW_LIMIT,
} from './spi';
// NOTE: access failures surface as the module's existing `AccessDeniedError` (from `../errors`),
// so callers have ONE access-denied error type (`code: 'ACCESS_DENIED'`).

export type {
  NavProjectionData,
  DataHubNavigationTarget,
  DataHubNavCounts,
} from './nav-projection';
export {
  isHeaderRow,
  eligibleRank,
  targetOf,
  seekEligibleFromRow,
  locateKeyInProjection,
} from './nav-projection';

export type { SourceRecord, NavBuildConfig } from './nav-build';
export { buildNavProjection, fingerprintOf, fnv1a32Hex, createPhasedBuild } from './nav-build';
export type { PhasedBuild } from './nav-build';

export type {
  OffThreadBuildOptions,
  OffThreadBuildReport,
  BuildExecution,
  NavBuildWorker,
  NavBuildWorkerFactory,
  SerializableNavBuildRequest,
  SerializablePredicateDescriptors,
} from './offthread-build';
export {
  buildNavProjectionOffThread,
  createModuleNavWorkerFactory,
  lastBuildReport,
  runBuildNavProjectionRequest,
  deserializeConfig,
} from './offthread-build';

export type { NavProjectionRecord, NavWriteVerdict } from './nav-store';
export {
  projectionId,
  readNavProjection,
  writeNavProjection,
  writeNavProjectionIfLive,
  classifyNavWrite,
  gcNavProjections,
} from './nav-store';

export { DataHubNavigationIndex, toP04S1NavigationIndex } from './data-hub-navigation-index';

export { DataHubSparseProvider } from './data-hub-sparse-provider';
export type {
  DataHubSparseProviderOptions,
  ProviderQueryConfig,
  NavBuildPolicy,
} from './data-hub-sparse-provider';
