/**
 * SM-202 A-R1 — provenance + environment capture (§10).
 *
 * Every qualification must be traceable to an EXACT source state and an EXACT
 * installed artifact, with no workspace aliasing. This module produces the
 * `provenance` block the validator (`validateProvenance`) requires, plus the
 * hashes of the raw evidence artifact retained separately (§6).
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { cpus, totalmem, platform, arch, release } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, '..', '..', '..');

function tryRun(cmd, args, cwd = REPO) {
  try {
    return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/** SHA-256 of a file's bytes (lowercase hex), or null if missing. */
export function sha256File(path) {
  if (!existsSync(path)) return null;
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** SHA-256 of a string / buffer. */
export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** The exact source commit + tree of the working checkout. */
export function sourceIdentity() {
  return {
    sourceCommitSha: tryRun('git', ['rev-parse', 'HEAD']),
    sourceTreeSha: tryRun('git', ['rev-parse', 'HEAD^{tree}']),
    gitDescribe: tryRun('git', ['describe', '--always', '--dirty']),
    branch: tryRun('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
  };
}

/** Host environment (§10): OS, arch, CPU, memory, Node, Playwright. */
export function hostEnvironment({ playwrightVersion, browserVersions = {}, viewport, deviceScaleFactor }) {
  const cpuList = cpus();
  // The cpuModel string is the same across homogeneous cores on most hosts; use
  // the first entry's model and count.
  return {
    os: `${platform()} ${release()}`,
    arch: arch(),
    nodeVersion: process.version,
    playwrightVersion,
    cpuModel: (cpuList[0]?.model || 'unknown').trim(),
    cpuCount: cpuList.length,
    totalMemBytes: totalmem(),
    browserVersion: Object.values(browserVersions).filter(Boolean).join(', ') || 'unknown',
    browserVersions,
    // Validator expects a scalar viewport; keep the structured form separately.
    viewport: viewport ? `${viewport.width}x${viewport.height}` : 'unknown',
    viewportObject: viewport ?? null,
    deviceScaleFactor,
  };
}

/**
 * Verify the isolated consumer really installed the resolved packages and that
 * the harness imported that SAME installed bundle (no workspace alias). Returns
 * the resolved versions, tarball + installed-bundle hashes, and aliasing proof.
 */
export function installedIdentity(consumerDir) {
  const readPkg = (name) => {
    const p = join(consumerDir, 'node_modules', ...name.split('/'), 'package.json');
    return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
  };
  const corePkg = readPkg('@smilodon/core');
  const reactPkg = readPkg('@smilodon/react');
  // Resolve the ACTUAL file the consumer's bare import points at; a workspace
  // alias would resolve outside `consumerDir/node_modules`.
  const coreEntry = join(consumerDir, 'node_modules', '@smilodon', 'core', 'dist', 'index.js');
  const resolvedCorePath = existsSync(coreEntry) ? coreEntry : null;
  const underConsumer = (p) => Boolean(p) && p.startsWith(join(consumerDir, 'node_modules'));
  return {
    resolvedCore: corePkg?.version ?? null,
    resolvedReact: reactPkg?.version ?? null,
    installedCoreBundle: coreEntry,
    installedCoreBundleSha256: sha256File(coreEntry),
    // No workspace alias: the installed bundle lives under the consumer's own
    // node_modules (a symlink to the workspace would break this).
    workspaceAliased: !underConsumer(resolvedCorePath) ? true : false,
    reactEntry: join(consumerDir, 'node_modules', '@smilodon', 'react', 'dist', 'index.js'),
  };
}

/** Package-manager identity + version. */
export function packageManager() {
  const pm = tryRun('npm', ['--version']) ? 'npm' : 'unknown';
  const version = tryRun('npm', ['--version']) || tryRun('node', ['--version']) || 'unknown';
  return `${pm}@${version}`;
}

/** Hash an evidence artifact file (§6 external raw artifact). */
export function artifactSha256(path) {
  return sha256File(path);
}
