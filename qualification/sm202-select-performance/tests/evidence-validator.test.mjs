// SM-202 A-R1 §5 — negative controls for the fail-closed evidence validator.
//
// The validator is the last line of defence between a benchmark run and a
// performance claim. Each of the 10 mandated negative controls (§5) must be
// REJECTED, and a clean positive fixture must PASS. If any control below ever
// passes validation, the validator has a hole.
//
// Controls:
//   1 finite duration + failed convergence
//   2 duplicate callbacks
//   3 incorrect selected identity
//   4 missing mandatory scenario
//   5 insufficient valid samples
//   6 missing package provenance
//   7 duplicate scenario identity
//   8 missing raw observations
//   9 browser launch failure recorded as success
//  10 timeout recorded as success
// (Plus a positive control that a correct report QUALIFIES.)

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateReport,
  verdictString,
  VERDICT_QUALIFIED,
  VERDICT_INCOMPLETE,
  MANDATORY_BROWSERS,
} from '../validate-evidence.mjs';

const COMMIT = 'a'.repeat(40);
const TREE = 'b'.repeat(40);
const SHA256 = 'c'.repeat(64);

/** Build a §10-valid provenance block. */
function prov() {
  return {
    sourceCommitSha: COMMIT,
    sourceTreeSha: TREE,
    requestedCore: '1.25.2',
    resolvedCore: '1.25.2',
    requestedReact: '1.16.0',
    resolvedReact: '1.16.0',
    packageManager: 'npm@11.0.0',
    buildCommand: 'npm run build -w @smilodon/core',
    buildStatus: 'success',
    installedCoreBundleSha256: SHA256,
    workspaceAliased: false,
    environment: {
      os: 'linux', arch: 'x64', nodeVersion: 'v24.13.1', playwrightVersion: '1.59.1',
      cpuModel: 'Ryzen 9 7845HX', cpuCount: 24, browserVersion: 'chromium-1200',
      viewport: '1280x800', deviceScaleFactor: 1,
    },
  };
}

/** One valid observation. */
function obs(durationMs = 10) {
  return { warmup: false, valid: true, timedOut: false, durationMs, state: 'QUALIFIED' };
}

/** Build `n` valid measured observations. */
function obsN(n, fn = obs) {
  return Array.from({ length: n }, () => fn());
}

/** A workload with `valid` valid samples and given claimed state. */
function workload(validCount, { state = 'QUALIFIED', extra = {} } = {}) {
  const raw = obsN(validCount);
  return { state, raw, validCount, stats: { median: 10, p95: 12, min: 9, max: 20, count: validCount, invalid: 0 }, ...extra };
}

/** A full-qualifying scenario for a browser/size. */
function scenario(id, browser, size, workloads) {
  return { id, browser, mount: { size }, workloads };
}

/** A clean report that should QUALIFY. */
function cleanReport() {
  const mandatory = [];
  const scenarios = [];
  for (const b of MANDATORY_BROWSERS) {
    // one mandatory primary scenario id, with all its workloads valid
    const id = 'native-single-1000';
    mandatory.push(id);
    scenarios.push(scenario(id, b, 1000, {
      mount: workload(30),
      coldOpen: workload(100),
      warmReopen: workload(100),
      select: workload(100),
      keyboard: workload(30),
      domGrowth: { state: 'QUALIFIED', raw: [{ valid: true, durationMs: 1 }], validCount: 1, stats: { median: 1 } },
    }));
  }
  return {
    provenance: prov(),
    browsers: Object.fromEntries(MANDATORY_BROWSERS.map((b) => [b, { version: `${b}-1200`, qualified: true, launchError: null }])),
    scenarios,
    rawArtifact: { location: '/external/sm202/raw.jsonl', sha256: SHA256 },
    _mandatory: [...new Set(mandatory)],
  };
}

function validate(report) {
  const { _mandatory, ...rest } = report;
  return validateReport(rest, { mandatoryScenarioIds: _mandatory });
}

/* -------------------------------------------------------------------------- */

test('positive control: a clean report QUALIFIES', () => {
  const r = validate(cleanReport());
  assert.equal(r.verdict, 'QUALIFIED', JSON.stringify(r.reasons));
  assert.equal(verdictString(r.verdict), VERDICT_QUALIFIED);
});

test('negative control 1: finite duration + failed convergence is rejected', () => {
  const rep = cleanReport();
  rep.scenarios[0].workloads.select.raw[0] = { warmup: false, valid: false, invalidReason: 'convergence failed', timedOut: false, durationMs: 10, state: 'QUALIFIED' };
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /failed a functional invariant/.test(x)));
});

test('negative control 2: duplicate callbacks is rejected', () => {
  const rep = cleanReport();
  rep.scenarios[0].workloads.select.raw[0] = { warmup: false, valid: false, invalidReason: 'expected exactly 1 change callback, got 2', durationMs: 10, state: 'QUALIFIED' };
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
});

test('negative control 3: incorrect selected identity is rejected', () => {
  const rep = cleanReport();
  rep.scenarios[0].workloads.select.raw[0] = { warmup: false, valid: false, invalidReason: 'selection does not include expected value 42', durationMs: 10, state: 'QUALIFIED' };
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
});

test('negative control 4: missing mandatory scenario is rejected', () => {
  const rep = cleanReport();
  rep.scenarios = rep.scenarios.filter((s) => !(s.browser === 'webkit'));
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /missing mandatory scenario: webkit::native-single-1000/.test(x)));
});

test('negative control 5: insufficient valid samples is rejected', () => {
  const rep = cleanReport();
  rep.scenarios[0].workloads.coldOpen = workload(10); // principal requires 100
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /only 10 valid samples/.test(x)));
});

test('negative control 6: missing package provenance is rejected', () => {
  const rep = cleanReport();
  delete rep.provenance;
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /missing provenance/.test(x)));
});

test('negative control 7: duplicate scenario identity is rejected', () => {
  const rep = cleanReport();
  rep.scenarios.push({ ...rep.scenarios[0] });
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /duplicate scenario identity/.test(x)));
});

test('negative control 8: missing raw observations is rejected', () => {
  const rep = cleanReport();
  rep.scenarios[0].workloads.mount.raw = [];
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /missing raw observations/.test(x)));
});

test('negative control 9: browser launch failure as success is rejected', () => {
  const rep = cleanReport();
  rep.browsers.webkit = { version: null, qualified: true, launchError: 'WebKit missing libicu74' };
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /failed to launch/.test(x)));
});

test('negative control 10: timeout recorded as success is rejected', () => {
  const rep = cleanReport();
  rep.scenarios[0].workloads.coldOpen.raw[0] = { warmup: false, valid: true, timedOut: true, durationMs: 30000, state: 'QUALIFIED' };
  const r = validate(rep);
  assert.equal(r.verdict, 'INCOMPLETE');
  assert.ok(r.reasons.some((x) => /timeout was recorded as success/.test(x)));
});

test('verdict strings are the exact §20 strings', () => {
  assert.equal(VERDICT_QUALIFIED, 'SM-202-A-R1 — BENCHMARK INTEGRITY AND CAUSAL ATTRIBUTION QUALIFIED');
  assert.equal(VERDICT_INCOMPLETE, 'SM-202-A-R1 — PERFORMANCE QUALIFICATION INCOMPLETE');
});
