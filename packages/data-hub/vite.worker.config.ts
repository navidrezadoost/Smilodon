import { defineConfig } from 'vite';
import { resolve } from 'path';

// Standalone module-worker build: CSP-safe ES module (no eval / new Function / Blob worker).
// Single entry; emitted to dist/worker.mjs WITHOUT emptying dist so it never perturbs the
// library bundle produced by the first pass (vite.config.ts).
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    sourcemap: true,
    minify: false,
    rollupOptions: {
      input: resolve(__dirname, 'src/worker/worker-entry.ts'),
      external: [],
      output: {
        format: 'es',
        entryFileNames: 'worker.mjs',
        inlineDynamicImports: true,
      },
    },
  },
});
