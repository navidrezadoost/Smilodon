/**
 * SM-200-SPARSE-PROJECTION-01 §7/§13 — Large-dataset navigation projection correctness.
 *
 * Regression for the published `@smilodon/data-hub@1.0.0` defect where the FIRST `getRows()` (or any
 * count-needing read) on a large dataset threw `RangeError: Maximum call stack size exceeded` from
 * the navigation ordering phase (`this.orderSourceIdx.push(...sel, ...rest)` — array spread into a
 * call expands every element into a separate argument and overflows the engine's argument limit).
 *
 * These tests are FAST and structural: they reproduce the failure class at a size that crosses the
 * engine's spread-argument limit (~130k here; V8's exact limit varies by build) WITHOUT installing
 * a native-IndexedDB 250k dataset. The full native-browser acceptance (100k + 250k) lives in the
 * qualification harness, not the ordinary unit suite (§13).
 *
 * Every assertion is checked against an INDEPENDENT reference implementation (a plain partition,
 * not derived from `BuildPhases`) so the test proves semantics, not merely "does not throw".
 */
import { describe, expect, it } from 'vitest';
import {
  buildNavProjection,
  createPhasedBuild,
  type NavBuildConfig,
  type SourceRecord,
} from '../../src/sparse/nav-build';
import type { NavProjectionData } from '../../src/sparse/nav-projection';
import { eligibleRank, seekEligibleFromRow } from '../../src/sparse/nav-projection';

/** Beyond the spread-argument limit on the reference engine (V8 ~120k–128k). */
const BIG = 130_000;
/** The consumer's target acceptance size (also exercised via the phased builder). */
const ACCEPT = 250_000;

/** Fixed key width so expected-key strings in assertions are unambiguous. */
const WIDTH = 7;
function keyOf(i: number, prefix = 'k'): string {
  return prefix + String(i).padStart(WIDTH, '0');
}
function recs(n: number, prefix = 'k'): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push({ key: keyOf(i, prefix), value: { n: i } });
  }
  return out;
}

// ---- Independent reference (NOT derived from BuildPhases) -------------------

/**
 * Compute the expected visual ordering of option keys straight from the inputs:
 *  - flat: selected-first over the WHOLE matching set, preserving source order;
 *  - grouped: split into contiguous runs by `groupOf`, each run selected-first, headers between.
 * Returns the ordered option keys and the header group keys + their insertion (pre-count).
 */
function referenceOrder(
  records: readonly SourceRecord[],
  cfg: NavBuildConfig,
): { keys: string[]; headerGroups: string[] } {
  const matched = cfg.filter ? records.filter((r) => cfg.filter!(r)) : records.slice();
  const selectedFirst = cfg.selectedFirst;
  const isSel = (r: SourceRecord) => Boolean(selectedFirst && selectedFirst.has(r.key));
  const orderRange = (start: number, end: number): string[] => {
    const sel: string[] = [];
    const rest: string[] = [];
    for (let i = start; i < end; i += 1) (isSel(matched[i]) ? sel : rest).push(matched[i].key);
    const ordered = new Array<string>(sel.length + rest.length);
    let w = 0;
    for (const k of sel) ordered[w++] = k;
    for (const k of rest) ordered[w++] = k;
    return ordered;
  };
  if (!cfg.groupOf) {
    return { keys: orderRange(0, matched.length), headerGroups: [] };
  }
  const keys: string[] = [];
  const headerGroups: string[] = [];
  const appendRange = (start: number, end: number): void => {
    for (const k of orderRange(start, end)) keys.push(k);
  };
  let groupStart = 0;
  let current: string | null = null;
  for (let i = 0; i < matched.length; i += 1) {
    const g = cfg.groupOf(matched[i]);
    if (current === null) {
      current = g;
      groupStart = i;
    } else if (g !== current) {
      headerGroups.push(current);
      appendRange(groupStart, i);
      current = g;
      groupStart = i;
    }
  }
  if (current !== null) {
    headerGroups.push(current);
    appendRange(groupStart, matched.length);
  }
  return { keys, headerGroups };
}

/** Assert the projection's option ordering and counts agree with the reference. */
function expectMatchesReference(
  records: readonly SourceRecord[],
  cfg: NavBuildConfig,
  p: NavProjectionData,
): void {
  const ref = referenceOrder(records, cfg);
  const matchedCount = cfg.filter ? records.filter((r) => cfg.filter!(r)).length : records.length;

  // Exact logical counts.
  expect(p.totalOptions).toBe(matchedCount);
  expect(p.groupCount).toBe(ref.headerGroups.length);
  expect(p.totalRows).toBe(matchedCount + ref.headerGroups.length);
  expect(p.keysByOrdinal.length).toBe(matchedCount);
  expect(p.order.length).toBe(matchedCount);
  expect(p.eligibility.length).toBe(matchedCount);
  expect(p.visualRowByOrdinal.length).toBe(matchedCount);

  // Exact ordering.
  expect(p.keysByOrdinal).toEqual(ref.keys);
  expect(p.groupKeys).toEqual(ref.headerGroups);

  // No key silently dropped or duplicated.
  expect(new Set(p.keysByOrdinal).size).toBe(matchedCount);

  // `order[o]` is a valid SOURCE index into the MATCHED set (after filtering — `order` indexes
  // `matched`, not the raw records array) and `keysByOrdinal[o]` is that matched record's key.
  const matched = cfg.filter ? records.filter((r) => cfg.filter!(r)) : records;
  for (let o = 0; o < p.totalOptions; o += 1) {
    const srcIdx = p.order[o];
    expect(srcIdx).toBeGreaterThanOrEqual(0);
    expect(srcIdx).toBeLessThan(matched.length);
    expect(matched[srcIdx].key).toBe(p.keysByOrdinal[o]);
  }
}

// ---- The regression: large flat / grouped projections must not throw ---------

describe('SM-200 — large ungrouped projection (flat)', () => {
  const records = recs(BIG);

  it('builds a large flat projection without RangeError and preserves exact counts/order', () => {
    const cfg: NavBuildConfig = { query: '', fingerprint: 'f', revision: 7 };
    const p = buildNavProjection(records, cfg); // published 1.0.0 threw RangeError here
    expectMatchesReference(records, cfg, p);
    expect(p.keysByOrdinal[0]).toBe(keyOf(0));
    expect(p.keysByOrdinal[BIG - 1]).toBe(keyOf(BIG - 1));
    expect([...p.eligibleOrdinals].length).toBe(BIG);
  });

  it('selected-first at the beginning, middle and end of a large flat set', () => {
    for (const picked of [
      [keyOf(0), keyOf(1)], // beginning
      [keyOf((BIG / 2) | 0), keyOf(((BIG / 2) | 0) + 1)], // middle
      [keyOf(BIG - 1), keyOf(BIG - 2)], // end
    ]) {
      const cfg: NavBuildConfig = { query: '', fingerprint: 'f', revision: 7, selectedFirst: new Set(picked) };
      const p = buildNavProjection(records, cfg);
      expectMatchesReference(records, cfg, p);
      // Selected keys are promoted IN SOURCE ORDER to the front, followed by the remaining keys in
      // source order (selected removed). `picked` may be listed out of order; promotion is by source.
      const pickedAsc = [...picked].sort();
      expect(p.keysByOrdinal.slice(0, picked.length)).toEqual(pickedAsc);
      const remaining = records.map((r) => r.key).filter((k) => !pickedAsc.includes(k));
      expect(p.keysByOrdinal.slice(picked.length)).toEqual(remaining);
    }
  });
});

describe('SM-200 — large grouped projection', () => {
  const records = recs(BIG);
  // A single giant group is the WORST case for the grouped spread site (one flushGroup call).
  const oneGroup = () => 'G';
  // Many groups of 1000 each exercises repeated flushGroup boundaries.
  const thousandGroups = (r: SourceRecord) => 'g' + String(Number(String(r.key).slice(1)) / 1000 | 0);

  it('a single large group builds without RangeError and preserves exact counts/order', () => {
    const cfg: NavBuildConfig = { query: '', fingerprint: 'g', revision: 7, groupOf: oneGroup };
    const p = buildNavProjection(records, cfg);
    expectMatchesReference(records, cfg, p);
    expect(p.groupCount).toBe(1);
    expect(p.totalRows).toBe(BIG + 1);
    expect([...p.groupHeaderRows]).toEqual([0]);
  });

  it('many group boundaries build correctly with exact headers', () => {
    const cfg: NavBuildConfig = { query: '', fingerprint: 'g', revision: 7, groupOf: thousandGroups };
    const p = buildNavProjection(records, cfg);
    expectMatchesReference(records, cfg, p);
    expect(p.groupCount).toBe(BIG / 1000);
    // Headers are at rows 0, 1001, 2002, ... (one header + 1000 options per group).
    expect(p.groupHeaderRows[1]).toBe(1001);
    expect(p.groupHeaderRows[2]).toBe(2002);
  });

  it('selected-first stays WITHIN each group at scale (never crosses a boundary)', () => {
    const cfg: NavBuildConfig = {
      query: '',
      fingerprint: 'g',
      revision: 7,
      groupOf: thousandGroups,
      selectedFirst: new Set([keyOf(999), keyOf(1000), keyOf(129999)]),
    };
    const p = buildNavProjection(records, cfg);
    expectMatchesReference(records, cfg, p);
    // k0999 belongs to group 0 (indices 0..999); promoting it must NOT move it past the header of g1.
    // Group 0 ordering: selected k0999 first, then the rest of group 0 in source order.
    expect(p.keysByOrdinal[0]).toBe(keyOf(999));
    expect(p.keysByOrdinal[1]).toBe(keyOf(0));
    // Group 1 ordering: selected k1000 first inside g1, then the rest of g1.
    // g0 = header(row0) + 1000 options(rows1..1000); g1 header at row 1001; k1000 is g1's first option.
    const g1FirstOptionOrdinal = 1000; // 1000 options already emitted for g0
    expect(p.keysByOrdinal[g1FirstOptionOrdinal]).toBe(keyOf(1000));
  });
});

describe('SM-200 — disabled options at scale (rows preserved, eligibility exact)', () => {
  const records = recs(BIG);
  // Every 100th record disabled.
  const cfg: NavBuildConfig = {
    query: '',
    fingerprint: 'f',
    revision: 7,
    isDisabled: (r) => Number(String(r.key).slice(1)) % 100 === 0,
  };

  it('disabled options remain rows but are ineligible; eligible count is exact', () => {
    const p = buildNavProjection(records, cfg);
    expectMatchesReference(records, cfg, p);
    const disabledCount = Math.ceil(BIG / 100); // indices 0,100,...(BIG-100)
    expect(p.eligibleOptions).toBe(BIG - disabledCount);
    // A disabled ordinal has eligibility 0 and rank -1; an enabled one ranks correctly.
    const disabledOrdinal = p.keysByOrdinal.indexOf(keyOf(0));
    expect(p.eligibility[disabledOrdinal]).toBe(0);
    expect(eligibleRank(p, disabledOrdinal)).toBe(-1);
    const enabledOrdinal = p.keysByOrdinal.indexOf(keyOf(1));
    expect(p.eligibility[enabledOrdinal]).toBe(1);
    expect(eligibleRank(p, enabledOrdinal)).toBe(0);
  });

  it('navigation from a disabled row lands on an eligible neighbour', () => {
    const p = buildNavProjection(records, cfg);
    const disabledRow = p.visualRowByOrdinal[p.keysByOrdinal.indexOf(keyOf(100))];
    const fwd = seekEligibleFromRow(p, disabledRow, 'forward', true);
    expect(fwd?.key).toBe(keyOf(101));
    const back = seekEligibleFromRow(p, disabledRow, 'backward', true);
    expect(back?.key).toBe(keyOf(99));
  });
});

describe('SM-200 — filter at scale', () => {
  const records = recs(BIG);
  // Keep every 1000th key.
  const cfg: NavBuildConfig = {
    query: 'every1000',
    fingerprint: 'x',
    revision: 7,
    filter: (r) => Number(String(r.key).slice(1)) % 1000 === 0,
  };

  it('a filtered large set has the exact number of matches, in source order', () => {
    const p = buildNavProjection(records, cfg);
    expectMatchesReference(records, cfg, p);
    expect(p.totalOptions).toBe(BIG / 1000);
    const expected = Array.from({ length: BIG / 1000 }, (_, i) => keyOf(i * 1000));
    expect(p.keysByOrdinal).toEqual(expected);
  });

  it('an empty filter yields an empty projection (not an error)', () => {
    const emptyCfg: NavBuildConfig = { query: 'none', fingerprint: 'e', revision: 7, filter: () => false };
    const p = buildNavProjection(records, emptyCfg);
    expect(p.totalOptions).toBe(0);
    expect(p.totalRows).toBe(0);
    expect(p.keysByOrdinal).toEqual([]);
    expect(seekEligibleFromRow(p, 0, 'forward', true)).toBeNull();
  });
});

// ---- Window correctness across the whole projection -------------------------

/** Slice logical rows [offset, offset+limit) directly from a projection (independent of provider). */
function sliceRows(p: NavProjectionData, offset: number, limit: number) {
  const out: Array<{ kind: 'header' | 'option'; key: string | null }> = [];
  const headerRows = new Set<number>(p.groupHeaderRows);
  for (let r = offset; r < Math.min(offset + limit, p.totalRows); r += 1) {
    if (headerRows.has(r)) out.push({ kind: 'header', key: null });
    else {
      // find ordinal whose visual row === r (options are dense in row space minus headers)
      // build a row→ordinal lookup lazily is O(N); here we only need small windows so scan prefix.
      let ord = -1;
      for (let o = 0; o < p.visualRowByOrdinal.length; o += 1) {
        if (p.visualRowByOrdinal[o] === r) {
          ord = o;
          break;
        }
      }
      out.push({ kind: 'option', key: ord >= 0 ? p.keysByOrdinal[ord] : null });
    }
  }
  return out;
}

describe('SM-200 — window correctness (first / middle / final)', () => {
  const records = recs(BIG, 'w');
  const window = 24;

  it('flat first/middle/final windows return the exact expected business keys', () => {
    const p = buildNavProjection(records, { query: '', fingerprint: 'f', revision: 7 });

    const first = sliceRows(p, 0, window);
    expect(first.map((r) => r.key)).toEqual(recs(window, 'w').map((r) => r.key));

    const mid = 60_000;
    const midWin = sliceRows(p, mid, window);
    expect(midWin[0].key).toBe(keyOf(mid, 'w'));
    expect(midWin[window - 1].key).toBe(keyOf(mid + window - 1, 'w'));

    // Final window: valid length (may be < window if not a multiple), starting key exact.
    const finalStart = p.totalRows - window;
    const finalWin = sliceRows(p, finalStart, window);
    expect(finalWin.length).toBe(window);
    expect(finalWin[0].key).toBe(keyOf(finalStart, 'w'));
    expect(finalWin[window - 1].key).toBe(keyOf(BIG - 1, 'w'));
  });

  it('grouped window at a group boundary places the header exactly once', () => {
    const g = (r: SourceRecord) => 'g' + String(Number(String(r.key).slice(1)) / 1000 | 0);
    const p = buildNavProjection(records, { query: '', fingerprint: 'g', revision: 7, groupOf: g });
    // Group boundary between g0 and g1: g0 header(0)+1000 opts(1..1000), g1 header row=1001.
    const win = sliceRows(p, 1001 - 5, 12);
    const headerIdx = win.findIndex((r) => r.kind === 'header');
    expect(headerIdx).toBe(5); // header is the 6th row in a window starting at row 996
    expect(win[headerIdx + 1].key).toBe(keyOf(1000, 'w')); // first option of g1
    expect(win.filter((r) => r.kind === 'header').length).toBe(1);
  });
});

// ---- Phased (cooperative) builder: identical output, any slice size ----------

describe('SM-200 — phased builder equals the synchronous facade at 250k', () => {
  const records = recs(ACCEPT);

  function runPhased(records: readonly SourceRecord[], cfg: NavBuildConfig, slice: number): NavProjectionData {
    const ph = createPhasedBuild(records, cfg);
    let steps = 0;
    while (!ph.step(slice)) steps += 1;
    expect(steps).toBeGreaterThan(0);
    return ph.result();
  }

  it('cooperative slicing produces the same projection as the one-shot build', () => {
    const cfg: NavBuildConfig = { query: '', fingerprint: 'f', revision: 9, selectedFirst: new Set([keyOf(1), keyOf(249998)]) };
    const sync = buildNavProjection(records, cfg);
    const phased = runPhased(records, cfg, 4096);
    expectMatchesReference(records, cfg, phased);
    expect(phased.keysByOrdinal).toEqual(sync.keysByOrdinal);
    expect([...phased.order]).toEqual([...sync.order]);
    expect([...phased.visualRowByOrdinal]).toEqual([...sync.visualRowByOrdinal]);
    expect([...phased.eligibleOrdinals]).toEqual([...sync.eligibleOrdinals]);
  });

  it('grouped phased build at 250k matches the reference', () => {
    const g = (r: SourceRecord) => 'g' + String(Number(String(r.key).slice(1)) % 7);
    const cfg: NavBuildConfig = { query: '', fingerprint: 'g', revision: 9, groupOf: g };
    const phased = runPhased(records, cfg, 10_000);
    expectMatchesReference(records, cfg, phased);
  });
});
