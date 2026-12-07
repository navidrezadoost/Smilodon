// P04-S2 — Real-browser evidence fixture: REAL @smilodon/data-hub provider over REAL IndexedDB,
// driving the REAL @smilodon/core/sparse controller.
//
// Everything is imported from SOURCE (the files under review) and bundled into one browser ESM
// module by esbuild. Uses Chromium's NATIVE IndexedDB (not fake-indexeddb) so the projection is
// genuinely persisted and read back from IDB. Exposes `window.__SP2__` for the Playwright runner.
import {
  IdbStore,
  SnapshotInstaller,
  AccessGate,
  ScopedHub,
  DataHubSparseProvider,
  CURRENT_SCHEMA_VERSION,
} from './packages/data-hub/src/index';
import {
  SparseViewportController,
  FixedHeightGeometry,
  FenwickGeometry,
  SparseHeightGeometry,
} from './packages/core/src/sparse/index';
import type { StoredRecord } from './packages/data-hub/src/types';

interface Metrics {
  streamOrderedCalls: number;
  readNavProjectionCalls: number;
  writeNavProjectionCalls: number;
  resolveByKeysCalls: number;
  resolveByKeysKeyTotal: number;
  maxResolveByKeysBatch: number;
  getRowsCalls: number;
  maxGetRowsLimit: number;
}

let dbCounter = 0;
function freshDbName(prefix: string): string {
  dbCounter += 1;
  return `${prefix}-${Date.now()}-${dbCounter}`;
}

interface Handle {
  store: IdbStore;
  hub: ScopedHub;
  provider: DataHubSparseProvider;
  controller: SparseViewportController;
  el: HTMLElement;
  rowHeight: number;
  metrics: Metrics;
  snapId: string;
  dbName: string;
  ref: { datasetKey: string; scopeIdentity: string };
  dispose(): Promise<void>;
}

let current: Handle | null = null;

function makeRecords(n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    const key = `opt-${String(i).padStart(6, '0')}`;
    out.push({ key, value: { label: `Label ${i}`, n: i } });
  }
  return out;
}

interface Stack {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
  ref: { datasetKey: string; scopeIdentity: string };
}

async function makeStack(): Promise<Stack> {
  const dbName = freshDbName('sp2-browser');
  const store = new IdbStore({
    databaseName: dbName,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    // factory omitted -> native indexedDB
  });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  const ref = { datasetKey: 'browser-customers', scopeIdentity: 'tenant-b' };
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);
  return { store, installer, gate, hub, ref };
}

async function installRecords(stack: Stack, records: StoredRecord[], per = 2000): Promise<number> {
  const chunks = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) {
    chunks.push({ index: idx, records: records.slice(i, i + per) });
  }
  const r = await stack.installer.install(stack.ref, chunks);
  return r.datasetRevision;
}

/**
 * Wrap the provider's hub to count IDB-level operations without changing behavior. We patch the
 * specific ScopedHub methods the provider uses so metrics reflect REAL IDB traffic.
 */
function instrumentProvider(
  stack: Stack,
  opts: { groupOf?: (r: { key: string }) => string; isDisabled?: (r: { key: string }) => boolean },
): { provider: DataHubSparseProvider; metrics: Metrics } {
  const metrics: Metrics = {
    streamOrderedCalls: 0,
    readNavProjectionCalls: 0,
    writeNavProjectionCalls: 0,
    resolveByKeysCalls: 0,
    resolveByKeysKeyTotal: 0,
    maxResolveByKeysBatch: 0,
    getRowsCalls: 0,
    maxGetRowsLimit: 0,
  };
  const hub = stack.hub;
  const origStream = hub.streamOrdered.bind(hub);
  const origReadNav = hub.readNavProjection.bind(hub);
  const origWriteNav = hub.writeNavProjection.bind(hub);
  const origResolve = hub.resolveByKeys.bind(hub);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).streamOrdered = function (...args: any[]) {
    metrics.streamOrderedCalls += 1;
    return origStream(...(args as Parameters<typeof origStream>));
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).readNavProjection = function (...args: any[]) {
    metrics.readNavProjectionCalls += 1;
    return origReadNav(...(args as Parameters<typeof origReadNav>));
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).writeNavProjection = function (...args: any[]) {
    metrics.writeNavProjectionCalls += 1;
    return origWriteNav(...(args as Parameters<typeof origWriteNav>));
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).resolveByKeys = function (...args: any[]) {
    metrics.resolveByKeysCalls += 1;
    const keys = (args as [unknown, unknown, readonly string[]])[2];
    metrics.resolveByKeysKeyTotal += keys.length;
    metrics.maxResolveByKeysBatch = Math.max(metrics.maxResolveByKeysBatch, keys.length);
    return origResolve(...(args as Parameters<typeof origResolve>));
  };
  const provider = new DataHubSparseProvider({
    hub,
    ref: stack.ref,
    config: { groupOf: opts.groupOf, isDisabled: opts.isDisabled },
  });
  // Count getRows calls/limits by wrapping the provider method.
  const origGetRows = provider.getRows.bind(provider);
  provider.getRows = function (snap, range, signal) {
    metrics.getRowsCalls += 1;
    metrics.maxGetRowsLimit = Math.max(metrics.maxGetRowsLimit, range.limit);
    return origGetRows(snap, range, signal);
  };
  return { provider, metrics };
}

interface MountOpts {
  optionCount?: number;
  groupSize?: number;
  selectedFirst?: string[];
  disabledEdges?: { head: number; tail: number };
  geometry?: 'fixed' | 'fenwick' | 'sparse';
  rowHeight?: number;
  overscan?: number;
  viewportPx: number;
}

async function mount(opts: MountOpts): Promise<{
  logicalRows: number;
  totalHeight: number;
  revision: number;
  streamOrderedCalls: number;
}> {
  await dispose();
  const host = document.querySelector('#host') as HTMLElement;
  host.innerHTML = '<div id="rows" style="position:relative;"></div>';
  const el = document.createElement('div');
  host.appendChild(el);

  const rowHeight = opts.rowHeight ?? 32;
  const n = opts.optionCount ?? 100000;
  const edge = opts.disabledEdges;

  const stack = await makeStack();
  const records = makeRecords(n);
  const revision = await installRecords(stack, records);

  // Grouping: groupOf based on groupSize (bucket of every `groupSize` options).
  const groupSize = opts.groupSize;
  const groupOf = groupSize ? (r: { key: string }) => {
    const idx = Number(r.key.slice(4));
    return `grp-${Math.floor(idx / groupSize)}`;
  } : undefined;
  const isDisabled = edge
    ? (r: { key: string }) => {
        const idx = Number(r.key.slice(4));
        return idx < edge.head || idx >= n - edge.tail;
      }
    : undefined;

  const { provider, metrics } = instrumentProvider(stack, { groupOf, isDisabled });

  const geometry =
    opts.geometry === 'fenwick'
      ? new FenwickGeometry(rowHeight)
      : opts.geometry === 'sparse'
        ? new SparseHeightGeometry(rowHeight)
        : new FixedHeightGeometry(rowHeight);
  const overscan = opts.overscan ?? 4;
  el.style.cssText = `overflow-y:auto;height:${opts.viewportPx}px;width:300px;position:relative;`;
  el.innerHTML = '<div id="spacer" style="position:relative;width:1px;"></div>';

  const controller = new SparseViewportController({
    dataSource: provider,
    geometry,
    overscan,
    estimatedRowHeight: rowHeight,
    viewportHeight: () => el.clientHeight,
    scrollTop: () => el.scrollTop,
  });

  const selectedFirst = new Set(opts.selectedFirst ?? []);
  const snap = await provider.openQuery({ selectedFirst });
  controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
  const spacer = el.querySelector('#spacer') as HTMLElement;
  spacer.style.height = `${controller.totalHeight()}px`;

  current = {
    store: stack.store,
    hub: stack.hub,
    provider,
    controller,
    el,
    rowHeight,
    metrics,
    snapId: snap.id,
    dbName: (stack.store as unknown as { opts?: { databaseName?: string } }).opts?.databaseName ?? '',
    ref: stack.ref,
    dispose: async () => { await stack.store.close(); },
  };

  return {
    logicalRows: controller.logicalCount,
    totalHeight: controller.totalHeight(),
    revision,
    streamOrderedCalls: metrics.streamOrderedCalls,
  };
}

async function renderWindow(startRow: number): Promise<string[]> {
  if (!current) throw new Error('no controller');
  const win = await current.controller.seekToRow(startRow);
  const host = current.el.querySelector('#rows');
  if (host && win) {
    host.innerHTML = '';
    win.rows.forEach((row, i) => {
      const d = document.createElement('div');
      d.setAttribute('data-kind', row.kind);
      d.setAttribute('data-key', String(row.optionKey ?? row.groupKey ?? ''));
      d.textContent = String(row.optionKey ?? `== ${row.groupKey} ==`);
      d.style.cssText = `position:absolute;top:${current!.controller.offsetOfRow(win.startRow + i)}px;height:${current!.rowHeight}px;`;
      host.appendChild(d);
    });
  }
  return win ? win.rows.map((r) => String(r.optionKey ?? `<${r.kind}:${r.groupKey}>`)) : [];
}

async function dispose(): Promise<void> {
  if (current) {
    current.controller.disconnect();
    await current.dispose();
    current = null;
  }
  const host = document.querySelector('#host') as HTMLElement | null;
  if (host) host.innerHTML = '';
}

declare global {
  interface Window {
    __SP2__: Record<string, unknown>;
  }
}

const api = {
  ready: true,
  mount,
  async seek(row: number): Promise<string[]> {
    return renderWindow(row);
  },
  async scrollTo(scrollTop: number) {
    if (!current) throw new Error('no controller');
    current.el.scrollTop = scrollTop;
    const row = current.controller.rowAtOffset(current.el.scrollTop);
    const keys = await renderWindow(row);
    return { scrollTop: current.el.scrollTop, row, keys };
  },
  scrollHeight(): number {
    if (!current) throw new Error('no controller');
    return current.el.scrollHeight;
  },
  async nav(op: 'first' | 'last' | 'next' | 'prev', fromOption?: number) {
    if (!current) throw new Error('no controller');
    const nav = current.provider.navigationIndex(current.snapId as never)!;
    if (op === 'first') return nav.firstSelectable();
    if (op === 'last') return nav.lastSelectable();
    if (op === 'next') return nav.nextSelectable(fromOption as number);
    return nav.previousSelectable(fromOption as number);
  },
  async dataHubNav() {
    if (!current) throw new Error('no controller');
    const idx = await current.provider.dataHubNavigationIndex(current.snapId as never);
    const first = idx.firstEligible();
    const last = idx.lastEligible();
    return {
      counts: idx.getCounts(),
      first: first ? { key: first.key, row: first.rowOffset, ord: first.optionOrdinal } : null,
      last: last ? { key: last.key, row: last.rowOffset, ord: last.optionOrdinal } : null,
    };
  },
  geometryRoundTrip(row: number) {
    if (!current) throw new Error('no controller');
    const off = current.controller.offsetOfRow(row);
    return { row, offset: off, rowAtOffset: current.controller.rowAtOffset(off) };
  },
  metrics() {
    return current ? current.metrics : null;
  },
  resetMetrics() {
    if (!current) return;
    const m = current.metrics;
    m.streamOrderedCalls = 0;
    m.readNavProjectionCalls = 0;
    m.writeNavProjectionCalls = 0;
    m.resolveByKeysCalls = 0;
    m.resolveByKeysKeyTotal = 0;
    m.maxResolveByKeysBatch = 0;
    m.getRowsCalls = 0;
    m.maxGetRowsLimit = 0;
  },
  rowCount(): number {
    return current ? current.controller.logicalCount : -1;
  },
  /** Publish a NEW revision (same stack) to exercise stale-snapshot behavior live. */
  async publishNewRevision(optionCount: number) {
    if (!current) throw new Error('no controller');
    const installer = new SnapshotInstaller(current.store, { schemaVersion: CURRENT_SCHEMA_VERSION });
    const records = makeRecords(optionCount);
    const chunks = [];
    for (let i = 0, idx = 0; i < records.length; i += 2000, idx += 1) {
      chunks.push({ index: idx, records: records.slice(i, i + 2000) });
    }
    await installer.install(current.ref, chunks);
  },
  /** Try to read the CURRENT (now possibly stale) snapshot; returns the error name or 'ok'. */
  async readCurrent(): Promise<string> {
    if (!current) throw new Error('no controller');
    try {
      await current.provider.getRows(current.snapId as never, { offset: 0, limit: 3 });
      return 'ok';
    } catch (e) {
      return (e as Error).name;
    }
  },
  async revokeAndRead(): Promise<string> {
    if (!current) throw new Error('no controller');
    // Revoke the gate by re-unlocking? We don't hold the gate here; simulate by closing the store's
    // access via a scope mismatch is internal. Instead, dispose the provider snapshot and read.
    current.provider.release(current.snapId as never);
    try {
      await current.provider.getRows(current.snapId as never, { offset: 0, limit: 3 });
      return 'ok';
    } catch (e) {
      return (e as Error).name;
    }
  },
  async dispose() {
    await dispose();
  },
};

window.__SP2__ = api;
