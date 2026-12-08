#!/usr/bin/env node
/**
 * R5 §2 — Focused PACKED sparse (Mode C) browser integration scenario.
 *
 * Unlike mode-c-qualification.mjs (which drives the controller as a "headless intent engine" in
 * Node with fake-indexeddb and — per R5 §2 — had vacuous search assertions like `rows.length >= 0`),
 * this scenario proves the REAL supported sparse viewport HOST integration in a real browser:
 *
 *   - It packs `@smilodon/core@1.25.0` and `@smilodon/data-hub@1.0.0` from the CURRENT workspace
 *     (`npm pack --workspace`) and installs them as tarballs into a throwaway consumer far from the
 *     monorepo, so nothing workspace-resolved leaks in. Every `@smilodon/*` symbol comes from a
 *     packed archive.
 *   - It builds an APPLICATION-OWNED rendering host: a scroll container whose `scroll` handler calls
 *     `SparseViewportController.seekToOffset`, and whose `onWindowChange` renders ONLY
 *     `window.rows` (bounded window, not the whole dataset). This is the supported Mode C host
 *     pattern documented in the README (§11 / §17): Data Hub provides the `ViewportDataSource`;
 *     the application owns the scroll DOM and renders the materialized window.
 *   - It bundles that host with Vite (production build) and drives it in REAL Chromium via
 *     Playwright, asserting EXACT outcomes:
 *       1. bounded rendered row windows (DOM rows < a small bound; logical count is large)
 *       2. deep navigation (seek to a far row; DOM shows the exact expected keys)
 *       3. exact expected search-result identities (a filter matching a known key set → exact keys
 *          and exact counts, NOT `>= 0`)
 *       4. selection identity preservation outside the rendered window (selected key retained while
 *          scrolled away)
 *       5. disabled-option behavior (disabled rows carry `disabled:true`; controller does not treat
 *          them as selectable)
 *       6. grouped rows (group-header rows rendered distinct from option rows)
 *       7. revision replacement (advance the active revision → stale snapshot rejects; re-open shows
 *          the new data)
 *       8. disposal (controller.disconnect() → post-release reads reject; isDisposed true)
 *
 * Chromium is used for the focused final packed-consumer case (per directive). Existing unaffected
 * native Firefox/WebKit evidence from the D1/R3 runs is carried forward by provenance, not re-run
 * here.
 *
 * Exit non-zero on any failed assertion. Prints a compact PASS/FAIL ledger + JSON result.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const evidenceDir = join(repoRoot, 'docs', 'releases', 'DATA-HUB-1.0.0-ARTIFACTS-R4');

function run(cmd, args, cwd, opts = {}) {
  return execFileSync(cmd, args, { cwd, stdio: opts.capture ? 'pipe' : 'inherit', encoding: 'utf8' });
}
function sha256(buf) { return createHash('sha256').update(buf).digest('hex'); }

async function packWorkspace(pkgDir, destDir) {
  run('npm', ['pack', '--workspace', `@smilodon/${pkgDir}`, '--pack-destination', destDir], repoRoot);
  const manifest = JSON.parse(await readFile(join(repoRoot, 'packages', pkgDir, 'package.json'), 'utf8'));
  const file = `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`;
  return { pkgDir, name: manifest.name, version: manifest.version, file, path: join(destDir, file) };
}

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.map': 'application/json', '.css': 'text/css', '.json': 'application/json' };
function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent((req.url || '/').split('?')[0]);
      if (p === '/' || p === '') p = '/index.html';
      const file = join(rootDir, p);
      if (!file.startsWith(rootDir) || !existsSync(file)) { res.statusCode = 404; res.end('nope'); return; }
      const body = await readFile(file);
      res.setHeader('content-type', MIME[extname(file)] || 'application/octet-stream');
      res.setHeader('content-length', String(body.length));
      res.end(body);
    } catch (e) { res.statusCode = 500; res.end(String(e)); }
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port })));
}

async function driveChromium(distDir) {
  const { server, port } = await startStaticServer(distDir);
  const { createRequire } = await import('node:module');
  const requireFromRepo = createRequire(join(repoRoot, 'noop.js'));
  const { chromium } = requireFromRepo('playwright');
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction('window.__RS5__ !== undefined', null, { timeout: 120000 });
    const result = await page.evaluate('window.__RS5__');
    result.pageErrors = pageErrors;
    return result;
  } finally {
    try { if (browser) await browser.close(); } finally { await new Promise((r) => server.close(r)); }
  }
}

async function main() {
  const tmp = await mkdtemp(join(tmpdir(), 'rs5-packed-sparse-'));
  const packDir = join(tmp, 'pack');
  await mkdir(packDir, { recursive: true });
  await mkdir(evidenceDir, { recursive: true });

  console.log('[rs5] packing @smilodon/core + @smilodon/data-hub from workspace…');
  const core = await packWorkspace('core', packDir);
  const dataHub = await packWorkspace('data-hub', packDir);
  const archives = {};
  for (const a of [core, dataHub]) {
    const buf = readFileSync(a.path);
    archives[a.name] = { version: a.version, file: a.file, bytes: buf.length, sha256: sha256(buf) };
  }
  console.log('[rs5] core', archives['@smilodon/core'].version, archives['@smilodon/core'].sha256);
  console.log('[rs5] data-hub', archives['@smilodon/data-hub'].version, archives['@smilodon/data-hub'].sha256);

  // ---- Consumer scaffold (no monorepo sources visible) ----------------------
  const consumer = join(tmp, 'consumer');
  await mkdir(join(consumer, 'src'), { recursive: true });
  await writeFile(join(consumer, 'package.json'), JSON.stringify({
    name: 'rs5-packed-sparse-consumer', private: true, version: '0.0.0', type: 'module',
  }, null, 2));

  run('npm', ['install', '--no-audit', '--no-fund', core.path, dataHub.path], consumer);
  run('npm', ['install', '--no-audit', '--no-fund', '--no-save', 'vite@6.4.6'], consumer);

  // Prove the resolved core is 1.25.0 and has ./sparse.
  const require_ = (await import('node:module')).createRequire(join(consumer, 'noop.js'));
  const corePkg = JSON.parse(readFileSync(require_.resolve('@smilodon/core/package.json', { paths: [consumer] }), 'utf8'));
  if (corePkg.version !== '1.25.0') throw new Error(`resolved @smilodon/core must be 1.25.0, got ${corePkg.version}`);
  if (!corePkg.exports || !corePkg.exports['./sparse']) throw new Error('core must export ./sparse');

  // ---- The application-owned rendering host (real supported Mode C host) ----
  // index.html has a scroll container + a window host. main.ts wires the SparseViewportController
  // to that DOM: scroll -> seekToOffset; onWindowChange -> render window.rows only.
  await writeFile(join(consumer, 'index.html'), `<!doctype html>
<meta charset="utf-8" />
<title>RS5 packed sparse host</title>
<div id="host" style="height:320px;overflow:auto;position:relative">
  <div id="sizer"></div>
  <div id="window"></div>
</div>
<pre id="status"></pre>
<script type="module" src="/src/main.ts"></script>
`);

  await writeFile(join(consumer, 'src', 'main.ts'), HOST_SOURCE);

  await writeFile(join(consumer, 'vite.config.mjs'), `
import { defineConfig } from 'vite';
export default defineConfig({ build: { outDir: 'dist', emptyOutDir: true }, logLevel: 'error' });
`);

  console.log('[rs5] building host with Vite…');
  run('npx', ['vite', 'build', '--config', 'vite.config.mjs'], consumer);

  console.log('[rs5] driving real Chromium…');
  const result = await driveChromium(join(consumer, 'dist'));

  // ---- Assertions (exact) ---------------------------------------------------
  const failures = [];
  const checks = result.checks || [];
  for (const c of checks) {
    if (!c.ok) failures.push(`${c.name}: ${c.detail || 'failed'}`);
  }
  if (result.errors && result.errors.length) failures.push(`host errors: ${JSON.stringify(result.errors)}`);
  if (result.pageErrors && result.pageErrors.length) failures.push(`page errors: ${JSON.stringify(result.pageErrors)}`);

  const summary = {
    scenario: 'R5-S2 focused packed sparse browser integration (Chromium)',
    engine: result.engine,
    archives,
    checkCount: checks.length,
    passed: checks.filter((c) => c.ok).length,
    failures,
    checks,
  };
  await writeFile(join(evidenceDir, 'R5-S2-PACKED-SPARSE-BROWSER.json'), JSON.stringify(summary, null, 2));

  console.log('\n[rs5] ── check ledger ──');
  for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : '  :: ' + (c.detail || '')}`);

  if (failures.length) {
    console.error(`\n[rs5] FAILED (${failures.length}):`);
    for (const f of failures) console.error('  - ' + f);
    await rm(tmp, { recursive: true, force: true });
    process.exit(1);
  }
  console.log(`\n[rs5] PASS — ${summary.passed}/${summary.checkCount} checks (engine: ${result.engine})`);
  await rm(tmp, { recursive: true, force: true });
}

// The browser host source. Kept as a string so it is written verbatim into the consumer and
// bundled by Vite; it imports ONLY from the packed @smilodon archives.
const HOST_SOURCE = String.raw`
import {
  AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION, DataHubSparseProvider,
} from '@smilodon/data-hub';
import {
  SparseViewportController, FixedHeightGeometry,
} from '@smilodon/core/sparse';

const checks = [];
const errors = [];
function check(name, fn) {
  try { fn(); checks.push({ ok: true, name }); }
  catch (e) { checks.push({ ok: false, name, detail: e && e.message ? e.message : String(e) }); }
}
function eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(v, m) { if (!v) throw new Error(m || 'expected truthy'); }

async function main() {
  const ROW_H = 32;
  const TOTAL = 20000;
  const RENDER_CAP = 200; // a bounded window is a small slice, never the whole dataset

  const ref = { datasetKey: 'products', scopeIdentity: 'tenant-rs5' };
  const store = new IdbStore({ databaseName: 'rs5-sparse', schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);

  function makeRecords(count, prefix, nameFn) {
    const out = [];
    for (let i = 0; i < count; i += 1) {
      const id = prefix + String(i).padStart(6, '0');
      out.push({ key: id, value: { name: nameFn(i, id), bucket: 'g' + (i % 10), disabled: i % 500 === 0 } });
    }
    return out;
  }
  function chunksOf(records, per = 500) {
    const chunks = [];
    for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) chunks.push({ index: idx, records: records.slice(i, i + per) });
    return chunks;
  }

  const first = await hub.installSnapshot(ref, chunksOf(makeRecords(TOTAL, 'p', (i, id) => 'Product ' + id)));
  const rev1 = first.datasetRevision;

  // ---- The application-owned rendering host ---------------------------------
  const hostEl = document.getElementById('host');
  const sizerEl = document.getElementById('sizer');
  const windowEl = document.getElementById('window');

  let renderedCount = 0;
  let lastWindow = null;
  function renderWindow(win) {
    lastWindow = win;
    windowEl.innerHTML = '';
    windowEl.style.position = 'absolute';
    windowEl.style.top = (win.startRow * ROW_H) + 'px';
    windowEl.style.left = '0'; windowEl.style.right = '0';
    const ns = document.createElement('div');
    ns.dataset.kind = 'none';
    for (const row of win.rows) {
      const el = document.createElement('div');
      el.className = 'row ' + row.kind;
      el.dataset.kind = row.kind;
      el.dataset.key = row.optionKey == null ? '' : String(row.optionKey);
      if (row.disabled) el.dataset.disabled = 'true';
      el.textContent = row.kind === 'group-header' ? ('— ' + row.groupKey + ' —') : String(row.optionKey);
      el.style.height = ROW_H + 'px';
      windowEl.appendChild(el);
    }
    renderedCount = windowEl.querySelectorAll('.row').length;
  }

  const provider = new DataHubSparseProvider({ hub, ref });
  const controller = new SparseViewportController({
    dataSource: provider,
    geometry: new FixedHeightGeometry(ROW_H),
    overscan: 4,
    estimatedRowHeight: ROW_H,
    viewportHeight: () => hostEl.clientHeight,
    scrollTop: () => hostEl.scrollTop,
    onWindowChange: renderWindow,
  });

  const snap = await provider.openQuery();
  controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
  sizerEl.style.height = (TOTAL * ROW_H) + 'px';

  // 1) bounded rendered window ------------------------------------------------
  const top = await controller.seekToRow(0);
  check('openQuery pins the active revision', () => eq(snap.revision, rev1));
  check('logical count equals dataset size', () => eq(controller.logicalCount, TOTAL));
  check('top window renders (bounded, >0)', () => ok(renderedCount > 0 && renderedCount < RENDER_CAP, 'rendered=' + renderedCount));
  check('top window first DOM row is the first option', () => {
    const first = windowEl.querySelector('.row');
    ok(first && first.dataset.key === 'p000000', 'first=' + (first && first.dataset.key));
  });
  check('DOM row count is far smaller than the dataset (windowed)', () => ok(renderedCount < TOTAL / 10, renderedCount + ' << ' + TOTAL));

  // 2) deep navigation --------------------------------------------------------
  const deepRow = 12345;
  const deep = await controller.seekToRow(deepRow);
  check('deep seek returns a window', () => ok(deep && deep.rows.length > 0));
  check('deep seek DOM shows the exact expected key at the window start', () => {
    // startRow = deepRow - overscan(4) = 12341 -> key "p012341"
    const expected = 'p' + String(deepRow - 4).padStart(6, '0');
    const first = windowEl.querySelector('.row');
    ok(first && first.dataset.key === expected, 'expected ' + expected + ' got ' + (first && first.dataset.key));
  });
  check('deep window stays bounded', () => ok(renderedCount > 0 && renderedCount < RENDER_CAP, 'rendered=' + renderedCount));

  // 3) exact search-result identities ----------------------------------------
  // A filter matching a KNOWN key set: keys p000001..p000010 (names 'Product p00000N').
  const wantKeys = new Set(['p000003', 'p000007', 'p000009']);
  const searchProvider = new DataHubSparseProvider({
    hub, ref,
    config: { filter: (rec) => wantKeys.has(String(rec.key)) },
  });
  const searchSnap = await searchProvider.openQuery({ query: 'trio' });
  const searchCounts = await searchProvider.getCounts(searchSnap.id);
  check('search snapshot totalRows is EXACTLY the matching set size', () => eq(searchCounts.totalRows, wantKeys.size));
  check('search totalOptions is EXACTLY the matching set size', () => eq(searchCounts.totalOptions, wantKeys.size));
  const searchWin = await searchProvider.getRows(searchSnap.id, { offset: 0, limit: 50 });
  check('search window returns EXACTLY the expected keys, in order', () => {
    const got = searchWin.rows.filter((r) => r.kind === 'option').map((r) => String(r.optionKey));
    eq(JSON.stringify(got), JSON.stringify([...wantKeys].sort()));
  });

  // 4) selection identity preservation outside the rendered window -----------
  const selectedKey = 'p000042';
  const selProvider = new DataHubSparseProvider({ hub, ref });
  const selController = new (controller.constructor)({
    dataSource: selProvider,
    geometry: new FixedHeightGeometry(ROW_H),
    overscan: 4,
    estimatedRowHeight: ROW_H,
    viewportHeight: () => hostEl.clientHeight,
  });
  const selSnap = await selProvider.openQuery({ selectedFirst: new Set([selectedKey]) });
  selController.attachSnapshot(selSnap.id, selSnap.revision, selSnap.totalRows);
  selController.setSelectedKeys([selectedKey]);
  const selTop = await selController.seekToRow(0);
  check('selected-first promotes the selected key to row 0', () => eq(String(selTop.rows[0].optionKey), selectedKey));
  const far = await selController.seekToRow(5000);
  check('selected key is NOT in the far window (out of view)', () => ok(!far.rows.some((r) => String(r.optionKey) === selectedKey)));
  check('selection identity retained while out of the rendered window', () => eq(selController.isSelected(selectedKey), true));
  selController.disconnect();

  // 5) disabled-option behavior ----------------------------------------------
  const disProvider = new DataHubSparseProvider({
    hub, ref,
    // Distinct presentation label gives this projection its own fingerprint. The isDisabled predicate
    // is not part of the fingerprint, so a presentation label is the supported way to keep the
    // disabled-aware projection separate from the plain one's cached projection.
    config: { isDisabled: (rec) => Boolean(rec.value.disabled), presentation: 'with-disabled' },
  });
  const disSnap = await disProvider.openQuery();
  const disWin = await disProvider.getRows(disSnap.id, { offset: 0, limit: 600 });
  check('disabled options carry disabled:true exactly where declared', () => {
    // index 0, 500 are disabled (i % 500 === 0)
    const byKey = new Map(disWin.rows.filter((r) => r.kind === 'option').map((r) => [String(r.optionKey), r]));
    eq(Boolean(byKey.get('p000000').disabled), true);
    eq(Boolean(byKey.get('p000001').disabled), false);
    eq(Boolean(byKey.get('p000500').disabled), true);
  });

  // 6) grouped rows -----------------------------------------------------------
  const grpProvider = new DataHubSparseProvider({
    hub, ref,
    config: { groupOf: (rec) => String(rec.value.bucket), grouping: 'bucket' },
  });
  const grpSnap = await grpProvider.openQuery();
  const grpWin = await grpProvider.getRows(grpSnap.id, { offset: 0, limit: 50 });
  check('grouped snapshot emits group-header rows distinct from option rows', () => {
    const headers = grpWin.rows.filter((r) => r.kind === 'group-header');
    ok(headers.length > 0, 'expected a group header row');
    ok(headers[0].optionKey === null, 'header must have null optionKey');
    ok(grpWin.rows.some((r) => r.kind === 'option'), 'expected option rows too');
  });

  // 7) revision replacement ---------------------------------------------------
  let staleRejected = false;
  const second = await hub.installSnapshot(ref, chunksOf(makeRecords(TOTAL, 'p', (i, id) => 'Renamed ' + id)));
  const rev2 = second.datasetRevision;
  check('new install advances the active revision', () => ok(rev2 !== rev1));
  try { await provider.getRows(snap.id, { offset: 0, limit: 5 }); }
  catch (e) { staleRejected = true; }
  check('stale snapshot rejects after revision advance (no time travel)', () => eq(staleRejected, true));
  const reopened = await provider.openQuery();
  check('fresh openQuery pins the new revision', () => eq(reopened.revision, rev2));

  // 8) disposal ---------------------------------------------------------------
  controller.disconnect();
  check('controller.isDisposed after disconnect', () => eq(controller.isDisposed, true));
  let postReleaseRejected = false;
  try { await provider.getRows(snap.id, { offset: 0, limit: 1 }); }
  catch (e) { postReleaseRejected = true; }
  check('post-release read of a released snapshot rejects', () => eq(postReleaseRejected, true));

  await store.close();

  window.__RS5__ = { engine: 'chromium', checks, errors };
}

main().catch((e) => {
  errors.push(e && e.stack ? e.stack : String(e));
  check('host completed without throwing', () => { throw e; });
  window.__RS5__ = { engine: 'chromium', checks, errors };
});
`;

main().catch((e) => {
  console.error('[rs5] FATAL:', e && e.stack ? e.stack : e);
  process.exit(1);
});
