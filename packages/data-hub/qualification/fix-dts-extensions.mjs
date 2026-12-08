#!/usr/bin/env node
/**
 * §5 — Post-build fix: make emitted `.d.ts` NodeNext-resolvable.
 *
 * The source uses extensionless relative imports (`from './errors'`, `from './sparse'`, …),
 * which is correct for the bundler resolution the source is written against. `tsc` copies those
 * specifiers verbatim into the emitted declaration tree (dist/types). Under
 * `moduleResolution: NodeNext` a relative specifier in a declaration file MUST carry an extension, so a consumer importing
 * e.g. `DataHubSparseProvider` (re-exported through `./sparse` → `./spi`, …) cannot traverse the
 * declaration graph and the symbol appears "not exported".
 *
 * The minimal, non-suppressing fix: rewrite every RELATIVE import/export specifier in the emitted
 * `.d.ts` files to point at the matching `.js` file (which is what those declarations describe).
 * This is a purely mechanical, declaration-only rewrite — it does not alter runtime code, does not
 * weaken types, and does not require changing every source import. Idempotent.
 *
 * Usage: node qualification/fix-dts-extensions.mjs [--check] [--types-dir <dir>]
 *   --check         : exit 1 if any emitted .d.ts still has an extensionless relative specifier (CI gate).
 *   --types-dir <d> : declaration tree to normalise (default: this package's dist/types). The
 *                     sibling @smilodon/data-hub-vanilla / -react packages reuse this script with
 *                     their own --types-dir so every shipped adapter .d.ts is NodeNext-resolvable.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const dirFlag = args.indexOf('--types-dir');
const typesDir = dirFlag >= 0 ? resolve(args[dirFlag + 1]) : resolve(here, '..', 'dist', 'types');

const RELATIVE = /(\bfrom\s*|\bimport\s*\(?\s*|\bexport\s*\*\s*from\s*)(['"])(\.\.?\/[^'"]*)\2/g;

function hasFileExt(spec) {
  return /\.(js|mjs|cjs|json|d\.ts)$/.test(spec);
}

/**
 * Map an extensionless relative specifier to the `.js` specifier NodeNext expects:
 *  - `./errors`            → `./errors.js`        (a sibling .d.ts file)
 *  - `./sparse` (a dir)    → `./sparse/index.js`  (a dir with index.d.ts)
 * Resolution is against the declaration tree on disk so we never invent a non-existent file.
 */
function toJsSpecifier(fromFile, spec) {
  if (hasFileExt(spec)) return spec;
  const base = resolve(dirname(fromFile), spec);
  try {
    if (statSync(base).isDirectory()) return `${spec}/index.js`;
  } catch {
    /* fall through: treat as a file */
  }
  return `${spec}.js`;
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.name.endsWith('.d.ts')) yield path;
  }
}

let changed = 0;
let remaining = 0;
for await (const file of walk(typesDir)) {
  const src = await readFile(file, 'utf8');
  let touched = false;
  const out = src.replace(RELATIVE, (m, lead, quote, spec) => {
    if (hasFileExt(spec)) return m;
    touched = true;
    return `${lead}${quote}${toJsSpecifier(file, spec)}${quote}`;
  });
  if (touched) {
    changed += 1;
    if (checkOnly) remaining += 1;
    else await writeFile(file, out);
  }
}

if (checkOnly) {
  if (remaining > 0) {
    console.error(`fix-dts-extensions: ${remaining} .d.ts file(s) still have extensionless relative specifiers.`);
    process.exit(1);
  }
  console.log('fix-dts-extensions: OK — all relative .d.ts specifiers carry an extension.');
} else {
  console.log(`fix-dts-extensions: rewrote ${changed} .d.ts file(s) to append .js to relative specifiers.`);
}
