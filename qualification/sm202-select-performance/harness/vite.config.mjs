/**
 * SM-202 performance harness — Vite config used inside the isolated consumer.
 *
 * The consumer installs EITHER the published pair or the packed candidate pair
 * into its own node_modules; this config bundles the harness `app.js` (which
 * imports `@smilodon/core` / `@smilodon/react` by bare specifier) against
 * whatever is installed, so the SAME harness drives both targets with zero
 * workspace aliasing.
 */
import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const harnessDir = process.env.SM202_HARNESS_DIR;

export default defineConfig({
  root: harnessDir,
  base: './',
  build: {
    outDir: process.env.SM202_OUT_DIR || 'dist-bench',
    emptyOutDir: true,
    minify: false,
    sourcemap: true,
    rollupOptions: {
      input: resolve(harnessDir, process.env.SM202_ENTRY || 'index.html'),
    },
  },
  define: {
    'process.env.NODE_ENV': '"production"',
    global: 'globalThis',
  },
});
