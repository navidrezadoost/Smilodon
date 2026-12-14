import { defineConfig, devices } from '@playwright/test';
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import {
  observeCheckout,
  inferCheckoutPolicy,
  buildProvenance,
  readPlaywrightVersion,
} from '../../../scripts/sm-201/execution-provenance.mjs';

/**
 * SM-201 — React controlled-selection ownership, native browser qualification.
 *
 * Self-contained, offline fixture: loads the built React+Core IIFE bundle and
 * drives a controlled `Select` through Chromium, Firefox and WebKit. Each engine
 * is exercised independently.
 *
 * Evidence contract (Q2-R1):
 *   - When SM201_EVIDENCE_JSON is set, an explicit JSON reporter writes to that
 *     canonical (absolute) path via `outputFile`. The workflow sets it and then
 *     validates the file with scripts/sm-201/validate-qualification-evidence.mjs.
 *     Local/default runs use the plain list reporter and write no evidence file.
 *   - `metadata.provenance` carries a `QualificationProvenanceV1` block derived
 *     from the ACTUAL checkout (independently observed via Git) and the CI context.
 *     Browser versions are NOT stored here — they are recorded at runtime as
 *     per-execution `sm201-browser-version` test annotations (see the spec's
 *     `beforeEach`), and the validator reads them from the report.
 */
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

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

/** Build the QualificationProvenanceV1 block from the actual environment. */
function captureProvenance() {
  const checkout = observeCheckout({ cwd: repoRoot });
  const hosted = Boolean(process.env.GITHUB_ACTIONS) || Boolean(process.env.GITHUB_RUN_ID);
  const runAttemptRaw = process.env.GITHUB_RUN_ATTEMPT;
  const runAttempt =
    runAttemptRaw && Number.isInteger(Number(runAttemptRaw)) ? Number(runAttemptRaw) : null;

  // Event payload (when present) supplies the authoritative event identity the
  // shared classifier verifies: event type, repository, ref, pushed commit, and
  // PR head/base. The config is not the source of truth — the CLI re-derives all
  // of this independently and the validator cross-checks the two.
  let event: Record<string, any> = {};
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath && existsSync(eventPath)) {
    try {
      event = JSON.parse(readFileSync(eventPath, 'utf8'));
    } catch {
      /* leave {} — classifier will fail closed on a hosted run */
    }
  }

  // Single shared classification rule (execution-provenance.mjs): derived from the
  // VERIFIED EVENT CONTEXT, not from the commit's parent count. A two-parent PR
  // merge commit pushed to main is a main-commit; only a verified pull_request
  // context with a synthetic merge checkout is synthetic-pr-merge. An unverifiable
  // hosted context yields 'invalid' (never a trusted hosted policy).
  const policy = inferCheckoutPolicy(checkout, {
    hosted,
    eventName: process.env.GITHUB_EVENT_NAME ?? null,
    ref: process.env.GITHUB_REF ?? null,
    repository: process.env.GITHUB_REPOSITORY ?? null,
    headSha: process.env.GITHUB_SHA ?? null,
    event,
  });

  // PR identity is only recorded for a verified synthetic PR merge checkout.
  const prHeadSha =
    policy === 'synthetic-pr-merge' ? event?.pull_request?.head?.sha ?? null : null;
  const prBaseSha =
    policy === 'synthetic-pr-merge' ? event?.pull_request?.base?.sha ?? null : null;

  return buildProvenance({
    checkout,
    checkoutPolicy: policy,
    prHeadSha,
    prBaseSha,
    workflowRunId: process.env.GITHUB_RUN_ID ?? null,
    workflowRunAttempt: runAttempt,
    playwrightVersion:
      readPlaywrightVersion(
        resolve(repoRoot, 'node_modules/@playwright/test/package.json'),
        resolve(repoRoot, 'package.json'),
      ) ?? 'unknown',
    nodeVersion: process.version,
    environment: {
      platform: process.platform,
      architecture: process.arch,
      hosted,
    },
  });
}

// Provenance is only attached when an evidence file is requested (a real
// qualification run). Ad-hoc local list runs skip it to avoid requiring git.
const metadata = evidenceJson ? { provenance: captureProvenance() } : undefined;

const reporters: import('@playwright/test').ReporterDescription[] = evidenceJson
  ? [['list'], ['json', { outputFile: evidenceJson }]]
  : [['list']];

export default defineConfig({
  testDir: '.',
  testMatch: /sm-201-controlled-ownership\.spec\.ts/,
  timeout: 90000,
  fullyParallel: false,
  workers: 1,
  metadata,
  reporter: reporters,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], headless: true } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], headless: true } },
  ],
});
