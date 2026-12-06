/**
 * `@smilodon/core/sparse` — ADDITIVE opt-in sparse viewport entry (P04-S1 candidate).
 *
 * This entry is NOT re-exported from the main `@smilodon/core` index: importing it is an
 * explicit opt-in and adds no weight to the default bundle. It is dependency-free (no
 * `@smilodon/data-hub` requirement); providers are injected.
 *
 * It intentionally exports NO test-only mock (see `src/sparse/testing/`).
 */
export {
  // contract + errors + helpers
  StaleSnapshotError,
  AccessDeniedError,
  ViewportAbortedError,
  InvalidRangeError,
  WindowLengthError,
  clampRowRange,
  assertWindowLength,
  throwIfAborted,
  MAX_WINDOW_LIMIT,
} from './viewport-data-source.js';
export type {
  QuerySnapshotId,
  SnapshotRevision,
  ViewportRowKind,
  ViewportRow,
  ViewportCounts,
  RowRange,
  RowWindow,
  OptionLocation,
  OpenQueryOptions,
  QuerySnapshot,
  SparseViewportDataSource,
  ViewportDataSource,
  NavigationIndex,
} from './viewport-data-source.js';

export {
  SparseViewportController,
} from './sparse-viewport-controller.js';
export type {
  ScrollAnchor,
  MaterializedWindow,
  GeometryIndex,
  SparseViewportOptions,
} from './sparse-viewport-controller.js';

export {
  FixedHeightGeometry,
  FenwickGeometry,
  SparseHeightGeometry,
} from './geometry.js';

export {
  SparseMeasuredGeometry,
} from './measured-geometry.js';
export type { SparseMeasuredGeometryOptions } from './measured-geometry.js';

export {
  ScrollAnchorCoordinator,
} from './scroll-anchor.js';
export type {
  AnchorState,
  AnchorRowResolver,
  AnchorGeometry,
  AnchorReconciliation,
  ScrollAnchorCoordinatorOptions,
} from './scroll-anchor.js';

export {
  ResizeObserverMeasurementAdapter,
} from './resize-observer-adapter.js';
export type {
  ResizeObserverLike,
  ResizeObserverCtor,
  RowHandle,
  ResizeObserverMeasurementAdapterOptions,
} from './resize-observer-adapter.js';

export {
  SparseNavigator,
  NavigationUnavailableError,
} from './sparse-navigation.js';
export type { RowTarget } from './sparse-navigation.js';

export {
  isValidHeight,
  sanitizeMeasurements,
} from './measurement.js';
export type {
  RowMeasurement,
  MeasurementBatch,
  MeasurementApplyResult,
  GeometryController,
} from './measurement.js';
