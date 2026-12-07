import { defineConfig } from 'vite';
import { resolve } from 'path';

// Library build (ESM only), single entry, full public export surface preserved.
// CJS is produced by esbuild in the build script; declarations by tsc.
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
      // Keep peers external so the bundle never inlines them.
      external: ['@smilodon/data-hub', '@smilodon/react', 'react', 'react-dom', 'react/jsx-runtime'],
    },
  },
});
