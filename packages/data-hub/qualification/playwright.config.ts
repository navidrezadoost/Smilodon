import { defineConfig, devices } from '@playwright/test';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * WP D — native-browser 100k qualification config.
 *
 * Serves the package root as a static site (so the built `dist/index.mjs` and the HTML driver are
 * reachable), then launches REAL Chromium. Playwright's Chromium binary is resolved via
 * `PLAYWRIGHT_CHROMIUM_EXECUTABLE` (falls back to bundled browser).
 */
export default defineConfig({
  testDir: '.',
  testMatch: '100k-browser.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 10 * 60 * 1000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    baseURL: 'http://127.0.0.1:5178',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : undefined,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // NOTE: the static server is started (and stopped) by `run.mjs`, which launches Playwright after
  // binding the port, so Playwright's own webServer probing is not used here.
});
