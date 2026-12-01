import { defineConfig } from '@playwright/test';

/**
 * W1-R4A browser config: standalone, loads the built UMD directly (no
 * playground/webServer) for deterministic real-Chromium keyboard verification.
 */
export default defineConfig({
  testDir: '../scenarios',
  testMatch: /w1-r4a-keyboard-intent\.spec\.ts/,
  projects: [{ name: 'w1r4a-chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
  workers: 1,
  timeout: 30000,
});
