import { defineConfig, devices } from '@playwright/test';

/**
 * SM-201 — focused negative-control suite for the Q2 qualification corrections.
 *
 * Kept in a SEPARATE config so the mandatory 57-scenario matrix
 * (sm-201-controlled-ownership.spec.ts) remains exactly 19 identities per engine.
 * These controls only prove the correction mechanisms fail on defect; they are not
 * part of the mandatory native-browser qualification matrix.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /sm-201-qualification-controls\.spec\.ts/,
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], headless: true } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], headless: true } },
  ],
});
