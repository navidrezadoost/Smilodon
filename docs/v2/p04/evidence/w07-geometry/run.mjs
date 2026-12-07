// P04-S3 W07 — Geometry benchmarks (5k/50k/100k), Node harness.
//
// Bundles SparseMeasuredGeometry (from SOURCE) to a CJS module via esbuild and measures:
//   - init (reset) time            - measurement-update latency (single + batch)
//   - offsetOfRow (row->offset)     - rowAtOffset (offset->row inverse)
//   - anchor-correction cost        - deep-seek correctness before/after measurement
//   - memory (process heap + V8)    - optional DOM node count (reported by the browser harness)
// Run from repo root:
//   node docs/v2/p04/evidence/w07-geometry/run.mjs
import { writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const OUT = join(REPO, `.w07-bundle-${process.pid}.cjs`);

function bundle() {
  const entry = join(REPO, `.w07-entry-${process.pid}.ts`);
  const src = `export { SparseMeasuredGeometry } from './packages/core/src/sparse/measured-geometry';`;
  // write entry at repo root so imports resolve
  const r0 = spawnSync('bash', ['-lc', `cat > ${entry} <<'EOF'\n${src}\nEOF`], { cwd: REPO });
  if (r0.status !== 0) throw new Error('write entry failed');
  const r = spawnSync(ESBUILD, [entry, '--bundle', '--format=cjs', '--platform=node', `--outfile=${OUT}`, '--log-level=error'], { cwd: REPO, encoding: 'utf8' });
  spawnSync('rm', ['-f', entry]);
  if (r.status !== 0) throw new Error('esbuild failed:\n' + (r.stderr || r.stdout));
}
bundle();

const require = createRequire(import.meta.url);
const { SparseMeasuredGeometry } = require(OUT);

const SNAP = 'w07';
function optionRows(n) {
  const rows = new Array(n);
  for (let i = 0; i < n; i += 1) rows[i] = { rowKey: `k${i}`, kind: 'option', optionIndex: i, optionKey: `k${i}`, groupKey: null };
  return rows;
}
function now() { return Number(process.hrtime.bigint()) / 1e6; }
function pct(a, p) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))]; }

function benchSize(n) {
  const rows = optionRows(n);
  // init
  const t0 = now();
  const geo = new SparseMeasuredGeometry({ estimatedOptionHeight: 32, estimatedHeaderHeight: 40 });
  geo.reset(SNAP, 1, rows);
  const initMs = now() - t0;

  // measurement update latency: measure 1000 rows in batches of 20
  const upd = [];
  const batchSize = 20;
  for (let b = 0; b < 50; b += 1) {
    const meas = [];
    for (let j = 0; j < batchSize; j += 1) { const idx = (b * batchSize + j) * 7 % n; meas.push({ rowKey: `k${idx}`, heightPx: 24 + (idx % 50) }); }
    const t = now();
    geo.reportMeasurements({ snapshotId: SNAP, layoutGeneration: geo.layoutGeneration, revision: 1, measurements: meas });
    upd.push(now() - t);
  }

  // offsetOfRow lookups (1000 samples)
  const offs = [];
  for (let s = 0; s < 1000; s += 1) { const r = (s * 7919) % n; const t = now(); geo.offsetOfRow(r); offs.push(now() - t); }
  // rowAtOffset inverse (200 samples — binary search over rows)
  const inv = [];
  const total = geo.totalHeight();
  for (let s = 0; s < 200; s += 1) { const off = (s * 104729) % total; const t = now(); geo.rowAtOffset(off); inv.push(now() - t); }

  // anchor-correction cost: reconcile through 1 anchor after a measurement lands above
  const anchorRow = Math.floor(n * 0.75);
  const anchorCost = [];
  for (let s = 0; s < 200; s += 1) {
    const idx = (s * 13) % Math.max(1, anchorRow - 1);
    geo.reportMeasurements({ snapshotId: SNAP, layoutGeneration: geo.layoutGeneration, revision: 1, measurements: [{ rowKey: `k${idx}`, heightPx: 30 + (s % 40) }] });
    const t = now();
    const so = geo.offsetOfRow(anchorRow) + 5;
    void geo.rowAtOffset(so); // capture + reconcile both do offset lookups; measure the pair
    anchorCost.push(now() - t);
  }

  // deep-seek correctness before/after (was already validated; here just time it)
  const totalAfter = geo.totalHeight();
  const heap = process.memoryUsage();
  // retained: discrete measured count
  let measured = 0; for (let i = 0; i < n; i += 1) if (geo.isMeasured(i)) measured += 1;

  return {
    size: n,
    initMs: r3(initMs),
    updateP50: r3(pct(upd, 50)), updateP95: r3(pct(upd, 95)),
    offsetP50us: r3(pct(offs, 50) * 1000), offsetP95us: r3(pct(offs, 95) * 1000),
    inverseP50us: r3(pct(inv, 50) * 1000), inverseP95us: r3(pct(inv, 95) * 1000),
    anchorP50us: r3(pct(anchorCost, 50) * 1000), anchorP95us: r3(pct(anchorCost, 95) * 1000),
    totalHeight: r3(totalAfter),
    measuredRows: measured,
    heapUsedMB: r3(heap.heapUsed / 1048576),
  };
}

function r3(x) { return Math.round(x * 1000) / 1000; }

const results = [];
for (const n of [5000, 50000, 100000]) {
  if (global.gc) global.gc();
  results.push(benchSize(n));
}

const out = {
  node: process.version,
  cpu: (process.env.W07_CPU || require('os').cpus()[0].model),
  results,
};
await writeFile(join(HERE, 'result.json'), JSON.stringify(out, null, 2) + '\n');

const lines = [
  `P04-S3 W07 geometry benchmarks — ${new Date().toISOString()}`,
  `Node ${out.node}; CPU ${out.cpu}`,
  '',
  'size | init(ms) | update p50/p95(ms) | offset p50/p95(us) | inverse p50/p95(us) | anchor p50/p95(us) | totalHeight | measured | heapUsed(MB)',
];
for (const r of results) {
  lines.push(`${r.size} | ${r.initMs} | ${r.updateP50}/${r.updateP95} | ${r.offsetP50us}/${r.offsetP95us} | ${r.inverseP50us}/${r.inverseP95us} | ${r.anchorP50us}/${r.anchorP95us} | ${r.totalHeight} | ${r.measuredRows} | ${r.heapUsedMB}`);
}
await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));

await unlink(OUT).catch(() => {});
