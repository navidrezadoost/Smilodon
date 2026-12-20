#!/usr/bin/env node
/**
 * TL-SMILODON-CORE-RELEASE-READINESS-001 — Workstream C.
 *
 * External-consumer verification for the **release-candidate artifacts**:
 * isolates the candidate packages (`@smilodon/core`, `@smilodon/data-hub`) as
 * packed tarballs into a fresh temp project OUTSIDE the monorepo workspace, so
 * nothing resolves through workspace links or monorepo sources. The consumer
 * app bundles Data Hub + IndexedDB + Core's sparse viewport controller and
 * drives it in real Chromium and WebKit.
 *
 * Scenario coverage:
 *   - load a candidate-implementation-backed snapshot into IndexedDB;
 *   - reload the page and reopen the persisted snapshot (persistence/reopen);
 *   - seek distant sparse windows (bounded windows, not full materialisation);
 *   - publish a new revision and confirm revision consistency (stale snapshot
 *     reads are rejected; a fresh snapshot serves the new revision);
 *   - selection identity is retained by key across window changes;
 *   - tombstone-heavy bounded scenario: a base with many deletions via delta
 *     overlays, then windows are still served boundedly and correctly.
 *
 * Reported per engine: latency samples, long tasks (`PerformanceObserver`),
 * CSP violation events, console/page errors.
 *
 * Usage:
 *   node scripts/rc-external-consumer-indexeddb.mjs [--out <dir>] [--keep] [--tag <label>]
 *   Candidate tarballs may be supplied via --core-tgz <path> --data-hub-tgz <path>;
 *   otherwise the script packs them from the current (built) workspace.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const npmBin = process.env.SMILODON_NPM_BIN ?? 'npm';

function log(msg) {
  process.stdout.write(`[rc-external-consumer-indexeddb] ${msg}\n`);
}

function run(command, args, cwd, env = {}) {
  return execFileSync(command, args, {
    cwd,
    stdio: 'pipe',
    encoding: 'utf8',
    env: { ...process.env, NO_PROXY: 'localhost,127.0.0.1', no_proxy: 'localhost,127.0.0.1', ...env },
  });
}

function argValue(args, name) {
  const idx = args.indexOf(name);
  return idx >= 0 ? resolve(args[idx + 1]) : undefined;
}

function argString(args, name) {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
}

async function packWorkspace(packageDirRel, outDir) {
  // `npm pack` runs prepublishOnly? No — `npm pack` runs `prepack`/`prepare`, not
  // `prepublishOnly`. We pack the already-built `dist` directory as-is.
  const out = run(npmBin, ['pack', '--pack-destination', outDir, '--silent'], join(repoRoot, packageDirRel));
  const tgzName = out.trim().split('\n').pop().trim();
  return join(outDir, tgzName);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

async function serveDirectory(dir) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let pathName = decodeURIComponent(url.pathname);
      if (pathName === '/') pathName = '/index.html';
      const filePath = join(dir, pathName.replace(/^\/+/, ''));
      const body = await readFile(filePath);
      res.writeHead(200, {
        'content-type': MIME[extname(filePath)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { server, url: `http://127.0.0.1:${port}` };
}

// --- Consumer app source ---------------------------------------------------

const CONSUMER_SOURCE = `
import { IdbStore } from '@smilodon/data-hub';
import { SnapshotInstaller } from '@smilodon/data-hub';
import { AccessGate } from '@smilodon/data-hub';
import { ScopedHub } from '@smilodon/data-hub';
import { CURRENT_SCHEMA_VERSION } from '@smilodon/data-hub';
import { DataHubSparseProvider } from '@smilodon/data-hub';
import { SparseViewportController } from '@smilodon/core/sparse';
import { FixedHeightGeometry } from '@smilodon/core/sparse';

const REF = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
const DB_NAME = 'smilodon-rc-c-external';

window.__metrics = {
  latencies: {},
  violations: [],
  errors: [],
  longTasks: [],
};

// Record CSP violation events (supported in Chromium and modern WebKit).
document.addEventListener('securitypolicyviolation', (event) => {
  window.__metrics.violations.push({
    violatedDirective: event.violatedDirective,
    effectiveDirective: event.effectiveDirective,
    blockedURI: event.blockedURI,
    disposition: event.disposition,
  });
});
window.addEventListener('unhandledrejection', (e) => {
  window.__metrics.errors.push(String(e.reason));
});
window.addEventListener('error', (e) => {
  window.__metrics.errors.push(String(e.message));
});

// Long-task observation (bounded: keep max 200 entries).
if (typeof PerformanceObserver !== 'undefined') {
  try {
    const po = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        window.__metrics.longTasks.push(Math.round(entry.duration * 10) / 10);
        if (window.__metrics.longTasks.length > 200) window.__metrics.longTasks.shift();
      }
    });
    po.observe({ entryTypes: ['longtask'] });
  } catch { /* engine does not support longtask */ }
}

function record(name, ms) {
  (window.__metrics.latencies[name] ??= []).push(Math.round(ms * 100) / 100);
}

async function timed(name, fn) {
  const t0 = performance.now();
  const result = await fn();
  record(name, performance.now() - t0);
  return result;
}

function makeRecords(n, prefix = 'r') {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ key: prefix + String(i).padStart(6, '0'), value: { label: 'Label ' + i, n: i } });
  }
  return out;
}

function toChunks(records, per = 500) {
  const chunks = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx++) {
    chunks.push({ index: idx, records: records.slice(i, i + per) });
  }
  return chunks;
}

async function openStack() {
  const store = new IdbStore({ databaseName: DB_NAME, schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);
  return { store, installer, gate, hub };
}

/**
 * Phase 1 (first boot): install base snapshot with N records and
 * tombstone-heavy delta revisions; return counts + metadata.
 */
window.__phaseInstall = async function (opts) {
  const { total = 12000, tombstoneDeletes = 4000, deltaBatches = 6, selectionKey } = opts ?? {};
  const stack = await openStack();
  const base = makeRecords(total);
  const installResult = await timed('installBase', () =>
    stack.hub.installSnapshot(REF, toChunks(base, 500)),
  );
  let activeRev = installResult.datasetRevision;

  // Tombstone-heavy: apply delta batches each deleting a slice + upserting a few.
  const deletePerBatch = Math.ceil(tombstoneDeletes / deltaBatches);
  let deleted = 0;
  let cursor = 0;
  for (let b = 0; b < deltaBatches; b++) {
    const ops = [];
    for (let k = 0; k < deletePerBatch && cursor < total; k++, cursor++) {
      const key = 'r' + String(cursor).padStart(6, '0');
      ops.push({ op: 'delete', key });
      deleted++;
    }
    // A couple of upserts to mix change types.
    ops.push({ op: 'upsert', key: 'r' + String(total + b).padStart(6, '0'), value: { label: 'Upsert ' + b } });
    const res = await timed('applyDelta', () =>
      stack.installer.applyDelta(REF, ops, { baseRevision: activeRev, checkpoint: { b } }),
    );
    activeRev = res.datasetRevision;
  }

  const manifest = await stack.hub.getActiveManifest(REF);
  const totalAfterTombstones = await stack.hub.countRecords(REF, activeRev);

  // Open a sparse viewport over the candidate provider, seek first/last,
  // and set a selection.
  const provider = new DataHubSparseProvider({ hub: stack.hub, ref: REF });
  const snapshot = await timed('openQuery', () => provider.openQuery({ selectedFirst: new Set(selectionKey ? [selectionKey] : []) }));
  const controller = new SparseViewportController({
    dataSource: provider,
    geometry: new FixedHeightGeometry(32),
    overscan: 4,
    estimatedRowHeight: 32,
    viewportHeight: () => 320,
  });
  controller.attachSnapshot(snapshot.id, snapshot.revision, snapshot.totalRows);
  if (selectionKey) controller.setSelectedKeys([selectionKey]);
  const top = await timed('seekTop', () => controller.seekToRow(0));
  const deep = await timed('seekDeep', () => controller.seekToRow(Math.floor(snapshot.totalRows / 2)));
  const end = await timed('seekEnd', () => controller.seekToRow(snapshot.totalRows - 1));

  // Capture a snapshot id for post-reload stale check.
  const staleSnapshotId = snapshot.id;

  // Publish a new revision AFTER capturing the snapshot: revision consistency
  // means the old snapshot id is stale and a fresh openQuery serves the new rev.
  const postOps = [{ op: 'upsert', key: 'r000000', value: { label: 'Updated 0', n: 0 } }];
  const newRevRes = await timed('publishRevision', () =>
    stack.installer.applyDelta(REF, postOps, { baseRevision: activeRev, checkpoint: { final: true } }),
  );
  const newRev = newRevRes.datasetRevision;

  let staleRejected = false;
  try {
    await provider.getRows(snapshot.id, { offset: 0, limit: 1 });
  } catch (e) {
    staleRejected = /stale|revision/i.test(String(e));
  }

  const freshSnap = await timed('openQueryAfterPublish', () => provider.openQuery());
  // The old snapshot is stale now; the controller must be moved to the fresh one
  // before any further read (otherwise the provider rightly rejects as stale).
  controller.attachSnapshot(freshSnap.id, freshSnap.revision, freshSnap.totalRows);
  const freshTop = await timed('seekFreshTop', () => controller.seekToRow(0));

  controller.disconnect();
  await stack.store.close();
  persistMetrics();

  return {
    baseRev: installResult.datasetRevision,
    finalRev: newRev,
    deleted,
    manifestRecordCount: manifest?.integrityMetadata?.recordCount ?? null,
    totalAfterTombstones,
    snapshot: { id: snapshot.id, revision: snapshot.revision, totalRows: snapshot.totalRows, totalOptions: snapshot.totalOptions },
    top: {
      rowCount: top?.rows?.length ?? 0,
      firstKey: top?.rows?.[0]?.optionKey ?? null,
      lastKey: top?.rows?.[top.rows.length - 1]?.optionKey ?? null,
    },
    deep: {
      rowCount: deep?.rows?.length ?? 0,
      centerRow: Math.floor(snapshot.totalRows / 2),
      centerKey: deep?.rows?.[0]?.optionKey ?? null,
    },
    end: {
      rowCount: end?.rows?.length ?? 0,
      lastKey: end?.rows?.[end.rows.length - 1]?.optionKey ?? null,
    },
    staleRejected,
    staleSnapshotId,
    fresh: { id: freshSnap.id, revision: freshSnap.revision, totalRows: freshSnap.totalRows },
    freshTopFirst: freshTop?.rows?.[0]?.optionKey ?? null,
    selectedKey: selectionKey ?? null,
  };
};

/**
 * Phase 2 (after reload): open the persisted store WITHOUT reinstalling and
 * verify the snapshot can be read from IndexedDB (persistence/reopen) and that
 * selection identity is preserved in a fresh controller.
 */
window.__phaseReopen = async function (opts) {
  const { selectionKey } = opts ?? {};
  const stack = await openStack();
  const manifest = await timed('reopenManifest', () => stack.hub.getActiveManifest(REF));
  const provider = new DataHubSparseProvider({ hub: stack.hub, ref: REF });
  const snapshot = await timed('reopenOpenQuery', () =>
    provider.openQuery({ selectedFirst: new Set(selectionKey ? [selectionKey] : []) }),
  );
  const controller = new SparseViewportController({
    dataSource: provider,
    geometry: new FixedHeightGeometry(32),
    overscan: 4,
    estimatedRowHeight: 32,
    viewportHeight: () => 320,
  });
  controller.attachSnapshot(snapshot.id, snapshot.revision, snapshot.totalRows);
  if (selectionKey) controller.setSelectedKeys([selectionKey]);

  const deep = await timed('reopenSeekDeep', () =>
    controller.seekToRow(Math.floor(snapshot.totalRows / 2)),
  );
  // Scroll away; selection identity must remain keyed (not positional).
  const far = await timed('reopenSeekFar', () => controller.seekToRow(snapshot.totalRows - 1));
  const selectedStillRetained = selectionKey ? controller.isSelected(selectionKey) : null;
  const selectedInDeep = selectionKey
    ? (deep?.rows ?? []).some((r) => r.optionKey === selectionKey)
    : null;

  controller.disconnect();
  await stack.store.close();
  return {
    reopenedRevision: snapshot.revision,
    activeRevision: manifest?.datasetRevision ?? null,
    totalRows: snapshot.totalRows,
    deeperWindowRowCount: deep?.rows?.length ?? 0,
    farWindowRowCount: far?.rows?.length ?? 0,
    selectedStillRetained,
    selectedInDeep,
    selectionKey: selectionKey ?? null,
  };
};

window.__phaseStats = async function () {
  return {
    metrics: window.__metrics,
  };
};

function persistMetrics() {
  try {
    sessionStorage.setItem('rc-c-metrics', JSON.stringify(window.__metrics));
  } catch { /* storage unavailable */ }
}
function restoreMetrics() {
  try {
    const raw = sessionStorage.getItem('rc-c-metrics');
    if (!raw) return;
    const prev = JSON.parse(raw);
    window.__metrics.latencies = { ...prev.latencies, ...window.__metrics.latencies };
    window.__metrics.violations = [...prev.violations, ...window.__metrics.violations];
    window.__metrics.errors = [...prev.errors, ...window.__metrics.errors];
    window.__metrics.longTasks = [...prev.longTasks, ...window.__metrics.longTasks];
  } catch { /* ignore */ }
}
restoreMetrics();


window.__ready = true;
`;

const HTML = `<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>RC external consumer</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; worker-src 'self'">
</head><body><div id="root">loading</div><script type="module" src="./bundle.js"></script></body></html>`;

async function buildConsumer(root, coreTgz, dataHubTgz) {
  const dir = join(root, 'consumer');
  await mkdir(join(dir, 'src'), { recursive: true });
  const pkg = {
    name: 'smilodon-rc-external-consumer-indexeddb',
    private: true,
    type: 'module',
    dependencies: {
      '@smilodon/core': coreTgz,
      '@smilodon/data-hub': dataHubTgz,
    },
  };
  await writeFile(join(dir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  await writeFile(join(dir, 'src/main.js'), CONSUMER_SOURCE);
  await writeFile(join(dir, 'index.html'), HTML);

  log(`installing candidate tarballs into isolated project ${dir}`);
  run(npmBin, ['install', '--no-audit', '--no-fund', '--install-links'], dir);

  const esbuild = join(repoRoot, 'node_modules', '.bin', 'esbuild');
  log('bundling consumer app with esbuild');
  run(
    esbuild,
    [
      'src/main.js',
      '--bundle',
      '--format=esm',
      '--target=es2022',
      '--outfile=bundle.js',
      '--log-level=warning',
    ],
    dir,
  );
  const bundlePath = join(dir, 'bundle.js');
  if (!existsSync(bundlePath)) throw new Error('bundle.js was not produced');
  return { dir, bundleBytes: (await stat(bundlePath)).size };
}

async function runEngine(engineName, launcher, baseUrl, opts, launchOpts = {}) {
  const browser = await launcher.launch({ headless: true, ...launchOpts });
  const context = await browser.newContext();
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const consoleLog = [];
  page.on('console', (m) => {
    consoleLog.push(`${m.type()}: ${m.text()}`);
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  const out = { engine: engineName, steps: {}, phases: {} };
  try {
    // Phase 1: first boot — install base + tombstoned deltas, seek, selection.
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });
    const phase1 = await page.evaluate((o) => window.__phaseInstall(o), opts);
    out.phases.install = phase1;

    // Reload: IndexedDB persists across navigation in the same context.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 30_000 });
    const phase2 = await page.evaluate((o) => window.__phaseReopen(o), opts);
    out.phases.reopen = phase2;

    const stats = await page.evaluate(() => window.__phaseStats());
    out.metrics = stats.metrics;
    out.consoleErrors = consoleErrors;
    out.pageErrors = pageErrors;
  } catch (error) {
    out.consoleLog = consoleLog;
    out.consoleErrors = consoleErrors;
    out.pageErrors = pageErrors;
    if (error && typeof error === 'object') {
      error.__diag = { consoleLog, consoleErrors, pageErrors };
    }
    throw error;
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
  return out;
}

function classify(result) {
  const failures = [];
  const install = result.phases?.install ?? {};
  const reopen = result.phases?.reopen ?? {};
  if (!(install.top?.rowCount > 0)) failures.push('initial window empty');
  if (!(install.deep?.rowCount > 0)) failures.push('distant (middle) window empty');
  if (!(install.end?.rowCount > 0)) failures.push('end window empty');
  if (install.top?.rowCount > 500) failures.push('window not bounded (top > 500 rows)');
  if (install.deep?.rowCount > 500) failures.push('distant window not bounded (> 500 rows)');
  if (!install.staleRejected) failures.push('stale snapshot after new revision was not rejected');
  if (install.fresh?.revision === install.snapshot?.revision) failures.push('fresh snapshot did not observe new revision');
  if (reopen.activeRevision === null || reopen.activeRevision === undefined) failures.push('persisted manifest absent after reload');
  if (reopen.reopenedRevision !== reopen.activeRevision) failures.push('reopened revision mismatch');
  if (reopen.selectionKey) {
    if (reopen.selectedStillRetained !== true) failures.push('selection identity not retained across update/window');
  }
  if ((result.metrics?.violations ?? []).length > 0) failures.push('CSP violation events observed');
  if ((result.pageErrors ?? []).length > 0) failures.push('page errors observed');
  return failures;
}

async function main() {
  const args = process.argv.slice(2);
  const keep = args.includes('--keep');
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 ? resolve(args[outIdx + 1]) : undefined;
  const tag = argString(args, '--tag') ?? 'candidate';
  const coreTgzArg = argValue(args, '--core-tgz');
  const dataHubTgzArg = argValue(args, '--data-hub-tgz');

  const root = outDir ?? (await mkdtemp(join(tmpdir(), 'smilodon-rc-c-')));
  await mkdir(root, { recursive: true });
  const packsDir = join(root, 'packs');
  await mkdir(packsDir, { recursive: true });

  const coreTgz = coreTgzArg ?? (await packWorkspace('packages/core', packsDir));
  const dataHubTgz = dataHubTgzArg ?? (await packWorkspace('packages/data-hub', packsDir));
  log(`core tarball: ${coreTgz}`);
  log(`data-hub tarball: ${dataHubTgz}`);

  const { dir, bundleBytes } = await buildConsumer(root, coreTgz, dataHubTgz);
  const { server, url } = await serveDirectory(dir);

  // Options: a modest but meaningful dataset with tombstone-heavy deltas.
  const scenarioOpts = {
    total: Number(process.env.RC_C_TOTAL ?? 12000),
    tombstoneDeletes: Number(process.env.RC_C_TOMBSTONES ?? 4000),
    deltaBatches: Number(process.env.RC_C_DELTA_BATCHES ?? 6),
    selectionKey: 'r000042',
  };

  const results = [];
  const playwright = await import('playwright-core');

  try {
    // Chromium via the system Chrome binary (SMILODON_CHROME_PATH) — the
    // Playwright-managed Chromium download is unavailable in this environment.
    const chromePath = process.env.SMILODON_CHROME_PATH ?? '/usr/bin/google-chrome-stable';
    const launchOpts = existsSync(chromePath) ? { executablePath: chromePath } : {};
    results.push(await runEngine('chromium', playwright.chromium, url, scenarioOpts, launchOpts));
  } catch (error) {
    results.push({
      engine: 'chromium',
      error: error instanceof Error ? error.message : String(error),
      phases: {},
      diagnostics: error?.__diag ?? null,
    });
  }

  try {
    // If a proxy is configured in the environment, WebKit may route the local
    // test server through it; launch WebKit without proxy env for loopback traffic.
    const webkitLaunchOpts = {
      env: {
        ...process.env,
        http_proxy: '',
        https_proxy: '',
        HTTP_PROXY: '',
        HTTPS_PROXY: '',
        NO_PROXY: 'localhost,127.0.0.1',
        no_proxy: 'localhost,127.0.0.1',
      },
    };
    results.push(await runEngine('webkit', playwright.webkit, url, scenarioOpts, webkitLaunchOpts));
  } catch (error) {
    results.push({
      engine: 'webkit',
      error: error instanceof Error ? error.message : String(error),
      phases: {},
      diagnostics: error?.__diag ?? null,
    });
  }

  await new Promise((r) => server.close(r));

  for (const r of results) {
    if (r.error) {
      r.classification = `ENVIRONMENT/UNAVAILABLE: ${r.error}`;
      r.passed = false;
      continue;
    }
    const failures = classify(r);
    r.failures = failures;
    r.passed = failures.length === 0;
    r.classification = failures.length === 0 ? 'PASS' : 'FAIL';
  }

  const summary = {
    directive: 'TL-SMILODON-CORE-RELEASE-READINESS-001',
    workstream: 'C — external consumer, IndexedDB + sparse',
    tag,
    artifacts: {
      coreTarball: coreTgz,
      dataHubTarball: dataHubTgz,
      bundleBytes,
    },
    engines: results.map((r) => ({
      engine: r.engine,
      classification: r.classification,
      passed: r.passed,
      failures: r.failures ?? null,
      error: r.error ?? null,
      diagnostics: r.diagnostics ?? null,
    })),
    results,
    passed: results.length > 0 && results.every((r) => r.passed),
  };

  const summaryPath = join(root, `rc-external-consumer-indexeddb-${tag}.json`);
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  log(`results written to ${summaryPath}`);
  process.stdout.write(
    `${JSON.stringify({ passed: summary.passed, engines: summary.engines }, null, 2)}\n`,
  );
  if (!keep && !outDir) {
    // Keep output when asked; we leave summaryPath on disk regardless via --out
    // semantics; remove only the temp root if caller did not request keeping it.
    // We keep packs+consumer for inspection only with --keep.
    await rm(root, { recursive: true, force: true });
  }
  process.exitCode = summary.passed ? 0 : 1;
}

await main();
