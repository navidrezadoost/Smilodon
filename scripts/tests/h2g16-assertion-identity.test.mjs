// W1-R18D fail-closed regression tests for the H.2G.16 assertion identity model.
//
// Context (RB-3b): the certified comparison aborted with
//   `candidate/core-unit: duplicate assertion identity ... uses configured 'first'
//    target in 'multi' mode and preserves source identity`
// because an `it.each` parameterized title omitted the `projected` parameter, so two
// genuinely distinct cases (projected=false/true) collapsed onto one identity. The
// runner treats a duplicate identity as a hard failure (fail-closed), which is correct;
// the defect was ambiguous *test construction*, fixed by disambiguating the title.
//
// These tests pin both directions: the inventory parser must keep rejecting genuine
// duplicate identities, and the comparison must classify every real difference.

import test from 'node:test';
import assert from 'node:assert/strict';
import { compareInventories, tapInventory, vitestInventory } from '../compare-h2g16-assertions.mjs';

const file = (name, assertionResults) => ({ testResults: [{ name, assertionResults }] });
const assertCase = (ancestorTitles, title, status = 'passed') => ({ ancestorTitles, title, status });
const SPEC = '/repo/packages/core/tests/example.spec.ts';

// 1. Legitimate unique assertion identities are accepted.
test('D6.1 legitimate unique assertion identities are distinct', () => {
  const report = file(SPEC, [
    assertCase(['Suite'], 'case a'),
    assertCase(['Suite'], 'case b'),
    assertCase(['Other suite'], 'case a'),
  ]);
  const inv = vitestInventory(report, 'candidate', '/repo');
  assert.equal(inv.size, 3);
  assert.ok(inv.has('packages/core/tests/example.spec.ts :: Suite :: case a'));
  assert.ok(inv.has('packages/core/tests/example.spec.ts :: Other suite :: case a'));
});

// 2. Genuine duplicate identities are rejected (fail-closed) — the RB-3b precondition.
test('D6.2 genuine duplicate identities fail closed', () => {
  const report = file(SPEC, [
    assertCase(['Suite'], 'uses configured first target in multi mode'),
    assertCase(['Suite'], 'uses configured first target in multi mode'),
  ]);
  assert.throws(
    () => vitestInventory(report, 'candidate', '/repo'),
    /duplicate assertion identity packages\/core\/tests\/example\.spec\.ts :: Suite :: uses configured first target in multi mode/,
  );
});

// 2b. The RB-3b fix: disambiguating by the distinguishing parameter yields unique identities.
test('D6.2b disambiguating a parameterized title restores uniqueness', () => {
  const report = file(SPEC, [
    assertCase(['Suite'], "uses configured 'first' target in 'multi' mode with projected=false and preserves source identity"),
    assertCase(['Suite'], "uses configured 'first' target in 'multi' mode with projected=true and preserves source identity"),
  ]);
  const inv = vitestInventory(report, 'candidate', '/repo');
  assert.equal(inv.size, 2);
  // Both cases preserved and passed — no assertion silently dropped.
  assert.deepEqual([...inv.values()], ['passed', 'passed']);
});

// 3. Reporter-format differences: Vitest 1 empty root ancestor is dropped only for baseline.
test('D6.3 reporter-format baseline root sentinel is normalized; candidate is not', () => {
  const baselineReport = file(SPEC, [assertCase(['', 'Suite'], 'case a')]);
  const candidateReport = file(SPEC, [assertCase(['Suite'], 'case a')]);
  const baseline = vitestInventory(baselineReport, 'baseline/core-unit', '/repo');
  const candidate = vitestInventory(candidateReport, 'candidate/core-unit', '/repo');
  assert.deepEqual(compareInventories(baseline, candidate), []);
  // A real candidate empty ancestor is preserved, not silently stripped, so it does not
  // match the normalized baseline identity: it surfaces as one missing + one new assertion.
  const weirdCandidate = vitestInventory(file(SPEC, [assertCase(['', 'Suite'], 'case a')]), 'candidate/core-unit', '/repo');
  const weirdDiffs = compareInventories(baseline, weirdCandidate);
  assert.equal(weirdDiffs.length, 2);
  assert.ok(weirdDiffs.some((d) => d.candidate === 'missing'));
  assert.ok(weirdDiffs.some((d) => d.baseline === 'missing'));
});

// 4. Parameterized test cases: unique parameterized cases compare cleanly; collisions fail closed.
test('D6.4 parameterized cases with distinct titles compare cleanly', () => {
  const baseline = vitestInventory(file(SPEC, [
    assertCase(['parameters'], 'handles alpha'),
    assertCase(['parameters'], 'handles beta'),
  ]), 'baseline/core-unit', '/repo');
  const candidate = vitestInventory(file(SPEC, [
    assertCase(['parameters'], 'handles alpha'),
    assertCase(['parameters'], 'handles beta'),
  ]), 'candidate/core-unit', '/repo');
  assert.deepEqual(compareInventories(baseline, candidate), []);
});

// 5. Missing historical assertions are reported (category E), never dropped.
test('D6.5 missing historical assertion is reported', () => {
  const baseline = vitestInventory(file(SPEC, [assertCase(['Suite'], 'removed case')]), 'baseline/core-unit', '/repo');
  const candidate = vitestInventory(file(SPEC, [assertCase(['Suite'], 'kept case')]), 'candidate/core-unit', '/repo');
  const diffs = compareInventories(baseline, candidate);
  assert.ok(diffs.some((d) => d.identity.endsWith('Suite :: removed case') && d.candidate === 'missing'));
});

// 6. New unexpected assertions are reported (category B), not auto-accepted.
test('D6.6 new unexpected assertion is reported', () => {
  const baseline = vitestInventory(file(SPEC, [assertCase(['Suite'], 'kept case')]), 'baseline/core-unit', '/repo');
  const candidate = vitestInventory(file(SPEC, [
    assertCase(['Suite'], 'kept case'),
    assertCase(['Suite'], 'surprise new case'),
  ]), 'candidate/core-unit', '/repo');
  const diffs = compareInventories(baseline, candidate);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0].baseline, 'missing');
  assert.equal(diffs[0].candidate, 'passed');
});

// 7. Passed-to-failed transitions are reported (category F) and the failed outcome is surfaced.
test('D6.7 passed-to-failed transition is reported', () => {
  const baseline = vitestInventory(file(SPEC, [assertCase(['Suite'], 'case a', 'passed')]), 'baseline/core-unit', '/repo');
  const candidate = vitestInventory(file(SPEC, [assertCase(['Suite'], 'case a', 'failed')]), 'candidate/core-unit', '/repo');
  const diffs = compareInventories(baseline, candidate);
  assert.ok(diffs.some((d) => d.baseline === 'passed' && d.candidate === 'failed'));
  assert.ok(diffs.some((d) => d.reason === 'failed assertion present'));
});

// 8. Passed-to-skipped transitions are reported (category G).
test('D6.8 passed-to-skipped transition is reported', () => {
  const baseline = vitestInventory(file(SPEC, [assertCase(['Suite'], 'case a', 'passed')]), 'baseline/core-unit', '/repo');
  const candidate = vitestInventory(file(SPEC, [assertCase(['Suite'], 'case a', 'skipped')]), 'candidate/core-unit', '/repo');
  const diffs = compareInventories(baseline, candidate);
  assert.ok(diffs.some((d) => d.baseline === 'passed' && d.candidate === 'skipped'));
});

// 9. Malformed or missing reports fail closed.
test('D6.9 malformed reports fail closed', () => {
  assert.throws(() => vitestInventory({ testResults: [] }, 'candidate'), /missing or empty/);
  assert.throws(() => vitestInventory({ testResults: [{ name: SPEC }] }, 'candidate'), /no assertionResults/);
  assert.throws(() => vitestInventory(file('/outside/repo/x.spec.ts', [assertCase(['S'], 'c')]), 'candidate', '/repo'), /outside its source tree/);
  assert.throws(() => vitestInventory({ testResults: [{ name: SPEC, assertionResults: [{ ancestorTitles: ['S'], title: '', status: 'passed' }] }] }, 'candidate', '/repo'), /malformed assertion identity/);
  // Status normalization refuses unknown statuses rather than guessing.
  assert.throws(() => vitestInventory(file(SPEC, [assertCase(['S'], 'c', 'mystery')]), 'candidate', '/repo'), /Unsupported assertion status/);
});

// 10. Exact approved identity mappings map one identity and are consumed exactly.
test('D6.10 exact approved identity mapping maps exactly one identity', () => {
  const exception = [{ baseline: 'f.spec.ts :: S :: old', candidate: 'f.spec.ts :: S :: new' }];
  const baseline = new Map([['f.spec.ts :: S :: old', 'passed']]);
  const candidate = new Map([['f.spec.ts :: S :: new', 'passed']]);
  assert.deepEqual(compareInventories(baseline, candidate, exception), []);
  // The mapping does not blanket-accept: an unrelated extra candidate identity still shows.
  candidate.set('f.spec.ts :: S :: extra', 'passed');
  assert.equal(compareInventories(baseline, candidate, exception).length, 1);
});

// 11. Unapproved sibling identities are not absorbed by an approved mapping.
test('D6.11 unapproved sibling identities are rejected', () => {
  const exception = [{ baseline: 'f.spec.ts :: S :: old', candidate: 'f.spec.ts :: S :: new' }];
  const baseline = new Map([['f.spec.ts :: S :: old', 'passed'], ['f.spec.ts :: S :: sibling', 'passed']]);
  const candidate = new Map([['f.spec.ts :: S :: new', 'passed']]);
  const diffs = compareInventories(baseline, candidate, exception);
  // The sibling has no candidate counterpart and is reported as missing.
  assert.ok(diffs.some((d) => d.identity === 'f.spec.ts :: S :: sibling' && d.candidate === 'missing'));
});

// 12. Command execution failures / TAP failures fail closed or surface as failures.
test('D6.12 TAP inventory fails closed on duplicates and surfaces not-ok', () => {
  assert.throws(() => tapInventory('', 'discovery'), /no test results/);
  const okTap = tapInventory('ok 1 - reflects\nok 2 - builds', 'discovery');
  assert.equal(okTap.size, 2);
  const failTap = tapInventory('ok 1 - reflects\nnot ok 2 - builds', 'discovery');
  assert.equal(failTap.get('builds'), 'failed');
  // A not-ok TAP line is surfaced as a difference; the failed outcome is never silently accepted.
  const failDiffs = compareInventories(new Map(), failTap);
  assert.ok(failDiffs.some((d) => d.identity === 'builds' && d.candidate === 'failed'));
  assert.throws(() => tapInventory('ok 1 - reflects\nok 2 - reflects', 'discovery'), /duplicate TAP identity/);
});

// Negative control: the corrected comparison still rejects a real regression end to end.
test('negative control: real regression is still rejected after the fix', () => {
  const baseline = vitestInventory(file(SPEC, [
    assertCase(['Suite'], 'case a', 'passed'),
    assertCase(['Suite'], 'case b', 'passed'),
  ]), 'baseline/core-unit', '/repo');
  const regressed = vitestInventory(file(SPEC, [
    assertCase(['Suite'], 'case a', 'passed'),
    assertCase(['Suite'], 'case b', 'failed'),
  ]), 'candidate/core-unit', '/repo');
  const diffs = compareInventories(baseline, regressed);
  assert.ok(diffs.length >= 1);
  assert.ok(diffs.some((d) => d.candidate === 'failed'));
});
