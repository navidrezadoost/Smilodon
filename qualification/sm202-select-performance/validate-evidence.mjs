/**
 * SM-202 A-R1 — deterministic, FAIL-CLOSED evidence validator (§5).
 *
 * The single authoritative gate between a benchmark run and any performance
 * claim. It has NO runtime dependency beyond Node core; it validates a parsed
 * evidence report object against the qualified contract and NEVER manufactures
 * success. Any ambiguity — a missing mandatory scenario, an invalid/duplicated
 * identity, a failed functional invariant, insufficient valid samples, missing
 * provenance/raw observations, or a browser-launch failure recorded as success —
 * is a FAILURE.
 *
 * Observation states (§5.1): every workload result carries ONE of
 *   - QUALIFIED                valid + complete + metric observed
 *   - UNSUPPORTED              engine does not expose the metric (documented)
 *   - NOT_QUALIFIED            invalid / failed invariant / incomplete
 *   - INCOMPLETE               samples or coverage short of the required count
 *   - BLOCKED                  the browser could not run / the scenario could not
 *                              be attempted (launch failure, never-ready, etc.)
 * A scenario/workload is "qualified" ONLY if it is QUALIFIED; anything else
 * fails the overall verdict for a MANDATORY scenario.
 *
 * The overall validator returns { verdict: 'QUALIFIED' | 'NOT_QUALIFIED'
 * (equivalently 'PERFORMANCE_QUALIFICATION_INCOMPLETE'), ... }. The two report
 * strings map onto the directive's `QUALIFIED` / `INCOMPLETE` wording; the
 * exported helper `verdictString()` produces the exact §20 strings.
 */

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

/** Minimum VALID measured samples per timed workload (§7). */
export const MIN_VALID_SAMPLES = 30;
/** Minimum VALID measured samples for principal 1,000 cold-open/warm/select (§7). */
export const PRINCIPAL_MIN_VALID_SAMPLES = 100;
/** Minimum warm-up samples per timed workload (§7). */
export const MIN_WARMUP_SAMPLES = 5;
/** The principal dataset size whose principal workloads need the larger count. */
export const PRINCIPAL_SIZE = 1000;
/** Principal workloads at size 1000 that require >= 100 valid samples (§7). */
export const PRINCIPAL_WORKLOADS = Object.freeze(['coldOpen', 'warmReopen', 'select']);

/** Mandatory browser targets for primary scenarios (§11). */
export const MANDATORY_BROWSERS = Object.freeze(['chromium', 'firefox', 'webkit']);

/** The exact verdict strings required by §20. */
export const VERDICT_QUALIFIED = 'SM-202-A-R1 — BENCHMARK INTEGRITY AND CAUSAL ATTRIBUTION QUALIFIED';
export const VERDICT_INCOMPLETE = 'SM-202-A-R1 — PERFORMANCE QUALIFICATION INCOMPLETE';

/** Valid observation states. */
export const STATES = Object.freeze(['QUALIFIED', 'UNSUPPORTED', 'NOT_QUALIFIED', 'INCOMPLETE', 'BLOCKED']);

const FULL_SHA_RE = /^[0-9a-f]{40}$/;

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim() !== '';
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * A "valid" raw observation for a workload is one whose functional invariants
 * passed AND whose measured durations are finite numbers. An observation marked
 * invalid (a failed invariant) or with a non-finite duration is counted OUT of
 * the valid set but retained in raw (§4/§6).
 */
export function isObservationValid(obs) {
  if (!obs || typeof obs !== 'object') return false;
  if (obs.valid === false) return false;
  if (obs.error) return false;
  if (!isFiniteNumber(obs.durationMs)) return false;
  if (obs.timedOut === true) return false;
  return true;
}

/** Count valid measured observations (excluding warm-up). */
export function countValidSamples(workload) {
  const raw = Array.isArray(workload?.raw) ? workload.raw : [];
  return raw.filter((o) => o && o.warmup !== true && !o.batchWarmup && isObservationValid(o)).length;
}

/** Required valid sample count for a scenario/workload. */
export function requiredValidSamples(scenario, workload) {
  if (scenario?.mount?.size === PRINCIPAL_SIZE && PRINCIPAL_WORKLOADS.includes(workload)) {
    return PRINCIPAL_MIN_VALID_SAMPLES;
  }
  // domGrowth is a one-shot lifecycle snapshot, not a sampled latency workload.
  if (workload === 'domGrowth') return 1;
  return MIN_VALID_SAMPLES;
}

/**
 * Canonical workload identity: scenario target + id + mount dims + workload.
 * Duplicate identities (two results claiming the same measurement) are a
 * failure (§5 negative control 8).
 */
export function workloadIdentity(scenarioId, browser, workload) {
  return `${browser}::${scenarioId}::${workload}`;
}

/* -------------------------------------------------------------------------- */
/* Provenance (§10) structural validation                                     */
/* -------------------------------------------------------------------------- */

/** Structural + integrity validation of the provenance block. */
export function validateProvenance(prov) {
  const reasons = [];
  if (!prov || typeof prov !== 'object') return ['missing provenance block'];
  const req = (field, predicate, msg) => {
    if (!predicate(prov[field])) reasons.push(`provenance ${field}: ${msg}`);
  };
  req('sourceCommitSha', (v) => typeof v === 'string' && FULL_SHA_RE.test(v), 'missing/invalid full git SHA');
  req('sourceTreeSha', (v) => typeof v === 'string' && FULL_SHA_RE.test(v), 'missing/invalid full git tree SHA');
  req('requestedCore', isNonEmptyString, 'missing requested core version');
  req('resolvedCore', isNonEmptyString, 'missing resolved core version');
  req('requestedReact', isNonEmptyString, 'missing requested react version');
  req('resolvedReact', isNonEmptyString, 'missing resolved react version');
  req('packageManager', isNonEmptyString, 'missing package manager identity');
  req('buildCommand', isNonEmptyString, 'missing build command');
  req('buildStatus', (v) => v === 'success', 'build did not succeed');
  // Integrity: a packed tarball or an installed bundle must carry a hash, and
  // NO workspace alias/substitution is allowed (§10).
  req('installedCoreBundleSha256', (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v), 'missing/invalid installed-bundle SHA-256');
  if (prov.workspaceAliased !== false) {
    reasons.push('provenance.workspaceAliased must be explicitly false (no workspace alias/substitution)');
  }
  // Environment (§10).
  const env = prov.environment;
  if (!env || typeof env !== 'object') {
    reasons.push('missing provenance environment');
  } else {
    for (const f of ['os', 'arch', 'nodeVersion', 'playwrightVersion', 'cpuModel', 'browserVersion', 'viewport', 'deviceScaleFactor']) {
      if (env[f] === undefined || env[f] === null || (isNonEmptyString(env[f]) === false && env[f] !== 0 && typeof env[f] !== 'number')) {
        reasons.push(`provenance environment.${f} missing`);
      }
    }
    if (!isFiniteNumber(env.cpuCount) || env.cpuCount <= 0) reasons.push('provenance environment.cpuCount missing/invalid');
  }
  return reasons;
}

/* -------------------------------------------------------------------------- */
/* Browser coverage (§11)                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Validate that every mandatory browser was attempted and records a real engine
 * version + a launch status. A launch FAILURE (launchError) is NOT success; a
 * mandatory browser that reports a launch failure makes the run INCOMPLETE unless
 * it is explicitly recorded as `qualified: false` with `blocker` — in which case
 * the overall verdict is INCOMPLETE (blocked), never QUALIFIED.
 */
export function validateBrowserCoverage(report) {
  const reasons = [];
  const browsers = report?.browsers;
  if (!browsers || typeof browsers !== 'object') return ['missing browsers block'];
  for (const name of MANDATORY_BROWSERS) {
    const b = browsers[name];
    if (!b) { reasons.push(`mandatory browser '${name}' not attempted`); continue; }
    if (b.launchError) {
      reasons.push(`mandatory browser '${name}' failed to launch: ${b.launchError}`);
      continue;
    }
    if (!isNonEmptyString(b.version)) reasons.push(`mandatory browser '${name}' missing version`);
    if (b.qualified !== true) reasons.push(`mandatory browser '${name}' not qualified (${b.blocker || 'no reason recorded'})`);
  }
  return reasons;
}

/* -------------------------------------------------------------------------- */
/* Scenario identity / duplicates (§5 negative controls 4/5/6/8)             */
/* -------------------------------------------------------------------------- */

/**
 * Validate that mandatory scenarios are present exactly once per mandatory
 * browser and that no identity is duplicated.
 */
export function validateScenarioIdentities(report, mandatoryScenarioIds) {
  const reasons = [];
  const seen = new Map();
  const scenarios = Array.isArray(report?.scenarios) ? report.scenarios : [];
  for (const s of scenarios) {
    // A scenario result is keyed by browser::id.
    const key = `${s.browser}::${s.id}`;
    seen.set(key, (seen.get(key) || 0) + 1);
    if (s.error) reasons.push(`scenario ${key} recorded an error: ${s.error}`);
  }
  for (const [key, n] of seen) {
    if (n > 1) reasons.push(`duplicate scenario identity (${n}x): ${key}`);
  }
  for (const id of mandatoryScenarioIds) {
    for (const name of MANDATORY_BROWSERS) {
      const key = `${name}::${id}`;
      if (!seen.has(key)) reasons.push(`missing mandatory scenario: ${key}`);
    }
  }
  return reasons;
}

/* -------------------------------------------------------------------------- */
/* Per-workload validation (§4, §5, §6, §7)                                   */
/* -------------------------------------------------------------------------- */

/**
 * Validate one workload result. Checks:
 *   - the result has a raw observation array (negative control 10: missing raw);
 *   - its own validity invariants all passed (failed/incomplete observations are
 *     excluded from valid counts but retained);
 *   - valid sample count meets the required minimum (negative control 6);
 *   - the declared state is consistent with the counts (a 'QUALIFIED' claim with
 *     a failed/incomplete invariant, or a timeout recorded as success, fails:
 *     negative controls 1/2/3);
 *   - the metric is finite when state is QUALIFIED.
 *
 * Returns { reasons, state } where state is the COMPUTED state (independent of
 * the claimed one).
 */
export function validateWorkload(scenario, workloadName, w) {
  const reasons = [];
  if (!w || typeof w !== 'object') {
    return { reasons: [`workload ${workloadName} missing`], state: 'BLOCKED' };
  }

  // Negative control 10: raw observations must be present.
  if (!Array.isArray(w.raw) || w.raw.length === 0) {
    reasons.push(`workload ${workloadName}: missing raw observations`);
    return { reasons, state: 'BLOCKED' };
  }

  // Negative controls 1/2/3: any recorded failure/invalid invariant/timeout-as-
  // success invalidates the workload — irrespective of the claimed state.
  const raw = w.raw;
  const failedInvariant = raw.filter((o) => o && o.valid === false);
  if (failedInvariant.length > 0) {
    reasons.push(`workload ${workloadName}: ${failedInvariant.length} observation(s) failed a functional invariant (e.g. ${failedInvariant[0].invalidReason || 'unspecified'})`);
  }
  const timeoutAsSuccess = raw.filter((o) => o && o.timedOut === true && o.valid !== false && o.state === 'QUALIFIED');
  if (timeoutAsSuccess.length > 0) {
    reasons.push(`workload ${workloadName}: a timeout was recorded as success`);
  }
  const errored = raw.filter((o) => o && o.error);
  if (errored.length > 0) {
    reasons.push(`workload ${workloadName}: ${errored.length} observation(s) errored (e.g. ${errored[0].error})`);
  }

  // Compute VALID counts independent of any claimed value.
  const valid = countValidSamples(w);
  const required = requiredValidSamples(scenario, workloadName);
  const claimedCount = w.validCount;
  if (isFiniteNumber(claimedCount) && claimedCount !== valid) {
    reasons.push(`workload ${workloadName}: claimed validCount ${claimedCount} != recomputed ${valid}`);
  }

  // Negative control 6: insufficient valid samples.
  let state;
  if (valid === 0) {
    state = 'NOT_QUALIFIED';
    reasons.push(`workload ${workloadName}: zero valid samples`);
  } else if (valid < required) {
    state = 'INCOMPLETE';
    reasons.push(`workload ${workloadName}: only ${valid} valid samples (requires ${required})`);
  } else if (errored.length > 0) {
    state = 'NOT_QUALIFIED';
  } else if (failedInvariant.length > 0) {
    state = 'NOT_QUALIFIED';
  } else {
    state = 'QUALIFIED';
  }

  // A claimed QUALIFIED state with ANY failure reason is a lie -> fail.
  if (w.state === 'QUALIFIED' && reasons.length > 0) {
    reasons.push(`workload ${workloadName}: claimed QUALIFIED but validation failed`);
    state = 'NOT_QUALIFIED';
  }
  // An UNSUPPORTED metric must be explicitly recorded (§5) and carry a reason.
  if (w.state === 'UNSUPPORTED' && !isNonEmptyString(w.unsupportedReason)) {
    reasons.push(`workload ${workloadName}: UNSUPPORTED metric without a reason`);
  }

  // The QUALIFIED metric must be finite (stats derived from valid raw).
  if (state === 'QUALIFIED') {
    if (!w.stats || !isFiniteNumber(w.stats.median)) {
      reasons.push(`workload ${workloadName}: QUALIFIED but median is not a finite number`);
    }
  }

  return { reasons, state };
}

/* -------------------------------------------------------------------------- */
/* Top-level validation (§5)                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Validate an entire evidence report. Returns:
 *   { verdict: 'QUALIFIED' | 'INCOMPLETE', reasons, details }
 *
 * `mandatoryScenarioIds` is the independent expectation of which primary
 * scenarios must exist; it is a parameter (NOT derived from the report under
 * validation) so the report cannot define its own success criteria.
 */
export function validateReport(report, { mandatoryScenarioIds = [] } = {}) {
  const reasons = [];
  if (!report || typeof report !== 'object') {
    return { verdict: 'INCOMPLETE', reasons: ['report is not an object'], details: {} };
  }

  // Provenance (§10): required for ANY qualification.
  reasons.push(...validateProvenance(report.provenance));

  // Browser coverage (§11).
  reasons.push(...validateBrowserCoverage(report));

  // Scenario identities / duplicates / missing (§5).
  reasons.push(...validateScenarioIdentities(report, mandatoryScenarioIds));

  // Per-workload correctness (§4/§6/§7).
  const scenarioById = new Map((report.scenarios || []).map((s) => [`${s.browser}::${s.id}`, s]));
  const workloadStates = {};
  for (const s of report.scenarios || []) {
    if (!s.workloads || typeof s.workloads !== 'object') continue;
    for (const [wName, w] of Object.entries(s.workloads)) {
      const res = validateWorkload(s, wName, w);
      const key = workloadIdentity(s.id, s.browser, wName);
      workloadStates[key] = res.state;
      reasons.push(...res.reasons);
    }
  }

  // Structural sanity of the raw artifact reference (§6).
  if (!report.rawArtifact || !isNonEmptyString(report.rawArtifact.location) || !/^[0-9a-f]{64}$/.test(report.rawArtifact.sha256 || '')) {
    reasons.push('missing raw-artifact reference (location + sha256) — raw observations not retained');
  }

  // §5.2 ambiguity: claimed overall QUALIFIED with any failure is impossible.
  const verdict = reasons.length === 0 ? 'QUALIFIED' : 'INCOMPLETE';

  return {
    verdict,
    reasons,
    details: {
      scenarioCount: (report.scenarios || []).length,
      workloadStates,
      qualifiedWorkloads: Object.values(workloadStates).filter((s) => s === 'QUALIFIED').length,
      failedWorkloads: Object.values(workloadStates).filter((s) => s === 'NOT_QUALIFIED' || s === 'INCOMPLETE').length,
      scenarioByIdSize: scenarioById.size,
    },
  };
}

/** Map the internal verdict to the exact §20 report string. */
export function verdictString(verdict) {
  return verdict === 'QUALIFIED' ? VERDICT_QUALIFIED : VERDICT_INCOMPLETE;
}
