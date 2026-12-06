import { describe, expect, it } from 'vitest';
import { buildNavProjection, fingerprintOf } from '../../src/sparse/nav-build';
import type { SourceRecord } from '../../src/sparse/nav-build';
import { eligibleRank, isHeaderRow, seekEligibleFromRow } from '../../src/sparse/nav-projection';
import { DataHubNavigationIndex } from '../../src/sparse/data-hub-navigation-index';

function recs(spec: Array<[string, number]>): SourceRecord[] {
  return spec.map(([key, n]) => ({ key, value: { n } }));
}

describe('buildNavProjection — flat', () => {
  const records = recs([
    ['a', 0],
    ['b', 1],
    ['c', 2],
    ['d', 3],
    ['e', 4],
  ]);

  it('orders by source order, no headers, totalRows === totalOptions', () => {
    const p = buildNavProjection(records, { query: '', fingerprint: 'f', revision: 1 });
    expect(p.totalOptions).toBe(5);
    expect(p.totalRows).toBe(5);
    expect(p.groupCount).toBe(0);
    expect(p.keysByOrdinal).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([...p.visualRowByOrdinal]).toEqual([0, 1, 2, 3, 4]);
    expect([...p.eligibleOrdinals]).toEqual([0, 1, 2, 3, 4]);
  });

  it('selected-first promotes selected keys to the front, preserving source order', () => {
    const p = buildNavProjection(records, {
      query: '',
      fingerprint: 'f',
      revision: 1,
      selectedFirst: new Set(['d', 'a']),
    });
    expect(p.keysByOrdinal).toEqual(['a', 'd', 'b', 'c', 'e']);
  });

  it('marks disabled records ineligible but still rows', () => {
    const p = buildNavProjection(records, {
      query: '',
      fingerprint: 'f',
      revision: 1,
      isDisabled: (r) => r.key === 'b' || r.key === 'd',
    });
    expect(p.totalOptions).toBe(5);
    expect(p.eligibleOptions).toBe(3);
    expect(p.eligibility[1]).toBe(0); // b
    expect(p.eligibility[3]).toBe(0); // d
    expect([...p.eligibleOrdinals]).toEqual([0, 2, 4]);
  });

  it('filter removes records entirely (not rows)', () => {
    const p = buildNavProjection(records, {
      query: 'x',
      fingerprint: 'f',
      revision: 1,
      filter: (r) => r.key === 'a' || r.key === 'c',
    });
    expect(p.totalOptions).toBe(2);
    expect(p.keysByOrdinal).toEqual(['a', 'c']);
  });
});

describe('buildNavProjection — grouped', () => {
  const records = recs([
    ['a1', 0],
    ['a2', 1],
    ['b1', 2],
    ['b2', 3],
    ['b3', 4],
  ]);
  const groupOf = (r: SourceRecord) => (r.key[0] === 'a' ? 'A' : 'B');

  it('inserts a header before each group; headers count as rows', () => {
    const p = buildNavProjection(records, { query: '', fingerprint: 'f', revision: 1, groupOf });
    expect(p.totalOptions).toBe(5);
    expect(p.groupCount).toBe(2);
    expect(p.totalRows).toBe(7); // 5 options + 2 headers
    expect(p.groupKeys).toEqual(['A', 'B']);
    // Layout: [H(A), a1, a2, H(B), b1, b2, b3]
    expect([...p.groupHeaderRows]).toEqual([0, 3]);
    expect([...p.visualRowByOrdinal]).toEqual([1, 2, 4, 5, 6]);
  });

  it('selected-first is applied WITHIN groups (never crosses a group boundary)', () => {
    const p = buildNavProjection(records, {
      query: '',
      fingerprint: 'f',
      revision: 1,
      groupOf,
      selectedFirst: new Set(['a2', 'b1']),
    });
    expect(p.keysByOrdinal).toEqual(['a2', 'a1', 'b1', 'b2', 'b3']);
    expect([...p.groupHeaderRows]).toEqual([0, 3]);
  });

  it('seekEligibleFromRow skips headers and disabled options', () => {
    const p = buildNavProjection(records, {
      query: '',
      fingerprint: 'f',
      revision: 1,
      groupOf,
      isDisabled: (r) => r.key === 'a1',
    });
    // Row 0 is header A; forward from 0 should reach a2 (row 2; a1 disabled at row 1).
    const fwd = seekEligibleFromRow(p, 0, 'forward', true);
    expect(fwd?.key).toBe('a2');
    expect(fwd?.rowOffset).toBe(2);
    // Backward from row 3 (header B) should reach a2 (row 2).
    const back = seekEligibleFromRow(p, 3, 'backward', false);
    expect(back?.key).toBe('a2');
    expect(isHeaderRow(p, 3)).toBe(true);
    expect(isHeaderRow(p, 2)).toBe(false);
  });
});

describe('DataHubNavigationIndex + eligibleRank', () => {
  const records = recs([
    ['a', 0],
    ['b', 1],
    ['c', 2],
    ['d', 3],
    ['e', 4],
    ['f', 5],
  ]);
  const p = buildNavProjection(records, {
    query: '',
    fingerprint: 'f',
    revision: 1,
    isDisabled: (r) => r.key === 'b' || r.key === 'd',
  });
  const idx = new DataHubNavigationIndex(p);

  it('rank of eligible / ineligible', () => {
    expect(eligibleRank(p, 0)).toBe(0); // a
    expect(eligibleRank(p, 1)).toBe(-1); // b disabled
    expect(eligibleRank(p, 2)).toBe(1); // c
    expect(eligibleRank(p, 4)).toBe(2); // e
  });

  it('first/last eligible', () => {
    expect(idx.firstEligible()?.key).toBe('a');
    expect(idx.lastEligible()?.key).toBe('f');
  });

  it('next/previous eligible skip disabled', () => {
    expect(idx.nextEligibleAfter(0)?.key).toBe('c'); // skip b
    expect(idx.nextEligibleAfter(2)?.key).toBe('e'); // skip d
    expect(idx.nextEligibleAfter(4)?.key).toBe('f');
    expect(idx.nextEligibleAfter(5)).toBeNull();
    expect(idx.previousEligibleBefore(5)?.key).toBe('e');
    expect(idx.previousEligibleBefore(4)?.key).toBe('c'); // skip d
    expect(idx.previousEligibleBefore(2)?.key).toBe('a'); // skip b
    expect(idx.previousEligibleBefore(0)).toBeNull();
  });

  it('locateKey resolves key → ordinal + row', () => {
    const t = idx.locateKey('e');
    expect(t).toEqual({ key: 'e', rowOffset: 4, optionOrdinal: 4 });
    expect(idx.locateKey('zzz')).toBeNull();
  });
});

describe('fingerprintOf', () => {
  it('is stable and order-independent for the selected set', () => {
    const a = fingerprintOf({ query: '', grouping: 'none', selectedFirst: new Set(['x', 'y']), sortKey: 'key', presentation: 'list' });
    const b = fingerprintOf({ query: '', grouping: 'none', selectedFirst: new Set(['y', 'x']), sortKey: 'key', presentation: 'list' });
    expect(a).toBe(b);
  });

  it('differs when the selected set differs', () => {
    const a = fingerprintOf({ query: '', grouping: 'none', selectedFirst: new Set(['x']), sortKey: 'key', presentation: 'list' });
    const b = fingerprintOf({ query: '', grouping: 'none', selectedFirst: new Set(['y']), sortKey: 'key', presentation: 'list' });
    expect(a).not.toBe(b);
  });

  it('differs when query differs', () => {
    const a = fingerprintOf({ query: 'a', grouping: 'none', selectedFirst: new Set(), sortKey: 'key', presentation: 'list' });
    const b = fingerprintOf({ query: 'b', grouping: 'none', selectedFirst: new Set(), sortKey: 'key', presentation: 'list' });
    expect(a).not.toBe(b);
  });
});
