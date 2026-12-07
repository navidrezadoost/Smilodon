// P04-S3 W06 — Real-browser variable-height geometry & scroll-anchor tests (Chromium/Playwright).
//
// Bundles the fixture `entry.ts` (REAL @smilodon/core/sparse SparseMeasuredGeometry +
// ScrollAnchorCoordinator + ResizeObserverMeasurementAdapter, from SOURCE) into one hermetic
// browser ESM file via esbuild, serves it, and drives GM-* scenarios against GENUINELY variable
// real DOM heights (wrapped labels + padded headers), measured by the real browser.
//
// Run from the worktree/repo root with localhost NO_PROXY set:
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p04/evidence/w06-browser/run.mjs
//
// Writes result.txt next to this file and exits 0 iff every scenario passes with zero console errors.
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TMP_ENTRY = join(REPO, `.w06-entry-${process.pid}.ts`);

const BUNDLE = await (async () => {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  try {
    const out = join(REPO, `.w06-bundle-${process.pid}.mjs`);
    const r = spawnSync(
      ESBUILD,
      [TMP_ENTRY, '--bundle', '--format=esm', '--platform=browser',
       '--tsconfig=' + join(REPO, 'packages/core/tsconfig.json'),
       `--outfile=${out}`, '--log-level=error'],
      { cwd: REPO, encoding: 'utf8' },
    );
    if (r.status !== 0) throw new Error('esbuild failed:\n' + (r.stderr || r.stdout));
    return out;
  } finally {
    await unlink(TMP_ENTRY).catch(() => {});
  }
})();

const HOST_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>w06 fixture</title>
<style>body{font-family:sans-serif;margin:0}</style></head>
<body><div id="host"></div><script type="module" src="/bundle.mjs"></script></body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html' }); res.end(HOST_HTML); return;
    }
    if (url.pathname === '/bundle.mjs') {
      res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(await readFile(BUNDLE)); return;
    }
    res.writeHead(404); res.end('not found');
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}/`;

const results = [];
async function scenario(id, name, fn) {
  const detail = {};
  try {
    const r = await fn(detail);
    results.push({ id, name, ok: !!(r && r.ok), detail, error: r && r.error });
  } catch (e) {
    results.push({ id, name, ok: false, detail, error: String((e && e.stack) || e) });
  }
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
let exitCode = 0;
let browserVersion = 'unknown';
const consoleErrors = [];
try {
  browserVersion = browser.version();
  const context = await browser.newContext({ viewport: { width: 800, height: 700 } });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const fresh = async () => {
    consoleErrors.length = 0;
    await page.goto(BASE);
    await page.waitForFunction(() => globalThis.__W06__ && globalThis.__W06__.ready === true, null, { timeout: 20000 });
    await ev(() => globalThis.__W06__.mount());
  };

  // GM-01/02 — distinct header vs option baselines.
  await scenario('GM-01/02', 'distinct header vs option estimate baselines', async (d) => {
    await fresh();
    const split = await ev(() => globalThis.__W06__.estimateSplit());
    d.split = split;
    const ok = split.headerIsTaller && split.headerOffset > split.optionOffset;
    return { ok, error: ok ? undefined : JSON.stringify(split) };
  });

  // GM-03/real-geometry — measured DOM offsets match geometry after measurement.
  await scenario('GM-03', 'measured geometry offsets match real DOM offsets', async (d) => {
    await fresh();
    const r = await ev(() => globalThis.__W06__.measureAndVerify());
    d.result = r;
    const ok = r.measuredCount > 100 && r.realVsGeoMaxAbsErr < 1.5;
    return { ok, error: ok ? undefined : `measured=${r.measuredCount} maxErr=${r.realVsGeoMaxAbsErr}` };
  });

  // GM-05/GM-06 — anchor stays fixed when a row ABOVE is measured; no-op when BELOW.
  await scenario('GM-05/06', 'anchor fixed when above-row measured; no-op when below-row measured', async (d) => {
    await fresh();
    const r = await ev(() => globalThis.__W06__.anchorAboveBelow());
    d.result = r;
    const ok = r.anchorStaysFixed && r.aboveApply > 0 && r.belowApply === 0;
    return { ok, error: ok ? undefined : JSON.stringify(r) };
  });

  // GM-07 — deep seek lands on the right real row after partial measurement.
  await scenario('GM-07', 'deep seek lands on correct real row after measurement', async (d) => {
    await fresh();
    const r = await ev(() => globalThis.__W06__.deepSeek());
    d.result = r;
    return { ok: r.ok, error: r.ok ? undefined : JSON.stringify(r) };
  });

  // GM-12 — anchor removed -> explicit fallback, no jump.
  await scenario('GM-12', 'anchor removed -> explicit fallback with no silent jump', async (d) => {
    await fresh();
    const r = await ev(() => globalThis.__W06__.anchorRemoved());
    d.result = r;
    const ok = r.fellBack && r.apply === 0;
    return { ok, error: ok ? undefined : JSON.stringify(r) };
  });

  // GM-16 — reveal target offset.
  await scenario('GM-16', 'reveal target returns the row top offset', async (d) => {
    await fresh();
    const r = await ev(() => ({ first: globalThis.__W06__.reveal('header:grp-0'), opt: globalThis.__W06__.reveal('opt-0'), missing: globalThis.__W06__.reveal('nope') }));
    d.result = r;
    const ok = r.first === 0 && typeof r.opt === 'number' && r.opt > 0 && r.missing === null;
    return { ok, error: ok ? undefined : JSON.stringify(r) };
  });

  await context.close();
} catch (e) {
  console.error('RUNNER ERROR:', (e && e.stack) || e);
  exitCode = 2;
} finally {
  await browser.close();
  server.close();
  await unlink(BUNDLE).catch(() => {});
}

const passed = results.filter((r) => r.ok).length;
console.log(JSON.stringify({ browser: `Chromium ${browserVersion}`, total: results.length, passed, consoleErrors, scenarios: results }, null, 2));
try {
  const lines = [
    `P04-S3 W06 variable-height browser tests — ${new Date().toISOString()}`,
    `Browser: Chromium ${browserVersion}`,
    `Result: ${passed}/${results.length} passed; consoleErrors=${consoleErrors.length}`,
    '',
    ...results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name}${r.ok ? '' : ' :: ' + r.error}`),
  ];
  await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
} catch { /* ignore */ }

if (passed !== results.length || consoleErrors.length > 0) exitCode = 1;
process.exit(exitCode);
