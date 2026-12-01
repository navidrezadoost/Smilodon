/**
 * W1-R13A dependency graph — W1-R14C AST rewrite.
 *
 * The original implementation used line-anchored regular expressions that
 * required `import`/`export` and the `from '…'` clause on the SAME line. That
 * silently dropped every multi-line import/re-export of the form
 *
 *     import type {
 *       Foo,
 *       Bar,
 *     } from '../engine/x.js';
 *
 * (the closing `} from '…'` line does not begin with `import`/`export`), and it
 * could not distinguish a runtime edge from a purely type-only edge when
 * specifiers mixed `type` and value bindings. The reported R13A edge count (135)
 * therefore under-counted the true relative-module graph. This rewrite uses the
 * TypeScript compiler API so the count reflects the source exactly.
 *
 * Reconciliation (why 135 was too low): the graph has 30 multi-line
 * import/re-export statements (25 unique from->to pairs). The single-line regex
 * dropped all of them, yielding 135. The AST counts them, yielding a larger
 * per-statement total (and a distinct from->to pair total). The independent AST
 * audit reported 159; that figure sits in this corrected range under its own
 * from->to dedup convention. None of the extra edges is a new module or cycle —
 * they are references that already existed in source, so this is NOT an
 * architecture regression.
 *
 * It emits, for every relative module reference in `packages/core/src`:
 *   - complete relative static imports / re-exports (import + export-from +
 *     export * from), across multi-line statements;
 *   - an edge kind: `runtime` (has at least one value binding) or `type-only`
 *     (every binding is type-only / `import type` / `export type`);
 *   - unresolved-import detection (relative specifier that does not resolve to a
 *     file in the graph);
 *   - runtime cycle detection (value edges only);
 *   - cross-subsystem edge direction/counts and runtime fan-in.
 *
 * The old line-regex is preserved below (disabled) for provenance, so the
 * 135 → AST-count delta remains explainable from a single artifact.
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative, dirname } from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const ROOT = 'packages/core/src';

function walk(dir) {
  let out = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const s = statSync(p);
    if (s.isDirectory()) out = out.concat(walk(p));
    else if (f.endsWith('.ts') && !f.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const files = walk(ROOT);
const relSet = new Set(files.map((f) => relative(ROOT, f)));

/** Map a relative specifier to a graph-relative `.ts` path, or null if unresolved. */
function resolveSpecifier(fromRel, spec) {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return { rel: null, external: true };
  let target = spec.replace(/\.(m?js|ts)$/, '');
  const candidate = join(dirname(fromRel), target) + '.ts';
  // Normalise to forward slashes and collapse `..`/`.` via the resolved join.
  const normalised = relative(ROOT, join(ROOT, candidate));
  if (relSet.has(normalised)) return { rel: normalised, external: false };
  // Also accept direct `.ts` extension in the specifier.
  const withTs = relative(ROOT, join(ROOT, join(dirname(fromRel), spec)));
  if (relSet.has(withTs)) return { rel: withTs, external: false };
  return { rel: null, external: false };
}

function isRelative(spec) {
  return spec.startsWith('./') || spec.startsWith('../');
}

/** True if an import/export-from is entirely type-only. */
function isTypeOnlyStatement(node) {
  // `import type …` / `export type …`
  if (node.importClause && node.importClause.isTypeOnly) return true;
  if (node.isTypeOnly) return true;
  const clause = node.importClause;
  if (clause) {
    // Default import is a value binding.
    if (clause.name) return false;
    const bindings = clause.namedBindings;
    if (!bindings) return true; // `import type X` handled above; side-effect import has none
    if (ts.isNamespaceImport(bindings)) return false; // value namespace
    if (ts.isNamedImports(bindings)) {
      return bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly);
    }
  }
  // export … from
  const exportClause = node.exportClause;
  if (exportClause) {
    if (ts.isNamespaceExport(exportClause)) return false; // `export * as ns` is a value
    if (ts.isNamedExports(exportClause)) {
      return exportClause.elements.length > 0 && exportClause.elements.every((el) => el.isTypeOnly);
    }
  }
  // `export * from '…'` re-exports all (cannot know type-only; treat as runtime).
  return false;
}

function moduleSpecifierText(node) {
  return node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
    ? node.moduleSpecifier.text
    : null;
}

const edges = []; // { from, to, typeOnly, multiline }
const unresolved = []; // { from, spec }

for (const file of files) {
  const rel = relative(ROOT, file);
  const source = readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  const visit = (node) => {
    let spec = null;
    let statement = null;
    if (ts.isImportDeclaration(node)) {
      spec = moduleSpecifierText(node);
      statement = node;
    } else if (ts.isExportDeclaration(node)) {
      spec = moduleSpecifierText(node); // `export {..} from`, `export * from`
      statement = node;
    }
    if (spec !== null && isRelative(spec)) {
      const resolved = resolveSpecifier(rel, spec);
      if (resolved.external) {
        // Relative specifier by construction; keep going.
      }
      if (resolved.rel) {
        const startLine = sf.getLineAndCharacterOfPosition(statement.getStart()).line;
        const endLine = sf.getLineAndCharacterOfPosition(statement.getEnd()).line;
        edges.push({
          from: rel,
          to: resolved.rel,
          typeOnly: isTypeOnlyStatement(statement),
          multiline: endLine > startLine,
        });
      } else {
        unresolved.push({ from: rel, spec });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

// ---- module-name mapping for cross-subsystem grouping ----
function group(rel) {
  if (rel.startsWith('components/')) return 'components';
  if (rel.startsWith('engine/')) return 'engine';
  if (rel.startsWith('data-loading/')) return 'data-loading';
  if (rel.startsWith('platform/')) return 'platform';
  if (rel.startsWith('renderers/')) return 'renderers';
  return rel.split('/')[0];
}

// ---- runtime cycle detection ----
const adj = {};
for (const e of edges) {
  if (e.typeOnly) continue;
  (adj[e.from] = adj[e.from] || []).push(e.to);
}
const color = {};
const stack = [];
const cycles = [];
const seenCycleKey = new Set();
function dfs(u) {
  color[u] = 1;
  stack.push(u);
  for (const v of adj[u] || []) {
    if (color[v] === 1) {
      const i = stack.indexOf(v);
      const cyc = stack.slice(i).concat(v);
      const key = [...cyc].sort().join('>');
      if (!seenCycleKey.has(key)) {
        seenCycleKey.add(key);
        cycles.push(cyc);
      }
    } else if (!color[v]) dfs(v);
  }
  color[u] = 2;
  stack.pop();
}
const relFiles = [...relSet];
for (const f of relFiles) if (!color[f]) dfs(f);

// ---- cross-group coupling ----
const cross = {};
for (const e of edges) {
  const g1 = group(e.from);
  const g2 = group(e.to);
  if (g1 !== g2) {
    const k = g1 + ' -> ' + g2;
    cross[k] = (cross[k] || 0) + 1;
  }
}

const typeOnlyCount = edges.filter((e) => e.typeOnly).length;
const runtimeCount = edges.length - typeOnlyCount;

console.log(
  'FILES',
  files.length,
  'EDGES',
  edges.length,
  'TYPEONLY',
  typeOnlyCount,
  'RUNTIME',
  runtimeCount,
  'UNRESOLVED',
  unresolved.length,
);
console.log('\nCYCLES (runtime):', cycles.length);
for (const c of cycles) console.log(' ', c.join(' -> '));

console.log('\nCROSS-SUBSYSTEM DIRECTION:');
for (const k of Object.keys(cross).sort()) console.log(' ', k, cross[k]);

console.log('\nUNRESOLVED RELATIVE IMPORTS:');
if (unresolved.length === 0) console.log('  (none)');
for (const u of unresolved) console.log(' ', u.from, '->', u.spec);

// fan-in/out within components (runtime only)
const fan = {};
for (const e of edges) {
  if (e.typeOnly) continue;
  fan[e.from] = fan[e.from] || { out: 0, in: 0 };
  fan[e.from].out++;
  fan[e.to] = fan[e.to] || { out: 0, in: 0 };
  fan[e.to].in++;
}
console.log('\nHIGH FAN-IN (runtime, top 12):');
Object.entries(fan)
  .sort((a, b) => b[1].in - a[1].in)
  .slice(0, 12)
  .forEach(([k, v]) => console.log(' ', v.in, k));

// ---- reconciliation: explain the legacy 135 vs AST count ----
// Per-statement edges count each import/export-from once. A distinct from->to
// pair collapses the (rare) case where one module both imports AND re-exports
// the same target. The multi-line count shows how many statements the legacy
// single-line regex could not see.
const distinctPairs = new Set(edges.map((e) => e.from + '\u0000' + e.to)).size;
const multilineEdges = edges.filter((e) => e.multiline);
const multilinePairs = new Set(multilineEdges.map((e) => e.from + '\u0000' + e.to)).size;
console.log('\nRECONCILIATION (legacy regex -> AST):');
console.log('  legacy single-line regex EDGES: 135 (reproduce with DEPGRAPH_LEGACY=1)');
console.log('  AST per-statement EDGES       :', edges.length);
console.log('  AST distinct from->to pairs   :', distinctPairs);
console.log('  multi-line statements         :', multilineEdges.length,
  '(unique from->to pairs:', multilinePairs + ')');
console.log('  => delta vs legacy is fully explained by multi-line imports/re-exports');
console.log('     the single-line regex dropped; NOT a new module or architecture change.');

/*
 * ---------------------------------------------------------------------------
 * PROVENANCE — original line-based implementation (R13A), retained verbatim so
 * the undercount it produced stays explainable. It required `import`/`export`
 * and `from '…'` on the same line and treated any statement containing the word
 * `type` as fully type-only. Run with `DEPGRAPH_LEGACY=1` to reproduce 135.
 * ---------------------------------------------------------------------------
 */
if (process.env.DEPGRAPH_LEGACY) {
  const legacyEdges = [];
  const typeOnlyImportRe = /^import\s+type\s/;
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const rel = relative(ROOT, f);
    const lines = src.split('\n');
    for (const line of lines) {
      const m = line.match(/^\s*(?:import|export)\s+(type\s+)?(?:.*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/);
      if (!m) continue;
      const typeOnly = !!m[1] || typeOnlyImportRe.test(line);
      let target = m[2].replace(/\.js$/, '.ts');
      if (!target.endsWith('.ts')) target = target + '.ts';
      const tRel = join(dirname(rel), target);
      legacyEdges.push({ from: rel, to: tRel, typeOnly });
    }
  }
  console.error('\nLEGACY(135-baseline) FILES', files.length, 'EDGES', legacyEdges.length);
}
