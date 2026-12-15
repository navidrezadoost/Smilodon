#!/usr/bin/env node
/**
 * SM-202-B2-001 — bounded DIAGNOSTIC residual-cost runner.
 *
 * NOT qualification evidence and NOT a substitute for the SM-202 qualification
 * harness. It reuses the *upstream built harness* (qualification/sm202-select-
 * performance/harness) bundled against the packed workspace packages, and adds
 * a diagnostic method-timing probe (probe.mjs) around the render sub-steps.
 *
 * Cells (fixed, declared before execution):
 *   native-single-1000   coldOpen, warmReopen  (Chromium 30+5, Firefox 30+5)
 *   native-single-10000  coldOpen, warmReopen  (Chromium bounded 10+2)
 *   react-single-1000    coldOpen, warmReopen  (Chromium 30+5, Firefox 30+5)
 *   selection-state control (native-single-1000): open -> click -> observe
 *
 * All timings labelled DIAGNOSTIC. Raw per-sample JSON is retained under
 * diagnostics-b2/raw/ (gitignored) and summarised with the SAME stats code
 * (fixtures/stats.mjs) so median/p95/count are reconstructable.
 *
 * Usage:
 *   node run-b2.mjs --stage prep   (build consumer + harness bundles)
 *   node run-b2.mjs --stage run --browser chromium
 *   node run-b2.mjs --stage run --browser firefox
 */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm, appendFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { computeStats } from '../fixtures/stats.mjs';
import { INSTALL_PROBE_SOURCE } from './probe.mjs';
import { launchCleanFrom } from '../runner/browsers.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const HARNESS = join(HERE, '..', 'harness');
const REPO = resolve(HERE, '..', '..', '..');
const CONSUMER = join(REPO, '.sm202-consumer-b2');
const RAW_DIR = join(HERE, 'raw');

const VIEWPORT = { width: 1280, height: 800 };
const PROBE_METHODS = [
  '_renderOptions', '_createLegacyRenderPlan', '_registerShadowItems',
  '_syncRenderedOptionAccessibility', '_syncLegacyActiveAria', '_syncComboboxAccessibility',
  '_renderSingleOption', '_computeRealizedOptionStateKey', '_appendMountedVirtualizationTargets',
  '_refreshMountedVirtualizationScope', '_refreshVirtualizationScope', '_finalizePerfMarks',
  '_resolveRenderCycle', '_handleOpen', '_handleClose', '_selectOption',
  '_handleOptionRemove', '_handleSearch', '_syncEmptyStateContext',
];

function parseArgs(argv) {
  const a = { stage: 'run', browser: 'chromium', cells: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--stage') a.stage = argv[++i];
    else if (argv[i] === '--browser') a.browser = argv[++i];
    else if (argv[i] === '--cells') a.cells = argv[++i].split(',');
  }
  return a;
}

function run(cmd, args, cwd) {
  return execFileSync(cmd, args, { cwd, stdio: 'pipe', encoding: 'utf8' });
}

async function prep() {
  await rm(CONSUMER, { recursive: true, force: true });
  await mkdir(CONSUMER, { recursive: true });
  await writeFile(join(CONSUMER, 'package.json'), JSON.stringify({
    name: 'sm202-consumer-b2', private: true, type: 'module',
    dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
  }, null, 2));
  run('npm', ['pack', '--workspace', '@smilodon/core', '--silent'], REPO);
  run('npm', ['pack', '--workspace', '@smilodon/react', '--silent'], REPO);
  const coreTgz = run('bash', ['-lc', `ls -t ${REPO}/smilodon-core-*.tgz | head -1`], REPO).trim();
  const reactTgz = run('bash', ['-lc', `ls -t ${REPO}/smilodon-react-*.tgz | head -1`], REPO).trim();
  run('npm', ['install', '--no-audit', '--no-fund', '--silent', coreTgz, reactTgz], CONSUMER);
  const vite = join(REPO, 'node_modules', '.bin', 'vite');
  for (const [entry, out] of [['index.html', 'dist-native'], ['react-index.html', 'dist-react']]) {
    execFileSync(vite, ['build', '--config', join(HARNESS, 'vite.config.mjs')], {
      cwd: CONSUMER, stdio: 'pipe',
      env: { ...process.env, SM202_HARNESS_DIR: HARNESS, SM202_OUT_DIR: join(CONSUMER, out), SM202_ENTRY: entry },
    });
  }
  console.log('[b2] prepared consumer', CONSUMER, 'core', coreTgz, 'react', reactTgz);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.map': 'application/json', '.css': 'text/css' };
async function serve(root) {
  const server = createServer(async (req, res) => {
    try {
      let p = join(root, decodeURIComponent(req.url.split('?')[0]));
      if (p.endsWith('/')) p += 'index.html';
      const buf = await readFile(p);
      res.setHeader('Content-Type', MIME[extname(p)] || 'application/octet-stream');
      res.end(buf);
    } catch { res.statusCode = 404; res.end('not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port };
}

function sha256(buf) {
  return createRequire(join(REPO, 'package.json'))('node:crypto').createHash('sha256').update(buf).digest('hex');
}

/** One cell definition: scenario id + mount + workloads. */
function cellSpecs() {
  return [
    { key: 'native-single-1000', target: 'native', scenarioId: 'native-single-1000', mount: { size: 1000, multiple: false, virtualize: true, searchable: false }, warmup: 5, iterations: 30 },
    { key: 'native-single-10000', target: 'native', scenarioId: 'native-single-10000', mount: { size: 10000, multiple: false, virtualize: true, searchable: false }, warmup: 2, iterations: 10 },
    { key: 'react-single-1000', target: 'react', scenarioId: 'react-single-1000', mount: { size: 1000, multiple: false, virtualized: true, model: 'uncontrolled' }, warmup: 5, iterations: 30 },
  ];
}

async function newPageFor(browser, url) {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
  await page.evaluate(INSTALL_PROBE_SOURCE);
  const probe = await page.evaluate(() => (window.__sm202Probe ? Object.keys(window.__sm202Probe) : []));
  if (!probe.includes('start')) throw new Error('probe not installed');
  return { page, errors };
}

/** Probe snapshot → flat per-method map with count/inclusive/self. */
function flattenProbe(s) {
  const out = {};
  for (const m of PROBE_METHODS) out[m] = s[m] || { count: 0, inclusiveMs: 0, selfMs: 0 };
  out.__renderCalls = s.renderCalls || [];
  return out;
}

/** Average probe across N repeated measurements of an in-page action. */
async function measurePhase(page, action, { repeats = 1, warm = 0 } = {}) {
  // warm-up (probe disabled), then repeats with probe enabled per repeat.
  for (let i = 0; i < warm; i += 1) await page.evaluate(action.only);
  const samples = [];
  for (let r = 0; r < repeats; r += 1) {
    const res = await page.evaluate(async (a) => {
      // setup outside the probe window
      if (a.setup) await (new Function('return (' + a.setup + ')'))()();
      window.__sm202Probe.start();
      const t0 = performance.now();
      const out = await (new Function('return (' + a.only + ')'))()();
      const ms = performance.now() - t0;
      const snap = window.__sm202Probe.stop();
      return { ms, out, snap };
    }, { setup: action.setup || null, only: action.only });
    samples.push(res);
  }
  return samples;
}

/* ---------- workload drivers (in-page) ---------- */

const nativeOpenSrc = `async () => {
  const el = document.getElementById('bench-select');
  const t0 = performance.now();
  el.open();
  // wait for realization completion via the harness observer (same boundary as
  // the SM-202 harness observeOpen) when available; fallback: rAF quiescence.
  const container = el.shadowRoot.querySelector('.options-container, [part="options"]') || el.shadowRoot;
  const rows = () => [...container.querySelectorAll('*')].filter(n => n.tagName.toLowerCase().includes('option') || n.getAttribute('role') === 'option').length;
  const expected = window.__sm202plan.optionCount ?? window.__sm202plan.size;
  const deadline = performance.now() + 20000;
  while (performance.now() < deadline && rows() < expected) {
    await new Promise(r => requestAnimationFrame(() => r()));
  }
  return { rows: rows(), expected, elapsedMs: performance.now() - t0 };
}`;

const reactOpenSrc = `async () => {
  const host = document.getElementById('host');
  const el = host.querySelector('enhanced-select');
  const t0 = performance.now();
  const container = el?.shadowRoot?.querySelector('.options-container, [part="options"]') ?? el?.shadowRoot;
  // Use the harness driver when present (exposes observeOpen boundary).
  const obs = await window.__sm202.open({ cold: false });
  const rows = [...(container?.querySelectorAll('*') ?? [])].filter(n => n.tagName.toLowerCase().includes('option') || n.getAttribute('role') === 'option').length;
  return { rows, expected: window.__sm202plan.optionCount ?? window.__sm202plan.size, elapsedMs: performance.now() - t0, obs };
}`;

export async function runStage(a) {
  await mkdir(RAW_DIR, { recursive: true });
  const pw = createRequire(join(REPO, 'package.json'))('playwright');
  const native = await serve(join(CONSUMER, 'dist-native'));
  const react = await serve(join(CONSUMER, 'dist-react'));
  const nativeUrl = `http://127.0.0.1:${native.port}/index.html`;
  const reactUrl = `http://127.0.0.1:${react.port}/react-index.html`;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const rawPath = join(RAW_DIR, `${a.browser}-${stamp}.jsonl`);
  await writeFile(rawPath, '');
  const browser = await launchCleanFrom(pw, a.browser);
  const version = browser.version();
  console.log(`[b2] browser=${a.browser} version=${version}`);

  for (const spec of cellSpecs()) {
    if (a.cells && !a.cells.includes(spec.key)) continue;
    const url = spec.target === 'react' ? reactUrl : nativeUrl;
    for (const workload of ['coldOpen', 'warmReopen']) {
      const t0 = Date.now();
      console.log(`[b2] ${a.browser} :: ${spec.key} :: ${workload} ...`);
      const { page, errors } = await newPageFor(browser, url);
      if (spec.target === 'native') {
        await page.evaluate((m) => window.__sm202.mount(m), spec.mount);
      } else {
        await page.evaluate((m) => window.__sm202.mount(m), spec.mount);
      }
      const samples = [];
      for (let i = 0; i < spec.warmup + spec.iterations; i += 1) {
        const warm = i < spec.warmup;
        if (workload === 'coldOpen') {
          await page.evaluate((m) => window.__sm202.mount(m), spec.mount);
          const res = await page.evaluate(async () => {
            window.__sm202Probe.start();
            const t0 = performance.now();
            const el = document.getElementById('bench-select');
            if (el) el.open();
            else await window.__sm202.open({ cold: true });
            const container = (el || document.getElementById('host').querySelector('enhanced-select'))?.shadowRoot?.querySelector('.options-container, [part="options"]');
            const rowsNow = () => [...(container?.querySelectorAll('*') ?? [])].filter(n => n.tagName.toLowerCase().includes('option') || n.getAttribute('role') === 'option').length;
            const expected = window.__sm202plan.optionCount ?? window.__sm202plan.size;
            const deadline = performance.now() + 20000;
            while (performance.now() < deadline && rowsNow() < expected) await new Promise(r => requestAnimationFrame(() => r()));
            const elapsed = performance.now() - t0;
            const snap = window.__sm202Probe.stop();
            return { elapsed, rows: rowsNow(), expected, snap };
          });
          samples.push({ warm, ...res, elapsedMs: res.elapsed });
        } else {
          // warmReopen: mount once outside probe, open+close loops (same as drive.mjs)
          if (i === 0) {
            await page.evaluate((m) => window.__sm202.mount(m), spec.mount);
            await page.evaluate(async () => { const el = document.getElementById('bench-select'); if (el) el.open(); else await window.__sm202.open({ cold: true }); });
          }
          const res = await page.evaluate(async () => {
            const el = document.getElementById('bench-select');
            if (el) el.close(); else await window.__sm202.close();
            window.__sm202Probe.start();
            const t0 = performance.now();
            if (el) el.open(); else await window.__sm202.open({ cold: false });
            const container = (el || document.getElementById('host').querySelector('enhanced-select'))?.shadowRoot?.querySelector('.options-container, [part="options"]');
            const rowsNow = () => [...(container?.querySelectorAll('*') ?? [])].filter(n => n.tagName.toLowerCase().includes('option') || n.getAttribute('role') === 'option').length;
            const expected = window.__sm202plan.optionCount ?? window.__sm202plan.size;
            const deadline = performance.now() + 20000;
            while (performance.now() < deadline && rowsNow() < expected) await new Promise(r => requestAnimationFrame(() => r()));
            const elapsed = performance.now() - t0;
            const snap = window.__sm202Probe.stop();
            return { elapsed, rows: rowsNow(), expected, snap };
          });
          samples.push({ warm, ...res, elapsedMs: res.elapsed });
        }
        const s = samples[samples.length - 1];
        await appendFile(rawPath, JSON.stringify({ cell: spec.key, browser: a.browser, version, workload, warmup: s.warm, elapsedMs: +s.elapsedMs.toFixed(3), rows: s.rows, expected: s.expected, probe: flattenProbe(s.snap || {}) }) + '\n');
      }
      const measured = samples.filter((s) => !s.warm);
      const elapsed = measured.map((s) => +s.elapsedMs.toFixed(3));
      const st = computeStats(elapsed);
      console.log(`[b2]   elapsed median=${st.median} p95=${st.p95} n=${st.count} rows=${measured[0]?.rows}/${measured[0]?.expected} errors=${errors.length} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      for (const m of PROBE_METHODS) {
        const vals = measured.map((s) => s.snap?.[m]?.inclusiveMs ?? 0);
        const counts = measured.map((s) => s.snap?.[m]?.count ?? 0);
        const selff = measured.map((s) => s.snap?.[m]?.selfMs ?? 0);
        const mean = (arr) => arr.reduce((x, y) => x + y, 0) / arr.length;
        if (counts.some((c) => c > 0)) {
          console.log(`[b2]     ${m}: count=${mean(counts).toFixed(1)} incl=${mean(vals).toFixed(2)} self=${mean(selff).toFixed(2)}`);
        }
      }
      const reuseCounts = measured.map((s) => (s.snap?.renderCalls || []).filter((r) => r.reused).length);
      const rebuildCounts = measured.map((s) => (s.snap?.renderCalls || []).filter((r) => !r.reused).length);
      console.log(`[b2]     renderCalls reused=${reuseCounts.reduce((x, y) => x + y, 0)} rebuild=${rebuildCounts.reduce((x, y) => x + y, 0)} over ${measured.length} samples`);
      await page.close().catch(() => {});
    }
  }
  await browser.close();
  native.server.close();
  react.server.close();
  const buf = readFileSync(rawPath);
  console.log(`[b2] raw ${rawPath} sha256=${sha256(buf)} bytes=${buf.length}`);
  await writeFile(join(RAW_DIR, `${a.browser}-${stamp}.meta.json`), JSON.stringify({ browser: a.browser, version, rawPath, sha256: sha256(buf), sourceTreeSha: run('git', ['rev-parse', 'HEAD^{tree}'], REPO).trim(), sourceCommitSha: run('git', ['rev-parse', 'HEAD'], REPO).trim(), diagnostic: true }, null, 2));
}

const args = parseArgs(process.argv.slice(2));
if (args.stage === 'prep') prep().catch((e) => { console.error(e); process.exit(1); });
else runStage(args).catch((e) => { console.error(e); process.exit(1); });
