/**
 * SM-201 — deterministic qualification evidence validator.
 *
 * Validates the Playwright JSON report produced by the dedicated SM-201 native
 * browser qualification job against a fixed contract:
 *
 *   - one canonical evidence file,
 *   - exactly the three mandatory browser projects (chromium, firefox, webkit),
 *   - each with the full set of 19 mandatory scenario identities (57 total),
 *   - every mandatory scenario PASSED on its first attempt (no retry needed),
 *   - no failed / flaky / skipped / missing mandatory scenario,
 *   - candidate provenance matches the expected commit,
 *   - the Playwright process exited 0.
 *
 * The validator FAILS CLOSED: any ambiguity is a failure. It never manufactures
 * success and never treats a flaky/skipped/duplicate execution as clean.
 *
 * This module has NO runtime dependency beyond Node core so it can run in CI and
 * be unit-tested with `node --test`.
 */

/** The 19 mandatory scenario titles (per engine) — the SM-201 ownership identities. */
export const MANDATORY_SCENARIOS = [
  'single — silent rejection restores the committed value',
  'single — immediate acceptance commits',
  'single — deferred acceptance does not prematurely commit',
  'single — deferred rejection keeps the committed value',
  'single — external committed replacement does not fire onChange',
  'multi — rejected addition restores the committed set',
  'multi — accepted addition commits',
  'focus is preserved through restoration',
  'keyboard selection respects controlled ownership on rejection',
  'multi — rejected removal of an existing chip restores the committed set',
  'multi — deferred acceptance of an addition does not prematurely commit',
  'controlled imperative clear() rejection restores and proposes empty once',
  'controlled imperative clear() acceptance commits empty',
  'native identity — the enhanced-select host is never remounted',
  'external sync — committed replacement does not duplicate callbacks',
  'rejected proposal restores under LTR direction',
  'rejected proposal restores under RTL direction',
  'pagination — acknowledged page append preserves accepted pages and selection',
  'hydration — server-side selection resolves without firing onChange',
];

/** The three mandatory browser projects. */
export const MANDATORY_PROJECTS = ['chromium', 'firefox', 'webkit'];

/**
 * Flatten a Playwright JSON report into per-execution records:
 *   { project, title, status, results: [status...], line }
 */
export function flattenExecutions(report) {
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        out.push({
          project: test.projectName,
          title: spec.title,
          status: test.status, // 'expected' | 'unexpected' | 'flaky' | 'skipped'
          results: (test.results ?? []).map((r) => r.status),
          line: spec.line,
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const suite of report.suites ?? []) walk(suite);
  return out;
}

/**
 * Validate a parsed report object. Returns { ok, reasons: string[], details }.
 *
 * @param {object} report  Parsed Playwright JSON report.
 * @param {object} options
 *   @param {number} options.exitCode           Playwright process exit code (required).
 *   @param {string|null} options.expectedCommit Expected candidate commit (optional).
 *   @param {string|null} options.reportCommit  Commit recorded in the report (optional).
 */
export function validateReport(report, options = {}) {
  const reasons = [];
  const { exitCode, expectedCommit = null, reportCommit = null } = options;

  // Basic well-formedness.
  if (!report || typeof report !== 'object') {
    return { ok: false, reasons: ['report is not an object'], details: {} };
  }
  // Fail closed on a structurally malformed report rather than letting
  // flattening throw: a non-array `suites` can never be a clean qualification.
  if (!Array.isArray(report.suites)) {
    reasons.push('report.suites must be an array');
    const details = {
      executionCount: 0,
      expectedExecutionCount: MANDATORY_PROJECTS.length * MANDATORY_SCENARIOS.length,
      projects: [],
      statuses: summarizeStatuses([]),
    };
    return { ok: false, reasons, details };
  }

  const executions = flattenExecutions(report);

  // Index by project → title → list of executions (to detect duplicates).
  const byProject = new Map();
  for (const ex of executions) {
    if (!byProject.has(ex.project)) byProject.set(ex.project, new Map());
    const byTitle = byProject.get(ex.project);
    if (!byTitle.has(ex.title)) byTitle.set(ex.title, []);
    byTitle.get(ex.title).push(ex);
  }

  // Project coverage: no missing, no unexpected extra project among mandatory.
  for (const project of MANDATORY_PROJECTS) {
    if (!byProject.has(project)) reasons.push(`missing browser project: ${project}`);
  }
  for (const project of byProject.keys()) {
    if (!MANDATORY_PROJECTS.includes(project)) {
      reasons.push(`unexpected browser project present: ${project}`);
    }
  }

  // Scenario coverage + outcome, per mandatory project.
  for (const project of MANDATORY_PROJECTS) {
    const byTitle = byProject.get(project);
    if (!byTitle) continue; // already reported missing project
    for (const title of MANDATORY_SCENARIOS) {
      const list = byTitle.get(title);
      if (!list || list.length === 0) {
        reasons.push(`[${project}] missing mandatory scenario: ${title}`);
        continue;
      }
      if (list.length > 1) {
        reasons.push(
          `[${project}] duplicate execution identity for scenario (${list.length}×): ${title}`,
        );
      }
      for (const ex of list) {
        // Terminal outcome classification.
        if (ex.status === 'unexpected') {
          reasons.push(`[${project}] failed mandatory scenario: ${title}`);
        } else if (ex.status === 'flaky') {
          reasons.push(
            `[${project}] flaky mandatory scenario (not clean certification): ${title} (results=${ex.results.join(',')})`,
          );
        } else if (ex.status === 'skipped') {
          reasons.push(`[${project}] skipped mandatory scenario: ${title}`);
        } else if (ex.status !== 'expected') {
          reasons.push(`[${project}] unknown outcome '${ex.status}': ${title}`);
        } else {
          // 'expected' must be a clean single first-attempt PASS.
          if (!(ex.results.length === 1 && ex.results[0] === 'passed')) {
            reasons.push(
              `[${project}] non-clean expected outcome (results=${ex.results.join(',')}): ${title}`,
            );
          }
        }
      }
    }
    // Any non-mandatory scenario titles present in a mandatory project are tolerated
    // only if not required; they do not by themselves invalidate coverage.
  }

  // Nonzero Playwright exit status is always a failure.
  if (exitCode !== undefined && exitCode !== 0) {
    reasons.push(`nonzero Playwright exit status: ${exitCode}`);
  } else if (exitCode === undefined) {
    reasons.push('missing Playwright exit status (cannot confirm success)');
  }

  // Candidate provenance match.
  if (expectedCommit != null) {
    if (reportCommit == null) {
      reasons.push('missing candidate provenance (commit not recorded)');
    } else if (reportCommit !== expectedCommit) {
      reasons.push(
        `mismatched candidate provenance: report=${reportCommit} expected=${expectedCommit}`,
      );
    }
  }

  const details = {
    executionCount: executions.length,
    expectedExecutionCount: MANDATORY_PROJECTS.length * MANDATORY_SCENARIOS.length,
    projects: [...byProject.keys()],
    statuses: summarizeStatuses(executions),
  };

  return { ok: reasons.length === 0, reasons, details };
}

function summarizeStatuses(executions) {
  const counts = { expected: 0, unexpected: 0, flaky: 0, skipped: 0, other: 0 };
  for (const ex of executions) {
    if (ex.status in counts) counts[ex.status] += 1;
    else counts.other += 1;
  }
  return counts;
}

/**
 * Read + parse an evidence file. Returns { ok, report?, reason? }.
 * Distinct failures: missing file, empty file, malformed JSON.
 */
export async function loadEvidence(readFile, filePath) {
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch {
    return { ok: false, reason: `missing reporter file: ${filePath}` };
  }
  if (raw.trim().length === 0) {
    return { ok: false, reason: `empty reporter file: ${filePath}` };
  }
  try {
    return { ok: true, report: JSON.parse(raw) };
  } catch (error) {
    return {
      ok: false,
      reason: `malformed JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
