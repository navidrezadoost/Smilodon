#!/usr/bin/env node
/**
 * SM-201 — CLI wrapper for the qualification evidence validator.
 *
 * Usage:
 *   node scripts/sm-201/validate-qualification-evidence.mjs \
 *     --report <path>            # required: canonical Playwright JSON report
 *     --playwright-exit <code>   # required: the Playwright process exit code
 *     [--expected-commit <sha>]  # optional: candidate provenance to match
 *
 * Exit codes:
 *   0  evidence valid and clean (57/57 passed, exit 0, provenance matches)
 *   1  evidence missing / empty / malformed / incomplete / failed / flaky /
 *      skipped / duplicate / provenance mismatch / nonzero Playwright exit
 *
 * This CLI is FAIL-CLOSED: anything other than a fully clean mandatory matrix
 * exits nonzero. It never fabricates success and never depends on a shell
 * pipeline's status — the Playwright exit code is passed in explicitly.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadEvidence, validateReport } from './qualification-evidence.mjs';

function parseArgs(argv) {
  const args = { report: null, playwrightExit: undefined, expectedCommit: null };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const next = () => argv[++i];
    if (flag === '--report') args.report = next();
    else if (flag === '--playwright-exit') args.playwrightExit = Number(next());
    else if (flag === '--expected-commit') args.expectedCommit = next();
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

function readReportCommit(report) {
  const meta = report?.config?.metadata ?? {};
  return meta.commit ?? meta.githSha ?? meta.gitSha ?? null;
}

const args = parseArgs(process.argv.slice(2));

if (!args.report) {
  console.error('::error::SM-201 evidence validation: --report is required');
  process.exit(2);
}
if (args.playwrightExit === undefined || Number.isNaN(args.playwrightExit)) {
  console.error('::error::SM-201 evidence validation: --playwright-exit is required');
  process.exit(2);
}

const reportPath = resolve(args.report);
const loaded = await loadEvidence(readFile, reportPath);
if (!loaded.ok) {
  console.error(`::error::SM-201 evidence validation FAILED: ${loaded.reason}`);
  process.exit(1);
}

const reportCommit = readReportCommit(loaded.report);
const { ok, reasons, details } = validateReport(loaded.report, {
  exitCode: args.playwrightExit,
  expectedCommit: args.expectedCommit,
  reportCommit,
});

if (!ok) {
  console.error('::error::SM-201 evidence validation FAILED');
  for (const r of reasons) console.error(`  - ${r}`);
  console.error(`details: ${JSON.stringify(details)}`);
  process.exit(1);
}

console.log('SM-201 evidence validation PASSED');
console.log(
  `  executions=${details.executionCount}/${details.expectedExecutionCount} projects=${details.projects.join(',')} statuses=${JSON.stringify(details.statuses)}`,
);
process.exit(0);
