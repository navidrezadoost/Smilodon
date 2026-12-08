import { defineConfig, devices } from '@playwright/test';

/**
 * Issue #191 — Acknowledged local-page search contract verification.
 *
 * Self-contained Chromium fixture: loads the built Core UMD directly (no
 * playground/dev-server) so the evidence is deterministic and offline.
 */
export default defineConfig({
  testDir: '.',
  testMatch: /issue-191-(local-page-search|react-consumer)\.spec\.ts/,
  timeout: 90000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], headless: true },
});
