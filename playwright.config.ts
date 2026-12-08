import { defineConfig, devices } from '@playwright/test';

/**
 * General (cross-browser) E2E configuration.
 *
 * The historical W1-P1.3 keyboard certification suites (Task 2 / Task 3) are
 * DETERMINISTIC Chromium-156-only suites that rely on the CDP accessibility
 * tree and a pinned browser build. Running them under the general multi-engine
 * projects here (chromium/firefox/webkit) is INVALID: the CDP session does not
 * exist on Firefox/WebKit and the version gate cannot be satisfied off the
 * recorded build (see tests/e2e/w1-p1-3-t2 and tests/e2e/w1-p1-3-t3, and their
 * dedicated playwright.config.ts). They are therefore excluded from every
 * general project below and run ONLY via their dedicated certification configs.
 *
 * This keeps generic cross-browser @critical coverage for all non-certification
 * specs intact while removing the invalid project/spec combinations.
 */
const CERTIFICATION_SPEC_IGNORE = /w1-p1-3-t[23]\//;

export default defineConfig({
  testDir: './tests/e2e',

  // The general cross-browser run covers ~1,100 timing-sensitive scenario tests
  // (animation/scroll/pagination) on shared fixture servers. Under CI load a
  // small rotating set of those asserts intermittently exceeds its timing window
  // even though the same test passes repeatedly in isolation. A single retry
  // absorbs that environmental noise without masking genuine, reproducible
  // failures (a real regression fails both attempts). Each spec is confirmed to
  // pass deterministically in a clean environment, so this retry is a flake
  // hedge, not a license to ship red tests.
  retries: process.env.CI ? 1 : 0,

  use: {
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  
  // Reporting
  reporter: [
    ['html', { outputFolder: './playwright-report' }],
    ['list'],
  ],
  
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /.*\.spec\.ts/,
      testIgnore: CERTIFICATION_SPEC_IGNORE,
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testMatch: /.*\.spec\.ts/,
      testIgnore: CERTIFICATION_SPEC_IGNORE,
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      testMatch: /.*\.spec\.ts/,
      testIgnore: CERTIFICATION_SPEC_IGNORE,
    },
  ],
  
  // Managed fixture servers.
  //
  // The general cross-browser run exercises two distinct fixtures:
  //   1. the vanilla demo (port 5173) — most scenario suites, and
  //   2. the adapter selected-options qualification fixture (port 5178) —
  //      tests/e2e/scenarios/selected-options-adapter-{lifecycle,parity}.spec.ts.
  //
  // The adapter specs load http://localhost:5178/adapter-config-qualification.html
  // (see their dedicated tests/e2e/adapter-parity.playwright.config.ts). Without
  // this server the six adapter scenarios across every browser fail before any
  // behavioral assertion runs (net::ERR_CONNECTION_REFUSED). Starting it here
  // keeps those combinations executing under the general cross-browser run
  // instead of silently dropping the coverage to the Chromium-only dedicated
  // config.
  webServer: [
    {
      command: 'npm run dev:vanilla -w @smilodon/playground',
      url: 'http://localhost:5173/vanilla-demo.html',
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
    },
    {
      command: 'npm run dev:adapter-parity -w @smilodon/playground',
      url: 'http://localhost:5178/adapter-config-qualification.html',
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
    },
  ],
});
