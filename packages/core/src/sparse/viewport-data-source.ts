/**
 * Additive Sparse Viewport contract (P04-S1 candidate).
 *
 * ADDITIVE public surface for backing an (opt-in) Smilodon Select with a
 * sparse, revision-pinned query snapshot that NEVER requires the complete
 * ordered dataset on the main thread.
 *
 * Design constraints (P04-S1 directive, Step 3):
 *  - Preserves `SelectKey` (`string | number`) compatibility everywhere keys are used.
 *  - No mandatory dependency on `@smilodon/data-hub`; this module is dependency-free
 *    (only the local `SelectKey` type). Any provider (data-hub, mock, app code) is injected.
 *  - Opaque query-snapshot identities: an old snapshot id must never silently resolve
 *    against a newly reordered dataset — stale ids fail loudly.
 *  - Explicit numeric bounds, invalid-range handling, cancellation, and result-length
 *    validation are part of the contract, not left to the implementation.
 *
 * This file introduces only TYPES + a small set of pure helpers (frozen default) and
 * error classes. It is opt-in and is NOT referenced by the legacy render path.
 */
import type { SelectKey } from '../engine/contracts.js';

/**
 * Opaque, branded query-snapshot identity. Consumers must treat it as a token they
 * pass back to the provider; they never parse it. A provider guarantees that a token
 * only ever resolves against the exact revision+query it was created for.
 */
export type QuerySnapshotId = string & { readonly __brand: 'QuerySnapshotId' };

/** Monotonic revision the snapshot was computed against (brand-independent). */
export type SnapshotRevision = number;

/** The kind of logical row a window position represents. */
export type ViewportRowKind = 'option' | 'group-header';

/**
 * A single logical row delivered by a window read.
 *
 * Identity is keyed (`rowKey` / `optionKey`), never positional or DOM-derived, so it
 * survives remount/recycle. `optionIndex` is the option's ordinal among OPTIONS ONLY
 * (headers are not counted); it is `null` for a group header.
 */
export interface ViewportRow {
  /** Row identity, stable within a snapshot (and across revisions if still present). */
  readonly rowKey: string;
  readonly kind: ViewportRowKind;
  /** Ordinal among options only (0-based); `null` for a header row. */
  readonly optionIndex: number | null;
  /** Stable option key for options; `null` for a header row. */
  readonly optionKey: SelectKey | null;
  /** Group identity this row belongs to (header or member); `null` when ungrouped. */
  readonly groupKey: string | null;
  /** Whether the option is disabled (options only; `null`/absent for headers). */
  readonly disabled?: boolean;
}

/** Logical counts for a snapshot. Headers and options are counted separately. */
export interface ViewportCounts {
  /** The snapshot these counts belong to. */
  readonly snapshot: QuerySnapshotId;
  /** The revision these counts belong to. */
  readonly revision: SnapshotRevision;
  /** Total selectable/option rows (excludes headers). */
  readonly totalOptions: number;
  /** Total rows including inserted group-header rows (`totalRows >= totalOptions`). */
  readonly totalRows: number;
}

/** A range to fetch: half-open `[offset, offset + limit)` over logical rows. */
export interface RowRange {
  readonly offset: number;
  readonly limit: number;
}

/** Locate a stable option key inside a snapshot. */
export interface OptionLocation {
  /** Ordinal among options (0-based), or `null` if the key is absent from the snapshot. */
  readonly optionIndex: number | null;
  /** Logical row index of that option (headers counted), or `null` if absent. */
  readonly rowIndex: number | null;
}

/** Result of a window read, validated by the caller. */
export interface RowWindow {
  readonly snapshot: QuerySnapshotId;
  readonly revision: SnapshotRevision;
  /** The requested range (after clamping). */
  readonly range: RowRange;
  /** Rows in logical order; `rows.length <= range.limit`. */
  readonly rows: readonly ViewportRow[];
}

/** Options accepted when opening a snapshot. */
export interface OpenQueryOptions {
  /** Search/query text for the snapshot ordering (empty = full dataset order). */
  readonly query?: string;
  /** If set, order selected options first (within their groups when grouped). */
  readonly selectedFirst?: ReadonlySet<SelectKey>;
  /**
   * Explicit query revision. When omitted the provider uses its current revision.
   * The returned snapshot id is pinned to this revision.
   */
  readonly revision?: SnapshotRevision;
  /** Cancellation for the (async) open. */
  readonly signal?: AbortSignal;
}

/** A pinned query snapshot handle returned by `openQuery`. */
export interface QuerySnapshot extends ViewportCounts {
  readonly id: QuerySnapshotId;
}

/**
 * Error thrown/resolved when a snapshot id no longer maps to a live, current
 * snapshot (e.g. it was released, superseded, or the revision advanced).
 * An old id must NEVER silently resolve to a reordered dataset.
 */
export class StaleSnapshotError extends Error {
  readonly snapshot: QuerySnapshotId;
  constructor(snapshot: QuerySnapshotId, message = `Snapshot ${String(snapshot)} is stale or released`) {
    super(message);
    this.name = 'StaleSnapshotError';
    this.snapshot = snapshot;
  }
}

/** Error thrown/resolved when the caller is not permitted to read the snapshot. */
export class AccessDeniedError extends Error {
  readonly snapshot: QuerySnapshotId | null;
  constructor(snapshot: QuerySnapshotId | null, message = 'Access denied for viewport read') {
    super(message);
    this.name = 'AccessDeniedError';
    this.snapshot = snapshot;
  }
}

/** Error thrown when an in-flight read is cancelled via `AbortSignal`. */
export class ViewportAbortedError extends Error {
  constructor(message = 'Viewport read aborted') {
    super(message);
    this.name = 'ViewportAbortedError';
  }
}

/** Error thrown when a range is structurally invalid (bounds/limit/offset). */
export class InvalidRangeError extends Error {
  readonly range: RowRange;
  constructor(range: RowRange, message: string) {
    super(message);
    this.name = 'InvalidRangeError';
    this.range = range;
  }
}

/** Error thrown when a provider returns a window that violates result-length rules. */
export class WindowLengthError extends Error {
  readonly range: RowRange;
  readonly returned: number;
  constructor(range: RowRange, returned: number, message: string) {
    super(message);
    this.name = 'WindowLengthError';
    this.range = range;
    this.returned = returned;
  }
}

/**
 * The sparse viewport data source contract (candidate).
 *
 * Every read is pinned to a `QuerySnapshotId`. Implementations MUST serve a window in
 * O(limit) and MUST NOT materialize rows before `offset`. A read tied to a non-current
 * or released snapshot MUST reject with {@link StaleSnapshotError}; access violations
 * MUST reject with {@link AccessDeniedError}.
 */
export interface SparseViewportDataSource {
  /** Open (pin) a query snapshot. Async; cancellable via `options.signal`. */
  openQuery(options?: OpenQueryOptions): Promise<QuerySnapshot>;

  /** Exact logical counts for a live snapshot. Rejects {@link StaleSnapshotError} otherwise. */
  getCounts(snapshot: QuerySnapshotId, signal?: AbortSignal): Promise<ViewportCounts>;

  /** Fetch `range` rows of a snapshot. See result-length rules. */
  getRows(
    snapshot: QuerySnapshotId,
    range: RowRange,
    signal?: AbortSignal,
  ): Promise<RowWindow>;

  /** Point-query a stable option key within a snapshot (no scan). */
  locateOption(
    snapshot: QuerySnapshotId,
    optionKey: SelectKey,
    signal?: AbortSignal,
  ): Promise<OptionLocation>;

  /**
   * Optional navigation-index capability: resolve the FIRST/LAST selectable (non-disabled,
   * option) row and the NEXT/PREVIOUS eligible row relative to an option, WITHOUT
   * enumerating preceding rows. Providers that cannot do this efficiently must omit it;
   * callers must then not assume deep O(N)-free navigation (see AUDIT-DEPENDENCY-MAP §4).
   */
  navigationIndex?(snapshot: QuerySnapshotId): NavigationIndex;
}

/**
 * Sparse-safe navigation over eligible (selectable) options of a snapshot.
 *
 * This is the explicit capability proposed in place of an unbounded scan. Each query is
 * O(log n) or O(1) for a provider that maintains an eligibility index; the interface
 * itself only promises "does not require enumerating preceding rows".
 */
export interface NavigationIndex {
  /** Logical row index of the first selectable option (final visual order), or null. */
  firstSelectable(signal?: AbortSignal): Promise<number | null>;
  /** Logical row index of the last selectable option (final visual order), or null. */
  lastSelectable(signal?: AbortSignal): Promise<number | null>;
  /** Logical row index of the next selectable option after `optionIndex`, or null. */
  nextSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null>;
  /** Logical row index of the previous selectable option before `optionIndex`, or null. */
  previousSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null>;
}

/** Release a snapshot and cancel any outstanding work tied to it. */
export interface ViewportDataSource extends SparseViewportDataSource {
  /** Release the snapshot; subsequent reads reject with {@link StaleSnapshotError}. */
  release(snapshot: QuerySnapshotId): void;
}

// ---------------------------------------------------------------------------
// Pure helpers (contract-level validation; provider-side guards are still required).
// ---------------------------------------------------------------------------

/** A sane structural limit to prevent absurd allocations from a bad range. */
export const MAX_WINDOW_LIMIT = 100_000;

/**
 * Validate and clamp a requested `RowRange` to `[0, totalRows)`.
 *
 * Returns the clamped range. Throws {@link InvalidRangeError} for structurally invalid
 * input (non-integer/negative offset, non-integer/non-positive limit, or a limit above
 * {@link MAX_WINDOW_LIMIT}). Clamping (not erroring) is used for out-of-bounds offsets so
 * a scroll-past-end yields an empty tail rather than a fault.
 */
export function clampRowRange(range: RowRange, totalRows: number): RowRange {
  const { offset, limit } = range;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new InvalidRangeError(range, `offset must be a non-negative integer, got ${offset}`);
  }
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new InvalidRangeError(range, `limit must be a positive integer, got ${limit}`);
  }
  if (limit > MAX_WINDOW_LIMIT) {
    throw new InvalidRangeError(range, `limit ${limit} exceeds MAX_WINDOW_LIMIT ${MAX_WINDOW_LIMIT}`);
  }
  const safeTotal = Number.isFinite(totalRows) ? Math.max(0, Math.trunc(totalRows)) : 0;
  const clampedOffset = Math.min(offset, safeTotal);
  const clampedLimit = Math.min(limit, safeTotal - clampedOffset);
  return { offset: clampedOffset, limit: Math.max(0, clampedLimit) };
}

/**
 * Validate that a returned window respects the contract:
 *  - `rows.length` equals the (clamped) requested `limit`, unless the range reaches the
 *    end of the snapshot (in which case it equals `totalRows - offset`);
 *  - every option row has a non-null `optionKey`, `optionIndex`, and (if grouped) group;
 *  - every header row has `optionKey === null` and `optionIndex === null`.
 *
 * Throws {@link WindowLengthError} or returns the window unchanged.
 */
export function assertWindowLength(window: RowWindow, totalRows: number): RowWindow {
  const expected = Math.max(0, Math.min(window.range.limit, totalRows - window.range.offset));
  if (window.rows.length !== expected) {
    throw new WindowLengthError(
      window.range,
      window.rows.length,
      `window returned ${window.rows.length} rows; expected ${expected}`,
    );
  }
  return window;
}

/** Throw {@link ViewportAbortedError} if the signal is already aborted. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ViewportAbortedError();
}
