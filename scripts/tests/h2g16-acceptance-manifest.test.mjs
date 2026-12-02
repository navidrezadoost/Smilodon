// W1-R18D-R2 — fail-closed regression tests for the historical acceptance manifest.
//
// These tests pin the guarantees of scripts/h2g16-acceptance-manifest.mjs and the
// integration used by scripts/run-h2g16-assertion-comparison.mjs:
//   - manifest validation rejects duplicate records, unauthorized identities, stale/
//     unused records, wrong expected statuses, missing transition successors, wrong
//     baseline identity, malformed manifests, and digest mismatches
//   - applyAcceptancePlan consumes each record exactly once and rejects double counting
//   - a changed historical outcome / newly failing or skipped assertion still fails

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateManifest,
  toAcceptancePlan,
  applyAcceptancePlan,
  digestIdentities,
} from '../h2g16-acceptance-manifest.mjs';

const ALGO = 'sha256(sorted identities, LF-joined, trailing LF, UTF-8)';
const A = 'f.spec.ts :: S :: added one';
const B = 'f.spec.ts :: S :: added two';
const SUCC = 'f.spec.ts :: S :: successor';
const SUPERSEDED = 'f.spec.ts :: S :: superseded';
const LEGACYC = 'f.spec.ts :: S :: legacy candidate';
const LEGACYB = 'f.spec.ts :: S :: legacy baseline (not implemented yet)';

function baseManifest(overrides = {}) {
  const records = [
    { identity: A, baselineStatus: 'missing', candidateStatus: 'passed', acceptanceCategory: 'historical-addition', rationale: 'r', technicalLeadDecision: 'D1' },
    { identity: B, baselineStatus: 'missing', candidateStatus: 'passed', acceptanceCategory: 'historical-addition', rationale: 'r', technicalLeadDecision: 'D1' },
    { identity: SUCC, baselineStatus: 'missing', candidateStatus: 'passed', acceptanceCategory: 'semantic-transition-successor', rationale: 'r', technicalLeadDecision: 'D1' },
  ];
  const legacy = [
    { baselineIdentity: LEGACYB, candidateIdentity: LEGACYC, baselineStatus: 'skipped', candidateStatus: 'passed', acceptanceCategory: 'legacy-approved-178', rationale: 'r', technicalLeadDecision: 'pre-existing-approved' },
  ];
  const transitions = [{
    transitionId: 't1',
    supersededIdentity: { identity: SUPERSEDED, baselineStatus: 'passed' },
    successorIdentities: [SUCC],
    successorsBelongToApprovedSet: true,
    doubleCounted: false,
  }];
  const manifest = {
    $schema: 'W1-R18D-R2/historical-acceptance-manifest-v1',
    certifiedBaseline: 'c1e95d6',
    requiredCandidate: '3f6a0dd',
    authorizedIdentitySetDigest: {
      algorithm: ALGO,
      count: records.length,
      digest: digestIdentities(records.map((r) => r.identity)),
    },
    records,
    legacyApprovedChanges: legacy,
    contractTransitions: transitions,
    ...overrides,
  };
  return manifest;
}

function inventories() {
  const baseline = new Map([[SUPERSEDED, 'passed'], [LEGACYB, 'skipped']]);
  const candidate = new Map([[A, 'passed'], [B, 'passed'], [SUCC, 'passed'], [LEGACYC, 'passed']]);
  return { baseline, candidate };
}

// 1. Happy path: valid manifest consumes everything once and empties the inventories.
test('valid manifest applies cleanly and consumes every record once', () => {
  const manifest = baseManifest();
  assert.doesNotThrow(() => validateManifest(manifest));
  const { baseline, candidate } = inventories();
  const plan = toAcceptancePlan(manifest);
  const result = applyAcceptancePlan(baseline, candidate, plan);
  assert.equal(result.acceptedHistorical.length, 3);
  assert.equal(result.acceptedLegacy.length, 1);
  // All consumed: nothing left to compare.
  assert.equal(baseline.size, 0);
  assert.equal(candidate.size, 0);
});

// 2. Duplicate manifest records are rejected.
test('duplicate acceptance records are rejected', () => {
  const m = baseManifest();
  m.records.push({ ...m.records[0] });
  m.authorizedIdentitySetDigest.count = m.records.length;
  m.authorizedIdentitySetDigest.digest = digestIdentities(m.records.map((r) => r.identity));
  assert.throws(() => validateManifest(m), /duplicate baseline identity across records/);
});

// 3. Unauthorized identity (digest mismatch) is rejected.
test('unauthorized extra identity breaks the digest and is rejected', () => {
  const m = baseManifest();
  m.records.push({ identity: 'f.spec.ts :: S :: sneaky', baselineStatus: 'missing', candidateStatus: 'passed', acceptanceCategory: 'historical-addition', rationale: 'r', technicalLeadDecision: 'D1' });
  m.authorizedIdentitySetDigest.count = m.records.length;
  // digest not updated -> must fail
  assert.throws(() => validateManifest(m), /digest mismatch/);
});

// 4. Unused/stale acceptance record (candidate identity missing) fails at apply time.
test('stale acceptance record aborts apply', () => {
  const manifest = baseManifest();
  const plan = toAcceptancePlan(manifest);
  const baseline = new Map([[SUPERSEDED, 'passed'], [LEGACYB, 'skipped']]);
  const candidate = new Map([[A, 'passed'], [SUCC, 'passed'], [LEGACYC, 'passed']]); // B missing
  assert.throws(() => applyAcceptancePlan(baseline, candidate, plan), /unused\/stale acceptance record/);
});

// 5. Incorrect expected status is rejected.
test('wrong expected candidate status is rejected', () => {
  const manifest = baseManifest();
  const plan = toAcceptancePlan(manifest);
  const { baseline, candidate } = inventories();
  candidate.set(A, 'skipped'); // A expected passed
  assert.throws(() => applyAcceptancePlan(baseline, candidate, plan), /candidate status skipped != expected passed/);
});

// 6. Missing contract-transition successor is rejected at validation.
test('missing successor identity is rejected', () => {
  const m = baseManifest();
  m.contractTransitions[0].successorIdentities = ['f.spec.ts :: S :: does not exist'];
  assert.throws(() => validateManifest(m), /missing required successor in approved additions/);
});

// 7. Superseded identity double-counted as an addition is rejected.
test('superseded identity also counted as addition is rejected', () => {
  const m = baseManifest();
  m.records.push({ identity: SUPERSEDED, baselineStatus: 'missing', candidateStatus: 'passed', acceptanceCategory: 'historical-addition', rationale: 'r', technicalLeadDecision: 'D1' });
  m.authorizedIdentitySetDigest.count = m.records.length;
  m.authorizedIdentitySetDigest.digest = digestIdentities(m.records.map((r) => r.identity));
  assert.throws(() => validateManifest(m), /superseded identity also counted as approved addition/);
});

// 8. Wrong baseline identity in a legacy change aborts apply.
test('wrong baseline identity aborts apply', () => {
  const manifest = baseManifest();
  manifest.legacyApprovedChanges[0].baselineIdentity = 'f.spec.ts :: S :: wrong baseline';
  const plan = toAcceptancePlan(manifest);
  const { baseline, candidate } = inventories();
  assert.throws(() => applyAcceptancePlan(baseline, candidate, plan), /baseline identity not present/);
});

// 9. Malformed manifest (wrong schema / missing fields) is rejected.
test('malformed manifest is rejected', () => {
  assert.throws(() => validateManifest(null), /not an object/);
  const wrongSchema = baseManifest({ $schema: 'nope' });
  assert.throws(() => validateManifest(wrongSchema), /unexpected \$schema/);
  const badRecords = baseManifest({ records: {} });
  assert.throws(() => validateManifest(badRecords), /records must be an array/);
  const badStatus = baseManifest();
  badStatus.records[0].candidateStatus = 'unknown';
  assert.throws(() => validateManifest(badStatus), /invalid status/);
});

// 10. Changed historical outcome still fails: a record's expected passed but candidate
//     is failed -> apply aborts (never silently accepted).
test('changed historical outcome (failed) is rejected', () => {
  const manifest = baseManifest();
  const plan = toAcceptancePlan(manifest);
  const { baseline, candidate } = inventories();
  candidate.set(B, 'failed');
  assert.throws(() => applyAcceptancePlan(baseline, candidate, plan), /candidate status failed != expected passed/);
});

// 11. Newly introduced failing or skipped assertion with no record still fails the gate:
//     after applying the approved manifest, an unapproved candidate identity remains and
//     would be reported as a difference by the comparator (we assert it is NOT consumed).
test('unapproved new failing/skipped assertion is not consumed', () => {
  const manifest = baseManifest();
  const plan = toAcceptancePlan(manifest);
  const { baseline, candidate } = inventories();
  candidate.set('f.spec.ts :: S :: brand new failing', 'failed');
  candidate.set('f.spec.ts :: S :: brand new skipped', 'skipped');
  applyAcceptancePlan(baseline, candidate, plan);
  // The unapproved identities survive acceptance and remain visible to comparison.
  assert.ok(candidate.has('f.spec.ts :: S :: brand new failing'));
  assert.ok(candidate.has('f.spec.ts :: S :: brand new skipped'));
});
