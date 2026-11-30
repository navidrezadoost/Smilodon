import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: /w1-r2-mirroring-bench\.spec\.ts/,
  projects: [{ name: 'perf-chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
  workers: 1,
  timeout: 60000,
});
