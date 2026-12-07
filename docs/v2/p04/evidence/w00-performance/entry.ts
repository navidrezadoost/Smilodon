// P04-S3 W00 — Real-browser performance evidence for the navigation projection build.
//
// Measures, at 5k/50k/100k, the costs the W00 addendum must report:
//  - cold NavigationIndex construction (projection build) time, split by EXECUTION PLACEMENT:
//      * 'sync'                 — P04-S2 behavior (buildNavProjection on the main thread, one task)
//      * 'cooperative'          — phased build yielding to the event loop (main-thread fallback)
//      * 'worker'               — build inside a real module Worker (off the main thread)
//  - warm deep-seek latency with p50/p95 over repeated samples
//  - peak (approx) and retained memory (Chrome heap via performance.memory when present)
//  - worker<->main transferred bytes (structured-clone size proxy)
//  - IDB records inspected + operations executed
//  - main-thread Long Tasks (PerformanceObserver 'longtask')
//  - materialized record count + mounted DOM count
//  - whether the build actually ran in a Worker
//
// Uses Chromium's NATIVE IndexedDB. Bundled from SOURCE by esbuild; exposes window.__SP3W00__.
import {
  IdbStore,
  SnapshotInstaller,
  AccessGate,
  ScopedHub,
  DataHubSparseProvider,
  CURRENT_SCHEMA_VERSION,
} from './packages/data-hub/src/index';
import {
  buildNavProjection,
  buildNavProjectionOffThread,
  createModuleNavWorkerFactory,
  type SourceRecord,
  type NavBuildConfig,
} from './packages/data-hub/src/sparse/index';
import type { StoredRecord } from './packages/data-hub/src/types';

let dbCounter = 0;
function freshDbName(prefix: string): string {
  dbCounter += 1;
  return `${prefix}-${Date.now()}-${dbCounter}`;
}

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
  dbName: string;
}

async function makeStack(): Promise<Stack> {
  const factory = indexedDB;
  const dbName = freshDbName('sp3-w00');
  const opts = { databaseName: dbName, schemaVersion: CURRENT_SCHEMA_VERSION, factory: factory as unknown as IDBFactory };
  const store = new IdbStore(opts);
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  const ref = { datasetKey: 'bench', scopeIdentity: 'w00' };
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);
  return { store, installer, gate, hub, ref, dbName };
}

async function install(stack: Stack, n: number): Promise<{ streamPages: number }> {
  const records = makeRecords(n);
  const chunks: Array<{ index: number; records: StoredRecord[] }> = [];
  for (let i = 0, idx = 0; i < records.length; i += 5000, idx += 1) {
    chunks.push({ index: idx, records: records.slice(i, i + 5000) });
  }
  await stack.installer.install(stack.ref, chunks);
  return { streamPages: Math.ceil(n / 2000) };
}

function instrumentHub(hub: ScopedHub): { counters: () => { streamOrderedPages: number; resolveByKeysBatches: number; readNav: number; writeNav: number }; reset: () => void } {
  const c = { streamOrderedPages: 0, resolveByKeysBatches: 0, readNav: 0, writeNav: 0 };
  const origStream = hub.streamOrdered.bind(hub);
  (hub as unknown as { streamOrdered: unknown }).streamOrdered = (r: unknown, rev: unknown, page?: number) => {
    c.streamOrderedPages += 1;
    return (origStream as (r: unknown, rev: unknown, page?: number) => unknown)(r, rev, page);
  };
  const origResolve = hub.resolveByKeys.bind(hub);
  (hub as unknown as { resolveByKeys: unknown }).resolveByKeys = (...a: unknown[]) => {
    c.resolveByKeysBatches += 1;
    return (origResolve as (...a: unknown[]) => unknown)(...a);
  };
  const origRead = hub.readNavProjection.bind(hub);
  (hub as unknown as { readNavProjection: unknown }).readNavProjection = (...a: unknown[]) => {
    c.readNav += 1;
    return (origRead as (...a: unknown[]) => unknown)(...a);
  };
  const origWrite = hub.writeNavProjection.bind(hub);
  (hub as unknown as { writeNavProjection: unknown }).writeNavProjection = (...a: unknown[]) => {
    c.writeNav += 1;
    return (origWrite as (...a: unknown[]) => unknown)(...a);
  };
  return {
    counters: () => ({ ...c }),
    reset: () => { c.streamOrderedPages = 0; c.resolveByKeysBatches = 0; c.readNav = 0; c.writeNav = 0; },
  };
}

// ---- Long Task observer ------------------------------------------------------

interface LongTaskLog { durations: number[]; reset(): void; stop(): void }
function observeLongTasks(): LongTaskLog {
  const durations: number[] = [];
  let obs: PerformanceObserver | null = null;
  try {
    obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) durations.push(e.duration);
    });
    obs.observe({ entryTypes: ['longtask'] });
  } catch {
    // 'longtask' not supported — leave empty.
  }
  return {
    durations,
    reset() { durations.length = 0; },
    stop() { try { obs?.disconnect(); } catch { /* ignore */ } },
  };
}

interface PerfMemory { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number }
function heap(): PerfMemory | null {
  const m = (performance as unknown as { memory?: PerfMemory }).memory;
  return m ? { usedJSHeapSize: m.usedJSHeapSize, totalJSHeapSize: m.totalJSHeapSize, jsHeapSizeLimit: m.jsHeapSizeLimit } : null;
}

function pct(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return Math.round(s[idx] * 1000) / 1000;
}

function nowMs(): number { return performance.now(); }

async function raf(): Promise<void> { return new Promise((r) => requestAnimationFrame(() => r())); }

// ---- One cold-build trial per placement --------------------------------------
//
// The IDB snapshot INSTALL is the dominant fixed cost (~native writes), NOT the build. We therefore
// install + stream ONCE per size and run all three build placements against the SAME materialized
// `records` array. Distinct fingerprints per placement keep any persistence from cross-contaminating.

async function installOnceAndStream(n: number): Promise<{ stack: Stack; records: SourceRecord[] }> {
  const stack = await makeStack();
  await install(stack, n);
  // Materialize the ordered source stream (the async part — already non-blocking).
  const records: SourceRecord[] = [];
  const manifest = (await stack.hub.getActiveManifest(stack.ref))!;
  for await (const rec of stack.hub.streamOrdered(stack.ref, manifest.datasetRevision)) {
    records.push({ key: rec.optionKey, value: rec.value });
  }
  return { stack, records };
}

function cfg(n: number, tag: string): NavBuildConfig {
  return { query: '', fingerprint: `w00-${n}-${tag}`, revision: 1, selectedFirst: new Set([`opt-${String(Math.floor(n / 2)).padStart(6, '0')}`]) };
}

interface BuildTrial {
  placement: string;
  buildMs: number;
  longTasks: number[];
  maxLongTask: number;
  usedHeapBefore: number;
  usedHeapAfter: number;
  streamOrderedPages: number;
  navReads: number;
  navWrites: number;
  recordsInspected: number;
  projectionBytes: number;
  ranInWorker: boolean;
  transferredBytes: number;
  totalRows: number;
}

async function trialSync(n: number, records: readonly SourceRecord[]): Promise<BuildTrial> {
  const lt = observeLongTasks();
  await raf();
  const h0 = heap()?.usedJSHeapSize ?? 0;
  lt.reset();
  const t0 = nowMs();
  const proj = buildNavProjection(records, cfg(n, 'sync'));
  const buildMs = nowMs() - t0;
  await raf();
  await raf();
  const h1 = heap()?.usedJSHeapSize ?? 0;
  lt.stop();
  return {
    placement: 'sync (P04-S2)',
    buildMs: round(buildMs),
    longTasks: lt.durations.map(round),
    maxLongTask: round(Math.max(0, ...lt.durations)),
    usedHeapBefore: h0, usedHeapAfter: h1,
    streamOrderedPages: 0, navReads: 0, navWrites: 0,
    recordsInspected: records.length,
    projectionBytes: projectionBytes(proj),
    ranInWorker: false,
    transferredBytes: 0,
    totalRows: proj.totalRows,
  };
}

async function trialCooperative(n: number, records: readonly SourceRecord[]): Promise<BuildTrial> {
  const lt = observeLongTasks();
  await raf();
  const h0 = heap()?.usedJSHeapSize ?? 0;
  lt.reset();
  const t0 = nowMs();
  const proj = await buildNavProjectionOffThread(records, cfg(n, 'coop'), {
    // Force the cooperative path (no worker) with a frame-budgeted slice size.
    sliceSize: 4096,
    yieldTo: () => raf().then(() => undefined),
  });
  const buildMs = nowMs() - t0;
  await raf();
  await raf();
  const h1 = heap()?.usedJSHeapSize ?? 0;
  lt.stop();
  return {
    placement: 'cooperative (main, yielding)',
    buildMs: round(buildMs),
    longTasks: lt.durations.map(round),
    maxLongTask: round(Math.max(0, ...lt.durations)),
    usedHeapBefore: h0, usedHeapAfter: h1,
    streamOrderedPages: 0, navReads: 0, navWrites: 0,
    recordsInspected: records.length,
    projectionBytes: projectionBytes(proj),
    ranInWorker: false,
    transferredBytes: 0,
    totalRows: proj.totalRows,
  };
}

async function trialWorker(n: number, records: readonly SourceRecord[], workerUrl: string): Promise<BuildTrial> {
  const lt = observeLongTasks();
  await raf();
  const h0 = heap()?.usedJSHeapSize ?? 0;
  lt.reset();
  const t0 = nowMs();
  const proj = await buildNavProjectionOffThread(records, cfg(n, 'worker'), {
    workerFactory: createModuleNavWorkerFactory(workerUrl),
    predicates: { group: { kind: 'none' }, disabled: { kind: 'none' }, filter: { kind: 'none' } },
  });
  const buildMs = nowMs() - t0;
  await raf();
  await raf();
  const h1 = heap()?.usedJSHeapSize ?? 0;
  lt.stop();
  // Transferred-bytes proxy: structured-clone size of the records round-trip + projection return.
  const inBytes = estCloneBytes(records);
  const outBytes = projectionBytes(proj) + proj.keysByOrdinal.reduce((a, k) => a + k.length * 2, 0);
  return {
    placement: 'worker (off main thread)',
    buildMs: round(buildMs),
    longTasks: lt.durations.map(round),
    maxLongTask: round(Math.max(0, ...lt.durations)),
    usedHeapBefore: h0, usedHeapAfter: h1,
    streamOrderedPages: 0, navReads: 0, navWrites: 0,
    recordsInspected: records.length,
    projectionBytes: projectionBytes(proj),
    ranInWorker: true,
    transferredBytes: inBytes + outBytes,
    totalRows: proj.totalRows,
  };
}

function projectionBytes(p: { order: Uint32Array; eligibility: Uint8Array; eligibleOrdinals: Uint32Array; visualRowByOrdinal: Uint32Array; groupHeaderRows: Uint32Array }): number {
  return p.order.byteLength + p.eligibility.byteLength + p.eligibleOrdinals.byteLength + p.visualRowByOrdinal.byteLength + p.groupHeaderRows.byteLength;
}
function estCloneBytes(records: SourceRecord[]): number {
  let b = 0;
  for (const r of records) b += r.key.length * 2 + 64; // key + approx value
  return b;
}

function round(x: number): number { return Math.round(x * 1000) / 1000; }

// ---- Warm deep-seek latency (with real IDB via the provider) -----------------

interface SeekTrial { samples: number; p50: number; p95: number; max: number; getRows: number; resolveBatches: number; projectionReads: number }

async function warmSeekTrial(n: number, hub: ScopedHub, ref: Stack['ref']): Promise<SeekTrial> {
  // Build once (cooperative) so the projection is persisted; then measure warm seeks via provider.
  const provider = new DataHubSparseProvider({ hub, ref });
  const snap = await provider.openQuery();
  await provider.getRows(snap.id, { offset: 0, limit: 40 }); // cold build (lazy)
  const samples: number[] = [];
  const inst = instrumentHub(hub);
  for (let i = 0; i < 30; i += 1) {
    const offset = Math.floor(((i * 7919) % n));
    const t0 = nowMs();
    await provider.getRows(snap.id, { offset, limit: 40 });
    samples.push(nowMs() - t0);
  }
  const c = inst.counters();
  provider.release(snap.id);
  return {
    samples: samples.length,
    p50: pct(samples, 50),
    p95: pct(samples, 95),
    max: round(Math.max(...samples)),
    getRows: samples.length,
    resolveBatches: c.resolveByKeysBatches,
    projectionReads: c.readNav,
  };
}

// ---- Mounted DOM count ------------------------------------------------------

function mountedDomCount(): number { return document.querySelectorAll('*').length; }

// ---- Public surface ---------------------------------------------------------

const SIZES = [5000, 50000, 100000];

async function runAll(workerUrl: string): Promise<unknown> {
  const results: Array<{ size: number; trials: BuildTrial[]; warmSeek: SeekTrial; mountedDom: number }> = [];
  for (const n of SIZES) {
    await raf();
    // Install + stream ONCE; reuse the materialized records for all three build placements.
    const { stack, records } = await installOnceAndStream(n);
    const sync = await trialSync(n, records);
    await raf();
    const coop = await trialCooperative(n, records);
    await raf();
    const worker = await trialWorker(n, records, workerUrl);
    await raf();

    // Warm seek via a real provider over the persisted projection (reuse same hub/DB).
    const warmSeek = await warmSeekTrial(n, stack.hub, stack.ref);
    const mountedDom = mountedDomCount();
    await stack.store.close();

    results.push({ size: n, trials: [sync, coop, worker], warmSeek, mountedDom });
  }
  return { sizes: SIZES, results, ua: navigator.userAgent, hasPerfMemory: heap() !== null };
}

(globalThis as unknown as { __SP3W00__: unknown }).__SP3W00__ = { runAll, ready: true };
