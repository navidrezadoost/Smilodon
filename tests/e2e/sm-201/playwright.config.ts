import { defineConfig, devices } from '@playwright/test';

/**
 * SM-201 — React controlled-selection ownership, native browser qualification.
 *
 * Self-contained, offline fixture: loads the built React+Core IIFE bundle and
 * drives a controlled `Select` through Chromium, Firefox and WebKit. Each engine
 * is exercised independently; a browser whose host lacks system libs is reported
 * as unavailable rather than treated as a code failure.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /sm-201-controlled-ownership\.spec\.ts/,
  timeout: 90000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], headless: true } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], headless: true } },
  ],
});
