// P04-S4 W02/W03/W04 — Cross-browser functional + geometry + lifecycle driver.
//
// Bundles entry.ts (REAL @smilodon/core/sparse from SOURCE) via esbuild, serves it, and runs the
// CB-01..CB-20 matrix plus a W03 geometry snapshot against the browsers named by argv (default:
// the engine this process can launch locally). Each browser gets its OWN results — a Chromium pass
// is never counted as a Firefox/WebKit pass.
//
// Local (chromium, firefox available; webkit needs system libs):
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 node run.mjs chromium firefox
// Container (version-matched WebKit), same script, PLAYWRIGHT_BROWSERS_PATH=/ms-playwright:
//   docker run ... mcr.microsoft.com/playwright:v1.59.1-noble  (see BROWSER-ENVIRONMENT.md)
//
// Writes result-<engine>.json / result-<engine>.txt next to this file. Exits non-zero iff any
// requested browser has a failing scenario or a console error.
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TMP_ENTRY = join(REPO, `.cb-entry-${process.pid}.ts`);
const OUT_BUNDLE = join(REPO, `.cb-bundle-${process.pid}.mjs`);

const engines = process.argv.slice(2).filter((a) => !a.startsWith('-'));
if (engines.length === 0) engines.push('chromium');

// --- bundle once (shared by all engines) ---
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

const HOST_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>cb fixture</title>
<style>body{font-family:sans-serif;margin:0}</style></head>
<body><div id="host"></div><script type="module" src="/bundle.mjs"></script></body></html>`;

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html' }); res.end(HOST_HTML); return;
    }
    if (url.pathname === '/bundle.mjs') {
      res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(await readFile(OUT_BUNDLE)); return;
    }
    res.writeHead(404); res.end('not found');
  } catch (e) { res.writeHead(500); res.end(String(e)); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}/`;

const playwright = await import('playwright');

// The scenario matrix (id, method, human name).
const MATRIX = [
  ['CB-01', 'cb01', 'initial sparse mount and first window'],
  ['CB-02', 'cb02', 'direct deep seek near logical row 50,000'],
  ['CB-03', 'cb03', 'Home and End with disabled options'],
  ['CB-04', 'cb04', 'arrow navigation across group boundaries'],
  ['CB-05', 'cb05', 'group headers remain nonselectable'],
  ['CB-06', 'cb06', 'selected-first ordering stable within groups'],
  ['CB-07', 'cb07', 'two selects share dataset, independent projections'],
  ['CB-08', 'cb08', 'dataset revision invalidates stale requests'],
  ['CB-09', 'cb09', 'access revocation prevents protected delivery'],
  ['CB-10', 'cb10', 'variable-height rows measured correctly'],
  ['CB-11', 'cb11', 'height change above viewport preserves anchor'],
  ['CB-12', 'cb12', 'height change below viewport does not scroll'],
  ['CB-13', 'cb13', 'font/container resize updates geometry'],
  ['CB-14', 'cb14', 'DOM recycling does not reuse stale measurement'],
  ['CB-15', 'cb15', 'repeated mount/unmount releases resources'],
  ['CB-16', 'cb16', 'RTL positioning and keyboard navigation'],
  ['CB-17', 'cb17', 'fractional pixel heights / scaling'],
  ['CB-18', 'cb18', 'scroll position valid after filtering/regrouping'],
  ['CB-19', 'cb19', 'scrollToSelected reveal/preserve/align'],
  ['CB-20', 'cb20', 'no unexpected console errors/rejections'],
];

// W04 — layout lifecycle stress cases (id, __CB__.stress key, human name).
const STRESS = [
  ['W04-01', 'rapid-drags', 'rapid repeated scrollbar drags (anchor holds)'],
  ['W04-02', 'deep-seek-pending', 'deep seeks while measurements are pending'],
  ['W04-03', 'width-churn', 'repeated dropdown width reflow churn'],
  ['W04-04', 'font-updates', 'font-size / font-family updates re-measure'],
  ['W04-05', 'consecutive-ro', 'consecutive ResizeObserver notifications coalesce'],
  ['W04-06', 'open-close-unresolved', 'open/close during unresolved measurement (no leak)'],
  ['W04-07', 'selection-during-anchor', 'selection change during anchor restoration'],
  ['W04-08', 'revision-near-end', 'dataset revision change while scrolled near end'],
  ['W04-09', 'snapshot-disposal', 'repeated snapshot reset/dispose churn'],
  ['W04-10', 'scale-change', 'browser zoom / scale change offsets stay finite'],
];

async function runEngine(name) {
  const launcher = playwright[name];
  if (!launcher) return { engine: name, error: 'no-launcher' };
  let browser;
  try {
    browser = await launcher.launch({ args: name === 'chromium' ? ['--no-sandbox'] : [] });
  } catch (e) {
    return { engine: name, error: 'launch-failed: ' + String(e.message || e).split('\n')[0] };
  }
  const version = browser.version();
  const consoleErrors = [];
  const results = [];
  let geometry = null;
  try {
    const context = await browser.newContext({
      viewport: { width: 800, height: 700 },
      locale: 'en-US',
      timezoneId: 'UTC',
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

    const gotoFresh = async () => {
      await page.goto(BASE);
      await page.waitForFunction(() => globalThis.__CB__ && globalThis.__CB__.ready === true, null, { timeout: 20000 });
    };

    for (const [id, method, human] of MATRIX) {
      consoleErrors.length = 0;
      const detail = {};
      let ok = false; let error;
      try {
        await gotoFresh();
        const r = await page.evaluate((m) => globalThis.__CB__[m](), method);
        detail.result = r;
        ok = !!(r && r.ok);
        if (!ok) error = 'returned ok=false: ' + JSON.stringify(r);
        // CB-20 is specifically about console cleanliness; for all others, any console error fails.
        if (consoleErrors.length > 0) { ok = false; error = 'consoleErrors: ' + JSON.stringify(consoleErrors); }
      } catch (e) {
        ok = false; error = String((e && e.stack) || e);
      }
      results.push({ id, name: human, ok, detail, error });
    }

    // W04 — layout lifecycle stress cases. Each runs on a fresh page so state never leaks between
    // cases. Same pass/fail discipline as the matrix: ok===true and no console errors.
    for (const [id, which, human] of STRESS) {
      consoleErrors.length = 0;
      const detail = {};
      let ok = false; let error;
      try {
        await gotoFresh();
        const r = await page.evaluate((w) => globalThis.__CB__.stress(w), which);
        detail.result = r;
        ok = !!(r && r.ok);
        if (!ok) error = 'returned ok=false: ' + JSON.stringify(r);
        if (consoleErrors.length > 0) { ok = false; error = 'consoleErrors: ' + JSON.stringify(consoleErrors); }
      } catch (e) {
        ok = false; error = String((e && e.stack) || e);
      }
      results.push({ id, name: human, ok, detail, error });
    }

    // W03 geometry snapshot (logical invariants for cross-engine comparison).
    await gotoFresh();
    geometry = await page.evaluate(() => globalThis.__CB__.geometrySnapshot());

    await context.close();
  } catch (e) {
    results.push({ id: 'RUNNER', name: 'runner', ok: false, error: String((e && e.stack) || e) });
  } finally {
    await browser.close();
  }
  const passed = results.filter((r) => r.ok).length;
  return { engine: name, browser: `${name} ${version}`, total: results.length, passed, consoleErrors, results, geometry };
}

const all = [];
for (const name of engines) all.push(await runEngine(name));

server.close();
await unlink(OUT_BUNDLE).catch(() => {});

// --- W03 cross-engine geometry consistency certification ---
//
// We enforce the invariants the directive requires and *accept* legitimate engine-specific font/
// layout differences (per W03: "Do not require pixel-identical rendering across browser engines").
//
// STRICT (must match exactly, else a real defect):
//   - logical row identity (key), row kind, measured flag for every sampled row
//   - row count and header count
//   - per-engine self-consistency: rowAtOffset(offsetOfRow(i)) === i for every sample; monotonic
//     offsets (no negative scroll correction); totalHeightOfDom matches geometry totalHeight
// ACCEPTED ENGINE DIFFERENCE (documented, not a failure):
//   - absolute per-row pixel offsets and total scroll height, which diverge with real font metrics
function compareGeometry(results) {
  const withGeo = results.filter((r) => r.geometry);
  if (withGeo.length < 2) return { comparable: withGeo.length >= 2, engines: withGeo.map((r) => r.browser) };

  const strictViolations = [];
  const engineDiffs = [];
  const engineSummaries = [];

  for (const r of withGeo) {
    const g = r.geometry;
    // Per-engine self-consistency (catches unexpected corrections regardless of font metrics).
    for (const s of g.sample) {
      if (!s.kindAtOffset) strictViolations.push(`${r.browser} sample[${s.i}] rowAtOffset(offsetOfRow())!=i`);
    }
    const offsets = g.sample.map((s) => s.offset);
    for (let k = 1; k < offsets.length; k += 1) {
      if (offsets[k] < offsets[k - 1]) strictViolations.push(`${r.browser} non-monotonic offsets at sample ${k}`);
    }
    if (Math.abs(g.totalHeight - g.totalHeightOfDom) > 1.5) strictViolations.push(`${r.browser} geometry total Δdom=${(g.totalHeight - g.totalHeightOfDom).toFixed(2)}px`);
    engineSummaries.push({ engine: r.browser, rows: g.total, headers: g.headers, totalHeight: Math.round(g.totalHeight), sampleOffsets: offsets.map((o) => Math.round(o)) });
  }

  const base = withGeo[0];
  for (const r of withGeo.slice(1)) {
    if (r.geometry.total !== base.geometry.total) strictViolations.push(`rowCount ${base.browser}=${base.geometry.total} ${r.browser}=${r.geometry.total}`);
    if (r.geometry.headers !== base.geometry.headers) strictViolations.push(`headerCount ${base.browser}=${base.geometry.headers} ${r.browser}=${r.geometry.headers}`);
    for (let k = 0; k < base.geometry.sample.length; k += 1) {
      const a = base.geometry.sample[k]; const b = r.geometry.sample[k];
      if (a.key !== b.key || a.kind !== b.kind || a.measured !== b.measured) {
        strictViolations.push(`sample[${k}] logical identity differs (${base.browser} ${a.key}/${a.kind}/${a.measured} vs ${r.browser} ${b.key}/${b.kind}/${b.measured})`);
      }
    }
    const rel = Math.abs(base.geometry.totalHeight - r.geometry.totalHeight) / Math.max(1, base.geometry.totalHeight);
    engineDiffs.push({ vs: r.browser, totalHeightRelDeltaPct: Number((rel * 100).toFixed(1)) });
  }

  return {
    comparable: true,
    engines: withGeo.map((r) => r.browser),
    logicalIdentitiesMatch: strictViolations.length === 0,
    strictViolations,
    acceptedEngineLayoutDiffs: engineDiffs,
    toleranceNote: 'Absolute offsets/total height diverge with real per-engine font metrics (>= sampled rows differ by engine-native line box heights). Logical identity, kind, measured flags, rowAtOffset/offsetOfRow self-consistency and monotonicity are enforced exactly (subpixel DOM tolerance 1.5px).',
    engineSummaries,
  };
}

const comparison = compareGeometry(all);

console.log(JSON.stringify({ engines: all.map((r) => r.browser || r.engine), comparison, results: all }, null, 2));

// --- write per-engine evidence ---
let anyFail = false;
for (const r of all) {
  const lines = [
    `P04-S4 cross-browser CB matrix — ${new Date().toISOString()}`,
    `Engine: ${r.browser || r.engine}${r.error ? ' ERROR: ' + r.error : ''}`,
    r.total != null ? `Result: ${r.passed}/${r.total} passed; consoleErrors=${(r.consoleErrors || []).length}` : 'Result: not-run',
    '',
    ...(r.results || []).map((x) => `${x.ok ? 'PASS' : 'FAIL'} ${x.id} ${x.name}${x.ok ? '' : ' :: ' + x.error}`),
    '',
    `W03 geometry: total=${r.geometry?.total} headers=${r.geometry?.headers} totalHeight=${r.geometry?.totalHeight?.toFixed(1)}px(dom ${r.geometry?.totalHeightOfDom})`,
  ];
  await writeFile(join(HERE, `result-${r.engine}.txt`), lines.join('\n') + '\n');
  await writeFile(join(HERE, `result-${r.engine}.json`), JSON.stringify(r, null, 2));
  if (r.error || r.total == null || r.passed !== r.total || (r.consoleErrors || []).length > 0) anyFail = true;
}
await writeFile(join(HERE, 'result-comparison.json'), JSON.stringify(comparison, null, 2));

process.exit(anyFail ? 1 : 0);
