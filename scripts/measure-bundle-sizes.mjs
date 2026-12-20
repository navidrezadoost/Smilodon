#!/usr/bin/env node
/**
 * Reproducible bundle-size report (Workstream A — TL-SMILODON-PRODUCT-HARDENING-001).
 *
 * Measures the ACTUAL built dist artifacts for every published package and
 * writes a machine-readable report:
 *
 *   docs/architecture/baseline/tl-product-hardening-001/bundle-sizes.json
 *
 * Columns: package, version, entrypoint, format, raw, gzip, brotli.
 *
 * Usage (after `npm run build`):
 *   node scripts/measure-bundle-sizes.mjs
 *
 * Determinism: gzip uses level 9, brotli uses default quality; both are
 * computed directly from bytes on disk (no network).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const packagesDir = join(repoRoot, 'packages');
const outputPath = process.env.BUNDLE_SIZE_REPORT
  ?? join(repoRoot, 'docs/architecture/baseline/tl-product-hardening-001/bundle-sizes.json');

const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.css', '.json', '.map']);

function measure(file) {
  const buf = readFileSync(file);
  return {
    raw: buf.length,
    gzip: gzipSync(buf, { level: 9 }).length,
    brotli: brotliCompressSync(buf).length,
  };
}

function listDistFiles(pkgDir) {
  const distDir = join(pkgDir, 'dist');
  if (!existsSync(distDir)) return [];
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        // Skip type declaration trees (not runtime payload).
        if (entry === 'types') continue;
        walk(full);
      } else if (txtExtension(full)) {
        out.push(full);
      }
    }
  };
  walk(distDir);
  return out.sort();
}

function txtExtension(f) {
  for (const ext of TEXT_EXT) if (f.endsWith(ext)) return true;
  return false;
}

const report = {
  generatedAt: new Date().toISOString(),
  methodology: {
    gzip: 'zlib.gzipSync(level=9) over the exact dist file bytes',
    brotli: 'zlib.brotliCompressSync(default quality) over the exact dist file bytes',
    scope: 'built dist runtime files per package (type declaration trees excluded)',
    command: 'npm run build && node scripts/measure-bundle-sizes.mjs',
  },
  packages: [],
};

for (const pkgName of readdirSync(packagesDir).sort()) {
  const pkgDir = join(packagesDir, pkgName);
  const manifestPath = join(pkgDir, 'package.json');
  if (!existsSync(manifestPath)) continue;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const files = listDistFiles(pkgDir);
  if (files.length === 0) continue;

  const entries = files.map((f) => {
    const m = measure(f);
    return {
      file: relative(repoRoot, f),
      bytes: m.raw,
      gzip: m.gzip,
      brotli: m.brotli,
    };
  });

  // Identify public entrypoints from package.json `exports`/`main`/`module`.
  const entrypoints = new Set();
  if (typeof manifest.main === 'string') entrypoints.add(manifest.main.replace(/^\.\//, ''));
  if (typeof manifest.module === 'string') entrypoints.add(manifest.module.replace(/^\.\//, ''));
  const collect = (value) => {
    if (typeof value === 'string') {
      if (value.startsWith('./dist/')) entrypoints.add(value.replace(/^\.\//, ''));
    } else if (value && typeof value === 'object') {
      for (const v of Object.values(value)) collect(v);
    }
  };
  if (manifest.exports) collect(manifest.exports);

  report.packages.push({
    name: manifest.name,
    version: manifest.version,
    dependencies: manifest.dependencies ?? {},
    peerDependencies: manifest.peerDependencies ?? {},
    entrypoints: [...entrypoints].sort(),
    files: entries,
  });
}

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');

// Human-readable summary to stdout.
for (const pkg of report.packages) {
  console.log(`\n${pkg.name}@${pkg.version}`);
  for (const f of pkg.files) {
    console.log(
      `  ${f.file.replace(`packages/${pkg.name.split('/')[1]}/`, '')}  raw=${f.bytes}  gzip=${f.gzip}  brotli=${f.brotli}`
    );
  }
}
console.log(`\nWrote ${relative(repoRoot, outputPath)}`);
