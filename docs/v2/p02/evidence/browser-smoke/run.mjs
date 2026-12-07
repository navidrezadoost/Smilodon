// Real-browser E2E smoke for @smilodon/data-hub (Chromium, Playwright).
// Serves this evidence index.html plus the built packages/data-hub dist/, and asserts
// real IndexedDB persistence, selected-record resolution, and a real module-worker round-trip.
// Usage: node run.mjs <packageRoot>   (run from a dir where `playwright` resolves, e.g. repo root).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = process.argv[2];
if (!ROOT) { console.error('usage: node run.mjs <packageRoot>'); process.exit(2); }

// Serve the smoke page from THIS evidence directory (so no scratch HTML lives in the package),
// and map `/dist/*` onto the built package output under ROOT.
const EVIDENCE_DIR = fileURLToPath(new URL('.', import.meta.url));
const MIME = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.map': 'application/json', '.css': 'text/css' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const p = (pathname === '/' || pathname === '/index.html')
      ? join(EVIDENCE_DIR, 'index.html')
      : join(ROOT, pathname);
    const data = await readFile(p);
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ args: ['--no-sandbox'] });
let exitCode = 0;
try {
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  await page.goto(`${base}/`);
  await page.waitForFunction(() => window.__SMOKE__ !== undefined, null, { timeout: 15000 });
  const result = await page.evaluate(() => window.__SMOKE__);
  console.log('SMOKE RESULT:', JSON.stringify(result, null, 2));
  const ok = result.idb && result.resolve && result.worker && result.errors.length === 0;
  if (!ok) exitCode = 1;
} catch (e) {
  console.error('RUNNER ERROR:', e && e.stack || e);
  exitCode = 2;
} finally {
  await browser.close();
  server.close();
}
process.exit(exitCode);
