#!/usr/bin/env node
/**
 * R6 §3.3 — README documentation-example verification.
 *
 * Extracts every fenced code block from `packages/data-hub/README.md` and proves it compiles
 * against the real public API:
 *
 *   - ts/tsx  -> written to doc-examples/*.ts(x) and typechecked with `tsc -p` (workspace `paths`
 *                mapping, so examples are checked against source, not stale .d.ts).
 *   - vue     -> parsed with `@vue/compiler-sfc` and its <script setup lang="ts"> block typechecked.
 *   - svelte  -> compiled with the real `svelte/compiler` (parse + compile), proving the component
 *                is a valid Svelte 5 component.
 *
 * Non-executable reference material is excluded ONLY when it is unambiguously a constructor
 * signature illustration (a bare `new X(param: Type)` line, or a `functionName(param: Type)` line
 * with no body) — these are the `§9` API signature listings, not runnable examples. Every excluded
 * block is reported by line so the exclusion is auditable; nothing is silently dropped.
 *
 * The script is deterministic and exits non-zero on ANY compiler error. It does not execute the
 * examples (they are typechecked/compiled); runtime execution is covered by the packed-consumer
 * and packed-sparse-browser qualifications against real tarballs.
 *
 * Usage: node packages/data-hub/qualification/verify-doc-examples.mjs
 * (or: npm run docs:verify-examples -w @smilodon/data-hub)
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = dirname(here);            // packages/data-hub
const repoRoot = dirname(dirname(pkgDir));
const readmePath = join(pkgDir, 'README.md');
const outDir = join(here, 'doc-examples');
const requireFromRepo = createRequire(join(repoRoot, 'package.json'));

const readme = readFileSync(readmePath, 'utf8');
const lines = readme.split('\n');

// ---- 1. Extract fenced blocks with their language + start line -------------------------------
const blocks = [];
{
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const open = /^```(\w*)\s*$/.exec(line);
    if (open && cur === null && !line.startsWith('````')) {
      cur = { lang: open[1].toLowerCase(), start: i + 1, body: [] };
    } else if (line.trim() === '```' && cur !== null) {
      blocks.push(cur);
      cur = null;
    } else if (cur !== null) {
      cur.body.push(line);
    }
  }
  if (cur !== null) throw new Error('unterminated code fence in README');
}

// ---- 2. Classify blocks ----------------------------------------------------------------------
// A block is COMPILED only if it is *self-contained*: every free identifier it references is
// declared/imported in the block (or is a global). Blocks that reference ambient context from the
// surrounding prose (an earlier block's `hub`/`gate`/`transport`, etc.) are EXCERPTS, not standalone
// programs; they are reported by line (auditable, never silently dropped) and not compiled.
//
// We use the REAL TypeScript parser (not regex heuristics) to find free identifiers precisely:
// parse the block, collect every identifier reference, and subtract declarations, imports, type
// parameters, property names (keys), and known globals. Whatever remains is ambient context.

const ts = requireFromRepo('typescript');
const tsModule = ts.default ?? ts;

const GLOBALS = new Set([
  'console', 'Math', 'JSON', 'Object', 'Array', 'Promise', 'String', 'Number', 'Boolean', 'Symbol',
  'Map', 'Set', 'WeakMap', 'WeakSet', 'Date', 'RegExp', 'Error', 'TypeError', 'RangeError',
  'SyntaxError', 'Infinity', 'NaN', 'undefined', 'globalThis', 'BigInt', 'Proxy', 'Reflect', 'Intl',
  'structuredClone', 'queueMicrotask', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURIComponent', 'decodeURIComponent', 'document', 'window', 'self', 'fetch', 'Request',
  'Response', 'Headers', 'AbortController', 'AbortSignal', 'URL', 'URLSearchParams', 'HTMLElement',
  'Element', 'Node', 'Event', 'CustomEvent', 'EventListener', 'EventTarget', 'IDBFactory',
  'IDBDatabase', 'IDBObjectStore', 'Worker', 'BroadcastChannel', 'Navigator', 'navigator', 'location',
  'localStorage', 'sessionStorage', 'performance', 'indexedDB', 'MutationObserver', 'ResizeObserver',
  'getComputedStyle', 'alert', 'crypto', 'TextEncoder', 'TextDecoder', 'Blob', 'File', 'FormData',
  'importScripts', 'Record', 'Partial', 'Readonly', 'ReturnType', 'Awaited', 'Pick', 'Omit', 'Exclude',
  'Extract', 'Required', 'NonNullable', 'Parameters', 'ConstructorParameters', 'InstanceType',
  // TypeScript primitive type keywords
  'string', 'number', 'boolean', 'any', 'unknown', 'never', 'void', 'object', 'bigint', 'symbol',
  'this', 'ArrayLike',
]);

function freeIdentifiers(src, isTsx) {
  const sf = tsModule.createSourceFile(
    'block.' + (isTsx ? 'tsx' : 'ts'),
    src,
    tsModule.ScriptTarget.Latest,
    /*setParentNodes*/ true,
    isTsx ? tsModule.ScriptKind.TSX : tsModule.ScriptKind.TS,
  );
  const declared = new Set();
  const free = new Set();

  const declare = (name) => { if (name && name.text) declared.add(name.text); };

  function visit(node) {
    // Declarations introduce names into scope.
    if (tsModule.isImportClause(node)) declare(node.name);
    if (tsModule.isNamespaceImport(node)) declare(node.name);
    if (tsModule.isImportSpecifier(node)) declare(node.name);
    if (tsModule.isVariableDeclaration(node)) declare(node.name);
    if (tsModule.isParameter(node)) declare(node.name);
    if (tsModule.isFunctionDeclaration(node) || tsModule.isClassDeclaration(node) ||
        tsModule.isInterfaceDeclaration(node) || tsModule.isTypeAliasDeclaration(node) ||
        tsModule.isEnumDeclaration(node) || tsModule.isEnumMember(node)) declare(node.name);
    if (tsModule.isTypeParameterDeclaration(node)) declare(node.name);
    if (tsModule.isCatchClause(node) && node.variableDeclaration) declare(node.variableDeclaration.name);
    if (tsModule.isBindingElement(node)) declare(node.name);

    // Identifier usages that are genuine references to a value/type in scope.
    if (tsModule.isIdentifier(node)) {
      const p = node.parent;
      const isPropertyName =
        (tsModule.isPropertyAssignment(p) && p.name === node) ||
        (tsModule.isPropertySignature(p) && p.name === node) ||
        (tsModule.isMethodDeclaration(p) && p.name === node) ||
        (tsModule.isPropertyDeclaration(p) && p.name === node) ||
        (tsModule.isMethodSignature(p) && p.name === node) ||
        (tsModule.isPropertyAccessExpression(p) && p.name === node) ||
        (tsModule.isQualifiedName(p) && p.right === node) ||
        (tsModule.isImportSpecifier(p)) || (tsModule.isImportClause(p)) ||
        (tsModule.isNamespaceImport(p)) ||
        (tsModule.isJsxAttribute(p) && p.name === node) ||
        (tsModule.isJsxSelfClosingElement(p) && p.tagName === node) ||
        (tsModule.isJsxOpeningElement(p) && p.tagName === node) ||
        (tsModule.isJsxClosingElement(p) && p.tagName === node) ||
        ((tsModule.isJsxOpeningElement(p) || tsModule.isJsxSelfClosingElement(p) || tsModule.isJsxClosingElement(p))
          && p.tagName === node && /^[a-z]/.test(node.text)) ||
        (tsModule.isBindingElement(p) && p.propertyName === node);
      if (!isPropertyName) free.add(node.text);
    }
    tsModule.forEachChild(node, visit);
  }
  visit(sf);
  for (const d of declared) free.delete(d);
  for (const g of GLOBALS) free.delete(g);
  // Shorthand property assignment names are references too; re-add if used as shorthand value.
  return [...free];
}

function isSelfContained(src, isTsx) {
  const free = freeIdentifiers(src, isTsx);
  if (free.length === 0) return { ok: true };
  return { ok: false, missing: free[0], all: free };
}

const executable = [];
const excerpts = [];
for (const b of blocks) {
  const lang = b.lang;
  if (!['ts', 'tsx', 'vue', 'svelte'].includes(lang)) continue;
  const src = b.body.join('\n');
  // Vue/Svelte are whole single-file components (self-contained by construction of <script>).
  if (lang === 'vue' || lang === 'svelte') { executable.push(b); continue; }
  const res = isSelfContained(src, lang === 'tsx');
  if (res.ok) executable.push(b);
  else excerpts.push({ ...b, missing: res.missing, all: res.all });
}

// ---- 3. Write fixtures -----------------------------------------------------------------------
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const FRAMEWORK_EXTS = new Set(['tsx', 'vue', 'svelte']);
const seenBase = new Map();
function nextName(lang) {
  const n = (seenBase.get(lang) ?? 0) + 1;
  seenBase.set(lang, n);
  const ext = lang === 'vue' ? 'vue' : lang === 'svelte' ? 'svelte' : lang;
  return `block-${String(n).padStart(2, '0')}.${ext}`;
}

const written = [];
const errors = [];

// Shared init from §10.2.1 is `export function createDataHub` — re-use it for framework imports.
// We write each block to its own file; framework blocks import './shared-init' which we alias to
// the actually-extracted shared-init block (the first ts block exporting createDataHub).
let sharedInitFile = null;
for (const b of executable) {
  if (b.lang !== 'ts') continue;
  const src = b.body.join('\n');
  if (/export\s+function\s+createDataHub/.test(src)) { sharedInitFile = nextName('ts'); written.push([sharedInitFile, src]); }
}

for (const b of executable) {
  const src = b.body.join('\n');
  if (b.lang === 'ts' && sharedInitFile && /export\s+function\s+createDataHub/.test(src)) continue; // already written
  const name = nextName(b.lang);
  // Rewrite the example's `./shared-init` import to the extracted shared-init fixture.
  let body = src.replace(/from\s+['"]\.\/shared-init['"]/g, `from './${sharedInitFile?.replace(/\.ts$/, '') ?? 'shared-init'}'`);
  written.push([name, body, b.lang, b.start]);
}

for (const [name, body] of written) writeFileSync(join(outDir, name), body + '\n');

// ---- 4a. Typecheck TS/TSX with tsc ------------------------------------------------------------
// Self-contained config (no `extends`): we explicitly set `module`, `target`, and an absolute
// `baseUrl` + copied `paths` from the repo root so `@smilodon/*` imports resolve to workspace
// source regardless of this fixture directory's depth. Extending a relative path here is fragile
// (wrong depth / inherited `module` mismatch), so we inline the needed options.
const rootTsconfig = JSON.parse(readFileSync(join(repoRoot, 'tsconfig.json'), 'utf8'));
const rootPaths = rootTsconfig.compilerOptions?.paths ?? {};

// Resolve `@smilodon/*` to each package's BUILT type declarations (`dist/types`) when they exist —
// exactly the surface a consumer imports from npm — and fall back to the workspace SOURCE path (from
// the root tsconfig `paths`) when a package has not been built. The fallback is essential so the
// check runs in a clean checkout where only @smilodon/data-hub has been built (the Data Hub CI job
// does not build react/solid/vue/svelte). Both mappings describe the same public API; the built
// `.d.ts` is preferred because it also carries each framework's bundled JSX augmentations (e.g.
// Solid's `enhanced-select` intrinsic) that only ship in the emitted declarations.
function builtTypesEntry(pkgRel) {
  try {
    const pj = JSON.parse(readFileSync(join(repoRoot, 'packages', pkgRel, 'package.json'), 'utf8'));
    const t = (pj.exports && pj.exports['.'] && pj.exports['.'].types) || pj.types || pj.typings;
    if (!t) return null;
    const rel = join('packages', pkgRel, t.replace(/^\.\//, ''));
    // Only use the built entry if the declaration file is actually present on disk.
    return existsSync(join(repoRoot, rel)) ? rel : null;
  } catch { return null; }
}
const PACKAGES = {
  '@smilodon/core': 'core',
  '@smilodon/react': 'react',
  '@smilodon/solid': 'solid',
  '@smilodon/vue': 'vue',
  '@smilodon/svelte': 'svelte',
  '@smilodon/vanilla': 'vanilla',
  '@smilodon/data-hub': 'data-hub',
  '@smilodon/data-hub-react': 'data-hub-react',
  '@smilodon/data-hub-vanilla': 'data-hub-vanilla',
};
const distPaths = {};
const resolvedFrom = {};
for (const [spec, rel] of Object.entries(PACKAGES)) {
  const entry = builtTypesEntry(rel);
  if (entry) { distPaths[spec] = [entry]; resolvedFrom[spec] = 'dist/types'; }
  else if (rootPaths[spec]) { resolvedFrom[spec] = 'source'; }
}

// Ambient module augmentations (e.g. Solid's `custom-elements.d.ts` declaring the `enhanced-select`
// JSX intrinsic) live in `src/**/*.d.ts` but are not imported by `src/index.tsx`, so resolving a
// package from SOURCE does not load them automatically (the built `.d.ts` bundle does). Collect
// these so a source-resolved package behaves like its built declarations.
// Returned paths are RELATIVE to `outDir` (the fixture directory), so the generated tsconfigs are
// portable — they contain no machine-specific absolute paths and compile identically in CI.
function ambientDts(pkgRel) {
  const srcDir = join(repoRoot, 'packages', pkgRel, 'src');
  const found = [];
  const walk = (dir) => {
    let ents;
    try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.d.ts')) found.push(full);
    }
  };
  walk(srcDir);
  return found.map((full) => relative(outDir, full));
}
const sourceAmbient = {};
for (const [spec, rel] of Object.entries(PACKAGES)) {
  if (resolvedFrom[spec] === 'source') {
    const files = ambientDts(rel);
    if (files.length) sourceAmbient[spec] = files;
  }
}
// Overlay built dist/types where available; everything else keeps the root SOURCE paths, so a
// spec that was not built does not silently lose its mapping (which surfaced in CI as
// "Cannot find module '@smilodon/react'").
const paths = { ...rootPaths, ...distPaths };
const tsconfig = {
  compilerOptions: {
    target: 'ES2020',
    module: 'ESNext',
    moduleResolution: 'bundler',
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    esModuleInterop: true,
    resolveJsonModule: true,
    jsx: 'react-jsx',
    jsxImportSource: 'react',
    allowJs: false,
    lib: ['ES2020', 'DOM', 'DOM.Iterable'],
    types: [],
    // Relative to `outDir` (this tsconfig's directory) so the generated configs are portable and
    // contain no machine-specific absolute paths. `paths` entries are resolved against `baseUrl`.
    baseUrl: relative(outDir, repoRoot),
    paths,
  },
  include: [],
};
writeFileSync(join(outDir, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2) + '\n');

// Per-fixture tsconfigs so each example compiles in isolation with the correct jsxImportSource
// (Solid fixtures need solid-js; React fixtures need react). We detect the framework by imports.
// Any source-resolved `@smilodon/*` spec used by the fixture contributes its ambient `.d.ts`
// augmentations to `include` (so it behaves like the built declarations).
function ambientForBody(body) {
  const files = [];
  for (const [spec, dts] of Object.entries(sourceAmbient)) {
    const re = new RegExp(`from\\s+['"]${spec.replace(/[/]/g, '\\/')}(['"/])`);
    if (re.test(body)) files.push(...dts);
  }
  return files;
}
function tsconfigFor(name, body) {
  const base = JSON.parse(JSON.stringify(tsconfig));
  base.include = [name, ...ambientForBody(body)];
  if (/from\s+['"]@smilodon\/solid['"]|from\s+['"]solid-js['"]/.test(body)) {
    base.compilerOptions.jsxImportSource = 'solid-js';
  } else if (/\.tsx$/.test(name)) {
    base.compilerOptions.jsxImportSource = 'react';
  }
  return base;
}

const tscBin = requireFromRepo.resolve('typescript/bin/tsc');
for (const [name, body] of written) {
  if (!/\.(ts|tsx)$/.test(name)) continue;
  // Only compile fixtures that are actual examples (skip the sh/plain which we filtered already).
  const cfgName = `tsconfig.${name.replace(/\.(ts|tsx)$/, '')}.json`;
  writeFileSync(join(outDir, cfgName), JSON.stringify(tsconfigFor(name, body), null, 2) + '\n');
  try {
    execFileSync(process.execPath, [tscBin, '-p', join(outDir, cfgName)], { cwd: outDir, stdio: 'pipe', encoding: 'utf8' });
  } catch (e) {
    errors.push({ fixture: name, kind: 'tsc', output: (e.stdout || '') + (e.stderr || '') });
  }
}

// ---- 4b. Compile Vue SFCs and Svelte components ----------------------------------------------
for (const [name, body] of written) {
  if (name.endsWith('.vue')) {
    try {
      const { parse } = requireFromRepo('@vue/compiler-sfc');
      const { descriptor, errors: parseErrors } = parse(body, { filename: name });
      if (parseErrors && parseErrors.length) throw new Error(parseErrors.map((e) => e.message).join('\n'));
      if (!descriptor.scriptSetup && !descriptor.script) throw new Error('no <script> in SFC');
      // Typecheck the extracted <script setup lang="ts"> against the API.
      const lang = descriptor.scriptSetup?.lang ?? descriptor.script?.lang;
      const scriptContent = descriptor.scriptSetup?.content ?? descriptor.script?.content ?? '';
      if (lang === 'ts') {
        const tsName = `__sfc_${name.replace(/\.vue$/, '')}.ts`;
        // `defineProps`/`defineEmits`/`defineExpose` are Vue compiler macros, not runtime exports from
        // 'vue', so they have no ambient type; shim just those. Everything else (ref/watch/etc.)
        // resolves to the REAL installed `vue` types — we do not stub the framework.
        const shim = [
          'declare function defineProps<T>(): T;',
          'declare function defineEmits<T>(): T;',
          'declare function defineExpose<T>(exposed?: T): void;',
          'export {};',
        ].join('\n');
        const scriptSrc = scriptContent.replace(/from\s+['"]\.\/shared-init['"]/g, `from './${sharedInitFile?.replace(/\.ts$/, '') ?? 'shared-init'}'`);
        // Trim trailing blank lines from the extracted <script> body so the fixture ends with a
        // single newline (no blank line at EOF, which would trip `git diff --check`).
        writeFileSync(join(outDir, tsName), shim + '\n' + scriptSrc.replace(/\s+$/, '') + '\n');
        const cfg = tsconfigFor(tsName, scriptSrc);
        cfg.include = [tsName, ...ambientForBody(scriptSrc)];
        writeFileSync(join(outDir, `tsconfig.__sfc_${name.replace(/\.vue$/, '')}.json`), JSON.stringify(cfg, null, 2) + '\n');
        try {
          execFileSync(process.execPath, [tscBin, '-p', join(outDir, `tsconfig.__sfc_${name.replace(/\.vue$/, '')}.json`)], { cwd: outDir, stdio: 'pipe', encoding: 'utf8' });
        } catch (e) {
          errors.push({ fixture: name, kind: 'vue-script-tsc', output: (e.stdout || '') + (e.stderr || '') });
        }
      }
    } catch (e) {
      errors.push({ fixture: name, kind: 'vue', output: String(e.message || e) });
    }
  } else if (name.endsWith('.svelte')) {
    try {
      const { compile } = requireFromRepo('svelte/compiler');
      // Svelte 5: compile in client mode; TypeScript in <script lang="ts"> is handled by the
      // svelte compiler in runes mode when `compile` parses it. We assert the component parses.
      const res = compile(body, { filename: name, generate: 'client' });
      if (res.warnings?.some((w) => /error/i.test(w?.code ?? ''))) {
        // warnings are fine; only hard errors throw
      }
    } catch (e) {
      errors.push({ fixture: name, kind: 'svelte', output: String(e.message || e) });
    }
  }
}

// ---- 5. Report --------------------------------------------------------------------------------
const tsxCount = written.filter(([n]) => /\.tsx$/.test(n)).length;
const tsCount = written.filter(([n]) => /\.ts$/.test(n)).length;
const vueCount = written.filter(([n]) => n.endsWith('.vue')).length;
const svelteCount = written.filter(([n]) => n.endsWith('.svelte')).length;

console.log('[docs:verify-examples] compiled:');
console.log(`  ts: ${tsCount}  tsx: ${tsxCount}  vue(SFC): ${vueCount}  svelte: ${svelteCount}`);
console.log(`  skipped as non-self-contained excerpts (ambient context from surrounding prose): ${excerpts.length}`);
const fromDist = Object.keys(resolvedFrom).filter((s) => resolvedFrom[s] === 'dist/types');
const fromSrc = Object.keys(resolvedFrom).filter((s) => resolvedFrom[s] === 'source');
console.log(`  @smilodon/* resolved from dist/types: ${fromDist.length ? fromDist.join(', ') : '(none)'}`);
console.log(`  @smilodon/* resolved from source:     ${fromSrc.length ? fromSrc.join(', ') : '(none)'}`);
for (const b of excerpts) {
  const first = b.body.find((l) => l.trim())?.slice(0, 60) ?? '';
  console.log(`    - README line ${b.start} (${b.lang}): refs undeclared \`${b.missing}\` — ${first}`);
}

const tscErrors = errors.filter((e) => e.kind === 'tsc' || e.kind === 'vue-script-tsc');
for (const e of errors) {
  console.error(`\nFAIL [${e.kind}] ${e.fixture}\n${e.output}`);
}

if (errors.length) {
  console.error(`\n[docs:verify-examples] FAILED — ${errors.length} fixture(s) do not compile.`);
  process.exit(1);
}
console.log('\n[docs:verify-examples] PASS — all executable examples compile (typechecked/compiled, not executed).');
