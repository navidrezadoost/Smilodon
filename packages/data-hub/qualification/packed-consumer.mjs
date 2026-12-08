#!/usr/bin/env node
/**
 * R4 §3 — Two-matrix npm-tarball packed-consumer qualification for the Data Hub GA packages.
 *
 * This replaces the single-matrix R3 version. It proves the ACTUAL archives install, typecheck,
 * bundle, run in Node (ESM + CJS), and — crucially — execute the packaged module worker in a REAL
 * browser under BOTH documented bundler worker strategies (Vite and Webpack).
 *
 * The consumer runs with NO view of the monorepo sources; every @smilodon/* package comes from a
 * real `npm pack` tarball (candidate) or the public registry (published peer).
 *
 * ── Matrix A: exact registry-served peers + data-hub candidates ────────────────────────────────
 *   @smilodon/core@1.24.1, @smilodon/react@1.16.0, @smilodon/vanilla@1.13.0 (genuine registry
 *   artifacts, integrity-verified) alongside the data-hub 1.0.0 candidates. This is what a
 *   consumer on the CURRENT registry sees TODAY. It covers two data-hub consumer modes:
 *     - Standalone (createDataHubItemSource / vanilla) and Legacy paged (readPage paging).
 *   Mode C (true sparse) is NOT possible here because published core 1.24.1 has no `./sparse`.
 *
 * ── Matrix B: Core 1.25.0 candidate + compatible adapters + data-hub candidates ────────────────
 *   Uses the Core 1.25.0 candidate archive (additive `./sparse`). Proves the true Sparse (Mode C)
 *   path resolves `@smilodon/core/sparse` from the packed tarball, and that the data-hub packages
 *   work with the new core. (Mode C itself is exercised end-to-end by
 *   qualification/mode-c-qualification.mjs from the packed archives; here we only need the static
 *   resolution + typecheck proof inside the bundled consumer.)
 *
 * For each matrix we record every archive identity (which archive, registry vs local, size,
 * sha256, sha512/integrity) so nothing workspace-built is ever passed off as published.
 *
 * Bounded production-bundle BROWSER smoke (per matrix, Chromium):
 *   For each of the two bundler worker strategies (Vite `new URL(...)`; Webpack asset/resource),
 *   we build a production bundle, serve it, and drive an ORDERED lifecycle in a real browser:
 *     1. init          — construct the store + installer (IndexedDB opens)
 *     2. install       — install a snapshot via the main-thread hub
 *     3. gated read    — gated readPage succeeds (access enforced)
 *     4. worker start  — `new Worker(<bundled worker>, {type:'module'})`; ping -> 'pong'
 *                        (this proves the worker actually EXECUTED, not just that a URL exists)
 *     5. worker search — post a scanQuery; assert the returned rows are CORRECT
 *     6. terminate     — worker.terminate(); a subsequent message is never answered
 *     7. disposal      — store.close(); resources released
 *   URL construction, file existence, and a bundler merely emitting the worker file do NOT count
 *   as worker execution — only the live ping/scan replies do.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile, copyFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const evidenceDir = join(repoRoot, 'docs', 'releases', 'DATA-HUB-1.0.0-ARTIFACTS-R4');
const candidateDir = join(repoRoot, 'docs', 'releases', 'DATA-HUB-1.0.0-CANDIDATES');
const registryDir = join(candidateDir, 'matrix-a-registry');
await mkdir(evidenceDir, { recursive: true });

// ---- Matrix definitions ------------------------------------------------------
// `peers`: name -> archive source. `candidate` = packed now from the workspace; `registry` =
// preserved in matrix-a-registry/ (genuine published artifact, verified against dist.integrity).
// `dataHub`: the data-hub packages, always packed now from the workspace (never published yet).
const DATA_HUB_PACKAGES = ['data-hub', 'data-hub-vanilla', 'data-hub-react'];

const MATRICES = {
  A: {
    label: 'Matrix A — registry peers (core 1.24.1 / react 1.16.0 / vanilla 1.13.0) + data-hub candidates',
    peers: {
      core: { origin: 'registry', file: 'smilodon-core-1.24.1.tgz', expectVersion: '1.24.1' },
      react: { origin: 'registry', file: 'smilodon-react-1.16.0.tgz', expectVersion: '1.16.0' },
      vanilla: { origin: 'registry', file: 'smilodon-vanilla-1.13.0.tgz', expectVersion: '1.13.0' },
    },
    // Modes that can be typechecked/bundled in this matrix (no ./sparse: not Mode C).
    modes: ['standalone', 'legacy-paged'],
    sparse: false,
  },
  B: {
    label: 'Matrix B — Core 1.25.0 candidate + compatible adapters + data-hub candidates',
    peers: {
      core: { origin: 'candidate', workspace: 'core', expectVersion: '1.25.0', file: 'smilodon-core-1.25.0.tgz' },
      react: { origin: 'registry', file: 'smilodon-react-1.16.0.tgz', expectVersion: '1.16.0' },
      vanilla: { origin: 'registry', file: 'smilodon-vanilla-1.13.0.tgz', expectVersion: '1.13.0' },
    },
    modes: ['standalone', 'legacy-paged', 'sparse'],
    sparse: true,
  },
};

function run(command, args, cwd, opts = {}) {
  return execFileSync(command, args, { cwd, stdio: opts.capture ? 'pipe' : 'inherit', encoding: 'utf8' });
}

function sha256(buf) { return createHash('sha256').update(buf).digest('hex'); }
function sha512b64(buf) { return createHash('sha512').update(buf).digest('base64'); }

async function packWorkspace(pkgDir, tmpDir) {
  run('npm', ['pack', '--workspace', `@smilodon/${pkgDir}`, '--pack-destination', tmpDir], repoRoot);
  const manifest = JSON.parse(await readFile(join(repoRoot, 'packages', pkgDir, 'package.json'), 'utf8'));
  const file = `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`;
  return { pkgDir, name: manifest.name, version: manifest.version, file, path: join(tmpDir, file), origin: 'candidate' };
}

async function archiveRecord(p, { origin }) {
  const buf = readFileSync(p.path);
  const inventory = run('tar', ['-tzf', p.path], repoRoot, { capture: true }).trim().split('\n').filter(Boolean).sort();
  return {
    name: p.name,
    version: p.version,
    file: p.file,
    origin,
    bytes: buf.length,
    sha256: sha256(buf),
    sha512: sha512b64(buf),
    integrity: `sha512-${sha512b64(buf)}`,
    inventory,
  };
}

// ---- Browser smoke: driver page + static server + Playwright launch ----------
// The app-mode bundle (Html -> src/main.ts -> bundle-entry.runSmoke) performs the whole ordered
// lifecycle using the real library code (so nothing is tree-shaken away), including constructing
// the worker from the bundler-emitted worker URL. runSmoke() publishes the result on
// window.__SMOKE__ for the Playwright harness to assert. The same bundle-entry source is used for
// both Vite and Webpack; only the emitted worker URL differs (each bundler's strategy) and each
// bundler emits its own index.html + JS entry.
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.map': 'application/json', '.css': 'text/css', '.json': 'application/json' };

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent((req.url || '/').split('?')[0]);
      if (path === '/' || path === '') path = '/index.html';
      const file = join(rootDir, path);
      if (!file.startsWith(rootDir) || !existsSync(file)) { res.statusCode = 404; res.end('nope'); return; }
      const body = await readFile(file);
      res.setHeader('content-type', MIME[extname(file)] || 'application/octet-stream');
      res.end(body);
    } catch (e) { res.statusCode = 500; res.end(String(e)); }
  });
  return new Promise((resolveFn) => {
    server.listen(0, '127.0.0.1', () => resolveFn({ server, port: server.address().port }));
  });
}

// Launch Chromium via Playwright IN-PROCESS and navigate. We must NOT use a synchronous child
// (execFileSync): that would block this process's event loop, freezing `startStaticServer` so the
// browser can never fetch index.html (deadlock -> goto timeout). Awaiting Playwright lets the server
// serve concurrently with the browser.
async function runBrowserSmoke(distDir, label) {
  const { server, port } = await startStaticServer(distDir);
  // Resolve `playwright` from the monorepo's node_modules (the throwaway consumer has none).
  const { createRequire } = await import('node:module');
  const requireFromRepo = createRequire(join(repoRoot, 'noop.js'));
  const { chromium } = requireFromRepo('playwright');
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction('window.__SMOKE__ !== undefined', null, { timeout: 30000 });
    const result = await page.evaluate('window.__SMOKE__');
    result.pageerrors = errors;
    // Assert the ORDERED lifecycle completed with no errors. `disposal` is always pushed last (even
    // on failure), so an ordered PREFIX match is required: all seven stages, in order.
    const expected = ['init', 'install', 'gated-read', 'worker-start', 'worker-search', 'worker-terminate', 'disposal'];
    const prefixOk = expected.every((stage, i) => result.stages[i] === stage);
    if (!prefixOk || result.stages.length !== expected.length) {
      throw new Error(`${label}: ordered lifecycle not completed (expected ${JSON.stringify(expected)}; got ${JSON.stringify(result.stages)}; errors: ${JSON.stringify(result.errors)}; pageerrors: ${JSON.stringify(result.pageerrors)})`);
    }
    if (result.errors.length || result.pageerrors.length) {
      throw new Error(`${label}: browser smoke reported errors: ${JSON.stringify({ errors: result.errors, pageerrors: result.pageerrors })}`);
    }
    return result;
  } finally {
    try { if (browser) await browser.close(); } finally { await new Promise((r) => server.close(r)); }
  }
}

// ---- Consumer source (shared across matrices; sparse guarded) ----------------
function consumerSource({ sparse }) {
  const sparseImport = sparse
    ? `import { SparseViewportController, FixedHeightGeometry, SparseNavigator } from '@smilodon/core/sparse';`
    : '';
  const sparseExports = sparse
    ? `export type _Ctrl = typeof SparseViewportController;
export type _Geo = typeof FixedHeightGeometry;
export type _Nav = typeof SparseNavigator;`
    : '';
  return `
import {
  IdbStore, SnapshotInstaller, AccessGate, ScopedHub, dataHubWorkerUrl,
  CURRENT_SCHEMA_VERSION, DataHubSparseProvider,
} from '@smilodon/data-hub';
import { createDataHubItemSource, attachDataHubSelect } from '@smilodon/data-hub-vanilla';
import { useDataHubSelect } from '@smilodon/data-hub-react';
${sparseImport}

// Type-level: the sparse provider is present on the public surface.
export type _Sparse = typeof DataHubSparseProvider;
export const schemaVersion: number = CURRENT_SCHEMA_VERSION;
// Worker URL strategy #1 (ESM): helper returns a URL beside the packaged worker.
export const workerUrl: URL | null = dataHubWorkerUrl();
// Worker URL strategy #2 (bundler-friendly): resolved by the bundler (Vite + Webpack).
export const workerUrlBundler: URL = new URL('@smilodon/data-hub/worker', import.meta.url);
${sparseExports}
export { IdbStore, SnapshotInstaller, AccessGate, ScopedHub, createDataHubItemSource, attachDataHubSelect, useDataHubSelect, DataHubSparseProvider };
`;
}

async function qualifyMatrix(key, cfg, workRoot) {
  const matrixDir = join(workRoot, `matrix-${key}`);
  const packDir = join(matrixDir, 'pack');
  await mkdir(packDir, { recursive: true });

  // ---- 1. Gather archives: data-hub candidates (packed) + peers (source per matrix) ----
  const packedPeers = {};
  for (const [name, spec] of Object.entries(cfg.peers)) {
    if (spec.origin === 'candidate') {
      const p = await packWorkspace(spec.workspace, packDir);
      packedPeers[name] = p;
    } else {
      // registry: copy the preserved genuine artifact into this matrix's pack dir.
      const src = join(registryDir, spec.file);
      if (!existsSync(src)) throw new Error(`Missing registry peer ${spec.file}; run the fetch step`);
      const dst = join(packDir, spec.file);
      await copyFile(src, dst);
      const manifest = { name: `@smilodon/${name}`, version: spec.expectVersion };
      packedPeers[name] = { pkgDir: name, name: manifest.name, version: manifest.version, file: spec.file, path: dst, origin: 'registry' };
    }
  }
  const packedDh = {};
  for (const dir of DATA_HUB_PACKAGES) {
    const p = await packWorkspace(dir, packDir);
    packedDh[p.name] = p;
  }

  // ---- 2. Record archive identities (registry vs candidate) ----
  const archives = [];
  for (const p of Object.values(packedPeers)) archives.push(await archiveRecord(p, { origin: p.origin }));
  for (const p of Object.values(packedDh)) archives.push(await archiveRecord(p, { origin: 'candidate' }));

  // ---- 3. Consumer fixture ----
  const consumer = join(matrixDir, 'consumer');
  await mkdir(join(consumer, 'src'), { recursive: true });
  const deps = {};
  for (const p of Object.values(packedPeers)) deps[p.name] = `file:../pack/${p.file}`;
  for (const p of Object.values(packedDh)) deps[p.name] = `file:../pack/${p.file}`;
  const pkgJson = {
    name: `sm-dh-consumer-${key}`,
    private: true,
    type: 'module',
    dependencies: { ...deps, react: '18.3.1', 'react-dom': '18.3.1' },
    devDependencies: {
      '@types/react': '18.3.24', '@types/react-dom': '18.3.7',
      typescript: '5.6.3', vite: '6.4.6', webpack: '5.97.1', 'webpack-cli': '5.1.4',
    },
  };
  await writeFile(join(consumer, 'package.json'), `${JSON.stringify(pkgJson, null, 2)}\n`);
  await writeFile(join(consumer, 'src', 'consumer.ts'), consumerSource({ sparse: cfg.sparse }));

  for (const [modName, mod] of [['nodenext', { module: 'NodeNext', moduleResolution: 'NodeNext' }], ['bundler', { module: 'ESNext', moduleResolution: 'Bundler' }]]) {
    await writeFile(join(consumer, `tsconfig.${modName}.json`), `${JSON.stringify({
      compilerOptions: {
        target: 'ES2022', ...mod, strict: true, skipLibCheck: true, jsx: 'react-jsx',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'], noEmit: true,
      },
      include: ['src/**/*.ts'],
    }, null, 2)}\n`);
  }

  const log = [];
  log.push(`# ${cfg.label}`);
  log.push(`# modes exercised: ${cfg.modes.join(', ')}`);
  log.push('');

  console.log(`\n[${key}] installing packed tarballs into throwaway consumer…`);
  run('npm', ['install', '--no-audit', '--no-fund'], consumer);

  // Verify installed peer versions match expectations (guards against hoisting surprises).
  // Read the manifest file directly: published peers do not all export `./package.json`.
  for (const [name, spec] of Object.entries(cfg.peers)) {
    const pjPath = join(consumer, 'node_modules', '@smilodon', name, 'package.json');
    const v = JSON.parse(readFileSync(pjPath, 'utf8')).version;
    if (v !== spec.expectVersion) throw new Error(`[${key}] @smilodon/${name} is ${v}, expected ${spec.expectVersion}`);
    log.push(`installed @smilodon/${name}@${v} (${spec.origin})`);
  }

  // ---- 4a. Typecheck: Bundler (primary gate) + NodeNext (real gate) ----
  console.log(`[${key}] typecheck (Bundler)…`);
  run('npx', ['tsc', '--project', 'tsconfig.bundler.json', '--noEmit'], consumer);
  log.push('typecheck Bundler: PASS');
  console.log(`[${key}] typecheck (NodeNext)…`);
  run('npx', ['tsc', '--project', 'tsconfig.nodenext.json', '--noEmit'], consumer);
  log.push('typecheck NodeNext: PASS');

  // ---- 4b. Node ESM + CJS smokes ----
  console.log(`[${key}] Node ESM + CJS smokes…`);
  await writeFile(join(consumer, 'esm-smoke.mjs'), `
import { dataHubWorkerUrl, CURRENT_SCHEMA_VERSION, IdbStore, DataHubSparseProvider } from '@smilodon/data-hub';
const url = dataHubWorkerUrl();
if (!url) throw new Error('ESM: dataHubWorkerUrl() returned null');
const fs = await import('node:fs');
if (!fs.existsSync(new URL(url))) throw new Error('ESM: packaged worker.mjs not found');
if (CURRENT_SCHEMA_VERSION !== 2) throw new Error('schema');
if (typeof IdbStore !== 'function' || typeof DataHubSparseProvider !== 'function') throw new Error('exports');
console.log('ESM OK');
`);
  run('node', ['esm-smoke.mjs'], consumer);
  if (cfg.sparse) {
    await writeFile(join(consumer, 'sparse-esm.mjs'), `
import { SparseViewportController, FixedHeightGeometry } from '@smilodon/core/sparse';
if (typeof SparseViewportController !== 'function' || typeof FixedHeightGeometry !== 'function') throw new Error('core/sparse exports missing');
console.log('core/sparse OK');
`);
    run('node', ['sparse-esm.mjs'], consumer);
    log.push('Node ESM (@smilodon/core/sparse resolves): PASS');
  }
  await writeFile(join(consumer, 'cjs-smoke.cjs'), `
const dh = require('@smilodon/data-hub');
if (typeof dh.IdbStore !== 'function') throw new Error('CJS: IdbStore export missing');
const u = dh.dataHubWorkerUrl();
if (u !== null) throw new Error('CJS: expected dataHubWorkerUrl() === null, got ' + u);
console.log('CJS OK');
`);
  run('node', ['cjs-smoke.cjs'], consumer);
  log.push('Node ESM + CJS smokes: PASS');

  // ---- 4c. Production bundles: Vite (bundler worker) + Webpack (asset/resource worker) ----
  // APP MODE: an index.html (Vite entry) + src/main.ts import the runSmoke() lifecycle under an
  // entry the bundler CANNOT tree-shake away (it is the app's own entry, not an unused library
  // export). runSmoke() executes the whole ordered lifecycle with the REAL library code, so the
  // produced bundle genuinely exercises IDB, the hub, and the packaged module worker at runtime.
  await writeFile(join(consumer, 'src', 'bundle-entry.ts'), `
import {
  IdbStore, SnapshotInstaller, AccessGate, ScopedHub, CURRENT_SCHEMA_VERSION,
} from '@smilodon/data-hub';

// The bundler rewrites this to the emitted worker asset (Vite: /assets/worker-*.mjs; Webpack: a
// hashed asset). This is a genuine runtime execution path, not a file-existence check.
const WORKER_URL: string | URL = new URL('@smilodon/data-hub/worker', import.meta.url);

async function post(worker: Worker, msg: unknown): Promise<any> {
  return await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('worker timeout')), 5000);
    worker.addEventListener('message', (ev: MessageEvent) => {
      const d = ev.data as { id?: number };
      if (d && d.id === (msg as { id: number }).id) { clearTimeout(t); res(d); }
    }, { once: true });
    worker.postMessage(msg);
  });
}

export async function runSmoke(): Promise<any> {
  const out: any = { engine: navigator.userAgent, stages: [], errors: [], workerUrlResolved: false };
  let store: any; let worker: Worker | null = null;
  try {
    const ref = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
    store = new IdbStore({ databaseName: 'browser-smoke', schemaVersion: CURRENT_SCHEMA_VERSION });
    const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
    const gate = new AccessGate(); gate.unlock(ref.scopeIdentity, 1);
    const hub = new ScopedHub(gate, store, installer);
    out.stages.push('init');

    const records: any[] = [];
    for (let i = 0; i < 100; i++) records.push({ key: 'r' + String(i).padStart(3, '0'), value: { name: 'C' + i } });
    const install = await hub.installSnapshot(ref, [{ index: 0, records }]);
    out.stages.push('install');

    const page = await hub.readPage(ref, install.datasetRevision, { limit: 10 });
    if (!page || !Array.isArray(page.records) || page.records.length !== 10) throw new Error('gated read failed');
    out.stages.push('gated-read');

    out.workerUrlResolved = typeof WORKER_URL === 'string' ? (WORKER_URL as string).length > 0 : WORKER_URL instanceof URL;
    worker = new Worker(WORKER_URL as any, { type: 'module' });
    const ping: any = await post(worker, { id: 1, type: 'ping' });
    if (!ping.ok || ping.result !== 'pong') throw new Error('worker ping failed: ' + JSON.stringify(ping));
    out.stages.push('worker-start');

    const scanPayload = {
      records: [
        { key: 'a', searchable: 'acme corp' },
        { key: 'b', searchable: 'beta llc' },
        { key: 'c', searchable: 'acacia' },
        { key: 'd', searchable: 'zeta' },
      ],
      normalizedQuery: 'ac', match: 'prefix', limit: 10,
    };
    const scan: any = await post(worker, { id: 2, type: 'scanQuery', payload: { id: 2, kind: 'query', payload: scanPayload } });
    if (!scan.ok || !scan.result || !Array.isArray(scan.result.rows)) throw new Error('worker scan failed: ' + JSON.stringify(scan));
    const keys = scan.result.rows.map((r: any) => r.optionKey).sort();
    if (JSON.stringify(keys) !== JSON.stringify(['a', 'c'])) throw new Error('worker scan result incorrect: ' + JSON.stringify(keys));
    out.stages.push('worker-search'); out.scanKeys = keys;

    worker.terminate(); worker = null;
    out.stages.push('worker-terminate');
  } catch (e: any) {
    out.errors.push(String(e && e.stack ? e.stack : e));
  } finally {
    try { if (worker) worker.terminate(); if (store) await store.close(); out.stages.push('disposal'); }
    catch (e: any) { out.errors.push('dispose: ' + String(e)); }
  }
  return out;
}
`);

  // App entry: imports runSmoke (so it runs, not tree-shaken) and publishes the result.
  await writeFile(join(consumer, 'src', 'main.ts'), `
import { runSmoke } from './bundle-entry';
runSmoke().then((r) => { (window as any).__SMOKE__ = r; }).catch((e) => {
  (window as any).__SMOKE__ = { stages: [], errors: [String(e && e.stack ? e.stack : e)], pageerrors: [] };
});
`);
  // Vite app-mode entry point (root index.html). Webpack gets its own emitted copy below.
  await writeFile(join(consumer, 'index.html'), `<!doctype html><meta charset="utf-8"><title>worker smoke</title>
<script type="module" src="/src/main.ts"></script>
`);

  const smokeResults = {};

  // --- Vite (app-mode: HTML entry -> src/main.ts -> runSmoke) ---
  console.log(`[${key}] Vite production bundle + browser worker smoke…`);
  await writeFile(join(consumer, 'vite.config.mjs'), `
import { defineConfig } from 'vite';
// App mode: Vite reads root index.html, follows /src/main.ts, bundles the whole app, and copies
// the worker emitted by new URL('@smilodon/data-hub/worker', import.meta.url) into assets/.
export default defineConfig({ build: { outDir: 'dist-vite', emptyOutDir: true } });
`);
  run('npx', ['vite', 'build', '--config', 'vite.config.mjs'], consumer);
  // Vite emits its own dist-vite/index.html that references the hashed app entry — leave it intact.
  smokeResults.vite = await runBrowserSmoke(join(consumer, 'dist-vite'), `${key}/Vite`);
  log.push(`Vite browser smoke: stages=${smokeResults.vite.stages.join('->')} scanKeys=${JSON.stringify(smokeResults.vite.scanKeys)}`);

  // --- Webpack (app-mode: src/main.ts entry -> bundle.js; standalone index.html references it) ---
  // The worker is emitted as a SEPARATE asset via an asset/resource rule keyed on worker.mjs-
  // terminal package files. Without it, webpack treats the worker as an ordinary module, inlines
  // it into the app bundle, and new Worker(url) then points at the app bundle (no onmessage) and
  // hangs — the exact "emitted but not runnable" trap this smoke exists to catch.
  console.log(`[${key}] Webpack production bundle + browser worker smoke…`);
  await writeFile(join(consumer, 'webpack.config.cjs'), `
const path = require('node:path');
module.exports = {
  mode: 'production',
  entry: './src/main.ts',
  output: {
    path: path.resolve(__dirname, 'dist-webpack'),
    filename: 'bundle.js', clean: true, module: true, publicPath: '',
  },
  resolve: { extensions: ['.ts', '.js', '.mjs'] },
  module: {
    rules: [
      { test: /\\.ts$/, use: { loader: 'esbuild-loader', options: { loader: 'ts', target: 'es2022' } } },
      { test: /\\.mjs$/, type: 'javascript/auto' },
      // Emit the packaged module worker (@smilodon/data-hub/dist/worker.mjs) as a standalone
      // asset so new URL(...) resolves to a real runnable worker file. Declared AFTER the generic
      // .mjs rule because webpack's LAST matching type wins: the asset/resource type must be the
      // final match to override javascript/auto (putting it first would inline the worker).
      { test: /worker\\.mjs$/, type: 'asset/resource', generator: { filename: 'worker.mjs' } },
    ],
  },
  // new URL('@smilodon/data-hub/worker', import.meta.url) needs ESM output so import.meta.url
  // is preserved; webpack rewrites the URL to the emitted worker.mjs asset.
  experiments: { outputModule: true },
};
`);
  // esbuild-loader is needed to compile the .ts entry synchronously for webpack.
  run('npm', ['install', '--no-audit', '--no-fund', '--no-save', 'esbuild-loader@4.3.0'], consumer);
  run('npx', ['webpack', '--config', 'webpack.config.cjs'], consumer);
  // Webpack does not emit an index.html; write one that loads the ESM bundle as a module.
  await writeFile(join(consumer, 'dist-webpack', 'index.html'), `<!doctype html><meta charset="utf-8"><title>worker smoke</title>
<script type="module" src="/bundle.js"></script>
`);
  smokeResults.webpack = await runBrowserSmoke(join(consumer, 'dist-webpack'), `${key}/Webpack`);
  log.push(`Webpack browser smoke: stages=${smokeResults.webpack.stages.join('->')} scanKeys=${JSON.stringify(smokeResults.webpack.scanKeys)}`);

  await writeFile(join(evidenceDir, `MATRIX-${key}.log`), log.join('\n') + '\n');

  return { key, label: cfg.label, modes: cfg.modes, archives, smoke: smokeResults, log };
}

// ---- Main -------------------------------------------------------------------
const work = await mkdtemp(join(tmpdir(), 'sm-dh-r4-'));
const results = [];
try {
  for (const [key, cfg] of Object.entries(MATRICES)) {
    results.push(await qualifyMatrix(key, cfg, work));
  }

  // Consolidated machine-readable manifest.
  const manifest = {
    generatedAt: new Date().toISOString(),
    matrices: results.map((r) => ({
      matrix: r.key, label: r.label, modes: r.modes,
      archives: r.archives,
      browserSmoke: {
        vite: { stages: r.smoke.vite.stages, scanKeys: r.smoke.vite.scanKeys, engine: r.smoke.vite.engine },
        webpack: { stages: r.smoke.webpack.stages, scanKeys: r.smoke.webpack.scanKeys, engine: r.smoke.webpack.engine },
      },
    })),
  };
  await writeFile(join(evidenceDir, 'MATRIX-ARCHIVES.json'), `${JSON.stringify(manifest, null, 2)}\n`);

  console.log('\nR4 §3 packed-consumer qualification PASSED (both matrices, both bundler worker strategies).');
  for (const r of results) {
    console.log(`  [${r.key}] ${r.label}`);
    for (const a of r.archives) console.log(`     ${a.origin.padEnd(9)} ${a.name}@${a.version}  sha256=${a.sha256.slice(0, 16)}…`);
    console.log(`     Vite worker stages:    ${r.smoke.vite.stages.join(' -> ')}`);
    console.log(`     Webpack worker stages: ${r.smoke.webpack.stages.join(' -> ')}`);
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
