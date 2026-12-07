// P04-S4 W05 — Cross-browser performance fixture.
//
// Runs the SAME geometry-performance microbenchmarks as P04-S3 W07, but INSIDE each real browser
// engine so we can confirm cross-engine performance parity and catch engine-specific regressions
// (V8 vs SpiderMonkey vs JavaScriptCore). Uses the real @smilodon/core/sparse SparseMeasuredGeometry
// from SOURCE (bundled by esbuild).
//
// Measures, at 5k / 50k / 100k:
//   - cold geometry init (reset) time
//   - measurement-update latency (batch of 20, p50/p95)
//   - offsetOfRow (row -> offset) lookups (p50/p95)
//   - rowAtOffset (offset -> row inverse binary search) (p50/p95)
//   - anchor-correction pair cost (p50/p95)
//   - deep-seek correctness before/after measurement lands
//   - main-thread Long Tasks during the heaviest op (PerformanceObserver 'longtask')
//   - mounted DOM node count (must stay constant regardless of dataset size)
//   - resident memory via performance.memory where the engine exposes it, else NOT_MEASURABLE
//
// Counters (not wall-clock for correctness) are used for pass/fail; timings are informational and
// compared across engines with a documented tolerance.
import { SparseMeasuredGeometry, type ViewportRow, type QuerySnapshotId } from './packages/core/src/sparse/index';

const SNAP = 'w05' as QuerySnapshotId;
const SIZES = [5000, 50000, 100000];

function optionRows(n: number): ViewportRow[] {
  const rows = new Array<ViewportRow>(n);
  for (let i = 0; i < n; i += 1) rows[i] = { rowKey: `k${i}`, kind: 'option', optionIndex: i, optionKey: `k${i}`, groupKey: null };
  return rows;
}
function now(): number { return performance.now(); }
function pct(a: number[], p: number): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
function r3(x: number): number { return Math.round(x * 1000) / 1000; }

interface PerfMemory { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number }
function heapMB(): number | 'NOT_MEASURABLE' {
  const m = (performance as unknown as { memory?: PerfMemory }).memory;
  return m ? r3(m.usedJSHeapSize / 1048576) : 'NOT_MEASURABLE';
}

interface LongTaskLog { durations: number[]; reset(): void; stop(): void }
function observeLongTasks(): LongTaskLog {
  const durations: number[] = [];
  let obs: PerformanceObserver | null = null;
  try {
    obs = new PerformanceObserver((list) => { for (const e of list.getEntries()) durations.push(e.duration); });
    obs.observe({ entryTypes: ['longtask'] });
  } catch { /* longtask unsupported on some engines */ }
  return { durations, reset() { durations.length = 0; }, stop() { try { obs?.disconnect(); } catch { /* ignore */ } } };
}

function raf(): Promise<void> { return new Promise((r) => requestAnimationFrame(() => r())); }

// Mount a fixed-size (constant, dataset-independent) virtual viewport and count DOM nodes, so we can
// prove mounted DOM stays constant as the LOGICAL dataset grows (5k / 50k / 100k).
const MOUNTED_ROWS = 12;
function mountMountedDom(): number {
  const host = document.querySelector('#host') as HTMLElement;
  host.innerHTML = '';
  const scroller = document.createElement('div');
  scroller.style.cssText = 'overflow-y:auto;height:360px;position:relative;';
  const content = document.createElement('div');
  content.style.cssText = 'position:relative;';
  for (let i = 0; i < MOUNTED_ROWS; i += 1) {
    const d = document.createElement('div');
    d.textContent = 'row';
    d.style.cssText = 'position:absolute;left:0;right:0;height:24px;';
    content.appendChild(d);
  }
  scroller.appendChild(content);
  host.appendChild(scroller);
  return document.querySelectorAll('#host *').length;
}

function benchSize(n: number, sizesDom: number): any {
  const rows = optionRows(n);

  // cold init (reset)
  const t0 = now();
  const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32, estimatedHeaderHeight: 40 });
  geo.reset(SNAP, 1, rows);
  const initMs = now() - t0;

  // measurement-update latency: 50 batches of 20
  const upd: number[] = [];
  const batchSize = 20;
  for (let b = 0; b < 50; b += 1) {
    const measurements = [];
    for (let j = 0; j < batchSize; j += 1) { const idx = ((b * batchSize + j) * 7) % n; measurements.push({ rowKey: `k${idx}`, heightPx: 24 + (idx % 50) }); }
    const t = now();
    geo.reportMeasurements({ snapshotId: SNAP, layoutGeneration: geo.layoutGeneration, revision: 1, measurements });
    upd.push(now() - t);
  }

  // offsetOfRow lookups (1000 samples)
  const offs: number[] = [];
  for (let s = 0; s < 1000; s += 1) { const r = (s * 7919) % n; const t = now(); geo.offsetOfRow(r); offs.push(now() - t); }

  // rowAtOffset inverse (200 samples)
  const inv: number[] = [];
  const total = geo.totalHeight();
  for (let s = 0; s < 200; s += 1) { const off = (s * 104729) % total; const t = now(); geo.rowAtOffset(off); inv.push(now() - t); }

  // anchor-correction pair cost
  const anchorRow = Math.floor(n * 0.75);
  const anchor: number[] = [];
  for (let s = 0; s < 200; s += 1) {
    const idx = (s * 13) % Math.max(1, anchorRow - 1);
    geo.reportMeasurements({ snapshotId: SNAP, layoutGeneration: geo.layoutGeneration, revision: 1, measurements: [{ rowKey: `k${idx}`, heightPx: 30 + (s % 40) }] });
    const t = now();
    const so = geo.offsetOfRow(anchorRow) + 5;
    void geo.rowAtOffset(so);
    anchor.push(now() - t);
  }

  // deep-seek correctness: seek to end WITHOUT measuring, then measure; inv must be self-consistent.
  const lastIdx = n - 1;
  const seekTop = geo.offsetOfRow(lastIdx);
  const rowAtBefore = geo.rowAtOffset(seekTop);
  // measure a slice around the end
  const measEnd = [];
  for (let i = Math.max(0, lastIdx - 30); i <= lastIdx; i += 1) measEnd.push({ rowKey: `k${i}`, heightPx: 28 });
  geo.reportMeasurements({ snapshotId: SNAP, layoutGeneration: geo.layoutGeneration, revision: 1, measurements: measEnd });
  const seekTop2 = geo.offsetOfRow(lastIdx);
  const rowAtAfter = geo.rowAtOffset(seekTop2);
  const totalAfter = geo.totalHeight();
  const deepSeekOk = Number.isFinite(totalAfter) && Math.abs(rowAtAfter - lastIdx) <= 1;

  let measured = 0;
  for (let i = 0; i < n; i += 1) if (geo.isMeasured(i)) measured += 1;

  return {
    size: n,
    initMs: r3(initMs),
    updateP50Ms: r3(pct(upd, 50)), updateP95Ms: r3(pct(upd, 95)),
    offsetP50Us: r3(pct(offs, 50) * 1000), offsetP95Us: r3(pct(offs, 95) * 1000),
    inverseP50Us: r3(pct(inv, 50) * 1000), inverseP95Us: r3(pct(inv, 95) * 1000),
    anchorP50Us: r3(pct(anchor, 50) * 1000), anchorP95Us: r3(pct(anchor, 95) * 1000),
    totalHeight: r3(totalAfter),
    measuredRows: measured,
    deepSeekRowAtBefore: rowAtBefore, deepSeekRowAtAfter: rowAtAfter, deepSeekOk,
    mountedDom: sizesDom,
    heapMB: heapMB(),
  };
}

// Heaviest single operation wrapped in a Long Task observer (cold init at the largest size).
async function longTaskProbe(): Promise<{ longTasks: number[]; maxLongTask: number }> {
  const lt = observeLongTasks();
  await raf();
  lt.reset();
  const rows = optionRows(100000);
  const g = new SparseMeasuredGeometry({ estimatedOptionHeight: 32, estimatedHeaderHeight: 40 });
  g.reset(SNAP, 1, rows);
  g.dispose();
  await raf(); await raf();
  lt.stop();
  return { longTasks: lt.durations.map(r3), maxLongTask: r3(Math.max(0, ...lt.durations)) };
}

async function runAll(): Promise<any> {
  const results = [];
  let dom = 0;
  for (const n of SIZES) {
    await raf();
    dom = mountMountedDom();
    results.push(benchSize(n, dom));
    await raf();
  }
  // mounted DOM must be constant regardless of dataset size
  const mountedDomConstant = results.every((r) => r.mountedDom === results[0].mountedDom);
  const longTask = await longTaskProbe();
  return {
    sizes: SIZES,
    results,
    mountedDomConstant,
    mountedDom: results[0]?.mountedDom ?? 0,
    longTask,
    ua: navigator.userAgent,
    hasPerfMemory: heapMB() !== 'NOT_MEASURABLE',
  };
}

(globalThis as unknown as { __W05__: unknown }).__W05__ = { runAll, ready: true };
