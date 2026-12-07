/**
 * P04-S1 Step 8 — Geometry strategy implementations for the sparse viewport.
 *
 * Three interchangeable {@link GeometryIndex} strategies so we can compare them and
 * choose. None builds a row array; each answers the two hot operations the sparse
 * controller needs:
 *   - `rowAtOffset(scrollTop)` — offset -> row index
 *   - `offsetOfRow(rowIndex)`  — row index -> offset
 *
 *  - FixedHeightGeometry: O(1) both ways. Simple, correct when all rows share a height.
 *  - FenwickGeometry: reuses the existing {@link FenwickTree} to model per-row heights
 *    (O(log n) both ways). This is the same primitive the legacy Virtualizer uses; here
 *    it sizes the LOGICAL space without materializing rows.
 *  - SparseHeightGeometry: fixed base estimate + sparse measured overrides. O(log k)
 *    where k = number of measured (distinct ≠ estimate) rows, with O(1) fast path when
 *    nothing has been measured. Best for uniform-ish rows with a few tall/short ones
 *    (e.g. group headers).
 *
 * NOTE (Step 8): `FenwickTree.resize()` is NOT used here. Rebuilding a Fenwick on row
 * -count change uses a fresh tree (matching Virtualizer.setItemsLength), so the known
 * `resize()` defect (ADR-010) is neither exercised nor silently relied upon.
 */
import { FenwickTree } from '../utils/fenwick-tree.js';
import type { GeometryIndex } from './sparse-viewport-controller.js';

/** Uniform-height geometry. */
export class FixedHeightGeometry implements GeometryIndex {
  constructor(private readonly rowHeight: number) {
    if (!(rowHeight > 0)) throw new Error('rowHeight must be > 0');
  }

  totalHeight(rowCount: number): number {
    return Math.max(0, rowCount) * this.rowHeight;
  }

  rowAtOffset(scrollTop: number, rowCount: number): number {
    if (rowCount <= 0) return 0;
    const row = Math.floor(Math.max(0, scrollTop) / this.rowHeight);
    return Math.min(rowCount - 1, Math.max(0, row));
  }

  offsetOfRow(rowIndex: number, rowCount: number): number {
    const bounded = Math.max(0, Math.min(rowCount, rowIndex));
    return bounded * this.rowHeight;
  }
}

/**
 * Fenwick-backed variable-height geometry. Heights default to `baseHeight`; measured
 * rows override. Any change to a height is an O(log n) Fenwick update.
 */
export class FenwickGeometry implements GeometryIndex {
  private tree: FenwickTree | null = null;
  private size = 0;
  private readonly heights = new Map<number, number>();

  constructor(private readonly baseHeight: number) {
    if (!(baseHeight > 0)) throw new Error('baseHeight must be > 0');
  }

  private ensure(rowCount: number): FenwickTree {
    if (this.tree && this.size === rowCount) return this.tree;
    // Rebuild a FRESH tree on size change (never FenwickTree.resize()).
    const tree = new FenwickTree(rowCount);
    for (let i = 0; i < rowCount; i += 1) tree.add(i, this.heights.get(i) ?? this.baseHeight);
    this.tree = tree;
    this.size = rowCount;
    return tree;
  }

  totalHeight(rowCount: number): number {
    if (rowCount <= 0) return 0;
    return this.ensure(rowCount).sum(rowCount - 1);
  }

  rowAtOffset(scrollTop: number, rowCount: number): number {
    if (rowCount <= 0) return 0;
    const tree = this.ensure(rowCount);
    const target = Math.max(0, scrollTop);
    let idx = Math.min(rowCount - 1, Math.max(0, tree.lowerBound(target)));
    // FenwickTree.lowerBound returns the PRECEDING row when the target lands
    // exactly on a row boundary. Mirror the legacy Virtualizer.indexAtOffset
    // correction so offset->row is the row whose start offset is <= target.
    while (idx < rowCount - 1 && this.offsetOfRow(idx + 1, rowCount) <= target) {
      idx += 1;
    }
    return idx;
  }

  offsetOfRow(rowIndex: number, rowCount: number): number {
    const bounded = Math.max(0, Math.min(rowCount, rowIndex));
    if (bounded === 0 || rowCount <= 0) return 0;
    return this.ensure(rowCount).sum(bounded - 1);
  }

  measure(rowIndex: number, heightPx: number): void {
    if (!(heightPx > 0)) return;
    const prev = this.heights.get(rowIndex) ?? this.baseHeight;
    if (prev === heightPx) return;
    this.heights.set(rowIndex, heightPx);
    if (this.tree && this.size > rowIndex) this.tree.update(rowIndex, prev, heightPx);
  }
}

/**
 * Sparse-height geometry: base estimate + sparse measured overrides.
 *
 * `offsetOfRow` = rowIndex*base + sum(delta for measured indices < rowIndex). Deltas are
 * kept in a sorted array with a running prefix so lookups are O(log k). With no
 * measurements this is exactly FixedHeightGeometry (O(1)).
 */
export class SparseHeightGeometry implements GeometryIndex {
  private readonly baseHeight: number;
  /** Sorted measured indices + their (height - base) delta + prefix of delta. */
  private indices: number[] = [];
  private deltas: number[] = [];
  private prefix: number[] = []; // prefix[i] = sum(deltas[0..i-1])
  private readonly measured = new Map<number, number>();

  constructor(baseHeight: number) {
    if (!(baseHeight > 0)) throw new Error('baseHeight must be > 0');
    this.baseHeight = baseHeight;
  }

  totalHeight(rowCount: number): number {
    const n = Math.max(0, rowCount);
    if (this.indices.length === 0) return n * this.baseHeight;
    return n * this.baseHeight + this.prefixSumUpTo(n);
  }

  rowAtOffset(scrollTop: number, rowCount: number): number {
    if (rowCount <= 0) return 0;
    const target = Math.max(0, scrollTop);
    if (this.indices.length === 0) {
      return Math.min(rowCount - 1, Math.max(0, Math.floor(target / this.baseHeight)));
    }
    // Binary search on geometry: find the row whose start offset is <= target.
    let lo = 0;
    let hi = rowCount - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.offsetOfRow(mid, rowCount) <= target) { ans = mid; lo = mid + 1; } else { hi = mid - 1; }
    }
    return ans;
  }

  offsetOfRow(rowIndex: number, rowCount: number): number {
    const bounded = Math.max(0, Math.min(rowCount, rowIndex));
    if (this.indices.length === 0) return bounded * this.baseHeight;
    return bounded * this.baseHeight + this.prefixSumUpTo(bounded);
  }

  measure(rowIndex: number, heightPx: number): void {
    if (!(heightPx > 0) || !Number.isInteger(rowIndex) || rowIndex < 0) return;
    this.measured.set(rowIndex, heightPx);
    this.rebuild();
  }

  get measuredCount(): number {
    return this.measured.size;
  }

  private rebuild(): void {
    const sorted = [...this.measured.entries()].sort((a, b) => a[0] - b[0]);
    this.indices = sorted.map(([i]) => i);
    this.deltas = sorted.map(([, h]) => h - this.baseHeight);
    this.prefix = new Array(this.deltas.length + 1).fill(0);
    for (let i = 0; i < this.deltas.length; i += 1) this.prefix[i + 1] = this.prefix[i] + this.deltas[i];
  }

  /** Sum of deltas with index < `rowIndex`. */
  private prefixSumUpTo(rowIndex: number): number {
    // Largest i with indices[i] < rowIndex  →  count of such entries = i+1.
    let lo = 0;
    let hi = this.indices.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.indices[mid] < rowIndex) lo = mid + 1; else hi = mid;
    }
    return this.prefix[lo];
  }
}
