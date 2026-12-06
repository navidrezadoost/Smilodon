/**
 * P00 — Focused, TEST-ONLY correctness observation for `FenwickTree.resize`.
 *
 * Rationale (P00 Step 5):
 *   The production `Virtualizer.setItemsLength()` does NOT call
 *   `FenwickTree.resize()`; it rebuilds a fresh tree via `createFenwickTree()`
 *   (see packages/core/src/utils/virtualizer.ts:352). `FenwickTree.resize()` is
 *   therefore an independent, currently-untested standalone method with NO
 *   production call-sites (verified by repo-wide search). This spec records its
 *   current behavior so a later phase can decide — with an executed, expected
 *   failure — whether it is a defect. It does not patch production code and does
 *   not claim a Select defect.
 *
 * Regression disposition:
 *   The defective grow path is asserted with `it.fails` so that CI stays green
 *   today while the reproduction remains executable. When the defect is fixed
 *   (a decision reserved to ADR-010 / P01), the `it.fails` case will begin to
 *   FAIL (because the bug no longer reproduces), which is the intended signal to
 *   promote it to a normal assertion.
 *
 * Decision required: ADR-010 (P01 Workstream 4 — Fenwick/viewport geometry).
 *   Reuse / repair / extend / replace disposition for `FenwickTree.resize`.
 *
 * Reproduction (grow-after-update):
 *   size 3, values [10, 20, 30] -> resize(5) -> add(3, 40)
 *   expected sum(3) = 190 ; actual (current buggy) = 130.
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

describe('P00 FenwickTree.resize (standalone observation)', () => {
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

  // Expected failure: documents the grow-after-update defect. See header.
  // `it.fails` asserts the body currently throws an assertion; once repaired,
  // this case fails and must be converted to a plain `it` with value 190.
  it.fails('DEFECT (expected fail): add into a grown slot after resize is lost', () => {
    // resize() memcpy-copies the 1-indexed backing cells verbatim into a larger
    // tree without recomputing aggregate cells. After growing 3 -> 5, the
    // aggregate cell that must cover index 3 (cell 4) still holds the old
    // partial aggregate for the smaller size, so a later add(3, 40) does not
    // propagate into any cell that sum(3) reads. That value is silently lost.
    // Production `Virtualizer.setItemsLength` does NOT call resize(); it rebuilds
    // via `createFenwickTree`, so this does not affect Select today.
    const ft = new FenwickTree(3);
    ft.add(0, 10);
    ft.add(1, 20);
    ft.add(2, 30);

    ft.resize(5);
    ft.add(3, 40); // into the newly grown slot
    ft.update(0, 10, 100); // update an existing slot

    expect(ft.sum(0)).toBe(100); // existing-slot update still correct
    expect(ft.sum(1)).toBe(120);
    expect(ft.sum(2)).toBe(150);
    // Logically the 4th value (40) should make this 190. It reads 130 because
    // the grown-slot contribution never reached the prefix cell. Assertion
    // below FAILS today (130 !== 190) — the expected-failure signal.
    expect(ft.sum(3)).toBe(190);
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

  it('is a no-op when size is unchanged', () => {
    const ft = new FenwickTree(3);
    [1, 2, 3].forEach((v, i) => ft.add(i, v));
    ft.resize(3);
    expect(ft.sum(2)).toBe(6);
  });
});
