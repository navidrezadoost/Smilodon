import { defineConfig } from '@playwright/test';

/**
 * Standalone W1-R3A browser config: NO webServer / playground dependency.
 * Loads the built UMD directly via setContent + addScriptTag for deterministic,
 * harness-independent real-browser verification of selection/active projection.
 */
export default defineConfig({
  testDir: '../scenarios',
  testMatch: /w1-r3a-selection-projection\.spec\.ts/,
  projects: [{ name: 'w1r3a-chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
  workers: 1,
  timeout: 30000,
});
