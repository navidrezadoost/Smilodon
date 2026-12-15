#!/usr/bin/env node
/**
 * SM-202-B2-001 — bounded DIAGNOSTIC source-mapped CPU profile attribution
 * (NOT qualification evidence).
 *
 * Uses CDP Profiler on the same built harness bundles as run-b2.mjs, maps
 * profile nodes back to original TypeScript (sourcemap-resolve.mjs) and
 * aggregates self time per (TS file, TS function line). Runs a small number of
 * samples per (cell, workload) — this is attribution, not timing statistics.
 *
 * Usage: node profile-b2.mjs --browser chromium --cells native-single-1000,native-single-10000 --samples 3
 */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createResolver } from './sourcemap-resolve.mjs';
import { launchCleanFrom } from '../runner/browsers.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');
const CONSUMER = join(REPO, '.sm202-consumer-b2');
const OUT = join(HERE, 'raw-profiles');
const VIEWPORT = { width: 1280, height: 800 };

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

function parseArgs(argv) {
  const a = { browser: 'chromium', cells: ['native-single-1000', 'native-single-10000'], samples: 3 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--browser') a.browser = argv[++i];
    else if (argv[i] === '--cells') a.cells = argv[++i].split(',');
    else if (argv[i] === '--samples') a.samples = Number(argv[++i]);
  }
  return a;
}

const CELLS = {
  'native-single-1000': { target: 'native', mount: { size: 1000, multiple: false, virtualize: true, searchable: false } },
  'native-single-10000': { target: 'native', mount: { size: 10000, multiple: false, virtualize: true, searchable: false } },
};

const NATIVE_OPEN = `async () => {
  const el = document.getElementById('bench-select');
  const t0 = performance.now();
  el.open();
  const container = el.shadowRoot.querySelector('.options-container, [part="options"]') || el.shadowRoot;
  const rows = () => [...container.querySelectorAll('*')].filter(n => n.tagName.toLowerCase().includes('option') || n.getAttribute('role') === 'option').length;
  const expected = window.__sm202plan.optionCount ?? window.__sm202plan.size;
  const deadline = performance.now() + 20000;
  while (performance.now() < deadline && rows() < expected) await new Promise(r => requestAnimationFrame(() => r()));
  return { rows: rows(), expected, elapsedMs: performance.now() - t0 };
}`;

const NATIVE_CLOSE = `() => { const el = document.getElementById('bench-select'); if (el) el.close(); }`;

/** Flatten a CDP CPU profile into self-time rows keyed by (line,col,functionName). */
function profileSelfRows(profile) {
  const { nodes, samples, timeDeltas } = profile;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const self = new Map();
  for (let i = 0; i < samples.length; i += 1) {
    const n = byId.get(samples[i]);
    if (!n) continue;
    const cf = n.callFrame;
    const key = `${cf.url}|${cf.lineNumber + 1}|${cf.columnNumber + 1}|${cf.functionName}`;
    const dt = (timeDeltas[i] || 0) / 1000; // microseconds -> ms
    self.set(key, (self.get(key) || 0) + dt);
  }
  return [...self.entries()].map(([k, ms]) => {
    const [url, line, col, name] = k.split('|');
    return { url, line: Number(line), col: Number(col), name, selfMs: +ms.toFixed(3) };
  });
}

function aggregate(rows, resolver, bundleUrls) {
  const groups = new Map();
  for (const r of rows) {
    let label;
    if (r.url && bundleUrls.has(r.url)) {
      const res = resolver.resolve(r.line, r.col);
      label = res.ok
        ? `${res.tsFile}:${res.tsLine} ${res.tsText.split('(')[0].split(' ').pop() || ''}`.trim()
        : `[unmapped ${r.name || '(anon)'}]`;
    } else if (r.url) {
      label = `${r.url.split('/').pop()} ${r.name || '(anon)'}`;
    } else {
      label = `(native) ${r.name || 'idle/native'}`;
    }
    groups.set(label, (groups.get(label) || 0) + r.selfMs);
  }
  return [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([k, ms]) => ({ key: k, selfMs: +ms.toFixed(2) }));
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.browser !== 'chromium') throw new Error('CDP Profiler attribution is Chromium-only in this diagnostic');
  await mkdir(OUT, { recursive: true });
  const pw = createRequire(join(REPO, 'package.json'))('playwright');
  const native = await serve(join(CONSUMER, 'dist-native'));
  const nativeUrl = `http://127.0.0.1:${native.port}/index.html`;
  const browser = await launchCleanFrom(pw, a.browser);
  const resolver = createResolver();
  const out = { browser: a.browser, version: browser.version(), sourceCommitSha: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO }).toString().trim(), samples: [] };

  for (const cellKey of a.cells) {
    const cell = CELLS[cellKey];
    if (!cell) continue;
    for (const workload of ['coldOpen', 'warmReopen']) {
      const samples = [];
      for (let s = 0; s < a.samples; s += 1) {
        const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
        await page.goto(nativeUrl);
        await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
        await page.evaluate((m) => window.__sm202.mount(m), cell.mount);
        if (workload === 'warmReopen') {
          await page.evaluate(`(${NATIVE_OPEN})()`);
          await page.evaluate(`(${NATIVE_CLOSE})()`);
        }
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
        await cdp.send('Profiler.start');
        const t0 = Date.now();
        const res = await page.evaluate(`(${NATIVE_OPEN})()`);
        const wall = Date.now() - t0;
        const { profile } = await cdp.send('Profiler.stop');
        const bundleUrls = new Set(profile.nodes.map((n) => n.callFrame.url).filter(Boolean));
        const rows = profileSelfRows(profile);
        const agg = aggregate(rows, resolver, bundleUrls);
        const totalSelf = agg.reduce((x, y) => x + y.selfMs, 0);
        samples.push({ workload, wallMs: wall, elapsedMs: +res.elapsedMs.toFixed(2), rows: res.rows, totalSelfMs: +totalSelf.toFixed(2), top: agg.slice(0, 25) });
        await page.close();
      }
      const merged = new Map();
      for (const smp of samples) for (const t of smp.top) merged.set(t.key, (merged.get(t.key) || 0) + t.selfMs);
      const topMerged = [...merged.entries()].sort((x, y) => y[1] - x[1]).slice(0, 30).map(([key, selfMs]) => ({ key, selfMs: +(selfMs / samples.length).toFixed(2) }));
      out.samples.push({ cell: cellKey, workload, n: samples.length, meanElapsedMs: +(samples.reduce((x, y) => x + y.elapsedMs, 0) / samples.length).toFixed(2), meanTotalSelfMs: +(samples.reduce((x, y) => x + y.totalSelfMs, 0) / samples.length).toFixed(2), topMeanSelfMs: topMerged, perSample: samples.map((x) => ({ elapsedMs: x.elapsedMs, totalSelfMs: x.totalSelfMs })) });
      console.log(`\n### ${cellKey} :: ${workload} (n=${samples.length}) meanElapsed=${out.samples[out.samples.length - 1].meanElapsedMs} meanProfiledSelf=${out.samples[out.samples.length - 1].meanTotalSelfMs}`);
      for (const t of topMerged.slice(0, 18)) console.log(`  ${t.selfMs.toFixed(2)}ms  ${t.key}`);
    }
  }
  await browser.close();
  native.server.close();
  const outPath = join(OUT, `profiles-${a.browser}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(outPath, JSON.stringify(out, null, 2));
  console.log(`\n[profile] wrote ${outPath}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
