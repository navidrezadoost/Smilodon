/**
 * P01 / WS4 — ADR-010 correctness comparison across geometry candidates.
 * Run (from repo root): npx vitest run docs/v2/p01/spikes/ws4-geometry
 */
import { describe, it, expect } from 'vitest';
import {
  FenwickHeightIndex,
  FixedHeightIndex,
  SegmentedHeightIndex,
  p00DefectiveResize,
  type HeightIndex,
} from './geometry';

function brutePrefix(h: readonly number[]): number[] {
  const out: number[] = [];
  let a = 0;
  for (const x of h) {
    a += x;
    out.push(a);
  }
  return out;
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

const makers: Array<[string, (h: number[]) => HeightIndex]> = [
  ['fenwick', (h) => new FenwickHeightIndex(h)],
  ['segmented', (h) => new SegmentedHeightIndex(h)],
];

describe('ADR-010 geometry correctness vs brute force', () => {
  it.each(makers)('%s: offsets and total match brute prefix sums', (_name, make) => {
    const rng = makeRng(3);
    const n = 500;
    const h = Array.from({ length: n }, () => 20 + Math.floor(rng() * 60));
    const idx = make(h);
    const pre = brutePrefix(h);
    for (const i of [0, 1, 50, 250, n - 1, n]) {
      const expected = i === 0 ? 0 : pre[i - 1];
      expect(idx.offset(i)).toBe(expected);
    }
    expect(idx.totalHeight()).toBe(pre[n - 1]);
  });

  it.each(makers)('%s: indexAtOffset inverts offset', (_name, make) => {
    const rng = makeRng(11);
    const n = 300;
    const h = Array.from({ length: n }, () => 10 + Math.floor(rng() * 40));
    const idx = make(h);
    const pre = brutePrefix(h);
    for (let i = 0; i < n; i += 7) {
      const start = i === 0 ? 0 : pre[i - 1];
      const mid = start + Math.floor(h[i] / 2); // inside item i
      expect(idx.indexAtOffset(mid)).toBe(i);
    }
  });

  it.each(makers)('%s: set() updates offsets correctly', (_name, make) => {
    const h = [20, 20, 20, 20, 20];
    const idx = make([...h]);
    idx.set(2, 100);
    const pre = brutePrefix([20, 20, 100, 20, 20]);
    for (let i = 1; i <= 5; i++) expect(idx.offset(i)).toBe(pre[i - 1]);
  });
});

describe('fixed height baseline', () => {
  it('is exact for uniform heights', () => {
    const idx = new FixedHeightIndex(30, 10);
    expect(idx.offset(4)).toBe(120);
    expect(idx.indexAtOffset(125)).toBe(4);
    expect(idx.totalHeight()).toBe(300);
  });
});

describe('Fenwick resize: P00 defect vs corrected', () => {
  it('DEMONSTRATES the P00 defect (grow after build loses values)', () => {
    // Build Fenwick for [10,20,30] then resize to 5 and add into grown slot.
    const base = new FenwickHeightIndex([10, 20, 30]);
    // Port: reconstruct raw fenwick cells to feed the defective resize.
    // We emulate the P00 behavior on a raw FenwickArray.
    // Build raw cells for size 3:
    const cells = new Float64Array(4);
    const add = (tree: Float64Array, size: number, index: number, delta: number) => {
      let i = index + 1;
      while (i <= size) {
        tree[i] += delta;
        i += i & -i;
      }
    };
    add(cells, 3, 0, 10);
    add(cells, 3, 1, 20);
    add(cells, 3, 2, 30);
    const grown = p00DefectiveResize(cells, 3, 5);
    add(grown.tree, grown.size, 3, 40); // into grown slot
    // P00 also does update(0, 10, 100) => add(0, +90) before reading sum(3).
    add(grown.tree, grown.size, 0, 90);
    // sum(3) reads prefix(4):
    const prefix = (tree: Float64Array, size: number, n: number) => {
      let i = Math.min(n, size);
      let r = 0;
      while (i > 0) {
        r += tree[i];
        i -= i & -i;
      }
      return r;
    };
    const got = prefix(grown.tree, grown.size, 4);
    expect(got).toBe(130); // defect
    expect(got).not.toBe(190);

    // The corrected FenwickHeightIndex does NOT have the defect.
    const fixed = base;
    fixed.resize(5); // preserves existing (new slots = 0)
    fixed.set(3, 40); // add grown slot
    fixed.set(0, 100); // matches the P00 scenario's update(0,10,100)
    expect(fixed.offset(1)).toBe(100);
    expect(fixed.offset(2)).toBe(120);
    expect(fixed.offset(3)).toBe(150);
    expect(fixed.offset(4)).toBe(190); // CORRECT
  });
});
