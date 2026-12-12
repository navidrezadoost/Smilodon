#!/usr/bin/env node
/**
 * SM-200-SPARSE-PROJECTION-01 §3/§14 — Native IndexedDB browser reproduction + acceptance.
 *
 * Drives a REAL Chromium (Playwright) against REAL browser IndexedDB, with NO React, NO Core sparse
 * viewport controller, and NO ERP code — only `@smilodon/data-hub`. It installs a flat, deterministic
 * dataset and asks `DataHubSparseProvider.getRows()` for the first/middle/final windows. This is the
 * exact consumer pattern from the issue: snapshot install + openQuery succeed, the FIRST getRows()
 * must materialize the projection.
 *
 * Two modes, each producing its own honest verdict:
 *   --mode published   Resolve the ACTUAL published `@smilodon/data-hub@1.0.0` archive (integrity
 *                      verified) and expect the FIRST getRows() to throw
 *                      `RangeError: Maximum call stack size exceeded` at the acceptance sizes.
 *   --mode candidate   Resolve the LOCAL build (`packages/data-hub/dist`) and expect every window to
 *                      return exact business keys at 100k AND 250k (the acceptance sizes).
 *
 * The dataset size(s) default to 100000 and 250000 (historical positive control + target). Pass
 * `--sizes 5000,100000` to override. Exit non-zero when a mode's expectations are not met.
 *
 * Usage:
 *   node qualification/sm200-published-projection/run-large-projection.mjs --mode candidate
 *   node qualification/sm200-published-projection/run-large-projection.mjs --mode published
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=... node .../run-large-projection.mjs --mode candidate
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..'); // .../packages/data-hub/qualification/x -> repo root
const DH = resolve(REPO, 'packages', 'data-hub');
const EVIDENCE = resolve(HERE, 'evidence');

const EXPECTED_NAME = '@smilodon/data-hub';
const EXPECTED_VERSION = '1.0.0';
const EXPECTED_INTEGRITY =
  'sha512-iZR6XPAZjsMGhseQL1V9QtfLX5P/l6yGMmNLtYwVJ5HYHW5OMCuFADj7P9b6F3Ift+bMqy/PWVYlsBKNmLr9Tg==';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const MODE = opt('--mode', 'candidate');
if (MODE !== 'candidate' && MODE !== 'published') {
  console.error(`--mode must be candidate|published (got ${MODE})`);
  process.exit(2);
}
const SIZES = (opt('--sizes', '100000,250000'))
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);
if (SIZES.length === 0) {
  console.error('no valid --sizes');
  process.exit(2);
}

function sha512b64(buf) {
  return 'sha512-' + createHash('sha512').update(buf).digest('base64');
}

/**
 * Run npm reliably regardless of PATH: resolve the npm-cli.js next to the running node binary and
 * invoke it with the SAME node executable. This avoids `spawnSync npm ENOENT` when the child env has
 * no PATH (or npm is a symlinked shell script). Falls back to plain `npm` if the CLI file is absent.
 */
const NPM_CLI = join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
function npm(args, opts = {}) {
  if (existsSync(NPM_CLI)) {
    return execFileSync(process.execPath, [NPM_CLI, ...args], opts);
  }
  return execFileSync('npm', args, opts);
}

async function packOrResolvePackage(tmp) {
  const packDir = join(tmp, 'pack');
  mkdirSync(packDir, { recursive: true });
  if (MODE === 'published') {
    const out = npm(['pack', `${EXPECTED_NAME}@${EXPECTED_VERSION}`, '--pack-destination', packDir], {
      cwd: tmp,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const tgz = join(packDir, out.trim().split('\n').pop());
    const buf = readFileSync(tgz);
    const integrity = sha512b64(buf);
    if (integrity !== EXPECTED_INTEGRITY) {
      throw new Error(`archive integrity mismatch: got ${integrity}, expected ${EXPECTED_INTEGRITY}`);
    }
    return { tgz, identity: { name: EXPECTED_NAME, version: EXPECTED_VERSION, integrity }, source: 'published-npm-archive' };
  }
  // Candidate: build + pack THIS worktree's data-hub.
  npm(['run', 'build'], { cwd: DH, stdio: ['ignore', 'inherit', 'inherit'] });
  const out = npm(['pack', '--pack-destination', packDir], {
    cwd: DH,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const tgz = join(packDir, out.trim().split('\n').pop());
  const pkg = JSON.parse(readFileSync(join(DH, 'package.json'), 'utf8'));
  const buf = readFileSync(tgz);
  return {
    tgz,
    identity: { name: pkg.name, version: pkg.version, integrity: sha512b64(buf) },
    source: 'local-build',
  };
}

const MIME = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.json': 'application/json',
  '.map': 'application/json',
};
function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent((req.url || '/').split('?')[0]);
      if (p === '/' || p === '') p = '/index.html';
      const file = join(rootDir, p);
      if (!file.startsWith(rootDir) || !existsSync(file)) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      const body = readFileSync(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file)] || 'application/octet-stream',
        'content-length': String(body.length),
        'cache-control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (e) {
      res.statusCode = 500;
      res.end(String(e));
    }
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port })));
}

async function driveChromium(distDir, sizes) {
  const { server, port } = await startStaticServer(distDir);
  const { createRequire } = await import('node:module');
  const requireFromRepo = createRequire(join(REPO, 'noop.js'));
  const { chromium } = requireFromRepo('playwright');
  const exe = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  let browser;
  try {
    browser = await chromium.launch(exe ? { executablePath: exe } : {});
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    // Console capture helps separate stage failures.
    const consoleLines = [];
    page.on('console', (m) => consoleLines.push(m.text()));
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 60_000 });
    await page.evaluate(`window.__SM200_RUN__(${JSON.stringify(sizes)})`);
    await page.waitForFunction('window.__SM200__ !== undefined', null, { timeout: 30 * 60 * 1000 });
    const result = await page.evaluate('window.__SM200__');
    result.pageErrors = pageErrors;
    result.consoleLines = consoleLines;
    result.engine = await page.evaluate('navigator.userAgent');
    return result;
  } finally {
    try {
      if (browser) await browser.close();
    } finally {
      await new Promise((r) => server.close(r));
    }
  }
}

// The in-page driver. Kept verbatim so it is written into the consumer and bundled by Vite.
const HOST_SOURCE = String.raw`
import { AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION, DataHubSparseProvider } from '@smilodon/data-hub';

const CHUNK = 250;
const WINDOW = 24;

function keyOf(i) { return 'k' + String(i).padStart(7, '0'); }
function makeRecords(n) {
  const out = new Array(n);
  for (let i = 0; i < n; i += 1) out[i] = { key: keyOf(i), value: { n: i, label: 'Label ' + i } };
  return out;
}
function chunksOf(records, per) {
  const chunks = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) chunks.push({ index: idx, records: records.slice(i, i + per) });
  return chunks;
}
function ms(t) { return Math.round((performance.now() - t) * 100) / 100; }

async function runOne(n) {
  const ref = { datasetKey: 'items_' + n, scopeIdentity: 'sm200' };
  const dbName = 'sm200_' + n + '_' + Math.random().toString(36).slice(2);
  const store = new IdbStore({ databaseName: dbName, schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);
  const stage = { n };
  try {
    let t = performance.now();
    const records = makeRecords(n);
    const res = await hub.installSnapshot(ref, chunksOf(records, CHUNK));
    stage.installMs = ms(t);
    stage.revision = res.datasetRevision;

    const provider = new DataHubSparseProvider({ hub, ref });
    t = performance.now();
    // A non-empty query forces a real projection build (not the cheap ungrouped count path).
    const snap = await provider.openQuery({ query: 'all' });
    stage.openQueryMs = ms(t);
    stage.totalRows = snap.totalRows;
    stage.totalOptions = snap.totalOptions;

    // FIRST getRows(): the reported failure point on published 1.0.0.
    t = performance.now();
    const first = await provider.getRows(snap.id, { offset: 0, limit: WINDOW });
    stage.firstRowsMs = ms(t);
    stage.firstKeys = first.rows.map((r) => r.optionKey);
    stage.firstKindAll = first.rows.every((r) => r.kind === 'option');

    // Middle + final windows.
    const mid = Math.floor(n / 2);
    const midWin = await provider.getRows(snap.id, { offset: mid, limit: WINDOW });
    stage.midKeys = midWin.rows.map((r) => r.optionKey);
    const finalStart = n - WINDOW;
    const finalWin = await provider.getRows(snap.id, { offset: finalStart, limit: WINDOW });
    stage.finalKeys = finalWin.rows.map((r) => r.optionKey);
    stage.finalLen = finalWin.rows.length;

    // Exact expectations.
    const expectedRange = (start, count) => Array.from({ length: count }, (_, i) => keyOf(start + i));
    stage.okFirst = JSON.stringify(stage.firstKeys) === JSON.stringify(expectedRange(0, WINDOW));
    stage.okMid = JSON.stringify(stage.midKeys) === JSON.stringify(expectedRange(mid, WINDOW));
    stage.okFinal = stage.finalLen === WINDOW &&
      JSON.stringify(stage.finalKeys) === JSON.stringify(expectedRange(finalStart, WINDOW));

    // Cleanup: release the snapshot + close the DB (native IDB).
    provider.release(snap.id);
    stage.ok = stage.okFirst && stage.okMid && stage.okFinal && stage.totalRows === n;
    stage.error = null;
  } catch (e) {
    stage.ok = false;
    stage.error = { name: e && e.name, message: e && e.message ? String(e.message) : String(e),
      stack: e && e.stack ? String(e.stack).split('\n').slice(0, 8).join('\n') : null };
  } finally {
    try { await store.close(); } catch (e) { /* ignore */ }
    // Best-effort DB deletion via a fresh factory (native IndexedDB deleteDatabase).
    try {
      await new Promise((res) => {
        const req = indexedDB.deleteDatabase(dbName);
        req.onsuccess = req.onerror = req.onblocked = () => res();
      });
    } catch (e) { /* ignore */ }
    stage.cleanedUp = true;
  }
  return stage;
}

window.__SM200_RUN__ = async (sizes) => {
  const out = { mode: null, sizes, stages: [], errors: [] };
  try {
    for (const n of sizes) {
      const s = await runOne(n);
      out.stages.push(s);
    }
  } catch (e) {
    out.errors.push(String(e && e.stack ? e.stack : e));
  }
  window.__SM200__ = out;
};
`;

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), `sm200-${MODE}-`));
  try {
    console.log(`[sm200] mode=${MODE} sizes=${SIZES.join(',')} — resolving package…`);
    const pkg = await packOrResolvePackage(tmp);
    console.log(`[sm200] package: ${pkg.identity.name}@${pkg.identity.version} (${pkg.source})`);

    const consumer = join(tmp, 'consumer');
    mkdirSync(join(consumer, 'src'), { recursive: true });
    writeFileSync(
      join(consumer, 'package.json'),
      JSON.stringify({ name: 'sm200-consumer', private: true, version: '0.0.0', type: 'module' }, null, 2),
    );
    npm(['install', '--no-audit', '--no-fund', pkg.tgz], { cwd: consumer, stdio: 'inherit' });
    npm(['install', '--no-audit', '--no-fund', '--no-save', 'vite@6.4.6'], { cwd: consumer, stdio: 'inherit' });

    writeFileSync(
      join(consumer, 'index.html'),
      `<!doctype html><meta charset="utf-8" /><title>SM-200</title><div id="status"></div>` +
        `<script type="module" src="/src/main.js"></script>`,
    );
    writeFileSync(join(consumer, 'src', 'main.js'), HOST_SOURCE);
    writeFileSync(
      join(consumer, 'vite.config.mjs'),
      `import { defineConfig } from 'vite';\nexport default defineConfig({ build: { outDir: 'dist', emptyOutDir: true }, logLevel: 'error' });\n`,
    );
    console.log('[sm200] building consumer with Vite…');
    const viteBin = join(consumer, 'node_modules', 'vite', 'bin', 'vite.js');
    execFileSync(process.execPath, [viteBin, 'build', '--config', 'vite.config.mjs'], { cwd: consumer, stdio: 'inherit' });

    console.log('[sm200] driving real Chromium + native IndexedDB…');
    const result = await driveChromium(join(consumer, 'dist'), SIZES);

    // Verdict for the mode.
    const failures = [];
    if (result.errors && result.errors.length) failures.push(`harness errors: ${result.errors.join(' | ')}`);
    for (const s of result.stages) {
      if (MODE === 'published') {
        // EXPECT the failure: first getRows must throw RangeError for large sizes.
        const threw = s.error && /RangeError|Maximum call stack/i.test(`${s.error.name} ${s.error.message}`);
        if (!threw) failures.push(`N=${s.n}: expected RangeError from published 1.0.0, but it ${s.error ? 'failed differently: ' + JSON.stringify(s.error) : 'SUCCEEDED'}`);
      } else {
        if (!s.ok) failures.push(`N=${s.n}: candidate failed — ${s.error ? JSON.stringify(s.error) : 'window mismatch'}`);
      }
    }

    const summary = {
      task: 'SM-200-SPARSE-PROJECTION-01',
      mode: MODE,
      source: pkg.source,
      identity: pkg.identity,
      sizes: SIZES,
      engine: result.engine,
      stages: result.stages,
      pageErrors: result.pageErrors,
      failures,
      verdict: failures.length === 0 ? 'PASS' : 'FAIL',
      date: new Date().toISOString(),
    };
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(join(EVIDENCE, `large-projection-${MODE}.json`), JSON.stringify(summary, null, 2));

    console.log('\n[sm200] ── stage ledger ──');
    for (const s of result.stages) {
      const head = `N=${s.n}`;
      if (MODE === 'published') {
        console.log(`  ${head}  firstRows=${s.firstRowsMs ?? '-'}ms  error=${s.error ? s.error.name + ': ' + s.error.message : '(no error — unexpected)'}`);
      } else {
        console.log(`  ${head}  install=${s.installMs}ms openQuery=${s.openQueryMs}ms firstRows=${s.firstRowsMs}ms  okFirst=${s.okFirst} okMid=${s.okMid} okFinal=${s.okFinal} ok=${s.ok}`);
      }
    }

    if (failures.length) {
      console.error(`\n[sm200] ${MODE} FAILED (${failures.length}):`);
      for (const f of failures) console.error('  - ' + f);
      process.exitCode = 1;
    } else {
      console.log(`\n[sm200] ${MODE} PASS — ${MODE === 'published' ? 'published 1.0.0 reproduces the RangeError' : 'candidate passes all sizes'} (${SIZES.join(', ')})`);
    }
  } catch (e) {
    console.error('[sm200] harness failure:', e && e.stack ? e.stack : e);
    process.exitCode = 2;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main();
