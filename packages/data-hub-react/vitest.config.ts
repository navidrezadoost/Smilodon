import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: [resolve(__dirname, './tests/setup.ts')],
    include: [resolve(__dirname, 'tests/**/*.spec.tsx')],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
  resolve: {
    alias: {
      // Resolve sibling packages from source so tests need no prior build.
      '@smilodon/data-hub': resolve(__dirname, '../data-hub/src/index.ts'),
      '@smilodon/react': resolve(__dirname, '../react/src/index.tsx'),
    },
  },
});
