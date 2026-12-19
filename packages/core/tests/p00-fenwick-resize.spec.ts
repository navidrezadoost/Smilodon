/**
 * FenwickTree.resize correctness (Workstream C — TL-SMILODON-PRODUCT-HARDENING-001).
 *
 * Historical context (P00 Step 5):
 *   This spec originally used `it.fails` to document a reproducible defect in
 *   `FenwickTree.resize()`: resizing copied the 1-indexed backing cells
 *   verbatim into the larger array without rebuilding the aggregate layout, so
 *   a `add()` into a newly grown slot was silently lost. Production
 *   `Virtualizer.setItemsLength()` never called `resize()` (it rebuilt via
 *   `createFenwickTree()`), so the defect was standalone and did not affect
 *   Select.
 *
 * Disposition (P01 Workstream C):
 *   `resize()` now recovers logical element values from the old tree and
 *   rebuilds aggregates for the new layout. The previously expected-failing
 *   case is promoted to a normal passing regression test, and coverage was
 *   expanded for growth, shrinkage, post-growth updates, prefix/range sums,
 *   lower-bound behavior, and boundary conditions.
 */
import { describe, it, expect } from 'vitest';
import { FenwickTree } from '../src/utils/fenwick-tree.js';

// Reference implementation: brute-force recomputation of the same logical array.
function referencePrefix(values: number[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (const v of values) {
    acc += v;
    out.push(acc);
  }
  return out;
}

// Build a tree from a logical value array.
function treeFrom(values: number[]): FenwickTree {
  const ft = new FenwickTree(values.length);
  values.forEach((v, i) => ft.add(i, v));
  return ft;
}

describe('P00 FenwickTree.resize (correctness)', () => {
  it('preserves prefix sums when growing', () => {
    const ft = new FenwickTree(4);
    const values = [5, 7, 9, 11];
    values.forEach((v, i) => ft.add(i, v));
    expect(ft.getSize()).toBe(4);

    ft.resize(6);
    expect(ft.getSize()).toBe(6);

    const ref = referencePrefix(values);
    for (let i = 0; i < 4; i++) {
      expect(ft.sum(i)).toBe(ref[i]);
    }
    // Newly grown indices must read as zero (no phantom values).
    expect(ft.sum(4)).toBe(ref[3]);
    expect(ft.sum(5)).toBe(ref[3]);
  });

  it('preserves remaining prefix sums when shrinking', () => {
    const ft = new FenwickTree(8);
    const values = [1, 2, 3, 4, 5, 6, 7, 8];
    values.forEach((v, i) => ft.add(i, v));

    ft.resize(4);
    expect(ft.getSize()).toBe(4);

    const ref = referencePrefix(values);
    for (let i = 0; i < 4; i++) {
      expect(ft.sum(i)).toBe(ref[i]);
    }
  });

  // Promoted from the historical `it.fails` sentinel (Workstream C).
  it('preserves existing values and supports updates after growing', () => {
    const ft = new FenwickTree(3);
    ft.add(0, 10);
    ft.add(1, 20);
    ft.add(2, 30);

    ft.resize(5);
    ft.add(3, 40); // into the newly grown slot
    ft.update(0, 10, 100); // update an existing slot

    expect(ft.sum(0)).toBe(100);
    expect(ft.sum(1)).toBe(120);
    expect(ft.sum(2)).toBe(150);
    expect(ft.sum(3)).toBe(190);
    // Untouched grown slots remain zero.
    expect(ft.sum(4)).toBe(190);
  });

  it('supports range sums after growth and shrinkage', () => {
    const ft = treeFrom([10, 20, 30, 40]);

    ft.resize(6);
    ft.add(4, 50);
    ft.add(5, 60);
    // values: [10, 20, 30, 40, 50, 60]
    expect(ft.rangeSum(1, 3)).toBe(90);
    expect(ft.rangeSum(3, 5)).toBe(150);
    expect(ft.rangeSum(0, 5)).toBe(210);
    expect(ft.rangeSum(4, 4)).toBe(50);

    ft.resize(3);
    // values: [10, 20, 30]
    expect(ft.sum(2)).toBe(60);
    expect(ft.rangeSum(0, 2)).toBe(60);
    expect(ft.rangeSum(1, 2)).toBe(50);
  });

  it('matches a freshly built tree after resize (grow and shrink) across a randomized sequence', () => {
    const initial = [3, 1, 4, 1, 5, 9, 2, 6];
    const ft = treeFrom(initial);

    // Grow to 12 and add values into new slots.
    ft.resize(12);
    const grown = [...initial, 5, 3, 5, 8];
    for (let i = initial.length; i < grown.length; i++) {
      ft.add(i, grown[i]);
    }

    const freshGrown = treeFrom(grown);
    for (let i = 0; i < grown.length; i++) {
      expect(ft.sum(i)).toBe(freshGrown.sum(i));
    }

    // Shrink to 5 and compare with a fresh tree over the first five values.
    ft.resize(5);
    const freshShrunk = treeFrom(grown.slice(0, 5));
    for (let i = 0; i < 5; i++) {
      expect(ft.sum(i)).toBe(freshShrunk.sum(i));
    }
    expect(ft.getSize()).toBe(5);
  });

  it('lowerBound stays consistent with sums after resize', () => {
    const ft = new FenwickTree(4);
    [40, 40, 40, 40].forEach((v, i) => ft.add(i, v));
    ft.resize(6);

    // cumulative: 40,80,120,160,160,160 ; first index where sum >= 100 -> 2
    expect(ft.lowerBound(100)).toBe(2);
    // Target beyond total clamps to the last populated position's bound.
    expect(ft.lowerBound(160)).toBeGreaterThanOrEqual(3);
  });

  it('lowerBound reflects values added after growth', () => {
    const ft = treeFrom([10, 10, 10]);
    ft.resize(5);
    ft.add(3, 100);
    // cumulative: 10,20,30,130,130
    expect(ft.lowerBound(5)).toBe(0);
    expect(ft.lowerBound(15)).toBe(1);
    expect(ft.lowerBound(35)).toBe(3);
    expect(ft.lowerBound(130)).toBe(3);
  });

  it('is a no-op when size is unchanged', () => {
    const ft = new FenwickTree(3);
    [1, 2, 3].forEach((v, i) => ft.add(i, v));
    ft.resize(3);
    expect(ft.sum(2)).toBe(6);
  });

  it('handles boundary conditions: grow from empty, shrink to empty, and shrink to zero', () => {
    const empty = new FenwickTree(0);
    empty.resize(3);
    expect(empty.getSize()).toBe(3);
    expect(empty.sum(2)).toBe(0);
    empty.add(2, 7);
    expect(empty.sum(2)).toBe(7);

    // Shrink all the way to zero.
    empty.resize(0);
    expect(empty.getSize()).toBe(0);
    expect(empty.sum(0)).toBe(0);
    expect(empty.lowerBound(1)).toBe(0);

    // Re-grow from zero: no stale values may survive.
    empty.resize(2);
    expect(empty.sum(1)).toBe(0);
    empty.add(1, 5);
    expect(empty.sum(1)).toBe(5);
  });

  it('rejects negative sizes', () => {
    const ft = treeFrom([1, 2]);
    expect(() => ft.resize(-1)).toThrow(RangeError);
    // The tree is left unchanged after a rejected resize.
    expect(ft.getSize()).toBe(2);
    expect(ft.sum(1)).toBe(3);
  });
});
