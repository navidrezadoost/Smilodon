// WP D self-contained runner: start the static server, run Playwright against it, then stop.
// Usage: node qualification/run.mjs   [-- <extra playwright args>]
//
// Resolves the Chromium binary from PLAYWRIGHT_CHROMIUM_EXECUTABLE or the Playwright default.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { accessSync, constants } from 'node:fs';
import { extname, join, resolve, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 5178);

/**
 * Locate the Playwright CLI. This monorepo hoists `@playwright/test` to the WORKSPACE root, so the
 * binary is usually at `<repo>/node_modules/.bin/playwright` — not the package-local
 * `<pkg>/node_modules/.bin/playwright` the original code assumed (which produced an ENOENT). We try
 * the package-local bin first (a standalone checkout may have it), then walk up to the workspace
 * root. A missing binary is reported clearly instead of surfacing as a raw spawn ENOENT.
 */
function findPlaywright() {
  const candidates = [
    resolve(__dirname, '../node_modules/.bin/playwright'),
    resolve(__dirname, '../../../node_modules/.bin/playwright'),
    resolve(__dirname, '../../../../node_modules/.bin/playwright'),
  ];
  for (const c of candidates) {
    try {
      accessSync(c, constants.X_OK);
      return c;
    } catch {
      /* try next */
    }
  }
  throw new Error(
    'Playwright CLI not found (looked in: ' +
      candidates.join(', ') +
      '). Run `npm install` at the workspace root, then `npx playwright install --with-deps`.',
  );
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const filePath = normalize(join(ROOT, urlPath));
    if (!filePath.startsWith(ROOT)) return res.writeHead(403).end('forbidden');
    const body = await readFile(filePath);
    // Send an explicit Content-Length so the response is length-framed rather than
    // chunked-encoded. Firefox strictly validates transfer coding and rejects a chunked
    // stream from this server with NS_ERROR_NET_ERROR_RESPONSE, while Chromium is lenient.
    // A byte-count header is the portable, RFC-7230-canonical form all three engines accept.
    res.writeHead(200, {
      'content-type': TYPES[extname(filePath)] || 'application/octet-stream',
      'content-length': String(body.length),
      'cache-control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

await new Promise((res) => server.listen(PORT, '127.0.0.1', res));
// eslint-disable-next-line no-console
console.log(`[wp-d] static server ${PORT}`);

const playwrightBin = findPlaywright();
const pw = spawn(
  playwrightBin,
  ['test', '--config', resolve(__dirname, 'playwright.config.ts'), ...process.argv.slice(2)],
  { stdio: 'inherit', env: process.env },
);
// Always release the port, even if Playwright fails to spawn or crashes.
const code = await new Promise((res) => {
  pw.on('error', (err) => {
    // eslint-disable-next-line no-console
    console.error('[wp-d] failed to launch Playwright:', err.message);
    res(1);
  });
  pw.on('exit', (c) => res(c));
});
server.close();
process.exit(code ?? 1);
