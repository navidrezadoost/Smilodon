#!/usr/bin/env node
// Deterministic workspace build orchestrator.
//
// The root `build` script previously ran `npm run build --workspaces`, which
// builds workspaces in directory-name order. Because `packages/angular` sorts
// before `packages/core`, the Angular package (@smilodon/angular) was compiled
// BEFORE @smilodon/core emitted its `dist/types/src/index.d.ts` declarations.
// ng-packagr resolves `@smilodon/core` through its package.json `types`/`exports`
// fields (NOT the tsconfig `paths` map), so on a clean checkout it could not
// find those declarations and failed with:
//
//   error TS2307: Cannot find module '@smilodon/core' or its corresponding
//   type declarations.
//
// This orchestrator makes the build dependency-aware. It derives the real
// build graph from the workspace layout and each package's imports:
//   1. @smilodon/core   — the foundation every consumer resolves types/exports from
//   2. packages/*       — the framework adapters (all depend on core's dist)
//   3. top-level apps   — e.g. playground, which imports every adapter's dist
// Each workspace is built exactly once (no redundant rebuild of core) and no
// source, export or tsconfig path changes are required.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORE_NAME = '@smilodon/core';

/**
 * Expand the `workspaces` globs from the root package.json into concrete
 * package directories that contain a package.json.
 *
 * Each entry records the `group`: `packages` for workspaces expanded from a
 * `.../**` glob (the adapter packages) and `app` for a bare path workspace
 * such as `playground` (a leaf consumer that imports the adapters).
 *
 * @param {string} root
 * @returns {Array<{name: string, dir: string, build?: string, group: 'packages'|'app'}>}
 */
export function resolveWorkspaces(root = ROOT) {
  const rootManifest = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const globs = Array.isArray(rootManifest.workspaces)
    ? rootManifest.workspaces
    : rootManifest.workspaces?.packages ?? [];
  const directories = new Map();
  for (const glob of globs) {
    // Support the two forms used in this repository: `packages/*` (adapter
    // group) and bare package paths such as `playground` (app group).
    if (glob.endsWith('/*')) {
      const base = glob.slice(0, -2);
      const baseDir = path.join(root, base);
      if (!existsSync(baseDir)) continue;
      for (const entry of readDirNames(baseDir)) {
        const dir = path.join(baseDir, entry);
        if (existsSync(path.join(dir, 'package.json'))) directories.set(dir, 'packages');
      }
    } else {
      const dir = path.join(root, glob);
      if (existsSync(path.join(dir, 'package.json'))) directories.set(dir, 'app');
    }
  }
  return [...directories.entries()]
    .map(([dir, group]) => {
      const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      return { name: manifest.name, dir, build: manifest.scripts?.build, group };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readDirNames(dir) {
  return readdirSync(dir);
}

/**
 * Order workspaces by build dependency, so every consumer builds after what it
 * imports:
 *   1. @smilodon/core first
 *   2. adapter packages (`packages/*`) next, in deterministic name order
 *   3. leaf apps (e.g. playground) last, since they import the adapters
 *
 * @param {Array<{name: string, group?: string}>} workspaces
 * @returns {Array<{name: string}>}
 */
export function orderForBuild(workspaces) {
  const core = workspaces.filter((w) => w.name === CORE_NAME);
  if (core.length !== 1) {
    throw new Error(`Expected exactly one ${CORE_NAME} workspace, found ${core.length}`);
  }
  const rest = workspaces.filter((w) => w.name !== CORE_NAME);
  const adapters = rest.filter((w) => w.group !== 'app');
  const apps = rest.filter((w) => w.group === 'app');
  return [...core, ...adapters, ...apps];
}

function runNpmBuild(root, name) {
  const result = spawnSync('npm', ['run', 'build', '-w', name], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    throw new Error(`Building workspace ${name} failed with exit code ${result.status}`);
  }
}

function main() {
  const workspaces = resolveWorkspaces(ROOT);
  const ordered = orderForBuild(workspaces).filter((w) => typeof w.build === 'string');
  const names = ordered.map((w) => w.name);
  console.log(`[build-workspaces] build order: ${names.join(' -> ')}`);
  for (const workspace of ordered) {
    console.log(`[build-workspaces] building ${workspace.name}`);
    runNpmBuild(ROOT, workspace.name);
  }
  console.log(`[build-workspaces] done (${ordered.length} workspaces)`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    main();
  } catch (error) {
    console.error(`[build-workspaces] error: ${error.message}`);
    process.exit(1);
  }
}
