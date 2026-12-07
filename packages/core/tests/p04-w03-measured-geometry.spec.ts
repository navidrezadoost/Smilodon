import { describe, it, expect } from 'vitest';
import {
  SparseMeasuredGeometry,
  type ViewportRow,
  type QuerySnapshotId,
} from '../src/sparse/index.js';

const SNAP = 'snap-w03' as QuerySnapshotId;

function optionRows(n: number): ViewportRow[] {
  const rows: ViewportRow[] = [];
  for (let i = 0; i < n; i += 1) {
    rows.push({ rowKey: `opt-${i}`, kind: 'option', optionIndex: i, optionKey: `k${i}`, groupKey: null });
  }
  return rows;
}

/** rows with a header before each group of `per` options. */
function groupedRows(groups: number, per: number): ViewportRow[] {
  const rows: ViewportRow[] = [];
  let opt = 0;
  for (let g = 0; g < groups; g += 1) {
    rows.push({ rowKey: `hdr-${g}`, kind: 'group-header', optionIndex: null, optionKey: null, groupKey: `g${g}` });
    for (let j = 0; j < per; j += 1) {
      rows.push({ rowKey: `opt-${opt}`, kind: 'option', optionIndex: opt, optionKey: `k${opt}`, groupKey: `g${g}` });
      opt += 1;
    }
  }
  return rows;
}

function batch(geo: SparseMeasuredGeometry, meas: Array<{ rowKey: string; heightPx: number }>, snap = SNAP) {
  return {
    snapshotId: snap,
    layoutGeneration: geo.layoutGeneration,
    revision: 1,
    measurements: meas,
  };
}

describe('P04-S3 W03 — SparseMeasuredGeometry', () => {
  it('GM-01: flat estimates match FixedHeightGeometry before any measurement', () => {
    const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32, estimatedHeaderHeight: 32 });
    geo.reset(SNAP, 1, optionRows(1000));
    expect(geo.totalHeight()).toBe(1000 * 32);
    expect(geo.offsetOfRow(0)).toBe(0);
    expect(geo.offsetOfRow(10)).toBe(320);
    expect(geo.rowAtOffset(320)).toBe(10);
    expect(geo.rowAtOffset(319)).toBe(9);
    expect(geo.rowAtOffset(1000 * 32)).toBe(999); // clamped at last row
  });

  it('GM-02: distinct header vs option estimates', () => {
    const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 24, estimatedHeaderHeight: 40 });
    const rows = groupedRows(3, 5); // 3 headers + 15 options = 18 rows
    geo.reset(SNAP, 1, rows);
    // total = 3*40 + 15*24 = 120 + 360 = 480
    expect(geo.totalHeight()).toBe(480);
    // offset of row 0 (header 0) = 0; row 1 (first opt after hdr0) = 40
    expect(geo.offsetOfRow(1)).toBe(40);
    // row 6 = hdr1 → rows: hdr0,o0..o4,hdr1 → offset = 40+5*24 = 160
    expect(geo.offsetOfRow(6)).toBe(160);
    expect(geo.heightOfRow(0)).toBe(40); // header
    expect(geo.heightOfRow(1)).toBe(24); // option
  });

  it('GM-03: a measurement replaces the estimate exactly (no cumulative drift)', () => {
    const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32 });
    geo.reset(SNAP, 1, optionRows(100));
    geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-50', heightPx: 100 }])); // +68 delta
    expect(geo.isMeasured(50)).toBe(true);
    expect(geo.heightOfRow(50)).toBe(100);
    // offset(50) unchanged (correction applies AFTER row 50); offset(51) gains +68.
    expect(geo.offsetOfRow(50)).toBe(50 * 32);
    expect(geo.offsetOfRow(51)).toBe(50 * 32 + 100);
    expect(geo.totalHeight()).toBe(99 * 32 + 100);
    // Re-measuring the SAME value is a no-op (idempotent, no drift).
    geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-50', heightPx: 100 }]));
    expect(geo.totalHeight()).toBe(99 * 32 + 100);
  });

  it('GM-04: repeated measurement of changing heights does not accumulate error', () => {
    const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32 });
    geo.reset(SNAP, 1, optionRows(10));
    for (const h of [40, 50, 45, 60]) geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-3', heightPx: h }]));
    expect(geo.heightOfRow(3)).toBe(60);
    // total = 9*32 + 60
    expect(geo.totalHeight()).toBe(9 * 32 + 60);
  });

  it('GM-11: a batch with a stale snapshot is rejected wholesale', () => {
    const geo = new SparseMeasuredGeometry();
    geo.reset(SNAP, 1, optionRows(10));
    const res = geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-1', heightPx: 50 }], 'other-snap' as QuerySnapshotId));
    expect(res.batchRejected).toBe('stale-snapshot');
    expect(res.applied).toBe(0);
    expect(geo.isMeasured(1)).toBe(false);
  });

  it('GM-11b: a batch with a stale layout generation is rejected wholesale', () => {
    const geo = new SparseMeasuredGeometry();
    geo.reset(SNAP, 1, optionRows(10));
    const stale = { snapshotId: SNAP, layoutGeneration: geo.layoutGeneration, revision: 1, measurements: [{ rowKey: 'opt-1', heightPx: 50 }] };
    geo.invalidate(); // bump generation -> stale batch below
    const res = geo.reportMeasurements(stale);
    expect(res.batchRejected).toBe('stale-generation');
    expect(geo.isMeasured(1)).toBe(false);
  });

  it('GM-15: invalid heights and unknown rows are rejected individually', () => {
    const geo = new SparseMeasuredGeometry();
    geo.reset(SNAP, 1, optionRows(10));
    const res = geo.reportMeasurements(batch(geo, [
      { rowKey: 'opt-1', heightPx: 50 }, // ok
      { rowKey: 'opt-2', heightPx: 0 }, // invalid
      { rowKey: 'opt-3', heightPx: -1 }, // invalid
      { rowKey: 'opt-4', heightPx: Number.NaN }, // invalid
      { rowKey: 'missing', heightPx: 40 }, // unknown row
    ]));
    expect(res.applied).toBe(1);
    expect(res.rejected).toBe(4);
  });

  it('preserves fractional pixel heights', () => {
    const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32 });
    geo.reset(SNAP, 1, optionRows(5));
    geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-0', heightPx: 32.5 }]));
    expect(geo.heightOfRow(0)).toBe(32.5);
    expect(geo.totalHeight()).toBeCloseTo(32.5 + 4 * 32, 5);
  });

  it('GM-13: reset() drops all measurements for a new snapshot (reordering invalidates)', () => {
    const geo = new SparseMeasuredGeometry();
    geo.reset(SNAP, 1, optionRows(10));
    geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-0', heightPx: 99 }]));
    expect(geo.isMeasured(0)).toBe(true);
    geo.reset('snap-2' as QuerySnapshotId, 2, optionRows(10));
    expect(geo.isMeasured(0)).toBe(false);
    expect(geo.totalHeight()).toBe(10 * 32);
  });

  it('GM-12: invalidate() clears measurements and bumps layout generation', () => {
    const geo = new SparseMeasuredGeometry();
    geo.reset(SNAP, 1, optionRows(10));
    geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-0', heightPx: 99 }]));
    const g0 = geo.layoutGeneration;
    const g1 = geo.invalidate();
    expect(g1).toBe(g0 + 1);
    expect(geo.isMeasured(0)).toBe(false);
  });

  it('GM-07: deep-seek inverse is correct after partial distant measurements', () => {
    const N = 50_000;
    const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32 });
    geo.reset(SNAP, 1, optionRows(N));
    // Measure a handful of rows near the top and far away.
    geo.reportMeasurements(batch(geo, [
      { rowKey: 'opt-10', heightPx: 100 },
      { rowKey: 'opt-40000', heightPx: 10 },
      { rowKey: 'opt-49999', heightPx: 80 },
    ]));
    // offset→row→offset round-trip at many depths.
    for (const rowIdx of [0, 10, 11, 1000, 39999, 40000, 40001, 49999]) {
      const off = geo.offsetOfRow(rowIdx);
      expect(geo.rowAtOffset(off)).toBe(rowIdx);
    }
  });

  it('GM-01: grouped selected-first 1000 groups offset/inverse consistent', () => {
    const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 24, estimatedHeaderHeight: 40 });
    const rows = groupedRows(1000, 3); // 1000 headers + 3000 options
    geo.reset(SNAP, 1, rows);
    geo.reportMeasurements(batch(geo, [{ rowKey: 'hdr-500', heightPx: 64 }])); // one tall header
    const total = geo.totalHeight();
    expect(total).toBe(1000 * 40 + 3000 * 24 + (64 - 40));
    // spot-check inverse at a measured header boundary: rowAtOffset(offsetOfRow(idx)) === idx
    const hdrIdx = rows.findIndex((r) => r.rowKey === 'hdr-500');
    expect(geo.rowAtOffset(geo.offsetOfRow(hdrIdx))).toBe(hdrIdx);
    expect(geo.rowAtOffset(geo.offsetOfRow(hdrIdx + 1))).toBe(hdrIdx + 1);
  });

  it('dispose() makes further reports no-ops and queries safe', () => {
    const geo = new SparseMeasuredGeometry();
    geo.reset(SNAP, 1, optionRows(10));
    geo.dispose();
    expect(geo.totalHeight()).toBe(0);
    const res = geo.reportMeasurements(batch(geo, [{ rowKey: 'opt-0', heightPx: 50 }]));
    expect(res.applied).toBe(0);
  });
});
