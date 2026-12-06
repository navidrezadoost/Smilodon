import { describe, it, expect, vi } from 'vitest';
import {
  SparseViewportController,
  FixedHeightGeometry,
  FenwickGeometry,
  SparseHeightGeometry,
  SparseNavigator,
  NavigationUnavailableError,
  type GeometryIndex,
  type SparseViewportDataSource,
  type ViewportDataSource,
  type QuerySnapshotId,
  type RowRange,
} from '../src/sparse/index.js';
import { MockViewportDataSource, mockOptionKey } from '../src/sparse/testing/mock-viewport-data-source.js';

const ROW = 32;
const VIEWPORT = 320; // 10 visible rows

function makeController(ds: MockViewportDataSource, geometry: GeometryIndex = new FixedHeightGeometry(ROW)) {
  return new SparseViewportController({
    dataSource: ds,
    geometry,
    estimatedRowHeight: ROW,
    viewportHeight: () => VIEWPORT,
  });
}

async function attach(ds: MockViewportDataSource, ctrl: SparseViewportController, selectedFirst?: Set<string>) {
  const snap = await ds.openQuery({ selectedFirst });
  ctrl.attachSnapshot(snap.id, snap.revision, snap.totalRows);
  return snap;
}

describe('P04-S1 sparse viewport controller', () => {
  it('sizes geometry from the logical row count without materializing rows', async () => {
    const ds = new MockViewportDataSource();
    const ctrl = makeController(ds);
    await attach(ds, ctrl);
    ds.resetLog();
    expect(ctrl.totalHeight()).toBe(100_000 * ROW);
    expect(ds.requests.length).toBe(0);
    expect(ctrl.logicalCount).toBe(100_000);
  });

  it('materializes only the requested window plus bounded overscan', async () => {
    const ds = new MockViewportDataSource();
    const ctrl = makeController(ds);
    await attach(ds, ctrl);
    ds.resetLog();
    const win = await ctrl.seekToOffset(50_000 * ROW);
    expect(win).not.toBeNull();
    expect(win!.rows.length).toBeLessThanOrEqual(10 + 4 * 2 + 1);
    expect(ds.maxMaterialized).toBeLessThanOrEqual(10 + 4 * 2 + 1);
    expect(win!.rows.map((r) => r.optionKey)).toContain(mockOptionKey(50_000));
  });

  it('preserves stable option keys independent of row position', async () => {
    const ds = new MockViewportDataSource();
    const ctrl = makeController(ds);
    await attach(ds, ctrl);
    const w1 = await ctrl.seekToRow(1000);
    const w2 = await ctrl.seekToRow(1000);
    expect(w1!.rows.map((r) => r.optionKey)).toEqual(w2!.rows.map((r) => r.optionKey));
  });

  it('keeps selection identity independent of the mounted window', async () => {
    const ds = new MockViewportDataSource();
    const ctrl = makeController(ds);
    await attach(ds, ctrl);
    ctrl.setSelectedKeys([mockOptionKey(99_999), mockOptionKey(12)]);
    await ctrl.seekToRow(0);
    expect(ctrl.isSelected(mockOptionKey(99_999))).toBe(true);
    expect(ctrl.selectedRowsInWindow().map((r) => r.optionKey)).toContain(mockOptionKey(12));
  });

  it('generation-validates async windows; superseded window never applies', async () => {
    const ds = new MockViewportDataSource({ delayMs: 20 });
    const ctrl = makeController(ds);
    await attach(ds, ctrl);
    const p1 = ctrl.seekToRow(0);
    const p2 = ctrl.seekToRow(60_000);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBeNull();
    expect(r2).not.toBeNull();
    expect(ctrl.getWindow()!.rows.map((r) => r.optionKey)).toContain(mockOptionKey(60_000));
  });

  it('releases snapshot and cancels work on disconnect', async () => {
    const ds = new MockViewportDataSource();
    const release = vi.spyOn(ds, 'release');
    const ctrl = makeController(ds);
    const snap = await attach(ds, ctrl);
    ctrl.disconnect();
    expect(release).toHaveBeenCalledWith(snap.id);
    expect(ctrl.isDisposed).toBe(true);
    expect(await ctrl.seekToRow(0)).toBeNull();
    await expect(ds.getRows(snap.id, { offset: 0, limit: 1 })).rejects.toBeTruthy();
  });

  it('never overwrites newer query scope with an old window', async () => {
    // Open the snapshots with no delay so both scopes can be attached synchronously;
    // the OLD scope's getRows is held open (delayed) until after the generation bump.
    const ds = new MockViewportDataSource();
    const ctrl = makeController(ds);
    const snapA = await ds.openQuery({ selectedFirst: new Set([mockOptionKey(9_999)]) });
    const snapB = await ds.openQuery({ selectedFirst: new Set([mockOptionKey(777)]) });

    // Defer snapA's getRows: the request is *initiated* immediately but only resolves
    // when we release it — guaranteeing it lands after attachSnapshot(snapB).
    let releaseA!: () => void;
    const gate = new Promise<void>((resolve) => { releaseA = resolve; });
    const gated: ViewportDataSource = {
      openQuery: (o) => ds.openQuery(o),
      getCounts: (s: QuerySnapshotId, sig?: AbortSignal) => ds.getCounts(s, sig),
      locateOption: (s: QuerySnapshotId, k, sig?: AbortSignal) => ds.locateOption(s, k, sig),
      navigationIndex: (s: QuerySnapshotId) => ds.navigationIndex(s),
      release: (s: QuerySnapshotId) => ds.release(s),
      getRows: async (s: QuerySnapshotId, r: RowRange, sig?: AbortSignal) => {
        if (s === snapA.id) await gate;
        return ds.getRows(s, r, sig);
      },
    };
    const gatedCtrl = new SparseViewportController({
      dataSource: gated, geometry: new FixedHeightGeometry(ROW), estimatedRowHeight: ROW, viewportHeight: () => VIEWPORT,
    });

    gatedCtrl.attachSnapshot(snapA.id, snapA.revision, snapA.totalRows);
    const oldSeek = gatedCtrl.seekToRow(0); // in flight on snapA, held by the gate
    gatedCtrl.attachSnapshot(snapB.id, snapB.revision, snapB.totalRows); // bumps generation
    releaseA();

    const applied = await oldSeek;
    expect(applied).toBeNull(); // superseded window never installs
    expect(gatedCtrl.getWindow()).toBeNull();
    const winB = await gatedCtrl.seekToRow(0);
    expect(winB!.rows[0].optionKey).toBe(mockOptionKey(777));
  });
});

describe('P04-S1 deep random-access navigation', () => {
  it('seeks directly to logical option 50,000 without loading preceding pages', async () => {
    const ds = new MockViewportDataSource();
    const ctrl = makeController(ds);
    await attach(ds, ctrl);
    ds.resetLog();
    const win = await ctrl.seekToRow(50_000);
    expect(win).not.toBeNull();
    const getRows = ds.requests.filter((r) => r.operation === 'getRows');
    expect(getRows).toHaveLength(1);
    expect(getRows[0].range.offset).toBeGreaterThanOrEqual(50_000 - 4);
    expect(win!.rows.map((r) => r.optionKey)).toContain(mockOptionKey(50_000));
  });

  it('End resolves the last selectable option in final visual order (skipping disabled)', async () => {
    const ds = new MockViewportDataSource({ isDisabled: (i) => i === 99_999 || i === 99_998 });
    const snap = await ds.openQuery();
    const nav = new SparseNavigator(ds, snap.id);
    const last = await nav.lastRow();
    expect(last!.rowIndex).toBe(99_997);
  });

  it('Home resolves the first selectable option (skipping leading disabled)', async () => {
    const ds = new MockViewportDataSource({ isDisabled: (i) => i < 3 });
    const snap = await ds.openQuery();
    const nav = new SparseNavigator(ds, snap.id);
    const first = await nav.firstRow();
    expect(first!.rowIndex).toBe(3);
  });

  it('navigation skips disabled options and group headers', async () => {
    const ds = new MockViewportDataSource({ groupSize: 50, isDisabled: (i) => i % 7 === 0 });
    const snap = await ds.openQuery();
    const nav = new SparseNavigator(ds, snap.id);
    const next = await nav.nextRow(6);
    const row = (await ds.getRows(snap.id, { offset: next!.rowIndex, limit: 1 })).rows[0];
    expect(row.kind).toBe('option');
    expect(row.disabled).toBe(false);
    expect(row.optionIndex).toBe(8);
  });

  it('locates a selected key far outside the current viewport (point query)', async () => {
    const ds = new MockViewportDataSource();
    const ctrl = makeController(ds);
    const snap = await attach(ds, ctrl);
    await ctrl.seekToRow(0);
    const loc = await ds.locateOption(snap.id, mockOptionKey(85_000));
    expect(loc.rowIndex).toBe(85_000);
    const win = await ctrl.seekToRow(loc.rowIndex!);
    expect(win!.rows.map((r) => r.optionKey)).toContain(mockOptionKey(85_000));
  });

  it('reports the enumeration limitation when a provider has no navigation index', async () => {
    const base = new MockViewportDataSource();
    const snap = await base.openQuery();
    const noNav: SparseViewportDataSource = {
      openQuery: (o) => base.openQuery(o),
      getCounts: (s, sig) => base.getCounts(s, sig),
      getRows: (s, r, sig) => base.getRows(s, r, sig),
      locateOption: (s, k, sig) => base.locateOption(s, k, sig),
    };
    expect(() => new SparseNavigator(noNav, snap.id)).toThrow(NavigationUnavailableError);
  });
});

describe('P04-S1 selected-first + grouped presentation', () => {
  it('promotes selected options only within their groups (group order preserved)', async () => {
    const ds = new MockViewportDataSource({
      optionCount: 100,
      groupSize: 10,
      selectedKeys: [mockOptionKey(5), mockOptionKey(25)],
    });
    const snap = await ds.openQuery({ selectedFirst: new Set([mockOptionKey(5), mockOptionKey(25)]) });
    const g0 = await ds.getRows(snap.id, { offset: 0, limit: 11 });
    expect(g0.rows[0].kind).toBe('group-header');
    expect(g0.rows[0].groupKey).toBe('grp-0');
    expect(g0.rows[1].optionKey).toBe(mockOptionKey(5));
    expect(g0.rows[1].groupKey).toBe('grp-0');
    const next = await ds.getRows(snap.id, { offset: 11, limit: 1 });
    expect(next.rows[0].kind).toBe('group-header');
    expect(next.rows[0].groupKey).toBe('grp-1');
  });

  it('counts headers separately from options in counts', async () => {
    const ds = new MockViewportDataSource({ optionCount: 100, groupSize: 10 });
    const snap = await ds.openQuery();
    const counts = await ds.getCounts(snap.id);
    expect(counts.totalOptions).toBe(100);
    expect(counts.totalRows).toBe(110);
  });

  it('prevents structural headers from entering selection (no optionKey)', async () => {
    const ds = new MockViewportDataSource({ optionCount: 100, groupSize: 10 });
    const snap = await ds.openQuery();
    const win = await ds.getRows(snap.id, { offset: 0, limit: 2 });
    const header = win.rows[0];
    expect(header.kind).toBe('group-header');
    expect(header.optionKey).toBeNull();
    expect(header.optionIndex).toBeNull();
  });

  it('two selects sharing a dataset present different selected-first projections', async () => {
    const ds = new MockViewportDataSource({ optionCount: 1000 });
    const a = await ds.openQuery({ selectedFirst: new Set([mockOptionKey(10)]) });
    const b = await ds.openQuery({ selectedFirst: new Set([mockOptionKey(900)]) });
    const aWin = await ds.getRows(a.id, { offset: 0, limit: 1 });
    const bWin = await ds.getRows(b.id, { offset: 0, limit: 1 });
    expect(aWin.rows[0].optionKey).toBe(mockOptionKey(10));
    expect(bWin.rows[0].optionKey).toBe(mockOptionKey(900));
  });

  it('maps visual rows to option ordinals correctly across headers', async () => {
    const ds = new MockViewportDataSource({ optionCount: 30, groupSize: 10 });
    const snap = await ds.openQuery();
    const win = await ds.getRows(snap.id, { offset: 11, limit: 3 });
    expect(win.rows[0].kind).toBe('group-header');
    expect(win.rows[1].kind).toBe('option');
    expect(win.rows[1].optionIndex).toBe(10);
    expect(win.rows[2].optionIndex).toBe(11);
  });
});

describe('P04-S1 viewport geometry strategies (Step 8)', () => {
  const N = 10_000;
  const H = 40;
  function strategies(): Array<[string, GeometryIndex]> {
    return [
      ['fixed', new FixedHeightGeometry(H)],
      ['fenwick', new FenwickGeometry(H)],
      ['sparse', new SparseHeightGeometry(H)],
    ];
  }

  it.each(strategies())('%s: offset->row->offset round-trips', (_name, geo) => {
    for (const row of [0, 1, 500, 5000, N - 1]) {
      const off = geo.offsetOfRow(row, N);
      expect(off).toBe(row * H);
      expect(geo.rowAtOffset(off, N)).toBe(row);
    }
    expect(geo.totalHeight(N)).toBe(N * H);
  });

  it.each(strategies())('%s: variable-height update keeps conversions consistent', (_name, geo) => {
    if (!geo.measure) return;
    geo.measure(100, 100);
    const base = 100 * H;
    expect(geo.offsetOfRow(100, N)).toBe(base);
    expect(geo.offsetOfRow(101, N)).toBe(base + 100);
    expect(geo.rowAtOffset(base + 1, N)).toBe(100);
    expect(geo.rowAtOffset(base + 99, N)).toBe(100);
    expect(geo.rowAtOffset(base + 100, N)).toBe(101);
  });

  it.each(strategies())('%s: dataset count change does not corrupt geometry', (_name, geo) => {
    if (geo instanceof FenwickGeometry) {
      void geo.totalHeight(1000);
      expect(geo.totalHeight(2000)).toBe(2000 * H);
      expect(geo.totalHeight(500)).toBe(500 * H);
    } else {
      expect(geo.totalHeight(500)).toBe(500 * H);
    }
  });

  it('group-header height difference is represented sparsely', () => {
    const geo = new SparseHeightGeometry(H);
    geo.measure(0, 20);
    geo.measure(11, 20);
    const n = 100;
    expect(geo.totalHeight(n)).toBe(n * H - 20 - 20);
    expect(geo.offsetOfRow(1, n)).toBe(20);
    expect(geo.offsetOfRow(2, n)).toBe(20 + H);
  });

  it('repeated deep seeks are stable across all strategies', () => {
    for (const [, geo] of strategies()) {
      for (let i = 0; i < 50; i += 1) {
        const row = (i * 7919) % N;
        expect(geo.rowAtOffset(geo.offsetOfRow(row, N), N)).toBe(row);
      }
    }
  });
});
