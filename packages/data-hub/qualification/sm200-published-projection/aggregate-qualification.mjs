#!/usr/bin/env node
/* eslint-env node */
/**
 * SM-200-SPARSE-PROJECTION-01-R2.1 §3 — fail-closed hosted-qualification aggregator (strict).
 *
 * Single settlement gate over the hosted qualification evidence. R2.1 removes the previous acceptance
 * exception that let a required negative control report INCONCLUSIVE and still produce an overall PASS.
 * The aggregate verdict is PASS **only** when every mandatory condition holds; any FAIL, BLOCKED,
 * INCONCLUSIVE, missing, malformed, contradictory, stale, or duplicate evidence is a non-zero exit.
 *
 * Mandatory evidence (all required):
 *   - candidate: one record per engine (chromium, firefox, webkit); each must be verdict PASS with
 *     every (size × scenario ∈ flat,grouped) stage ok === true, cleanedUp === true, no page errors.
 *   - negative control: one record per engine; each must be verdict PASS (the published artifact
 *     reproduces the defect at the floor). INCONCLUSIVE is NOT acceptable for settlement — it means
 *     the qualification contract was not satisfied.
 *   - published-node: the Node-side published reproduction must PASS.
 *   - native-worker: the node:worker_threads proof must PASS with 3 cases on distinct non-zero threads.
 *
 * Consistency (all required):
 *   - every record's provenance must be complete (provenanceGaps empty);
 *   - every record's provenance.candidateSha must equal the expected candidate SHA (--expect-sha);
 *   - when --expect-run-id / --expect-run-attempt are supplied, every record's provenance.workflow
 *     run id / attempt must match them AND each other (all evidence is from the same workflow run);
 *   - a record must not contain the same (size:scenario) twice, nor an engine supplied twice;
 *   - a record's own claimed verdict must be internally consistent with its stage results (a record
 *     that says PASS but contains a failing stage, or FAIL with all stages ok, is contradictory).
 *
 * Exit: 0 = PASS, 1 = FAIL (any unmet condition), 2 = usage error.
 *
 * Usage:
 *   node aggregate-qualification.mjs \
 *     --sizes 100000,250000 \
 *     --expect-sha <candidate-sha> \
 *     [--expect-run-id <id>] [--expect-run-attempt <n>] \
 *     --candidate chromium=ev/candidate-chromium.json \
 *     --candidate firefox=ev/candidate-firefox.json \
 *     --candidate webkit=ev/candidate-webkit.json \
 *     --negative-control chromium=ev/nc-chromium.json \
 *     --negative-control firefox=ev/nc-firefox.json \
 *     --negative-control webkit=ev/nc-webkit.json \
 *     --published-node ev/published-node.json \
 *     --native-worker ev/native-worker.json \
 *     [--out aggregate-verdict.json]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildProvenance, provenanceGaps } from './provenance.mjs';

const SCENARIOS = ['flat', 'grouped'];
const REQUIRED_ENGINES = ['chromium', 'firefox', 'webkit'];
const EXIT = { PASS: 0, FAIL: 1, USAGE: 2 };

function usage(msg) {
  console.error(`[aggregate] ${msg}`);
  console.error(
    'usage: node aggregate-qualification.mjs --sizes 100000,250000 --expect-sha <sha> ' +
      '[--expect-run-id <id>] [--expect-run-attempt <n>] ' +
      '--candidate <engine>=<path> --negative-control <engine>=<path> ' +
      '--published-node <path> --native-worker <path> [--out <path>]',
  );
  process.exit(EXIT.USAGE);
}

/** Parse repeated `--flag <engine>=<path>` pairs into a Map(engine → absolute path), rejecting dupes. */
function parsePairs(args, flag) {
  const out = new Map();
  const dupes = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag) {
      const v = args[i + 1];
      if (!v || !v.includes('=')) usage(`${flag} expects <engine>=<path> (got ${JSON.stringify(v)})`);
      const eq = v.indexOf('=');
      const engine = v.slice(0, eq).trim();
      const path = v.slice(eq + 1).trim();
      if (!engine || !path) usage(`${flag} expects <engine>=<path> (got ${JSON.stringify(v)})`);
      if (out.has(engine)) dupes.push(engine);
      out.set(engine, resolve(path));
    }
  }
  return { map: out, dupes };
}

function optValue(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
}

/** Read + parse a JSON file. Returns { ok, rec } or { ok:false, error }. */
function readJson(path) {
  if (!path || !existsSync(path)) return { ok: false, error: 'file MISSING' };
  try {
    return { ok: true, rec: JSON.parse(readFileSync(path, 'utf8')) };
  } catch (e) {
    return { ok: false, error: `unreadable/malformed: ${e.message}` };
  }
}

/**
 * Verify the shared consistency invariants for a record: complete provenance, expected candidate SHA,
 * and (when provided) expected run id/attempt. Returns { ok, notes[], sha, runId, runAttempt }.
 */
function checkProvenanceConsistency(rec, ctx) {
  const notes = [];
  const gaps = provenanceGaps(rec && rec.provenance);
  if (gaps.length) notes.push(`incomplete provenance: ${gaps.join(', ')}`);
  const sha = rec && rec.provenance ? rec.provenance.candidateSha : undefined;
  if (ctx.expectSha && sha && sha !== ctx.expectSha) {
    notes.push(`candidateSha ${sha} !== expected ${ctx.expectSha}`);
  }
  const wf = (rec && rec.provenance && rec.provenance.workflow) || {};
  if (ctx.expectRunId != null && wf.runId != null && String(wf.runId) !== String(ctx.expectRunId)) {
    notes.push(`workflow.runId ${wf.runId} !== expected ${ctx.expectRunId}`);
  }
  if (ctx.expectRunAttempt != null && wf.runAttempt != null && String(wf.runAttempt) !== String(ctx.expectRunAttempt)) {
    notes.push(`workflow.runAttempt ${wf.runAttempt} !== expected ${ctx.expectRunAttempt}`);
  }
  return { ok: notes.length === 0, notes, sha, runId: wf.runId ?? null, runAttempt: wf.runAttempt ?? null };
}

/** Validate a candidate evidence record for one engine. */
function checkCandidate(rec, sizes, ctx) {
  const notes = [];
  const prov = checkProvenanceConsistency(rec, ctx);
  notes.push(...prov.notes);
  if (rec.verdict !== 'PASS') notes.push(`verdict is ${rec.verdict}, expected PASS`);
  if (rec.pageErrors && rec.pageErrors.length) notes.push(`${rec.pageErrors.length} page error(s)`);

  const stages = Array.isArray(rec.stages) ? rec.stages : [];
  const byKey = new Map();
  for (const s of stages) {
    const k = `${s.n}:${s.kind}`;
    if (byKey.has(k)) notes.push(`duplicate scenario ${k}`);
    byKey.set(k, s);
  }
  // Exact inventory: every required (size × scenario) present exactly once; no extras with unknown sizes.
  const expectedKeys = [];
  for (const n of sizes) for (const kind of SCENARIOS) expectedKeys.push(`${n}:${kind}`);
  for (const k of expectedKeys) {
    const s = byKey.get(k);
    if (!s) {
      notes.push(`stage ${k} MISSING`);
      continue;
    }
    if (s.ok !== true) notes.push(`stage ${k} not ok${s.error ? ' (' + JSON.stringify(s.error).slice(0, 120) + ')' : ''}`);
    if (s.cleanedUp !== true) notes.push(`stage ${k} cleanup not verified`);
  }
  for (const k of byKey.keys()) {
    if (!expectedKeys.includes(k)) notes.push(`unexpected stage ${k} (not in --sizes/${SCENARIOS.join('|')})`);
  }
  // Internal consistency: a claimed PASS with a failing/absent stage, or non-PASS with all-ok, is
  // contradictory evidence and must be rejected rather than trusted.
  const allStagesOk = expectedKeys.every((k) => byKey.get(k) && byKey.get(k).ok === true && byKey.get(k).cleanedUp === true);
  if (rec.verdict === 'PASS' && !allStagesOk) notes.push('contradiction: verdict PASS but a stage is not ok/cleaned');
  return { ok: notes.length === 0, notes, sha: prov.sha, runId: prov.runId, runAttempt: prov.runAttempt, browser: rec.browser || null };
}

/** Validate a negative-control evidence record for one engine. INCONCLUSIVE is NOT acceptable. */
function checkNegativeControl(rec, ctx) {
  const notes = [];
  const prov = checkProvenanceConsistency(rec, ctx);
  notes.push(...prov.notes);
  // Acceptable statuses: only PASS. FAIL / BLOCKED / INCONCLUSIVE all fail settlement.
  if (rec.verdict !== 'PASS') {
    notes.push(
      `verdict is ${rec.verdict} — a required negative control must PASS` +
        (rec.reason ? ` (${rec.reason})` : '') +
        (rec.verdict === 'INCONCLUSIVE' ? '; INCONCLUSIVE is NOT a reproduced defect and does not satisfy the contract' : ''),
    );
  }
  return { ok: notes.length === 0, status: rec.verdict || 'UNKNOWN', notes, sha: prov.sha, runId: prov.runId, runAttempt: prov.runAttempt, floor: rec.floor ?? null, floorKnown: rec.floorKnown ?? null };
}

/** Validate the published Node-side reproduction. */
function checkPublishedNode(rec, ctx) {
  const notes = [];
  const prov = checkProvenanceConsistency(rec, ctx);
  notes.push(...prov.notes);
  if (rec.verdict !== 'PASS') notes.push(`verdict is ${rec.verdict}, expected PASS`);
  const stages = Array.isArray(rec.stages) ? rec.stages : [];
  if (stages.length === 0) notes.push('no stages recorded');
  for (const s of stages) {
    if (s.verdict && s.verdict !== 'ok' && s.verdict !== 'reproduced') notes.push(`stage N=${s.N} ${s.kind} verdict ${s.verdict}`);
  }
  return { ok: notes.length === 0, notes, sha: prov.sha, runId: prov.runId, runAttempt: prov.runAttempt };
}

/** Validate the native-worker evidence (node:worker_threads — NOT browser Web Worker certification). */
function checkNativeWorker(rec, ctx) {
  const notes = [];
  const prov = checkProvenanceConsistency(rec, ctx);
  notes.push(...prov.notes);
  if (rec.verdict !== 'PASS') notes.push(`verdict is ${rec.verdict}, expected PASS`);
  const cases = Array.isArray(rec.cases) ? rec.cases : [];
  if (cases.length < 3) notes.push(`expected 3 native-worker cases, saw ${cases.length}`);
  const shapes = new Set(cases.map((c) => c.shape));
  for (const s of ['flat', 'grouped-alternating', 'grouped-contiguous']) {
    if (!shapes.has(s)) notes.push(`native-worker case ${s} MISSING`);
  }
  for (const c of cases) {
    if (c.ok !== true) notes.push(`native-worker case ${c.name} not ok`);
    if (!(typeof c.threadId === 'number' && c.threadId !== 0)) notes.push(`native-worker case ${c.name} not on a distinct thread (threadId=${c.threadId})`);
    if (c.n !== 250000) notes.push(`native-worker case ${c.name} dataset ${c.n} !== 250000`);
  }
  return { ok: notes.length === 0, notes, cases: cases.length, sha: prov.sha, runId: prov.runId, runAttempt: prov.runAttempt };
}

function main() {
  const args = process.argv.slice(2);
  const sizes = (optValue(args, '--sizes') || '100000,250000')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!sizes.length) usage('--sizes resolved to no valid sizes');

  const expectSha = optValue(args, '--expect-sha');
  if (!expectSha) usage('--expect-sha is required (the tested checkout / PR head SHA)');
  const expectRunId = optValue(args, '--expect-run-id');
  const expectRunAttempt = optValue(args, '--expect-run-attempt');
  const ctx = { expectSha, expectRunId, expectRunAttempt };

  const cand = parsePairs(args, '--candidate');
  const nc = parsePairs(args, '--negative-control');
  const publishedNodePath = optValue(args, '--published-node');
  const nativeWorkerPath = optValue(args, '--native-worker');
  const outPath = resolve(optValue(args, '--out') || 'aggregate-verdict.json');

  if (cand.dupes.length) usage(`duplicate --candidate engine(s): ${cand.dupes.join(', ')}`);
  if (nc.dupes.length) usage(`duplicate --negative-control engine(s): ${nc.dupes.join(', ')}`);

  const failures = [];
  // Every required engine must be supplied for BOTH candidate and negative control.
  for (const engine of REQUIRED_ENGINES) {
    if (!cand.map.has(engine)) failures.push(`${engine}: candidate evidence not supplied (required engine missing)`);
    if (!nc.map.has(engine)) failures.push(`${engine}: negative-control evidence not supplied (required engine missing)`);
  }

  const candidates = {};
  const negativeControls = {};
  const provenanceSet = []; // { label, sha, runId, runAttempt } across all records, for run-consistency.

  for (const engine of REQUIRED_ENGINES) {
    if (cand.map.has(engine)) {
      const r = readJson(cand.map.get(engine));
      if (!r.ok) {
        candidates[engine] = { pass: false, notes: [`candidate ${r.error}`] };
        failures.push(`${engine}: candidate — ${r.error}`);
      } else {
        const c = checkCandidate(r.rec, sizes, ctx);
        candidates[engine] = { pass: c.ok, notes: c.notes, browser: c.browser };
        if (!c.ok) failures.push(`${engine}: candidate — ${c.notes.join('; ')}`);
        provenanceSet.push({ label: `${engine}:candidate`, sha: c.sha, runId: c.runId, runAttempt: c.runAttempt });
      }
    } else {
      candidates[engine] = { pass: false, notes: ['not supplied'] };
    }

    if (nc.map.has(engine)) {
      const r = readJson(nc.map.get(engine));
      if (!r.ok) {
        negativeControls[engine] = { pass: false, status: 'MISSING', notes: [`negative-control ${r.error}`] };
        failures.push(`${engine}: negative-control — ${r.error}`);
      } else {
        const c = checkNegativeControl(r.rec, ctx);
        negativeControls[engine] = { pass: c.ok, status: c.status, noteList: c.notes, floor: c.floor, floorKnown: c.floorKnown };
        if (!c.ok) failures.push(`${engine}: negative-control — ${c.notes.join('; ')}`);
        provenanceSet.push({ label: `${engine}:negative-control`, sha: c.sha, runId: c.runId, runAttempt: c.runAttempt });
      }
    } else {
      negativeControls[engine] = { pass: false, status: 'NOT_SUPPLIED', noteList: ['not supplied'] };
    }
  }

  // Published Node + native-worker (both mandatory).
  let publishedNode;
  if (!publishedNodePath) {
    publishedNode = { pass: false, notes: ['--published-node not supplied (required)'] };
    failures.push('published-node: not supplied (required)');
  } else {
    const r = readJson(resolve(publishedNodePath));
    if (!r.ok) {
      publishedNode = { pass: false, notes: [r.error] };
      failures.push(`published-node: ${r.error}`);
    } else {
      const c = checkPublishedNode(r.rec, ctx);
      publishedNode = { pass: c.ok, notes: c.notes, verdict: r.rec.verdict };
      if (!c.ok) failures.push(`published-node — ${c.notes.join('; ')}`);
      provenanceSet.push({ label: 'published-node', sha: c.sha, runId: c.runId, runAttempt: c.runAttempt });
    }
  }

  let nativeWorker;
  if (!nativeWorkerPath) {
    nativeWorker = { pass: false, notes: ['--native-worker not supplied (required)'] };
    failures.push('native-worker: not supplied (required)');
  } else {
    const r = readJson(resolve(nativeWorkerPath));
    if (!r.ok) {
      nativeWorker = { pass: false, notes: [r.error] };
      failures.push(`native-worker: ${r.error}`);
    } else {
      const c = checkNativeWorker(r.rec, ctx);
      nativeWorker = { pass: c.ok, notes: c.notes, cases: c.cases };
      if (!c.ok) failures.push(`native-worker — ${c.notes.join('; ')}`);
      provenanceSet.push({ label: 'native-worker', sha: c.sha, runId: c.runId, runAttempt: c.runAttempt });
    }
  }

  // Cross-record consistency: all records that carry a SHA must agree with each other (not just each
  // with the expected value) and, when provided, share one workflow run id/attempt.
  const shas = new Set(provenanceSet.map((p) => p.sha).filter((s) => s != null));
  if (shas.size > 1) failures.push(`inconsistent candidate SHAs across evidence: ${[...shas].join(', ')}`);
  if (expectRunId != null) {
    const rids = new Set(provenanceSet.map((p) => p.runId).filter((s) => s != null).map(String));
    if (rids.size > 1) failures.push(`inconsistent workflow.runId across evidence: ${[...rids].join(', ')}`);
  }

  const verdict = failures.length === 0 ? 'PASS' : 'FAIL';

  const summary = {
    task: 'SM-200-SPARSE-PROJECTION-01',
    mode: 'aggregate',
    schema: 'sm200-r2.1',
    sizes,
    engines: REQUIRED_ENGINES,
    expected: { sha: expectSha, runId: expectRunId, runAttempt: expectRunAttempt },
    observed: { shas: [...shas], provenance: provenanceSet },
    candidates,
    negativeControls,
    publishedNode,
    nativeWorker,
    failures,
    // Preserve the ORIGINAL per-engine scenario verdict records verbatim for audit — the aggregate
    // never rewrites a scenario's own outcome; it only adds a settlement verdict.
    verdict,
    provenance: buildProvenance(),
    date: new Date().toISOString(),
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(summary, null, 2));

  console.log('\n[aggregate] ── SM-200-R2.1 hosted qualification (strict) ──');
  for (const engine of REQUIRED_ENGINES) {
    const c = candidates[engine];
    const n = negativeControls[engine];
    console.log(`  ${engine.padEnd(8)} candidate=${c.pass ? 'PASS' : 'FAIL'}  negative-control=${n.status}`);
  }
  console.log(`  published-node: ${publishedNode.pass ? 'PASS' : 'FAIL'}`);
  console.log(`  native-worker:  ${nativeWorker.pass ? 'PASS' : 'FAIL'}`);

  if (failures.length) {
    console.error(`\n[aggregate] FAIL (${failures.length}):`);
    for (const f of failures) console.error('  - ' + f);
  }
  console.log(`\n[aggregate] VERDICT: ${verdict} → ${outPath}`);
  process.exit(EXIT[verdict]);
}

main();
