import { defineConfig, devices } from '@playwright/test';
import { isAbsolute, resolve } from 'node:path';

/**
 * SM-201 — React controlled-selection ownership, native browser qualification.
 *
 * Self-contained, offline fixture: loads the built React+Core IIFE bundle and
 * drives a controlled `Select` through Chromium, Firefox and WebKit. Each engine
 * is exercised independently; a browser whose host lacks system libs is reported
 * as unavailable rather than treated as a code failure.
 *
 * Evidence contract (Q2 Correction C): when SM201_EVIDENCE_JSON is set, an
 * explicit JSON reporter writes to that canonical path via `outputFile` (NOT via
 * an environment variable Playwright may ignore). The workflow sets it and then
 * validates the file with scripts/sm-201/validate-qualification-evidence.mjs.
 * Local/default runs use the plain list reporter and write no evidence file.
 */
// The JSON reporter resolves a RELATIVE outputFile against its own directory,
// NOT the working directory, which silently loses the file (the root cause of
// the historical "Cannot find module ./ci-diagnostics/sm-201.json" failure).
// Resolve to an absolute path here so the file always lands where the validator
// looks, regardless of cwd.
const evidenceJsonRaw = process.env.SM201_EVIDENCE_JSON;
const evidenceJson =
  evidenceJsonRaw && evidenceJsonRaw.length > 0
    ? isAbsolute(evidenceJsonRaw)
      ? evidenceJsonRaw
      : resolve(process.cwd(), evidenceJsonRaw)
    : undefined;
const reportCommit = process.env.SM201_CANDIDATE_COMMIT ?? process.env.GITHUB_SHA ?? null;

const reporters: import('@playwright/test').ReporterDescription[] = evidenceJson
  ? [['list'], ['json', { outputFile: evidenceJson }]]
  : [['list']];

export default defineConfig({
  testDir: '.',
  testMatch: /sm-201-controlled-ownership\.spec\.ts/,
  timeout: 90000,
  fullyParallel: false,
  workers: 1,
  metadata: reportCommit ? { commit: reportCommit } : undefined,
  reporter: reporters,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], headless: true } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], headless: true } },
  ],
});
