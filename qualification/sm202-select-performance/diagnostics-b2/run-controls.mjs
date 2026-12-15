#!/usr/bin/env node
/**
 * SM-202-B2-001 — DIAGNOSTIC selection-state correctness control (Chromium).
 *
 * (1) Minimal control: native-single-1000, cold open -> real pointer click on an
 *     enabled, non-disabled option -> selection converges, exactly one change,
 *     DOM row count at completion. Also records _selectOption render behaviour.
 * (2) Warm reopen after selection: after the selection, close + reopen and
 *     check whether the reuse branch is taken (the fingerprint includes the
 *     selected set, so a selection change should invalidate the fingerprint)
 *     and what the reopened DOM looks like.
 *
 * DIAGNOSTIC only; raw JSONL retained under diagnostics-b2/raw-controls/.
 */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, appendFile, readdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { launchCleanFrom } from '../runner/browsers.mjs';
import { INSTALL_PROBE_SOURCE } from './probe.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..');
const CONSUMER = join(REPO, '.sm202-consumer-b2');
const OUT = join(HERE, 'raw-controls');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.map': 'application/json' };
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

async function main() {
  await mkdir(OUT, { recursive: true });
  const pw = createRequire(join(REPO, 'package.json'))('playwright');
  const srv = await serve(join(CONSUMER, 'dist-native'));
  const browser = await launchCleanFrom(pw, 'chromium');
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${srv.port}/index.html`);
  await page.waitForFunction(() => window.__sm202ready === true && window.__sm202, null, { timeout: 30000 });
  await page.evaluate(INSTALL_PROBE_SOURCE);

  await page.evaluate(() => window.__sm202.mount({ size: 1000, multiple: false, virtualize: true, searchable: false }));
  await page.evaluate(() => document.getElementById('bench-select').open());
  await page.waitForFunction(() => {
    const el = document.getElementById('bench-select');
    const c = el.shadowRoot.querySelector('.options-container, [part="options"]');
    return [...c.querySelectorAll('*')].filter((n) => n.tagName.toLowerCase().includes('option')).length === 1000;
  }, null, { timeout: 20000 });

  // pick a laid-out, enabled, not-yet-selected option
  const target = await page.evaluate(() => {
    const el = document.getElementById('bench-select');
    const rows = [...el.shadowRoot.querySelector('.options-container, [part="options"]').querySelectorAll('select-option')];
    const t = rows.find((r) => !r.hasAttribute('disabled') && r.getAttribute('aria-disabled') !== 'true'
      && !r.className.includes('disabled') && r.getBoundingClientRect().height > 0);
    const b = t.getBoundingClientRect();
    return { identity: Number(t.getAttribute('data-sm-index') ?? t.dataset.smIndex ?? t.getAttribute('value')), x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });
  await page.evaluate(() => window.__sm202.armInteraction());
  await page.evaluate(() => window.__sm202Probe.start());
  const inputTime = await page.evaluate(() => performance.now());
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  await page.mouse.up();
  // convergence: selection includes identity (same predicate as trusted path)
  await page.waitForFunction((id) => document.getElementById('bench-select').getSelectedValues().some((v) => String(v) === String(id)), target.identity, { timeout: 5000 });
  const convMs = await page.evaluate((t) => performance.now() - t, inputTime);
  // wait for DOM quiescence (no mutation for 80ms)
  const quiesce = await page.evaluate(async () => {
    const el = document.getElementById('bench-select');
    const c = el.shadowRoot.querySelector('.options-container, [part="options"]');
    let last = performance.now();
    const mo = new MutationObserver(() => { last = performance.now(); });
    mo.observe(c, { childList: true, subtree: true, attributes: true });
    const t0 = performance.now();
    while (performance.now() - t0 < 5000 && performance.now() - last < 80) await new Promise((r) => setTimeout(r, 10));
    mo.disconnect();
    const rows = [...c.querySelectorAll('*')].filter((n) => n.tagName.toLowerCase().includes('option')).length;
    return { rows, settleMs: performance.now() - t0 };
  });
  const snapSelect = await page.evaluate(() => window.__sm202Probe.stop());
  const gate = await page.evaluate((id) => window.__sm202.assertSelected(id), target.identity);
  const rowCountAfterSelect = quiesce.rows;
  const selInfo = await page.evaluate(() => {
    const el = document.getElementById('bench-select');
    return { selected: el.getSelectedValues(), changeLog: el.__changeCount ?? null, open: el.hasAttribute('data-open'), rows: [...el.shadowRoot.querySelector('.options-container, [part="options"]').querySelectorAll('*')].filter((n) => n.tagName.toLowerCase().includes('option')).length };
  });

  // warm reopen AFTER a selection
  await page.evaluate(() => window.__sm202Probe.start());
  const t0 = await page.evaluate(() => { document.getElementById('bench-select').close(); return performance.now(); });
  await page.evaluate(() => document.getElementById('bench-select').open());
  await page.waitForFunction(() => {
    const el = document.getElementById('bench-select');
    const c = el.shadowRoot.querySelector('.options-container, [part="options"]');
    return [...c.querySelectorAll('*')].filter((n) => n.tagName.toLowerCase().includes('option')).length === 1000;
  }, null, { timeout: 20000 });
  const reopenMs = await page.evaluate((t) => performance.now() - t, t0);
  const snapReopen = await page.evaluate(() => window.__sm202Probe.stop());

  const out = {
    diagnostic: true,
    browser: 'chromium',
    version: browser.version(),
    target,
    convergenceMs: +convMs.toFixed(2),
    quiesce,
    gate,
    rowCountAfterSelect,
    selection: selInfo,
    reopenMs: +reopenMs.toFixed(2),
    selectRenderCalls: snapSelect.renderCalls,
    reopenRenderCalls: snapReopen.renderCalls,
    selectProbe: { _renderSingleOption: snapSelect._renderSingleOption, _syncRenderedOptionAccessibility: snapSelect._syncRenderedOptionAccessibility, _selectOption: snapSelect._selectOption, _renderOptions: snapSelect._renderOptions },
    reopenProbe: { _renderSingleOption: snapReopen._renderSingleOption, _renderOptions: snapReopen._renderOptions, _computeRealizedOptionStateKey: snapReopen._computeRealizedOptionStateKey },
    errors,
  };
  const file = join(OUT, `controls-chromium-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await writeFile(file, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await page.close();
  await browser.close();
  srv.server.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
