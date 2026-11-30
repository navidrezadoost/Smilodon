import { defineConfig } from '@playwright/test';

/**
 * W1-R5B browser config: standalone, loads the built UMD directly (no
 * playground/webServer) for deterministic real-Chromium DOM realization and
 * render-scheduling verification. Point W1R5B_UMD at either the W1-R5A
 * baseline build or the W1-R5B build; the same assertions must hold.
 */
export default defineConfig({
  testDir: '../scenarios',
  testMatch: /w1-r5b-render-execution\.spec\.ts/,
  projects: [{ name: 'w1r5b-chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
  workers: 1,
  timeout: 40000,
});
