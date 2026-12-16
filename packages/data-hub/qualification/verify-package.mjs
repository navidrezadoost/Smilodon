// WP E — package smoke verification.
//
// Asserts the BUILT package exposes the documented distribution surface:
//   - dist/index.mjs, dist/index.cjs, dist/types/index.d.ts, dist/worker.mjs all exist;
//   - the "." export resolves and the CJS/ESM entry points load;
//   - the "./worker" export resolves to an existing file and is the CSP-safe ES module worker;
//   - `dataHubWorkerUrl()` resolves in ESM; returns null (documented) in CJS.
// Run after `npm run build -w @smilodon/data-hub`. No external deps.
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(__dirname, '..');
const pkgJson = JSON.parse(readFileSync(resolve(PKG, 'package.json'), 'utf8'));

let failures = 0;
const ok = (cond, msg) => { if (!cond) { failures++; console.error('  ✗ ' + msg); } else { console.log('  ✓ ' + msg); } };

console.log('WP E — package verification');

// 1) Publishable + versioned. The package version advances with the coordinated
// release train (1.0.0 GA, 1.0.1 train alignment, ...), so assert a concrete
// semver version is declared instead of pinning the historic GA literal.
ok(pkgJson.private !== true, 'package is NOT private (publishable)');
ok(typeof pkgJson.version === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkgJson.version), `version is a concrete semver (${pkgJson.version})`);

// 2) Artifacts exist per `files`.
for (const f of ['dist/index.mjs', 'dist/index.cjs', 'dist/types/index.d.ts', 'dist/worker.mjs']) {
  ok(existsSync(resolve(PKG, f)), `artifact exists: ${f}`);
}
ok((pkgJson.files || []).includes('SUPPORT.md') || existsSync(resolve(PKG, 'SUPPORT.md')), 'SUPPORT.md shipped');

// 3) Export map entries resolve to existing files.
for (const [sub, val] of Object.entries(pkgJson.exports || {})) {
  const targets = typeof val === 'string' ? [val] : Object.values(val);
  for (const t of targets) {
    if (t === './package.json') continue;
    ok(existsSync(resolve(PKG, t)), `exports[${sub}] -> ${t} exists`);
  }
}
ok(!!pkgJson.exports?.['./worker'], '"./worker" export subpath present');

// 4) Worker is a CSP-safe ES module (no eval / new Function / Blob).
const worker = readFileSync(resolve(PKG, 'dist/worker.mjs'), 'utf8');
ok(!/\beval\s*\(/.test(worker), 'worker.mjs has no eval(');
ok(!/new\s+Function\s*\(/.test(worker), 'worker.mjs has no new Function(');
ok(!/new\s+Blob\s*\(/.test(worker), 'worker.mjs has no new Blob(');

// 5) CJS entry loads and worker-url helper returns null (documented CJS fallback).
const require = createRequire(import.meta.url);
try {
  const cjs = require(resolve(PKG, 'dist/index.cjs'));
  ok(typeof cjs.SnapshotInstaller === 'function', 'CJS: SnapshotInstaller exported');
  ok(typeof cjs.dataHubWorkerUrl === 'function', 'CJS: dataHubWorkerUrl exported');
  ok(cjs.dataHubWorkerUrl() === null, 'CJS: dataHubWorkerUrl() === null (documented fallback)');
} catch (e) {
  ok(false, 'CJS entry loads: ' + e.message);
}

// 6) ESM entry loads and worker-url helper resolves to dist/worker.mjs.
try {
  const esm = await import(pathToFileURL(resolve(PKG, 'dist/index.mjs')).href);
  ok(typeof esm.SnapshotInstaller === 'function', 'ESM: SnapshotInstaller exported');
  const url = esm.dataHubWorkerUrl();
  ok(url instanceof URL && url.pathname.endsWith('/dist/worker.mjs'), 'ESM: dataHubWorkerUrl() resolves to dist/worker.mjs');
} catch (e) {
  ok(false, 'ESM entry loads: ' + e.message);
}

if (failures > 0) {
  console.error(`\nWP E — ${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nWP E — all package checks passed');
