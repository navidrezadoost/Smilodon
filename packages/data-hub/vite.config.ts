import { defineConfig } from 'vite';
import { resolve } from 'path';

// Library build (ESM only) using Vite's library mode so rollup preserves the full public
// export surface (entry signatures are kept strict; nothing is tree-shaken away).
// The CommonJS variant (index.cjs) is produced separately by esbuild in the build script.
// The module worker is built by the SEQUENTIAL second pass in vite.worker.config.ts with
// `emptyOutDir: false`, so the two single-entry builds can never share/emit chunks.
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    minify: false,
    lib: {
      entry: resolve(__dirname, 'src/index.ts'),
      formats: ['es'],
      fileName: () => 'index.mjs',
    },
    rollupOptions: {
      external: [],
    },
  },
});
