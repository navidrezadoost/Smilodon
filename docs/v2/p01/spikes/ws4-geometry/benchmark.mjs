/**
 * P01 / WS4 — ADR-010 geometry benchmark (Node, ESM).
 * Run: node docs/v2/p01/spikes/ws4-geometry/benchmark.mjs
 *
 * Measures for 10k / 100k / 1,000,000 items:
 *   - build (construct + populate)
 *   - offset read (random access)
 *   - indexAtOffset (scroll -> item)
 *   - set (height update)
 * across fenwick, segmented, fixed.
 *
 * Numbers are host-specific (AMD Ryzen 9 7845HX, Node 24). They are used to
 * choose an admissibility class, not as absolute shipping claims.
 */
import { performance } from 'node:perf_hooks';

class FenwickHeightIndex {
  constructor(heights) {
    this.size = heights.length;
    this.heights = Float64Array.from(heights);
    this.rebuild();
  }
  rebuild() {
    const n = this.size;
    this.tree = new Float64Array(n + 1);
    for (let i = 1; i <= n; i++) this.tree[i] = this.heights[i - 1];
    for (let i = 1; i <= n; i++) {
      const j = i + (i & -i);
      if (j <= n) this.tree[j] += this.tree[i];
    }
  }
  offset(index) {
    let i = Math.min(index, this.size);
    let r = 0;
    while (i > 0) {
      r += this.tree[i];
      i -= i & -i;
    }
    return r;
  }
  indexAtOffset(target) {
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
    return Math.min(pos, this.size - 1);
  }
  set(index, height) {
    const delta = height - this.heights[index];
    this.heights[index] = height;
    let i = index + 1;
    while (i <= this.size) {
      this.tree[i] += delta;
      i += i & -i;
    }
  }
}

class SegmentedHeightIndex {
  constructor(heights) {
    this.size = heights.length;
    this.heights = Float64Array.from(heights);
    this.bucketSize = Math.max(16, Math.ceil(Math.sqrt(Math.max(1, this.size))));
    this.rebuildBuckets();
  }
  rebuildBuckets() {
    this.buckets = new Float64Array(Math.ceil(this.size / this.bucketSize) || 1);
    for (let i = 0; i < this.size; i++) this.buckets[(i / this.bucketSize) | 0] += this.heights[i];
  }
  offset(index) {
    const idx = Math.min(index, this.size);
    let sum = 0;
    const fb = (idx / this.bucketSize) | 0;
    for (let b = 0; b < fb; b++) sum += this.buckets[b];
    for (let i = fb * this.bucketSize; i < idx; i++) sum += this.heights[i];
    return sum;
  }
  indexAtOffset(target) {
    let acc = 0;
    for (let b = 0; b < this.buckets.length; b++) {
      if (acc + this.buckets[b] > target) {
        const base = b * this.bucketSize;
        const end = Math.min(base + this.bucketSize, this.size);
        for (let i = base; i < end; i++) {
          acc += this.heights[i];
          if (acc > target) return i;
        }
        return Math.max(0, end - 1);
      }
      acc += this.buckets[b];
    }
    return this.size - 1;
  }
  set(index, height) {
    const delta = height - this.heights[index];
    this.heights[index] = height;
    this.buckets[(index / this.bucketSize) | 0] += delta;
  }
}

class FixedHeightIndex {
  constructor(height, size) {
    this.height = height;
    this.size = size;
  }
  offset(index) {
    return Math.min(index, this.size) * this.height;
  }
  indexAtOffset(target) {
    return Math.min(this.size - 1, Math.max(0, (target / this.height) | 0));
  }
  set() {}
}

function makeHeights(n) {
  const h = new Float64Array(n);
  for (let i = 0; i < n; i++) h[i] = 20 + ((i * 2654435761) % 40);
  return h;
}

function timeIt(fn, iters) {
  const t0 = performance.now();
  let sink = 0;
  for (let i = 0; i < iters; i++) sink += fn(i);
  const t1 = performance.now();
  return { ms: t1 - t0, perOpUs: ((t1 - t0) * 1000) / iters, sink };
}

function bench(n) {
  const heights = makeHeights(n);
  const reads = Math.min(20000, n);
  const updates = Math.min(20000, n);
  const rows = [];

  for (const [name, make] of [
    ['fenwick', () => new FenwickHeightIndex(heights)],
    ['segmented', () => new SegmentedHeightIndex(heights)],
    ['fixed', () => new FixedHeightIndex(30, n)],
  ]) {
    const t0 = performance.now();
    const idx = make();
    const buildMs = performance.now() - t0;

    const read = timeIt((i) => idx.offset((i * 131) % (n + 1)), reads);
    const scroll = timeIt((i) => idx.indexAtOffset(((i * 977) % 100000) * 30), reads);
    const upd = timeIt((i) => {
      idx.set((i * 131) % n, 20 + (i % 40));
      return 0;
    }, updates);

    rows.push({
      impl: name,
      n,
      buildMs: +buildMs.toFixed(2),
      offsetUs: +read.perOpUs.toFixed(4),
      indexAtOffsetUs: +scroll.perOpUs.toFixed(4),
      setUs: +upd.perOpUs.toFixed(4),
    });
  }
  return rows;
}

const all = [];
for (const n of [10_000, 100_000, 1_000_000]) {
  all.push(...bench(n));
}
console.log(JSON.stringify(all, null, 2));
