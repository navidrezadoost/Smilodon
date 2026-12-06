// P05-W08.6 — Cross-engine synchronization qualification runner.
//
//   NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
//     node docs/v2/p05/evidence/w08-engine/run.mjs
//
// Bundles entry.ts to a browser ESM fixture, serves it, and runs window.__SP5W08_ENGINE__.run()
// in Playwright Chromium, Firefox and WebKit (each against its engine's NATIVE IndexedDB).
// WebKit is only available inside the Playwright container image (see docs); when a given engine's
// browser binary is not installed the runner records it as SKIPPED (not a pass), so the gap is
// visible rather than hidden.
//
// Environment:
//   SP5W08_ENGINES  comma list subset of {chromium,firefox,webkit} (default all three)
import http from 'node:http';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { chromium, firefox, webkit } from 'playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../../../..');
const ESBUILD = join(REPO, 'node_modules/.bin/esbuild');
const TS_CONFIG = join(REPO, 'packages/data-hub/tsconfig.build.json');

const TMP_ENTRY = join(REPO, `.sp5w08e-entry-${process.pid}.ts`);
const ENTRY_BUNDLE = join(REPO, `.sp5w08e-entry-${process.pid}.mjs`);

const LAUNCHERS = { chromium, firefox, webkit };

function esbuild(input, output) {
  const r = spawnSync(
    ESBUILD,
    [input, '--bundle', '--format=esm', '--platform=browser', '--tsconfig=' + TS_CONFIG,
      `--outfile=${output}`, '--log-level=error'],
    { cwd: REPO, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error('esbuild failed for ' + input + ':\n' + (r.stderr || r.stdout));
}

async function qualifyEngine(name) {
  const launcher = LAUNCHERS[name];
  let browser;
  try {
    browser = await launcher.launch({ args: name === 'chromium' ? ['--no-sandbox'] : [] });
  } catch (e) {
    const msg = String(e?.message ?? e);
    const missing = /Executable doesn't exist|is not found|host system is missing dependencies|WebKit/i.test(msg);
    return { engine: name, status: missing ? 'skipped' : 'error', detail: msg.split('\n')[0] };
  }
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err?.message ?? err)));
    await page.goto(BASE);
    await page.waitForFunction(() => globalThis.__SP5W08_ENGINE__?.ready === true, null, { timeout: 30000 });
    const result = await page.evaluate(() => globalThis.__SP5W08_ENGINE__.run());
    await context.close();
    const allOk = result.checks.every((c) => c.ok);
    return {
      engine: name,
      version: browser.version(),
      reportedEngine: result.engine,
      status: allOk && pageErrors.length === 0 ? 'pass' : 'fail',
      pageErrors,
      checks: result.checks,
    };
  } finally {
    await browser.close();
  }
}

let BASE;
try {
  await writeFile(TMP_ENTRY, await readFile(join(HERE, 'entry.ts')));
  esbuild(TMP_ENTRY, ENTRY_BUNDLE);

  const HTML = `<!doctype html><html><head><meta charset="utf-8"><title>sp5-w08-engine</title></head>
<body><script type="module" src="/entry.mjs"></script></body></html>`;

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(HTML);
        return;
      }
      if (url.pathname === '/entry.mjs') {
        res.writeHead(200, { 'content-type': 'text/javascript' });
        res.end(await readFile(ENTRY_BUNDLE));
        return;
      }
      res.writeHead(404);
      res.end('not found');
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}/`;

  const engines = (process.env.SP5W08_ENGINES || 'chromium,firefox,webkit')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s in LAUNCHERS);

  const results = [];
  try {
    for (const engine of engines) {
      console.log(`[sp5w08-engine] qualifying ${engine} ...`);
      const r = await qualifyEngine(engine);
      results.push(r);
      if (r.checks) {
        for (const c of r.checks) console.log(`  ${r.status === 'skipped' ? '-' : c.ok ? 'PASS' : 'FAIL'} ${c.name}: ${c.detail}`);
      } else {
        console.log(`  ${r.status.toUpperCase()} ${r.detail ?? ''}`);
      }
    }
  } finally {
    server.close();
  }

  const out = {
    generatedAt: new Date().toISOString(),
    node: process.version,
    isolation: 'each engine: fresh context, native IndexedDB; E1..E7 assert result AND committed state',
    results,
  };
  await writeFile(join(HERE, 'result.json'), JSON.stringify(out, null, 2) + '\n');

  const lines = ['P05-W08.6 cross-engine sync qualification — ' + out.generatedAt, `Node ${out.node}`, ''];
  for (const r of results) {
    const tag = r.status === 'skipped' ? 'SKIPPED' : r.status.toUpperCase();
    lines.push(`### ${r.engine}${r.version ? ' ' + r.version : ''} — ${tag}${r.reportedEngine ? ` (reported ${r.reportedEngine})` : ''}`);
    if (r.checks) {
      for (const c of r.checks) lines.push(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}: ${c.detail}`);
    } else if (r.detail) {
      lines.push(`  ${r.detail}`);
    }
    lines.push('');
  }
  await writeFile(join(HERE, 'result.txt'), lines.join('\n') + '\n');
  console.log('\n' + lines.join('\n'));

  // Exit non-zero only when an executed engine FAILED (skips do not fail the run, but are reported).
  if (results.some((r) => r.status === 'fail' || r.status === 'error')) process.exitCode = 1;
} finally {
  await unlink(TMP_ENTRY).catch(() => {});
  await unlink(ENTRY_BUNDLE).catch(() => {});
}
