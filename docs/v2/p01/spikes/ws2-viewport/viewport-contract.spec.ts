/**
 * P01 / WS2 — ADR-002 contract tests against the deterministic mock.
 * Run (from repo root): npx vitest run docs/v2/p01/spikes/ws2-viewport
 */
import { describe, it, expect } from 'vitest';
import { asRevision, StaleRevisionError } from './viewport-contract';
import { MockViewportDataSource } from './mock-viewport-source';

const N = 100_000;

describe('ADR-002 ViewportDataSource contract', () => {
  describe('random access at 0 / 50k / 99,999', () => {
    const src = new MockViewportDataSource({ totalOptions: N });
    const rev = src.snapshot().revision;

    // Full-window probes (not near the tail): 0, 50k, 99,990.
    it.each([0, 50_000, 99_990])('offset %i returns 10 rows in O(limit)', async (offset) => {
      const before = src.materializedRows;
      const rows = await src.getRowWindow(rev, offset, 10);
      const touched = src.materializedRows - before;
      expect(rows.length).toBe(10);
      // Correctness: first row's optionIndex == offset (no groups).
      expect(rows[0].optionIndex).toBe(offset);
      expect(rows[0].optionKey).toBe(`opt:${offset}`);
      // O(limit): never materializes preceding rows.
      expect(touched).toBe(10);
    });

    // Exact last index (99,999): correct random access, clamped by F2.
    it('offset 99,999 (last option) addresses the final row and clamps', async () => {
      const before = src.materializedRows;
      const rows = await src.getRowWindow(rev, 99_999, 10);
      expect(rows.length).toBe(1); // only the final row remains
      expect(rows[0].optionIndex).toBe(99_999);
      expect(rows[0].optionKey).toBe('opt:99999');
      expect(src.materializedRows - before).toBe(1); // O(available), not O(offset)
    });
  });

  describe('no preceding materialization (the P00 dense-plan problem)', () => {
    it('window at 99,990 does not touch rows [0,99,990)', async () => {
      const src = new MockViewportDataSource({ totalOptions: N });
      const rev = src.snapshot().revision;
      const rows = await src.getRowWindow(rev, 99_990, 10);
      expect(rows.length).toBe(10);
      // The instrumentation proves only 10 rows were ever built.
      expect(src.maxWindowMaterialized).toBe(10);
      expect(src.materializedRows).toBe(10);
    });
  });

  describe('revision pinning', () => {
    it('reading a stale revision throws StaleRevisionError (F1)', async () => {
      const src = new MockViewportDataSource({ totalOptions: 100 });
      const oldRev = src.snapshot().revision;
      src.bumpRevision();
      await expect(src.getRowWindow(oldRev, 0, 5)).rejects.toBeInstanceOf(StaleRevisionError);
    });

    it('new revision serves windows correctly', async () => {
      const src = new MockViewportDataSource({ totalOptions: 100 });
      src.bumpRevision();
      const rev = src.snapshot().revision;
      const rows = await src.getRowWindow(rev, 10, 3);
      expect(rows.map((r) => r.optionIndex)).toEqual([10, 11, 12]);
    });
  });

  describe('row identity independent of DOM/position', () => {
    it('re-reading the same offset yields identical rowKeys', async () => {
      const src = new MockViewportDataSource({ totalOptions: 1000 });
      const rev = src.snapshot().revision;
      const a = await src.getRowWindow(rev, 500, 5);
      const b = await src.getRowWindow(rev, 500, 5); // simulates DOM recycling
      expect(a.map((r) => r.rowKey)).toEqual(b.map((r) => r.rowKey));
    });
  });

  describe('counts: totalRows = totalOptions + headers', () => {
    const src = new MockViewportDataSource({ totalOptions: 100, groupEvery: 10 });
    const snap = src.snapshot();
    it('reports distinct totals', () => {
      expect(snap.totalOptions).toBe(100);
      expect(snap.totalRows).toBe(100 + 10); // 10 headers
    });

    it('interleaves header rows at correct offsets', async () => {
      // Block layout (groupEvery=10 -> block size 11):
      //   row 0  = g0#h ; rows 1..10  = opts 0..9
      //   row 11 = g1#h ; rows 12..21 = opts 10..19
      // Fetch two full blocks (22 rows) and assert the exact pattern.
      const rows = await src.getRowWindow(snap.revision, 0, 22);
      expect(rows).toHaveLength(22);
      expect(rows[0].kind).toBe('group-header');
      expect(rows[0].rowKey).toBe('g0#h');
      expect(rows[1].kind).toBe('option');
      expect(rows[1].optionIndex).toBe(0);
      expect(rows[10].optionIndex).toBe(9);
      expect(rows[11].kind).toBe('group-header');
      expect(rows[11].rowKey).toBe('g1#h');
      expect(rows[12].kind).toBe('option');
      expect(rows[12].optionIndex).toBe(10);
      expect(rows[21].optionIndex).toBe(19);
      // No headers inside the option runs.
      const optionRuns = rows.slice(1, 11).every((r) => r.kind === 'option');
      expect(optionRuns).toBe(true);
    });

    it('tail block: last group header precedes the last option', async () => {
      // Total rows = 110 (100 options + 10 headers). Last group g9 header at
      // row 99, options 90..99 at rows 100..109.
      const tail = await src.getRowWindow(snap.revision, 99, 11);
      expect(tail).toHaveLength(11);
      expect(tail[0].kind).toBe('group-header');
      expect(tail[0].rowKey).toBe('g9#h');
      expect(tail[1].optionIndex).toBe(90);
      expect(tail[10].optionIndex).toBe(99);
    });
  });

  describe('locateOption / optionIndexToRowIndex invert each other', () => {
    it.each([0, 1, 9, 10, 50, 99])('option %i round-trips', async (optionIndex) => {
      const src = new MockViewportDataSource({ totalOptions: 100, groupEvery: 10 });
      const rev = src.snapshot().revision;
      const rowIndex = await src.optionIndexToRowIndex(rev, optionIndex);
      expect(rowIndex).not.toBeNull();
      const located = await src.locateOption(rev, `opt:${optionIndex}`);
      expect(located).toBe(optionIndex);
      // The row at rowIndex is the option (not a header).
      const [row] = await src.getRowWindow(rev, rowIndex as number, 1);
      expect(row.kind).toBe('option');
      expect(row.optionIndex).toBe(optionIndex);
    });
  });

  describe('failure cases', () => {
    const src = new MockViewportDataSource({ totalOptions: 50 });
    const rev = src.snapshot().revision;

    it('F2: offset+limit beyond total clamps, never over-reads', async () => {
      const rows = await src.getRowWindow(rev, 45, 100);
      expect(rows.length).toBe(5);
      expect(rows.at(-1)!.optionIndex).toBe(49);
    });

    it('F3: negative/non-integer offset rejects', async () => {
      await expect(src.getRowWindow(rev, -1, 5)).rejects.toBeInstanceOf(RangeError);
      await expect(src.getRowWindow(rev, 1.5, 5)).rejects.toBeInstanceOf(RangeError);
    });

    it('F4: locateOption on a non-existent key returns null', async () => {
      expect(await src.locateOption(rev, 'opt:9999')).toBeNull();
      expect(await src.locateOption(rev, 'not-a-key')).toBeNull();
    });

    it('F5: concurrent windows on same revision are independent', async () => {
      const [a, b] = await Promise.all([
        src.getRowWindow(rev, 0, 5),
        src.getRowWindow(rev, 20, 5),
      ]);
      expect(a[0].optionIndex).toBe(0);
      expect(b[0].optionIndex).toBe(20);
    });

    it('F6: zero options -> totalRows 0, empty window, non-null snapshot', async () => {
      const empty = new MockViewportDataSource({ totalOptions: 0 });
      const snap = empty.snapshot();
      expect(snap.totalRows).toBe(0);
      expect(snap.revision).toBe(asRevision(snap.revision as number));
      expect(await empty.getRowWindow(snap.revision, 0, 10)).toEqual([]);
    });
  });

  describe('measureRows feedback (ADR-010 hook)', () => {
    it('records measurements for the current revision, ignores stale', () => {
      const src = new MockViewportDataSource({ totalOptions: 10 });
      const rev = src.snapshot().revision;
      src.measureRows!(rev, [{ rowKey: 'opt:1', heightPx: 44 }]);
      expect(src.measurements.get('opt:1')).toBe(44);
      src.bumpRevision();
      src.measureRows!(rev, [{ rowKey: 'opt:2', heightPx: 99 }]); // stale -> ignored
      expect(src.measurements.has('opt:2')).toBe(false);
    });
  });
});
