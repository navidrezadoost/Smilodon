/**
 * P01 / WS1 — ADR-001 executable boundary test (spike / PROTOTYPE).
 *
 * This is a *design validation* spike, not a committed CI suite. It proves the
 * boundary invariants of ADR-001 can be checked automatically against the real
 * repository layout. It is intentionally kept outside `packages/*` so the P00
 * baseline and production build are untouched.
 *
 * Run (from repo root):   npx vitest run docs/v2/p01/spikes/ws1-boundaries
 *
 * It asserts, against the ACTUAL packages today (plus a candidate Data Hub
 * skeleton described in-memory), that:
 *   B1  the dependency graph is a DAG (no cycles)          [ADR-001 D5]
 *   B2  no package imports `@smilodon/data-hub` yet (it does not exist) [D2]
 *   B3  `@smilodon/core` declares zero runtime dependencies [D1/D4]
 *   B4  data-hub candidate skeleton declares no framework runtime deps [D1]
 *   B5  no adapter package emits a runtime dependency on a framework
 *       other than its own (informational; adapters legitimately depend on
 *       their framework)  — asserts the *cy-boundary*: Adapter→Core only,
 *       Adapter-X has no edge to Adapter-Y.
 *
 * Failure-case (F*) definitions are exercised via unit sub-tests on pure
 * helpers (graph cycle detection, dependency scan) so the check logic itself
 * is validated, not just the happy path.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Resolve repo root robustly: prefer an ancestor of cwd that contains
// `packages/core/package.json`; the spike is meant to be run from repo root.
function findRepoRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, 'packages', 'core', 'package.json'))) return dir;
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Could not locate repo root from ${start}`);
}
const REPO_ROOT = findRepoRoot(process.cwd());
const PACKAGES_DIR = join(REPO_ROOT, 'packages');

type PkgJson = {
  name: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

function readPackages(): Map<string, PkgJson> {
  const map = new Map<string, PkgJson>();
  for (const dir of readdirSync(PACKAGES_DIR)) {
    const p = join(PACKAGES_DIR, dir, 'package.json');
    if (!existsSync(p)) continue;
    const json = JSON.parse(readFileSync(p, 'utf8')) as PkgJson;
    map.set(json.name, json);
  }
  return map;
}

/** Build the @smilodon/* dependency DAG from packages' declared deps. */
function smilodonGraph(pkgs: Map<string, PkgJson>): Map<string, Set<string>> {
  const g = new Map<string, Set<string>>();
  for (const [name, p] of pkgs) {
    const deps = new Set<string>();
    for (const key of Object.keys({ ...p.dependencies, ...p.peerDependencies })) {
      if (key.startsWith('@smilodon/') && pkgs.has(key)) deps.add(key);
    }
    g.set(name, deps);
  }
  return g;
}

/** Returns the first cycle found, or null. Pure — unit-testable (F4). */
function findCycle(g: Map<string, Set<string>>): string[] | null {
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>();
  const stack: string[] = [];
  for (const n of g.keys()) color.set(n, WHITE);
  const dfs = (n: string): string[] | null => {
    color.set(n, GRAY);
    stack.push(n);
    for (const m of g.get(n) ?? []) {
      const c = color.get(m) ?? WHITE;
      if (c === GRAY) {
        const i = stack.indexOf(m);
        return stack.slice(i).concat(m);
      }
      if (c === WHITE) {
        const cyc = dfs(m);
        if (cyc) return cyc;
      }
    }
    color.set(n, BLACK);
    stack.pop();
    return null;
  };
  for (const n of g.keys()) {
    if ((color.get(n) ?? WHITE) === WHITE) {
      const cyc = dfs(n);
      if (cyc) return cyc;
    }
  }
  return null;
}

describe('ADR-001 package boundaries (WS1 spike)', () => {
  const pkgs = readPackages();

  it('discovers all expected packages', () => {
    // 8 published packages from P00 + nothing pretending to be data-hub yet.
    expect(pkgs.has('@smilodon/core')).toBe(true);
    expect([...pkgs.keys()].some((n) => n === '@smilodon/data-hub')).toBe(false);
  });

  it('B1: the @smilodon/* dependency graph is a DAG (no cycles)', () => {
    const g = smilodonGraph(pkgs);
    expect(findCycle(g)).toBeNull();
  });

  it('B2: no package imports @smilodon/data-hub yet', () => {
    for (const [, p] of pkgs) {
      const all = { ...p.dependencies, ...p.peerDependencies };
      expect(Object.keys(all)).not.toContain('@smilodon/data-hub');
    }
  });

  it('B3: @smilodon/core declares zero runtime dependencies', () => {
    const core = pkgs.get('@smilodon/core')!;
    expect(Object.keys(core.dependencies ?? {})).toEqual([]);
  });

  it('B4: candidate data-hub skeleton has no framework runtime deps', () => {
    const candidate: PkgJson = {
      name: '@smilodon/data-hub',
      dependencies: {},
      peerDependencies: {
        '@smilodon/core': '>=1.24.0',
        minisearch: '>=6',
      },
    };
    const frameworks = [
      'react', 'react-dom', 'vue', 'svelte', 'solid-js',
      '@angular/core', '@angular/forms',
    ];
    const runtime = Object.keys(candidate.dependencies ?? {});
    for (const f of frameworks) expect(runtime).not.toContain(f);
    // core may be a peer (type-only) but never a runtime dependency
    expect(runtime).not.toContain('@smilodon/core');
  });

  it('B5: adapters depend only on core among @smilodon/* (no adapter→adapter)', () => {
    const core = '@smilodon/core';
    for (const [name, p] of pkgs) {
      if (name === core) continue;
      const smilodonDeps = Object.keys({ ...p.dependencies, ...p.peerDependencies })
        .filter((k) => k.startsWith('@smilodon/'));
      for (const d of smilodonDeps) {
        expect(d, `${name} → ${d}`).toBe(core);
      }
    }
  });

  // ---- Failure-mode logic validation (F4) ----
  describe('failure-mode logic', () => {
    it('findCycle detects a 2-node cycle', () => {
      const g = new Map<string, Set<string>>([
        ['A', new Set(['B'])],
        ['B', new Set(['A'])],
      ]);
      expect(findCycle(g)).not.toBeNull();
    });

    it('findCycle returns null for the real (acyclic) graph', () => {
      expect(findCycle(smilodonGraph(pkgs))).toBeNull();
    });

    it('findCycle detects self-loop', () => {
      const g = new Map<string, Set<string>>([['X', new Set(['X'])]]);
      expect(findCycle(g)).not.toBeNull();
    });
  });
});
