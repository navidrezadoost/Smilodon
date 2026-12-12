#!/usr/bin/env node
/* eslint-env node */
/**
 * SM-200-SPARSE-PROJECTION-01-R2 §8 — fail-closed hosted-qualification aggregator.
 *
 * The hosted workflow (`.github/workflows/sm200-hosted-qualification.yml`) runs one matrix leg per
 * browser engine and uploads one evidence file per (engine, phase). This script is the single gate:
 * it reads every uploaded candidate + negative-control record, enforces that ALL expected
 * (engine × size × scenario) evidence is present AND passing, and emits one aggregate JSON + exit
 * code. It NEVER infers a pass from a missing, partial, skipped, or BLOCKED record — the default is
 * FAIL.
 *
 * Evidence is matched by explicit `--candidate <engine>=<path>` / `--negative-control <engine>=<path>`
 * pairs so the gate is independent of how the workflow happens to name files. When a pair is not
 * supplied for an expected engine, that engine is treated as MISSING (FAIL) — this is what makes a
 * skipped matrix leg or a failed artifact download fail the gate rather than silently pass.
 *
 * Acceptance (candidate, per engine):
 *   - verdict === 'PASS'
 *   - every (size ∈ --sizes) × (scenario ∈ flat,grouped) stage is present, ok === true,
 *     cleanedUp === true, and no page errors.
 *   - provenance block is complete (provenanceGaps empty) — see provenance.mjs.
 *
 * Acceptance (negative control, per engine):
 *   - verdict === 'PASS', OR
 *   - verdict === 'INCONCLUSIVE' AND the engine is named in --allow-inconclusive-negative-control
 *     (WebKit's floor is unmeasured, so an honest INCONCLUSIVE — never a fabricated pass — is
 *     permitted, and is surfaced as such in the aggregate). FAIL/BLOCKED/MISSING → gate failure.
 *
 * A Node-side negative control (published-node-control.mjs) may be supplied via --published-node
 * <path>; when present it must PASS.
 *
 * Usage:
 *   node aggregate-qualification.mjs \
 *     --sizes 100000,250000 \
 *     --candidate chromium=ev/candidate-chromium.json \
 *     --candidate firefox=ev/candidate-firefox.json \
 *     --negative-control chromium=ev/negative-control-chromium.json \
 *     --negative-control firefox=ev/negative-control-firefox.json \
 *     --allow-inconclusive-negative-control webkit \
 *     [--published-node ev/published-node.json] \
 *     [--out aggregate-verdict.json]
 *
 * Exit: 0 = PASS, 1 = FAIL, 3 = INCONCLUSIVE (only when the sole deduction is an allowed-suppressed
 * negative control that could not be resolved — still non-zero so the run is never mislabelled PASS),
 * 2 = usage/IO error.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildProvenance, provenanceGaps } from './provenance.mjs';

const SCENARIOS = ['flat', 'grouped'];

function usage(msg) {
  console.error(`[aggregate] ${msg}`);
  console.error(
    'usage: node aggregate-qualification.mjs --sizes 100000,250000 ' +
      '--candidate <engine>=<path> [--negative-control <engine>=<path>] ' +
      '[--allow-inconclusive-negative-control webkit] [--published-node <path>] [--out <path>]',
  );
  process.exit(2);
}

/** Parse repeated `--flag <engine>=<path>` pairs into a Map(engine → absolute path). */
function parsePairs(args, flag) {
  const out = new Map();
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === flag) {
      const v = args[i + 1];
      if (!v || !v.includes('=')) usage(`${flag} expects <engine>=<path> (got ${JSON.stringify(v)})`);
      const eq = v.indexOf('=');
      const engine = v.slice(0, eq).trim();
      const path = v.slice(eq + 1).trim();
      if (!engine || !path) usage(`${flag} expects <engine>=<path> (got ${JSON.stringify(v)})`);
      out.set(engine, resolve(path));
    }
  }
  return out;
}

function optValue(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : null;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Validate a candidate evidence file for one engine. Returns { ok, notes[] }. */
function checkCandidate(file, sizes) {
  const notes = [];
  if (!file || !existsSync(file)) return { ok: false, notes: ['candidate evidence MISSING'] };
  let rec;
  try {
    rec = readJson(file);
  } catch (e) {
    return { ok: false, notes: [`candidate evidence unreadable: ${e.message}`] };
  }
  if (rec.verdict !== 'PASS') notes.push(`verdict is ${rec.verdict}, expected PASS`);
  // Provenance completeness (§7): a candidate with an incomplete provenance block cannot be attributed
  // to a commit/run/browser and is rejected.
  const gaps = provenanceGaps(rec.provenance);
  if (gaps.length) notes.push(`incomplete provenance: ${gaps.join(', ')}`);
  if (rec.pageErrors && rec.pageErrors.length) notes.push(`${rec.pageErrors.length} page error(s)`);
  // Exact (size × scenario) inventory, each stage passing and cleanup verified.
  const stages = Array.isArray(rec.stages) ? rec.stages : [];
  const byKey = new Map(stages.map((s) => [`${s.n}:${s.kind}`, s]));
  for (const n of sizes) {
    for (const kind of SCENARIOS) {
      const k = `${n}:${kind}`;
      const s = byKey.get(k);
      if (!s) {
        notes.push(`candidate stage ${k} MISSING`);
        continue;
      }
      if (s.ok !== true) notes.push(`candidate stage ${k} not ok${s.error ? ' (' + JSON.stringify(s.error).slice(0, 120) + ')' : ''}`);
      if (s.cleanedUp !== true) notes.push(`candidate stage ${k} cleanup not verified`);
    }
  }
  return { ok: notes.length === 0, notes, browser: rec.browser || null, identity: rec.identity || null };
}

/** Validate a negative-control evidence file for one engine. */
function checkNegativeControl(file, sizeList, allowInconclusive) {
  const notes = [];
  if (!file || !existsSync(file)) return { ok: false, status: 'MISSING', notes: ['negative-control evidence MISSING'] };
  let rec;
  try {
    rec = readJson(file);
  } catch (e) {
    return { ok: false, status: 'UNREADABLE', notes: [`negative-control evidence unreadable: ${e.message}`] };
  }
  const allow = allowInconclusive.has(rec.browser);
  if (rec.verdict === 'PASS') {
    // Cross-check the floor used, if the engine's floor is known.
    const gaps = provenanceGaps(rec.provenance);
    if (gaps.length) notes.push(`incomplete provenance: ${gaps.join(', ')}`);
    return { ok: notes.length === 0, status: 'PASS', notes, floor: rec.floor ?? null, floorKnown: rec.floorKnown ?? null };
  }
  if (rec.verdict === 'INCONCLUSIVE' && allow) {
    // Honest, explicitly-permitted INCONCLUSIVE (e.g. WebKit floor not established within budget). The
    // gate does NOT fail, but the aggregate records that the negative control is unresolved.
    return { ok: true, status: 'INCONCLUSIVE_ALLOWED', notes: rec.reason ? [rec.reason] : [], floor: rec.floor ?? null, floorKnown: false };
  }
  notes.push(`verdict is ${rec.verdict}${rec.reason ? ' (' + rec.reason + ')' : ''}`);
  return { ok: false, status: rec.verdict || 'UNKNOWN', notes, floor: rec.floor ?? null, floorKnown: rec.floorKnown ?? null };
}

function main() {
  const args = process.argv.slice(2);
  const sizes = (optValue(args, '--sizes') || '100000,250000')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (!sizes.length) usage('--sizes resolved to no valid sizes');

  const candidateFiles = parsePairs(args, '--candidate');
  const negativeFiles = parsePairs(args, '--negative-control');
  if (candidateFiles.size === 0) usage('at least one --candidate <engine>=<path> is required');

  const allowInconclusive = new Set(
    (optValue(args, '--allow-inconclusive-negative-control') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const publishedNodePath = optValue(args, '--published-node');
  const outPath = resolve(optValue(args, '--out') || 'aggregate-verdict.json');

  // The engines the gate expects = those with a candidate record. Every such engine MUST also have a
  // negative-control record (missing ⇒ FAIL) — a candidate-only run does not settle the negative
  // control.
  const engines = [...candidateFiles.keys()].sort();

  const candidates = {};
  const negativeControls = {};
  const failures = [];
  const allowedInconclusive = [];

  for (const engine of engines) {
    const c = checkCandidate(candidateFiles.get(engine), sizes);
    candidates[engine] = { pass: c.ok, notes: c.notes, browser: c.browser };
    if (!c.ok) failures.push(`${engine}: candidate — ${c.notes.join('; ')}`);

    const nc = checkNegativeControl(negativeFiles.get(engine), sizes, allowInconclusive);
    negativeControls[engine] = { pass: nc.ok, status: nc.status, noteList: nc.notes, floor: nc.floor, floorKnown: nc.floorKnown };
    if (!nc.ok) failures.push(`${engine}: negative-control — ${nc.notes.join('; ')}`);
    if (nc.status === 'INCONCLUSIVE_ALLOWED') allowedInconclusive.push(engine);
  }

  // Node-side negative control (optional, but must pass when supplied).
  let publishedNode = null;
  if (publishedNodePath) {
    const p = resolve(publishedNodePath);
    if (!existsSync(p)) {
      failures.push('published-node: evidence MISSING');
      publishedNode = { pass: false, notes: ['evidence MISSING'] };
    } else {
      let rec;
      try {
        rec = readJson(p);
      } catch (e) {
        failures.push(`published-node: unreadable — ${e.message}`);
        rec = null;
      }
      if (rec) {
        const gaps = provenanceGaps(rec.provenance);
        if (gaps.length) failures.push(`published-node: incomplete provenance — ${gaps.join(', ')}`);
        const pass = rec.verdict === 'PASS' && gaps.length === 0;
        publishedNode = { pass, verdict: rec.verdict, identity: rec.identity || null };
        if (!pass) failures.push(`published-node: verdict is ${rec.verdict}, expected PASS`);
      }
    }
  }

  // Aggregate verdict — fail-closed. INCONCLUSIVE at the aggregate level only if the SOLE reason for
  // any non-pass is an allowed-but-unresolved negative control (i.e. `failures` is empty but some
  // engine's negative control is INCONCLUSIVE_ALLOWED). That is still non-zero so the run is never
  // mislabelled PASS.
  let verdict;
  if (failures.length > 0) verdict = 'FAIL';
  else if (allowedInconclusive.length > 0) verdict = 'INCONCLUSIVE';
  else verdict = 'PASS';

  const summary = {
    task: 'SM-200-SPARSE-PROJECTION-01',
    mode: 'aggregate',
    sizes,
    engines,
    allowInconclusiveNegativeControl: [...allowInconclusive],
    candidates,
    negativeControls,
    publishedNode,
    allowedInconclusive,
    failures,
    verdict,
    provenance: buildProvenance(),
    date: new Date().toISOString(),
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(summary, null, 2));

  console.log('\n[aggregate] ── SM-200-R2 hosted qualification ──');
  for (const engine of engines) {
    const cand = candidates[engine];
    const nc = negativeControls[engine];
    console.log(
      `  ${engine.padEnd(8)} candidate=${cand.pass ? 'PASS' : 'FAIL'}  negative-control=${nc.status}` +
        (nc.floorKnown ? ` (floor ${nc.floor})` : ''),
    );
  }
  if (publishedNode) console.log(`  published-node: ${publishedNode.pass ? 'PASS' : 'FAIL'}`);

  if (failures.length) {
    console.error(`\n[aggregate] FAIL (${failures.length}):`);
    for (const f of failures) console.error('  - ' + f);
  }
  console.log(`\n[aggregate] VERDICT: ${verdict} → ${outPath}`);

  process.exit(verdict === 'PASS' ? 0 : verdict === 'INCONCLUSIVE' ? 3 : 1);
}

main();
