// P04-S3 W00 — Real-browser performance evidence runner.
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p04/evidence/w00-performance/run.mjs
//
// Bundles:
//  - entry.ts    → main browser ESM module (fixture)
//  - worker-entry.ts → module Worker bundle (handles buildNavProjection off the main thread)
// Serves them, drives window.__SP3W00__.runAll(workerUrl) with Playwright Chromium, writes
// result.json + result.txt.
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

const TMP_ENTRY = join(REPO, `.sp3w00-entry-${process.pid}.ts`);
const TMP_WORKER = join(REPO, `.sp3w00-worker-${process.pid}.ts`);
const ENTRY_BUNDLE = join(REPO, `.sp3w00-entry-${process.pid}.mjs`);
const WORKER_BUNDLE = join(REPO, `.sp3w00-worker-${process.pid}.mjs`);

function esbuild(input, output, format, platform) {
  const r = spawnSync(ESBUILD, [input, '--bundle', `--format=${format}`, `--platform=${platform}`,
    '--tsconfig=' + TS_CONFIG, `--outfile=${output}`, '--log-level=error'],
    { cwd: REPO, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('esbuild failed for ' + input + ':\n' + (r.stderr || r.stdout));
}

try {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  esbuild(TMP_ENTRY, ENTRY_BUNDLE, 'esm', 'browser');
  // Bundle the worker entry IN PLACE so its relative imports resolve against the real tree.
  esbuild(join(REPO, 'packages/data-hub/src/worker/worker-entry.ts'), WORKER_BUNDLE, 'esm', 'browser');

  const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp3-w00</title></head>
<body><div id="host" style="height:320px;overflow:auto"></div>
<script type="module" src="/entry.mjs"></script></body></html>`;

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html' }); res.end(HTML); return;
      }
      if (url.pathname === '/entry.mjs') {
        res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(await readFile(ENTRY_BUNDLE)); return;
      }
      if (url.pathname === '/worker.mjs') {
        res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(await readFile(WORKER_BUNDLE)); return;
      }
      res.writeHead(404); res.end('not found');
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const BASE = `http://127.0.0.1:${port}/`;

  const browser = await chromium.launch({ args: ['--no-sandbox', '--enable-precise-memory-info'] });
  const consoleErrors = [];
  let result;
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => globalThis.__SP3W00__ && globalThis.__SP3W00__.ready === true, null, { timeout: 30000 });
    result = await page.evaluate(async () => {
      const workerUrl = new URL('/worker.mjs', location.href).toString();
      return globalThis.__SP3W00__.runAll(workerUrl);
    });
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }

  const out = { browser: `Chromium ${browser.version()}`, consoleErrors, ...result };
  await writeFile(join(HERE, 'result.json'), JSON.stringify(out, null, 2) + '\n');

  const lines = [
    `P04-S3 W00 performance evidence — ${new Date().toISOString()}`,
    `Browser: ${out.browser}; perf.memory=${result.hasPerfMemory}; consoleErrors=${consoleErrors.length}`,
    '',
  ];
  for (const r of result.results) {
    lines.push(`### size=${r.size}  mountedDom=${r.mountedDom}  warmSeek p50=${r.warmSeek.p50}ms p95=${r.warmSeek.p95}ms max=${r.warmSeek.max}ms (n=${r.warmSeek.samples}, resolveBatches=${r.warmSeek.resolveBatches})`);
    for (const t of r.trials) {
      const lt = t.longTasks.length ? t.longTasks.slice(0, 6).map((x) => x.toFixed(1)).join(',') : 'none';
      lines.push(`  - ${t.placement}: build=${t.buildMs}ms longTasks(max=${t.maxLongTask}ms; [${lt}]) ranInWorker=${t.ranInWorker} transferred=${t.transferredBytes}B proj=${t.projectionBytes}B heapΔ=${(t.usedHeapAfter - t.usedHeapBefore)} rows=${t.totalRows}`);
    }
    lines.push('');
  }
  await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  if (consoleErrors.length) process.exitCode = 1;
} finally {
  await unlink(TMP_ENTRY).catch(() => {});
  await unlink(TMP_WORKER).catch(() => {});
  await unlink(ENTRY_BUNDLE).catch(() => {});
  await unlink(WORKER_BUNDLE).catch(() => {});
}
