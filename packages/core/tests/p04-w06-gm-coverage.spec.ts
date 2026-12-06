import { describe, it, expect } from 'vitest';
import {
  SparseMeasuredGeometry,
  ScrollAnchorCoordinator,
  ResizeObserverMeasurementAdapter,
  type ViewportRow,
  type QuerySnapshotId,
  type AnchorRowResolver,
  type ResizeObserverLike,
  type ResizeObserverCtor,
} from '../src/sparse/index.js';

/**
 * P04-S3 W06 — Consolidated deterministic coverage of GM-01..GM-16.
 *
 * A single place that names every GM requirement and asserts it with synthetic (non-DOM)
 * geometry. The real-browser variable-height variants live in
 * `docs/v2/p04/evidence/w06-browser/`; GM-05/06/07/12/16 are ALSO proven there against real
 * wrapped DOM heights. Here we cover the full set deterministically, including the gaps only
 * synthetic inputs can hit (50k/100k flat sets).
 */
const SNAP = 'gm' as QuerySnapshotId;

function optionRows(n: number): ViewportRow[] {
  const rows: ViewportRow[] = [];
  for (let i = 0; i < n; i += 1) rows.push({ rowKey: `k${i}`, kind: 'option', optionIndex: i, optionKey: `k${i}`, groupKey: null });
  return rows;
}
function groupedRows(groups: number, per: number): ViewportRow[] {
  const rows: ViewportRow[] = [];
  let opt = 0;
  for (let g = 0; g < groups; g += 1) {
    rows.push({ rowKey: `h${g}`, kind: 'group-header', optionIndex: null, optionKey: null, groupKey: `g${g}` });
    for (let j = 0; j < per; j += 1) { rows.push({ rowKey: `k${opt}`, kind: 'option', optionIndex: opt, optionKey: `k${opt}`, groupKey: `g${g}` }); opt += 1; }
  }
  return rows;
}
function resolver(rows: ViewportRow[]): AnchorRowResolver {
  const m = new Map<string, number>();
  rows.forEach((r, i) => m.set(r.rowKey, i));
  return { ordinalOfKey: (s, k) => (s === SNAP ? m.get(k) ?? null : null), keyOfOrdinal: (s, o) => (s === SNAP ? rows[o]?.rowKey ?? null : null) };
}
function geoFor(rows: ViewportRow[], opt = 32, hdr = 32) {
  const g = new SparseMeasuredGeometry({ estimatedOptionHeight: opt, estimatedHeaderHeight: hdr });
  g.reset(SNAP, 1, rows);
  return g;
}
function rep(g: SparseMeasuredGeometry, m: Array<{ rowKey: string; heightPx: number }>) {
  return g.reportMeasurements({ snapshotId: SNAP, layoutGeneration: g.layoutGeneration, revision: 1, measurements: m });
}

describe('P04-S3 W06 — GM-01..GM-16 consolidated', () => {
  it('GM-01 uniform baseline matches fixed-height before measurement', () => {
    const g = geoFor(optionRows(1000));
    expect(g.totalHeight()).toBe(1000 * 32);
    expect(g.offsetOfRow(500)).toBe(500 * 32);
  });

  it('GM-02 distinct header/option estimates', () => {
    const g = geoFor(groupedRows(2, 3), 24, 40);
    expect(g.heightOfRow(0)).toBe(40);
    expect(g.heightOfRow(1)).toBe(24);
  });

  it('GM-03 first measurement replaces estimate exactly', () => {
    const g = geoFor(optionRows(10));
    rep(g, [{ rowKey: 'k4', heightPx: 70 }]);
    expect(g.heightOfRow(4)).toBe(70);
    expect(g.offsetOfRow(5)).toBe(4 * 32 + 70);
  });

  it('GM-04 repeated measurement non-cumulative', () => {
    const g = geoFor(optionRows(10));
    rep(g, [{ rowKey: 'k2', heightPx: 40 }]);
    rep(g, [{ rowKey: 'k2', heightPx: 55 }]);
    expect(g.totalHeight()).toBe(9 * 32 + 55);
  });

  it('GM-05/06 measurement above keeps anchor fixed; below no-op', () => {
    const rows = optionRows(100);
    const g = geoFor(rows);
    const c = new ScrollAnchorCoordinator({ resolver: resolver(rows), geometry: g });
    const top = 40 * 32;
    c.capture(top, SNAP);
    rep(g, [{ rowKey: 'k5', heightPx: 90 }]); // above
    expect(c.reconcile(top, SNAP).apply).toBe(58);
    const top2 = top + 58;
    rep(g, [{ rowKey: 'k80', heightPx: 300 }]); // below
    expect(c.reconcile(top2, SNAP).apply).toBe(0);
  });

  it('GM-07 deep seek after partial distant measurements round-trips', () => {
    const N = 50_000;
    const g = geoFor(optionRows(N));
    rep(g, [{ rowKey: 'k10', heightPx: 90 }, { rowKey: 'k30000', heightPx: 12 }, { rowKey: `k${N - 1}`, heightPx: 70 }]);
    for (const r of [0, 10, 11, 29999, 30000, 30001, N - 1]) expect(g.rowAtOffset(g.offsetOfRow(r))).toBe(r);
  });

  it('GM-08 deep-seek 50k on a flat set before any measurement', () => {
    const N = 50_000;
    const g = geoFor(optionRows(N));
    expect(g.totalHeight()).toBe(N * 32);
    expect(g.rowAtOffset(40_000 * 32)).toBe(40_000);
    expect(g.rowAtOffset(49_999 * 32)).toBe(49_999);
    expect(g.offsetOfRow(49_999)).toBe(49_999 * 32);
  });

  it('GM-09 far-order 100k after partial distant measurement', () => {
    const N = 100_000;
    const g = geoFor(optionRows(N));
    rep(g, [{ rowKey: 'k1', heightPx: 100 }, { rowKey: 'k99998', heightPx: 5 }]);
    expect(g.rowAtOffset(g.offsetOfRow(50_000))).toBe(50_000);
    expect(g.rowAtOffset(g.offsetOfRow(99_999))).toBe(99_999);
    // k1 +68 above everything after it, k99998 -27 at the very end
    expect(g.totalHeight()).toBeCloseTo(N * 32 + 68 - 27, 5);
  });

  it('GM-10 font/width change invalidates measurements (offsets recompute)', () => {
    const g = geoFor(optionRows(100));
    rep(g, [{ rowKey: 'k10', heightPx: 90 }]);
    expect(g.totalHeight()).toBe(99 * 32 + 90);
    const gen = g.invalidate();
    expect(gen).toBe(1);
    expect(g.totalHeight()).toBe(100 * 32); // back to estimate
  });

  it('GM-11 stale snapshot/generation batch rejected wholesale', () => {
    const g = geoFor(optionRows(10));
    expect(g.reportMeasurements({ snapshotId: 'x' as QuerySnapshotId, layoutGeneration: 0, revision: 1, measurements: [{ rowKey: 'k0', heightPx: 99 }] }).batchRejected).toBe('stale-snapshot');
    const stale = { snapshotId: SNAP, layoutGeneration: 0, revision: 1, measurements: [{ rowKey: 'k0', heightPx: 99 }] };
    g.invalidate();
    expect(g.reportMeasurements(stale).batchRejected).toBe('stale-generation');
  });

  it('GM-12 anchor removed by filter -> explicit fallback (no jump)', () => {
    const rows = optionRows(50);
    const g = geoFor(rows);
    const absent: AnchorRowResolver = { ordinalOfKey: () => null, keyOfOrdinal: (s, o) => (s === SNAP ? rows[o]?.rowKey ?? null : null) };
    const c = new ScrollAnchorCoordinator({ resolver: absent, geometry: g });
    c.capture(20 * 32, SNAP);
    const rec = c.reconcile(20 * 32, SNAP);
    expect(rec.fellBack).toBe(true);
    expect(rec.apply).toBe(0);
  });

  it('GM-13 snapshot change during pending measurement (reset drops measurements)', () => {
    const g = geoFor(optionRows(10));
    rep(g, [{ rowKey: 'k0', heightPx: 99 }]);
    g.reset('snap2' as QuerySnapshotId, 2, optionRows(10));
    expect(g.isMeasured(0)).toBe(false);
  });

  it('GM-14 recycled DOM node stale measurement rejected (adapter unobserves on recycle)', () => {
    let cb: ResizeObserverCallback = () => {};
    class RO implements ResizeObserverLike { observed = new Set<Element>(); observe(t: Element){this.observed.add(t);} unobserve(t: Element){this.observed.delete(t);} disconnect(){this.observed.clear();} }
    const g = geoFor(optionRows(10));
    const els: Element[] = [];
    const tasks: Array<() => void> = [];
    const a = new ResizeObserverMeasurementAdapter({ geometry: g, snapshotId: SNAP, revision: 1, ResizeObserver: (class extends RO { constructor(c: ResizeObserverCallback){ super(); cb = c; } }) as unknown as ResizeObserverCtor, schedule: (f) => tasks.push(f) });
    const e0 = { getBoundingClientRect: () => ({ height: 0 }) } as unknown as Element;
    els.push(e0);
    a.updateRows([{ element: e0, rowKey: 'k0' }]);
    a.updateRows([]); // recycle
    // Even if a late resize entry arrives for the recycled node, it is no longer observed.
    cb([{ target: e0, contentRect: { height: 999 }, borderBoxSize: [{ blockSize: 999 }] }] as unknown as ResizeObserverEntry[], {} as ResizeObserver);
    while (tasks.length) tasks.shift()!();
    expect(g.isMeasured(0)).toBe(false);
    a.destroy();
  });

  it('GM-15 invalid heights/out-of-range rejected', () => {
    const g = geoFor(optionRows(10));
    const r = rep(g, [{ rowKey: 'k1', heightPx: 0 }, { rowKey: 'k2', heightPx: -3 }, { rowKey: 'nope', heightPx: 10 }, { rowKey: 'k3', heightPx: 44 }]);
    expect(r.applied).toBe(1);
    expect(r.rejected).toBe(3);
  });

  it('GM-16 Home/End + selected reveal correct', () => {
    const rows = optionRows(50);
    const g = geoFor(rows);
    const c = new ScrollAnchorCoordinator({ resolver: resolver(rows), geometry: g });
    expect(c.revealTarget(SNAP, 'k0')).toBe(0);
    expect(c.revealTarget(SNAP, 'k49')).toBe(49 * 32);
    rep(g, [{ rowKey: 'k3', heightPx: 80 }]);
    expect(c.revealTarget(SNAP, 'k49')).toBe(48 * 32 + 80);
  });
});
