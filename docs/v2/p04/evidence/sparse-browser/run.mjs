// P04-S1 — Real-browser smoke for the additive sparse viewport path (Chromium/Playwright).
//
// Bundles the fixture `entry.ts` (REAL @smilodon/core/sparse controller + REAL testing mock,
// imported from SOURCE) into one hermetic browser ESM file via esbuild, serves it on a blank
// host page, and drives scenarios SB-01..SB-06 with Playwright Chromium. The point is to
// exercise the sparse path in a REAL browser: real scrollHeight (from geometry), real deep
// scroll, bounded materialization, navigation — things jsdom cannot faithfully model.
//
// Run from the worktree/repo root with localhost NO_PROXY set:
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p04/evidence/sparse-browser/run.mjs
//
// Writes result.txt next to this file and exits 0 iff every scenario passes with zero console errors.
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..'); // -> repo root
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TMP_ENTRY = join(REPO, `.sb-entry-${process.pid}.ts`);

const BUNDLE = await (async () => {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  try {
    const out = join(REPO, `.sb-bundle-${process.pid}.mjs`);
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

const HOST_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sb fixture</title></head>
<body><div id="host"></div><script type="module" src="/bundle.mjs"></script></body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(HOST_HTML);
      return;
    }
    if (url.pathname === '/bundle.mjs') {
      const data = await readFile(BUNDLE);
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end(data);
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

const results = [];
async function scenario(page, id, name, fn) {
  const detail = {};
  try {
    const r = await fn(detail);
    results.push({ id, name, ok: !!(r && r.ok), detail, error: r && r.error });
  } catch (e) {
    results.push({ id, name, ok: false, detail, error: String((e && e.stack) || e) });
  }
}
const sb = (page, fn, arg) => page.evaluate(fn, arg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitReady(page) {
  await page.waitForFunction(() => window.__SB__ && window.__SB__.ready === true, null, { timeout: 20000 });
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
let exitCode = 0;
let browserVersion = 'unknown';
const consoleErrors = [];
try {
  browserVersion = browser.version();
  const context = await browser.newContext();
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  const fresh = async (clean = true) => { if (clean) consoleErrors.length = 0; await page.goto(BASE); await waitReady(page); };

  // SB-01 — logical scrollHeight from geometry with 100k rows, zero materialization.
  await scenario(page, 'SB-01', 'scrollHeight from geometry, 100k rows, 0 rows materialized for sizing', async (d) => {
    await fresh();
    const info = await sb(page, () => window.__SB__.mount({ optionCount: 100000, rowHeight: 32, viewportPx: 320 }));
    await sleep(50);
    const height = await sb(page, () => window.__SB__.scrollHeight());
    const maxMat = await sb(page, () => window.__SB__.maxMaterialized());
    d.logicalRows = info.logicalRows;
    d.totalHeight = info.totalHeight;
    d.scrollHeight = height;
    d.maxMaterialized = maxMat;
    const ok = info.logicalRows === 100000 && height === 100000 * 32 && maxMat <= 10 + 4 * 2 + 1;
    return { ok, error: ok ? undefined : `rows=${info.logicalRows} height=${height} maxMat=${maxMat}` };
  });

  // SB-02 — real deep scroll to ~50% and ~99% lands on the right window with bounded materialization.
  await scenario(page, 'SB-02', 'real deep scroll lands correct window; bounded materialization', async (d) => {
    await fresh();
    await sb(page, () => window.__SB__.mount({ optionCount: 100000, rowHeight: 32, viewportPx: 320 }));
    const mid = await sb(page, () => window.__SB__.scrollTo(50000 * 32));
    const nearEnd = await sb(page, () => window.__SB__.scrollTo(99000 * 32));
    const maxMat = await sb(page, () => window.__SB__.maxMaterialized());
    const maxReq = await sb(page, () => window.__SB__.maxRequestedWindow());
    d.mid = { row: mid.row, has50k: mid.keys.includes('opt-50000') };
    d.nearEnd = { row: nearEnd.row, has99k: nearEnd.keys.includes('opt-99000') };
    d.maxMaterialized = maxMat;
    d.maxRequestedWindow = maxReq;
    const ok = mid.row === 50000 && mid.keys.includes('opt-50000')
      && nearEnd.row === 99000 && nearEnd.keys.includes('opt-99000')
      && maxMat <= 10 + 4 * 2 + 1 && maxReq <= 10 + 4 * 2;
    return { ok, error: ok ? undefined : `mid@${mid.row} end@${nearEnd.row} maxMat=${maxMat} maxReq=${maxReq}` };
  });

  // SB-03 — deep navigate: alternating seeks produce single, bounded getRows each (no page walk).
  await scenario(page, 'SB-03', 'deep random-access seeks: one bounded read each, no page walk', async (d) => {
    await fresh();
    await sb(page, () => window.__SB__.mount({ optionCount: 100000, rowHeight: 32, viewportPx: 320 }));
    await sb(page, () => window.__SB__.resetLog());
    const rows = [80000, 1000, 60000, 500, 99000];
    const seen = [];
    for (const r of rows) {
      const keys = await sb(page, (row) => window.__SB__.seek(row), r);
      seen.push({ row: r, ok: keys.includes(`opt-${r}`) });
    }
    const reads = await sb(page, () => window.__SB__.getRowsRequestCount());
    const maxReq = await sb(page, () => window.__SB__.maxRequestedWindow());
    d.seen = seen;
    d.reads = reads;
    d.maxRequestedWindow = maxReq;
    const ok = seen.every((s) => s.ok) && reads === rows.length && maxReq <= 10 + 4 * 2;
    return { ok, error: ok ? undefined : `reads=${reads} (expected ${rows.length}) maxReq=${maxReq} seen=${JSON.stringify(seen)}` };
  });

  // SB-04 — navigation capability: first/last selectable with disabled edges, O(1) probe.
  await scenario(page, 'SB-04', 'first/last selectable skips disabled edges without enumerating rows', async (d) => {
    await fresh();
    // Disable the first 3 and last 2 options: first selectable=3, last selectable=99997.
    await sb(page, () => window.__SB__.mount({ optionCount: 100000, rowHeight: 32, viewportPx: 320, disabledEdges: { head: 3, tail: 2 } }));
    const first = await sb(page, () => window.__SB__.nav('first'));
    const last = await sb(page, () => window.__SB__.nav('last'));
    d.first = first;
    d.last = last;
    const ok = first === 3 && last === 99997;
    return { ok, error: ok ? undefined : `first=${first} (exp 3) last=${last} (exp 99997)` };
  });

  // SB-05 — geometry strategies all round-trip deep rows in a real browser.
  await scenario(page, 'SB-05', 'fixed/fenwick/sparse geometry round-trip deep rows', async (d) => {
    const table = [];
    for (const g of ['fixed', 'fenwick', 'sparse']) {
      await fresh();
      await sb(page, (geometry) => window.__SB__.mount({ optionCount: 100000, rowHeight: 32, viewportPx: 320, geometry }), g);
      const rows = [0, 1, 5000, 50000, 99999];
      const rt = [];
      for (const r of rows) {
        const res = await sb(page, (row) => window.__SB__.geometryRoundTrip(row), r);
        rt.push({ row: r, back: res.rowAtOffset, ok: res.rowAtOffset === r });
      }
      table.push({ g, rt, allOk: rt.every((x) => x.ok) });
    }
    d.table = table;
    const ok = table.every((t) => t.allOk);
    return { ok, error: ok ? undefined : JSON.stringify(table) };
  });

  // SB-06 — grouped selected-first: headers are structural (no key), selected promoted within group.
  await scenario(page, 'SB-06', 'grouped selected-first: structural headers, in-group promotion', async (d) => {
    await fresh();
    await sb(page, () => window.__SB__.mount({ optionCount: 100, groupSize: 10, rowHeight: 32, viewportPx: 320, selectedFirst: ['opt-5', 'opt-25'] }));
    const keys = await sb(page, () => window.__SB__.seek(0));
    d.keys = keys.slice(0, 13);
    // First key is group-header for grp-0, then opt-5 (selected, promoted within group 0).
    const header0 = keys[0];
    const firstOpt = keys[1];
    const ok = header0.startsWith('<group-header') && firstOpt === 'opt-5';
    return { ok, error: ok ? undefined : `keys=${JSON.stringify(keys.slice(0, 13))}` };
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
const report = { browser: `Chromium ${browserVersion}`, total: results.length, passed, consoleErrors, scenarios: results };
console.log(JSON.stringify(report, null, 2));
try {
  const lines = [
    `P04-S1 sparse viewport browser smoke — ${new Date().toISOString()}`,
    `Browser: Chromium ${browserVersion}`,
    `Result: ${passed}/${results.length} passed; consoleErrors=${consoleErrors.length}`,
    '',
    ...results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name}${r.ok ? '' : ' :: ' + r.error}`),
  ];
  await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
} catch { /* ignore */ }

if (typeof process !== 'undefined') {
  if (passed !== results.length || consoleErrors.length > 0) exitCode = 1;
  process.exit(exitCode);
}
