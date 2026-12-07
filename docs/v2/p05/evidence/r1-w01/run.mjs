// P05-R1-W01 — Root-cause profiling runner for the synchronization persistence pipeline.
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p05/evidence/r1-w01/run.mjs
//
// Bundles entry.ts to a browser ESM fixture with esbuild, serves it, then for EACH
// (size, workload) opens a FRESH browser context (fresh DB) and drives window.__SP5R1W01__.runOne()
// against Chromium's NATIVE IndexedDB through the REAL SnapshotInstaller. Captures per-stage,
// per-store, per-transaction timing/operation counts and physical storage rows. Writes
// result.json + result.txt alongside this file.
//
// One fresh context per sample bounds storage/memory to a single operation (the installer has no
// old-revision GC, so accumulating revisions in a single page is exactly what exhausted the
// renderer at 100k in earlier runs). Each sample therefore reports the retired-revision storage
// left behind by its OWN operations, which is what W01 must attribute.
//
// Environment:
//   SP5R1W01_SIZES      comma list of dataset sizes (default 5000,50000,100000)
//   SP5R1W01_WORKLOADS  comma list of workloads (default cold,warm,small-delta,large-delta,successive)
//   SP5R1W01_TIMEOUT    per-sample navigation/evaluate timeout in ms (default 300000)
//   SP5R1W01_OUT        output basename without extension (default "result")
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

const TMP_ENTRY = join(REPO, `.sp5r1w01-entry-${process.pid}.ts`);
const ENTRY_BUNDLE = join(REPO, `.sp5r1w01-entry-${process.pid}.mjs`);

const TIMEOUT = Math.max(30000, Number(process.env.SP5R1W01_TIMEOUT || '300000') | 0);
const OUT = (process.env.SP5R1W01_OUT || 'result').replace(/[^A-Za-z0-9._-]/g, '_');

function esbuild(input, output) {
  const r = spawnSync(
    ESBUILD,
    [input, '--bundle', '--format=esm', '--platform=browser', '--tsconfig=' + TS_CONFIG,
      `--outfile=${output}`, '--log-level=error'],
    { cwd: REPO, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error('esbuild failed for ' + input + ':\n' + (r.stderr || r.stdout));
}

const errors = [];
function log(msg) {
  console.log(`[sp5r1w01-run] ${msg}`);
}

async function runSample(browser, base, size, workload) {
  const context = await browser.newContext();
  const started = Date.now();
  try {
    const page = await context.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${size}/${workload}: ${m.text()}`);
      if (/^\[sp5r1w01\]/.test(m.text())) console.log('   ' + m.text());
    });
    page.on('pageerror', (e) => errors.push(`${size}/${workload} pageerror: ${e.message}`));
    await page.goto(base);
    await page.waitForFunction(() => globalThis.__SP5R1W01__ && globalThis.__SP5R1W01__.ready === true, null, { timeout: 30000 });
    const evalP = page.evaluate((cfg) => globalThis.__SP5R1W01__.runOne(cfg.size, cfg.workload), { size, workload });
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error(`sample timed out after ${TIMEOUT}ms`)), TIMEOUT));
    const result = await Promise.race([evalP, timeoutP]);
    return { ok: true, result, wallMs: Date.now() - started };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e), wallMs: Date.now() - started };
  } finally {
    await context.close();
  }
}

try {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  esbuild(TMP_ENTRY, ENTRY_BUNDLE);

  const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp5-r1-w01</title></head>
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
      '--js-flags=--max-old-space-size=4096',
      '--disable-dev-shm-usage',
    ],
  });

  const sizes = (process.env.SP5R1W01_SIZES || '5000,50000,100000')
    .split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);
  const workloads = (process.env.SP5R1W01_WORKLOADS || 'cold,warm,small-delta,large-delta,successive')
    .split(',').map((s) => s.trim()).filter(Boolean);

  const samples = [];
  try {
    for (const size of sizes) {
      for (const workload of workloads) {
        log(`size=${size} workload=${workload} begin (timeout=${TIMEOUT}ms)`);
        const r = await runSample(browser, BASE, size, workload);
        if (r.ok) {
          const s = r.result;
          log(`size=${size} ${workload} total=${s.totalMs}ms tx=${s.probe.txCount} req=${s.probe.requestCount} getAllRows=${s.probe.getAllRows} rows=${s.storage.rowsRecords} retiredRows=${s.storage.retiredRecordRows} wall=${r.wallMs}ms`);
          samples.push({ size, workload, ok: true, ...s, wallMs: r.wallMs });
        } else {
          log(`size=${size} ${workload} FAILED after ${r.wallMs}ms: ${r.error}`);
          samples.push({ size, workload, ok: false, error: r.error, wallMs: r.wallMs });
        }
      }
    }
  } finally {
    await browser.close();
    server.close();
  }

  const out = {
    generatedAt: new Date().toISOString(),
    browser: `Chromium ${browser.version()}`,
    node: process.version,
    isolation: 'one fresh browser context (fresh DB) per (size, workload)',
    timeoutMs: TIMEOUT,
    consoleErrors: errors,
    samples,
  };
  await writeFile(join(HERE, `${OUT}.json`), JSON.stringify(out, null, 2) + '\n');

  const lines = [
    `P05-R1-W01 root-cause profiling — ${out.generatedAt}`,
    `Browser: ${out.browser}; Node ${out.node}; isolation: ${out.isolation}; timeout=${TIMEOUT}ms`,
    `consoleErrors=${errors.length}`,
    '',
    'Stage ms (this sample): acquire=chunk build, staging=stageRows, materialize=streamOrdered drain,',
    '  delta=in-memory op application (remainder), publish=publish tx (getAll staging + N puts + N dels).',
    'Probe: tx / request counts, getAllRows=rows materialized by getAll() (staging scan = O(N) publish cost),',
    '  cursorSteps=records walked by openCursor (streamOrdered / readPage).',
    'Storage: rows=physical `records` rows (all revisions), retiredRows=records rows of superseded revisions.',
    '',
  ];
  for (const s of samples) {
    if (s.ok === false) {
      lines.push(`### size=${s.size} ${s.workload}  FAILED (${s.wallMs}ms): ${s.error}`);
      lines.push('');
      continue;
    }
    lines.push(`### size=${s.size} ${s.workload}  total=${s.totalMs}ms wall=${s.wallMs}ms`);
    lines.push(`  stages(ms): acquire=${s.stages.acquire} staging=${s.stages.staging} materialize=${s.stages.materialize} delta=${s.stages.delta} publish=${s.stages.publish}`);
    lines.push(`  probe: tx=${s.probe.txCount} req=${s.probe.requestCount} rowsWritten=${s.probe.rowsWritten} getAllRows=${s.probe.getAllRows} cursorSteps=${s.probe.cursorSteps} txMax=${s.probe.txDurMs.max}ms`);
    lines.push(`  byStore: ${JSON.stringify(s.probe.byStore)}`);
    lines.push(`  txByShape: ${JSON.stringify(s.probe.txByStore)}`);
    lines.push(`  storage: rows=${s.storage.rowsRecords} stagingRows=${s.storage.rowsStaging} retiredRows=${s.storage.retiredRecordRows} retiredRevisions=${s.storage.retiredRevisions} usageDelta=${s.storage.usageDelta} manifests=${JSON.stringify(s.storage.manifestsByStatus)}`);
    lines.push(`  activeRevision=${s.activeRevision} recordCount=${s.recordCount}`);
    lines.push('');
  }
  await writeFile(join(HERE, `${OUT}.txt`), lines.join('\n') + '\n');
  console.log('\n' + lines.join('\n'));
  if (errors.length) process.exitCode = 1;
  if (samples.some((s) => s.ok === false)) process.exitCode = 1;
} finally {
  await unlink(TMP_ENTRY).catch(() => {});
  await unlink(ENTRY_BUNDLE).catch(() => {});
}
