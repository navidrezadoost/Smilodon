// SM-201 R1 Q2 Correction C — fail-closed regression tests for the qualification
// evidence validator (scripts/sm-201/qualification-evidence.mjs).
//
// The validator is the last line of defence between a Playwright run and a
// qualification claim. These tests pin every rejection path so the validator can
// never manufacture success:
//   - a fully clean 57/57 three-engine matrix is accepted
//   - missing / empty / malformed report     -> rejected
//   - missing browser project                -> rejected
//   - missing mandatory scenario             -> rejected
//   - duplicate execution identity           -> rejected
//   - failed / skipped / flaky outcome       -> rejected
//   - non-clean 'expected' (needed a retry)  -> rejected
//   - nonzero Playwright exit status         -> rejected
//   - missing / mismatched provenance        -> rejected
//
// It also pins the flattening + status summary helpers used by the CLI.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import {
  MANDATORY_SCENARIOS,
  MANDATORY_PROJECTS,
  flattenExecutions,
  validateReport,
  loadEvidence,
} from '../sm-201/qualification-evidence.mjs';

const COMMIT = 'a'.repeat(40);

/** Build a Playwright JSON report from a list of execution descriptors. */
function makeReport(executions, { commit = COMMIT } = {}) {
  // Group executions into a single suite with one spec per execution so that the
  // structure mirrors real Playwright output closely enough for flattenExecutions.
  const specs = executions.map((ex, i) => ({
    title: ex.title,
    line: i + 1,
    tests: [
      {
        projectName: ex.project,
        status: ex.status ?? 'expected',
        results: (ex.results ?? ['passed']).map((s) => ({ status: s })),
      },
    ],
  }));
  return {
    config: commit == null ? {} : { metadata: { commit } },
    suites: [{ title: 'sm-201', specs, suites: [] }],
  };
}

/** The baseline clean matrix: all 3 projects × all 19 scenarios, first-attempt pass. */
function cleanExecutions() {
  const out = [];
  for (const project of MANDATORY_PROJECTS) {
    for (const title of MANDATORY_SCENARIOS) {
      out.push({ project, title, status: 'expected', results: ['passed'] });
    }
  }
  return out;
}

function expectValid(report, opts = {}) {
  const res = validateReport(report, {
    exitCode: 0,
    expectedCommit: COMMIT,
    reportCommit: report?.config?.metadata?.commit ?? null,
    ...opts,
  });
  assert.equal(res.ok, true, `expected valid but got reasons: ${JSON.stringify(res.reasons)}`);
  return res;
}

function expectInvalid(report, opts = {}, reasonMatcher) {
  const res = validateReport(report, {
    exitCode: 0,
    expectedCommit: COMMIT,
    reportCommit: report?.config?.metadata?.commit ?? null,
    ...opts,
  });
  assert.equal(res.ok, false, 'expected invalid but validator accepted the report');
  if (reasonMatcher) {
    assert.ok(
      res.reasons.some(reasonMatcher),
      `no reason matched; got: ${JSON.stringify(res.reasons)}`,
    );
  }
  return res;
}

test('mandatory constants are 19 scenarios × 3 projects = 57 executions', () => {
  assert.equal(MANDATORY_SCENARIOS.length, 19);
  assert.equal(MANDATORY_PROJECTS.length, 3);
  assert.equal(MANDATORY_SCENARIOS.length * MANDATORY_PROJECTS.length, 57);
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
  expectInvalid(makeReport(execs), {}, (r) => r.includes('missing browser project: webkit'));
});

test('FAIL — unexpected extra browser project', () => {
  const execs = cleanExecutions().concat([
    { project: 'msedge', title: MANDATORY_SCENARIOS[0], status: 'expected', results: ['passed'] },
  ]);
  expectInvalid(makeReport(execs), {}, (r) => r.includes('unexpected browser project present: msedge'));
});

test('FAIL — missing mandatory scenario in one project', () => {
  const execs = cleanExecutions().filter(
    (e) => !(e.project === 'firefox' && e.title === MANDATORY_SCENARIOS[4]),
  );
  expectInvalid(makeReport(execs), {}, (r) =>
    r.includes('[firefox] missing mandatory scenario') && r.includes(MANDATORY_SCENARIOS[4]),
  );
});

test('FAIL — duplicate execution identity (same project + title twice)', () => {
  const execs = cleanExecutions().concat([
    { project: 'chromium', title: MANDATORY_SCENARIOS[0], status: 'expected', results: ['passed'] },
  ]);
  expectInvalid(makeReport(execs), {}, (r) => r.includes('duplicate execution identity'));
});

test('FAIL — a failed (unexpected) mandatory scenario', () => {
  const execs = cleanExecutions();
  execs[3] = { ...execs[3], status: 'unexpected', results: ['failed'] };
  expectInvalid(makeReport(execs), {}, (r) => r.includes('failed mandatory scenario'));
});

test('FAIL — a skipped mandatory scenario', () => {
  const execs = cleanExecutions();
  execs[10] = { ...execs[10], status: 'skipped', results: ['skipped'] };
  expectInvalid(makeReport(execs), {}, (r) => r.includes('skipped mandatory scenario'));
});

test('FAIL — a flaky mandatory scenario (passed only after retry)', () => {
  const execs = cleanExecutions();
  execs[20] = { ...execs[20], status: 'flaky', results: ['failed', 'passed'] };
  expectInvalid(makeReport(execs), {}, (r) => r.includes('flaky mandatory scenario'));
});

test('FAIL — non-clean expected outcome (needed a retry but terminal expected)', () => {
  // A terminal 'expected' whose results show a retry is NOT a clean certification.
  const execs = cleanExecutions();
  execs[30] = { ...execs[30], status: 'expected', results: ['failed', 'passed'] };
  expectInvalid(makeReport(execs), {}, (r) => r.includes('non-clean expected outcome'));
});

test('FAIL — unknown terminal outcome is rejected', () => {
  const execs = cleanExecutions();
  execs[5] = { ...execs[5], status: 'timedOut', results: ['timedOut'] };
  expectInvalid(makeReport(execs), {}, (r) => r.includes("unknown outcome 'timedOut'"));
});

test('FAIL — nonzero Playwright exit status', () => {
  expectInvalid(makeReport(cleanExecutions()), { exitCode: 1 }, (r) =>
    r.includes('nonzero Playwright exit status: 1'),
  );
});

test('FAIL — missing Playwright exit status is not trusted', () => {
  expectInvalid(makeReport(cleanExecutions()), { exitCode: undefined }, (r) =>
    r.includes('missing Playwright exit status'),
  );
});

test('FAIL — provenance mismatch (report commit != expected commit)', () => {
  const report = makeReport(cleanExecutions(), { commit: 'b'.repeat(40) });
  expectInvalid(report, {}, (r) => r.includes('mismatched candidate provenance'));
});

test('FAIL — missing provenance when a commit is expected', () => {
  const report = makeReport(cleanExecutions(), { commit: null });
  expectInvalid(report, {}, (r) => r.includes('missing candidate provenance'));
});

test('PASS — provenance not required when no expected commit supplied', () => {
  const report = makeReport(cleanExecutions(), { commit: null });
  expectValid(report, { expectedCommit: null });
});

test('FAIL — report that is not an object', () => {
  const res = validateReport(null, { exitCode: 0 });
  assert.equal(res.ok, false);
  assert.ok(res.reasons.some((r) => r.includes('report is not an object')));
});

test('FAIL — report.suites is not an array', () => {
  const res = validateReport({ suites: {} }, { exitCode: 0, expectedCommit: null });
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
    suites: [
      {
        title: 'root',
        specs: [{ title: 'A', line: 1, tests: [{ projectName: 'chromium', status: 'expected', results: [{ status: 'passed' }] }] }],
        suites: [
          {
            title: 'child',
            specs: [{ title: 'B', line: 2, tests: [{ projectName: 'firefox', status: 'expected', results: [{ status: 'passed' }] }] }],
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
