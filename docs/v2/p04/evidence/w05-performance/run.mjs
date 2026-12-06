// P04-S4 W05 — Cross-browser performance driver.
//
// Bundles entry.ts (real @smilodon/core/sparse from SOURCE) via esbuild, serves it, and runs the W05
// geometry-performance microbenchmarks in each browser engine named by argv. Each engine gets its
// OWN timing evidence — a Chromium result is never counted as a Firefox/WebKit result.
//
// Local (chromium, firefox available; webkit needs system libs):
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 node run.mjs chromium firefox
// Container (version-matched WebKit), same script, PLAYWRIGHT_BROWSERS_PATH=/ms-playwright:
//   docker run ... mcr.microsoft.com/playwright:v1.59.1-noble  (see BROWSER-ENVIRONMENT.md)
//
// Writes perf-<engine>.json / perf-<engine>.txt plus perf-comparison.json next to this file.
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TMP_ENTRY = join(REPO, `.w05-entry-${process.pid}.ts`);
const OUT_BUNDLE = join(REPO, `.w05-bundle-${process.pid}.mjs`);

const engines = process.argv.slice(2).filter((a) => !a.startsWith('-'));
if (engines.length === 0) engines.push('chromium');

await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
try {
  const r = spawnSync(
    ESBUILD,
    [TMP_ENTRY, '--bundle', '--format=esm', '--platform=browser',
     '--tsconfig=' + join(REPO, 'packages/core/tsconfig.json'),
     `--outfile=${OUT_BUNDLE}`, '--log-level=error'],
    { cwd: REPO, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error('esbuild failed:\n' + (r.stderr || r.stdout));
} finally {
  await unlink(TMP_ENTRY).catch(() => {});
}

const HOST_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>w05 perf</title>
<style>body{font-family:sans-serif;margin:0}</style></head>
<body><div id="host"></div><script type="module" src="/bundle.mjs"></script></body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/' || url.pathname === '/index.html') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(HOST_HTML); return; }
    if (url.pathname === '/bundle.mjs') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(await readFile(OUT_BUNDLE)); return; }
    res.writeHead(404); res.end('not found');
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}/`;

const playwright = await import('playwright');

async function runEngine(name) {
  const launcher = playwright[name];
  if (!launcher) return { engine: name, error: 'no-launcher' };
  let browser;
  const launchArgs = name === 'chromium' ? ['--no-sandbox', '--enable-precise-memory-info'] : [];
  try {
    browser = await launcher.launch({ args: launchArgs });
  } catch (e) {
    return { engine: name, error: 'launch-failed: ' + String(e.message || e).split('\n')[0] };
  }
  const version = browser.version();
  const consoleErrors = [];
  let data = null;
  try {
    const context = await browser.newContext({ viewport: { width: 800, height: 700 }, locale: 'en-US', timezoneId: 'UTC', deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
    await page.goto(BASE);
    await page.waitForFunction(() => globalThis.__W05__ && globalThis.__W05__.ready === true, null, { timeout: 30000 });
    data = await page.evaluate(() => globalThis.__W05__.runAll());
    await context.close();
  } catch (e) {
    return { engine: name, browser: `${name} ${version}`, error: String((e && e.stack) || e), consoleErrors };
  } finally {
    await browser.close();
  }
  return { engine: name, browser: `${name} ${version}`, consoleErrors, ...data };
}

const all = [];
for (const name of engines) all.push(await runEngine(name));

server.close();
await unlink(OUT_BUNDLE).catch(() => {});

// --- Cross-engine performance comparison ---
// Per-engine timings are informative; we report parity ratios vs the fastest engine per metric and
// flag any engine that is > PARITY_FACTOR slower on the core operations (documented tolerance).
const PARITY_FACTOR = 4; // generous: geometry ops are micro-scale; sub-ms noise is expected
function comparePerf(results) {
  const ok = results.filter((r) => r.results);
  if (ok.length < 2) return { comparable: ok.length >= 2, engines: ok.map((r) => r.browser) };
  const metrics = [
    ['initMs', 'cold init (ms)'],
    ['offsetP95Us', 'offsetOfRow p95 (us)'],
    ['inverseP95Us', 'rowAtOffset p95 (us)'],
    ['updateP95Ms', 'measurement update p95 (ms)'],
  ];
  const parity = [];
  const allDeepSeekOk = ok.every((r) => r.results.every((s) => s.deepSeekOk));
  const allDomConstant = ok.every((r) => r.mountedDomConstant === true);
  for (let si = 0; si < ok[0].results.length; si += 1) {
    for (const [key, label] of metrics) {
      const vals = ok.map((r) => ({ engine: r.browser, v: r.results[si][key] }));
      const fastest = Math.min(...vals.map((x) => x.v));
      const rows = vals.map((x) => ({ engine: x.engine, value: x.v, ratio: fastest > 0 ? Number((x.v / fastest).toFixed(2)) : 1 }));
      const worst = rows.reduce((a, b) => (a.ratio > b.ratio ? a : b));
      parity.push({ size: ok[0].results[si].size, metric: key, label, rows, parityOk: worst.ratio <= PARITY_FACTOR });
    }
  }
  return {
    comparable: true,
    engines: ok.map((r) => r.browser),
    parityFactorTolerance: PARITY_FACTOR,
    deepSeekCorrectAllEngines: allDeepSeekOk,
    mountedDomConstantAllEngines: allDomConstant,
    parity,
    parityOk: parity.every((p) => p.parityOk) && allDeepSeekOk && allDomConstant,
  };
}
const comparison = comparePerf(all);

// --- write per-engine evidence ---
let anyFail = false;
for (const r of all) {
  const lines = [
    `P04-S4 W05 cross-browser performance — ${new Date().toISOString()}`,
    `Engine: ${r.browser || r.engine}${r.error ? ' ERROR: ' + r.error : ''}`,
    r.hasPerfMemory != null ? `perf.memory exposed: ${r.hasPerfMemory}; mountedDom=${r.mountedDom} (constant=${r.mountedDomConstant})` : 'not-run',
    `Longest single op (100k init) max long task: ${r.longTask?.maxLongTask}ms`,
    '',
    'size | init(ms) | update p50/p95(ms) | offset p50/p95(us) | inverse p50/p95(us) | anchor p50/p95(us) | measured | deepSeekOk | heapMB',
  ];
  for (const s of r.results || []) {
    lines.push(`${s.size} | ${s.initMs} | ${s.updateP50Ms}/${s.updateP95Ms} | ${s.offsetP50Us}/${s.offsetP95Us} | ${s.inverseP50Us}/${s.inverseP95Us} | ${s.anchorP50Us}/${s.anchorP95Us} | ${s.measuredRows} | ${s.deepSeekOk} | ${s.heapMB}`);
  }
  await writeFile(join(HERE, `perf-${r.engine}.txt`), lines.join('\n') + '\n');
  await writeFile(join(HERE, `perf-${r.engine}.json`), JSON.stringify(r, null, 2));
  if (r.error || !r.results || (r.consoleErrors || []).length > 0) anyFail = true;
}
await writeFile(join(HERE, 'perf-comparison.json'), JSON.stringify(comparison, null, 2));

console.log(lines_summary(all, comparison));
if (anyFail || !comparison.parityOk) process.exitCode = 1;

function lines_summary(all, comparison) {
  const out = [];
  for (const r of all) {
    out.push(`== ${r.browser || r.engine}${r.error ? ' ERROR ' + r.error : ''} ==`);
    for (const s of r.results || []) out.push(`  size=${s.size} init=${s.initMs}ms offsetP95=${s.offsetP95Us}us inverseP95=${s.inverseP95Us}us updateP95=${s.updateP95Ms}ms deepSeekOk=${s.deepSeekOk} dom=${s.mountedDom} heap=${s.heapMB}`);
  }
  out.push(`comparison.parityOk=${comparison.parityOk} deepSeek=${comparison.deepSeekCorrectAllEngines} domConstant=${comparison.mountedDomConstantAllEngines}`);
  return out.join('\n');
}
