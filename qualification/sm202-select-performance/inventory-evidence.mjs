/**
 * SM-202 A-R1-EXEC-002 — evidence inventory (§3).
 *
 * Reads every immutable run artifact under results/ (NOT `*-latest.json`,
 * which is non-authoritative) and produces a machine-readable inventory that
 * classifies every (target, browser, scenario) cell as one of:
 *
 *   QUALIFIED    — a single run artifact recorded a scenario with every
 *                  workload passing validation independently.
 *   PARTIAL      — scenario present but at least one workload INCOMPLETE
 *                  (insufficient valid samples) or the run did not finish.
 *   INVALID      — a workload recorded a failed invariant / error / timeout-
 *                  as-success.
 *   MISSING      — no artifact has ever recorded this cell.
 *   UNVERIFIABLE — present, but provenance or raw artifact cannot be verified
 *                  (e.g. missing raw sha, mismatched source).
 *
 * Usage: node inventory-evidence.mjs [--out <path>]
 */
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWorkload, requiredValidSamples, countValidSamples } from './validate-evidence.mjs';
import { SCENARIOS, MANDATORY_SCENARIO_IDS } from './scenarios/matrix.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESULTS = join(HERE, 'results');

export function inventory(resultsDir = RESULTS) {
  const files = readdirSync(resultsDir).filter((f) => f.endsWith('.json') && !f.endsWith('-latest.json'));
  const runs = [];
  // cellKey -> best classification evidence
  const cells = new Map();

  for (const f of files) {
    let report;
    try { report = JSON.parse(readFileSync(join(resultsDir, f), 'utf8')); }
    catch { continue; }
    const prov = report.provenance || {};
    const run = {
      file: f,
      target: prov.target || f.split('-')[0],
      sourceCommitSha: prov.sourceCommitSha || null,
      sourceTreeSha: prov.sourceTreeSha || null,
      resolvedCore: prov.resolvedCore || null,
      resolvedReact: prov.resolvedReact || null,
      installedCoreBundleSha256: prov.installedCoreBundleSha256 || null,
      tarball: prov.tarball || null,
      timestamp: prov.timestamp || null,
      hasValidation: Boolean(report.validation),
      validationVerdict: report.validation?.verdict || null,
      rawArtifact: report.rawArtifact || null,
      scenarioCount: (report.scenarios || []).length,
    };
    runs.push(run);

    for (const s of report.scenarios || []) {
      const key = `${run.target}::${s.browser || 'unknown'}::${s.id}`;
      const wStates = {};
      const wDetails = {};
      for (const [wName, w] of Object.entries(s.workloads || {})) {
        const res = validateWorkload(s, wName, w);
        wStates[wName] = res.state;
        wDetails[wName] = {
          state: res.state,
          raw: Array.isArray(w.raw) ? w.raw.length : 0,
          valid: countValidSamples(w),
          required: requiredValidSamples(s, wName),
          invalid: Array.isArray(w.raw) ? w.raw.filter((o) => o && (o.valid === false || o.error || o.timedOut === true)).length : 0,
          validCountClaimed: w.validCount ?? null,
        };
      }
      const workloadEntries = Object.entries(s.workloads || {});
      // Legacy-schema reports: pre-raw-retention artifacts recorded
      // `{metric, stats, extra}` workloads with NO raw observation array. Those
      // are structurally UNVERIFIABLE (§3/§6 require retained raw observations).
      const anyRawArray = workloadEntries.some(([, w]) => Array.isArray(w?.raw));
      const legacySchema = workloadEntries.length > 0 && !anyRawArray;
      const states = Object.values(wStates);
      let classification;
      if (legacySchema) classification = 'UNVERIFIABLE';
      else if (s.error || states.some((st) => st === 'NOT_QUALIFIED' || st === 'BLOCKED')) classification = 'INVALID';
      else if (states.length === 0) classification = 'INVALID';
      else if (states.some((st) => st === 'INCOMPLETE')) classification = 'PARTIAL';
      else if (states.every((st) => st === 'QUALIFIED' || st === 'UNSUPPORTED')) classification = 'QUALIFIED';
      else classification = 'PARTIAL';
      const cell = {
        target: run.target, browser: s.browser || 'unknown', scenarioId: s.id,
        secondary: Boolean(s.secondary), mount: s.mount || null,
        runFile: f, sourceCommitSha: run.sourceCommitSha,
        classification, workloadStates: wStates, workloadDetails: wDetails,
        scenarioError: s.error || null,
        elapsedMs: s.elapsedMs ?? null,
      };
      const prev = cells.get(key);
      // Keep the most informative observation (QUALIFIED > PARTIAL > UNVERIFIABLE
      // > INVALID); record history so attempts are not conflated.
      if (!prev) {
        cells.set(key, { ...cell, attempts: [f] });
      } else {
        prev.attempts.push(f);
        const rank = { QUALIFIED: 4, PARTIAL: 3, UNVERIFIABLE: 2, INVALID: 1 };
        if (rank[classification] > rank[prev.classification]) {
          cells.set(key, { ...cell, attempts: prev.attempts });
        }
      }
    }
  }

  // Add MISSING cells for the full scenario matrix × browsers that never appeared.
  const BROWSERS = ['chromium', 'firefox', 'webkit'];
  const TARGETS = ['published', 'upstream'];
  for (const target of TARGETS) {
    for (const browser of BROWSERS) {
      for (const sc of SCENARIOS) {
        const key = `${target}::${browser}::${sc.id}`;
        if (!cells.has(key)) {
          cells.set(key, {
            target, browser, scenarioId: sc.id, secondary: Boolean(sc.secondary),
            mount: sc.mount || null, runFile: null, sourceCommitSha: null,
            classification: 'MISSING', workloadStates: {}, workloadDetails: {},
            scenarioError: null, elapsedMs: null, attempts: [],
          });
        }
      }
    }
  }

  const cellsArr = [...cells.values()].sort((a, b) =>
    a.target.localeCompare(b.target) || a.browser.localeCompare(b.browser) || a.scenarioId.localeCompare(b.scenarioId));

  const countsBy = (pred) => {
    const out = {};
    for (const c of cellsArr) {
      if (!pred(c)) continue;
      out[c.target] ??= {};
      out[c.target][c.browser] ??= { QUALIFIED: 0, PARTIAL: 0, INVALID: 0, MISSING: 0, UNVERIFIABLE: 0 };
      out[c.target][c.browser][c.classification] += 1;
    }
    return out;
  };

  return {
    generatedAt: new Date().toISOString(),
    authoritative: 'immutable run artifacts (results/<target>-<stamp>.json); *-latest.json excluded',
    runs,
    cells: cellsArr,
    summary: {
      totalCells: cellsArr.length,
      byTargetBrowser: countsBy(() => true),
      mandatory: {
        scenarioIds: MANDATORY_SCENARIO_IDS,
        byTargetBrowser: countsBy((c) => MANDATORY_SCENARIO_IDS.includes(c.scenarioId)),
      },
      overall: cellsArr.reduce((acc, c) => { acc[c.classification] = (acc[c.classification] || 0) + 1; return acc; }, {}),
    },
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const outIdx = process.argv.indexOf('--out');
  const out = outIdx > 0 ? process.argv[outIdx + 1] : join(HERE, 'evidence-inventory.json');
  const inv = inventory();
  writeFileSync(out, JSON.stringify(inv, null, 2));
  console.log(`inventory written to ${out}`);
  console.log('overall:', JSON.stringify(inv.summary.overall));
  console.log('mandatory by target/browser:');
  for (const [t, browsers] of Object.entries(inv.summary.mandatory.byTargetBrowser)) {
    for (const [b, c] of Object.entries(browsers)) {
      console.log(`  ${t}/${b}: ${JSON.stringify(c)}`);
    }
  }
}
