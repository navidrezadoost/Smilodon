#!/usr/bin/env node
/**
 * SM-201 — CLI wrapper for the qualification evidence validator.
 *
 * Usage:
 *   node scripts/sm-201/validate-qualification-evidence.mjs \
 *     --report <path>                 # required: canonical Playwright JSON report
 *     --exit-code <integer>           # required: the Playwright process exit code
 *     --mode <certification|diagnostic>  # required
 *
 * Exit codes:
 *   0  evidence valid for the requested mode (clean 57/57, exit 0, provenance
 *      consistent; in certification mode: hosted + workflow identity present)
 *   1  evidence invalid (missing / empty / malformed / incomplete / failed / flaky
 *      / skipped / duplicate / provenance mismatch / nonzero exit / non-hosted
 *      certification attempt) — a controlled FAIL
 *   2  usage error (missing/invalid flags)
 *
 * This CLI is FAIL-CLOSED. In certification mode it independently derives the
 * EXPECTED workflow context from the actual GitHub Actions environment and event
 * payload, and independently OBSERVES the current Git checkout with
 * `git rev-parse HEAD`, `git rev-parse HEAD^{tree}` and `git show -s --format=%P
 * HEAD`. It then passes both — plus the report — to the deterministic validator.
 * The report's recorded provenance is compared to these independently-derived
 * observations; no report field is used as its own expected value.
 */
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEvidence, observeCheckout, validateReport, REQUIRED_PLAYWRIGHT_VERSION } from './qualification-evidence.mjs';
import { readPlaywrightVersion, observeCheckoutIntegrity } from './execution-provenance.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

/**
 * Independently read the ACTUAL installed @playwright/test version used by the
 * qualification configuration (§3.1). Resolution order mirrors the config:
 * the installed package metadata from node_modules, then the root package range.
 * Returns null when neither is readable.
 */
function observeInstalledPlaywrightVersion() {
  return readPlaywrightVersion(
    resolve(repoRoot, 'node_modules/@playwright/test/package.json'),
    resolve(repoRoot, 'package.json'),
  );
}

const MODES = new Set(['certification', 'diagnostic']);

function parseArgs(argv) {
  const args = { report: null, exitCode: undefined, mode: null };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const next = () => argv[++i];
    if (flag === '--report') args.report = next();
    else if (flag === '--exit-code') args.exitCode = Number(next());
    else if (flag === '--mode') args.mode = next();
    else if (flag === '--help' || flag === '-h') {
      console.log('see header for usage');
      process.exit(0);
    } else {
      console.error(`unknown argument: ${flag}`);
      process.exit(2);
    }
  }
  return args;
}

/**
 * Derive the EXPECTED workflow context from the GitHub Actions environment and the
 * event payload. Returns a context object with an explicit `available` flag so a
 * missing/partial environment can never silently masquerade as hosted evidence.
 *
 * @param {object} env
 * @param {object} event  parsed GITHUB_EVENT_PATH payload (or {})
 */
export function deriveExpectedWorkflow(env, event) {
  const runId = env.GITHUB_RUN_ID ?? null;
  const runAttemptRaw = env.GITHUB_RUN_ATTEMPT;
  const runAttempt =
    runAttemptRaw !== undefined && runAttemptRaw !== '' && Number.isInteger(Number(runAttemptRaw))
      ? Number(runAttemptRaw)
      : null;

  const pr = event?.pull_request ?? null;
  const prHeadSha = pr?.head?.sha ?? null;
  const prBaseSha = pr?.base?.sha ?? null;

  let checkoutPolicy;
  let checkoutCommitSha;
  if (prHeadSha && prBaseSha) {
    // Pull-request run: GitHub checks out a synthetic merge commit
    // refs/pull/N/merge whose HEAD is the tested revision. We qualify that
    // synthetic integration checkout (Policy A). `GITHUB_SHA` is that merge
    // commit for `pull_request` events.
    checkoutPolicy = 'synthetic-pr-merge';
    checkoutCommitSha = env.GITHUB_SHA ?? null;
  } else if (env.GITHUB_SHA) {
    checkoutPolicy = 'main-commit';
    checkoutCommitSha = env.GITHUB_SHA;
  } else {
    checkoutPolicy = 'local-diagnostic';
    checkoutCommitSha = null;
  }

  const hosted = Boolean(env.GITHUB_ACTIONS) || runId !== null;

  return {
    available: runId !== null,
    checkoutPolicy,
    checkoutCommitSha,
    prHeadSha: prHeadSha ?? null,
    prBaseSha: prBaseSha ?? null,
    runId,
    runAttempt,
    hosted,
  };
}

async function readEventPayload(env) {
  const eventPath = env.GITHUB_EVENT_PATH;
  if (!eventPath) return {};
  try {
    return JSON.parse(await readFile(eventPath, 'utf8'));
  } catch {
    return {};
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!args.report) {
    console.error('::error::SM-201 evidence validation: --report is required');
    process.exit(2);
  }
  if (args.exitCode === undefined || Number.isNaN(args.exitCode)) {
    console.error('::error::SM-201 evidence validation: --exit-code is required');
    process.exit(2);
  }
  if (!MODES.has(args.mode)) {
    console.error('::error::SM-201 evidence validation: --mode must be certification|diagnostic');
    process.exit(2);
  }

  const reportPath = resolve(args.report);
  const loaded = await loadEvidence(readFile, reportPath);
  if (!loaded.ok) {
    console.error(`::error::SM-201 evidence validation FAILED: ${loaded.reason}`);
    process.exit(1);
  }

  // Independently OBSERVE the checkout (never taken from the report).
  let observedCheckout;
  try {
    observedCheckout = observeCheckout();
  } catch (error) {
    console.error(
      `::error::SM-201 evidence validation FAILED: could not observe Git checkout: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exit(1);
  }

  // Derive EXPECTED workflow context independently.
  const event = await readEventPayload(process.env);
  const expected = deriveExpectedWorkflow(process.env, event);

  const ctx = {
    mode: args.mode,
    processExitCode: args.exitCode,
    observedCheckout,
    observedInstalledPlaywrightVersion: observeInstalledPlaywrightVersion(),
    observedCheckoutIntegrity: observeCheckoutIntegrity(),
    expectedWorkflow: {
      checkoutPolicy: expected.checkoutPolicy,
      checkoutCommitSha: expected.checkoutCommitSha ?? observedCheckout.commitSha,
      prHeadSha: expected.prHeadSha,
      prBaseSha: expected.prBaseSha,
      runId: expected.runId,
      runAttempt: expected.runAttempt,
    },
  };

  const { ok, reasons, details } = validateReport(loaded.report, ctx);

  if (!ok) {
    console.error(`::error::SM-201 evidence validation FAILED (${args.mode})`);
    for (const r of reasons) console.error(`  - ${r}`);
    console.error(`details: ${JSON.stringify(details)}`);
    process.exit(1);
  }

  console.log(`SM-201 evidence validation PASSED (${args.mode})`);
  console.log(
    `  executions=${details.executionCount}/${details.expectedExecutionCount} projects=${details.projects.join(',')} statuses=${JSON.stringify(details.statuses)}`,
  );
  console.log(
    `  checkout=${details.checkoutCommitSha} tree=${details.checkoutTreeSha} policy=${details.checkoutPolicy}`,
  );
  console.log(
    `  playwrightVersion=${JSON.stringify(ctx.observedInstalledPlaywrightVersion)} (required ${JSON.stringify(REQUIRED_PLAYWRIGHT_VERSION)} in certification)`,
  );
  const integ = ctx.observedCheckoutIntegrity;
  if (integ) {
    console.log(
      `  checkoutIntegrity trackedClean=${integ.trackedClean} stagedClean=${integ.stagedClean} untracked=${integ.untracked}`,
    );
  }
  process.exit(0);
}

// Only run the CLI when executed directly (importable for unit tests).
const invokedDirectly =
  import.meta.url === pathToFileURL(process.argv[1] ?? '').href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`::error::SM-201 evidence validation crashed: ${error instanceof Error ? error.stack : String(error)}`);
    process.exit(1);
  });
}

export { main, observeInstalledPlaywrightVersion };
