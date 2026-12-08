/**
 * Builds the Issue #191 React consumer fixture into a single IIFE bundle.
 *
 * Resolves `@smilodon/react` and `@smilodon/core` to the workspace builds so
 * the fixture exercises React 1.16.0. The spec runs this before loading the
 * bundle; it is intentionally offline (no CDN) and deterministic.
 *
 * Usage: node tests/e2e/issue-191/build-react-fixture.mjs
 */
import { build } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

const reactEntry = resolve(repoRoot, 'packages/react/dist/index.js');
const coreEntry = resolve(repoRoot, 'packages/core/dist/index.js');
if (!existsSync(reactEntry)) throw new Error(`missing ${reactEntry} — build @smilodon/react first`);
if (!existsSync(coreEntry)) throw new Error(`missing ${coreEntry} — build @smilodon/core first`);

const nodeModules = resolve(repoRoot, 'node_modules');
const alias = {
  '@smilodon/react': reactEntry,
  '@smilodon/core': coreEntry,
  // Resolve React explicitly by absolute path: esbuild in this workspace does
  // not pick the bare specifier up from node_modules.
  'react/jsx-runtime': resolve(nodeModules, 'react/jsx-runtime.js'),
  'react/jsx-dev-runtime': resolve(nodeModules, 'react/jsx-dev-runtime.js'),
  'react-dom/client': resolve(nodeModules, 'react-dom/client.js'),
  'react-dom': resolve(nodeModules, 'react-dom/index.js'),
  react: resolve(nodeModules, 'react/index.js'),
  scheduler: resolve(nodeModules, 'scheduler/index.js'),
};

await build({
  entryPoints: [resolve(here, 'react-fixture.tsx')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  jsx: 'automatic',
  absWorkingDir: repoRoot,
  define: { 'process.env.NODE_ENV': '"production"' },
  outfile: resolve(here, 'react-fixture.bundle.js'),
  alias,
  nodePaths: [resolve(repoRoot, 'node_modules')],
  logLevel: 'info',
});
