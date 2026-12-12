#!/usr/bin/env node
/* eslint-env node */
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
 *                      verified) and expect the unbounded-spread `RangeError: Maximum call stack
 *                      size exceeded` from the projection build (stepOrder/flushGroup) at/above the
 *                      crash floor (default 250000) — during openQuery() or the first getRows()
 *                      (never install). Below the floor, success is the expected outcome (the
 *                      defect's trigger is engine-stack dependent; see PUBLISHED_CRASH_FLOOR).
 *   --mode candidate   Resolve the LOCAL build (`packages/data-hub/dist`) and expect every window to
 *                      return exact business keys at 100k AND 250k (the acceptance sizes).
 *
 * Every size is exercised under BOTH scenarios (Step 7), so the verdict is reported per
 * (size, scenario), never aggregated:
 *   flat     ungrouped  — first/middle/final windows must be exact contiguous business keys.
 *   grouped  header rows interleaved (single group) — exactly one header precedes the options,
 *            totalRows = n + 1 and totalOptions = n.
 * A scenario inventory check fails the run if any (size, scenario) is missing, and cleanup is
 * verified-gone (not merely "delete requested") for every scenario.
 *
 * The dataset size(s) default to 100000 and 250000 (historical positive control + target). Pass
 * `--sizes 5000,100000` to override. Exit non-zero when a mode's expectations are not met.
 *
 * Usage:
 *   node qualification/sm200-published-projection/run-large-projection.mjs --mode candidate
 *   node qualification/sm200-published-projection/run-large-projection.mjs --mode published
 *   node .../run-large-projection.mjs --mode candidate --browser firefox   # cross-engine (Step 9)
 *   PLAYWRIGHT_CHROMIUM_EXECUTABLE=... node .../run-large-projection.mjs --mode candidate
 *
 * `--browser chromium|firefox|webkit` selects the engine (default chromium). Chromium is the
 * acceptance engine; Firefox is the cross-engine check. WebKit requires host system libraries
 * (libicu74 / libxml2 / libflite1) that need root — where they are absent the harness records a
 * BLOCKED verdict instead of silently passing.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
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
// The unbounded-spread defect (stepOrder/flushGroup — `push(...sel, ...rest)`) overflows the JS call
// stack once the spread exceeds the engine's max-arguments limit. That limit is engine-dependent, so
// the crash floor is too. Measured with this harness against published 1.0.0:
//   node      : fails at ~130k   (Node's default stack)
//   chromium  : ok at 100k, fails at 250k   (V8, larger stack)
//   firefox   : ok at 400k, fails at 600k   ("too many function arguments" — SpiderMonkey)
// The negative control requires a RangeError only at/above the engine's floor; below it, SUCCESS is
// the honest expected outcome — the assertion is "crashes at the target", never "must crash at every
// size". Override with SM200_PUBLISHED_FLOOR for a one-off run.
const PUBLISHED_CRASH_FLOORS = { chromium: 250000, firefox: 600000, webkit: 250000 };
const PUBLISHED_FLOOR_OVERRIDE = process.env.SM200_PUBLISHED_FLOOR
  ? Number(process.env.SM200_PUBLISHED_FLOOR)
  : null;
// Resolved after BROWSER is known (below).
let PUBLISHED_CRASH_FLOOR = 250000;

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
// Browser engine. Chromium is the primary acceptance engine; Firefox is a cross-engine check
// (Step 9). WebKit is attempted but is expected to be blocked by missing host system libraries on
// unprovisioned CI hosts (it needs libicu74/libxml2/libflite1 via root); the harness reports that
// blocker honestly rather than silently skipping it.
const BROWSER = opt('--browser', 'chromium');
if (!['chromium', 'firefox', 'webkit'].includes(BROWSER)) {
  console.error(`--browser must be chromium|firefox|webkit (got ${BROWSER})`);
  process.exit(2);
}
PUBLISHED_CRASH_FLOOR = PUBLISHED_FLOOR_OVERRIDE ?? PUBLISHED_CRASH_FLOORS[BROWSER];
const SIZES = (opt('--sizes', '100000,250000'))
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0);
if (SIZES.length === 0) {
  console.error('no valid --sizes');
  process.exit(2);
}

// Per-scenario outcomes are required (directive Step 7): each run exercises BOTH a flat (ungrouped)
// and a grouped projection per size. This Node-side list mirrors the in-page SCENARIOS below.
const SCENARIO_KINDS = ['flat', 'grouped'];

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
const ENGINE_EXE_ENV = {
  chromium: 'PLAYWRIGHT_CHROMIUM_EXECUTABLE',
  firefox: 'PLAYWRIGHT_FIREFOX_EXECUTABLE',
  webkit: 'PLAYWRIGHT_WEBKIT_EXECUTABLE',
};

// A synthetic but real origin. Files are served by Playwright request interception (context.route),
// NOT a loopback HTTP server — some sandboxed engine builds refuse loopback TCP yet fulfil routed
// requests locally, so this works uniformly across Chromium/Firefox/WebKit while still giving the
// page a real http origin (so native IndexedDB works). Keep it distinct from 127.0.0.1 to make clear
// no socket is involved.
const ORIGIN = 'http://sm200.local';

// Resolve a request pathname to {file} or null, with directory-traversal protection.
function resolveStatic(rootDir, pathname) {
  let p = decodeURIComponent(pathname || '/');
  if (p === '/' || p === '') p = '/index.html';
  const file = join(rootDir, p);
  if (!file.startsWith(rootDir) || !existsSync(file)) return null;
  return { file };
}

async function driveBrowser(distDir, sizes) {
  const { createRequire } = await import('node:module');
  const requireFromRepo = createRequire(join(REPO, 'noop.js'));
  const playwright = requireFromRepo('playwright');
  const engine = playwright[BROWSER];
  const exe = process.env[ENGINE_EXE_ENV[BROWSER]];
  // The origin's IndexedDB quota and install throughput depend on the filesystem holding the browser
  // profile. An ephemeral profile on a small/volatile tmpfs yields a tiny quota (spurious
  // StorageQuotaError at 250k) and pathologically slow installs. Pin the profile to a dedicated dir
  // on the SAME disk as the repo (usually real disk) unless SM200_PROFILE_DIR overrides it, and remove
  // it afterward so every run starts from a clean, well-provisioned origin.
  const profileRoot = process.env.SM200_PROFILE_DIR || join(EVIDENCE, '.profile');
  mkdirSync(profileRoot, { recursive: true });
  const userDataDir = mkdtempSync(join(profileRoot, 'run-'));
  const launchOpts = { ...(exe ? { executablePath: exe } : {}), headless: true };
  // Chromium-specific sandbox/shm flags; Firefox/WebKit do not accept them.
  if (BROWSER === 'chromium') launchOpts.args = ['--disable-dev-shm-usage', '--no-sandbox'];
  let context;
  let result;
  try {
    // A persistent context gives us control over the profile location (and therefore the origin's
    // IndexedDB quota). The dir must not pre-exist; launchPersistentContext creates it.
    context = await engine.launchPersistentContext(userDataDir, launchOpts);
    // Serve the built consumer from disk via interception so no loopback socket is required.
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN) return route.continue();
      const hit = resolveStatic(distDir, url.pathname);
      if (!hit) return route.fulfill({ status: 404, body: 'not found' });
      return route.fulfill({
        status: 200,
        body: readFileSync(hit.file),
        contentType: MIME[extname(hit.file)] || 'application/octet-stream',
        headers: { 'cache-control': 'no-store' },
      });
    });
    const page = context.pages()[0] || (await context.newPage());
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    // Console capture helps separate stage failures.
    const consoleLines = [];
    page.on('console', (m) => consoleLines.push(m.text()));
    await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'load', timeout: 60_000 });
    await page.evaluate(`window.__SM200_RUN__(${JSON.stringify(sizes)})`);
    await page.waitForFunction('window.__SM200__ !== undefined', null, { timeout: 30 * 60 * 1000 });
    result = await page.evaluate('window.__SM200__');
    result.pageErrors = pageErrors;
    result.consoleLines = consoleLines;
    result.engine = await page.evaluate('navigator.userAgent');
    result.browser = BROWSER;
  } finally {
    try {
      if (context) await context.close();
    } finally {
      rmSync(userDataDir, { recursive: true, force: true });
    }
  }
  return result;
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

// A SCENARIO is one (dataset, query) combination whose projection must be built. Flat = ungrouped
// (no headers); grouped = header rows interleaved. Both are exercised per size so the negative
// control can assert the SAME failure (RangeError at first getRows) for EACH, not just one.
const SCENARIOS = [
  { kind: 'flat', config: {} },
  { kind: 'grouped', config: { grouping: 'region', groupOf: () => 'g' } },
];

async function runScenario(n, scenario) {
  const ref = { datasetKey: 'items_' + n, scopeIdentity: 'sm200' };
  const dbName = 'sm200_' + n + '_' + scenario.kind + '_' + Math.random().toString(36).slice(2);
  const store = new IdbStore({ databaseName: dbName, schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);
  // phase is set BEFORE each await so a throw is attributed to the step that was actually running,
  // not inferred from post-assignment timing values (which stay undefined when the step throws).
  const stage = { n, kind: scenario.kind, phase: 'install' };
  try {
    let t = performance.now();
    const records = makeRecords(n);
    stage.phase = 'install';
    const res = await hub.installSnapshot(ref, chunksOf(records, CHUNK));
    stage.installMs = ms(t);
    stage.revision = res.datasetRevision;

    const provider = new DataHubSparseProvider({ hub, ref, config: scenario.config });
    t = performance.now();
    // A non-empty query forces a real projection build (not the cheap ungrouped count path).
    stage.phase = 'openQuery';
    const snap = await provider.openQuery({ query: 'all' });
    stage.openQueryMs = ms(t);
    stage.totalRows = snap.totalRows;
    stage.totalOptions = snap.totalOptions;

    // FIRST getRows(): the reported failure point on published 1.0.0.
    t = performance.now();
    stage.phase = 'getRows';
    const first = await provider.getRows(snap.id, { offset: 0, limit: WINDOW });
    stage.firstRowsMs = ms(t);
    stage.firstKeys = first.rows.map((r) => r.optionKey);
    const firstOptionKeys = first.rows.filter((r) => r.kind === 'option').map((r) => r.optionKey);
    stage.firstKindAll = first.rows.every((r) => r.kind === 'option');

    const expectedRange = (start, count) => Array.from({ length: count }, (_, i) => keyOf(start + i));
    if (scenario.kind === 'flat') {
      const mid = Math.floor(n / 2);
      const midWin = await provider.getRows(snap.id, { offset: mid, limit: WINDOW });
      stage.midKeys = midWin.rows.map((r) => r.optionKey);
      const finalStart = n - WINDOW;
      const finalWin = await provider.getRows(snap.id, { offset: finalStart, limit: WINDOW });
      stage.finalKeys = finalWin.rows.map((r) => r.optionKey);
      stage.finalLen = finalWin.rows.length;
      stage.okFirst = JSON.stringify(stage.firstKeys) === JSON.stringify(expectedRange(0, WINDOW));
      stage.okMid = JSON.stringify(stage.midKeys) === JSON.stringify(expectedRange(mid, WINDOW));
      stage.okFinal = stage.finalLen === WINDOW &&
        JSON.stringify(stage.finalKeys) === JSON.stringify(expectedRange(finalStart, WINDOW));
    } else {
      // Grouped (single group 'g'): the window is [header, k0000000, ...]. Exactly ONE header row
      // precedes the options, and the options that follow are exact, contiguous business keys
      // starting at k0000000. The header occupies one row, so the window holds (WINDOW - 1) options.
      const headers = first.rows.filter((r) => r.kind !== 'option');
      const expectedOptions = Array.from({ length: WINDOW - 1 }, (_, i) => keyOf(i));
      stage.headerRows = headers.length;
      stage.okFirst =
        headers.length === 1 &&
        JSON.stringify(firstOptionKeys) === JSON.stringify(expectedOptions);
      stage.okGrouped = snap.totalRows === n + 1 && snap.totalOptions === n;
    }

    // Cleanup: release the snapshot + close the DB (native IDB).
    provider.release(snap.id);
    stage.ok = scenario.kind === 'flat'
      ? (stage.okFirst && stage.okMid && stage.okFinal && stage.totalRows === n)
      : (stage.okFirst && stage.okGrouped);
    stage.error = null;
  } catch (e) {
    stage.ok = false;
    stage.error = { name: e && e.name, message: e && e.message ? String(e.message) : String(e),
      stack: e && e.stack ? String(e.stack).split('\n').slice(0, 8).join('\n') : null };
    // Record which STAGE produced the failure (the phase set BEFORE the failing await), so a negative
    // control can assert the expected stage rather than guessing from timing markers.
    stage.errorStage = stage.phase;
  } finally {
    // ── FAIL-CLOSED CLEANUP ──────────────────────────────────────────────────────────────────
    // A pending delete request that fires 'blocked' must NOT be reported as a successful cleanup.
    // We resolve the request, record the terminal event, and then VERIFY the database is gone by
    // opening it again: a genuinely deleted DB re-creates EMPTY (zero stores), whereas one still
    // present (blocked / not deleted) re-opens with its stores intact. Only a verified-gone DB is
    // counted as cleaned up; anything else is a hard failure the harness must surface.
    const cleanup = { attempted: true, event: null, verified: false, error: null };
    try { await store.close(); } catch (e) { cleanup.closeError = String(e && e.message ? e.message : e); }
    try {
      cleanup.event = await new Promise((res) => {
        let done = false;
        const finish = (ev) => { if (!done) { done = true; res(ev); } };
        const req = indexedDB.deleteDatabase(dbName);
        req.onsuccess = () => finish('success');
        req.onerror = () => finish('error');
        req.onblocked = () => finish('blocked');
        // Safety net: never hang the harness on a wedged delete.
        setTimeout(() => finish('timeout'), 15000);
      });
    } catch (e) {
      cleanup.error = String(e && e.message ? e.message : e);
    }
    // Verify: re-open with no version. If the DB was really deleted, onupgradeneeded fires (fresh
    // DB) and there are ZERO object stores. If it still exists, it opens at its stored version with
    // its stores present.
    try {
      cleanup.verified = await new Promise((res) => {
        let sawUpgrade = false;
        let done = false;
        const open = indexedDB.open(dbName);
        open.onupgradeneeded = () => { sawUpgrade = true; };
        open.onsuccess = () => {
          const db = open.result;
          const empty = db.objectStoreNames.length === 0;
          db.close();
          // Gone iff the DB had to be created fresh (upgrade) with no stores.
          if (!done) { done = true; res(sawUpgrade && empty); }
        };
        open.onerror = () => { if (!done) { done = true; res(false); } };
        setTimeout(() => { if (!done) { done = true; res(false); } }, 15000);
      });
    } catch (e) {
      cleanup.error = String(e && e.message ? e.message : e);
    }
    stage.cleanup = cleanup;
    stage.cleanedUp = cleanup.event === 'success' && cleanup.verified === true;
  }
  return stage;
}

window.__SM200_RUN__ = async (sizes) => {
  const out = { mode: null, sizes, stages: [], errors: [] };
  try {
    for (const n of sizes) {
      // One stage per (size, scenario). Failure of one scenario must not skip the others in this
      // size (runScenario catches its own errors) — but a thrown harness error aborts everything.
      for (const scenario of SCENARIOS) {
        const s = await runScenario(n, scenario);
        out.stages.push(s);
      }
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
    console.log(`[sm200] mode=${MODE} browser=${BROWSER} sizes=${SIZES.join(',')} — resolving package…`);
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

    console.log(`[sm200] driving real ${BROWSER} + native IndexedDB…`);
    let result;
    try {
      result = await driveBrowser(join(consumer, 'dist'), SIZES);
    } catch (e) {
      // A browser that cannot even LAUNCH (e.g. WebKit missing host system libraries) is not a
      // product failure — it is an environment blocker. Record it honestly and exit non-zero so the
      // gap is visible, rather than crashing with a raw stack or silently passing.
      const msg = e && e.stack ? String(e.stack) : String(e);
      const isLaunchBlocker = /missing dependencies|install-deps|Executable doesn't exist|libicu|libxml2|libflite|browserType\.launch/i.test(msg);
      const blocked = {
        task: 'SM-200-SPARSE-PROJECTION-01',
        mode: MODE,
        browser: BROWSER,
        source: pkg.source,
        identity: pkg.identity,
        sizes: SIZES,
        verdict: isLaunchBlocker ? 'BLOCKED' : 'ERROR',
        reason: isLaunchBlocker ? 'browser could not be launched in this environment' : 'harness error while driving browser',
        error: msg.split('\n').slice(0, 20).join('\n'),
        date: new Date().toISOString(),
      };
      mkdirSync(EVIDENCE, { recursive: true });
      writeFileSync(join(EVIDENCE, `large-projection-${MODE}-${BROWSER}.json`), JSON.stringify(blocked, null, 2));
      console.error(`\n[sm200] ${BROWSER} ${blocked.verdict}: ${blocked.reason}`);
      console.error(blocked.error);
      process.exitCode = 3;
      return;
    }

    // Verdict for the mode — fail-closed on EVERY dimension, not just a pass/fail boolean.
    const failures = [];
    if (result.errors && result.errors.length) failures.push(`harness errors: ${result.errors.join(' | ')}`);

    // (a) Scenario inventory: EXACTLY one stage per (size, scenario), in order. A crash that skips
    // a size/scenario must fail the run rather than silently reporting fewer scenarios.
    const gotInventory = (result.stages || []).map((s) => `${s.n}:${s.kind}`);
    const expectedInventory = [];
    for (const n of SIZES) for (const sc of SCENARIO_KINDS) expectedInventory.push(`${n}:${sc}`);
    if (JSON.stringify(gotInventory) !== JSON.stringify(expectedInventory)) {
      failures.push(`scenario inventory mismatch: expected [${expectedInventory.join(',')}] but ran [${gotInventory.join(',')}]`);
    }

    // (b) Page errors are fatal for the candidate acceptance (an uncaught page error is never OK).
    if (MODE === 'candidate' && result.pageErrors && result.pageErrors.length) {
      failures.push(`candidate produced ${result.pageErrors.length} page error(s): ${result.pageErrors.slice(0, 3).join(' | ')}`);
    }

    for (const s of result.stages || []) {
      const label = `N=${s.n} ${s.kind}`;
      // (c) Cleanup must be VERIFIED (delete succeeded AND the DB is confirmed gone).
      if (!s.cleanedUp) {
        failures.push(`${label}: cleanup not verified (event=${s.cleanup ? s.cleanup.event : 'n/a'}, verified=${s.cleanup ? s.cleanup.verified : 'n/a'})`);
      }
      if (MODE === 'published') {
        const atOrAboveFloor = s.n >= PUBLISHED_CRASH_FLOOR;
        const threw = s.error && /RangeError|Maximum call stack/i.test(`${s.error.name} ${s.error.message}`);
        if (atOrAboveFloor) {
          // EXPECT the defect at/above the floor: the unbounded-spread RangeError must originate in
          // the projection build (stepOrder / flushGroup — `this.orderSourceIdx.push(...)`).
          if (!threw) failures.push(`${label}: expected RangeError from published 1.0.0 (>= ${PUBLISHED_CRASH_FLOOR}), but it ${s.error ? 'failed differently: ' + JSON.stringify(s.error) : 'SUCCEEDED'}`);
          else {
            // The failure must be the projection-build defect, not an install problem: the install
            // MUST have completed, and the stack must point at the ordering phase.
            if (s.installMs === undefined) failures.push(`${label}: install itself failed (projection build never started): ${JSON.stringify(s.error)}`);
            const inBuild = /stepOrder|flushGroup|loadOrBuildProjection/.test(s.error.stack || '');
            if (!inBuild) failures.push(`${label}: RangeError not from the projection build (stack lacks stepOrder/flushGroup/loadOrBuildProjection)`);
            // Expected failure STAGE: never install; must be at a projection-materializing step.
            if (s.errorStage !== 'openQuery' && s.errorStage !== 'getRows') {
              failures.push(`${label}: expected the failure in openQuery|getRows, observed at ${s.errorStage}`);
            }
          }
        } else {
          // Below the floor publication is not expected to crash (engine stack is larger than the
          // defect's trigger for this size). SUCCESS is the honest expected result; an error here is
          // still accepted as a valid reproduction of the same defect, but it is not required.
          if (s.error && !threw) {
            failures.push(`${label}: published 1.0.0 failed below the floor with an unexpected error — ${JSON.stringify(s.error)}`);
          }
        }
      } else {
        // Candidate: exact window checks must all be true and no error.
        if (!s.ok) failures.push(`${label}: candidate failed — ${s.error ? JSON.stringify(s.error) : 'window mismatch'}`);
        if (s.error) failures.push(`${label}: candidate produced an error — ${JSON.stringify(s.error)}`);
      }
    }

    const summary = {
      task: 'SM-200-SPARSE-PROJECTION-01',
      mode: MODE,
      browser: BROWSER,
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
    // Chromium keeps the canonical filenames (back-compat); other engines get a suffixed file.
    const suffix = BROWSER === 'chromium' ? '' : `-${BROWSER}`;
    writeFileSync(join(EVIDENCE, `large-projection-${MODE}${suffix}.json`), JSON.stringify(summary, null, 2));

    console.log('\n[sm200] ── stage ledger ──');
    for (const s of result.stages) {
      const head = `N=${s.n} ${String(s.kind).padEnd(7)}`;
      if (MODE === 'published') {
        const outcome = s.error ? `${s.error.name}: ${s.error.message} @ ${s.errorStage ?? '?'}` : 'OK (no crash — below floor)';
        console.log(`  ${head}  >=floor=${s.n >= PUBLISHED_CRASH_FLOOR}  ${outcome}`);
      } else {
        // Flat and grouped scenarios expose different checks; print only the ones that apply.
        const checks = s.kind === 'flat'
          ? `okFirst=${s.okFirst} okMid=${s.okMid} okFinal=${s.okFinal}`
          : `okFirst=${s.okFirst} okGrouped=${s.okGrouped}`;
        console.log(`  ${head}  install=${s.installMs}ms openQuery=${s.openQueryMs}ms firstRows=${s.firstRowsMs}ms  ${checks} ok=${s.ok}`);
      }
    }

    if (failures.length) {
      console.error(`\n[sm200] ${MODE} FAILED (${failures.length}):`);
      for (const f of failures) console.error('  - ' + f);
      process.exitCode = 1;
    } else {
      console.log(`\n[sm200] ${MODE} PASS (${BROWSER}) — ${MODE === 'published' ? 'published 1.0.0 reproduces the RangeError' : 'candidate passes all sizes'} (${SIZES.join(', ')})`);
    }
  } catch (e) {
    console.error('[sm200] harness failure:', e && e.stack ? e.stack : e);
    process.exitCode = 2;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main();
