// P04-S1 — Real-browser smoke fixture for the additive sparse viewport path.
//
// Bundles the REAL `@smilodon/core/sparse` controller + REAL testing MockViewportDataSource
// (from SOURCE, so we test exactly the files under review) into a single browser ESM module,
// and exposes a tiny imperative API on `window.__SB__`. The runner drives it with Playwright
// Chromium using a real scrollable DOM element whose scrollHeight is produced by the
// controller's geometry — proving deep navigation + bounded materialization in a real browser
// (not jsdom).
import {
  SparseViewportController,
  FixedHeightGeometry,
  FenwickGeometry,
  SparseHeightGeometry,
  SparseNavigator,
} from './packages/core/src/sparse/index';
import {
  MockViewportDataSource,
  mockOptionKey,
} from './packages/core/src/sparse/testing/mock-viewport-data-source';

interface ControllerHandle {
  ds: MockViewportDataSource;
  ctrl: SparseViewportController;
  el: HTMLElement;
  rowHeight: number;
  options: { overscan: number };
}

let current: ControllerHandle | null = null;

function makeController(
  el: HTMLElement,
  opts: {
    optionCount?: number;
    groupSize?: number;
    selectedFirst?: string[];
    geometry?: 'fixed' | 'fenwick' | 'sparse';
    rowHeight?: number;
    overscan?: number;
    /** Disable the first `N` and last `M` options (to exercise disabled-edge navigation). */
    disabledEdges?: { head: number; tail: number };
    viewportPx: number;
  },
): ControllerHandle {
  const rowHeight = opts.rowHeight ?? 32;
  const n = opts.optionCount ?? 100000;
  const edge = opts.disabledEdges;
  const isDisabled = edge
    ? (i: number): boolean => i < edge.head || i >= n - edge.tail
    : undefined;
  const ds = new MockViewportDataSource({
    optionCount: opts.optionCount,
    groupSize: opts.groupSize,
    selectedKeys: opts.groupSize ? [] : undefined,
    isDisabled,
  });
  const geometry =
    opts.geometry === 'fenwick'
      ? new FenwickGeometry(rowHeight)
      : opts.geometry === 'sparse'
        ? new SparseHeightGeometry(rowHeight)
        : new FixedHeightGeometry(rowHeight);
  const overscan = opts.overscan ?? 4;

  // A real scroll container: its content height is written from the controller geometry.
  el.style.cssText = `overflow-y:auto;height:${opts.viewportPx}px;width:300px;position:relative;`;
  el.innerHTML = '<div id="spacer" style="position:relative;width:1px;"></div>';
  const spacer = el.querySelector('#spacer') as HTMLElement;

  const ctrl = new SparseViewportController({
    dataSource: ds,
    geometry,
    overscan,
    estimatedRowHeight: rowHeight,
    viewportHeight: () => el.clientHeight,
    scrollTop: () => el.scrollTop,
  });
  // Fire an initial window load at row 0 (mirrors a real first paint). Async; the runner awaits
  // via `window.__SB__.idle()`.
  const handle: ControllerHandle = { ds, ctrl, el, rowHeight, options: { overscan } };
  (el as unknown as { __sb?: ControllerHandle }).__sb = handle;
  return handle;
}

async function attach(handle: ControllerHandle, selectedFirst?: string[]): Promise<void> {
  const snap = await handle.ds.openQuery({ selectedFirst: new Set(selectedFirst ?? []) });
  handle.ctrl.attachSnapshot(snap.id, snap.revision, snap.totalRows);
  const spacer = handle.el.querySelector('#spacer') as HTMLElement;
  // Logical scroll height from geometry — NO rows materialized to compute it.
  spacer.style.height = `${handle.ctrl.totalHeight()}px`;
  (handle as unknown as { snapId: string }).snapId = snap.id;
}

async function renderWindow(handle: ControllerHandle, startRow: number): Promise<number[]> {
  const win = await handle.ctrl.seekToRow(startRow);
  const host = handle.el.querySelector('#rows');
  if (host && win) {
    host.innerHTML = '';
    win.rows.forEach((row) => {
      const d = document.createElement('div');
      d.setAttribute('data-kind', row.kind);
      d.setAttribute('data-key', row.optionKey ?? row.groupKey ?? '');
      d.textContent = row.optionKey ?? `== ${row.groupKey} ==`;
      d.style.cssText = `position:absolute;top:${handle.ctrl.offsetOfRow(win.startRow + win.rows.indexOf(row))}px;height:${handle.rowHeight}px;`;
      host.appendChild(d);
    });
  }
  return win ? win.rows.map((r) => r.optionKey ?? `<${r.kind}:${r.groupKey}>`) : [];
}

// --- API exposed to the runner ------------------------------------------------
declare global {
  interface Window {
    __SB__: Record<string, unknown>;
  }
}

const api = {
  ready: true,
  async mount(opts: Parameters<typeof makeController>[1]) {
    const host = document.querySelector('#host') as HTMLElement;
    host.innerHTML = '<div id="rows" style="position:relative;"></div>';
    const el = document.createElement('div');
    host.appendChild(el);
    current = makeController(el, opts);
    await attach(current, opts.selectedFirst);
    return { logicalRows: current.ctrl.logicalCount, totalHeight: current.ctrl.totalHeight() };
  },
  /** Load a window at a logical row and return the materialized option keys. */
  async seek(row: number) {
    if (!current) throw new Error('no controller');
    return renderWindow(current, row);
  },
  /** Drive a real deep scroll: set scrollTop, read back the window the controller computes. */
  async scrollTo(scrollTop: number) {
    if (!current) throw new Error('no controller');
    current.el.scrollTop = scrollTop;
    const row = current.ctrl.rowAtOffset(current.el.scrollTop);
    const keys = await renderWindow(current, row);
    return { scrollTop: current.el.scrollTop, row, keys };
  },
  scrollHeight() {
    if (!current) throw new Error('no controller');
    return current.el.scrollHeight;
  },
  maxMaterialized() {
    return current ? current.ds.maxMaterialized : -1;
  },
  totalMaterialized() {
    return current ? current.ds.totalMaterialized : -1;
  },
  maxRequestedWindow() {
    if (!current) return -1;
    let m = 0;
    for (const r of current.ds.requests) m = Math.max(m, r.range.limit);
    return m;
  },
  getRowsRequestCount() {
    return current ? current.ds.requests.filter((r) => r.operation === 'getRows').length : -1;
  },
  resetLog() {
    if (current) current.ds.resetLog();
  },
  /** Navigation capability: first/last/next/prev selectable. */
  async nav(op: 'first' | 'last', fromOption?: number) {
    if (!current) throw new Error('no controller');
    const snapId = (current as unknown as { snapId: string }).snapId;
    const nav = new SparseNavigator(current.ds, snapId as never);
    if (op === 'first') return (await nav.firstRow())?.rowIndex ?? null;
    if (op === 'last') return (await nav.lastRow())?.rowIndex ?? null;
    return null;
  },
  geometryRoundTrip(row: number) {
    if (!current) throw new Error('no controller');
    const off = current.ctrl.offsetOfRow(row);
    return { row, offset: off, rowAtOffset: current.ctrl.rowAtOffset(off) };
  },
  optionKey(i: number) {
    return mockOptionKey(i);
  },
  dispose() {
    if (current) {
      current.ctrl.disconnect();
      current = null;
    }
    (document.querySelector('#host') as HTMLElement).innerHTML = '';
  },
};

window.__SB__ = api;
