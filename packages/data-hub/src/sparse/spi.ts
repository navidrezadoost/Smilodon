/**
 * P04-S2 — Structural mirror of the Core `@smilodon/core/sparse` contract.
 *
 * Data Hub keeps a literal zero-`@smilodon/*` runtime dependency (D1). To provide a
 * `ViewportDataSource` without importing Core, these are structural, TypeScript-only
 * declarations whose field names/shapes match `core/src/sparse/viewport-data-source.ts`.
 * Because TypeScript is structural, a `DataHubSparseProvider` typed here is assignable to the
 * Core contract at the injection site — no runtime coupling, no duplicated logic.
 *
 * Keep this file in lock-step with the Core contract; the P04-S2 tests assert compatibility by
 * assigning a provider to the Core interface (type-level) and exercising it end-to-end.
 */

/** Option key/value identity (Core `SelectKey` is `string | number`; Data Hub keys are strings). */
export type SelectKeyLike = string | number;

export type QuerySnapshotId = string & { readonly __brand: 'QuerySnapshotId' };
export type SnapshotRevision = number;
export type ViewportRowKind = 'option' | 'group-header';

export interface ViewportRow {
  readonly rowKey: string;
  readonly kind: ViewportRowKind;
  readonly optionIndex: number | null;
  readonly optionKey: SelectKeyLike | null;
  readonly groupKey: string | null;
  readonly disabled?: boolean;
}

export interface ViewportCounts {
  readonly snapshot: QuerySnapshotId;
  readonly revision: SnapshotRevision;
  readonly totalOptions: number;
  readonly totalRows: number;
}

export interface RowRange {
  readonly offset: number;
  readonly limit: number;
}

export interface OptionLocation {
  readonly optionIndex: number | null;
  readonly rowIndex: number | null;
}

export interface RowWindow {
  readonly snapshot: QuerySnapshotId;
  readonly revision: SnapshotRevision;
  readonly range: RowRange;
  readonly rows: readonly ViewportRow[];
}

export interface OpenQueryOptions {
  readonly query?: string;
  readonly selectedFirst?: ReadonlySet<SelectKeyLike>;
  readonly revision?: SnapshotRevision;
  readonly signal?: AbortSignal;
}

export interface QuerySnapshot extends ViewportCounts {
  readonly id: QuerySnapshotId;
}

export interface NavigationIndex {
  firstSelectable(signal?: AbortSignal): Promise<number | null>;
  lastSelectable(signal?: AbortSignal): Promise<number | null>;
  nextSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null>;
  previousSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null>;
}

export interface SparseViewportDataSource {
  openQuery(options?: OpenQueryOptions): Promise<QuerySnapshot>;
  getCounts(snapshot: QuerySnapshotId, signal?: AbortSignal): Promise<ViewportCounts>;
  getRows(snapshot: QuerySnapshotId, range: RowRange, signal?: AbortSignal): Promise<RowWindow>;
  locateOption(
    snapshot: QuerySnapshotId,
    optionKey: SelectKeyLike,
    signal?: AbortSignal,
  ): Promise<OptionLocation>;
  navigationIndex?(snapshot: QuerySnapshotId): NavigationIndex;
}

export interface ViewportDataSource extends SparseViewportDataSource {
  release(snapshot: QuerySnapshotId): void;
}

/** Structural error mirror — the provider throws these; callers may catch by `name`. */
export class StaleSnapshotError extends Error {
  readonly snapshot: QuerySnapshotId;
  constructor(snapshot: QuerySnapshotId, message = `Snapshot ${String(snapshot)} is stale or released`) {
    super(message);
    this.name = 'StaleSnapshotError';
    this.snapshot = snapshot;
  }
}

export class ViewportAbortedError extends Error {
  constructor(message = 'Viewport read aborted') {
    super(message);
    this.name = 'ViewportAbortedError';
  }
}

export class InvalidRangeError extends Error {
  readonly range: RowRange;
  constructor(range: RowRange, message: string) {
    super(message);
    this.name = 'InvalidRangeError';
    this.range = range;
  }
}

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

/** Mirror of Core's MAX_WINDOW_LIMIT. */
export const MAX_WINDOW_LIMIT = 100_000;

/** Mirror of Core's `clampRowRange`. */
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

/** Mirror of Core's `throwIfAborted`. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ViewportAbortedError();
}
