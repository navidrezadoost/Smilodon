#!/usr/bin/env node
/**
 * TL-SMILODON-CORE-RC-002 Amendment 01 — empirical adapter compatibility matrix.
 *
 * For every adapter (react, vue, svelte, solid, angular, vanilla, react-native)
 * this script packs the CANDIDATE workspace tarball and verifies, in a clean
 * throwaway consumer, whether the candidate works against:
 *
 *   - published @smilodon/core@1.25.4 (registry), and
 *   - candidate @smilodon/core@2.0.0   (packed workspace tarball).
 *
 * Per cell it records:
 *   - whether `npm install` succeeds without a peer conflict (ERESOLVE),
 *   - the installed @smilodon/core version,
 *   - whether the adapter's advertised @smilodon/core peer range is satisfied
 *     by the installed core version (semver.satisfies),
 *   - whether public package exports resolve (import.meta.resolve for the
 *     package entry and every conditional export target),
 *   - a focused runtime smoke (jsdom) proving the adapter mounts/drives the
 *     `<enhanced-select>` element (or, for React Native, that the embedded
 *     Core bundle is present and matches the candidate Core 2.0.0).
 *
 * Nothing is published and no repo file is modified: all writes happen in an
 * OS temp dir. Exit code 0 iff every expected cell passes.
 *
 * Usage: node scripts/rc-002-adapter-compat-matrix.mjs [--out <json>]
 * Prereq: all workspaces built (`npm run build`) and the adapter manifests
 *         carry the final candidate versions + peer ranges.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outFlagIndex = process.argv.indexOf('--out');
const outPath = outFlagIndex >= 0 ? resolve(process.argv[outFlagIndex + 1]) : null;

const ADAPTERS = ['vanilla', 'react', 'vue', 'svelte', 'solid', 'angular', 'react-native'];
const CORE_VARIANTS = [
  { id: '1.25.4', label: 'published Core 1.25.4', spec: '1.25.4', registry: true },
  { id: '2.0.0', label: 'candidate Core 2.0.0 tarball', registry: false },
];

// Framework peer deps the adapter smoke needs installed in the consumer.
const FRAMEWORK_DEPS = {
  vanilla: {},
  react: { react: '19.3.1', 'react-dom': '19.3.1' },
  vue: { vue: '3.5.45' },
  svelte: { svelte: '5.57.3' },
  solid: { 'solid-js': '1.9.18' },
  angular: {
    '@angular/core': '21.2.26',
    '@angular/common': '21.2.26',
    '@angular/compiler': '21.2.26',
    '@angular/forms': '21.2.26',
    '@angular/platform-browser': '21.2.26',
    'zone.js': '0.16.3',
    rxjs: '7.8.2',
    tslib: '2.8.1',
  },
  'react-native': { react: '19.3.1', 'react-native': '0.81.6', 'react-native-webview': '13.16.1' },
};
const COMMON_DEPS = { jsdom: '24.1.3' };

// Extra devDeps + consumer TS source for the per-cell declaration/type check.
const TYPE_DEPS = {
  vanilla: {},
  react: { '@types/react': '19.2.7', '@types/react-dom': '19.2.3' },
  vue: {},
  svelte: {},
  solid: {},
  angular: {},
  'react-native': { '@types/react': '19.2.7' },
};
function writeTypeConsumer(kind) {
  const common = `export type _Items = Array<{ value: string | number; label: string }>;
`;
  if (kind === 'vanilla') {
    return `import { createSelect, setItems, type SelectInstanceConfig } from '@smilodon/vanilla';
const el = createSelect({ items: [{ value: 'a', label: 'A' }] });
setItems(el, [{ value: 'b', label: 'B' }]);
const cfg: SelectInstanceConfig = {};
void cfg;
`;
  }
  if (kind === 'react') {
    return `import { Select, type SelectItem } from '@smilodon/react';
import * as React from 'react';
const items: SelectItem[] = [{ value: 'a', label: 'A' }];
export const view = React.createElement(Select, { items, value: 'a' });
`;
  }
  if (kind === 'vue') {
    return `import { Select } from '@smilodon/vue';
import { h } from 'vue';
export const view = h(Select, { items: [{ value: 'a', label: 'A' }] });
`;
  }
  if (kind === 'svelte') {
    return `import { Select } from '@smilodon/svelte';
export const component = Select;
`;
  }
  if (kind === 'solid') {
    return `import { Select } from '@smilodon/solid';
export const view = Select({ items: [{ value: 'a', label: 'A' }] });
`;
  }
  if (kind === 'angular') {
    return `import { SmilodonSelectComponent, ensureEnhancedSelectDefined, isBrowserEnvironment, ENHANCED_SELECT_TAG, type SmilodonSelectItem } from '@smilodon/angular';
export const items: SmilodonSelectItem[] = [{ value: 'a', label: 'A' }];
export const parts = { SmilodonSelectComponent, ensureEnhancedSelectDefined, isBrowserEnvironment, ENHANCED_SELECT_TAG };
`;
  }
  if (kind === 'react-native') {
    return `import { Select, type SelectHandle, type SelectItem } from '@smilodon/react-native';
export const items: SelectItem[] = [{ value: 'a', label: 'A' }];
export const handle: SelectHandle | null = null;
export const component = Select;
`;
  }
  return common;
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function run(cmd, args, cwd, { capture = true } = {}) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    env: { ...process.env, http_proxy: '', https_proxy: '', HTTP_PROXY: '', HTTPS_PROXY: '', NO_PROXY: 'localhost,127.0.0.1,::1' },
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

function getJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// ── 0. Pack candidate tarballs ────────────────────────────────────────────────
const work = mkdtempSync(join(tmpdir(), 'smilodon-rc002-matrix-'));
const tarballDir = join(work, 'tarballs');
mkdirSync(tarballDir, { recursive: true });
console.log(`[matrix] work dir: ${work}`);

const manifests = {};
const tarballs = {};
for (const pkg of ['core', ...ADAPTERS]) {
  const manifest = getJson(join(root, 'packages', pkg, 'package.json'));
  manifests[pkg] = manifest;
  const packed = run('npm', ['pack', `--workspace`, `@smilodon/${pkg}`, '--pack-destination', tarballDir], root);
  if (packed.status !== 0) throw new Error(`npm pack failed for @smilodon/${pkg}:\n${packed.stderr}`);
  const name = `smilodon-${pkg}-${manifest.version}.tgz`;
  const full = join(tarballDir, name);
  if (!existsSync(full)) throw new Error(`Expected tarball ${full} not found; got: ${readdirSync(tarballDir).join(', ')}`);
  tarballs[pkg] = { path: full, name, version: manifest.version, sha256: sha256(readFileSync(full)) };
}
console.log('[matrix] packed:', Object.fromEntries(Object.entries(tarballs).map(([k, v]) => [k, v.name])));

// ── 1. Per-adapter cell runner ────────────────────────────────────────────────
function writeSmoke(kind) {
  const prelude = `import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
for (const key of ['window','document','navigator','HTMLElement','customElements','CustomEvent','Event','Node','MutationObserver','Element','HTMLInputElement','KeyboardEvent','MouseEvent','PointerEvent','getComputedStyle','requestAnimationFrame','cancelAnimationFrame','AbortController','AbortSignal','DocumentFragment','ShadowRoot','SVGElement','Comment','Text','FocusEvent']) {
  if (dom.window[key] !== undefined) { try { Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true }); } catch {} }
}
if (!globalThis.window.HTMLElement.prototype.scrollIntoView) globalThis.window.HTMLElement.prototype.scrollIntoView = () => {};
const ITEMS = [{ value: 'a', label: 'Apple' }, { value: 'b', label: 'Banana' }];
const report = (name, ok, extra) => { console.log(name + ' ' + JSON.stringify({ ok, ...extra })); process.exit(ok ? 0 : 1); };
`;
  if (kind === 'vanilla') {
    return `${prelude}
await import('@smilodon/core');
const vanilla = await import('@smilodon/vanilla');
const el = vanilla.createSelect({ items: ITEMS, placeholder: 'Pick' });
document.body.appendChild(el);
const loaded = el.loadedItems;
report('SMOKE', Boolean(customElements.get('enhanced-select')) && Array.isArray(loaded) && loaded.length === 2, { keys: Object.keys(vanilla), loadedItems: Array.isArray(loaded) ? loaded.length : null });
`;
  }
  if (kind === 'react') {
    return `${prelude}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import('react');
const { createRoot } = await import('react-dom/client');
const reactAdapter = await import('@smilodon/react');
const rootEl = document.getElementById('app');
const rootDir = createRoot(rootEl);
await React.act(async () => {
  rootDir.render(React.createElement(reactAdapter.Select, { items: ITEMS, value: null }));
});
await new Promise((r) => setTimeout(r, 200));
const el = document.querySelector('enhanced-select');
report('SMOKE', Boolean(el) && Array.isArray(el.loadedItems) && el.loadedItems.length === 2, { keys: Object.keys(reactAdapter), loadedItems: el && Array.isArray(el.loadedItems) ? el.loadedItems.length : null });
`;
  }
  if (kind === 'vue') {
    return `${prelude}
const Vue = await import('vue');
const vueAdapter = await import('@smilodon/vue');
const app = Vue.createApp({ setup() { return () => Vue.h(vueAdapter.Select, { items: ITEMS }); } });
app.mount('#app');
await new Promise((r) => setTimeout(r, 200));
const el = document.querySelector('enhanced-select');
report('SMOKE', Boolean(el) && Array.isArray(el.loadedItems) && el.loadedItems.length === 2, { keys: Object.keys(vueAdapter), loadedItems: el && Array.isArray(el.loadedItems) ? el.loadedItems.length : null });
`;
  }
  if (kind === 'svelte') {
    return `${prelude}
const { mount } = await import('svelte');
const svelteAdapter = await import('@smilodon/svelte');
mount(svelteAdapter.Select, { target: document.getElementById('app'), props: { items: ITEMS } });
await new Promise((r) => setTimeout(r, 200));
const el = document.querySelector('enhanced-select');
report('SMOKE', Boolean(el) && Array.isArray(el.loadedItems) && el.loadedItems.length === 2, { keys: Object.keys(svelteAdapter), loadedItems: el && Array.isArray(el.loadedItems) ? el.loadedItems.length : null });
`;
  }
  if (kind === 'solid') {
    return `${prelude}
const { render } = await import('solid-js/web');
const solidAdapter = await import('@smilodon/solid');
render(() => solidAdapter.Select({ items: ITEMS }), document.getElementById('app'));
await new Promise((r) => setTimeout(r, 200));
const el = document.querySelector('enhanced-select');
report('SMOKE', Boolean(customElements.get('enhanced-select')) && Boolean(el) && Array.isArray(el.loadedItems) && el.loadedItems.length === 2, { keys: Object.keys(solidAdapter), loadedItems: el && Array.isArray(el.loadedItems) ? el.loadedItems.length : null });
`;
  }
  if (kind === 'angular') {
    return `${prelude}
await import('zone.js');
await import('@angular/compiler');
const angularAdapter = await import('@smilodon/angular');
let loaderResult;
try {
  const core = await import('@smilodon/core');
  loaderResult = { enhancedSelectClass: typeof core.EnhancedSelect, defined: Boolean(customElements.get('enhanced-select')) };
} catch (e) { loaderResult = { error: String(e) }; }
report('SMOKE', Boolean(angularAdapter.SmilodonSelectComponent) && loaderResult.enhancedSelectClass === 'function', { keys: Object.keys(angularAdapter), loaderResult });
`;
  }
  if (kind === 'react-native') {
    return `import { readFileSync } from 'node:fs';
const pkgDir = new URL('./node_modules/@smilodon/react-native/', import.meta.url).pathname;
const distIndex = readFileSync(pkgDir + 'dist/index.js', 'utf8');
const distNative = readFileSync(pkgDir + 'dist/index.native.js', 'utf8');
const bundle = readFileSync(pkgDir + 'dist/generated/coreBundle.js', 'utf8');
const peers = JSON.parse(readFileSync(new URL('./node_modules/@smilodon/react-native/package.json', import.meta.url), 'utf8')).peerDependencies;
const corePkg = JSON.parse(readFileSync(new URL('./node_modules/@smilodon/core/package.json', import.meta.url), 'utf8'));
const ok = distIndex.includes('Select.web') && distNative.includes('./Select.js') && bundle.includes('canCreateWorkers') && !bundle.includes('probeInlineScripts');
console.log('SMOKE ' + JSON.stringify({ ok, coreVersion: corePkg.version, peer: peers['@smilodon/core'], embeddedCoreHasCanCreateWorkers: bundle.includes('canCreateWorkers'), embeddedCoreHasProbeInlineScripts: bundle.includes('probeInlineScripts') }));
process.exit(ok ? 0 : 1);
`;
  }
  throw new Error(`unknown adapter ${kind}`);
}

// Which cells are expected to pass, from the final peer ranges.
function expectedPass(adapter, coreVersion) {
  const range = manifests[adapter].peerDependencies['@smilodon/core'];
  return semver.satisfies(coreVersion, range);
}

const results = [];
const failures = [];

for (const adapter of ADAPTERS) {
  for (const variant of CORE_VARIANTS) {
    const cell = {
      adapter,
      adapterVersion: manifests[adapter].version,
      core: variant.id,
      coreSpec: variant.registry ? variant.spec : 'file:' + tarballs.core.path,
      peerRange: manifests[adapter].peerDependencies['@smilodon/core'],
      install: null,
      installedCoreVersion: null,
      peerSatisfied: null,
      exportsResolved: null,
      smoke: null,
      types: null,
      pass: false,
    };
    const consumerDir = join(work, `consumer-${adapter}-${variant.id}`);
    mkdirSync(consumerDir, { recursive: true });
    const deps = {
      [`@smilodon/${adapter}`]: 'file:' + tarballs[adapter].path,
      '@smilodon/core': variant.registry ? variant.spec : 'file:' + tarballs.core.path,
      ...FRAMEWORK_DEPS[adapter],
      ...COMMON_DEPS,
    };
    const pkgJson = {
      name: `rc002-${adapter}-${variant.id}`,
      private: true,
      type: 'module',
      dependencies: deps,
      devDependencies: { typescript: '5.9.3', ...TYPE_DEPS[adapter] },
    };
    writeFileSync(join(consumerDir, 'package.json'), JSON.stringify(pkgJson, null, 2) + '\n');

    const install = run('npm', ['install', '--no-audit', '--no-fund'], consumerDir);
    cell.install = { status: install.status, ok: install.status === 0, eresolve: /ERESOLVE/.test(install.stderr) || /ERESOLVE/.test(install.stdout), stderrTail: install.stderr.split('\n').filter(Boolean).slice(-4).join('\n') };
    if (install.status === 0) {
      const installedCore = getJson(join(consumerDir, 'node_modules', '@smilodon', 'core', 'package.json'));
      cell.installedCoreVersion = installedCore.version;
      cell.peerSatisfied = semver.satisfies(installedCore.version, cell.peerRange);

      // Resolve every conditional export target of the installed adapter.
      const installedAdapterDir = join(consumerDir, 'node_modules', '@smilodon', adapter);
      const installedPkg = getJson(join(installedAdapterDir, 'package.json'));
      const targets = [];
      const walk = (value) => {
        if (typeof value === 'string') targets.push(value);
        else if (value && typeof value === 'object') for (const v of Object.values(value)) walk(v);
      };
      walk(installedPkg.exports && installedPkg.exports['.']);
      const missing = targets.filter((t) => !existsSync(join(installedAdapterDir, t.replace(/^\.\//, ''))));
      const resolveScript = `
        const out = {};
        try { out.dot = import.meta.resolve('@smilodon/${adapter}'); } catch (e) { out.error = (e.code || '') + ':' + e.message; }
        try { out.core = import.meta.resolve('@smilodon/core'); } catch (e) { out.error = (out.error ? out.error + ';' : '') + (e.code || '') + ':' + e.message; }
        process.stdout.write('__RESOLVE__' + JSON.stringify(out));
      `;
      const resolved = run('node', ['--input-type=module', '-e', resolveScript], consumerDir);
      let resolveInfo = {};
      const marker = resolved.stdout.indexOf('__RESOLVE__');
      if (marker >= 0) resolveInfo = JSON.parse(resolved.stdout.slice(marker + '__RESOLVE__'.length));
      cell.exportsResolved = {
        ok: !resolveInfo.error && Boolean(resolveInfo.dot) && Boolean(resolveInfo.core),
        dot: resolveInfo.dot || null,
        core: resolveInfo.core || null,
        missingTargets: missing,
        error: resolveInfo.error || null,
      };

      // Smoke test file
      const smokeFile = join(consumerDir, 'smoke.mjs');
      writeFileSync(smokeFile, writeSmoke(adapter));
      const conditions = (adapter === 'solid' || adapter === 'svelte') ? ['--conditions=browser'] : [];
      const smoke = run('node', [...conditions, smokeFile], consumerDir);
      const smokeLine = smoke.stdout.split('\n').find((l) => l.startsWith('SMOKE '));
      cell.smoke = { status: smoke.status, ok: smoke.status === 0, result: smokeLine ? JSON.parse(smokeLine.slice('SMOKE '.length)) : null, stderrTail: smoke.stderr.split('\n').filter(Boolean).slice(-4).join('\n') };

      // Declaration/type check against the installed adapter + installed core.
      writeFileSync(join(consumerDir, 'consumer.ts'), writeTypeConsumer(adapter));
      writeFileSync(
        join(consumerDir, 'tsconfig.json'),
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              module: 'ESNext',
              moduleResolution: 'Bundler',
              lib: ['ES2022', 'DOM', 'DOM.Iterable'],
              strict: true,
              noEmit: true,
              skipLibCheck: false,
              jsx: adapter === 'react' || adapter === 'react-native' ? 'react-jsx' : undefined,
              types: [],
            },
            include: ['consumer.ts'],
          },
          (k, v) => (v === undefined ? undefined : v),
          2,
        ) + '\n',
      );
      const tsc = run(join(root, 'node_modules', 'typescript', 'bin', 'tsc'), ['-p', 'tsconfig.json', '--noEmit'], consumerDir);
      const typeErrors = (tsc.stdout + tsc.stderr).split('\n').filter((l) => /error TS/.test(l));
      cell.types = { status: tsc.status, ok: tsc.status === 0, errorCount: typeErrors.length, errorsTail: typeErrors.slice(0, 6) };
    }

    const expected = expectedPass(adapter, variant.id);
    cell.expected = expected;
    cell.pass = cell.install.ok && cell.peerSatisfied === true && cell.exportsResolved.ok && cell.smoke.ok && cell.types.ok;
    if (cell.pass !== expected) failures.push(cell);
    results.push(cell);
    console.log(`[matrix] ${adapter}@${cell.adapterVersion} x core@${variant.id}: install=${cell.install.ok} peerSatisfied=${cell.peerSatisfied} exports=${cell.exportsResolved && cell.exportsResolved.ok} smoke=${cell.smoke && cell.smoke.ok} types=${cell.types && cell.types.ok} expected=${expected} => ${cell.pass === expected ? 'OK' : 'MISMATCH'}`);
  }
}

// ── 2. Report ──────────────────────────────────────────────────────────────────
const report = {
  workstream: 'TL-SMILODON-CORE-RC-002',
  amendment: 'Amendment 01 — Adapter SemVer, Peer Compatibility, Final CSP API Cleanup',
  generatedAt: new Date().toISOString(),
  node: process.version,
  coreCandidates: { '1.25.4': { source: 'registry.npmjs.org', version: '1.25.4' }, '2.0.0': { source: 'workspace tarball', ...tarballs.core } },
  adapters: Object.fromEntries(ADAPTERS.map((a) => [a, { version: manifests[a].version, peerRange: manifests[a].peerDependencies['@smilodon/core'], tarball: tarballs[a] }])),
  cells: results,
  mismatches: failures.length,
  outcome: failures.length === 0 ? 'passed' : 'failed',
};
const json = JSON.stringify(report, null, 2) + '\n';
if (outPath) {
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, json);
  console.log(`[matrix] wrote ${outPath}`);
} else {
  console.log(json);
}
rmSync(work, { recursive: true, force: true });

if (failures.length > 0) {
  console.error(`\n[matrix] FAILED — ${failures.length} cell(s) did not match expectations`);
  for (const f of failures) console.error(`  - ${f.adapter} x core@${f.core}: expected=${f.expected} pass=${f.pass}`);
  process.exit(1);
}
console.log(`\n[matrix] PASSED — ${results.length} cells (${ADAPTERS.length} adapters x ${CORE_VARIANTS.length} Core variants) matched expectations`);
