// P05-W08.5 — Real-browser synchronization performance evidence runner.
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p05/evidence/w08-sync-perf/run.mjs
//
// Bundles entry.ts to a browser ESM fixture with esbuild, serves it, then for EACH
// (size, operation, sample) opens a FRESH browser context and drives window.__SP5W08__.runOne()
// against Chromium's NATIVE IndexedDB through the REAL SnapshotInstaller. Aggregates timings in
// Node and writes result.json + result.txt alongside this file.
//
// Why a fresh context per sample: the installer has no old-revision GC, so every full install
// leaves the prior published revision behind in storage. Accumulating those across samples (in one
// long-lived page) is what exhausted the renderer at 50k×3 in earlier runs. One fresh context (one
// fresh DB) per sample bounds storage/memory to a single operation and measures each op cleanly.
//
// Environment:
//   SP5W08_SIZES   comma list of dataset sizes (default 5000,50000,100000)
//   SP5W08_SAMPLES samples per (size, op) (default 3 for 5k/50k; use 1 for 100k)
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TS_CONFIG = join(REPO, 'packages/data-hub/tsconfig.build.json');

const TMP_ENTRY = join(REPO, `.sp5w08-entry-${process.pid}.ts`);
const ENTRY_BUNDLE = join(REPO, `.sp5w08-entry-${process.pid}.mjs`);

const OPS = ['cold', 'warm', 'delta'];

function esbuild(input, output) {
  const r = spawnSync(
    ESBUILD,
    [input, '--bundle', '--format=esm', '--platform=browser', '--tsconfig=' + TS_CONFIG,
      `--outfile=${output}`, '--log-level=error'],
    { cwd: REPO, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error('esbuild failed for ' + input + ':\n' + (r.stderr || r.stdout));
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const at = (p) => sorted[Math.min(n - 1, Math.max(0, Math.floor(p * (n - 1))))];
  const sum = sorted.reduce((a, b) => a + b, 0);
  return {
    samples: n,
    median: Math.round(at(0.5)),
    p95: Math.round(at(0.95)),
    max: Math.round(sorted[n - 1]),
    min: Math.round(sorted[0]),
    mean: Math.round(sum / n),
    raw: values.map((v) => Math.round(v)),
  };
}

const errors = [];
function log(msg) {
  console.log(`[sp5w08] ${msg}`);
}

// Drive ONE (size, op) sample in a fresh context/page. Returns { ms, revision, recordCount }.
async function runSample(browser, base, size, op) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
      if (/^\[sp5w08\]/.test(m.text())) console.log('   ' + m.text());
    });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.goto(base);
    await page.waitForFunction(
      () => globalThis.__SP5W08__ && globalThis.__SP5W08__.ready === true,
      null,
      { timeout: 30000 },
    );
    return await page.evaluate((cfg) => globalThis.__SP5W08__.runOne(cfg.size, cfg.op), { size, op });
  } finally {
    await context.close();
  }
}

try {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  esbuild(TMP_ENTRY, ENTRY_BUNDLE);

  const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp5-w08</title></head>
<body><script type="module" src="/entry.mjs"></script></body></html>`;

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(HTML);
        return;
      }
      if (url.pathname === '/entry.mjs') {
        res.writeHead(200, { 'content-type': 'text/javascript' });
        res.end(await readFile(ENTRY_BUNDLE));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const BASE = `http://127.0.0.1:${port}/`;

  const browser = await chromium.launch({
    args: [
      '--no-sandbox',
      '--enable-precise-memory-info',
      // The installer materializes each revision in memory; give the renderer headroom so the
      // measurement is CPU/IO-bound, not JS-heap-capped.
      '--js-flags=--max-old-space-size=4096',
      '--disable-dev-shm-usage',
    ],
  });

  const sizes = (process.env.SP5W08_SIZES || '5000,50000,100000')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  const samples = Math.max(1, Number(process.env.SP5W08_SAMPLES || '3') | 0);

  const results = [];
  try {
    for (const size of sizes) {
      log(`size=${size} begin (samples/op=${samples})`);
      const byOp = { cold: [], warm: [], delta: [] };
      const meta = {};
      for (const op of OPS) {
        for (let i = 0; i < samples; i += 1) {
          log(`size=${size} ${op}[${i}] begin`);
          const r = await runSample(browser, BASE, size, op);
          byOp[op].push(r.ms);
          meta[op] = { revision: r.revision, recordCount: r.recordCount };
          log(`size=${size} ${op}[${i}] ${Math.round(r.ms)}ms rev=${r.revision} records=${r.recordCount}`);
        }
      }
      results.push({
        size,
        cold: stats(byOp.cold),
        warm: stats(byOp.warm),
        delta: stats(byOp.delta),
        coldRevision: meta.cold.revision,
        warmRevision: meta.warm.revision,
        deltaRevision: meta.delta.revision,
        finalRecordCount: meta.delta.recordCount,
      });
    }
  } finally {
    await browser.close();
    server.close();
  }

  const out = {
    browser: `Chromium ${browser.version()}`,
    node: process.version,
    samples,
    isolation: 'one fresh browser context (fresh DB) per (size, op, sample)',
    consoleErrors: errors,
    results,
  };
  await writeFile(join(HERE, 'result.json'), JSON.stringify(out, null, 2) + '\n');

  const lines = [
    `P05-W08.5 sync performance evidence — ${new Date().toISOString()}`,
    `Browser: ${out.browser}; Node ${out.node}; samples/op=${samples}; consoleErrors=${errors.length}`,
    `Isolation: ${out.isolation}`,
    '',
    'Cold = first full-snapshot install (empty DB); Warm = full re-install over an existing revision;',
    'Delta = 1% upserts + 10 deletes applied onto the active revision. All ms, wall-clock to publish',
    'ack (D12: resolves only after the publish transaction commits).',
    '',
  ];
  for (const r of results) {
    lines.push(`### size=${r.size}  finalRecordCount=${r.finalRecordCount}  coldRev=${r.coldRevision} warmRev=${r.warmRevision} deltaRev=${r.deltaRevision}`);
    lines.push(`  cold : median=${r.cold.median}ms p95=${r.cold.p95}ms max=${r.cold.max}ms (n=${r.cold.samples}) raw=${r.cold.raw.join(',')}`);
    lines.push(`  warm : median=${r.warm.median}ms p95=${r.warm.p95}ms max=${r.warm.max}ms (n=${r.warm.samples}) raw=${r.warm.raw.join(',')}`);
    lines.push(`  delta: median=${r.delta.median}ms p95=${r.delta.p95}ms max=${r.delta.max}ms (n=${r.delta.samples}) raw=${r.delta.raw.join(',')}`);
    lines.push('');
  }
  await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
  console.log('\n' + lines.join('\n'));
  if (errors.length) process.exitCode = 1;
} finally {
  await unlink(TMP_ENTRY).catch(() => {});
  await unlink(ENTRY_BUNDLE).catch(() => {});
}
