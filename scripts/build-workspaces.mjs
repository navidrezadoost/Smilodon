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
      // Build dependencies are the local `@smilodon/*` packages this workspace
      // resolves at BUILD time. A workspace's emitted declarations are resolved
      // by its tsconfig through node_modules -> `<dep>/package.json#types`, i.e.
      // the dependency's `dist`. Therefore any local package listed in
      // `dependencies` or `peerDependencies` must be built first.
      //
      // `devDependencies` are deliberately excluded: they are test-only and do
      // not contribute to the published `.d.ts` surface, so they must not force
      // a build-order edge (they would otherwise create a cycle once two
      // packages devDepend on each other for tests). tsconfig `paths` also does
      // not create build edges, because build configs may clear `paths` to force
      // resolution through the dependency's built `dist` (see data-hub-vanilla).
      const runtimeDeps = {
        ...(manifest.dependencies || {}),
        ...(manifest.peerDependencies || {}),
      };
      return {
        name: manifest.name,
        dir,
        build: manifest.scripts?.build,
        group,
        buildDeps: Object.keys(runtimeDeps),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readDirNames(dir) {
  return readdirSync(dir);
}

/**
 * Order workspaces by build dependency, so every consumer builds after what it
 * resolves at build time:
 *   1. @smilodon/core has no local dependencies and builds first.
 *   2. Every other workspace builds after any *local* workspace listed in its
 *      `dependencies`/`peerDependencies` (its emitted `.d.ts` resolves those
 *      through their `dist`).
 *   3. Ties are broken alphabetically so the order is fully deterministic.
 *   4. Leaf apps (workspace group `app`, e.g. playground) always build last: they
 *      bundle every adapter's `dist` (via Vite resolution) even when their
 *      manifest only declares a subset as dependencies.
 *
 * This is a topological sort (Kahn's algorithm). Build edges are derived from
 * each manifest's runtime/peer deps, NOT from naming order, so the result does
 * not depend on how packages happen to sort (e.g. `data-hub` before
 * `data-hub-vanilla`) and a cycle in declared build deps fails loudly instead of
 * silently producing a wrong order.
 *
 * @param {Array<{name: string, group?: string, buildDeps?: string[], build?: string}>} workspaces
 * @returns {Array<{name: string}>}
 */
export function orderForBuild(workspaces) {
  const core = workspaces.filter((w) => w.name === CORE_NAME);
  if (core.length !== 1) {
    throw new Error(`Expected exactly one ${CORE_NAME} workspace, found ${core.length}`);
  }

  const byName = new Map(workspaces.map((w) => [w.name, w]));
  // Only edges between workspaces that are actually part of the build matter.
  const buildable = new Set(workspaces.filter((w) => typeof w.build === 'string').map((w) => w.name));

  // deps[name] = set of local build dependencies that must precede `name`.
  const deps = new Map();
  // dependents[dep] = set of workspaces that must build after `dep`.
  const dependents = new Map();
  for (const name of buildable) dependents.set(name, new Set());

  for (const w of workspaces) {
    if (!buildable.has(w.name)) continue;
    const localDeps = (w.buildDeps || []).filter((d) => d !== w.name && buildable.has(d));
    deps.set(w.name, new Set(localDeps));
    // Leaf apps build after EVERY non-app buildable workspace: they bundle the
    // adapters' dist even when the manifest under-declares dependencies.
    if (w.group === 'app') {
      for (const other of workspaces) {
        if (other.group !== 'app' && other.name !== w.name && buildable.has(other.name)) {
          deps.get(w.name).add(other.name);
        }
      }
    }
    for (const d of deps.get(w.name)) {
      if (!byName.has(d)) continue;
      dependents.get(d).add(w.name);
    }
  }

  const remaining = new Map([...deps].map(([name, set]) => [name, new Set(set)]));
  const ready = [...remaining.keys()]
    .filter((name) => remaining.get(name).size === 0)
    .sort((a, b) => a.localeCompare(b));
  const ordered = [];

  while (ready.length > 0) {
    const name = ready.shift();
    remaining.delete(name);
    ordered.push(name);
    for (const dependent of dependents.get(name) || []) {
      const set = remaining.get(dependent);
      if (!set) continue;
      set.delete(name);
      if (set.size === 0) {
        // Insert keeping alphabetical order among currently-ready nodes.
        const insertAt = ready.findIndex((n) => n.localeCompare(dependent) > 0);
        if (insertAt === -1) ready.push(dependent);
        else ready.splice(insertAt, 0, dependent);
      }
    }
  }

  if (remaining.size > 0) {
    const cyc = [...remaining.keys()].join(', ');
    throw new Error(`Build dependency cycle detected among workspaces: ${cyc}`);
  }

  // Preserve full entries (dir/build/group) for each ordered name.
  return ordered.map((name) => byName.get(name));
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
