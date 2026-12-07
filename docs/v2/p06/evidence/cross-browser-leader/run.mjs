// P06-S2 — cross-browser real-IndexedDB leader-failover / frozen-tab-recovery qualification runner.
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p06/evidence/cross-browser-leader/run.mjs
//
// Bundles entry.ts (esbuild, from the repo root) to a browser ESM fixture, serves it, then for EACH
// of Chromium / Firefox / WebKit opens a FRESH browser context (fresh origin storage) and drives
// TWO real tabs sharing that origin (real Web Locks + BroadcastChannel + IndexedDB). Writes
// result.json + result.txt next to this file.
//
// Playwright/esbuild are resolved from the MAIN repo's node_modules (the worktree links only the
// data-hub deps). Browsers are expected in the standard ms-playwright cache / container image.
//
// Env:
//   SP6LD_BROWSERS   comma list of chromium,firefox,webkit (default: all three)
//   SP6LD_TIMEOUT    per-case timeout ms (default 120000)
//   SP6LD_MAIN_REPO  path to the main repo (default: the canonical checkout)
import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const MAIN_REPO = process.env.SP6LD_MAIN_REPO || '/home/navidrezadoost/Documents/Github/Smilodon';
const ESBUILD = process.env.SP6LD_ESBUILD || join(MAIN_REPO, 'node_modules/.bin/esbuild');
const TS_CONFIG = join(REPO, 'packages/data-hub/tsconfig.build.json');

const require = createRequire(join(MAIN_REPO, 'package.json'));
const playwright = require('playwright');

const TMP_ENTRY = join(REPO, `.sp6ld-entry-${process.pid}.ts`);
const ENTRY_BUNDLE = join(REPO, `.sp6ld-entry-${process.pid}.mjs`);
const TIMEOUT = Math.max(30000, Number(process.env.SP6LD_TIMEOUT || '120000') | 0);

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
const log = (m) => console.log(`[sp6ld-run] ${m}`);

async function openReady(context, base) {
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(base);
  await page.waitForFunction(
    () => globalThis.__SP6LD__ && globalThis.__SP6LD__.ready === true,
    null,
    { timeout: 30000 },
  );
  return page;
}

const withTimeout = (p, label) =>
  Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timeout ${TIMEOUT}ms`)), TIMEOUT)),
  ]);

// ---- each case builds its own fresh two-tab scenario ---------------------

async function runCase(context, base, caseId) {
  const started = Date.now();
  const seed = `s-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    switch (caseId) {
      case 'leader-acquire': {
        const a = await openReady(context, base);
        await a.evaluate((s) => globalThis.__SP6LD__.seed(s), seed);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6LD__.leaderAcquire(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'leader-contended': {
        const a = await openReady(context, base);
        await a.evaluate((s) => globalThis.__SP6LD__.seed(s), seed);
        // A acquires and HOLDS the Web Lock marker by keeping an outstanding leadership section
        // open via a manual navigator.locks.request on the same name.
        await a.evaluate(
          (s) => {
            const IDENTITY = `tenant-a\u2506customers`;
            const nav = navigator;
            // Start an exclusive lock and keep it held until page close.
            globalThis.__HOLD__ = new Promise((res) => {
              nav.locks.request(`sm:leader:${IDENTITY}`, { mode: 'exclusive' }, () => {
                res(true);
                return new Promise((r) => (globalThis.__RELEASE__ = r));
              });
            });
            return globalThis.__HOLD__;
          },
          seed,
        );
        const b = await openReady(context, base);
        const r = await withTimeout(b.evaluate((s) => globalThis.__SP6LD__.leaderContended(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'stale-leader-fenced': {
        const a = await openReady(context, base);
        await a.evaluate((s) => globalThis.__SP6LD__.seed(s), seed);
        const hold = await a.evaluate((s) => globalThis.__SP6LD__.acquireAndHold(s), seed);
        if (!hold.ok) return { ok: true, result: { ok: false, error: 'A failed to acquire', detail: hold.detail }, wallMs: Date.now() - started };
        // B (second tab) takes over and runs GC — bumps the epoch.
        const b = await openReady(context, base);
        const gc = await withTimeout(b.evaluate((s) => globalThis.__SP6LD__.takeoverAndGc(s), seed), caseId);
        // A (still believes it leads) attempts a leader-only action → must be fenced.
        const fenced = await a.evaluate(() => globalThis.__SP6LD__.aAttemptsAction());
        const ok = !!gc.ok && !!fenced.ok;
        return {
          ok: true,
          hasLocks: gc.detail?.hasWebLocks,
          result: { ok, detail: { takeoverGc: gc.detail, aAttemptsAction: fenced.detail, aFenced: fenced.ok } },
          wallMs: Date.now() - started,
        };
      }
      case 'frozen-tab-recovery': {
        const a = await openReady(context, base);
        await a.evaluate((s) => globalThis.__SP6LD__.seed(s), seed);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6LD__.frozenFlow(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      default:
        return { ok: false, error: `unknown case ${caseId}`, wallMs: Date.now() - started };
    }
  } catch (e) {
    return { ok: false, error: String(e?.message ?? e), wallMs: Date.now() - started };
  }
}

let server, browser;
try {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  esbuild(TMP_ENTRY, ENTRY_BUNDLE);

  const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp6ld</title></head>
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

  const wantedBrowsers = (process.env.SP6LD_BROWSERS || 'chromium,firefox,webkit')
    .split(',').map((s) => s.trim()).filter(Boolean);

  const allCases = ['leader-acquire', 'leader-contended', 'stale-leader-fenced', 'frozen-tab-recovery'];

  const results = {};
  for (const bname of wantedBrowsers) {
    let launched;
    try {
      const launchOpts =
        bname === 'chromium'
          ? { args: ['--no-sandbox', '--disable-dev-shm-usage', '--no-proxy-server'] }
          : bname === 'firefox'
            ? {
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
    for (const caseId of allCases) {
      const context = await launched.newContext();
      const r = await runCase(context, BASE, caseId);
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
    isolation: 'one fresh browser context (fresh origin storage) per (browser, case); two real tabs/context',
    timeoutMs: TIMEOUT,
    consoleErrors: errors,
    results,
  };
  const total = Object.values(results).reduce(
    (n, b) => n + Object.values(b.cases).filter((c) => c.ok).length,
    0,
  );
  const ran = Object.values(results).reduce((n, b) => n + Object.keys(b.cases).length, 0);
  out.summary = { pass: total, total: ran };

  await writeFile(join(HERE, 'result.json'), JSON.stringify(out, null, 2));
  const lines = [
    `P06-S2 leader failover cross-browser qualification`,
    `generated: ${out.generatedAt}`,
    `node: ${out.node}`,
    `isolation: ${out.isolation}`,
    `consoleErrors: ${errors.length}`,
    `SUMMARY: ${total}/${ran} PASS`,
    '',
  ];
  for (const [b, br] of Object.entries(results)) {
    lines.push(`== ${br.browser} ==`);
    if (!br.launched) {
      lines.push(`  LAUNCH FAILED: ${br.error}`);
      continue;
    }
    for (const [cid, c] of Object.entries(br.cases)) {
      lines.push(`  ${cid}: ${c.ok ? 'PASS' : 'FAIL'} (${c.wallMs}ms) locks=${c.hasLocks ?? '?'}`);
      if (!c.ok) lines.push(`    ${c.error ?? JSON.stringify(c.detail)}`);
    }
    lines.push('');
  }
  await writeFile(join(HERE, 'result.txt'), lines.join('\n'));
  log(`SUMMARY: ${total}/${ran} PASS`);
  if (errors.length) log(`consoleErrors: ${errors.length}`);
  process.exitCode = total === ran && ran > 0 ? 0 : 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
}
