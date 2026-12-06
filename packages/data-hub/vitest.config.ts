import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
    // Node environment; setup installs fake-indexeddb globals for real IDB semantics.
    environment: 'node',
    globals: true,
    setupFiles: [resolve(__dirname, './tests/setup.ts')],
    include: ['packages/data-hub/tests/**/*.spec.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
  resolve: {
    alias: {
      '@smilodon/data-hub': resolve(__dirname, 'src/index.ts'),
    },
  },
});
