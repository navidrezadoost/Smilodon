#!/usr/bin/env node
/**
 * SM-202 A-R1 — recompute §13 experiments + §15 budgets from a retained report.
 *
 *   node analyze-report.mjs <report.json> [--browser chromium] [--out analysis.json]
 *
 * Reads a validated evidence report (results/<target>-<stamp>.json), runs the
 * diagnostic experiments (A/B/C/D) and budget derivation, and prints a compact
 * summary (optionally writing the full analysis JSON). Because the analysis is
 * a pure function of the report's retained raw observations, this lets an
 * auditor re-derive every experiment/budget number independently.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { analyze } from './runner/analysis.mjs';

function parse(argv) {
  const out = { report: argv[0], browser: 'chromium', outFile: null };
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === '--browser') out.browser = argv[++i];
    else if (argv[i] === '--out') out.outFile = argv[++i];
  }
  return out;
}

function main() {
  const { report: reportPath, browser, outFile } = parse(process.argv.slice(2));
  if (!reportPath) { console.error('usage: analyze-report.mjs <report.json> [--browser name] [--out file]'); process.exit(2); }
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const result = analyze(report, { browser });
  if (outFile) writeFileSync(outFile, JSON.stringify(result, null, 2));
  for (const e of result.experiments) {
    console.log(`\nExperiment ${e.id} — ${e.name} [${e.browser || 'n/a'}]`);
    for (const r of e.rows) console.log('  ', JSON.stringify(r));
    console.log('  =>', e.conclusion);
  }
  console.log(`\nBudgets: ${result.budgets.absolute.length} absolute, ${result.budgets.comparative.length} comparative (frame ${result.budgets.frameMs}ms, factor ${result.budgets.regressionFactor}x). ${result.budgets.note}`);
  if (outFile) console.log(`\nwrote ${outFile}`);
}

main();
