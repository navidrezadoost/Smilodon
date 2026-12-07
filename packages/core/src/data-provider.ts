/**
 * Sparse viewport data-provider contract (types-only).
 *
 * ADDITIVE, TYPES-ONLY public subpath (`@smilodon/core/data-provider`) per ADR-001 D3 and
 * P01 gate decision D2 (V2-GATE-002: ACCEPT keep-in-Core). This module contains ONLY type
 * declarations — no runtime values, classes, or functions — so it compiles to an empty module
 * and introduces no runtime edge or bundle weight. Core consumes this interface structurally;
 * the implementation is injected by the application or by `@smilodon/data-hub`.
 *
 * This file duplicates the minimal identity/revision types that Data Hub also defines
 * independently (D1) so there is no runtime coupling; the two are structurally identical and
 * verified by the package-boundary spike.
 */

/** Monotonic revision; readers pin every request to the revision they were computed against. */
export type Revision = number & { readonly __brand: 'Revision' };

/** What kind of row a viewport position represents. */
export type RowKind = 'option' | 'group-header';

/** A single row returned by a windowed read (identity is keyed, never positional/DOM). */
export interface ViewportRow {
  /** Row identity, stable across DOM recycling (and across revisions if still present). */
  readonly rowKey: string;
  readonly kind: RowKind;
  /** Logical option index (options only); null for a header row. */
  readonly optionIndex: number | null;
  /** Stable option key (options only); null for a header row. */
  readonly optionKey: string | null;
  /** Group id this row belongs to (header or member). */
  readonly groupKey: string | null;
}

/** The pinned snapshot metadata for the current query result. */
export interface ViewportSnapshot {
  /** The revision the counts below belong to. */
  readonly revision: Revision;
  /** Total logical options in the current query result. */
  readonly totalOptions: number;
  /** Total rows including inserted group-header rows (`totalRows >= totalOptions`). */
  readonly totalRows: number;
}

/** A row height measurement reported back by the viewport (geometry feedback). */
export interface RowMeasurement {
  readonly rowKey: string;
  readonly heightPx: number;
}

/**
 * Sparse, revision-pinned data source. Implementations MUST serve windows in O(limit) and
 * MUST NOT materialize rows before `offset`. A read pinned to a non-current revision is
 * rejected as stale — never silently mixed.
 */
export interface ViewportDataSource {
  /** Current pinned snapshot; null before the first build. */
  snapshot(): ViewportSnapshot | null;

  /** Return rows [offset, offset+limit) of the given revision. */
  getRowWindow(
    revision: Revision,
    offset: number,
    limit: number,
  ): Promise<readonly ViewportRow[]>;

  /** Map a stable option key to its logical option index, or null if absent. */
  locateOption(revision: Revision, optionKey: string): Promise<number | null>;

  /** Map a logical option index to its row index (headers counted). */
  optionIndexToRowIndex(revision: Revision, optionIndex: number): Promise<number | null>;

  /** Acknowledge rows measured by the viewport (height feedback). No-op for fixed-height. */
  measureRows?(revision: Revision, rows: readonly RowMeasurement[]): void;
}
