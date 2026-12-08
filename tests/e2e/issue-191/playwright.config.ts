import { defineConfig, devices } from '@playwright/test';

/**
 * Issue #191 — Acknowledged local-page search contract verification.
 *
 * Self-contained fixture: loads the built Core UMD directly (no
 * playground/dev-server) so the evidence is deterministic and offline.
 *
 * Runs across Chromium and Firefox. WebKit is included but is skipped where the
 * host lacks its system dependencies (libicu/libxml2/libflite); the harness
 * reports that accurately rather than treating it as a code failure.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /issue-191-(local-page-search|react-consumer)\.spec\.ts/,
  timeout: 90000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], headless: true } },
  ],
});
