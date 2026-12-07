// P06-S3 — cross-browser real-IndexedDB qualification runner for the POST-PUBLICATION →
// LEADER-GATED GC lifecycle (the S4 integration end-to-end in a real browser).
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p06/evidence/cross-browser-pub-gc/run.mjs
//
// Bundles entry.ts (esbuild, from the repo root) to a browser ESM fixture, serves it, then for EACH
// of Chromium / Firefox / WebKit opens a FRESH browser context (fresh origin storage) and drives
// real tabs sharing that origin (real Web Locks + BroadcastChannel + IndexedDB). Only the network
// strategy is a stub: it performs a REAL local SnapshotInstaller.install (a genuine full-snapshot
// publish) and reports `committed`, so GC runs through the real publication boundary.
// Writes result.json + result.txt next to this file.
//
// Playwright/esbuild are resolved from the MAIN repo's node_modules (the worktree links only the
// data-hub deps). Browsers are expected in the standard ms-playwright cache / container image.
//
// Env:
//   SP6LD_BROWSERS   comma list of chromium,firefox,webkit (default: all three)
//   SP6LD_TIMEOUT    per-case timeout ms (default 120000)
//   SP6LD_MAIN_REPO  path to the main repo (default: the canonical checkout)
//
// NOTE ON SUSPENSION MECHANISM (see report §6 / S6): the "handoff" case represents authority loss by
// having tab B bump the epoch (take over leadership) while tab A's coordinator object remains in a
// still-open page; A is then fenced and FAILS its next leader-only action. This models descheduling /
// authority loss, NOT a literal frozen JavaScript event loop — a truly frozen tab would have its
// Web Lock released by the UA heuristic (WebKit) and is not reproducible in-process from here. See
// webkit-container.md and the report for the exact limitations.
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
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

const TMP_ENTRY = join(REPO, `.sp6s3-entry-${process.pid}.ts`);
const ENTRY_BUNDLE = join(REPO, `.sp6s3-entry-${process.pid}.mjs`);
const TIMEOUT = Math.max(30000, Number(process.env.SP6LD_TIMEOUT || '120000') | 0);

const IDENTITY = `tenant-a\u2506customers`;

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
const log = (m) => console.log(`[sp6s3-run] ${m}`);

async function openReady(context, base) {
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(base);
  await page.waitForFunction(
    () => globalThis.__SP6S3__ && globalThis.__SP6S3__.ready === true,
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

// Keep tab A's sm:leader Web Lock held for the lifetime of the page (follower-contention case).
async function holdLeaderLock(page) {
  return page.evaluate((IDENTITY) => {
    const nav = navigator;
    globalThis.__HOLD__ = new Promise((res) => {
      nav.locks.request(`sm:leader:${IDENTITY}`, { mode: 'exclusive' }, () => {
        res(true);
        return new Promise((r) => (globalThis.__RELEASE__ = r));
      });
    });
    return globalThis.__HOLD__;
  }, IDENTITY);
}

// ---- each case builds its own fresh scenario ----------------------------

async function runCase(context, base, caseId) {
  const started = Date.now();
  const seed = `s-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    switch (caseId) {
      case 'pub-then-gc': {
        const a = await openReady(context, base);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6S3__.publishAndGcAsLeader(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'follower-no-gc': {
        // A holds leadership (real Web Lock), then B commits + runs post-publish GC → not-leader.
        const a = await openReady(context, base);
        await a.evaluate((s) => globalThis.__SP6S3__.seed(s), seed);
        await holdLeaderLock(a);
        const b = await openReady(context, base);
        const r = await withTimeout(b.evaluate((s) => globalThis.__SP6S3__.publishAsFollower(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'handoff-pub-gc': {
        // A acquires and holds leadership; B takes over (epoch bump) and its publication GC reclaims.
        const a = await openReady(context, base);
        await a.evaluate((s) => globalThis.__SP6S3__.seed(s), seed);
        const hold = await a.evaluate((s) => globalThis.__SP6S3__.acquireHeld(s), seed);
        if (!hold.ok) return { ok: true, result: { ok: false, error: 'A failed to acquire', detail: hold.detail }, wallMs: Date.now() - started };
        const b = await openReady(context, base);
        const gc = await withTimeout(b.evaluate((s) => globalThis.__SP6S3__.takeoverPublishGc(s), seed), caseId);
        const fenced = await a.evaluate(() => globalThis.__SP6S3__.confirmFenced());
        const ok = !!gc.ok && !!fenced.ok;
        return {
          ok: true,
          hasLocks: gc.detail?.hasWebLocks,
          result: { ok, detail: { takeoverPublishGc: gc.detail, aFenced: fenced.detail, aFencedOk: fenced.ok } },
          wallMs: Date.now() - started,
        };
      }
      case 'burst-coalesce': {
        const a = await openReady(context, base);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6S3__.burstCoalesce(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'follower-released-lock-no-acquire': {
        const a = await openReady(context, base);
        const r = await withTimeout(
          a.evaluate((s) => globalThis.__SP6S3__.followerReleasedLockNoAcquire(s), seed),
          caseId,
        );
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'disposal-cancellation': {
        const a = await openReady(context, base);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6S3__.disposalCancellation(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'boundary-authorization': {
        const a = await openReady(context, base);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6S3__.boundaryAuthorization(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'pinned-read-race': {
        const a = await openReady(context, base);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6S3__.pinnedReadRace(s), seed), caseId);
        return { ok: true, hasLocks: r.detail?.hasWebLocks, result: r, wallMs: Date.now() - started };
      }
      case 'gc-outcome-visible': {
        const a = await openReady(context, base);
        const r = await withTimeout(a.evaluate((s) => globalThis.__SP6S3__.gcOutcomeVisible(s), seed), caseId);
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

  const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp6s3</title></head>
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

  const allCases = [
    'pub-then-gc',
    'follower-no-gc',
    'handoff-pub-gc',
    'burst-coalesce',
    'follower-released-lock-no-acquire',
    'disposal-cancellation',
    'boundary-authorization',
    'pinned-read-race',
    'gc-outcome-visible',
  ];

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
    isolation: 'one fresh browser context (fresh origin storage) per (browser, case); real tabs sharing one origin',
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
    `P06-S3 post-publication leader-gated GC cross-browser qualification`,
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
      else lines.push(`    ${JSON.stringify(c.detail)}`);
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
  await unlink(TMP_ENTRY).catch(() => {});
  await unlink(ENTRY_BUNDLE).catch(() => {});
}
