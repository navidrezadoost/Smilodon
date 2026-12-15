// SM-201 R1 Q2-R1 — fail-closed regression tests for the qualification evidence
// validator (scripts/sm-201/qualification-evidence.mjs) and the CLI's expected
// workflow derivation.
//
// The validator is the last line of defence between a Playwright run and a
// qualification claim. These tests pin every rejection path so the validator can
// never manufacture success.
//
// The original 23 Q2 tests are retained verbatim in intent (and converted to the
// Q2-R1 ValidationContext contract via the shared fixture builder below, NOT by
// weakening any assertion). Additional Correction D / Correction E negative
// controls are appended.

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import {
  MANDATORY_SCENARIOS,
  MANDATORY_PROJECTS,
  MANDATORY_SPEC_PATH,
  MANDATORY_EXECUTION_COUNT,
  identityKey,
  flattenExecutions,
  validateReport,
  loadEvidence,
  validateInstalledPlaywrightVersion,
  REQUIRED_PLAYWRIGHT_VERSION,
} from '../sm-201/qualification-evidence.mjs';
import { deriveExpectedWorkflow } from '../sm-201/validate-qualification-evidence.mjs';
import {
  observeCheckout,
  observeCheckoutIntegrity,
  inferCheckoutPolicy,
  classifyCheckoutFromEventContext,
  TRUSTED_REPOSITORY,
  TRUSTED_MAIN_REF,
} from '../sm-201/execution-provenance.mjs';

const CHECKOUT = 'a'.repeat(40); // observed Git HEAD
const TREE = 'b'.repeat(40); // observed Git tree
const PR_HEAD = 'c'.repeat(40);
const PR_BASE = 'd'.repeat(40);
const RUN_ID = '1234567890';
const RUN_ATTEMPT = 2;

/**
 * Build a Playwright 1.59.1-shaped JSON report from execution descriptors.
 * Each descriptor: { project, title, specPath?, status?, expectedStatus?, results?,
 * browserVersions? }.
 *
 * The fixture supplies the CANONICAL spec path and a valid browser-version
 * annotation by default so the baseline is clean; negative controls override
 * individually. This is the shared fixture builder the directive authorizes
 * (correct the fixture, not the validator).
 */
function makeReport(executions, { provenance, type = 'expected' } = {}) {
  const specs = executions.map((ex, i) => {
    const annotations = [];
    const versions = ex.browserVersions ?? [defaultVersionFor(ex.project)];
    for (const v of versions) {
      annotations.push({ type: 'sm201-browser-version', description: v });
    }
    if (ex.extraAnnotations) annotations.push(...ex.extraAnnotations);
    return {
      title: ex.title,
      file: ex.specPath ?? MANDATORY_SPEC_PATH,
      line: i + 1,
      column: 1,
      tests: [
        {
          projectName: ex.project,
          status: ex.status ?? 'expected',
          expectedStatus: ex.expectedStatus ?? 'passed',
          annotations,
          results: (ex.results ?? ['passed']).map((s) => ({ status: s })),
        },
      ],
    };
  });
  return {
    config: { metadata: provenance === undefined ? { provenance: defaultProvenance() } : { provenance } },
    suites: [{ title: 'sm-201', specs, suites: [] }],
    errors: [],
    stats: { [type]: executions.length },
  };
}

function defaultVersionFor(project) {
  // Engines are allowed to differ; a fixed per-engine value keeps runs consistent.
  return { chromium: '147.0.7727.15', firefox: '148.0.2', webkit: '26.0' }[project] ?? '1.0.0';
}

/** A clean baseline ValidationContext (diagnostic by default). */
function makeContext(overrides = {}) {
  const observed = {
    commitSha: CHECKOUT,
    treeSha: TREE,
    parentShas: [],
  };
  return {
    mode: 'diagnostic',
    processExitCode: 0,
    observedCheckout: observed,
    expectedWorkflow: {
      checkoutPolicy: 'main-commit',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: null,
      prBaseSha: null,
      runId: null,
      runAttempt: null,
    },
    ...overrides,
  };
}

/** A clean main-commit provenance matching default observed checkout. */
function defaultProvenance(overrides = {}) {
  return {
    schemaVersion: 1,
    checkoutPolicy: 'main-commit',
    checkoutCommitSha: CHECKOUT,
    checkoutTreeSha: TREE,
    checkoutParentShas: [],
    prHeadSha: null,
    prBaseSha: null,
    workflowRunId: null,
    workflowRunAttempt: null,
    playwrightVersion: '1.59.1',
    nodeVersion: 'v24.13.1',
    environment: { platform: 'linux', architecture: 'x64', hosted: false },
    ...overrides,
  };
}

/** A clean matrix: 3 projects × 19 scenarios, first-attempt pass. */
function cleanExecutions() {
  const out = [];
  for (const project of MANDATORY_PROJECTS) {
    for (const title of MANDATORY_SCENARIOS) {
      out.push({ project, title, status: 'expected', expectedStatus: 'passed', results: ['passed'] });
    }
  }
  return out;
}

function expectValid(report, ctx = makeContext()) {
  const res = validateReport(report, ctx);
  assert.equal(res.ok, true, `expected valid but got reasons: ${JSON.stringify(res.reasons)}`);
  return res;
}

function expectInvalid(report, ctx = makeContext(), reasonMatcher) {
  const res = validateReport(report, ctx);
  assert.equal(res.ok, false, 'expected invalid but validator accepted the report');
  if (reasonMatcher) {
    assert.ok(
      res.reasons.some(reasonMatcher),
      `no reason matched; got: ${JSON.stringify(res.reasons)}`,
    );
  }
  return res;
}

/* ======================================================================== */
/* ORIGINAL 23 TESTS (Q2) — identities and assertions preserved            */
/* ======================================================================== */

test('mandatory constants are 19 scenarios × 3 projects = 57 executions', () => {
  assert.equal(MANDATORY_SCENARIOS.length, 19);
  assert.equal(MANDATORY_PROJECTS.length, 3);
  assert.equal(MANDATORY_SCENARIOS.length * MANDATORY_PROJECTS.length, 57);
  assert.equal(MANDATORY_EXECUTION_COUNT, 57);
  // No duplicate scenario identities.
  assert.equal(new Set(MANDATORY_SCENARIOS).size, 19);
});

test('PASS — a fully clean 57/57 three-engine matrix is accepted', () => {
  const report = makeReport(cleanExecutions());
  const { details } = expectValid(report);
  assert.equal(details.executionCount, 57);
  assert.equal(details.expectedExecutionCount, 57);
  assert.deepEqual(details.statuses, { expected: 57, unexpected: 0, flaky: 0, skipped: 0, other: 0 });
});

test('FAIL — missing browser project', () => {
  const execs = cleanExecutions().filter((e) => e.project !== 'webkit');
  expectInvalid(makeReport(execs), makeContext(), (r) =>
    r.includes(`missing mandatory execution identity: ${identityKey('webkit', MANDATORY_SPEC_PATH, MANDATORY_SCENARIOS[0])}`),
  );
});

test('FAIL — unexpected extra browser project', () => {
  const execs = cleanExecutions().concat([
    { project: 'msedge', title: MANDATORY_SCENARIOS[0], status: 'expected', results: ['passed'] },
  ]);
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('unexpected execution identity: msedge::'));
});

test('FAIL — missing mandatory scenario in one project', () => {
  const execs = cleanExecutions().filter(
    (e) => !(e.project === 'firefox' && e.title === MANDATORY_SCENARIOS[4]),
  );
  expectInvalid(makeReport(execs), makeContext(), (r) =>
    r.includes('missing mandatory execution identity') && r.includes(MANDATORY_SCENARIOS[4]),
  );
});

test('FAIL — duplicate execution identity (same project + title twice)', () => {
  const execs = cleanExecutions().concat([
    { project: 'chromium', title: MANDATORY_SCENARIOS[0], status: 'expected', results: ['passed'] },
  ]);
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('duplicate execution identity'));
});

test('FAIL — a failed (unexpected) mandatory scenario', () => {
  const execs = cleanExecutions();
  execs[3] = { ...execs[3], status: 'unexpected', results: ['failed'] };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('failed execution'));
});

test('FAIL — a skipped mandatory scenario', () => {
  const execs = cleanExecutions();
  execs[10] = { ...execs[10], status: 'skipped', results: ['skipped'] };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('skipped execution'));
});

test('FAIL — a flaky mandatory scenario (passed only after retry)', () => {
  const execs = cleanExecutions();
  execs[20] = { ...execs[20], status: 'flaky', results: ['failed', 'passed'] };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('flaky execution'));
});

test('FAIL — non-clean expected outcome (needed a retry but terminal expected)', () => {
  // A terminal 'expected' whose results show a retry is NOT a clean certification.
  const execs = cleanExecutions();
  execs[30] = { ...execs[30], status: 'expected', results: ['failed', 'passed'] };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('non-clean expected outcome'));
});

test('FAIL — unknown terminal outcome is rejected', () => {
  const execs = cleanExecutions();
  execs[5] = { ...execs[5], status: 'timedOut', results: ['timedOut'] };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes("unknown outcome 'timedOut'"));
});

test('FAIL — nonzero Playwright exit status', () => {
  expectInvalid(makeReport(cleanExecutions()), makeContext({ processExitCode: 1 }), (r) =>
    r.includes('nonzero Playwright exit status: 1'),
  );
});

test('FAIL — missing Playwright exit status is not trusted', () => {
  expectInvalid(makeReport(cleanExecutions()), makeContext({ processExitCode: undefined }), (r) =>
    r.includes('missing Playwright exit status'),
  );
});

test('FAIL — provenance mismatch (report checkout commit != observed HEAD)', () => {
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({ checkoutCommitSha: 'e'.repeat(40) }),
  });
  expectInvalid(report, makeContext(), (r) => r.includes('report checkout commit'));
});

test('FAIL — missing provenance when committed to the contract', () => {
  const report = makeReport(cleanExecutions(), { provenance: null });
  expectInvalid(report, makeContext(), (r) => r.includes('missing mandatory provenance block'));
});

test('PASS — a clean report with complete, consistent provenance is accepted', () => {
  // (Formerly "provenance not required when no expected commit supplied": under the
  // Q2-R1 contract provenance is ALWAYS mandatory. The passing counterpart is that a
  // report whose provenance is complete AND consistent is accepted.)
  const report = makeReport(cleanExecutions());
  expectValid(report, makeContext());
});

test('FAIL — report that is not an object', () => {
  const res = validateReport(null, makeContext());
  assert.equal(res.ok, false);
  assert.ok(res.reasons.some((r) => r.includes('report is not an object')));
});

test('FAIL — report.suites is not an array', () => {
  const res = validateReport({ suites: {} }, makeContext());
  assert.equal(res.ok, false);
  assert.ok(res.reasons.some((r) => r.includes('report.suites must be an array')));
});

// --- file-level loader: missing / empty / malformed ------------------------

test('loadEvidence — missing file', async () => {
  const res = await loadEvidence(readFile, '/nonexistent/sm-201.json');
  assert.equal(res.ok, false);
  assert.match(res.reason, /missing reporter file/);
});

test('loadEvidence — empty file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sm201-'));
  try {
    const p = join(dir, 'empty.json');
    writeFileSync(p, '   \n  ');
    const res = await loadEvidence(readFile, p);
    assert.equal(res.ok, false);
    assert.match(res.reason, /empty reporter file/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadEvidence — malformed JSON', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sm201-'));
  try {
    const p = join(dir, 'bad.json');
    writeFileSync(p, '{"suites": [');
    const res = await loadEvidence(readFile, p);
    assert.equal(res.ok, false);
    assert.match(res.reason, /malformed JSON/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('loadEvidence — valid JSON round-trips', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sm201-'));
  try {
    const p = join(dir, 'ok.json');
    writeFileSync(p, JSON.stringify(makeReport(cleanExecutions())));
    const res = await loadEvidence(readFile, p);
    assert.equal(res.ok, true);
    assert.equal(res.report.suites.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// --- helper behaviour -------------------------------------------------------

test('flattenExecutions walks nested suites', () => {
  const report = {
    config: { metadata: { provenance: defaultProvenance() } },
    suites: [
      {
        title: 'root',
        specs: [{ title: 'A', file: MANDATORY_SPEC_PATH, line: 1, tests: [{ projectName: 'chromium', status: 'expected', expectedStatus: 'passed', annotations: [], results: [{ status: 'passed' }] }] }],
        suites: [
          {
            title: 'child',
            specs: [{ title: 'B', file: MANDATORY_SPEC_PATH, line: 2, tests: [{ projectName: 'firefox', status: 'expected', expectedStatus: 'passed', annotations: [], results: [{ status: 'passed' }] }] }],
            suites: [],
          },
        ],
      },
    ],
  };
  const flat = flattenExecutions(report);
  assert.equal(flat.length, 2);
  assert.deepEqual(flat.map((e) => e.title).sort(), ['A', 'B']);
});

/* ======================================================================== */
/* ADDITIONAL NEGATIVE CONTROLS (Correction D / E) — §10                  */
/* ======================================================================== */

test('ADD — FAIL: missing specification path (identity cannot be established)', () => {
  const execs = cleanExecutions();
  // Strip the spec file entirely for one execution: no silent fallback allowed.
  execs[0] = { ...execs[0], specPath: '' };
  expectInvalid(makeReport(execs), makeContext(), (r) =>
    r.includes('missing mandatory execution identity') || r.includes('unexpected execution identity'),
  );
});

test('ADD — FAIL: incorrect specification path with matching basename', () => {
  const execs = cleanExecutions();
  // Correct basename, wrong directory — must NOT be accepted by basename matching.
  execs[0] = { ...execs[0], specPath: 'other/dir/sm-201-controlled-ownership.spec.ts' };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('unexpected execution identity'));
});

test('ADD — FAIL: unexpected scenario (inventory exact)', () => {
  const execs = cleanExecutions().concat([
    { project: 'chromium', title: 'an extra scenario', status: 'expected', results: ['passed'] },
  ]);
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('unexpected execution identity'));
});

test('ADD — FAIL: missing scenario (inventory exact)', () => {
  const execs = cleanExecutions().filter((e) => e.title !== MANDATORY_SCENARIOS[0]);
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('missing mandatory execution identity'));
});

test('ADD — FAIL: duplicate execution identity', () => {
  const execs = cleanExecutions().concat([{ ...cleanExecutions()[0] }]);
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('duplicate execution identity'));
});

test('ADD — FAIL: additional browser project', () => {
  const execs = cleanExecutions().concat([
    { project: 'webkit-2', title: MANDATORY_SCENARIOS[0], status: 'expected', results: ['passed'] },
  ]);
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('unexpected execution identity'));
});

test('ADD — FAIL: multiple attempts on a mandatory identity', () => {
  const execs = cleanExecutions();
  execs[0] = { ...execs[0], status: 'flaky', results: ['failed', 'passed'] };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('flaky execution'));
});

test('ADD — FAIL: expected-failure status masquerading as success', () => {
  const execs = cleanExecutions();
  // status 'expected' with expectedStatus 'failed' + a failed result looks "as
  // expected" to Playwright but must NOT certify a passing scenario.
  execs[0] = { ...execs[0], status: 'expected', expectedStatus: 'failed', results: ['failed'] };
  expectInvalid(makeReport(execs), makeContext(), (r) => r.includes('non-clean expected outcome'));
});

test('ADD — FAIL: nonzero process exit status', () => {
  expectInvalid(makeReport(cleanExecutions()), makeContext({ processExitCode: 2 }), (r) =>
    r.includes('nonzero Playwright exit status: 2'),
  );
});

test('ADD — FAIL: missing provenance', () => {
  const report = makeReport(cleanExecutions(), { provenance: null });
  expectInvalid(report, makeContext(), (r) => r.includes('missing mandatory provenance block'));
});

test('ADD — FAIL: incorrect checkout SHA (report vs observed Git HEAD)', () => {
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({ checkoutCommitSha: 'f'.repeat(40) }),
  });
  expectInvalid(report, makeContext(), (r) => r.includes('report checkout commit'));
});

test('ADD — FAIL: incorrect checkout tree (report vs observed Git tree)', () => {
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({ checkoutTreeSha: '0'.repeat(40) }),
  });
  expectInvalid(report, makeContext(), (r) => r.includes('report checkout tree'));
});

test('ADD — FAIL: incorrect synthetic merge parent order', () => {
  // Synthetic PR merge: observed parents [PR_BASE, PR_HEAD]; swap them in the report.
  const ctx = makeContext({
    mode: 'certification',
    observedCheckout: { commitSha: CHECKOUT, treeSha: TREE, parentShas: [PR_BASE, PR_HEAD] },
    expectedWorkflow: {
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      runId: RUN_ID,
      runAttempt: RUN_ATTEMPT,
    },
  });
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutParentShas: [PR_HEAD, PR_BASE], // swapped
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      workflowRunId: RUN_ID,
      workflowRunAttempt: RUN_ATTEMPT,
      environment: { platform: 'linux', architecture: 'x64', hosted: true },
    }),
  });
  expectInvalid(report, ctx, (r) => r.includes('report checkout parents'));
});

test('ADD — FAIL: incorrect PR head or base (report vs event)', () => {
  const ctx = makeContext({
    mode: 'certification',
    observedCheckout: { commitSha: CHECKOUT, treeSha: TREE, parentShas: [PR_BASE, PR_HEAD] },
    expectedWorkflow: {
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      runId: RUN_ID,
      runAttempt: RUN_ATTEMPT,
    },
  });
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutParentShas: [PR_BASE, PR_HEAD],
      prHeadSha: '9'.repeat(40), // wrong head
      prBaseSha: PR_BASE,
      workflowRunId: RUN_ID,
      workflowRunAttempt: RUN_ATTEMPT,
      environment: { platform: 'linux', architecture: 'x64', hosted: true },
    }),
  });
  expectInvalid(report, ctx, (r) => r.includes('report prHeadSha'));
});

test('ADD — FAIL: missing workflow run ID (certification)', () => {
  const ctx = makeContext({
    mode: 'certification',
    observedCheckout: { commitSha: CHECKOUT, treeSha: TREE, parentShas: [PR_BASE, PR_HEAD] },
    expectedWorkflow: {
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      runId: RUN_ID,
      runAttempt: RUN_ATTEMPT,
    },
  });
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutParentShas: [PR_BASE, PR_HEAD],
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      workflowRunId: null,
      workflowRunAttempt: RUN_ATTEMPT,
      environment: { platform: 'linux', architecture: 'x64', hosted: true },
    }),
  });
  expectInvalid(report, ctx, (r) =>
    r.includes('workflowRunId') || r.includes('certification requires a workflow run id'),
  );
});

test('ADD — FAIL: incorrect workflow run attempt', () => {
  const ctx = makeContext({
    mode: 'certification',
    observedCheckout: { commitSha: CHECKOUT, treeSha: TREE, parentShas: [PR_BASE, PR_HEAD] },
    expectedWorkflow: {
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      runId: RUN_ID,
      runAttempt: RUN_ATTEMPT,
    },
  });
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutParentShas: [PR_BASE, PR_HEAD],
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      workflowRunId: RUN_ID,
      workflowRunAttempt: RUN_ATTEMPT + 1,
      environment: { platform: 'linux', architecture: 'x64', hosted: true },
    }),
  });
  expectInvalid(report, ctx, (r) => r.includes('workflowRunAttempt'));
});

test('ADD — FAIL: missing runtime browser-version annotation', () => {
  const execs = cleanExecutions();
  execs[0] = { ...execs[0], browserVersions: [] };
  expectInvalid(makeReport(execs), makeContext(), (r) =>
    r.includes('missing runtime browser-version annotation'),
  );
});

test('ADD — FAIL: duplicate browser-version annotation', () => {
  const execs = cleanExecutions();
  execs[0] = { ...execs[0], browserVersions: ['147.0.7727.15', '147.0.7727.15'] };
  expectInvalid(makeReport(execs), makeContext(), (r) =>
    r.includes('duplicate runtime browser-version annotation'),
  );
});

test('ADD — FAIL: conflicting browser versions within one project', () => {
  const execs = cleanExecutions();
  // Two different versions reported for chromium executions.
  execs[0] = { ...execs[0], browserVersions: ['147.0.7727.15'] };
  execs[1] = { ...execs[1], browserVersions: ['999.0.0'] };
  expectInvalid(makeReport(execs), makeContext(), (r) =>
    r.includes('conflicting runtime browser versions within project chromium'),
  );
});

test('ADD — FAIL: local diagnostic evidence submitted for certification', () => {
  // Report is a local-diagnostic run; asking for certification must fail.
  const ctx = makeContext({
    mode: 'certification',
    observedCheckout: { commitSha: CHECKOUT, treeSha: TREE, parentShas: [] },
    expectedWorkflow: {
      checkoutPolicy: 'local-diagnostic',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: null,
      prBaseSha: null,
      runId: null,
      runAttempt: null,
    },
  });
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({ checkoutPolicy: 'local-diagnostic' }),
  });
  expectInvalid(report, ctx, (r) =>
    r.includes('local diagnostic evidence cannot receive certification status'),
  );
});

test('ADD — PASS: clean synthetic PR-merge certification is accepted', () => {
  const ctx = makeContext({
    mode: 'certification',
    observedCheckout: { commitSha: CHECKOUT, treeSha: TREE, parentShas: [PR_BASE, PR_HEAD] },
    expectedWorkflow: {
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      runId: RUN_ID,
      runAttempt: RUN_ATTEMPT,
    },
  });
  const report = makeReport(cleanExecutions(), {
    provenance: defaultProvenance({
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutParentShas: [PR_BASE, PR_HEAD],
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      workflowRunId: RUN_ID,
      workflowRunAttempt: RUN_ATTEMPT,
      environment: { platform: 'linux', architecture: 'x64', hosted: true },
    }),
  });
  expectValid(report, ctx);
});

test('ADD — FAIL: report-level execution error present', () => {
  const report = makeReport(cleanExecutions());
  report.errors = [{ message: 'worker crashed' }];
  expectInvalid(report, makeContext(), (r) => r.includes('report-level execution error'));
});

/* ======================================================================== */
/* §3.1 Installed Playwright version — certification requires exactly 1.59.1 */
/* ======================================================================== */

/** A clean certified (synthetic PR-merge, hosted) context. */
function certifiedContext(overrides = {}) {
  return makeContext({
    mode: 'certification',
    observedCheckout: { commitSha: CHECKOUT, treeSha: TREE, parentShas: [PR_BASE, PR_HEAD] },
    expectedWorkflow: {
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutCommitSha: CHECKOUT,
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      runId: RUN_ID,
      runAttempt: RUN_ATTEMPT,
    },
    ...overrides,
  });
}

/** A clean certified report whose provenance carries a given playwrightVersion. */
function certifiedReportWithVersion(version) {
  return makeReport(cleanExecutions(), {
    provenance: defaultProvenance({
      checkoutPolicy: 'synthetic-pr-merge',
      checkoutParentShas: [PR_BASE, PR_HEAD],
      prHeadSha: PR_HEAD,
      prBaseSha: PR_BASE,
      workflowRunId: RUN_ID,
      workflowRunAttempt: RUN_ATTEMPT,
      environment: { platform: 'linux', architecture: 'x64', hosted: true },
      playwrightVersion: version,
    }),
  });
}

test('§3.1 — REQUIRED_PLAYWRIGHT_VERSION is exactly 1.59.1', () => {
  assert.equal(REQUIRED_PLAYWRIGHT_VERSION, '1.59.1');
});

test('§3.1 — validateInstalledPlaywrightVersion accepts exactly 1.59.1', () => {
  assert.deepEqual(validateInstalledPlaywrightVersion('1.59.1'), []);
});

test('§3.1 — validateInstalledPlaywrightVersion rejects null/undefined', () => {
  assert.ok(validateInstalledPlaywrightVersion(null).length > 0);
  assert.ok(validateInstalledPlaywrightVersion(undefined).length > 0);
});

test('§3.1 — validateInstalledPlaywrightVersion rejects empty/whitespace', () => {
  assert.ok(validateInstalledPlaywrightVersion('').length > 0);
  assert.ok(validateInstalledPlaywrightVersion('   ').length > 0);
});

test('§3.1 — validateInstalledPlaywrightVersion rejects "unknown"', () => {
  assert.ok(validateInstalledPlaywrightVersion('unknown').length > 0);
});

test('§3.1 — validateInstalledPlaywrightVersion rejects dependency ranges', () => {
  for (const range of ['^1.46.0', '~1.59.1', '>=1.40.0', '1.x', 'latest', '*']) {
    assert.ok(validateInstalledPlaywrightVersion(range).length > 0, `range ${range} must be rejected`);
  }
});

test('§3.1 — validateInstalledPlaywrightVersion rejects a different concrete version', () => {
  assert.ok(validateInstalledPlaywrightVersion('1.49.0').length > 0);
  assert.ok(validateInstalledPlaywrightVersion('1.60.0').length > 0);
});

test('§3.1 — certification FAIL: provenance version "unknown"', () => {
  expectInvalid(certifiedReportWithVersion('unknown'), certifiedContext(), (r) =>
    r.includes('got "unknown"'),
  );
});

test('§3.1 — certification FAIL: provenance version null', () => {
  expectInvalid(certifiedReportWithVersion(null), certifiedContext(), (r) =>
    r.includes('playwrightVersion'),
  );
});

test('§3.1 — certification FAIL: provenance version empty string', () => {
  expectInvalid(certifiedReportWithVersion(''), certifiedContext(), (r) =>
    r.includes('playwrightVersion'),
  );
});

test('§3.1 — certification FAIL: provenance version is a dependency range', () => {
  expectInvalid(certifiedReportWithVersion('^1.46.0'), certifiedContext(), (r) =>
    r.includes('not a range/placeholder'),
  );
});

test('§3.1 — certification FAIL: provenance version is a different concrete version', () => {
  expectInvalid(certifiedReportWithVersion('1.49.0'), certifiedContext(), (r) =>
    r.includes('does not match required'),
  );
});

test('§3.1 — certification FAIL: report version disagrees with independently observed version', () => {
  // Report claims 1.59.1, but the CLI independently observed a different installed version.
  expectInvalid(
    certifiedReportWithVersion('1.59.1'),
    certifiedContext({ observedInstalledPlaywrightVersion: '1.49.0' }),
    (r) => r.includes('disagrees with independently observed installed version'),
  );
});

test('§3.1 — certification PASS: report version agrees with independently observed 1.59.1', () => {
  const report = certifiedReportWithVersion('1.59.1');
  expectValid(report, certifiedContext({ observedInstalledPlaywrightVersion: '1.59.1' }));
});

/* ======================================================================== */
/* §3.2 Checkout integrity — certification requires a clean tracked checkout */
/* ======================================================================== */

test('§3.2 — observeCheckoutIntegrity reports clean tracked/staged and counts untracked', () => {
  const git = (cmd, args) => {
    if (args[0] === 'diff' && args.includes('--cached')) return '';
    if (args[0] === 'diff') return '';
    if (args[0] === 'ls-files') return 'scratch/a.txt\nscratch/b.txt\n';
    return '';
  };
  const integ = observeCheckoutIntegrity({ git });
  assert.equal(integ.trackedClean, true);
  assert.equal(integ.stagedClean, true);
  assert.equal(integ.untracked, 2);
  assert.deepEqual(integ.dirtyPaths, []);
});

test('§3.2 — observeCheckoutIntegrity flags uncommitted tracked modifications', () => {
  const git = (cmd, args) => {
    if (args[0] === 'diff' && args.includes('--cached')) return '';
    if (args[0] === 'diff') return 'packages/core/src/x.ts\n';
    if (args[0] === 'ls-files') return '';
    return '';
  };
  const integ = observeCheckoutIntegrity({ git });
  assert.equal(integ.trackedClean, false);
  assert.deepEqual(integ.dirtyPaths, ['packages/core/src/x.ts']);
});

test('§3.2 — observeCheckoutIntegrity flags staged modifications', () => {
  const git = (cmd, args) => {
    if (args[0] === 'diff' && args.includes('--cached')) return 'scripts/sm-201/x.mjs\n';
    if (args[0] === 'diff') return '';
    if (args[0] === 'ls-files') return '';
    return '';
  };
  const integ = observeCheckoutIntegrity({ git });
  assert.equal(integ.stagedClean, false);
});

test('§3.2 — certification FAIL: uncommitted tracked changes present (dirty checkout)', () => {
  expectInvalid(
    certifiedReportWithVersion('1.59.1'),
    certifiedContext({
      observedInstalledPlaywrightVersion: '1.59.1',
      observedCheckoutIntegrity: { trackedClean: false, stagedClean: true, untracked: 0, dirtyPaths: ['a.ts'] },
    }),
    (r) => r.includes('clean tracked checkout'),
  );
});

test('§3.2 — certification FAIL: staged modifications present', () => {
  expectInvalid(
    certifiedReportWithVersion('1.59.1'),
    certifiedContext({
      observedInstalledPlaywrightVersion: '1.59.1',
      observedCheckoutIntegrity: { trackedClean: true, stagedClean: false, untracked: 0, dirtyPaths: [] },
    }),
    (r) => r.includes('no staged modifications'),
  );
});

test('§3.2 — certification PASS: clean tracked and staged checkout', () => {
  expectValid(
    certifiedReportWithVersion('1.59.1'),
    certifiedContext({
      observedInstalledPlaywrightVersion: '1.59.1',
      observedCheckoutIntegrity: { trackedClean: true, stagedClean: true, untracked: 3, dirtyPaths: [] },
    }),
  );
});

/* ======================================================================== */
/* CLI expected-workflow derivation                                         */
/* ======================================================================== */

test('CLI — deriveExpectedWorkflow detects synthetic PR merge from event payload', () => {
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_RUN_ID: RUN_ID,
    GITHUB_RUN_ATTEMPT: '3',
    GITHUB_SHA: CHECKOUT,
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_REF: 'refs/pull/227/merge',
    GITHUB_REPOSITORY: TRUSTED_REPOSITORY,
  };
  const event = {
    repository: { full_name: TRUSTED_REPOSITORY },
    pull_request: { head: { sha: PR_HEAD }, base: { sha: PR_BASE } },
  };
  const wf = deriveExpectedWorkflow(env, event);
  assert.equal(wf.checkoutPolicy, 'synthetic-pr-merge');
  assert.equal(wf.checkoutCommitSha, CHECKOUT);
  assert.equal(wf.prHeadSha, PR_HEAD);
  assert.equal(wf.prBaseSha, PR_BASE);
  assert.equal(wf.runId, RUN_ID);
  assert.equal(wf.runAttempt, 3);
  assert.equal(wf.hosted, true);
});

test('CLI — deriveExpectedWorkflow detects main-commit when no PR payload', () => {
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_RUN_ID: RUN_ID,
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_SHA: CHECKOUT,
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: TRUSTED_MAIN_REF,
    GITHUB_REPOSITORY: TRUSTED_REPOSITORY,
  };
  const event = { ref: TRUSTED_MAIN_REF, after: CHECKOUT, repository: { full_name: TRUSTED_REPOSITORY } };
  const wf = deriveExpectedWorkflow(env, event);
  assert.equal(wf.checkoutPolicy, 'main-commit');
  assert.equal(wf.prHeadSha, null);
  assert.equal(wf.prBaseSha, null);
});

test('CLI — deriveExpectedWorkflow is local-diagnostic without CI env', () => {
  const wf = deriveExpectedWorkflow({}, {});
  assert.equal(wf.checkoutPolicy, 'local-diagnostic');
  assert.equal(wf.runId, null);
  assert.equal(wf.hosted, false);
});

/* ======================================================================== */
/* SM-201 main-branch merge-commit provenance classification (regression)  */
/*                                                                          */
/* A GitHub "Merge pull request" pushes a TWO-PARENT merge commit to main.  */
/* The old classifier treated ANY 2-parent checkout as synthetic-pr-merge,  */
/* so a main-push run failed certification ("synthetic-pr-merge !=           */
/* main-commit") even though all 57 executions passed. These tests use REAL */
/* temporary Git repositories (not synthesized SHAs) and drive the SAME    */
/* production classification the Playwright config and CLI validator use.  */
/* ======================================================================== */

/** Run git in a throwaway repo. */
function makeGitRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'sm201-git-'));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'sm201@example.invalid');
  git('config', 'user.name', 'SM-201 test');
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(repo, 'f.txt'), 'base\n');
  git('add', '.');
  git('commit', '-qm', 'base');
  return { repo, git, cleanup: () => rmSync(repo, { recursive: true, force: true }) };
}

/** A single-parent main commit (no merge). */
function singleParentMain() {
  const g = makeGitRepo();
  writeFileSync(join(g.repo, 'f.txt'), 'linear change\n');
  g.git('commit', '-qam', 'linear change');
  return { ...g, commit: g.git('rev-parse', 'HEAD') };
}

/** A real 2-parent merge commit on main, mirroring the "Merge pull request" button. */
function mergeCommitOnMain() {
  const g = makeGitRepo();
  const base = g.git('rev-parse', 'HEAD');
  g.git('checkout', '-qb', 'feature');
  writeFileSync(join(g.repo, 'f.txt'), 'PR change\n');
  g.git('commit', '-qam', 'PR change');
  const head = g.git('rev-parse', 'HEAD');
  g.git('checkout', '-q', 'main');
  g.git('merge', '-q', '--no-ff', 'feature', '-m', 'Merge pull request #999 from test/feature');
  const merge = g.git('rev-parse', 'HEAD');
  return { ...g, base, head, commit: merge };
}

/** A real 2-parent synthetic PR-merge checkout (`refs/pull/N/merge`): parents [base, head]. */
function syntheticPrMerge() {
  const g = makeGitRepo();
  const base = g.git('rev-parse', 'HEAD');
  g.git('checkout', '-qb', 'feature');
  writeFileSync(join(g.repo, 'f.txt'), 'PR change\n');
  g.git('commit', '-qam', 'PR change');
  const head = g.git('rev-parse', 'HEAD');
  g.git('checkout', '-q', '-b', 'pr-merge', base);
  g.git('merge', '-q', '--no-ff', 'feature', '-m', 'synthetic merge');
  const merge = g.git('rev-parse', 'HEAD');
  return { ...g, base, head, commit: merge };
}

/** GitHub Actions env as supplied on a push to main for `commit`. */
function pushMainEnv(commit, overrides = {}) {
  return {
    GITHUB_ACTIONS: 'true',
    GITHUB_RUN_ID: RUN_ID,
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_SHA: commit,
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: TRUSTED_MAIN_REF,
    GITHUB_REPOSITORY: TRUSTED_REPOSITORY,
    ...overrides,
  };
}

/** GitHub push event payload for a push to main. */
function pushMainEvent(commit, overrides = {}) {
  return {
    ref: TRUSTED_MAIN_REF,
    after: commit,
    repository: { full_name: TRUSTED_REPOSITORY },
    ...overrides,
  };
}

/** GitHub Actions env + event for a pull_request synthetic merge checkout. */
function prEventEnv(merge, head, base, overrides = {}) {
  return {
    env: {
      GITHUB_ACTIONS: 'true',
      GITHUB_RUN_ID: RUN_ID,
      GITHUB_RUN_ATTEMPT: '2',
      GITHUB_SHA: merge,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_REF: 'refs/pull/999/merge',
      GITHUB_REPOSITORY: TRUSTED_REPOSITORY,
    },
    event: {
      repository: { full_name: TRUSTED_REPOSITORY },
      pull_request: { head: { sha: head }, base: { sha: base } },
    },
    ...overrides,
  };
}

/**
 * Build the full ValidationContext exactly as the CLI does, from a real checkout
 * observation and a derived workflow expectation.
 */
function cliContext({ checkout, env, event, mode = 'certification' }) {
  const wf = deriveExpectedWorkflow(env, event);
  return {
    wf,
    ctx: {
      mode,
      processExitCode: 0,
      observedCheckout: checkout,
      observedInstalledPlaywrightVersion: '1.59.1',
      observedCheckoutIntegrity: { trackedClean: true, stagedClean: true, untracked: 0, dirtyPaths: [] },
      expectedWorkflow: {
        checkoutPolicy: wf.checkoutPolicy,
        checkoutCommitSha: wf.checkoutCommitSha ?? checkout.commitSha,
        prHeadSha: wf.prHeadSha,
        prBaseSha: wf.prBaseSha,
        runId: wf.runId,
        runAttempt: wf.runAttempt,
      },
    },
  };
}

/** A clean certified report whose provenance matches an observed checkout. */
function reportForCheckout(checkout, { policy, prHeadSha = null, prBaseSha = null }) {
  return makeReport(cleanExecutions(), {
    provenance: defaultProvenance({
      checkoutPolicy: policy,
      checkoutCommitSha: checkout.commitSha,
      checkoutTreeSha: checkout.treeSha,
      checkoutParentShas: checkout.parentShas,
      prHeadSha,
      prBaseSha,
      workflowRunId: RUN_ID,
      workflowRunAttempt: policy === 'synthetic-pr-merge' ? 2 : 1,
      nodeVersion: 'v20.20.2',
      environment: { platform: 'linux', architecture: 'x64', hosted: true },
    }),
  });
}

test('SM-201 PROVENANCE — PASS: single-parent push to main is classified main-commit and certifies', () => {
  const g = singleParentMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });
    assert.equal(checkout.parentShas.length, 1);
    const env = pushMainEnv(g.commit);
    const event = pushMainEvent(g.commit);
    const { wf, ctx } = cliContext({ checkout, env, event });
    assert.equal(wf.checkoutPolicy, 'main-commit');
    // The report-side classifier (Playwright config) agrees with the CLI expectation.
    assert.equal(
      inferCheckoutPolicy(checkout, {
        hosted: true,
        eventName: env.GITHUB_EVENT_NAME,
        ref: env.GITHUB_REF,
        repository: env.GITHUB_REPOSITORY,
        headSha: env.GITHUB_SHA,
        event,
      }),
      'main-commit',
    );
    const report = reportForCheckout(checkout, { policy: 'main-commit' });
    expectValid(report, ctx);
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — PASS: two-parent merge commit pushed to main is main-commit and certifies', () => {
  const g = mergeCommitOnMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });
    assert.equal(checkout.parentShas.length, 2, 'fixture must be a real 2-parent merge commit');
    assert.deepEqual(checkout.parentShas, [g.base, g.head]);
    const env = pushMainEnv(g.commit);
    const event = pushMainEvent(g.commit);
    const { wf, ctx } = cliContext({ checkout, env, event });
    // The regression: a PR merge commit on main is the main commit, NOT synthetic-pr-merge.
    assert.equal(wf.checkoutPolicy, 'main-commit');
    assert.equal(wf.prHeadSha, null);
    assert.equal(wf.prBaseSha, null);
    assert.equal(
      inferCheckoutPolicy(checkout, {
        hosted: true,
        eventName: env.GITHUB_EVENT_NAME,
        ref: env.GITHUB_REF,
        repository: env.GITHUB_REPOSITORY,
        headSha: env.GITHUB_SHA,
        event,
      }),
      'main-commit',
    );
    const report = reportForCheckout(checkout, { policy: 'main-commit' });
    expectValid(report, ctx);
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — PASS: valid synthetic PR merge checkout certifies as synthetic-pr-merge', () => {
  const g = syntheticPrMerge();
  try {
    const checkout = observeCheckout({ cwd: g.repo });
    assert.equal(checkout.parentShas.length, 2);
    const { env, event } = prEventEnv(g.commit, g.head, g.base);
    const { wf, ctx } = cliContext({ checkout, env, event });
    assert.equal(wf.checkoutPolicy, 'synthetic-pr-merge');
    assert.equal(wf.prHeadSha, g.head);
    assert.equal(wf.prBaseSha, g.base);
    assert.equal(
      inferCheckoutPolicy(checkout, {
        hosted: true,
        eventName: env.GITHUB_EVENT_NAME,
        ref: env.GITHUB_REF,
        repository: env.GITHUB_REPOSITORY,
        headSha: env.GITHUB_SHA,
        event,
      }),
      'synthetic-pr-merge',
    );
    const report = reportForCheckout(checkout, {
      policy: 'synthetic-pr-merge',
      prHeadSha: g.head,
      prBaseSha: g.base,
    });
    expectValid(report, ctx);
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — REJECT: synthetic PR merge checkout mislabeled as main push', () => {
  // A pull_request synthetic merge (parents [base, head]) cannot be certified as a
  // main push: the push payload has no PR parents, and a PR merge must be a real
  // 2-parent commit on main — a synthetic refs/pull/N/merge is not the pushed SHA.
  const g = syntheticPrMerge();
  try {
    const checkout = observeCheckout({ cwd: g.repo });

    // (a) A pull_request-labelled event whose checkout commit is NOT a merge of the
    //     event's PR [base, head] — here a push ref — must fail closed as invalid.
    const wrongRefForPr = classifyCheckoutFromEventContext({
      hosted: true,
      eventName: 'pull_request',
      ref: TRUSTED_MAIN_REF, // not refs/pull/N/merge
      repository: TRUSTED_REPOSITORY,
      headSha: g.commit,
      event: {
        repository: { full_name: TRUSTED_REPOSITORY },
        pull_request: { head: { sha: g.head }, base: { sha: g.base } },
      },
    });
    assert.equal(wrongRefForPr.policy, 'invalid');

    // (b) A push event carrying a pull_request payload is ambiguous → invalid.
    const ambiguous = classifyCheckoutFromEventContext({
      hosted: true,
      eventName: 'push',
      ref: TRUSTED_MAIN_REF,
      repository: TRUSTED_REPOSITORY,
      headSha: g.commit,
      event: {
        ...pushMainEvent(g.commit),
        pull_request: { head: { sha: g.head }, base: { sha: g.base } },
      },
    });
    assert.equal(ambiguous.policy, 'invalid');

    // (c) Report-side classifier: synthetic merge parents under a main-push event
    //     label is NOT accepted as synthetic-pr-merge (it returns main-commit, and
    //     the validator then rejects the synthetic-pr-merge report).
    assert.equal(
      inferCheckoutPolicy(checkout, {
        hosted: true,
        eventName: 'push',
        ref: TRUSTED_MAIN_REF,
        repository: TRUSTED_REPOSITORY,
        headSha: g.commit,
        event: pushMainEvent(g.commit),
      }),
      'main-commit',
    );

    // (d) End-to-end validator: the report says synthetic-pr-merge, but the CLI's
    //     verified push-to-main expectation is main-commit — must reject.
    const mainEnv = pushMainEnv(g.commit);
    const { wf, ctx } = cliContext({ checkout, env: mainEnv, event: pushMainEvent(g.commit) });
    assert.equal(wf.checkoutPolicy, 'main-commit');
    const report = reportForCheckout(checkout, {
      policy: 'synthetic-pr-merge',
      prHeadSha: g.head,
      prBaseSha: g.base,
    });
    expectInvalid(report, ctx, (r) =>
      r.includes('provenance checkoutPolicy "synthetic-pr-merge" != expected "main-commit"'),
    );
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — REJECT: main push whose HEAD SHA mismatches the event SHA', () => {
  const g = mergeCommitOnMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });
    const other = 'e'.repeat(40); // not the observed HEAD
    const env = pushMainEnv(other);
    const event = pushMainEvent(other);
    const wf = deriveExpectedWorkflow(env, event);
    // Event context itself is consistent (push main after=GITHUB_SHA=other), so the
    // workflow expectation stays main-commit — but the observed HEAD differs, so the
    // checkout relationship must be rejected.
    assert.equal(wf.checkoutPolicy, 'main-commit');
    const { ctx } = cliContext({ checkout, env, event });
    const report = reportForCheckout(checkout, { policy: 'main-commit' });
    expectInvalid(report, ctx, (r) => r.includes('observed Git HEAD') && r.includes('expected workflow checkout'));
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — REJECT: main push with incorrect repository / ref evidence', () => {
  const g = mergeCommitOnMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });

    // Wrong repository.
    const wrongRepo = pushMainEnv(g.commit, { GITHUB_REPOSITORY: 'attacker/fork' });
    const wrongRepoEvent = pushMainEvent(g.commit, { repository: { full_name: 'attacker/fork' } });
    assert.equal(deriveExpectedWorkflow(wrongRepo, wrongRepoEvent).checkoutPolicy, 'invalid');

    // Wrong ref in GITHUB_REF (a branch that is not main).
    const wrongRef = pushMainEnv(g.commit, { GITHUB_REF: 'refs/heads/feature' });
    assert.equal(deriveExpectedWorkflow(wrongRef, pushMainEvent(g.commit)).checkoutPolicy, 'invalid');

    // Wrong ref in the event payload (event says feature, env says main).
    const wrongEventRef = pushMainEvent(g.commit, { ref: 'refs/heads/feature' });
    assert.equal(deriveExpectedWorkflow(pushMainEnv(g.commit), wrongEventRef).checkoutPolicy, 'invalid');

    // Event repository disagrees with GITHUB_REPOSITORY.
    const mismatchEventRepo = pushMainEvent(g.commit, { repository: { full_name: 'someone/else' } });
    assert.equal(deriveExpectedWorkflow(pushMainEnv(g.commit), mismatchEventRepo).checkoutPolicy, 'invalid');

    // And the report-side classifier fails closed too (must not yield a hosted policy).
    assert.equal(
      inferCheckoutPolicy(checkout, {
        hosted: true,
        eventName: 'push',
        ref: 'refs/heads/feature',
        repository: TRUSTED_REPOSITORY,
        headSha: g.commit,
        event: pushMainEvent(g.commit),
      }),
      'invalid',
    );
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — REJECT: invalid or unsupported checkout provenance', () => {
  const g = mergeCommitOnMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });

    // Unsupported event type (workflow_dispatch) must not be silently trusted.
    const dispatchEnv = pushMainEnv(g.commit, { GITHUB_EVENT_NAME: 'workflow_dispatch' });
    assert.equal(deriveExpectedWorkflow(dispatchEnv, pushMainEvent(g.commit)).checkoutPolicy, 'invalid');

    // Missing GITHUB_EVENT_NAME / GITHUB_REPOSITORY / malformed SHA all fail closed.
    assert.equal(deriveExpectedWorkflow(pushMainEnv(g.commit, { GITHUB_EVENT_NAME: '' }), pushMainEvent(g.commit)).checkoutPolicy, 'invalid');
    assert.equal(deriveExpectedWorkflow(pushMainEnv(g.commit, { GITHUB_REPOSITORY: '' }), pushMainEvent(g.commit)).checkoutPolicy, 'invalid');
    assert.equal(deriveExpectedWorkflow(pushMainEnv('not-a-sha'), pushMainEvent('not-a-sha')).checkoutPolicy, 'invalid');

    // A push event with an incomplete payload (no after) is invalid.
    assert.equal(deriveExpectedWorkflow(pushMainEnv(g.commit), { ref: TRUSTED_MAIN_REF }).checkoutPolicy, 'invalid');

    // A report that claims an unsupported checkoutPolicy is structurally invalid.
    const env = pushMainEnv(g.commit);
    const event = pushMainEvent(g.commit);
    const { ctx } = cliContext({ checkout, env, event });
    const badReport = reportForCheckout(checkout, { policy: 'main-commit' });
    badReport.config.metadata.provenance.checkoutPolicy = 'invalid';
    expectInvalid(badReport, ctx, (r) => r.includes('invalid provenance checkoutPolicy'));

    // A report that claims synthetic-pr-merge for a 0-parent non-merge checkout is
    // rejected on relationship; the observed single-parent merge main stays consistent.
    const report = makeReport(cleanExecutions(), {
      provenance: defaultProvenance({
        checkoutPolicy: 'synthetic-pr-merge',
        checkoutCommitSha: checkout.commitSha,
        checkoutTreeSha: checkout.treeSha,
        checkoutParentShas: checkout.parentShas,
        prHeadSha: PR_HEAD,
        prBaseSha: PR_BASE,
        workflowRunId: RUN_ID,
        workflowRunAttempt: 1,
        environment: { platform: 'linux', architecture: 'x64', hosted: true },
      }),
    });
    expectInvalid(report, ctx, (r) => r.includes('provenance checkoutPolicy'));
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — REJECT: untrusted local-diagnostic submitted as hosted certification', () => {
  const g = mergeCommitOnMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });
    // No hosted CI env at all -> local-diagnostic expectation.
    const localWf = deriveExpectedWorkflow({}, {});
    assert.equal(localWf.checkoutPolicy, 'local-diagnostic');
    assert.equal(localWf.hosted, false);
    const ctx = {
      mode: 'certification',
      processExitCode: 0,
      observedCheckout: checkout,
      observedInstalledPlaywrightVersion: '1.59.1',
      observedCheckoutIntegrity: { trackedClean: true, stagedClean: true, untracked: 0, dirtyPaths: [] },
      expectedWorkflow: {
        checkoutPolicy: localWf.checkoutPolicy,
        checkoutCommitSha: checkout.commitSha,
        prHeadSha: null,
        prBaseSha: null,
        runId: null,
        runAttempt: null,
      },
    };
    const report = makeReport(cleanExecutions(), {
      provenance: defaultProvenance({
        checkoutPolicy: 'local-diagnostic',
        checkoutCommitSha: checkout.commitSha,
        checkoutTreeSha: checkout.treeSha,
        checkoutParentShas: checkout.parentShas,
      }),
    });
    expectInvalid(report, ctx, (r) =>
      r.includes('local diagnostic evidence cannot receive certification status'),
    );
  } finally {
    g.cleanup();
  }
});

/* ======================================================================== */
/* TL-SM201-CI-PR228-FINAL-002 — missing mandatory hosted metadata        */
/*                                                                          */
/* Review found two metadata gaps that a hosted environment variable must  */
/* NOT be able to paper over:                                               */
/*   1. Missing GITHUB_REF was accepted as main-commit.                      */
/*   2. Missing event.repository (payload repository identity) was accepted  */
/*      as main-commit because GITHUB_REPOSITORY alone was trusted.          */
/* Both are now REQUIRED hosted-provenance fields and must fail closed:      */
/* checkoutPolicy=invalid and certification fails with an actionable reason. */
/* Each test removes exactly ONE field and leaves all other event/checkout  */
/* information valid, against a real two-parent merge checkout on main.      */
/* ======================================================================== */

test('SM-201 PROVENANCE — REJECT: missing GITHUB_REF fails closed (certification)', () => {
  const g = mergeCommitOnMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });
    assert.equal(checkout.parentShas.length, 2, 'fixture must be a real 2-parent merge commit');

    // Everything valid EXCEPT GITHUB_REF (removed). event.ref/after and
    // GITHUB_REPOSITORY/GITHUB_EVENT_NAME/GITHUB_SHA are all valid and consistent.
    const env = pushMainEnv(g.commit);
    delete env.GITHUB_REF;
    const event = pushMainEvent(g.commit);

    // (a) Shared classifier: missing GITHUB_REF -> invalid (a valid event.ref may
    //     not silently substitute for the required GITHUB_REF).
    const cls = classifyCheckoutFromEventContext({
      hosted: true,
      eventName: env.GITHUB_EVENT_NAME,
      ref: null,
      repository: env.GITHUB_REPOSITORY,
      headSha: env.GITHUB_SHA,
      event,
    });
    assert.equal(cls.policy, 'invalid');
    assert.ok(cls.reasons.some((r) => r.includes('missing GITHUB_REF')), JSON.stringify(cls.reasons));

    // (b) CLI expectation derivation: invalid with actionable reasons.
    const wf = deriveExpectedWorkflow(env, event);
    assert.equal(wf.checkoutPolicy, 'invalid');
    assert.ok(wf.invalidReasons.some((r) => r.includes('missing GITHUB_REF')));

    // (c) Report-side classifier (Playwright config): invalid.
    assert.equal(
      inferCheckoutPolicy(checkout, {
        hosted: true,
        eventName: env.GITHUB_EVENT_NAME,
        ref: null,
        repository: env.GITHUB_REPOSITORY,
        headSha: env.GITHUB_SHA,
        event,
      }),
      'invalid',
    );

    // (d) Full validator: the CLI derives the expectation from the SAME env/event
    //     (checkoutPolicy 'invalid'), so a report claiming main-commit (what the old
    //     classifier produced) is rejected. (cliContext wires expectedWorkflow from
    //     deriveExpectedWorkflow — it does not hand-build a 'main-commit' expectation.)
    const { ctx } = cliContext({ checkout, env, event });
    assert.equal(ctx.expectedWorkflow.checkoutPolicy, 'invalid');
    const report = reportForCheckout(checkout, { policy: 'main-commit' });
    expectInvalid(report, ctx, (r) => r.includes('provenance checkoutPolicy'));
  } finally {
    g.cleanup();
  }
});

test('SM-201 PROVENANCE — REJECT: missing event.repository fails closed (certification)', () => {
  const g = mergeCommitOnMain();
  try {
    const checkout = observeCheckout({ cwd: g.repo });
    assert.equal(checkout.parentShas.length, 2, 'fixture must be a real 2-parent merge commit');

    // Everything valid EXCEPT the payload's repository identity: event.repository
    // is absent (and no other repository field is available in the payload).
    // GITHUB_REPOSITORY is still the valid trusted repository value.
    const env = pushMainEnv(g.commit);
    const event = { ref: TRUSTED_MAIN_REF, after: g.commit }; // NO repository field

    // (a) Shared classifier: absent event.repository -> invalid. A valid
    //     GITHUB_REPOSITORY env var must NOT substitute for the event's own
    //     repository identity.
    const cls = classifyCheckoutFromEventContext({
      hosted: true,
      eventName: env.GITHUB_EVENT_NAME,
      ref: env.GITHUB_REF,
      repository: env.GITHUB_REPOSITORY,
      headSha: env.GITHUB_SHA,
      event,
    });
    assert.equal(cls.policy, 'invalid');
    assert.ok(
      cls.reasons.some((r) => r.includes('event payload is missing repository.full_name')),
      JSON.stringify(cls.reasons),
    );

    // (b) CLI expectation derivation: invalid with actionable reasons.
    const wf = deriveExpectedWorkflow(env, event);
    assert.equal(wf.checkoutPolicy, 'invalid');
    assert.ok(wf.invalidReasons.some((r) => r.includes('missing repository.full_name')));

    // (c) Report-side classifier (Playwright config): invalid.
    assert.equal(
      inferCheckoutPolicy(checkout, {
        hosted: true,
        eventName: env.GITHUB_EVENT_NAME,
        ref: env.GITHUB_REF,
        repository: env.GITHUB_REPOSITORY,
        headSha: env.GITHUB_SHA,
        event,
      }),
      'invalid',
    );

    // (d) Full validator: the CLI derives the expectation from the SAME env/event
    //     (checkoutPolicy 'invalid'), so a report claiming main-commit (what the old
    //     classifier produced) is rejected.
    const { ctx } = cliContext({ checkout, env, event });
    assert.equal(ctx.expectedWorkflow.checkoutPolicy, 'invalid');
    const report = reportForCheckout(checkout, { policy: 'main-commit' });
    expectInvalid(report, ctx, (r) => r.includes('provenance checkoutPolicy'));
  } finally {
    g.cleanup();
  }
});
