import { defineConfig } from '@playwright/test';

/**
 * Standalone W1-R2 browser config: NO webServer / playground dependency.
 * Loads the built UMD directly via setContent + addScriptTag for deterministic,
 * harness-independent real-browser verification.
 */
export default defineConfig({
  testDir: '../scenarios',
  testMatch: /w1-r2-style-mirroring\.spec\.ts/,
  projects: [{ name: 'w1r2-chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
  workers: 1,
  timeout: 30000,
});
