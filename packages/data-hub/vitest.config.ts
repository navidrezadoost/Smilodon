import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  test: {
    // Node environment; setup installs fake-indexeddb globals for real IDB semantics.
    environment: 'node',
    globals: true,
    setupFiles: [resolve(__dirname, './tests/setup.ts')],
    // Absolute include so the suite runs identically whether invoked from the repo root
    // (npx vitest --config packages/data-hub/vitest.config.ts) or via `npm test` in the package.
    include: [resolve(__dirname, 'tests/**/*.spec.ts')],
    exclude: ['**/node_modules/**', '**/dist/**'],
    // The MERGE/GATE/settlement matrices install thousands of records per test against real
    // fake-indexeddb; under full-suite parallelism on a loaded CI runner they can exceed the 5s
    // default. Budget generously so genuine regressions still fail (on assertions, not the clock).
    testTimeout: 30000,
    hookTimeout: 30000,
  },
  resolve: {
    alias: {
      '@smilodon/data-hub': resolve(__dirname, 'src/index.ts'),
    },
  },
});
