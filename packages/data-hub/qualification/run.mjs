// WP D self-contained runner: start the static server, run Playwright against it, then stop.
// Usage: node qualification/run.mjs   [-- <extra playwright args>]
//
// Resolves the Chromium binary from PLAYWRIGHT_CHROMIUM_EXECUTABLE or the Playwright default.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 5178);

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
    res.writeHead(200, { 'content-type': TYPES[extname(filePath)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

await new Promise((res) => server.listen(PORT, '127.0.0.1', res));
// eslint-disable-next-line no-console
console.log(`[wp-d] static server ${PORT}`);

const pw = spawn(
  resolve(__dirname, '../node_modules/.bin/playwright'),
  ['test', '--config', resolve(__dirname, 'playwright.config.ts'), ...process.argv.slice(2)],
  { stdio: 'inherit', env: process.env },
);
const code = await new Promise((res) => pw.on('exit', res));
server.close();
process.exit(code ?? 1);
