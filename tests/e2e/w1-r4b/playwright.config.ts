import { defineConfig } from '@playwright/test';

/**
 * W1-R4B browser config: standalone, loads the built UMD directly (no
 * playground/webServer) for deterministic real-Chromium popup presentation
 * verification (CSS animation timing that jsdom cannot represent).
 */
export default defineConfig({
  testDir: '../scenarios',
  testMatch: /w1-r4b-popup-presentation\.spec\.ts/,
  projects: [{ name: 'w1r4b-chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
  workers: 1,
  timeout: 30000,
});
