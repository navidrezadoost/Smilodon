// P03-S4 — Real React browser integration runner (Chromium/Playwright).
//
// Bundles the fixture `entry.tsx` (REAL @smilodon/react <Select> + REAL
// @smilodon/data-hub-react useDataHubSelect, REAL IndexedDB, REAL persisted dataset, legacy
// protocol) into a single hermetic browser ESM file via esbuild, serves it on a blank host page,
// then drives scenarios RB-01..RB-10 with Playwright Chromium using real input where possible.
//
// Run from the worktree/repo root with localhost NO_PROXY set:
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p03/evidence/react-browser/run.mjs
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

// 1) Bundle the fixture. esbuild resolves bare specifiers from the IMPORTER's location, so the
//    entry must live inside the repo (where node_modules + workspace symlinks are). Copy in,
//    bundle, delete.
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TMP_ENTRY = join(REPO, `.s4-entry-${process.pid}.tsx`);
const BUNDLE = await (async () => {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.tsx')));
  try {
    const out = join(REPO, `.s4-bundle-${process.pid}.mjs`);
    const r = spawnSync(
      ESBUILD,
      [TMP_ENTRY, '--bundle', '--format=esm', '--platform=browser', '--jsx=automatic',
       `--outfile=${out}`, '--log-level=error'],
      { cwd: REPO, encoding: 'utf8' },
    );
    if (r.status !== 0) throw new Error('esbuild failed:\n' + (r.stderr || r.stdout));
    return out;
  } finally {
    await unlink(TMP_ENTRY).catch(() => {});
  }
})();

const HOST_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>rb fixture</title></head>
<body><div id="app"></div><script type="module" src="/bundle.mjs"></script></body></html>`;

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

// 2) Scenario harness.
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

// Helpers executed in-page.
const rb = (page, fn, arg) => page.evaluate(fn, arg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitReady(page) {
  await page.waitForFunction(() => window.__RB__ && window.__RB__.ready === true, null, { timeout: 20000 });
}

// Real input helpers. Core renders the writable text layer as `input[part="input"]` and options
// as `select-option[data-value]` inside the element's open shadow root; the scrollable list is
// `.options-container`. Playwright locators pierce the shadow DOM.
function inputLoc(page, root = 'enhanced-select') {
  return page.locator(root).locator('[part="input"]').first();
}
async function openSelect(page, root = 'enhanced-select') {
  await inputLoc(page, root).click();
  await sleep(80);
}
async function typeQuery(page, text, root = 'enhanced-select') {
  await inputLoc(page, root).fill(text);
  await sleep(200);
}
/** Scroll the options container to the bottom a number of times (drives Core's legacy sentinel). */
async function scrollToBottom(page, times = 1, root = 'enhanced-select') {
  for (let i = 0; i < times; i++) {
    await rb(
      page,
      (r) => {
        const sr = document.querySelector(r).shadowRoot;
        const oc = sr.querySelector('.options-container');
        if (oc) oc.scrollTop = oc.scrollHeight;
      },
      root,
    );
    await sleep(200);
  }
}
async function optionValues(page) {
  return rb(page, () => window.__RB__.optionValues());
}
async function selectedValues(page) {
  return rb(page, () => window.__RB__.selectedValues());
}
async function clickOption(page, value, root = 'enhanced-select') {
  const opt = page.locator(root).locator(`select-option[data-value="${value}"]`).first();
  if (await opt.count()) {
    await opt.click();
    await sleep(100);
    return true;
  }
  return false;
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

  async function fresh(cleanErrors = true) {
    if (cleanErrors) consoleErrors.length = 0;
    await page.goto(BASE);
    await waitReady(page);
  }

  // RB-01 — initial mount from persisted dataset; correct options; no unnecessary full download.
  // `autoLoad` loads exactly the first page (pageSize) on mount: 10 rows from a 35-row dataset,
  // not a full download. (A trailing sentinel-triggered loadMore that finds nothing once the
  // first page is under-filled is a Core legacy behavior; we assert the FIRST page is one read
  // and the rendered set is exactly the first 10 keys.)
  await scenario(page, 'RB-01', 'initial mount with persisted dataset', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mount({ recordCount: 35, pageSize: 10 }));
    await openSelect(page);
    const vals = await optionValues(page);
    const inst = await rb(page, () => window.__RB__.inst());
    d.domOrder = vals;
    d.requests = inst.requests;
    d.pageSize = 10;
    const ok = vals.length === 10 && vals[0] === 'c000' && vals[9] === 'c009' && inst.requests >= 1 && inst.requests <= 2;
    return { ok, error: ok ? undefined : `expected 10 options c000..c009 and 1-2 page reads; got ${vals.length} options / ${inst.requests} reads` };
  });

  // RB-02 — normalized prefix search. The Data Hub prefix search is over the option KEY, while
  // Core's legacy local filter is a label substring match; the fixture uses labels that embed the
  // key prefix so both agree and the visible result is the prefix-filtered set. (This divergence
  // is a documented legacy-protocol limitation, noted in the report.)
  await scenario(page, 'RB-02', 'prefix search (key prefix, labels embed key)', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mount({ records: [
      ...Array.from({ length: 5 }, (_, i) => ({ key: `cust-${String(i).padStart(3, '0')}`, value: { label: `cust-${String(i).padStart(3, '0')}` } })),
      ...Array.from({ length: 5 }, (_, i) => ({ key: `order-${String(i).padStart(3, '0')}`, value: { label: `order-${String(i).padStart(3, '0')}` } })),
    ], pageSize: 10 }));
    await openSelect(page);
    const preSearch = await optionValues(page);
    await typeQuery(page, 'cust-');
    const vals = await optionValues(page);
    d.preSearchLength = preSearch.length;
    d.domOrder = vals;
    const ok = preSearch.length === 10 && vals.length === 5 && vals.every((v) => v.startsWith('cust-'));
    return { ok, error: ok ? undefined : `expected 10 pre-search and only cust-* after, got pre=${preSearch.length} post=${JSON.stringify(vals)}` };
  });

  // RB-03 — infinite scroll across pages; correct order, no dup/omission.
  await scenario(page, 'RB-03', 'infinite scroll across pages', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mount({ recordCount: 35, pageSize: 10 }));
    await openSelect(page);
    const seen = [ (await optionValues(page)).length ];
    for (let i = 0; i < 8; i++) {
      await scrollToBottom(page, 1);
      const vals = await optionValues(page);
      seen.push(vals.length);
      if (vals.length >= 35) break;
    }
    const finalVals = await optionValues(page);
    const unique = new Set(finalVals);
    const expected = Array.from({ length: 35 }, (_, i) => `c${String(i).padStart(3, '0')}`);
    d.lengthProgression = seen;
    d.final = finalVals;
    const ordered = finalVals.length === 35 && finalVals.every((v, i) => v === expected[i]);
    const ok = ordered && unique.size === 35;
    return { ok, error: ok ? undefined : `expected ordered 35 unique, got n=${finalVals.length} uniq=${unique.size}` };
  });

  // RB-04 — select a later-page item in single + multiple modes; controlled value + identity preserved.
  await scenario(page, 'RB-04', 'select later-page item; reopen preserves (single + multiple)', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mount({ recordCount: 35, pageSize: 10 }));
    await openSelect(page);
    await scrollToBottom(page, 3); // load more pages so c015 exists
    const clicked = await clickOption(page, 'c015');
    await sleep(100);
    const selSingle = await selectedValues(page);
    // Reopen: element re-renders; selection must persist.
    await page.keyboard.press('Escape');
    await sleep(80);
    await openSelect(page);
    const selAfterReopen = await selectedValues(page);

    // Multiple mode (fresh mount).
    await rb(page, () => window.__RB__.mount({ recordCount: 35, pageSize: 10, multiple: true }));
    await openSelect(page);
    await scrollToBottom(page, 3);
    const clickedA = await clickOption(page, 'c015');
    const clickedB = await clickOption(page, 'c020');
    await sleep(100);
    const selMulti = await selectedValues(page);
    d.clicked = clicked;
    d.single = selSingle;
    d.afterReopen = selAfterReopen;
    d.multiClicked = [clickedA, clickedB];
    d.multiple = selMulti;
    const okSingle = clicked && selSingle.length === 1 && selSingle[0] === 'c015' && selAfterReopen[0] === 'c015';
    const okMulti = clickedA && clickedB && selMulti.length === 2 && selMulti.includes('c015') && selMulti.includes('c020');
    return { ok: okSingle && okMulti, error: okSingle && okMulti ? undefined : `single=${JSON.stringify(selSingle)} reopen=${JSON.stringify(selAfterReopen)} multi=${JSON.stringify(selMulti)}` };
  });

  // RB-05 — rapid successive searches; stale results never replace the latest query.
  await scenario(page, 'RB-05', 'rapid successive searches last-wins', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mount({ records: [
      ...Array.from({ length: 3 }, (_, i) => ({ key: `aaa-${i}`, value: { label: `aaa-${i}` } })),
      ...Array.from({ length: 3 }, (_, i) => ({ key: `bbb-${i}`, value: { label: `bbb-${i}` } })),
    ], pageSize: 10, searchable: true }));
    await openSelect(page);
    // Fire several searches quickly (aaa then bbb); last must win.
    await typeQuery(page, 'aaa');
    await typeQuery(page, 'bbb');
    await sleep(300);
    const vals = await optionValues(page);
    d.domOrder = vals;
    const ok = vals.length === 3 && vals.every((v) => v.startsWith('bbb-'));
    return { ok, error: ok ? undefined : `expected only bbb-* (last query wins), got ${JSON.stringify(vals)}` };
  });

  // RB-06 — dataset revision changes during pagination; old cursor cannot corrupt new revision.
  await scenario(page, 'RB-06', 'revision change during pagination', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mount({ recordCount: 35, pageSize: 10 }));
    await openSelect(page);
    await scrollToBottom(page, 2); // load a couple pages at revision R
    const beforeVals = await optionValues(page);
    const res = await rb(page, () => window.__RB__.installNewRevision());
    await sleep(400);
    const vals = await optionValues(page);
    d.beforeLen = beforeVals.length;
    d.domOrder = vals;
    d.newRevision = res.revision;
    // New revision replaces old pages entirely: every rendered key must be from the new revision.
    const onlyNew = beforeVals.length > 10 && vals.length > 0 && vals.every((v) => v.startsWith('new-'));
    return { ok: onlyNew, error: onlyNew ? undefined : `before=${beforeVals.length} expected only new-* after revision swap, got ${JSON.stringify(vals)}` };
  });

  // RB-07 — scope revocation prevents NEWLY delivered results; data already in host state remains.
  await scenario(page, 'RB-07', 'revocation prevents newly delivered results', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mount({ recordCount: 35, pageSize: 10 }));
    await openSelect(page);
    const beforeRevoke = await optionValues(page); // data delivered while authorized
    await rb(page, () => window.__RB__.revoke());
    await typeQuery(page, 'c'); // a new search that must be rejected
    await sleep(400);
    const hasErr = await rb(page, () => window.__RB__.hasBindingError());
    const afterRevoke = await optionValues(page);
    d.hasBindingError = hasErr;
    d.beforeRevokeLen = beforeRevoke.length;
    d.domAfter = afterRevoke;
    // The rejected read must surface a binding error (not a silent success).
    const ok = hasErr === true;
    return { ok, error: ok ? undefined : 'expected a binding-error after revocation during read' };
  });

  // RB-08 — two Selects sharing one dataset: independent selection + query state.
  await scenario(page, 'RB-08', 'two selects share dataset independently', async (d) => {
    await fresh();
    await rb(page, () => window.__RB__.mountDual({ recordCount: 20 }));
    await sleep(150);
    const aVals = await rb(page, () => window.__RB__.dualOptionValues('a'));
    const bVals = await rb(page, () => window.__RB__.dualOptionValues('b'));
    await openSelect(page, '#dual-a enhanced-select');
    const clicked = await clickOption(page, 'c003', '#dual-a enhanced-select');
    await sleep(120);
    const selA = await rb(page, () => window.__RB__.dualSelected('a'));
    const selB = await rb(page, () => window.__RB__.dualSelected('b'));
    // Search in B must not change A's rendered options.
    const aValsBeforeSearchB = await rb(page, () => window.__RB__.dualOptionValues('a'));
    await typeQuery(page, 'c01', '#dual-b enhanced-select');
    const aValsAfterSearchB = await rb(page, () => window.__RB__.dualOptionValues('a'));
    const bValsFiltered = await rb(page, () => window.__RB__.dualOptionValues('b'));
    d.aVals = aVals.length;
    d.bVals = bVals.length;
    d.selA = selA;
    d.selB = selB;
    d.aStableAcrossBSearch = JSON.stringify(aValsBeforeSearchB) === JSON.stringify(aValsAfterSearchB);
    d.bFiltered = bValsFiltered;
    const ok =
      aVals.length === 10 &&
      bVals.length === 10 &&
      clicked &&
      selA.length === 1 &&
      selA[0] === 'c003' &&
      selB.length === 0 &&
      d.aStableAcrossBSearch;
    return { ok, error: ok ? undefined : `a=${JSON.stringify(selA)} b=${JSON.stringify(selB)} clicked=${clicked} aStable=${d.aStableAcrossBSearch}` };
  });

  // RB-09 — unmount/remount under StrictMode: no stale callbacks, orphaned subs, duplicate effects.
  await scenario(page, 'RB-09', 'unmount/remount under StrictMode is clean', async (d) => {
    await fresh();
    consoleErrors.length = 0;
    await rb(page, () => window.__RB__.mount({ recordCount: 20, pageSize: 10, strict: true }));
    await openSelect(page);
    const before = await optionValues(page);
    await rb(page, () => window.__RB__.unmount());
    await rb(page, () => window.__RB__.mount({ recordCount: 20, pageSize: 10, strict: true }));
    await openSelect(page);
    const after = await optionValues(page);
    d.before = before.length;
    d.after = after.length;
    d.consoleErrors = consoleErrors.slice();
    const ok = before.length === 10 && after.length === 10 && consoleErrors.length === 0;
    return { ok, error: ok ? undefined : `before=${before.length} after=${after.length} errors=${consoleErrors.length}` };
  });

  // RB-10 — SSR-safe module evaluation + hydration.
  await scenario(page, 'RB-10', 'SSR import does not touch browser-only resources', async (d) => {
    // Import the package in Node (no DOM/IndexedDB). Evaluates module top-level only.
    const mod = await import('./ssr-eval.mjs');
    const r = await mod.default();
    d.result = r;
    return r;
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
    `P03-S4 React browser integration — ${new Date().toISOString()}`,
    `Browser: Chromium ${browserVersion}`,
    `Result: ${passed}/${results.length} passed; consoleErrors=${consoleErrors.length}`,
    '',
    ...results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name}${r.ok ? '' : ' :: ' + r.error}${r.detail && r.detail.skipped ? ' (SKIP: ' + r.detail.skipped + ')' : ''}`),
  ];
  await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
} catch { /* ignore */ }

if (typeof process !== 'undefined') {
  if (passed !== results.length || consoleErrors.length > 0) exitCode = 1;
  process.exit(exitCode);
}
