// P03-S2 Step 4 — real-browser Vanilla integration runner (Chromium/Playwright).
//
// Serves the integration page + an import map mapping bare @smilodon/* specifiers to the
// built dist files, runs all 10 scenarios against REAL IndexedDB and the REAL
// <enhanced-select> element, and prints a JSON report (exit 0 iff all pass).
//
// Run from the repo/worktree root with localhost NO_PROXY set:
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p03/evidence/browser-integration/run.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..'); // -> repo root

const MIME = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.map': 'application/json' };

function importMap() {
  return {
    imports: {
      '@smilodon/core': '/pkgs/core/dist/index.js',
      '@smilodon/vanilla': '/pkgs/vanilla/dist/index.mjs',
      '@smilodon/data-hub': '/pkgs/data-hub/dist/index.mjs',
      '@smilodon/data-hub-vanilla': '/pkgs/data-hub-vanilla/dist/index.mjs',
    },
  };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    if (p === '/' || p === '/index.html') {
      let html = await readFile(join(HERE, 'index.html'), 'utf8');
      const map = `<script type="importmap">${JSON.stringify(importMap())}</script>`;
      html = html.replace('</head>', `${map}</head>`);
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html);
      return;
    }
    const filePath = join(REPO, p.replace(/^\/pkgs\//, 'packages/'));
    const data = await readFile(filePath);
    res.writeHead(200, { 'content-type': MIME[extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    res.writeHead(404); res.end('not found: ' + e.message);
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();

const browser = await chromium.launch({ args: ['--no-sandbox'] });
let exitCode = 0;
try {
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.__INTEGRATION__ !== undefined, null, { timeout: 40000 });
  const report = await page.evaluate(() => window.__INTEGRATION__);
  report.consoleErrors = consoleErrors;
  console.log(JSON.stringify(report, null, 2));
  const ok = report.passed === report.total && report.total === 10 && consoleErrors.length === 0;
  if (!ok) exitCode = 1;
} catch (e) {
  console.error('RUNNER ERROR:', (e && e.stack) || e);
  exitCode = 2;
} finally {
  await browser.close();
  server.close();
}
process.exit(exitCode);
