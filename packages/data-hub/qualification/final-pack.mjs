#!/usr/bin/env node
/**
 * R4 §5 — Final artifact packer for the Data Hub 1.0.0 GA + Core 1.25.0 candidate.
 *
 * Packs the four FINAL artifacts (Core 1.25.0, data-hub 1.0.0, data-hub-vanilla 1.0.0,
 * data-hub-react 1.0.0) from the CURRENT source into docs/releases/DATA-HUB-1.0.0-FINAL/,
 * and writes FINAL-MANIFEST.json with per-artifact inventory + sizes + sha256 + sha512 +
 * npm integrity, plus provenance (git SHA of the working tree at pack time).
 *
 * Deterministic: uses `npm pack --workspace` exactly like the qualification harness, so the
 * archive bytes match what a consumer would install. Run AFTER building (npm run build -w ...).
 *
 * Usage:  node packages/data-hub/qualification/final-pack.mjs
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const outDir = join(repoRoot, 'docs', 'releases', 'DATA-HUB-1.0.0-FINAL');

const PACKAGES = [
  { workspace: 'core', expectName: '@smilodon/core', expectVersion: '1.25.0' },
  { workspace: 'data-hub', expectName: '@smilodon/data-hub', expectVersion: '1.0.0' },
  { workspace: 'data-hub-vanilla', expectName: '@smilodon/data-hub-vanilla', expectVersion: '1.0.0' },
  { workspace: 'data-hub-react', expectName: '@smilodon/data-hub-react', expectVersion: '1.0.0' },
];

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: repoRoot, stdio: opts.capture ? 'pipe' : 'inherit', encoding: 'utf8' });
}
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const sha512b64 = (buf) => createHash('sha512').update(buf).digest('base64');

function gitSha() {
  try { return run('git', ['rev-parse', 'HEAD'], { capture: true }).trim(); } catch { return null; }
}
function gitDescribe() {
  try { return run('git', ['rev-parse', '--short', 'HEAD'], { capture: true }).trim(); } catch { return null; }
}

function assertBuilt(workspace) {
  const dist = join(repoRoot, 'packages', workspace, 'dist');
  if (!existsSync(dist)) throw new Error(`@smilodon/${workspace} has no dist/ — run: npm run build -w @smilodon/${workspace}`);
}

function packOne(p, tmpDir) {
  assertBuilt(p.workspace);
  run('npm', ['pack', '--workspace', p.expectName, '--pack-destination', tmpDir]);
  const manifest = JSON.parse(readFileSync(join(repoRoot, 'packages', p.workspace, 'package.json'), 'utf8'));
  if (manifest.name !== p.expectName) throw new Error(`name mismatch: ${manifest.name} != ${p.expectName}`);
  if (manifest.version !== p.expectVersion) throw new Error(`version mismatch: ${manifest.version} != ${p.expectVersion}`);
  const file = `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`;
  return { file, src: join(tmpDir, file), manifest };
}

function main() {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const tmpDir = mkdtempSync(join(tmpdir(), 'final-pack-'));

  const artifacts = [];
  try {
    for (const p of PACKAGES) {
      const { file, src, manifest } = packOne(p, tmpDir);
      const buf = readFileSync(src);
      const dest = join(outDir, file);
      writeFileSync(dest, buf);
      const inventory = run('tar', ['-tzf', dest], { capture: true }).trim().split('\n').filter(Boolean).sort();
      const hasSparse = inventory.some((e) => /dist\/sparse\.(js|cjs)$/.test(e));
      artifacts.push({
        workspace: p.workspace,
        name: manifest.name,
        version: manifest.version,
        file,
        bytes: buf.length,
        sha256: sha256(buf),
        sha512: sha512b64(buf),
        integrity: `sha512-${sha512b64(buf)}`,
        exports: manifest.exports ? Object.keys(manifest.exports).sort() : null,
        hasSparseSubpath: hasSparse,
        entryCount: inventory.length,
        inventory,
      });
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  const finalManifest = {
    title: 'Data Hub 1.0.0 GA — final publication artifacts',
    generatedAt: new Date().toISOString(),
    gitSha: gitSha(),
    gitShort: gitDescribe(),
    node: process.version,
    npm: (() => { try { return run('npm', ['--version'], { capture: true }).trim(); } catch { return null; } })(),
    note: 'Packed from the CURRENT source with `npm pack --workspace`. Core 1.25.0 is a candidate (unpublished).',
    publishOrder: ['@smilodon/core@1.25.0', '@smilodon/data-hub@1.0.0', '@smilodon/data-hub-vanilla@1.0.0', '@smilodon/data-hub-react@1.0.0'],
    artifacts,
  };
  writeFileSync(join(outDir, 'FINAL-MANIFEST.json'), JSON.stringify(finalManifest, null, 2) + '\n');

  console.log(`Wrote ${artifacts.length} artifacts + FINAL-MANIFEST.json to ${outDir}`);
  for (const a of artifacts) {
    console.log(`  ${a.name}@${a.version}  ${a.file}  ${a.bytes}B  sha256=${a.sha256.slice(0, 16)}…  sparse=${a.hasSparseSubpath}`);
  }
}

main();
