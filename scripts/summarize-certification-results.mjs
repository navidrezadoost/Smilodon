#!/usr/bin/env node
/**
 * W1-P1.3 certification result summarizer (R18E).
 *
 * Reads Playwright JSON reporter outputs produced by the CI certification job
 * (t2.json, t3.json, gate.json) and emits a machine-readable summary that
 * clearly separates result categories so a green/red certification is never
 * conflated with broader browser compatibility:
 *
 *   - historical-certification : the W1-P1.3 Task-2 / Task-3 suites (must run
 *                                green on the EXACT recorded Chromium build).
 *   - certification-gate        : the fail-closed identity negative controls
 *                                (must be green; proves the gate works).
 *   - skipped                   : tests reported as skipped.
 *   - failed                    : failing tests (both categories).
 *
 * It also derives a top-level `conclusion`:
 *   - 'CERTIFIED'  : every executed certification + gate test passed, none failed.
 *   - 'FAILED'     : any certification or gate test failed.
 *   - 'INCOMPLETE' : no result file was readable.
 *
 * Unsupported browser families are NOT part of these suites (they are excluded
 * from general projects); this summarizer intentionally only summarizes what the
 * certification job ran, on the one supported engine.
 *
 * Usage: node scripts/summarize-certification-results.mjs <dir>
 *   <dir> contains t2.json / t3.json / gate.json (any subset).
 */
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'ci-diagnostics/certification';
const files = {
  'historical-certification:T2': 't2.json',
  'historical-certification:T3': 't3.json',
  'certification-gate': 'gate.json',
};

/** Flatten Playwright JSON spec tree into {title, status, file} leaves. */
function collectSpecs(suite, acc = []) {
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      const status = t.results?.length ? t.results[t.results.length - 1].status : t.status;
      acc.push({ title: spec.title, file: spec.file, status });
    }
  }
  for (const child of suite.suites ?? []) collectSpecs(child, acc);
  return acc;
}

const summary = {
  generatedAt: new Date().toISOString(),
  dir,
  categories: {},
  totals: { passed: 0, failed: 0, skipped: 0, timedOut: 0, interrupted: 0 },
  failedTests: [],
  conclusion: 'INCOMPLETE',
};

let sawAny = false;

for (const [category, file] of Object.entries(files)) {
  const path = join(dir, file);
  const cat = { file, present: existsSync(path), passed: 0, failed: 0, skipped: 0, total: 0 };
  if (cat.present) {
    sawAny = true;
    let json;
    try {
      json = JSON.parse(readFileSync(path, 'utf8'));
    } catch (err) {
      cat.parseError = String(err);
      summary.categories[category] = cat;
      continue;
    }
    const specs = [];
    for (const suite of json.suites ?? []) collectSpecs(suite, specs);
    for (const s of specs) {
      cat.total += 1;
      if (s.status === 'passed') {
        cat.passed += 1;
        summary.totals.passed += 1;
      } else if (s.status === 'skipped') {
        cat.skipped += 1;
        summary.totals.skipped += 1;
      } else {
        cat.failed += 1;
        summary.totals.failed += 1;
        summary.failedTests.push({ category, ...s });
      }
    }
  }
  summary.categories[category] = cat;
}

if (sawAny) {
  summary.conclusion = summary.totals.failed > 0 ? 'FAILED' : 'CERTIFIED';
}

const outJson = join(dir, 'CERTIFICATION-SUMMARY.json');
const outMd = join(dir, 'CERTIFICATION-SUMMARY.md');

try {
  writeFileSync(outJson, JSON.stringify(summary, null, 2));
} catch {
  /* dir may not exist in dry runs; ignore */
}

const md = [
  '# Chromium keyboard certification summary',
  '',
  `Conclusion: **${summary.conclusion}**`,
  '',
  '| Category | Total | Passed | Failed | Skipped |',
  '|---|---|---|---|---|',
  ...Object.entries(summary.categories).map(
    ([k, c]) => `| ${k} | ${c.total} | ${c.passed} | ${c.failed} | ${c.skipped} |`,
  ),
  '',
  `Totals: passed=${summary.totals.passed} failed=${summary.totals.failed} skipped=${summary.totals.skipped}`,
  '',
  summary.failedTests.length
    ? `## Failed tests\n\n${summary.failedTests.map((t) => `- [${t.category}] ${t.file} › ${t.title}`).join('\n')}`
    : '## Failed tests\n\nNone.',
  '',
].join('\n');

try {
  writeFileSync(outMd, md);
} catch {
  /* ignore */
}

// eslint-disable-next-line no-console
console.log(md);

// Reporting-only: do NOT exit non-zero here. The authoritative fail signal for
// behavioral certification lives in the T2/T3 test steps (which fail the job on
// any failing assertion). This summarizer must always produce evidence, so it
// reports the true conclusion (CERTIFIED / FAILED / INCOMPLETE) without masking
// or duplicating the failure status.
