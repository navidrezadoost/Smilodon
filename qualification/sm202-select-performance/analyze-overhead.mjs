#!/usr/bin/env node
/**
 * SM-202-A-R1 §5 — setup-vs-interaction overhead profile.
 *
 * Reads the per-workload wall clock lines emitted by runner/drive.mjs
 *   "[sm202] <scenario>  workload <name>: <n> samples in <s>s"
 * from a run log, and the measured interaction medians from the matching
 * result JSON, and emits a machine-readable report showing how much of the
 * benchmark wall time is SETUP (remount / harness round-trips) rather than
 * the measured interaction.
 *
 * Usage:
 *   node analyze-overhead.mjs --log <log> --json <result.json> [--out <file>]
 */
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

const LOG_RE = /workload (\w+): (\d+) samples in ([\d.]+)s/;

function parseArgs(argv) {
  const a = { log: null, json: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--log') a.log = argv[++i];
    else if (argv[i] === '--json') a.json = argv[++i];
    else if (argv[i] === '--out') a.out = argv[++i];
  }
  if (!a.log || !a.json) {
    console.error('usage: analyze-overhead.mjs --log <log> --json <result.json> [--out <file>]');
    process.exit(2);
  }
  return a;
}

export function parseWorkloadWalls(logText) {
  const m = new Map();
  for (const line of logText.split('\n')) {
    const r = LOG_RE.exec(line);
    if (!r) continue;
    const [, workload, samples, wallS] = r;
    m.set(workload, { samples: Number(samples), wallMs: Number(wallS) * 1000 });
  }
  return m;
}

/**
 * Build the overhead report. `wall` is keyed by workload name; `medians` is
 * keyed by workload name -> measured median ms for the SAME sample count.
 */
export function buildOverheadReport({ target, browser, scenario, walls, medians }) {
  const workloads = {};
  for (const [name, w] of walls) {
    const med = medians[name]?.median_ms ?? null;
    const wallPerSampleMs = w.wallMs / w.samples;
    const overheadPerSampleMs = med == null ? null : wallPerSampleMs - med;
    workloads[name] = {
      samples: w.samples,
      wallMs: Number(w.wallMs.toFixed(1)),
      wallPerSampleMs: Number(wallPerSampleMs.toFixed(1)),
      measuredMedianMs: med,
      setupOverheadPerSampleMs: overheadPerSampleMs == null ? null : Number(overheadPerSampleMs.toFixed(1)),
      setupSharePct: overheadPerSampleMs == null ? null : Number((100 * overheadPerSampleMs / wallPerSampleMs).toFixed(1)),
    };
  }
  const totalWallMs = [...walls.values()].reduce((s, w) => s + w.wallMs, 0);
  return { target, browser, scenario, totalWallMs: Number(totalWallMs.toFixed(1)), workloads };
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const [logText, jsonText] = await Promise.all([readFile(a.log, 'utf8'), readFile(a.json, 'utf8')]);
  const r = JSON.parse(jsonText);
  const s = r.scenarios[0];
  const medians = {};
  for (const [name, w] of Object.entries(s.workloads)) {
    if (w && w.stats) medians[name] = { median_ms: w.stats.median };
  }
  const report = buildOverheadReport({
    target: r.provenance.target, browser: s.browser, scenario: s.id,
    walls: parseWorkloadWalls(logText), medians,
  });
  const out = `${JSON.stringify(report, null, 2)}\n`;
  if (a.out) await writeFile(a.out, out); else process.stdout.write(out);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
