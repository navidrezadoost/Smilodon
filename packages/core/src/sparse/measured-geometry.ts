/**
 * P04-S3 (W03) — Sparse variable-height height index.
 *
 * Implements {@link GeometryController} (the W02 measurement contract) AND the read-only
 * {@link GeometryIndex} the sparse controller injects, so the SAME object both receives
 * measurement and answers geometry queries.
 *
 * Model
 * -----
 * Every logical row has a CLASS: 'option' or 'group-header'. If it has not been measured,
 * its height is the class ESTIMATE (configurable separately for headers vs options). If it
 * HAS been measured, its height is the measured value.
 *
 * Offsets use the prefix-sum identity:
 *
 *   offset(i) = Σ_{p<i} height(p)
 *             = Σ_{p<i} estimate(class(p))  +  Σ_{p<i} (measured(p) − estimate(class(p)))
 *
 * The first term is analytic: `optionCount(i)*estOption + headerCount(i)*estHeader`, where
 * the per-class counts before row `i` come from a small ordered list of the header rows.
 * The second term ("delta") is SPARSE — only measured rows contribute — and is maintained as
 * sorted measured ordinals + a Fenwick tree of *deltas*, giving O(log k) point updates and
 * O(log k) prefix queries (k = number of measured rows). When nothing is measured the Fenwick
 * tree is absent and every query is O(log h) (binary search over header rows; O(1) if ungrouped).
 *
 * Inverse (offset → row) binary-searches the monotonic cumulative offset (O(log n · log k)).
 *
 * There is NEVER a second dense array of row objects: we hold (a) the ordered header-row list
 * (only when grouped), (b) a rowKey→ordinal map for the live snapshot (to translate measured
 * keys → ordinals), and (c) the measured delta map + Fenwick tree. All are bounded by the
 * number of rows/measured rows and released on reset()/dispose().
 *
 * FenwickTree.resize() (ADR-010) is NOT used: a fresh tree is built whenever the measured set
 * or row count is re-baselined.
 */
import { FenwickTree } from '../utils/fenwick-tree.js';
import type { GeometryIndex } from './sparse-viewport-controller.js';
import type { QuerySnapshotId, SnapshotRevision, ViewportRow, ViewportRowKind } from './viewport-data-source.js';
import {
  isValidHeight,
  type GeometryController,
  type MeasurementApplyResult,
  type MeasurementBatch,
} from './measurement.js';

export interface SparseMeasuredGeometryOptions {
  /** Estimated height for an unmeasured option row (px). Default 32. */
  readonly estimatedOptionHeight?: number;
  /** Estimated height for an unmeasured group-header row (px). Default 32. */
  readonly estimatedHeaderHeight?: number;
}

const DEFAULT_OPTION_HEIGHT = 32;
const DEFAULT_HEADER_HEIGHT = 32;

export class SparseMeasuredGeometry implements GeometryController, GeometryIndex {
  private readonly estOption: number;
  private readonly estHeader: number;

  private snapshot: QuerySnapshotId | null = null;
  private revision: SnapshotRevision = 0;
  private generation = 0;
  private disposed = false;

  /** Number of logical rows in the current snapshot. */
  private rowCount = 0;
  /** Ordered ordinals of group-header rows (ascending), for per-class prefix counts. */
  private headerRows: number[] = [];
  /** rowKey → ordinal for the current snapshot (to resolve measured keys). */
  private keyToOrdinal = new Map<string, number>();
  /** Per-ordinal class of each row (only needed to map a header/option estimate). */
  private kindByOrdinal: ViewportRowKind[] = [];

  /** Measured heights by ordinal (only rows that differ from estimation OR were measured). */
  private measured = new Map<number, number>();
  /** Fenwick tree over per-ordinal deltas (measured − estimate); absent when nothing measured. */
  private deltaTree: FenwickTree | null = null;
  /** Total sum of deltas (cached; == deltaTree.sum(rowCount-1) or 0). */
  private deltaTotal = 0;

  constructor(options: SparseMeasuredGeometryOptions = {}) {
    const o = options.estimatedOptionHeight ?? DEFAULT_OPTION_HEIGHT;
    const h = options.estimatedHeaderHeight ?? DEFAULT_HEADER_HEIGHT;
    if (!isValidHeight(o)) throw new Error('estimatedOptionHeight must be > 0');
    if (!isValidHeight(h)) throw new Error('estimatedHeaderHeight must be > 0');
    this.estOption = o;
    this.estHeader = h;
  }

  // --- GeometryController --------------------------------------------------

  get snapshotId(): QuerySnapshotId | null { return this.snapshot; }
  get layoutGeneration(): number { return this.generation; }

  reset(snapshotId: QuerySnapshotId, revision: SnapshotRevision, rows: readonly ViewportRow[]): void {
    if (this.disposed) return;
    this.snapshot = snapshotId;
    this.revision = revision;
    this.rowCount = rows.length;
    this.headerRows = [];
    this.keyToOrdinal = new Map();
    this.kindByOrdinal = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      this.keyToOrdinal.set(row.rowKey, i);
      this.kindByOrdinal[i] = row.kind;
      if (row.kind === 'group-header') this.headerRows.push(i);
    }
    // New snapshot/reordering invalidates prior ordinal corrections entirely.
    this.measured.clear();
    this.deltaTree = null;
    this.deltaTotal = 0;
  }

  invalidate(): number {
    if (this.disposed) return this.generation;
    this.generation += 1;
    // Layout change invalidates measurements; estimates remain the baseline.
    this.measured.clear();
    this.deltaTree = null;
    this.deltaTotal = 0;
    return this.generation;
  }

  reportMeasurements(batch: MeasurementBatch): MeasurementApplyResult {
    if (this.disposed) {
      return { applied: 0, rejected: batch.measurements.length, batchRejected: 'stale-snapshot' };
    }
    // Wholesale staleness checks: snapshot must match, generation must match.
    if (batch.snapshotId !== this.snapshot) {
      return { applied: 0, rejected: batch.measurements.length, batchRejected: 'stale-snapshot' };
    }
    if (batch.layoutGeneration !== this.generation) {
      return { applied: 0, rejected: batch.measurements.length, batchRejected: 'stale-generation' };
    }

    let applied = 0;
    let rejected = 0;
    for (const m of batch.measurements) {
      if (typeof m.rowKey !== 'string' || !isValidHeight(m.heightPx)) { rejected += 1; continue; }
      const ordinal = this.keyToOrdinal.get(m.rowKey);
      if (ordinal === undefined) { rejected += 1; continue; } // row not in current snapshot
      this.applyMeasured(ordinal, m.heightPx);
      applied += 1;
    }
    return { applied, rejected };
  }

  /** Set a row's measured height and update the delta tree by the change in delta. */
  private applyMeasured(ordinal: number, heightPx: number): void {
    const est = this.estimateOfOrdinal(ordinal);
    const newDelta = heightPx - est;
    const prevHeight = this.measured.get(ordinal);
    const prevDelta = prevHeight === undefined ? 0 : prevHeight - est;
    if (prevHeight === heightPx) return; // no change
    this.measured.set(ordinal, heightPx);
    this.deltaTree ??= new FenwickTree(this.rowCount);
    this.deltaTree.update(ordinal, prevDelta, newDelta);
    this.deltaTotal += newDelta - prevDelta;
  }

  // --- GeometryIndex (read-only queries) -----------------------------------

  totalHeight(rowCount: number = this.rowCount): number {
    const n = Math.max(0, Math.min(this.rowCount, rowCount));
    if (n === 0) return 0;
    return this.estimateSum(n) + this.deltaSumUpTo(n);
  }

  rowAtOffset(scrollTop: number, rowCount: number = this.rowCount): number {
    const n = Math.max(0, Math.min(this.rowCount, rowCount));
    if (n <= 0) return 0;
    const target = Math.max(0, scrollTop);
    // Binary search for the last row whose start offset is <= target.
    let lo = 0;
    let hi = n - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.offsetOfRowInternal(mid) <= target) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return ans;
  }

  offsetOfRow(rowIndex: number, rowCount: number = this.rowCount): number {
    const n = Math.max(0, Math.min(this.rowCount, rowCount));
    const bounded = Math.max(0, Math.min(n, rowIndex));
    if (bounded === 0) return 0;
    return this.offsetOfRowInternal(bounded);
  }

  heightOfRow(rowIndex: number): number {
    if (rowIndex < 0 || rowIndex >= this.rowCount) return 0;
    return this.measured.get(rowIndex) ?? this.estimateOfOrdinal(rowIndex);
  }

  isMeasured(rowIndex: number): boolean {
    return this.measured.has(rowIndex);
  }

  /** Optional scalar fast path (GeometryIndex.measure) — routes through the measured set. */
  measure(rowIndex: number, heightPx: number): void {
    if (this.disposed) return;
    if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex >= this.rowCount) return;
    if (!isValidHeight(heightPx)) return;
    this.applyMeasured(rowIndex, heightPx);
  }

  dispose(): void {
    this.disposed = true;
    this.snapshot = null;
    this.headerRows = [];
    this.keyToOrdinal = new Map();
    this.kindByOrdinal = [];
    this.measured.clear();
    this.deltaTree = null;
    this.deltaTotal = 0;
    this.rowCount = 0;
  }

  // --- internals -----------------------------------------------------------

  private estimateOfOrdinal(ordinal: number): number {
    return this.kindByOrdinal[ordinal] === 'group-header' ? this.estHeader : this.estOption;
  }

  /** Σ estimate(class(p)) for p in [0, n). */
  private estimateSum(n: number): number {
    if (n <= 0) return 0;
    const headersBefore = this.countHeadersBefore(n);
    const optionsBefore = n - headersBefore;
    return optionsBefore * this.estOption + headersBefore * this.estHeader;
  }

  /** Count group-header ordinals strictly less than `n` (binary search over headerRows). */
  private countHeadersBefore(n: number): number {
    const hs = this.headerRows;
    let lo = 0;
    let hi = hs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (hs[mid] < n) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  /** Σ measured-delta for ordinals in [0, n). */
  private deltaSumUpTo(n: number): number {
    if (!this.deltaTree || this.measured.size === 0) return 0;
    if (n <= 0) return 0;
    if (n >= this.rowCount) return this.deltaTotal;
    // FenwickTree.sum(i) is inclusive over [0, i]; use i = n-1.
    return this.deltaTree.sum(n - 1);
  }

  /** Cumulative offset for rowIndex in [1, rowCount]. */
  private offsetOfRowInternal(rowIndex: number): number {
    return this.estimateSum(rowIndex) + this.deltaSumUpTo(rowIndex);
  }
}
