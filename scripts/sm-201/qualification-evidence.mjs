/**
 * SM-201 — deterministic qualification evidence validator (Q2-R1 contract).
 *
 * This module is the single, authoritative implementation of the evidence
 * contract. It has NO runtime dependency beyond Node core so it runs in CI and
 * under `node --test` with explicitly supplied observation objects.
 *
 * It implements two corrections over the Q2 baseline:
 *
 *   Correction D — actual execution provenance.
 *     The report carries `config.metadata.provenance` conforming to
 *     `QualificationProvenanceV1` (see below). The validator receives the
 *     INDEPENDENTLY observed checkout (from the CLI's own `git rev-parse`) and the
 *     expected workflow context (derived from the GitHub event payload) as
 *     separate arguments and cross-checks all three. A report field is never
 *     compared against itself.
 *
 *   Correction E — exact qualification inventory.
 *     An identity is the tuple (browser project, canonical spec path, full
 *     scenario title). Exactly 19 identities per browser × 3 browsers = 57
 *     executions, each a single first-attempt clean pass. No unexpected, missing
 *     or duplicate identities; zero failed/flaky/skipped/interrupted/timeout;
 *     Playwright exit status 0; report-level errors empty.
 *
 * Runtime browser versions are read from per-execution `sm201-browser-version`
 * test annotations (playwright 1.59.1 serializes them at
 * `spec.tests[].annotations[] = { type, description }`). They are required for
 * every mandatory successful execution, exactly one per execution, non-empty, and
 * consistent within a browser project. Different engines may differ.
 *
 * The validator FAILS CLOSED. Any ambiguity — a malformed report, an unexpected
 * outcome, incomplete provenance, or a local-diagnostic report submitted for
 * hosted certification — is a failure. It never manufactures success.
 */

import { execFileSync } from 'node:child_process';

/* -------------------------------------------------------------------------- */
/* Frozen inventory (Correction E)                                            */
/* -------------------------------------------------------------------------- */

/** The 19 mandatory scenario titles (per engine), in canonical order. */
export const MANDATORY_SCENARIOS = Object.freeze([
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
]);

/** The three mandatory browser projects. */
export const MANDATORY_PROJECTS = Object.freeze(['chromium', 'firefox', 'webkit']);

/**
 * Canonical spec path, relative to the Playwright `testDir` root.
 *
 * playwright.config.ts sets `testDir: '.'` (i.e. tests/e2e/sm-201/) and the
 * mandatory spec is `sm-201-controlled-ownership.spec.ts`. Playwright 1.59.1
 * serializes `spec.file` RELATIVE TO `config.rootDir` (verified against a real
 * report: rootDir=/…/tests/e2e/sm-201, file="sm-201-controlled-ownership.spec.ts").
 * The expected inventory is therefore pinned to that testDir-relative path.
 * Recorded explicitly here — NOT constructed from the report under validation.
 */
export const MANDATORY_SPEC_PATH = 'sm-201-controlled-ownership.spec.ts';

/** Total execution records the mandatory matrix must contain (57). */
export const MANDATORY_EXECUTION_COUNT =
  MANDATORY_PROJECTS.length * MANDATORY_SCENARIOS.length;

/** Annotation type carrying the real browser version emitted at runtime. */
export const BROWSER_VERSION_ANNOTATION = 'sm201-browser-version';

/**
 * The EXACT installed Playwright version required for certification (§3.1).
 *
 * Certification must record the version of `@playwright/test` that actually
 * executed the suite — not the root package dependency RANGE (e.g. "^1.46.0").
 * The recorded `provenance.playwrightVersion` must be a concrete semver equal to
 * this constant. `unknown`, null, empty strings, dependency ranges, and any other
 * version are rejected in certification mode.
 */
export const REQUIRED_PLAYWRIGHT_VERSION = '1.59.1';

/** A concrete release semver (no ranges, operators, or prerelease tags). */
const CONCRETE_SEMVER_RE = /^\d+\.\d+\.\d+$/;

/**
 * Validate the recorded installed Playwright version against the certification
 * requirement. Returns reason strings ([] == acceptable). A missing/null/empty or
 * non-concrete value fails; a concrete-but-different value fails with a clear
 * message. Diagnostic mode does not call this (dirty/loose runs stay non-certifying
 * via the other mode gates).
 *
 * @param {unknown} version  provenance.playwrightVersion
 * @param {string} [required] required exact version (default REQUIRED_PLAYWRIGHT_VERSION)
 * @returns {string[]}
 */
export function validateInstalledPlaywrightVersion(
  version,
  required = REQUIRED_PLAYWRIGHT_VERSION,
) {
  if (version === null || version === undefined) {
    return ['certification requires an installed Playwright version (got null/undefined)'];
  }
  if (typeof version !== 'string') {
    return [`certification requires a string Playwright version (got ${typeof version})`];
  }
  const trimmed = version.trim();
  if (trimmed === '') {
    return ['certification requires a non-empty installed Playwright version'];
  }
  if (trimmed === 'unknown') {
    return ['certification requires the actual installed Playwright version (got "unknown")'];
  }
  if (!CONCRETE_SEMVER_RE.test(trimmed)) {
    return [
      `certification requires a concrete installed Playwright version, not a range/placeholder: ${JSON.stringify(version)}`,
    ];
  }
  if (trimmed !== required) {
    return [
      `installed Playwright version ${JSON.stringify(trimmed)} does not match required ${JSON.stringify(required)}`,
    ];
  }
  return [];
}

/**
 * Build the canonical qualified-identity key from project + spec path + title.
 * The spec path is compared on the FULL canonical relative path (not basename).
 */
export function identityKey(project, specPath, title) {
  return `${project}::${specPath}::${title}`;
}

/** The full set of mandatory identity keys (57), computed from frozen constants. */
export const MANDATORY_IDENTITIES = new Set(
  MANDATORY_PROJECTS.flatMap((project) =>
    MANDATORY_SCENARIOS.map((title) => identityKey(project, MANDATORY_SPEC_PATH, title)),
  ),
);

/* -------------------------------------------------------------------------- */
/* Report flattening                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Flatten a Playwright JSON report into per-execution records.
 * Each record carries the full canonical identity plus the raw result statuses and
 * the runtime browser-version annotation observations for that execution.
 */
export function flattenExecutions(report) {
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      const specPath = normalizeSpecPath(spec.file ?? suite.file ?? '');
      for (const test of spec.tests ?? []) {
        out.push({
          project: test.projectName,
          specPath,
          title: spec.title,
          key: identityKey(test.projectName, specPath, spec.title),
          status: test.status, // 'expected' | 'unexpected' | 'flaky' | 'skipped'
          expectedStatus: test.expectedStatus,
          results: (test.results ?? []).map((r) => r.status),
          browserVersions: extractBrowserVersions(test.annotations),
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
 * Normalize a report spec path to a canonical relative POSIX path: strip a leading
 * "./", collapse backslashes. The FULL path is preserved (never reduced to a
 * basename) so identity comparison is exact.
 */
export function normalizeSpecPath(file) {
  if (typeof file !== 'string') return '';
  return file.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Extract the browser-version annotation descriptions from a test's annotations. */
export function extractBrowserVersions(annotations) {
  if (!Array.isArray(annotations)) return [];
  return annotations
    .filter((a) => a && a.type === BROWSER_VERSION_ANNOTATION)
    .map((a) => a.description)
    .map((d) => (typeof d === 'string' ? d.trim() : ''));
}

/* -------------------------------------------------------------------------- */
/* Provenance (Correction D)                                                  */
/* -------------------------------------------------------------------------- */

const FULL_SHA_RE = /^[0-9a-f]{40}$/;

/**
 * Validate `QualificationProvenanceV1` structure. Returns a list of reason strings
 * ([] == structurally valid). Does not cross-check against observations; see
 * `checkProvenanceRelationship`.
 */
export function validateProvenanceShape(provenance) {
  const reasons = [];
  if (!provenance || typeof provenance !== 'object') {
    return ['missing mandatory provenance block (config.metadata.provenance)'];
  }

  if (provenance.schemaVersion !== 1) {
    reasons.push(`unsupported provenance schemaVersion: ${JSON.stringify(provenance.schemaVersion)} (expected 1)`);
  }

  const validPolicies = ['synthetic-pr-merge', 'main-commit', 'local-diagnostic'];
  if (!validPolicies.includes(provenance.checkoutPolicy)) {
    reasons.push(`invalid provenance checkoutPolicy: ${JSON.stringify(provenance.checkoutPolicy)}`);
  }

  const requireSha = (field) => {
    const v = provenance[field];
    if (typeof v !== 'string' || !FULL_SHA_RE.test(v)) {
      reasons.push(`invalid provenance ${field} (not a full 40-char git object id): ${JSON.stringify(v)}`);
    }
  };
  requireSha('checkoutCommitSha');
  requireSha('checkoutTreeSha');

  if (!Array.isArray(provenance.checkoutParentShas)) {
    reasons.push('invalid provenance checkoutParentShas (must be an array)');
  } else {
    for (const p of provenance.checkoutParentShas) {
      if (typeof p !== 'string' || !FULL_SHA_RE.test(p)) {
        reasons.push(`invalid parent sha in checkoutParentShas: ${JSON.stringify(p)}`);
      }
    }
  }

  const optionalSha = (field) => {
    const v = provenance[field];
    if (v !== null && (typeof v !== 'string' || !FULL_SHA_RE.test(v))) {
      reasons.push(`invalid provenance ${field} (must be null or a full 40-char git object id): ${JSON.stringify(v)}`);
    }
  };
  optionalSha('prHeadSha');
  optionalSha('prBaseSha');

  if (provenance.workflowRunId !== null && typeof provenance.workflowRunId !== 'string') {
    reasons.push('invalid provenance workflowRunId (must be null or string)');
  }
  if (
    provenance.workflowRunAttempt !== null &&
    !(Number.isInteger(provenance.workflowRunAttempt) && provenance.workflowRunAttempt > 0)
  ) {
    reasons.push(
      `invalid provenance workflowRunAttempt (must be null or a positive integer): ${JSON.stringify(provenance.workflowRunAttempt)}`,
    );
  }

  if (typeof provenance.playwrightVersion !== 'string' || provenance.playwrightVersion.trim() === '') {
    reasons.push('missing provenance playwrightVersion');
  }
  if (typeof provenance.nodeVersion !== 'string' || provenance.nodeVersion.trim() === '') {
    reasons.push('missing provenance nodeVersion');
  }

  const env = provenance.environment;
  if (!env || typeof env !== 'object') {
    reasons.push('missing provenance environment');
  } else {
    for (const field of ['platform', 'architecture']) {
      if (typeof env[field] !== 'string' || env[field].trim() === '') {
        reasons.push(`missing provenance environment.${field}`);
      }
    }
    if (typeof env.hosted !== 'boolean') {
      reasons.push('missing provenance environment.hosted (must be boolean)');
    }
  }

  return reasons;
}

/**
 * Cross-check the report's provenance against INDEPENDENTLY observed checkout and
 * the expected workflow context (§7 Checkout relationship validation).
 *
 * @param {object} provenance  report.config.metadata.provenance
 * @param {object} ctx         ValidationContext
 * @returns {string[]} reasons
 */
export function checkProvenanceRelationship(provenance, ctx) {
  const reasons = [];
  const observed = ctx.observedCheckout;
  const expected = ctx.expectedWorkflow;

  // Observed checkout (from CLI `git rev-parse`) must equal expected workflow checkout.
  if (observed.commitSha !== expected.checkoutCommitSha) {
    reasons.push(
      `observed Git HEAD ${observed.commitSha} != expected workflow checkout ${expected.checkoutCommitSha}`,
    );
  }
  // Report checkout commit/tree/parents must equal the INDEPENDENTLY observed values.
  if (provenance.checkoutCommitSha !== observed.commitSha) {
    reasons.push(
      `report checkout commit ${provenance.checkoutCommitSha} != observed Git HEAD ${observed.commitSha}`,
    );
  }
  if (provenance.checkoutTreeSha !== observed.treeSha) {
    reasons.push(
      `report checkout tree ${provenance.checkoutTreeSha} != observed Git tree ${observed.treeSha}`,
    );
  }
  const reportParents = Array.isArray(provenance.checkoutParentShas) ? provenance.checkoutParentShas : [];
  if (!arraysEqual(reportParents, observed.parentShas)) {
    reasons.push(
      `report checkout parents [${reportParents.join(',')}] != observed parents [${observed.parentShas.join(',')}]`,
    );
  }

  // Workflow run identity must match the executing workflow.
  if (provenance.workflowRunId !== expected.runId) {
    reasons.push(
      `provenance workflowRunId ${JSON.stringify(provenance.workflowRunId)} != expected ${JSON.stringify(expected.runId)}`,
    );
  }
  if (provenance.workflowRunAttempt !== expected.runAttempt) {
    reasons.push(
      `provenance workflowRunAttempt ${JSON.stringify(provenance.workflowRunAttempt)} != expected ${JSON.stringify(expected.runAttempt)}`,
    );
  }

  // Policy must match the expected policy derived by the CLI.
  if (provenance.checkoutPolicy !== expected.checkoutPolicy) {
    reasons.push(
      `provenance checkoutPolicy ${JSON.stringify(provenance.checkoutPolicy)} != expected ${JSON.stringify(expected.checkoutPolicy)}`,
    );
  }

  // Policy-specific relationship rules.
  if (expected.checkoutPolicy === 'synthetic-pr-merge') {
    if (observed.parentShas.length !== 2) {
      reasons.push(
        `synthetic PR merge requires exactly 2 parents, observed ${observed.parentShas.length}`,
      );
    } else {
      if (observed.parentShas[0] !== expected.prBaseSha) {
        reasons.push(
          `synthetic merge first parent ${observed.parentShas[0]} != expected PR base ${expected.prBaseSha}`,
        );
      }
      if (observed.parentShas[1] !== expected.prHeadSha) {
        reasons.push(
          `synthetic merge second parent ${observed.parentShas[1]} != expected PR head ${expected.prHeadSha}`,
        );
      }
    }
    if (provenance.prBaseSha !== expected.prBaseSha) {
      reasons.push(
        `report prBaseSha ${JSON.stringify(provenance.prBaseSha)} != event PR base ${JSON.stringify(expected.prBaseSha)}`,
      );
    }
    if (provenance.prHeadSha !== expected.prHeadSha) {
      reasons.push(
        `report prHeadSha ${JSON.stringify(provenance.prHeadSha)} != event PR head ${JSON.stringify(expected.prHeadSha)}`,
      );
    }
  } else if (expected.checkoutPolicy === 'main-commit') {
    if (provenance.prHeadSha !== null) {
      reasons.push('main-commit qualification requires prHeadSha to be null');
    }
    if (provenance.prBaseSha !== null) {
      reasons.push('main-commit qualification requires prBaseSha to be null');
    }
  }

  return reasons;
}

/**
 * Top-level provenance validation: structural shape + relationship. Included in
 * both diagnostic and certification modes (provenance must always be complete).
 */
export function validateProvenance(provenance, ctx) {
  const reasons = validateProvenanceShape(provenance);
  if (reasons.length > 0) return reasons;
  return checkProvenanceRelationship(provenance, ctx);
}

/* -------------------------------------------------------------------------- */
/* Certification gating (mode)                                                */
/* -------------------------------------------------------------------------- */

/**
 * Rules that differ between certification and diagnostic mode.
 * - certification: requires hosted environment, a real workflow run identity, and
 *   a hosted checkout policy (synthetic-pr-merge or main-commit). A
 *   local-diagnostic report may NEVER be certified.
 * - diagnostic: local runs are allowed; hosted fields may be absent, but whatever
 *   IS present must still be consistent (enforced by checkProvenanceRelationship).
 */
export function validateMode(provenance, ctx) {
  const reasons = [];
  const { mode } = ctx;

  if (mode !== 'certification' && mode !== 'diagnostic') {
    return [`invalid validation mode: ${JSON.stringify(mode)}`];
  }

  if (mode === 'certification') {
    if (provenance.checkoutPolicy === 'local-diagnostic') {
      reasons.push('local diagnostic evidence cannot receive certification status');
    }
    if (!provenance.environment || provenance.environment.hosted !== true) {
      reasons.push('certification requires hosted execution (environment.hosted=true)');
    }
    if (provenance.workflowRunId === null || provenance.workflowRunId === undefined) {
      reasons.push('certification requires a workflow run id');
    }
    if (!(Number.isInteger(provenance.workflowRunAttempt) && provenance.workflowRunAttempt > 0)) {
      reasons.push('certification requires a positive integer workflow run attempt');
    }
    if (ctx.expectedWorkflow.runId === null) {
      reasons.push('certification requires expected workflow run id (no GitHub Actions context)');
    }

    // §3.1 Installed Playwright version: must be exactly REQUIRED_PLAYWRIGHT_VERSION.
    reasons.push(...validateInstalledPlaywrightVersion(provenance.playwrightVersion));

    // §3.1 If the CLI independently observed the installed version, the report must
    // agree with that independent observation (defends against a report that lies
    // about the runtime version).
    const observedVersion = ctx.observedInstalledPlaywrightVersion;
    if (typeof observedVersion === 'string' && observedVersion !== provenance.playwrightVersion) {
      reasons.push(
        `report playwrightVersion ${JSON.stringify(
          provenance.playwrightVersion,
        )} disagrees with independently observed installed version ${JSON.stringify(observedVersion)}`,
      );
    }

    // §3.2 Checkout integrity: certification must run against a clean tracked
    // checkout (no tracked working-tree or staged modifications). The CLI observes
    // this independently via `git diff`; a dirty checkout is non-certifying.
    const integrity = ctx.observedCheckoutIntegrity;
    if (integrity && typeof integrity === 'object') {
      if (integrity.trackedClean === false) {
        reasons.push(
          `certification requires a clean tracked checkout (uncommitted tracked changes: ${JSON.stringify(
            integrity.dirtyPaths ?? [],
          )})`,
        );
      }
      if (integrity.stagedClean === false) {
        reasons.push('certification requires no staged modifications');
      }
    }
  }

  return reasons;
}

/* -------------------------------------------------------------------------- */
/* Browser-version annotation validation (§8)                                 */
/* -------------------------------------------------------------------------- */

/**
 * Validate the runtime browser-version observations for the mandatory matrix.
 * - every mandatory successful execution has exactly one non-empty version,
 * - observations are consistent within each browser project,
 * - all three projects are represented.
 * Engines are NOT required to share a version.
 */
export function validateBrowserVersions(executions) {
  const reasons = [];
  // Only successful mandatory executions carry certification-grade evidence.
  const successful = executions.filter(
    (ex) => ex.status === 'expected' && ex.expectedStatus === 'passed' &&
      ex.results.length === 1 && ex.results[0] === 'passed',
  );

  const perProject = new Map(); // project -> Set<version>
  for (const ex of successful) {
    const label = `[${ex.project}] ${ex.specPath} :: ${ex.title}`;
    const versions = ex.browserVersions;
    if (!Array.isArray(versions) || versions.length === 0) {
      reasons.push(`missing runtime browser-version annotation: ${label}`);
      continue;
    }
    if (versions.length > 1) {
      reasons.push(`duplicate runtime browser-version annotation (${versions.length}×): ${label}`);
    }
    for (const v of versions) {
      if (typeof v !== 'string' || v.trim() === '') {
        reasons.push(`empty runtime browser-version annotation: ${label}`);
        continue;
      }
      if (!perProject.has(ex.project)) perProject.set(ex.project, new Set());
      perProject.get(ex.project).add(v);
    }
  }

  for (const project of MANDATORY_PROJECTS) {
    const set = perProject.get(project);
    if (!set || set.size === 0) {
      // If every execution of this project was already reported missing above, do
      // not double-report the whole project; but a genuinely absent project is a
      // hard failure (it also lacks 19 executions, caught elsewhere).
      reasons.push(`no runtime browser version observed for project: ${project}`);
    } else if (set.size > 1) {
      reasons.push(
        `conflicting runtime browser versions within project ${project}: ${[...set].sort().join(', ')}`,
      );
    }
  }

  return reasons;
}

/* -------------------------------------------------------------------------- */
/* Top-level validation                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Validate a parsed report object against the mandatory contract.
 *
 * @param {object} report  Parsed Playwright JSON report.
 * @param {object} ctx     ValidationContext (see validate-qualification-evidence.mjs)
 *   ctx.mode, ctx.processExitCode, ctx.observedCheckout, ctx.expectedWorkflow.
 * @returns {{ok:boolean, reasons:string[], details:object}}
 */
export function validateReport(report, ctx) {
  const reasons = [];

  if (!report || typeof report !== 'object') {
    return { ok: false, reasons: ['report is not an object'], details: {} };
  }
  if (!Array.isArray(report.suites)) {
    return {
      ok: false,
      reasons: ['report.suites must be an array'],
      details: emptyDetails(),
    };
  }

  const executions = flattenExecutions(report);

  // Report-level errors (e.g. a worker crashed before producing results).
  const reportErrors = Array.isArray(report.errors) ? report.errors : [];
  if (reportErrors.length > 0) {
    for (const err of reportErrors) {
      reasons.push(`report-level execution error: ${err?.message ?? JSON.stringify(err)}`);
    }
  }

  // --- Correction E: exact inventory -------------------------------------
  if (executions.length !== MANDATORY_EXECUTION_COUNT) {
    reasons.push(
      `incorrect execution count: ${executions.length} (mandatory matrix requires exactly ${MANDATORY_EXECUTION_COUNT})`,
    );
  }

  const seen = new Map(); // key -> count
  for (const ex of executions) {
    if (!MANDATORY_IDENTITIES.has(ex.key)) {
      reasons.push(`unexpected execution identity: ${ex.key}`);
    }
    seen.set(ex.key, (seen.get(ex.key) ?? 0) + 1);
  }
  for (const [key, count] of seen) {
    if (count > 1) reasons.push(`duplicate execution identity (${count}×): ${key}`);
  }
  for (const key of MANDATORY_IDENTITIES) {
    if (!seen.has(key)) reasons.push(`missing mandatory execution identity: ${key}`);
  }

  // Per-execution outcome. Only executions that exist are classified; missing ones
  // were already reported above.
  for (const ex of executions) {
    const label = ex.key;
    if (ex.status === 'unexpected') {
      reasons.push(`failed execution: ${label}`);
    } else if (ex.status === 'flaky') {
      reasons.push(`flaky execution (not clean certification): ${label} (results=${ex.results.join(',')})`);
    } else if (ex.status === 'skipped') {
      reasons.push(`skipped execution: ${label}`);
    } else if (ex.status === 'interrupted') {
      reasons.push(`interrupted execution: ${label}`);
    } else if (ex.status !== 'expected') {
      // Any other terminal status (e.g. 'timedOut') is an unrecognised outcome and
      // is rejected as such, regardless of the underlying result statuses.
      reasons.push(`unknown outcome '${ex.status}': ${label}`);
    } else if (ex.results.includes('timedOut')) {
      reasons.push(`timed-out execution: ${label}`);
    } else {
      // 'expected' must be a single first-attempt clean pass with the matching
      // expectedStatus. An expected-failure test (expectedStatus !== 'passed')
      // masquerading as success is rejected.
      const isCleanFirstAttempt =
        ex.expectedStatus === 'passed' &&
        ex.results.length === 1 &&
        ex.results[0] === 'passed';
      if (!isCleanFirstAttempt) {
        reasons.push(
          `non-clean expected outcome (expectedStatus=${ex.expectedStatus} results=${ex.results.join(',')}): ${label}`,
        );
      }
    }
  }

  // --- Process exit status ----------------------------------------------
  if (ctx.processExitCode === undefined || ctx.processExitCode === null) {
    reasons.push('missing Playwright exit status (cannot confirm success)');
  } else if (ctx.processExitCode !== 0) {
    reasons.push(`nonzero Playwright exit status: ${ctx.processExitCode}`);
  }

  // --- Correction D: provenance + mode ----------------------------------
  const provenance = report?.config?.metadata?.provenance;
  reasons.push(...validateProvenance(provenance, ctx));
  if (provenance && typeof provenance === 'object') {
    reasons.push(...validateMode(provenance, ctx));
  }

  // --- Runtime browser versions -----------------------------------------
  reasons.push(...validateBrowserVersions(executions));

  const details = {
    mode: ctx?.mode ?? null,
    executionCount: executions.length,
    expectedExecutionCount: MANDATORY_EXECUTION_COUNT,
    projects: [...new Set(executions.map((e) => e.project))],
    statuses: summarizeStatuses(executions),
    checkoutCommitSha: provenance?.checkoutCommitSha ?? null,
    checkoutTreeSha: provenance?.checkoutTreeSha ?? null,
    checkoutPolicy: provenance?.checkoutPolicy ?? null,
  };

  return { ok: reasons.length === 0, reasons, details };
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function emptyDetails() {
  return {
    mode: null,
    executionCount: 0,
    expectedExecutionCount: MANDATORY_EXECUTION_COUNT,
    projects: [],
    statuses: summarizeStatuses([]),
  };
}

function summarizeStatuses(executions) {
  const counts = { expected: 0, unexpected: 0, flaky: 0, skipped: 0, other: 0 };
  for (const ex of executions) {
    if (ex.status in counts) counts[ex.status] += 1;
    else counts.other += 1;
  }
  return counts;
}

/* -------------------------------------------------------------------------- */
/* Independent observation (Correction D)                                     */
/* -------------------------------------------------------------------------- */

/**
 * Independently observe the current Git checkout. This is the SAME observation the
 * CLI performs; exposed here so tests can inject a fake observer and so the
 * validator's expected/observed separation is one function.
 *
 * @param {(cmd:string,args:string[],opts:object)=>string} [exec]  injectable runner.
 * @returns {{commitSha:string, treeSha:string, parentShas:string[]}}
 */
export function observeCheckout(exec = defaultGitRunner, cwd = process.cwd()) {
  const commitSha = exec('git', ['rev-parse', 'HEAD'], { cwd }).trim();
  const treeSha = exec('git', ['rev-parse', 'HEAD^{tree}'], { cwd }).trim();
  const parentRaw = exec('git', ['show', '-s', '--format=%P', 'HEAD'], { cwd }).trim();
  const parentShas = parentRaw.length === 0 ? [] : parentRaw.split(/\s+/).filter(Boolean);
  return { commitSha, treeSha, parentShas };
}

function defaultGitRunner(cmd, args, opts) {
  return execFileSync(cmd, args, { cwd: opts.cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/* -------------------------------------------------------------------------- */
/* File loading                                                               */
/* -------------------------------------------------------------------------- */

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
