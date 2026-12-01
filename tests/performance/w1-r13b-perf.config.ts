import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.',
  testMatch: /w1-r13b-recovery-bench\.spec\.ts/,
  projects: [{ name: 'perf-chromium', use: { browserName: 'chromium' } }],
  reporter: [['list']],
  workers: 1,
  timeout: 180000,
});
