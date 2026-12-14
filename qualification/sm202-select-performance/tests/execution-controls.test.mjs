/**
 * SM-202 A-R1-EXEC-002 — Lane A deterministic tests for bounded execution
 * controls (§6 exact selection, §7 budget, §8 provenance/batch, §9 gate).
 *
 * Uses synthetic short-duration fixtures only; no browser, no 10,000-option
 * rendering, no filesystem writes.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  selectScenarios, selectWorkloads, classifyRunScope, makeBudget, computeTerminalVerdict,
  planResume, batchId, provenanceMatches, parseIdList,
} from '../runner/execution-controls.mjs';
import { SCENARIOS } from '../scenarios/matrix.mjs';
import { validateReport } from '../validate-evidence.mjs';

/* ---- §6 exact selection ------------------------------------------------ */

test('exact id `native-single-1000` never selects `native-single-10000` or the legacy variant', () => {
  const { scenarios, error } = selectScenarios(SCENARIOS, { ids: ['native-single-1000'], secondary: true });
  assert.equal(error, null);
  assert.equal(scenarios.length, 1);
  assert.equal(scenarios[0].id, 'native-single-1000');
  assert.ok(!scenarios.some((s) => s.id === 'native-single-10000'));
  assert.ok(!scenarios.some((s) => s.id === 'native-single-1000-legacyfull'));
});

test('substring collision regression: `native-single-100` does not match the -1000/-10000 ids', () => {
  const { scenarios } = selectScenarios(SCENARIOS, { ids: ['native-single-100'] });
  assert.deepEqual(scenarios.map((s) => s.id), ['native-single-100']);
});

test('exact selection of multiple ids preserves matrix order and de-duplicates', () => {
  const { scenarios } = selectScenarios(SCENARIOS, { ids: ['native-single-1000', 'native-single-100', 'native-single-1000'] });
  assert.deepEqual(scenarios.map((s) => s.id), ['native-single-100', 'native-single-1000']);
});

test('unknown exact id fails closed (never silently selects nothing or a near-match)', () => {
  const { scenarios, error } = selectScenarios(SCENARIOS, { ids: ['native-single-1000-does-not-exist'] });
  assert.match(error, /unknown scenario id/);
  assert.equal(scenarios.length, 0);
});

test('a direct substring request does NOT match: "native-single-100" != "native-single-1000"', () => {
  // Passing a non-existent partial id must error, not substring-match.
  const { error } = selectScenarios(SCENARIOS, { ids: ['native-single-10'] });
  assert.ok(error, 'a partial id is unknown and must fail closed');
});

test('workload restriction is exact and unknown workloads fail closed', () => {
  const { scenarios } = selectScenarios(SCENARIOS, { ids: ['native-single-1000'] });
  const ok = selectWorkloads(scenarios, { workloadIds: ['coldOpen', 'select'] });
  assert.equal(ok.error, null);
  assert.deepEqual(ok.scenarios[0].workloads, ['coldOpen', 'select']);
  const bad = selectWorkloads(scenarios, { workloadIds: ['cold'] });
  assert.match(bad.error, /unknown workload id/);
});

test('parseIdList is exact (no wildcard/substring semantics)', () => {
  assert.deepEqual(parseIdList(' a , b ,, c '), ['a', 'b', 'c']);
});

/* ---- §6 partial vs full qualification ---------------------------------- */

test('a bounded subset is never a full-qualification run', () => {
  const scope = classifyRunScope({
    exactIds: ['native-single-1000'], browsers: 'chromium,firefox,webkit',
    mandatoryBrowsers: ['chromium', 'firefox', 'webkit'],
    selectedCount: 10, fullPoolCount: 10, secondary: false,
  });
  assert.equal(scope.fullQualification, false);
  assert.match(scope.reasons.join(';'), /exact scenario id selection/);
});

test('missing a mandatory browser is not a full-qualification run', () => {
  const scope = classifyRunScope({
    browsers: 'chromium', mandatoryBrowsers: ['chromium', 'firefox', 'webkit'],
    selectedCount: 10, fullPoolCount: 10, secondary: false,
  });
  assert.equal(scope.fullQualification, false);
  assert.match(scope.reasons.join(';'), /mandatory browser 'webkit' not requested/);
});

test('a budget cap makes the run non-full-qualification', () => {
  const scope = classifyRunScope({
    browsers: 'chromium', mandatoryBrowsers: ['chromium'],
    selectedCount: 3, fullPoolCount: 10, secondary: false, maxScenarios: 3,
  });
  assert.equal(scope.fullQualification, false);
});

/* ---- §7 budget + terminal verdict -------------------------------------- */

test('budget: deadline trips and prevents new scenarios', () => {
  const b = makeBudget({ runStart: 1000, maxWallMs: 500 });
  assert.equal(b.canStartMore(1200), true);
  assert.equal(b.canStartMore(1600), false);
  assert.deepEqual(b.tripped(1600), { tripped: true, reason: 'deadline' });
});

test('budget: maxScenarios trips after N scenarios', () => {
  const b = makeBudget({ maxScenarios: 2 });
  b.scenarioCount = 2;
  assert.equal(b.canStartMore(), false);
  assert.equal(b.tripped().reason, 'maxScenarios');
});

test('a subset never yields PASS even when the validator says QUALIFIED', () => {
  const v = computeTerminalVerdict({
    fullQualification: false, budgetTripped: false, attempted: 10, invalid: 0,
    validatorVerdict: 'QUALIFIED', budgetReason: 'exact scenario id selection',
  });
  assert.equal(v.verdict, 'INCOMPLETE');
  assert.notEqual(v.verdict, 'PASS');
});

test('a budget-tripped full run yields INCOMPLETE, not PASS', () => {
  const v = computeTerminalVerdict({
    fullQualification: true, budgetTripped: true, budgetReason: 'deadline', attempted: 5,
    invalid: 0, validatorVerdict: 'QUALIFIED',
  });
  assert.equal(v.verdict, 'INCOMPLETE');
});

test('any invalid observation yields FAIL regardless of subset scope', () => {
  const v = computeTerminalVerdict({
    fullQualification: false, attempted: 3, invalid: 1, validatorVerdict: 'INCOMPLETE',
  });
  assert.equal(v.verdict, 'FAIL');
});

test('nothing attempted yields BLOCKED; P0 accepted only for full-qualified matrix', () => {
  const blocked = computeTerminalVerdict({ fullQualification: true, attempted: 0, invalid: 0, validatorVerdict: 'INCOMPLETE' });
  assert.equal(blocked.verdict, 'BLOCKED');
  const pass = computeTerminalVerdict({ fullQualification: true, attempted: 30, invalid: 0, validatorVerdict: 'QUALIFIED' });
  assert.equal(pass.verdict, 'PASS');
});

/* ---- §8 provenance + batch/resume -------------------------------------- */

test('provenance mismatch (mismatched revision) is detectable and invalidates resume reuse', () => {
  const current = { sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'b'.repeat(40) };
  const recorded = { sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'c'.repeat(40) };
  assert.equal(provenanceMatches(current, recorded), false);
  const cells = [{ browser: 'chromium', id: 'native-single-1000' }];
  const completed = new Map([['chromium::native-single-1000', { classification: 'QUALIFIED', sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'c'.repeat(40) }]]);
  const plan = planResume({ cells, completed, requireSameProvenance: true, currentProvenance: current });
  assert.equal(plan.resumed.length, 0);
  assert.equal(plan.remaining.length, 1);
});

test('an interrupted batch preserves previously completed cells and resumes the rest', () => {
  const cells = [
    { browser: 'chromium', id: 'native-single-1000' },
    { browser: 'chromium', id: 'native-single-10000' },
  ];
  const completed = new Map([['chromium::native-single-1000', { classification: 'QUALIFIED', sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'b'.repeat(40) }]]);
  const plan = planResume({
    cells, completed, requireSameProvenance: true,
    currentProvenance: { sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'b'.repeat(40) },
  });
  assert.deepEqual(plan.resumed, ['chromium::native-single-1000']);
  assert.deepEqual(plan.remaining.map((c) => c.id), ['native-single-10000']);
});

test('a partially-completed (INCOMPLETE) cell is re-run, never skipped', () => {
  const cells = [{ browser: 'chromium', id: 'native-single-1000' }];
  const completed = new Map([['chromium::native-single-1000', { classification: 'PARTIAL' }]]);
  const plan = planResume({ cells, completed });
  assert.equal(plan.resumed.length, 0);
  assert.equal(plan.remaining.length, 1);
});

test('batch identity is deterministic for identical inputs and changes with inputs', () => {
  const a = batchId({ target: 'upstream', browsers: 'chromium', scenarioIds: ['native-single-1000'], sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'b'.repeat(40), startedAt: 123 });
  const b = batchId({ target: 'upstream', browsers: 'chromium', scenarioIds: ['native-single-1000'], sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'b'.repeat(40), startedAt: 123 });
  assert.equal(a, b);
  const c = batchId({ target: 'published', browsers: 'chromium', scenarioIds: ['native-single-1000'], sourceCommitSha: 'a'.repeat(40), harnessTreeSha: 'b'.repeat(40), startedAt: 123 });
  assert.notEqual(a, c);
});

/* ---- §9 gate: validator rejects a report missing mandatory scenarios --- */

test('a report with only a 1,000-option subset cannot pass validator mandatory coverage', () => {
  // Minimal synthetic report containing one qualified scenario; the validator
  // must report missing mandatory scenarios and NOT QUALIFIED.
  const scenario = {
    id: 'native-single-1000', browser: 'chromium', target: 'native', mount: { size: 1000 },
    workloads: { coldOpen: { raw: Array.from({ length: 100 }, () => ({ durationMs: 1, valid: true, state: 'QUALIFIED' })), validCount: 100, stats: { median: 1 } } },
  };
  const report = {
    provenance: {
      sourceCommitSha: 'a'.repeat(40), sourceTreeSha: 'b'.repeat(40),
      requestedCore: '1.25.2', resolvedCore: '1.25.2', requestedReact: '1.16.0', resolvedReact: '1.16.0',
      packageManager: 'npm', buildCommand: 'x', buildStatus: 'success',
      installedCoreBundleSha256: 'c'.repeat(64), workspaceAliased: false,
      environment: { os: 'linux', arch: 'x64', nodeVersion: 'v24', playwrightVersion: '1', cpuModel: 'x', cpuCount: 4, browserVersion: '1', viewport: { width: 1 }, deviceScaleFactor: 1 },
    },
    browsers: { chromium: { version: '1', qualified: true }, firefox: { version: '1', qualified: true }, webkit: { version: '1', qualified: true } },
    scenarios: [scenario],
    rawArtifact: { location: '/x', sha256: 'd'.repeat(64) },
  };
  const r = validateReport(report, { mandatoryScenarioIds: ['native-single-1000', 'native-single-10000'] });
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /missing mandatory scenario/.test(x)));
});
