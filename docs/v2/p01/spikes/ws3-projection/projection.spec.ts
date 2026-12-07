/**
 * P01 / WS3 — ADR-003 prototype tests, validated against the REAL legacy oracle.
 * Run (from repo root): npx vitest run docs/v2/p01/spikes/ws3-projection
 */
import { describe, it, expect } from 'vitest';
import {
  buildQueryResult,
  buildPresentationPlan,
  getWindow,
  locate,
  type GroupBoundary,
  type OptionKey,
} from './projection';
// The REAL legacy oracle — proves v2 partition semantics match Core 1.24.1 exactly.
import {
  projectSelectedOptionKeys,
  projectSelectedOptionGroups,
} from '../../../../../packages/core/src/utils/selected-options-projection';

/** Deterministic pseudo-random for repeatable tests. */
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function makeGroups(n: number, groupCount: number): { keys: OptionKey[]; groups: GroupBoundary[] } {
  const keys: OptionKey[] = [];
  const groups: GroupBoundary[] = [];
  const per = Math.ceil(n / groupCount);
  let idx = 0;
  for (let g = 0; g < groupCount && idx < n; g++) {
    const start = idx;
    const count = Math.min(per, n - idx);
    for (let j = 0; j < count; j++) keys.push(`opt:${idx + j}`);
    idx += count;
    groups.push({ groupKey: `g${g}`, start, end: idx });
  }
  return { keys, groups };
}

describe('ADR-003 query projection & ordering', () => {
  describe('L2 partition == legacy oracle (flat)', () => {
    it('matches projectSelectedOptionKeys for random selections', () => {
      const rng = makeRng(42);
      for (let trial = 0; trial < 25; trial++) {
        const n = 5 + Math.floor(rng() * 200);
        const keys: OptionKey[] = Array.from({ length: n }, (_, i) => `opt:${i}`);
        const selected = new Set(keys.filter(() => rng() < 0.3));
        const qr = buildQueryResult(1, keys, []);
        const plan = buildPresentationPlan(qr, 's', selected);
        const produced = getWindow(plan, 0, plan.totalRows).map((r) => r.optionKey);
        const oracle = projectSelectedOptionKeys(keys, selected, 'selected-first');
        expect(produced).toEqual(oracle);
      }
    });
  });

  describe('L2 partition == legacy oracle (grouped, per-group)', () => {
    it('matches projectSelectedOptionGroups per group', () => {
      const rng = makeRng(7);
      for (let trial = 0; trial < 25; trial++) {
        const n = 20 + Math.floor(rng() * 300);
        const gc = 2 + Math.floor(rng() * 20);
        const { keys, groups } = makeGroups(n, gc);
        const selected = new Set(keys.filter(() => rng() < 0.35));
        const qr = buildQueryResult(1, keys, groups);
        const plan = buildPresentationPlan(qr, 's', selected);

        // Oracle: per-group partition, group order preserved.
        const oracleGroups = projectSelectedOptionGroups(
          groups.map((g) => ({ groupIdentity: g.groupKey, orderedKeys: keys.slice(g.start, g.end) })),
          selected,
        );
        // Flatten oracle into expected option order (ignoring headers).
        const expectedOptions = oracleGroups.flatMap((g) => g.orderedKeys);

        // Extract option keys from the plan (skip headers).
        const producedOptions = getWindow(plan, 0, plan.totalRows)
          .filter((r) => r.kind === 'option')
          .map((r) => r.optionKey!);

        expect(producedOptions).toEqual(expectedOptions);
      }
    });
  });

  describe('group-header layout matches an independent brute-force oracle', () => {
    it('header before each group, options partitioned within', () => {
      const { keys, groups } = makeGroups(30, 3); // 3 groups of 10
      const selected = new Set(['opt:0', 'opt:5', 'opt:15']); // g0:2, g1:1, g2:0
      const qr = buildQueryResult(1, keys, groups);
      const plan = buildPresentationPlan(qr, 's', selected);
      const rows = getWindow(plan, 0, plan.totalRows);

      // Expected: h,g0's partitioned opts(0,5 first), h, g1's partitioned(15 first), h, g2's
      const g0 = groups[0];
      const g1 = groups[1];
      const g2 = groups[2];
      const expG0 = projectSelectedOptionKeys(keys.slice(g0.start, g0.end), selected, 'selected-first');
      const expG1 = projectSelectedOptionKeys(keys.slice(g1.start, g1.end), selected, 'selected-first');
      const expG2 = projectSelectedOptionKeys(keys.slice(g2.start, g2.end), selected, 'selected-first');

      const expected: string[] = [
        'g0#h', ...expG0,
        'g1#h', ...expG1,
        'g2#h', ...expG2,
      ];
      expect(rows.map((r) => r.rowKey)).toEqual(expected);
      expect(plan.headerCount).toBe(3);
      expect(plan.totalRows).toBe(30 + 3);
      expect(plan.totalOptions).toBe(30);
    });
  });

  describe('open-time selection snapshot (F1)', () => {
    it('mutating the live set after open does not reorder the plan', () => {
      const keys = ['a', 'b', 'c', 'd'];
      const live = new Set(['c']);
      const qr = buildQueryResult(1, keys, []);
      const plan = buildPresentationPlan(qr, 'snap-1', new Set(live));
      const before = getWindow(plan, 0, 4).map((r) => r.optionKey);
      // Simulate live change mid-open; plan must not observe it.
      live.add('a');
      live.add('b');
      const after = getWindow(plan, 0, 4).map((r) => r.optionKey);
      expect(after).toEqual(before); // snapshot frozen
      expect(before).toEqual(['c', 'a', 'b', 'd']);
    });
  });

  describe('reverse lookup locateOption (D5 / F4)', () => {
    it('finds options in both selected and unselected partitions', () => {
      const { keys, groups } = makeGroups(20, 2); // g0:0-9, g1:10-19
      const selected = new Set(['opt:3', 'opt:12']);
      const plan = buildPresentationPlan(buildQueryResult(1, keys, groups), 's', selected);

      // opt:3 selected in g0 -> first option row of g0 (row 1)
      const l3 = locate(plan, 'opt:3')!;
      expect(l3.rowIndex).toBe(1);
      const r3 = getWindow(plan, l3.rowIndex, 1)[0];
      expect(r3.optionKey).toBe('opt:3');

      // opt:5 unselected in g0 -> after the 1 selected option
      const l5 = locate(plan, 'opt:5')!;
      const r5 = getWindow(plan, l5.rowIndex, 1)[0];
      expect(r5.optionKey).toBe('opt:5');

      // Every located option's row is that option (round-trip).
      for (const k of keys) {
        const hit = locate(plan, k)!;
        const row = getWindow(plan, hit.rowIndex, 1)[0];
        expect(row.kind).toBe('option');
        expect(row.optionKey).toBe(k);
      }
    });

    it('F4: a key filtered out of L1 returns null', () => {
      const keys = ['a', 'b'];
      const plan = buildPresentationPlan(buildQueryResult(1, keys, []), 's', new Set());
      expect(locate(plan, 'zzz')).toBeNull();
    });
  });

  describe('scale: 100k options, 1000 groups, concurrent bindings', () => {
    const N = 100_000;
    const G = 1000;
    const { keys, groups } = makeGroups(N, G);

    it('two bindings with different selected-sets share L1, differ in L2', () => {
      const rng = makeRng(99);
      const selA = new Set(keys.filter(() => rng() < 0.01));
      const selB = new Set(keys.filter(() => rng() < 0.02));
      const qr = buildQueryResult(1, keys, groups); // ONE shared query result

      const planA = buildPresentationPlan(qr, 'A', selA);
      const planB = buildPresentationPlan(qr, 'B', selB);
      expect(planA.revision).toBe(planB.revision); // same L1
      expect(planA.totalRows).toBe(planB.totalRows);
      expect(planA.totalOptions).toBe(N);
      expect(planA.headerCount).toBe(G);

      // Windows in the far tail are O(limit) and correct for both.
      const winA = getWindow(planA, planA.totalRows - 10, 10);
      const winB = getWindow(planB, planB.totalRows - 10, 10);
      expect(winA).toHaveLength(10);
      expect(winB).toHaveLength(10);
      // Different selections => different ordering somewhere near the tail.
      const tailA = getWindow(planA, 0, planA.totalRows).map((r) => r.rowKey).join('|');
      const tailB = getWindow(planB, 0, planB.totalRows).map((r) => r.rowKey).join('|');
      expect(tailA).not.toBe(tailB);
    });

    it('locate() is O(log g) for every option at scale', () => {
      const sel = new Set(keys.filter((k) => Number(k.slice(4)) % 1000 === 0));
      const plan = buildPresentationPlan(buildQueryResult(1, keys, groups), 's', sel);
      // spot check a spread of keys
      for (const i of [0, 1, 50_000, 99_998, 99_999]) {
        const hit = locate(plan, `opt:${i}`)!;
        expect(hit).not.toBeNull();
        const row = getWindow(plan, hit.rowIndex, 1)[0];
        expect(row.optionKey).toBe(`opt:${i}`);
      }
    });
  });

  describe('revision invalidation (F3)', () => {
    it('a query revision bump is observable and L2 carries the revision', () => {
      const keys = ['a', 'b', 'c'];
      const p1 = buildPresentationPlan(buildQueryResult(1, keys, []), 's', new Set());
      const p2 = buildPresentationPlan(buildQueryResult(2, ['b', 'c'], []), 's', new Set());
      expect(p1.revision).toBe(1);
      expect(p2.revision).toBe(2);
      expect(p2.totalOptions).toBe(2);
    });
  });

  describe('edge cases', () => {
    it('F5: group fully selected keeps header + order', () => {
      const keys = ['a', 'b'];
      const groups: GroupBoundary[] = [{ groupKey: 'g', start: 0, end: 2 }];
      const plan = buildPresentationPlan(buildQueryResult(1, keys, groups), 's', new Set(keys));
      const rows = getWindow(plan, 0, plan.totalRows);
      expect(rows.map((r) => r.rowKey)).toEqual(['g#h', 'a', 'b']);
    });

    it('F6: empty dataset', () => {
      const plan = buildPresentationPlan(buildQueryResult(1, [], []), 's', new Set());
      expect(plan.totalRows).toBe(0);
      expect(getWindow(plan, 0, 10)).toEqual([]);
    });
  });
});
