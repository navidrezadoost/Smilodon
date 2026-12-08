/**
 * §4.3 — Data Hub ⇢ framework Select integration qualification config.
 *
 * Reuses the framework package build aliases from tests/contracts/vitest.config.ts (so we render
 * the SAME built Select components consumers get) but resolves @smilodon/data-hub and its adapters
 * from SOURCE (no prior data-hub build needed) so the fixtures exercise the shipping hub logic.
 */
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'path';

export default defineConfig({
  plugins: [
    svelte({ compilerOptions: { compatibility: { componentApi: 4 } } }),
    svelteTesting(),
  ],
  ssr: { noExternal: ['@testing-library/svelte-core'] },
  test: {
    name: 'data-hub-integration',
    server: { deps: { inline: ['solid-js'] } },
    include: ['tests/contracts/data-hub/**/*.integration.spec.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    environment: 'jsdom',
    globals: true,
    setupFiles: [resolve(__dirname, '../setup.ts'), resolve(__dirname, './setup.ts')],
    testTimeout: 15000,
  },
  resolve: {
    conditions: ['browser'],
    dedupe: ['solid-js'],
    alias: {
      // Framework Select components: the BUILT dist consumers use.
      '@smilodon/react': resolve(__dirname, '../../../packages/react/dist/index.js'),
      '@smilodon/solid': resolve(__dirname, '../../../packages/solid/dist/index.js'),
      '@smilodon/vue': resolve(__dirname, '../../../packages/vue/dist/index.js'),
      '@smilodon/svelte': resolve(__dirname, '../../../packages/svelte/dist/index.mjs'),
      '@smilodon/vanilla': resolve(__dirname, '../../../packages/vanilla/dist/index.mjs'),
      '@smilodon/core': resolve(__dirname, '../../../packages/core/src/index.ts'),
      // Data Hub + adapters: from SOURCE (the shipping logic).
      '@smilodon/data-hub': resolve(__dirname, '../../../packages/data-hub/src/index.ts'),
      '@smilodon/data-hub-vanilla': resolve(__dirname, '../../../packages/data-hub-vanilla/src/index.ts'),
      '@smilodon/data-hub-react': resolve(__dirname, '../../../packages/data-hub-react/src/index.ts'),
    },
  },
});
