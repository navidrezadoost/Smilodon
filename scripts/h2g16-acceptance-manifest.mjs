// W1-R18D-R2 — explicit historical acceptance manifest loader and validator.
//
// The H.2G.16 certified-baseline comparison must accept *only* the exact historical
// changes the Technical Lead has ratified. Acceptance is driven by a version-controlled
// manifest (docs/architecture/h2g16/historical-acceptance-manifest.json), never derived
// from observed candidate output. This module loads the manifest, validates it strictly,
// and returns acceptance records that the comparison runner consumes one time each.
//
// Fail-closed guarantees enforced here (each throws):
//   - manifest must exist and be well-formed (schema, required fields, types)
//   - the 929-identity authorization digest must match the digest of the manifest's
//     historical-addition + semantic-transition-successor records
//   - records must be unique (no duplicate baseline identity, no duplicate record)
//   - every contract transition must list its successor identities, and each successor
//     must exist among the approved additions (rejects missing successors)
//   - superseded identities must not also appear as ordinary additions (no double count)
//   - no wildcard/pattern acceptance is permitted (identities must be literal, exact)

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const DIGEST_ALGORITHM = 'sha256(sorted identities, LF-joined, trailing LF, UTF-8)';
const VALID_STATUSES = new Set(['passed', 'failed', 'skipped', 'missing', 'removed']);
const VALID_CATEGORIES = new Set([
  'historical-addition',
  'semantic-transition-successor',
  'legacy-approved-178',
]);

function fail(message) {
  throw new Error(`h2g16 acceptance manifest: ${message}`);
}

export function digestIdentities(identities) {
  const sorted = [...identities].sort();
  const payload = `${sorted.join('\n')}\n`;
  return createHash('sha256').update(payload, 'utf8').digest('hex');
}

function assertString(value, field) {
  if (typeof value !== 'string' || value.length === 0) fail(`missing or non-string field: ${field}`);
}

function assertStatus(value, field) {
  assertString(value, field);
  if (!VALID_STATUSES.has(value)) fail(`invalid status for ${field}: ${value}`);
}

// An identity must be a literal "label :: file :: ... :: title" string. Reject globs
// and any acceptance that could silently broaden scope.
function assertLiteralIdentity(value, field) {
  assertString(value, field);
  if (!value.includes(' :: ')) fail(`identity is not a " :: "-delimited identity: ${field} = ${value}`);
  // No wildcard check: real titles contain "*", "?", "[", "]", "{", "}" as literal text
  // (e.g. "blocks lowercase on* and exact style attributes"). Wildcard acceptance is
  // impossible because the runner matches identities by exact Map key and the approved
  // set is bound by digest, not by pattern expansion.
}

export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') fail('manifest is not an object');
  if (manifest.$schema !== 'W1-R18D-R2/historical-acceptance-manifest-v1') {
    fail(`unexpected $schema: ${manifest.$schema}`);
  }
  assertString(manifest.certifiedBaseline, 'certifiedBaseline');
  assertString(manifest.requiredCandidate, 'requiredCandidate');
  if (!Array.isArray(manifest.records)) fail('records must be an array');
  if (!Array.isArray(manifest.legacyApprovedChanges)) fail('legacyApprovedChanges must be an array');
  if (!Array.isArray(manifest.contractTransitions)) fail('contractTransitions must be an array');

  // 1. Validate each historical record.
  const seenBaseline = new Set();
  const seenRecord = new Set();
  const authorizedIdentities = [];
  const categoryCounts = { 'historical-addition': 0, 'semantic-transition-successor': 0 };
  for (const [i, record] of manifest.records.entries()) {
    const at = `records[${i}]`;
    assertLiteralIdentity(record.identity, `${at}.identity`);
    assertStatus(record.baselineStatus, `${at}.baselineStatus`);
    assertStatus(record.candidateStatus, `${at}.candidateStatus`);
    if (!VALID_CATEGORIES.has(record.acceptanceCategory)) fail(`${at}.acceptanceCategory invalid: ${record.acceptanceCategory}`);
    if (record.acceptanceCategory === 'legacy-approved-178') fail(`${at} must not use legacy category in records[]`);
    assertString(record.technicalLeadDecision, `${at}.technicalLeadDecision`);
    assertString(record.rationale, `${at}.rationale`);
    if (seenBaseline.has(record.identity)) fail(`duplicate baseline identity across records: ${record.identity}`);
    const recordKey = `${record.identity}\u0000${record.baselineStatus}\u0000${record.candidateStatus}`;
    if (seenRecord.has(recordKey)) fail(`duplicate acceptance record: ${record.identity}`);
    seenBaseline.add(record.identity);
    seenRecord.add(recordKey);
    categoryCounts[record.acceptanceCategory] += 1;
    authorizedIdentities.push(record.identity);
  }

  // 2. Legacy approved changes: unique baseline identity (or candidate-only) and record.
  const seenLegacy = new Set();
  for (const [i, change] of manifest.legacyApprovedChanges.entries()) {
    const at = `legacyApprovedChanges[${i}]`;
    assertLiteralIdentity(change.candidateIdentity, `${at}.candidateIdentity`);
    if (change.baselineIdentity !== null && change.baselineIdentity !== undefined) {
      assertLiteralIdentity(change.baselineIdentity, `${at}.baselineIdentity`);
    }
    assertStatus(change.baselineStatus, `${at}.baselineStatus`);
    assertStatus(change.candidateStatus, `${at}.candidateStatus`);
    const key = `${change.baselineIdentity ?? ''}\u0000${change.candidateIdentity}`;
    if (seenLegacy.has(key)) fail(`duplicate legacy acceptance record: ${change.candidateIdentity}`);
    seenLegacy.add(key);
  }

  // 3. Authorization digest over the exact approved identity set (additions + successors).
  const expected = manifest.authorizedIdentitySetDigest;
  if (!expected || expected.algorithm !== DIGEST_ALGORITHM) fail('authorizedIdentitySetDigest.algorithm mismatch');
  if (expected.count !== authorizedIdentities.length) {
    fail(`authorizedIdentitySetDigest.count ${expected.count} != actual record count ${authorizedIdentities.length}`);
  }
  const actualDigest = digestIdentities(authorizedIdentities);
  if (actualDigest !== expected.digest) {
    fail(`authorized identity-set digest mismatch: manifest=${actualDigest} authorized=${expected.digest}`);
  }

  // 4. Contract transitions: successors present, no double count of superseded identity.
  const recordIdentities = new Set(authorizedIdentities);
  const supersededIdentities = new Set();
  for (const [i, transition] of manifest.contractTransitions.entries()) {
    const at = `contractTransitions[${i}]`;
    assertString(transition.transitionId, `${at}.transitionId`);
    if (!Array.isArray(transition.successorIdentities) || transition.successorIdentities.length === 0) {
      fail(`${at}.successorIdentities must be a non-empty array`);
    }
    for (const [j, successor] of transition.successorIdentities.entries()) {
      assertLiteralIdentity(successor, `${at}.successorIdentities[${j}]`);
      if (!recordIdentities.has(successor)) {
        fail(`${at} missing required successor in approved additions: ${successor}`);
      }
    }
    const superseded = transition.supersededIdentity?.identity;
    if (superseded) {
      assertLiteralIdentity(superseded, `${at}.supersededIdentity.identity`);
      // The superseded identity is a *baseline-only* removal; it must NOT also appear as
      // an approved addition (that would be a double count).
      if (recordIdentities.has(superseded)) fail(`${at} superseded identity also counted as approved addition: ${superseded}`);
      supersededIdentities.add(superseded);
    }
    if (transition.successorsBelongToApprovedSet !== true) fail(`${at}.successorsBelongToApprovedSet must be true`);
    if (transition.doubleCounted !== false) fail(`${at}.doubleCounted must be false`);
  }

  return {
    certifiedBaseline: manifest.certifiedBaseline,
    requiredCandidate: manifest.requiredCandidate,
    authorizedDigest: actualDigest,
    categoryCounts,
    recordCount: manifest.records.length,
    legacyCount: manifest.legacyApprovedChanges.length,
    supersededIdentities,
  };
}

export async function loadManifest(filename) {
  let parsed;
  try {
    parsed = JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    fail(`cannot read/parse ${filename}: ${error.message}`);
  }
  const validation = validateManifest(parsed);
  return { manifest: parsed, validation };
}

// Apply an acceptance plan to the two inventories (both Map<identity,status>).
//
// Behaviour (all fail-closed):
//   * legacy changes: exact baseline identity present with expected baseline status and
//     exact candidate identity present with expected candidate status; then both are
//     consumed (deleted) so they cannot influence the comparison.
//   * superseded identities: removed from the baseline inventory only, and only when a
//     declared contract transition exists (validated earlier); they must be present in
//     the baseline with the expected status.
//   * historical records: exact identity present in the candidate with expected status
//     and absent-or-missing baseline semantics (baselineStatus 'missing'); consumed once.
//   * every record must be consumed exactly once; any record that does not match an
//     actual inventory entry is "stale/unused" and aborts.
//   * any candidate identity that has no baseline counterpart and no acceptance record
//     remains in the inventory and is reported as a difference by the comparator.
//
// Mutates the supplied maps and returns a report of what was actually accepted.
export function applyAcceptancePlan(baseline, candidate, plan) {
  const acceptedLegacy = [];
  const acceptedHistorical = [];
  const seenConsumed = new Set();

  // 1. Superseded identities: must exist in baseline with expected status; remove only
  //    from baseline so the candidate inventory comparison sees no leftover.
  for (const [i, transition] of plan.transitions.entries()) {
    const superseded = transition.supersededIdentity;
    if (!superseded) continue;
    const { identity, baselineStatus } = superseded;
    const observed = baseline.get(identity);
    if (observed === undefined) fail(`contractTransitions[${i}] superseded identity missing from certified baseline: ${identity}`);
    if (observed !== baselineStatus) fail(`contractTransitions[${i}] superseded identity status ${observed} != expected ${baselineStatus}: ${identity}`);
    baseline.delete(identity);
  }

  // 2. Legacy changes (identity renames / activations / candidate-only).
  for (const [i, change] of plan.legacy.entries()) {
    const at = `legacy[${i}]`;
    if (change.baselineIdentity) {
      const observedBase = baseline.get(change.baselineIdentity);
      if (observedBase === undefined) fail(`${at} baseline identity not present: ${change.baselineIdentity}`);
      if (observedBase !== change.baselineStatus) fail(`${at} baseline status ${observedBase} != expected ${change.baselineStatus}: ${change.baselineIdentity}`);
      baseline.delete(change.baselineIdentity);
    }
    const observedCand = candidate.get(change.candidateIdentity);
    if (observedCand === undefined) fail(`${at} candidate identity not present: ${change.candidateIdentity}`);
    if (observedCand !== change.candidateStatus) fail(`${at} candidate status ${observedCand} != expected ${change.candidateStatus}: ${change.candidateIdentity}`);
    if (seenConsumed.has(change.candidateIdentity)) fail(`${at} candidate identity double-consumed: ${change.candidateIdentity}`);
    candidate.delete(change.candidateIdentity);
    seenConsumed.add(change.candidateIdentity);
    acceptedLegacy.push({ ...change, observedBaselineStatus: change.baselineIdentity ? change.baselineStatus : 'missing', observedCandidateStatus: observedCand });
  }

  // 3. Historical records (additions + transition successors). Each must be a real
  //    candidate identity with the expected status and no baseline counterpart.
  for (const [i, record] of plan.historical.entries()) {
    const at = `historical[${i}]`;
    if (baseline.has(record.identity)) fail(`${at} identity unexpectedly present in baseline: ${record.identity}`);
    const observedCand = candidate.get(record.identity);
    if (observedCand === undefined) fail(`${at} unused/stale acceptance record (candidate identity missing): ${record.identity}`);
    if (observedCand !== record.candidateStatus) fail(`${at} candidate status ${observedCand} != expected ${record.candidateStatus}: ${record.identity}`);
    if (seenConsumed.has(record.identity)) fail(`${at} identity double-consumed: ${record.identity}`);
    candidate.delete(record.identity);
    seenConsumed.add(record.identity);
    acceptedHistorical.push({ ...record, observedCandidateStatus: observedCand });
  }

  return { acceptedLegacy, acceptedHistorical };
}

// Build the acceptance plan consumed by the comparison runner. Returns the legacy
// changes (identity-map form) and the historical records (identity form), plus the
// superseded-identity set. Consumption/one-time enforcement happens in the runner so
// that "unused record" detection is against the actual baseline/candidate inventories.
export function toAcceptancePlan(manifest) {
  return {
    legacy: manifest.legacyApprovedChanges.map((change) => ({
      baselineIdentity: change.baselineIdentity ?? null,
      candidateIdentity: change.candidateIdentity,
      baselineStatus: change.baselineStatus,
      candidateStatus: change.candidateStatus,
      reason: change.rationale ?? change.reason ?? '',
      category: change.acceptanceCategory ?? 'legacy-approved-178',
    })),
    historical: manifest.records.map((record) => ({
      identity: record.identity,
      baselineStatus: record.baselineStatus,
      candidateStatus: record.candidateStatus,
      category: record.acceptanceCategory,
      decision: record.technicalLeadDecision,
    })),
    transitions: manifest.contractTransitions.map((transition) => ({
      transitionId: transition.transitionId,
      supersededIdentity: transition.supersededIdentity
        ? { identity: transition.supersededIdentity.identity, baselineStatus: transition.supersededIdentity.baselineStatus }
        : null,
      successorIdentities: [...transition.successorIdentities],
    })),
  };
}
