/**
 * P01 / WS4 — ADR-010 geometry candidates (Fenwick vs segmented vs fixed-height).
 *
 * Provides a uniform `HeightIndex` interface with three implementations so the
 * benchmark can compare correctness + cost honestly:
 *   - FenwickHeightIndex  : reuse Core's approach (O(n log n) build; O(log n) read/update)
 *   - SegmentedHeightIndex: sqrt-decomposition, O(sqrt n) read, O(1) update to bucket
 *   - FixedHeightIndex    : single estimated height, O(1) everything (reference floor)
 *
 * Also ports the P00 Fenwick resize defect and provides a CORRECTED resize, so
 * ADR-010 can decide repair-vs-replace with evidence.
 */

export interface HeightIndex {
  readonly size: number;
  /** Prefix offset of item `index` (sum of heights [0, index)). */
  offset(index: number): number;
  /** Index whose row contains `offset` (scroll -> item). */
  indexAtOffset(offset: number): number;
  /** Total height. */
  totalHeight(): number;
  /** Set item `index` to `height` (updates deltas). */
  set(index: number, height: number): void;
  /** Grow/shrink to newSize preserving existing heights. */
  resize(newSize: number): void;
}

// ---------------- Fixed height ----------------

export class FixedHeightIndex implements HeightIndex {
  size: number;
  constructor(private readonly height: number, size: number) {
    this.size = size;
  }
  offset(index: number): number {
    return Math.min(Math.max(0, index), this.size) * this.height;
  }
  indexAtOffset(offset: number): number {
    if (this.size === 0) return 0;
    const i = Math.floor(offset / this.height);
    return Math.max(0, Math.min(this.size - 1, i));
  }
  totalHeight(): number {
    return this.size * this.height;
  }
  set(): void {
    /* no-op: fixed */
  }
  resize(newSize: number): void {
    this.size = newSize;
  }
}

// ---------------- Fenwick (standalone, correct resize) ----------------

class FenwickArray {
  tree: Float64Array;
  size: number;
  constructor(size: number) {
    this.size = size;
    this.tree = new Float64Array(size + 1);
  }
  add(index: number, delta: number): void {
    let i = index + 1;
    while (i <= this.size) {
      this.tree[i] += delta;
      i += i & -i;
    }
  }
  prefix(indexExclusive: number): number {
    let i = Math.min(indexExclusive, this.size);
    let r = 0;
    while (i > 0) {
      r += this.tree[i];
      i -= i & -i;
    }
    return r;
  }
  lowerBound(target: number): number {
    if (target <= 0) return 0;
    let pos = 0;
    let sum = 0;
    let bit = 1 << Math.floor(Math.log2(Math.max(1, this.size)));
    while (bit > 0) {
      if (pos + bit <= this.size) {
        const next = sum + this.tree[pos + bit];
        if (next < target) {
          pos += bit;
          sum = next;
        }
      }
      bit >>= 1;
    }
    return pos;
  }
}

export class FenwickHeightIndex implements HeightIndex {
  private ft: FenwickArray;
  private heights: Float64Array;
  size: number;
  constructor(heights: readonly number[]) {
    this.size = heights.length;
    this.heights = new Float64Array(heights);
    this.ft = new FenwickArray(this.size);
    // Build by direct array construction then Fenwick linear build (O(n)).
    this.rebuild();
  }
  private rebuild(): void {
    this.ft = new FenwickArray(this.size);
    // O(n) linear Fenwick build from the heights array.
    for (let i = 1; i <= this.size; i++) this.ft.tree[i] = this.heights[i - 1];
    for (let i = 1; i <= this.size; i++) {
      const j = i + (i & -i);
      if (j <= this.size) this.ft.tree[j] += this.ft.tree[i];
    }
  }
  offset(index: number): number {
    return this.ft.prefix(Math.max(0, Math.min(index, this.size)));
  }
  indexAtOffset(offset: number): number {
    if (this.size === 0) return 0;
    const i = this.ft.lowerBound(offset);
    return Math.max(0, Math.min(this.size - 1, i));
  }
  totalHeight(): number {
    return this.ft.prefix(this.size);
  }
  set(index: number, height: number): void {
    const delta = height - this.heights[index];
    this.heights[index] = height;
    this.ft.add(index, delta);
  }
  /** Corrected resize: rebuild from preserved heights (O(n)). */
  resize(newSize: number): void {
    const next = new Float64Array(newSize);
    const copy = Math.min(this.size, newSize);
    for (let i = 0; i < copy; i++) next[i] = this.heights[i];
    // New slots get 0 height here; callers seed them via set().
    this.heights = next;
    this.size = newSize;
    this.rebuild();
  }
}

// ---------------- Segmented (sqrt decomposition) ----------------

export class SegmentedHeightIndex implements HeightIndex {
  private heights: Float64Array;
  private buckets: Float64Array;
  private readonly bucketSize: number;
  size: number;
  constructor(heights: readonly number[]) {
    this.size = heights.length;
    this.heights = new Float64Array(heights);
    this.bucketSize = Math.max(16, Math.ceil(Math.sqrt(Math.max(1, this.size))));
    this.buckets = new Float64Array(this.bucketCount());
    this.rebuildBuckets();
  }
  private bucketCount(): number {
    return Math.ceil(this.size / this.bucketSize) || 1;
  }
  private rebuildBuckets(): void {
    this.buckets = new Float64Array(this.bucketCount());
    for (let i = 0; i < this.size; i++) {
      this.buckets[Math.floor(i / this.bucketSize)] += this.heights[i];
    }
  }
  offset(index: number): number {
    const idx = Math.max(0, Math.min(index, this.size));
    let sum = 0;
    const fullBuckets = Math.floor(idx / this.bucketSize);
    for (let b = 0; b < fullBuckets; b++) sum += this.buckets[b];
    for (let i = fullBuckets * this.bucketSize; i < idx; i++) sum += this.heights[i];
    return sum;
  }
  indexAtOffset(offset: number): number {
    if (this.size === 0) return 0;
    let acc = 0;
    for (let b = 0; b < this.buckets.length; b++) {
      const bucketTotal = this.buckets[b];
      if (acc + bucketTotal > offset) {
        // scan within bucket
        const base = b * this.bucketSize;
        const end = Math.min(base + this.bucketSize, this.size);
        for (let i = base; i < end; i++) {
          acc += this.heights[i];
          if (acc > offset) return i;
        }
        return Math.max(0, end - 1);
      }
      acc += bucketTotal;
    }
    return this.size - 1;
  }
  totalHeight(): number {
    let s = 0;
    for (let b = 0; b < this.buckets.length; b++) s += this.buckets[b];
    return s;
  }
  set(index: number, height: number): void {
    const delta = height - this.heights[index];
    this.heights[index] = height;
    this.buckets[Math.floor(index / this.bucketSize)] += delta;
  }
  resize(newSize: number): void {
    const next = new Float64Array(newSize);
    const copy = Math.min(this.size, newSize);
    for (let i = 0; i < copy; i++) next[i] = this.heights[i];
    this.heights = next;
    this.size = newSize;
    // Bucket size may need to change; recompute conservatively.
    const newBucketSize = Math.max(16, Math.ceil(Math.sqrt(Math.max(1, this.size))));
    (this as unknown as { bucketSize: number }).bucketSize = newBucketSize;
    this.rebuildBuckets();
  }
}

// ---------------- P00 defect port (for ADR-010 decision evidence) ----------------

/** Replicates the P00 `FenwickTree.resize` grow-after-update defect exactly. */
export function p00DefectiveResize(
  oldTree: Float64Array,
  oldSize: number,
  newSize: number,
): { tree: Float64Array; size: number } {
  const t = new Float64Array(newSize + 1);
  const copy = Math.min(oldSize, newSize);
  for (let i = 1; i <= copy; i++) t[i] = oldTree[i];
  return { tree: t, size: newSize };
}
