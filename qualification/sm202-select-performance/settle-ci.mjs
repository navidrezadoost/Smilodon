#!/usr/bin/env node
/**
 * SM-202 A-R1 — settle-latency CI comparison (§17).
 *
 * Compares the settle (coldOpen completion time) distribution of a BASELINE
 * evidence report against a CANDIDATE report, per workload signature
 * (browser::scenario::workload). For each signature it computes a bootstrap
 * confidence interval for the median on each side and reports whether the CIs
 * overlap — an honest, sample-based comparison rather than a point estimate.
 *
 * Usage:
 *   node settle-ci.mjs --baseline <base.json> --candidate <cand.json> \
 *     [--workload coldOpen] [--iterations 5000] [--confidence 0.95] [--out file]
 *
 * A signature present on only one side is reported as "incomparable" (not a
 * difference). Results are `certified:false` — this is a diagnostic comparison,
 * not a pass/fail gate.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { isValidObservation } from './fixtures/stats.mjs';

function parse(argv) {
  const a = { workload: 'coldOpen', iterations: 5000, confidence: 0.95, outFile: null };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--baseline') a.baseline = argv[++i];
    else if (k === '--candidate') a.candidate = argv[++i];
    else if (k === '--workload') a.workload = argv[++i];
    else if (k === '--iterations') a.iterations = Number(argv[++i]);
    else if (k === '--confidence') a.confidence = Number(argv[++i]);
    else if (k === '--out') a.outFile = argv[++i];
  }
  return a;
}

/** Deterministic PRNG (mulberry32) so bootstrap CIs are reproducible. */
function prng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function median(sorted) {
  const n = sorted.length;
  if (n === 0) return null;
  const mid = Math.floor(n / 2);
  return n % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Bootstrap the median and return a [lo, hi] percentile CI. */
function bootstrapMedianCI(samples, iterations, confidence, seed) {
  const n = samples.length;
  if (n === 0) return { median: null, lo: null, hi: null, n: 0 };
  const rand = prng(seed);
  const medians = [];
  for (let i = 0; i < iterations; i += 1) {
    const resample = new Array(n);
    for (let j = 0; j < n; j += 1) resample[j] = samples[Math.floor(rand() * n)];
    resample.sort((a, b) => a - b);
    medians.push(median(resample));
  }
  medians.sort((a, b) => a - b);
  const alpha = (1 - confidence) / 2;
  const lo = medians[Math.floor(alpha * medians.length)];
  const hi = medians[Math.min(medians.length - 1, Math.floor((1 - alpha) * medians.length))];
  const sorted = [...samples].sort((a, b) => a - b);
  return { median: round(median(sorted)), lo: round(lo), hi: round(hi), n };
}

const round = (v) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(2));

/** Map signature -> raw valid samples for one workload. */
function collect(report, workload) {
  const map = new Map();
  for (const s of report.scenarios || []) {
    const w = s.workloads?.[workload];
    if (!w || !Array.isArray(w.raw)) continue;
    const sig = `${s.browser}::${s.id}::${workload}`;
    const samples = w.raw.filter((o) => o && o.warmup !== true && isValidObservation(o)).map((o) => o.durationMs);
    if (samples.length) map.set(sig, samples);
  }
  return map;
}

function main() {
  const args = parse(process.argv.slice(2));
  if (!args.baseline || !args.candidate) {
    console.error('usage: settle-ci.mjs --baseline <base.json> --candidate <cand.json> [--workload coldOpen]');
    process.exit(2);
  }
  const base = JSON.parse(readFileSync(args.baseline, 'utf8'));
  const cand = JSON.parse(readFileSync(args.candidate, 'utf8'));
  const baseMap = collect(base, args.workload);
  const candMap = collect(cand, args.workload);

  const signatures = new Set([...baseMap.keys(), ...candMap.keys()]);
  const rows = [];
  let seed = 0xC0FFEE;
  for (const sig of [...signatures].sort()) {
    const baseSamples = baseMap.get(sig);
    const candSamples = candMap.get(sig);
    const b = baseSamples ? bootstrapMedianCI(baseSamples, args.iterations, args.confidence, seed += 1) : null;
    const c = candSamples ? bootstrapMedianCI(candSamples, args.iterations, args.confidence, seed += 1) : null;
    let verdict;
    if (!b || !c) verdict = 'incomparable (present on one side only)';
    else if (b.hi < c.lo) verdict = 'baseline faster (CIs disjoint)';
    else if (c.hi < b.lo) verdict = 'candidate faster (CIs disjoint)';
    else verdict = 'no distinguishable difference (CIs overlap)';
    rows.push({
      signature: sig,
      baseline: b ? { median: b.median, ci: [b.lo, b.hi], n: b.n } : null,
      candidate: c ? { median: c.median, ci: [c.lo, c.hi], n: c.n } : null,
      verdict,
    });
  }

  const result = {
    workload: args.workload,
    confidence: args.confidence,
    iterations: args.iterations,
    note: 'Diagnostic bootstrap comparison of the settle (coldOpen) median; certified:false — not a pass/fail gate.',
    rows,
  };
  if (args.outFile) writeFileSync(args.outFile, JSON.stringify(result, null, 2));
  for (const r of rows) {
    const bm = r.baseline ? `${r.baseline.median} [${r.baseline.ci.join(', ')}] n=${r.baseline.n}` : '—';
    const cm = r.candidate ? `${r.candidate.median} [${r.candidate.ci.join(', ')}] n=${r.candidate.n}` : '—';
    console.log(`${r.signature}\n  baseline ${bm}\n  candidate ${cm}\n  => ${r.verdict}`);
  }
  if (args.outFile) console.log(`\nwrote ${args.outFile}`);
}

main();
