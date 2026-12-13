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
} from '../sm-201/qualification-evidence.mjs';
import { deriveExpectedWorkflow } from '../sm-201/validate-qualification-evidence.mjs';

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
/* CLI expected-workflow derivation                                         */
/* ======================================================================== */

test('CLI — deriveExpectedWorkflow detects synthetic PR merge from event payload', () => {
  const env = {
    GITHUB_ACTIONS: 'true',
    GITHUB_RUN_ID: RUN_ID,
    GITHUB_RUN_ATTEMPT: '3',
    GITHUB_SHA: CHECKOUT,
  };
  const event = { pull_request: { head: { sha: PR_HEAD }, base: { sha: PR_BASE } } };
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
  const env = { GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: RUN_ID, GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: CHECKOUT };
  const wf = deriveExpectedWorkflow(env, {});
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
