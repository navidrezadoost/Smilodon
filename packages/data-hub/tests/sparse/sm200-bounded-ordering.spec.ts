/**
 * SM-200-SPARSE-PROJECTION-01-R1 §2 — Bounded ordering construction (structural fail-before).
 *
 * The accepted SM-200 correction removed the unbounded `push(...sel, ...rest)` argument expansion,
 * but the order phase still called `stepOrder(_slice)` and IGNORED its slice: a flat build emitted
 * the whole `[0, N)` range in one step, and a grouped build scanned every group (and emitted a
 * whole group) in one step. For 250k that is a single dataset-sized synchronous task — it never
 * yielded, defeating the cooperative contract.
 *
 * These tests BOUND the order phase against the slice budget. They are structural and deterministic:
 *
 *  - FLAT:   drive `createPhasedBuild` with a small fixed slice and assert each `step()` advances
 *            the emitted ordinal count by AT MOST the slice. Against the OLD implementation the
 *            first order step emits the entire N (≫ slice) → the per-step bound fails.
 *  - GROUPED: instrument `groupOf` to count visits per step; assert no step visits more than
 *            ~slice records (a single giant group must be scanned/emitted in chunks; many small
 *            groups must be scanned in chunks), and that the final projection still equals the
 *            synchronous build byte-for-byte.
 *
 * We also prove the SELECTED-FIRST partition stays stable across slice boundaries and that a
 * single giant group and a huge number of groups both stay within the budget.
 */
import { describe, expect, it } from 'vitest';
import {
  buildNavProjection,
  createPhasedBuild,
  type NavBuildConfig,
  type SourceRecord,
} from '../../src/sparse/nav-build';
import type { NavProjectionData } from '../../src/sparse/nav-projection';

function keyOf(i: number, prefix = 'k'): string {
  return prefix + String(i).padStart(7, '0');
}

function recs(n: number, prefix = 'k', regionOf?: (i: number) => string): SourceRecord[] {
  const out: SourceRecord[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = {
      key: keyOf(i, prefix),
      value: { n: i, label: `Label ${i}`, region: regionOf ? regionOf(i) : 'g0' },
    };
  }
  return out;
}

/** Drive a phased build; returns the projection and the number of steps taken. */
function drive(
  records: readonly SourceRecord[],
  cfg: NavBuildConfig,
  slice: number,
): { proj: NavProjectionData; steps: number } {
  const ph = createPhasedBuild(records, cfg);
  let steps = 0;
  for (;;) {
    const done = ph.step(slice);
    steps += 1;
    if (done) break;
    if (steps > 5_000_000) throw new Error('phased build did not terminate');
  }
  return { proj: ph.result(), steps };
}

const N = 130_000;
const SLICE = 4096;

function sameProjection(a: NavProjectionData, b: NavProjectionData): void {
  expect(a.totalOptions).toBe(b.totalOptions);
  expect(a.totalRows).toBe(b.totalRows);
  expect(a.eligibleOptions).toBe(b.eligibleOptions);
  expect(a.groupCount).toBe(b.groupCount);
  expect([...a.order]).toEqual([...b.order]);
  expect(a.keysByOrdinal).toEqual(b.keysByOrdinal);
  expect([...a.eligibility]).toEqual([...b.eligibility]);
  expect([...a.eligibleOrdinals]).toEqual([...b.eligibleOrdinals]);
  expect([...a.visualRowByOrdinal]).toEqual([...b.visualRowByOrdinal]);
  expect([...a.groupHeaderRows]).toEqual([...b.groupHeaderRows]);
  expect(a.groupKeys).toEqual(b.groupKeys);
}

describe('SM-200-R1 §2 — FLAT order phase is bounded by the slice', () => {
  it('never examines more than ~`slice` source indices in a single step (fail-before: one step examines all N)', () => {
    const records = recs(N);
    const baseSelected = new Set([keyOf(7), keyOf(65_000), keyOf(N - 1)]);
    // Instrument selectedFirst.has(): the emit pass consults it exactly once per examined index,
    // so counting lookups per step directly bounds the ORDER-phase work per step.
    let hasCountThisStep = 0;
    const instrumented = {
      has(k: string) {
        hasCountThisStep += 1;
        return baseSelected.has(k);
      },
    } as unknown as ReadonlySet<string>;
    const cfg: NavBuildConfig = {
      query: '',
      fingerprint: 'fp-flat-bounded',
      revision: 1,
      selectedFirst: instrumented,
    };

    const ph = createPhasedBuild(records, cfg);
    let maxHasPerStep = 0;
    for (;;) {
      hasCountThisStep = 0;
      const done = ph.step(SLICE);
      maxHasPerStep = Math.max(maxHasPerStep, hasCountThisStep);
      if (done) break;
      if (maxHasPerStep > 5_000_000) throw new Error('no terminate');
    }

    // The projection must be exactly the synchronous result.
    const sync = buildNavProjection(records, cfg);
    sameProjection(ph.result(), sync);

    // Each ORDER step examines at most `slice` indices (the emit budget is shared across the
    // selected and unselected passes within one step). Allow +2 for a pass-boundary probe.
    // Against the OLD implementation the first order step examined all N (≫ slice) → fail-before.
    expect(maxHasPerStep).toBeLessThanOrEqual(SLICE + 2);
  }, 120_000);

  it('selected-first partition is stable across slice boundaries (byte-identical to sync)', () => {
    const records = recs(N);
    // Selected keys spread across the whole range, including boundaries the slice falls on.
    const selected = new Set<string>();
    for (let i = 0; i < N; i += 997) selected.add(keyOf(i));
    const cfg: NavBuildConfig = { query: '', fingerprint: 'fp-sel', revision: 2, selectedFirst: selected };

    const sync = buildNavProjection(records, cfg);
    const { proj } = drive(records, cfg, SLICE);
    sameProjection(proj, sync);

    // First `selected.size` ordinals are exactly the selected keys, in source order.
    const selectedInSourceOrder = [...selected].sort();
    expect(proj.keysByOrdinal.slice(0, selected.size)).toEqual(selectedInSourceOrder);
  }, 120_000);
});

describe('SM-200-R1 §2 — GROUPED order phase is bounded by the slice', () => {
  it('a SINGLE giant group scans at most `slice` records per step (fail-before: one step scanned all N)', () => {
    const records = recs(N, 'k', () => 'one');
    let visitsThisStep = 0;
    let maxVisits = 0;
    const cfg: NavBuildConfig = {
      query: '',
      fingerprint: 'fp-giant',
      revision: 3,
      selectedFirst: new Set([keyOf(10), keyOf(N - 10)]),
      groupOf: (r) => {
        visitsThisStep += 1;
        return String((r.value as { region: string }).region);
      },
    };

    const ph = createPhasedBuild(records, cfg);
    for (;;) {
      visitsThisStep = 0;
      const done = ph.step(SLICE);
      maxVisits = Math.max(maxVisits, visitsThisStep);
      if (done) break;
    }
    const sync = buildNavProjection(records, cfg);
    sameProjection(ph.result(), sync);
    // Group scan is bounded; the giant group is emitted in chunks, not scanned all at once.
    expect(maxVisits).toBeLessThanOrEqual(SLICE + 2);
    expect(sync.groupCount).toBe(1);
    expect(sync.totalRows).toBe(N + 1);
  }, 120_000);

  it('a huge number of small groups scans at most `slice` records per step', () => {
    // One group per record → N groups (the worst case for group-header work).
    const records = recs(N, 'k', (i) => 'g' + i);
    let visitsThisStep = 0;
    let maxVisits = 0;
    const cfg: NavBuildConfig = {
      query: '',
      fingerprint: 'fp-many',
      revision: 4,
      groupOf: (r) => {
        visitsThisStep += 1;
        return String((r.value as { region: string }).region);
      },
    };
    const ph = createPhasedBuild(records, cfg);
    for (;;) {
      visitsThisStep = 0;
      const done = ph.step(SLICE);
      maxVisits = Math.max(maxVisits, visitsThisStep);
      if (done) break;
    }
    const sync = buildNavProjection(records, cfg);
    sameProjection(ph.result(), sync);
    expect(maxVisits).toBeLessThanOrEqual(SLICE + 2);
    expect(sync.groupCount).toBe(N);
    expect(sync.totalRows).toBe(2 * N);
    // Headers are placed exactly once, in order.
    expect([...ph.result().groupHeaderRows]).toEqual(
      Array.from({ length: N }, (_, i) => i * 2),
    );
  }, 120_000);

  it('selected-first stays WITHIN each group across slice boundaries', () => {
    // 100 groups of 1300, with selected keys at group starts and ends.
    const records = recs(N, 'k', (i) => 'g' + Math.floor(i / 1300).toString().padStart(3, '0'));
    const selected = new Set<string>();
    for (let g = 0; g < 100; g += 1) {
      selected.add(keyOf(g * 1300));
      selected.add(keyOf(g * 1300 + 1299));
    }
    const cfg: NavBuildConfig = { query: '', fingerprint: 'fp-within', revision: 5, selectedFirst: selected, groupOf: (r) => String((r.value as { region: string }).region) };
    const sync = buildNavProjection(records, cfg);
    const { proj } = drive(records, cfg, SLICE);
    sameProjection(proj, sync);

    // Verify, per group, the first ordinal is a selected key from that group and it does not cross.
    const keys = proj.keysByOrdinal;
    // Find group boundaries via groupHeaderRows: option ordinals between headers.
    let ord = 0;
    for (let h = 0; h < proj.groupHeaderRows.length; h += 1) {
      const groupKey = proj.groupKeys[h];
      const gIdx = Number(groupKey.slice(1));
      const groupStart = gIdx * 1300;
      // This group has 1300 options; the first two ordinals are its selected keys (source order).
      expect(keys[ord]).toBe(keyOf(groupStart));
      expect(keys[ord + 1]).toBe(keyOf(groupStart + 1299));
      ord += 1300;
    }
    expect(ord).toBe(N);
  }, 120_000);
});

describe('SM-200-R1 §2 — resumable order equals synchronous at 250k (flat + grouped)', () => {
  const ACCEPT = 250_000;
  it('flat phased 250k equals sync', () => {
    const records = recs(ACCEPT, 'a');
    const cfg: NavBuildConfig = { query: '', fingerprint: 'fp-250-flat', revision: 9, selectedFirst: new Set([keyOf(1), keyOf(ACCEPT - 2)]) };
    const sync = buildNavProjection(records, cfg);
    const { proj } = drive(records, cfg, 4096);
    sameProjection(proj, sync);
  }, 180_000);

  it('grouped phased 250k equals sync', () => {
    const records = recs(ACCEPT, 'a', (i) => 'g' + (i % 7));
    const cfg: NavBuildConfig = { query: '', fingerprint: 'fp-250-grp', revision: 9, groupOf: (r) => String((r.value as { region: string }).region) };
    const sync = buildNavProjection(records, cfg);
    const { proj } = drive(records, cfg, 10_000);
    sameProjection(proj, sync);
  }, 180_000);
});
