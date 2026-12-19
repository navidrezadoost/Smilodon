#!/usr/bin/env node
/**
 * Workstream G (TL-SMILODON-PRODUCT-HARDENING-001) — external consumer apps.
 *
 * Builds three standalone consumer applications in an isolated temp directory
 * (NOT the monorepo workspace) that install **published npm versions** from the
 * registry — never `file:` tarballs or workspace links — then bundles each with
 * esbuild and drives it in a real browser (system Chrome via playwright-core).
 *
 * Scenarios:
 *   1. vanilla-core     — `@smilodon/core` Web Component: render options, select,
 *                         search, read selection through the public API.
 *   2. react-select     — `@smilodon/react`: render `<Select>`, pick an option,
 *                         confirm the controlled `onChange` value.
 *   3. data-hub-react   — `@smilodon/data-hub-react` + `@smilodon/react` importing
 *                         the published Data Hub entry; verifies the package
 *                         surface loads alongside React and an import succeeds
 *                         (full Data Hub runtime needs IndexedDB + host wiring;
 *                         this scenario asserts the published consumer import and
 *                         a React Select render in the same bundle).
 *
 * Usage:
 *   node scripts/external-consumer-apps.mjs [--out <dir>] [--keep]
 *
 * Exit code 0 only if every scenario installs, builds, boots, and passes.
 * The temp directory is removed unless `--keep` is passed.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as readFileCb } from 'node:fs/promises';
import { extname } from 'node:path';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const npmBin = process.env.SMILODON_NPM_BIN ?? 'npm';

// Published versions are resolved from the registry at run time so the scenario
// always exercises what a real consumer would install.
const PACKAGE_SPECS = {
  core: '@smilodon/core',
  react: '@smilodon/react',
  dataHub: '@smilodon/data-hub',
  dataHubReact: '@smilodon/data-hub-react',
};

function log(msg) {
  process.stdout.write(`[external-consumer-apps] ${msg}\n`);
}

function run(command, args, cwd, env = {}) {
  execFileSync(command, args, {
    cwd,
    stdio: 'pipe',
    env: { ...process.env, NO_PROXY: 'localhost,127.0.0.1', no_proxy: 'localhost,127.0.0.1', ...env },
  });
}

async function publishedVersion(spec) {
  const out = execFileSync(npmBin, ['view', spec, 'version'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, NO_PROXY: 'localhost,127.0.0.1' },
  });
  return out.trim();
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

async function serveDirectory(dir) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let pathName = decodeURIComponent(url.pathname);
      if (pathName === '/') pathName = '/index.html';
      const filePath = join(dir, pathName.replace(/^\/+/, ''));
      const body = await readFileCb(filePath);
      res.writeHead(200, { 'content-type': MIME[extname(filePath)] ?? 'application/octet-stream' });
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

// --- Scenario sources ------------------------------------------------------

function vanillaCoreSource() {
  return `import '@smilodon/core';
const items = [
  { value: 'apple', label: 'Apple' },
  { value: 'banana', label: 'Banana' },
  { value: 'cherry', label: 'Cherry' },
];
const select = document.createElement('enhanced-select');
select.setAttribute('searchable', '');
document.body.appendChild(select);
select.setItems(items);
const onChange = (e) => { window.__lastChange = e.detail; };
select.addEventListener('change', onChange);
// Exercise the real published API: select programmatically, then read back.
select.setSelectedValues(['banana']).then(() => {
  window.__smilodon = select;
  window.__ready = true;
});
`;
}

function reactSelectSource() {
  return `import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Select } from '@smilodon/react';
const items = [
  { value: 'one', label: 'One' },
  { value: 'two', label: 'Two' },
  { value: 'three', label: 'Three' },
];
const root = createRoot(document.getElementById('root'));
root.render(
  createElement(Select, {
    items,
    searchable: false,
    'data-consumer': 'react-select',
    onChange: (value) => { window.__reactChange = value; },
  }),
);
window.__ready = true;
`;
}

function dataHubReactSource() {
  // Imports the published Data Hub consumer bundle alongside React to prove the
  // published surface resolves and loads in a real consumer build.
  return `import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Select } from '@smilodon/react';
import * as dataHub from '@smilodon/data-hub';
import * as dataHubReact from '@smilodon/data-hub-react';
window.__dataHubExports = Object.keys(dataHub).length;
window.__dataHubReactExports = Object.keys(dataHubReact).length;
const items = [ { value: 'x', label: 'X' }, { value: 'y', label: 'Y' } ];
const root = createRoot(document.getElementById('root'));
root.render(createElement(Select, { items, 'data-consumer': 'data-hub-react' }));
window.__ready = true;
`;
}

// --- Scenario definitions --------------------------------------------------

const SCENARIOS = [
  {
    name: 'vanilla-core',
    deps: { '@smilodon/core': PACKAGE_SPECS.core },
    entry: 'src/main.js',
    source: vanillaCoreSource(),
    html: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>',
    async assert(page) {
      await page.waitForFunction(() => window.__ready === true);
      const info = await page.evaluate(() => {
        const el = window.__smilodon;
        const selected = el?.getSelectedItems?.() ?? [];
        const values = selected.map((it) => (typeof it === 'object' && it !== null ? it.value : it));
        return {
          tag: el?.tagName?.toLowerCase() ?? null,
          hasSetItems: typeof el?.setItems === 'function',
          hasSetSelectedValues: typeof el?.setSelectedValues === 'function',
          values,
          lastChange: window.__lastChange ?? null,
        };
      });
      if (info.tag !== 'enhanced-select') throw new Error(`expected enhanced-select, got ${info.tag}`);
      if (!info.hasSetItems) throw new Error('setItems not present on published Core element');
      if (!info.hasSetSelectedValues) throw new Error('setSelectedValues not present on published Core element');
      if (!info.values.includes('banana')) throw new Error(`selection did not round-trip: ${JSON.stringify(info.values)}`);
      return info;
    },
  },
  {
    name: 'react-select',
    deps: { '@smilodon/react': PACKAGE_SPECS.react, react: '19.3.1', 'react-dom': '19.3.1' },
    entry: 'src/main.js',
    source: reactSelectSource(),
    html: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>',
    async assert(page) {
      await page.waitForFunction(() => window.__ready === true);
      const initial = await page.evaluate(() => ({
        rootChildren: document.getElementById('root')?.children.length ?? 0,
        hasSelect: !!document.querySelector('enhanced-select, .smilodon-select, [role="combobox"], select-option'),
      }));
      if (initial.rootChildren === 0) throw new Error('React Select rendered no DOM');
      // Open the dropdown and pick the second option through the real UI.
      const input = page.locator('input').first();
      await input.click();
      const option = page.locator('select-option').nth(1);
      await option.waitFor({ state: 'visible', timeout: 10_000 });
      await option.click();
      await page.waitForFunction(() => window.__reactChange !== undefined, null, { timeout: 10_000 });
      const change = await page.evaluate(() => window.__reactChange);
      if (change === undefined) throw new Error('React Select onChange did not fire');
      return { ...initial, onChange: change };
    },
  },
  {
    name: 'data-hub-react',
    deps: {
      '@smilodon/react': PACKAGE_SPECS.react,
      '@smilodon/data-hub': PACKAGE_SPECS.dataHub,
      '@smilodon/data-hub-react': PACKAGE_SPECS.dataHubReact,
      react: '19.3.1',
      'react-dom': '19.3.1',
    },
    entry: 'src/main.js',
    source: dataHubReactSource(),
    html: '<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>',
    async assert(page) {
      await page.waitForFunction(() => window.__ready === true);
      const info = await page.evaluate(() => ({
        dataHubExports: window.__dataHubExports ?? 0,
        dataHubReactExports: window.__dataHubReactExports ?? 0,
        rootChildren: document.getElementById('root')?.children.length ?? 0,
        hasSelect: !!document.querySelector('enhanced-select, .smilodon-select, [role="combobox"]'),
      }));
      if (info.dataHubExports <= 0) throw new Error('published @smilodon/data-hub exposed no exports');
      if (info.dataHubReactExports <= 0) throw new Error('published @smilodon/data-hub-react exposed no exports');
      if (info.rootChildren === 0) throw new Error('React Select rendered no DOM in data-hub bundle');
      return info;
    },
  },
];

async function buildScenario(root, scenario, versions) {
  const dir = join(root, scenario.name);
  await mkdir(join(dir, 'src'), { recursive: true });
  const deps = {};
  for (const [name, spec] of Object.entries(scenario.deps)) {
    // Published packages: pin the exact published version resolved from the registry.
    if (name.startsWith('@smilodon/')) deps[name] = versions[name];
    else deps[name] = spec;
  }
  await writeFile(
    join(dir, 'package.json'),
    `${JSON.stringify({ name: `smilodon-external-${scenario.name}`, private: true, type: 'module', dependencies: deps }, null, 2)}\n`,
  );
  await writeFile(join(dir, scenario.entry), scenario.source);
  await writeFile(join(dir, 'index.html'), scenario.html);

  log(`installing ${scenario.name}: ${JSON.stringify(deps)}`);
  run(npmBin, ['install', '--no-audit', '--no-fund'], dir);

  // Bundle with the esbuild binary from the monorepo; it reads the scenario's
  // own node_modules (published packages), not workspace sources.
  const esbuild = join(repoRoot, 'node_modules', '.bin', 'esbuild');
  log(`bundling ${scenario.name}`);
  run(
    esbuild,
    [
      scenario.entry,
      '--bundle',
      '--format=esm',
      '--target=es2022',
      '--jsx=automatic',
      '--loader:.ts=ts',
      '--outfile=bundle.js',
    ],
    dir,
  );
  const bundlePath = join(dir, 'bundle.js');
  if (!existsSync(bundlePath)) throw new Error(`${scenario.name}: bundle.js was not produced`);
  return { dir, bundleBytes: (await readFile(bundlePath)).length };
}

async function main() {
  const args = process.argv.slice(2);
  const keep = args.includes('--keep');
  const outIdx = args.indexOf('--out');
  const outDir = outIdx >= 0 ? resolve(args[outIdx + 1]) : undefined;

  // Resolve published versions once.
  const versions = {};
  for (const spec of Object.values(PACKAGE_SPECS)) {
    versions[spec] = await publishedVersion(spec);
    log(`published ${spec}@${versions[spec]}`);
  }

  const root = outDir ?? (await mkdtemp(join(tmpdir(), 'smilodon-external-consumers-')));
  await mkdir(root, { recursive: true });

  const { chromium } = await import('playwright-core');
  const executablePath = process.env.SMILODON_CHROME_PATH ?? '/usr/bin/google-chrome-stable';

  const results = [];
  let browser;
  try {
    browser = await chromium.launch({ executablePath, headless: true });
    for (const scenario of SCENARIOS) {
      const { dir, bundleBytes } = await buildScenario(root, scenario, versions);
      const { server, url } = await serveDirectory(dir);
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const consoleErrors = [];
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
      try {
        await page.goto(`${url}/index.html`, { waitUntil: 'load' });
        const detail = await scenario.assert(page);
        if (errors.length) throw new Error(`page errors: ${errors.join('; ')}`);
        results.push({
          scenario: scenario.name,
          status: 'PASS',
          bundleBytes,
          detail,
          consoleErrors,
        });
        log(`PASS ${scenario.name} (bundle ${bundleBytes} bytes)`);
      } catch (error) {
        results.push({
          scenario: scenario.name,
          status: 'FAIL',
          bundleBytes,
          error: error instanceof Error ? error.message : String(error),
          consoleErrors,
        });
        log(`FAIL ${scenario.name}: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        await page.close();
        await new Promise((r) => server.close(r));
      }
    }
  } finally {
    if (browser) await browser.close();
    if (!keep && !outDir) await rm(root, { recursive: true, force: true });
  }

  const summary = {
    directive: 'TL-SMILODON-PRODUCT-HARDENING-001',
    workstream: 'G — external consumer apps',
    registry: 'npm (published versions)',
    versions,
    results,
    passed: results.every((r) => r.status === 'PASS'),
  };
  const summaryPath = join(root, 'external-consumer-results.json');
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  log(`results written to ${summaryPath}`);
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  process.exitCode = summary.passed ? 0 : 1;
}

await main();
