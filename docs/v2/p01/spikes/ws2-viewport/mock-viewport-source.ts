/**
 * P01 / WS2 — deterministic MockViewportDataSource.
 *
 * Generates a synthetic collection of `totalOptions` options with an optional
 * group header inserted before every `groupEvery`-th option. Honors offset/limit
 * with O(limit) work and NEVER materializes rows before `offset`. Instruments
 * `materializedRows` so tests can prove "no preceding materialization".
 *
 * Deterministic: identical construction -> identical rows/keys. No I/O, no PRNG
 * needed (keys are derived from indices), so tests are stable across runs.
 */
import {
  asRevision,
  StaleRevisionError,
  type Revision,
  type RowMeasurement,
  type ViewportDataSource,
  type ViewportRow,
  type ViewportSnapshot,
} from './viewport-contract';

export interface MockSourceOptions {
  readonly totalOptions: number;
  /** Insert a group header before every Nth option (0 = no groups). */
  readonly groupEvery?: number;
}

export class MockViewportDataSource implements ViewportDataSource {
  readonly totalOptions: number;
  readonly groupEvery: number;
  readonly headerCount: number;
  private _revision: Revision;
  /** Cumulative count of rows ever materialized (for instrumentation). */
  materializedRows = 0;
  /** Max number of rows materialized in any single window call. */
  maxWindowMaterialized = 0;
  /** Recorded measurements (ADR-010 feedback). */
  readonly measurements = new Map<string, number>();

  constructor(opts: MockSourceOptions) {
    if (!Number.isInteger(opts.totalOptions) || opts.totalOptions < 0) {
      throw new RangeError('totalOptions must be a non-negative integer');
    }
    this.totalOptions = opts.totalOptions;
    this.groupEvery = opts.groupEvery ?? 0;
    this.headerCount = this.groupEvery > 0 ? Math.ceil(this.totalOptions / this.groupEvery) : 0;
    this._revision = asRevision(1);
  }

  snapshot(): ViewportSnapshot {
    return {
      revision: this._revision,
      totalOptions: this.totalOptions,
      totalRows: this.totalOptions + this.headerCount,
    };
  }

  /** Advance to a new revision (simulates a new query/sync delta). */
  bumpRevision(): Revision {
    this._revision = asRevision((this._revision as number) + 1);
    return this._revision;
  }

  private assertCurrent(revision: Revision): void {
    if (revision !== this._revision) throw new StaleRevisionError(revision, this._revision);
  }

  /**
   * Map a logical option index to its row index (headers counted).
   * Option `o` is in group `g = floor(o / groupEvery)`; that group's block starts
   * at row `g * (groupEvery + 1)`, header at the block's first row, so
   *   row = g*(groupEvery+1) + 1 + (o - g*groupEvery).
   */
  optionIndexToRowIndexSync(optionIndex: number): number | null {
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= this.totalOptions) return null;
    if (this.groupEvery <= 0) return optionIndex;
    const block = this.groupEvery + 1;
    const g = Math.floor(optionIndex / this.groupEvery);
    return g * block + 1 + (optionIndex - g * this.groupEvery);
  }

  /**
   * Build a single row at a given ROW index without scanning preceding rows.
   * Pure function of (rowIndex) — keyed deterministically.
   */
  private rowAt(rowIndex: number): ViewportRow {
    if (this.groupEvery <= 0) {
      return this.optionRow(rowIndex);
    }
    // Pattern per group block of size (groupEvery + 1): [header, opt, opt, ...].
    //   blockIdx = floor(r / block); within = r % block.
    //   within == 0            -> header for group blockIdx
    //   within  > 0            -> option index = blockIdx*groupEvery + (within-1)
    const block = this.groupEvery + 1;
    const groupIdx = Math.floor(rowIndex / block);
    const within = rowIndex % block;
    const groupKey = `g${groupIdx}`;
    if (within === 0) {
      return {
        rowKey: `${groupKey}#h`,
        kind: 'group-header',
        optionIndex: null,
        optionKey: null,
        groupKey,
      };
    }
    const optionIndex = groupIdx * this.groupEvery + (within - 1);
    if (optionIndex >= this.totalOptions) {
      // Unreachable given totalRows = totalOptions + headerCount, but keep defensive.
      return this.optionRow(this.totalOptions - 1);
    }
    const row = this.optionRow(optionIndex);
    return { ...row, groupKey };
  }

  private optionRow(optionIndex: number): ViewportRow {
    const optionKey = `opt:${optionIndex}`;
    return {
      rowKey: optionKey,
      kind: 'option',
      optionIndex,
      optionKey,
      groupKey: null,
    };
  }

  async getRowWindow(
    revision: Revision,
    offset: number,
    limit: number,
  ): Promise<readonly ViewportRow[]> {
    this.assertCurrent(revision);
    if (!Number.isInteger(offset) || offset < 0) throw new RangeError(`Invalid offset: ${offset}`);
    if (!Number.isInteger(limit) || limit < 0) throw new RangeError(`Invalid limit: ${limit}`);

    const totalRows = this.totalOptions + this.headerCount;
    const start = Math.min(offset, totalRows);
    const end = Math.min(start + limit, totalRows);
    const rows: ViewportRow[] = [];
    // O(limit): only touch [start, end).
    for (let r = start; r < end; r++) {
      rows.push(this.rowAt(r));
    }
    this.materializedRows += rows.length;
    if (rows.length > this.maxWindowMaterialized) this.maxWindowMaterialized = rows.length;
    return rows;
  }

  async locateOption(revision: Revision, optionKey: string): Promise<number | null> {
    this.assertCurrent(revision);
    const m = /^opt:(\d+)$/.exec(optionKey);
    if (!m) return null;
    const idx = Number(m[1]);
    return idx >= 0 && idx < this.totalOptions ? idx : null;
  }

  async optionIndexToRowIndex(revision: Revision, optionIndex: number): Promise<number | null> {
    this.assertCurrent(revision);
    return this.optionIndexToRowIndexSync(optionIndex);
  }

  measureRows(revision: Revision, rows: readonly RowMeasurement[]): void {
    if (revision !== this._revision) return; // ignore stale feedback
    for (const r of rows) this.measurements.set(r.rowKey, r.heightPx);
  }
}
