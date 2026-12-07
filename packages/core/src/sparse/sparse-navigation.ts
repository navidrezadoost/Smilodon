/**
 * P04-S1 Step 6 — Sparse deep random-access navigation.
 *
 * Resolves movement to first / last selectable option and — crucially — the "End" target
 * in the FINAL VISUAL ORDER without enumerating preceding rows. It relies on the provider's
 * explicit {@link NavigationIndex} capability (see viewport-data-source.ts). If a provider
 * does not offer it, this module does NOT silently fall back to an unbounded scan: it
 * throws {@link NavigationUnavailableError} so callers can report the limitation.
 *
 * The controller (sparse-viewport-controller.ts) only ever holds a materialized window;
 * these operations return LOGICAL ROW INDICES which the caller turns into a scroll offset
 * (via geometry) and a window seek, never a full-array scan.
 */
import type {
  NavigationIndex,
  SparseViewportDataSource,
  QuerySnapshotId,
} from './viewport-data-source.js';

/** Raised when a provider cannot serve navigation without an O(N) scan. */
export class NavigationUnavailableError extends Error {
  constructor(message = 'Provider has no navigation-index capability; deep navigation would require an unbounded scan') {
    super(message);
    this.name = 'NavigationUnavailableError';
  }
}

/** A logical row index target (headers counted). */
export interface RowTarget {
  readonly rowIndex: number;
}

export class SparseNavigator {
  private readonly nav: NavigationIndex;

  constructor(dataSource: SparseViewportDataSource, snapshot: QuerySnapshotId) {
    const nav = dataSource.navigationIndex?.(snapshot);
    if (!nav) throw new NavigationUnavailableError();
    this.nav = nav;
  }

  /** Logical row of the first selectable option (final visual order). */
  async firstRow(): Promise<RowTarget | null> {
    const row = await this.nav.firstSelectable();
    return row === null ? null : { rowIndex: row };
  }

  /** Logical row of the last selectable option (final visual order) — the End target. */
  async lastRow(): Promise<RowTarget | null> {
    const row = await this.nav.lastSelectable();
    return row === null ? null : { rowIndex: row };
  }

  /** Next selectable option's row after `optionIndex`, skipping disabled options + headers. */
  async nextRow(optionIndex: number): Promise<RowTarget | null> {
    const row = await this.nav.nextSelectable(optionIndex);
    return row === null ? null : { rowIndex: row };
  }

  /** Previous selectable option's row before `optionIndex`. */
  async previousRow(optionIndex: number): Promise<RowTarget | null> {
    const row = await this.nav.previousSelectable(optionIndex);
    return row === null ? null : { rowIndex: row };
  }
}
