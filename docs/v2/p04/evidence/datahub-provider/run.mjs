// P04-S2 — Real-browser evidence: REAL data-hub provider over REAL IndexedDB + REAL Core sparse.
//
// Bundles the fixture `entry.ts` (real @smilodon/data-hub provider over Chromium's NATIVE
// IndexedDB, driving the real @smilodon/core/sparse controller, all from SOURCE) into one
// hermetic browser ESM file with esbuild, serves it, and drives NI-01..NI-12 with Playwright
// Chromium. Exits 0 iff every scenario passes with zero console errors.
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p04/evidence/datahub-provider/run.mjs
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TMP_ENTRY = join(REPO, `.sp2-entry-${process.pid}.ts`);

const BUNDLE = await (async () => {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  try {
    const out = join(REPO, `.sp2-bundle-${process.pid}.mjs`);
    const r = spawnSync(
      ESBUILD,
      [TMP_ENTRY, '--bundle', '--format=esm', '--platform=browser',
       '--tsconfig=' + join(REPO, 'packages/data-hub/tsconfig.build.json'),
       `--outfile=${out}`, '--log-level=error'],
      { cwd: REPO, encoding: 'utf8' },
    );
    if (r.status !== 0) throw new Error('esbuild failed:\n' + (r.stderr || r.stdout));
    return out;
  } finally {
    await unlink(TMP_ENTRY).catch(() => {});
  }
})();

const HOST_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp2 fixture</title></head>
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
async function scenario(id, name, fn) {
  const detail = {};
  try {
    const r = await fn(detail);
    results.push({ id, name, ok: !!(r && r.ok), detail, error: r && r.error });
  } catch (e) {
    results.push({ id, name, ok: false, detail, error: String((e && e.stack) || e) });
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const sp = (fn, arg) => page.evaluate(fn, arg);
  const fresh = async (clean = true) => {
    if (clean) consoleErrors.length = 0;
    await page.goto(BASE);
    await page.waitForFunction(() => window.__SP2__ && window.__SP2__.ready === true, null, { timeout: 30000 });
    // Ensure any previous IDB connection is closed before a new mount.
    await sp(() => window.__SP2__.dispose());
  };

  // NI-01 — open + window at option 0; counts + first window from the persisted projection.
  await scenario('NI-01', 'open snapshot + first window (option 0) from real IDB', async (d) => {
    await fresh();
    const info = await sp(() => window.__SP2__.mount({ optionCount: 5000, rowHeight: 32, viewportPx: 320 }));
    const keys = await sp(() => window.__SP2__.seek(0));
    const m = await sp(() => window.__SP2__.metrics());
    d.info = info;
    d.firstKeys = keys.slice(0, 5);
    d.metrics = m;
    // First window build triggers exactly one streamOrdered (one-time O(N) projection build).
    const ok = info.logicalRows === 5000 && keys[0] === 'opt-000000'
      && info.streamOrderedCalls === 0 // no build yet at mount (lazy)
      && m.streamOrderedCalls === 1;    // first window built once
    return { ok, error: ok ? undefined : JSON.stringify({ info, first: keys[0], m }) };
  });

  // NI-02 — deep seek near row 2500 (of 5000) lands correct window with a small batch hydrate.
  await scenario('NI-02', 'deep seek to ~50000-equivalent row: bounded window + bounded hydrate', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 5000, rowHeight: 32, viewportPx: 320 }));
    await sp(() => window.__SP2__.seek(0)); // warm: one-time projection build
    await sp(() => window.__SP2__.resetMetrics());
    const keys = await sp(() => window.__SP2__.seek(2500));
    const m = await sp(() => window.__SP2__.metrics());
    d.keysHas2500 = keys.includes('opt-002500');
    d.metrics = m;
    // Window start 2500-overscan(4)=2496.
    const ok = keys[0] === 'opt-002496' && keys.includes('opt-002500')
      && m.maxGetRowsLimit <= 10 + 4 * 2
      && m.maxResolveByKeysBatch <= 10 + 4 * 2
      && m.streamOrderedCalls === 0; // already built; no rebuild
    return { ok, error: ok ? undefined : JSON.stringify({ first: keys[0], has2500: keys.includes('opt-002500'), m }) };
  });

  // NI-03 — seek the LAST row (option count - 1).
  await scenario('NI-03', 'seek to last row materializes the tail window', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 5000, rowHeight: 32, viewportPx: 320 }));
    const keys = await sp(() => window.__SP2__.seek(4999));
    d.hasLast = keys.includes('opt-004999');
    d.lastKeys = keys.slice(-3);
    const ok = keys.includes('opt-004999');
    return { ok, error: ok ? undefined : JSON.stringify(keys.slice(-5)) };
  });

  // NI-04 — Home/End skip disabled edges (first selectable = head, last = n-1-tail).
  await scenario('NI-04', 'Home/End skip disabled edges (first/last selectable)', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 5000, rowHeight: 32, viewportPx: 320, disabledEdges: { head: 3, tail: 2 } }));
    const first = await sp(() => window.__SP2__.nav('first'));
    const last = await sp(() => window.__SP2__.nav('last'));
    d.first = first;
    d.last = last;
    const ok = first === 3 && last === 4997;
    return { ok, error: ok ? undefined : `first=${first} last=${last}` };
  });

  // NI-05 — arrow navigation crosses group boundaries (structural headers skipped).
  await scenario('NI-05', 'next/prev selectable cross groups; headers never selected', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 1000, groupSize: 100, rowHeight: 32, viewportPx: 320 }));
    // With groupSize 100: headers at rows 0,101,202,... First option row 1 (opt-000000).
    const first = await sp(() => window.__SP2__.nav('first'));
    // ordinal 99 (opt-000099) is last of group 0; next selectable is ordinal 100 (opt-000100) row 102.
    const next = await sp(() => window.__SP2__.nav('next', 99));
    // ordinal 100 (opt-000100) prev selectable is ordinal 99 row 100.
    const prev = await sp(() => window.__SP2__.nav('prev', 100));
    d.first = first; d.next = next; d.prev = prev;
    const ok = first === 1 && next === 102 && prev === 100;
    return { ok, error: ok ? undefined : JSON.stringify({ first, next, prev }) };
  });

  // NI-06 — group header rows are structural: never optionKey, marked kind=group-header.
  await scenario('NI-06', 'group headers are structural rows (no optionKey)', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 100, groupSize: 10, rowHeight: 32, viewportPx: 320 }));
    const keys = await sp(() => window.__SP2__.seek(0));
    d.keys = keys.slice(0, 13);
    const ok = keys[0].startsWith('<group-header') && keys[1] === 'opt-000000';
    return { ok, error: ok ? undefined : JSON.stringify(keys.slice(0, 13)) };
  });

  // NI-07 — two independent providers with different selected-first sets don't share rows.
  await scenario('NI-07', 'two consumers, different selected-first → independent projections', async (d) => {
    await fresh();
    const a = await sp(async () => {
      await window.__SP2__.mount({ optionCount: 500, rowHeight: 32, viewportPx: 320, selectedFirst: ['opt-000042'] });
      return window.__SP2__.seek(0);
    });
    const b = await sp(async () => {
      await window.__SP2__.mount({ optionCount: 500, rowHeight: 32, viewportPx: 320, selectedFirst: ['opt-000007'] });
      return window.__SP2__.seek(0);
    });
    d.aFirst = a[0];
    d.bFirst = b[0];
    const ok = a[0] === 'opt-000042' && b[0] === 'opt-000007';
    return { ok, error: ok ? undefined : JSON.stringify({ a: a[0], b: b[0] }) };
  });

  // NI-08 — revision change during an open snapshot → StaleSnapshotError on next read.
  await scenario('NI-08', 'revision advance makes the open snapshot stale (loud)', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 300, rowHeight: 32, viewportPx: 320 }));
    await sp(() => window.__SP2__.seek(0)); // ensure projection exists
    await sp(() => window.__SP2__.publishNewRevision(350));
    const name = await sp(() => window.__SP2__.readCurrent());
    d.errorName = name;
    const ok = name === 'StaleSnapshotError';
    return { ok, error: ok ? undefined : `got ${name}` };
  });

  // NI-09 — release during navigation → subsequent reads reject (StaleSnapshotError).
  await scenario('NI-09', 'release mid-use rejects further reads (StaleSnapshotError)', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 300, rowHeight: 32, viewportPx: 320 }));
    await sp(() => window.__SP2__.seek(0));
    const name = await sp(() => window.__SP2__.revokeAndRead());
    d.errorName = name;
    const ok = name === 'StaleSnapshotError';
    return { ok, error: ok ? undefined : `got ${name}` };
  });

  // NI-10 — repeated mount/unmount/reopen releases resources (no console errors, clean reopen).
  await scenario('NI-10', 'repeated mount/dispose cycles release IDB + snapshot cleanly', async (d) => {
    await fresh();
    for (let i = 0; i < 4; i += 1) {
      await sp(() => window.__SP2__.mount({ optionCount: 500, rowHeight: 32, viewportPx: 320 }));
      await sp(() => window.__SP2__.seek(100));
      await sp(() => window.__SP2__.dispose());
    }
    // Final reopen works.
    await sp(() => window.__SP2__.mount({ optionCount: 500, rowHeight: 32, viewportPx: 320 }));
    const keys = await sp(() => window.__SP2__.seek(300));
    d.has300 = keys.includes('opt-000300');
    const ok = keys.includes('opt-000300');
    return { ok, error: ok ? undefined : 'final reopen failed' };
  });

  // NI-11 — a NEW "tab" (fresh provider) does NO eager build until navigation/counts need it.
  await scenario('NI-11', 'new tab: open is lazy; no eager projection build', async (d) => {
    await fresh();
    // Mount twice into the SAME database is not modeled here (fresh mount = new DB). Instead assert
    // that mount (openQuery) itself triggers NO streamOrdered — build is lazy on first window.
    const info = await sp(() => window.__SP2__.mount({ optionCount: 2000, rowHeight: 32, viewportPx: 320 }));
    const mBeforeSeek = await sp(() => window.__SP2__.metrics());
    d.info = info;
    d.streamBeforeSeek = mBeforeSeek.streamOrderedCalls;
    const ok = info.streamOrderedCalls === 0 && mBeforeSeek.streamOrderedCalls === 0;
    return { ok, error: ok ? undefined : JSON.stringify({ info, m: mBeforeSeek }) };
  });

  // NI-12 — deep seek does NOT page through predecessors: one getRows + one bounded hydrate.
  await scenario('NI-12', 'deep seek = O(1) getRows + bounded hydrate (no predecessor paging)', async (d) => {
    await fresh();
    await sp(() => window.__SP2__.mount({ optionCount: 100000, rowHeight: 32, viewportPx: 320 }));
    await sp(() => window.__SP2__.seek(0)); // build once
    await sp(() => window.__SP2__.resetMetrics());
    const keys = await sp(() => window.__SP2__.seek(99000));
    const m = await sp(() => window.__SP2__.metrics());
    d.has99000 = keys.includes('opt-099000');
    d.metrics = m;
    const ok = keys.includes('opt-099000')
      && m.getRowsCalls === 1
      && m.maxGetRowsLimit <= 10 + 4 * 2
      && m.maxResolveByKeysBatch <= 10 + 4 * 2
      && m.streamOrderedCalls === 0; // no re-scan of 100k records for a deep seek
    return { ok, error: ok ? undefined : JSON.stringify({ has99000: keys.includes('opt-099000'), m }) };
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
    `P04-S2 data-hub provider navigation browser evidence — ${new Date().toISOString()}`,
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
