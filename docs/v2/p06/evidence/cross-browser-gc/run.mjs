// P05-R1 Task 6 — cross-browser real-IndexedDB GC / recovery qualification runner.
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p06/evidence/cross-browser-gc/run.mjs
//
// Bundles entry.ts (esbuild, from the repo root) to a browser ESM fixture, serves it, then for
// EACH of Chromium / Firefox / WebKit opens a FRESH browser context (fresh origin storage) and runs
// every GC/recovery case against that browser's NATIVE IndexedDB. Writes result.json + result.txt.
//
// Playwright is resolved from the MAIN repo's node_modules (the worktree symlinks only the data-hub
// deps). Browsers are expected in the standard ms-playwright cache.
//
// Env:
//   SP5GC_BROWSERS   comma list of chromium,firefox,webkit (default: all three present)
//   SP5GC_CASES      comma list of case ids (default: all)
//   SP5GC_TIMEOUT    per-case timeout ms (default 120000)
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const MAIN_REPO = process.env.SP5GC_MAIN_REPO || '/home/navidrezadoost/Documents/Github/Smilodon';
// The worktree only links the data-hub package deps; esbuild + playwright live in the main repo.
const ESBUILD = process.env.SP5GC_ESBUILD || join(MAIN_REPO, 'node_modules/.bin/esbuild');
const TS_CONFIG = join(REPO, 'packages/data-hub/tsconfig.build.json');

const require = createRequire(join(MAIN_REPO, 'package.json'));
const playwright = require('playwright');

const TMP_ENTRY = join(REPO, `.sp5gc-entry-${process.pid}.ts`);
const ENTRY_BUNDLE = join(REPO, `.sp5gc-entry-${process.pid}.mjs`);

const TIMEOUT = Math.max(30000, Number(process.env.SP5GC_TIMEOUT || '120000') | 0);

function esbuild(input, output) {
  const r = spawnSync(
    ESBUILD,
    [input, '--bundle', '--format=esm', '--platform=browser', '--tsconfig=' + TS_CONFIG,
      `--outfile=${output}`, '--log-level=error'],
    { cwd: REPO, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error('esbuild failed:\n' + (r.stderr || r.stdout));
}

const errors = [];
const log = (m) => console.log(`[sp5gc-run] ${m}`);

async function runCase(context, base, caseId) {
  const started = Date.now();
  let page;
  try {
    page = await context.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${caseId}: ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`${caseId} pageerror: ${e.message}`));
    await page.goto(base);
    await page.waitForFunction(() => globalThis.__SP5GCBROWSE__ && globalThis.__SP5GCBROWSE__.ready === true, null, { timeout: 30000 });
    const hasLocks = await page.evaluate(() => globalThis.__SP5GCBROWSE__.hasWebLocks());
    const evalP = page.evaluate((id) => globalThis.__SP5GCBROWSE__.runOne(id), caseId);
    const timeoutP = new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${TIMEOUT}ms`)), TIMEOUT));
    const result = await Promise.race([evalP, timeoutP]);
    return { ok: true, hasLocks, result, wallMs: Date.now() - started };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e), wallMs: Date.now() - started };
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

// True two-page (cross-tab) race: page A seeds r1→r2 (r2 active) in a shared context (so page B
// shares the same origin storage), page B runs a reclaim under the Web Locks name, page A verifies
// the active view is intact. Both pages hold their own IndexedDB connection — real cross-tab.
async function runTwoPages(context, base) {
  const started = Date.now();
  const seed = `gcbrow-xt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    const pageA = await context.newPage();
    const waitReady = (p) =>
      p.waitForFunction(() => globalThis.__SP5GCBROWSE__ && globalThis.__SP5GCBROWSE__.ready === true, null, { timeout: 30000 });
    await pageA.goto(base);
    await waitReady(pageA);
    if (!(await pageA.evaluate(() => typeof globalThis.__SP5GCBROWSE__.xtSetup === 'function'))) {
      return { ok: false, error: 'xtSetup not exposed', wallMs: Date.now() - started };
    }
    const setup = await pageA.evaluate((s) => globalThis.__SP5GCBROWSE__.xtSetup(s), seed);
    // Open page B in the SAME context => shares origin storage (real cross-tab).
    const pageB = await context.newPage();
    await pageB.goto(base);
    await waitReady(pageB);
    // Race: B reclaims (own connection) while A verifies the active view (own connection).
    const reclaimP = pageB.evaluate((s) => globalThis.__SP5GCBROWSE__.xtReclaim(s), seed);
    const verify = await pageA.evaluate((s) => globalThis.__SP5GCBROWSE__.xtVerifyActive(s), seed);
    const rec = await Promise.race([
      reclaimP,
      new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout ${TIMEOUT}ms`)), TIMEOUT)),
    ]);
    const ok = setup.ok && verify.ok && rec.ok && rec.detail?.reclaimed <= 1 && rec.detail?.active === setup.detail?.r2;
    return {
      ok: true,
      hasLocks: rec.detail?.hasWebLocks,
      wallMs: Date.now() - started,
      result: {
        ok,
        detail: {
          setup: setup.detail,
          reclaim: rec.detail,
          verifyActiveIntact: verify.detail,
          twoDistinctConnections: true,
        },
      },
    };
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e), wallMs: Date.now() - started };
  }
}

let server, browser;
try {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  esbuild(TMP_ENTRY, ENTRY_BUNDLE);

  const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp5-gc-browse</title></head>
<body><script type="module" src="/entry.mjs"></script></body></html>`;

  server = http.createServer(async (req, res) => {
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

  const wantedBrowsers = (process.env.SP5GC_BROWSERS || 'chromium,firefox,webkit')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const wantedCases = (process.env.SP5GC_CASES || '').split(',').map((s) => s.trim()).filter(Boolean);

  const allCases = [
    'gc-active-preserved',
    'gc-resumable',
    'recover-staging',
    'pinned-reclaimed',
    'cross-tab-lock',
    'cross-tab-two-pages',
  ];
  const cases = wantedCases.length ? wantedCases : allCases;

  const results = {};
  for (const bname of wantedBrowsers) {
    let launched;
    try {
      const launchOpts =
        bname === 'chromium'
          ? { args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server'] }
          : bname === 'firefox'
            ? {
                // Force a direct connection: some environments inject an HTTP proxy that answers
                // localhost requests with NS_ERROR_NET_ERROR_RESPONSE.
                firefoxUserPrefs: {
                  'network.proxy.type': 0,
                  'network.proxy.no_proxies_on': '*',
                  'network.dns.disablePrefetch': true,
                },
              }
            : {};
      launched = await playwright[bname].launch(launchOpts);
    } catch (e) {
      log(`${bname}: LAUNCH FAILED: ${e.message}`);
      results[bname] = { browser: bname, launched: false, error: String(e.message ?? e), cases: {} };
      continue;
    }
    const version = launched.version();
    log(`${bname} ${version} launched`);
    const perBrowser = { browser: `${bname} ${version}`, launched: true, cases: {} };
    for (const caseId of cases) {
      // Fresh context per case => fresh origin storage => isolated DB.
      const context = await launched.newContext();
      let r;
      if (caseId === 'cross-tab-two-pages') {
        r = await runTwoPages(context, BASE);
      } else {
        r = await runCase(context, BASE, caseId);
      }
      await context.close();
      const ok = r.ok && r.result && r.result.ok;
      perBrowser.cases[caseId] = r.ok
        ? { ok: !!r.result.ok, hasLocks: r.hasLocks, wallMs: r.wallMs, detail: r.result.detail, ...(r.result.error ? { error: r.result.error } : {}) }
        : { ok: false, wallMs: r.wallMs, error: r.error };
      log(`${bname} ${caseId}: ${ok ? 'PASS' : 'FAIL'} (${r.wallMs}ms) locks=${r.ok ? r.hasLocks : '?'}`);
    }
    await launched.close();
    results[bname] = perBrowser;
  }

  const out = {
    generatedAt: new Date().toISOString(),
    node: process.version,
    isolation: 'one fresh browser context (fresh origin storage) per (browser, case)',
    timeoutMs: TIMEOUT,
    consoleErrors: errors,
    results,
  };
  await writeFile(join(HERE, 'result.json'), JSON.stringify(out, null, 2) + '\n');

  const lines = [
    `P05-R1 Task 6 — cross-browser real-IndexedDB GC/recovery — ${out.generatedAt}`,
    `Node ${out.node}; isolation: ${out.isolation}; timeout=${TIMEOUT}ms; consoleErrors=${errors.length}`,
    '',
  ];
  let anyFail = false;
  for (const [bname, br] of Object.entries(results)) {
    lines.push(`## ${bname} ${br.launched ? '' : '(LAUNCH FAILED)'}`);
    if (!br.launched) {
      lines.push(`  error: ${br.error}`);
      anyFail = true;
      continue;
    }
    lines.push(`  ${br.browser}`);
    for (const [cid, c] of Object.entries(br.cases)) {
      if (!c.ok) anyFail = true;
      lines.push(`  - ${cid}: ${c.ok ? 'PASS' : 'FAIL'} (${c.wallMs}ms)${c.hasLocks !== undefined ? ` webLocks=${c.hasLocks}` : ''}`);
      if (c.detail && Object.keys(c.detail).length) lines.push(`      detail: ${JSON.stringify(c.detail)}`);
      if (c.error) lines.push(`      error: ${c.error}`);
    }
    lines.push('');
  }
  await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
  console.log('\n' + lines.join('\n'));
  if (anyFail) process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
  await unlink(TMP_ENTRY).catch(() => {});
  await unlink(ENTRY_BUNDLE).catch(() => {});
}
