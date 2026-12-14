// SM-202 A-R1 §13/§15 — diagnostic experiments and budget tests.
//
// The experiments and budgets are PURE functions of a report's retained raw
// observations. These tests build small synthetic reports with known medians and
// assert the derived conclusions, so the analysis cannot silently mis-attribute.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  experimentA, experimentB, experimentC, experimentD, budgets, analyze, FRAME_MS,
} from '../runner/analysis.mjs';

/** Build a workload cell with `n` valid samples all equal to `ms`. */
function cell(ms, n = 30) {
  const raw = [];
  for (let i = 0; i < n; i += 1) raw.push({ durationMs: ms, valid: true });
  return { state: 'QUALIFIED', raw };
}

/** Build a scenario with the given workload->ms map. */
function scenario(browser, id, workloadsMs, extra = {}) {
  const workloads = {};
  for (const [w, ms] of Object.entries(workloadsMs)) workloads[w] = cell(ms);
  return { browser, id, workloads, ...extra };
}

test('experiment A: cost moved from mount to open (chunked vs legacy)', () => {
  const report = {
    scenarios: [
      scenario('chromium', 'native-single-1000', { mount: 2, coldOpen: 300 }),
      scenario('chromium', 'native-single-1000-legacyfull', { mount: 200, coldOpen: 50 }),
    ],
  };
  const a = experimentA(report);
  const row = a.rows.find((r) => r.size === 1000);
  assert.equal(row.legacyFull.mount, 200, 'legacy pays at mount');
  assert.equal(row.chunked.coldOpen, 300, 'chunked pays at open');
  // totals comparable (~302 vs ~250) -> "moved, not removed"
  assert.match(a.conclusion, /MOVED/);
});

test('experiment B: warm >= cold implies no retained-DOM fast path', () => {
  const report = {
    scenarios: [
      scenario('chromium', 'native-single-1000', { warmReopen: 350, coldOpen: 340 }),
    ],
  };
  const b = experimentB(report);
  const row = b.rows.find((r) => r.size === 1000);
  assert.ok(row.warmOverCold >= 1);
  assert.match(b.conclusion, /no retained-DOM fast path/i);
});

test('experiment C: retained rows after close implies no release', () => {
  const report = {
    scenarios: [{
      browser: 'chromium', id: 'native-single-10000', workloads: {},
      domLifecycle: { beforeOpen: 240, atCompletion: 10000, afterClose: 10000, afterReopen: 10000, retainedAfterClose: 9760, reopenedNotReused: 10000, peak: 10000 },
    }],
  };
  const c = experimentC(report);
  assert.equal(c.rows[0].retainedAfterClose, 9760);
  assert.match(c.conclusion, /not released|no viewport windowing/i);
});

test('experiment D: stable-ref vs equiv-arrays isolates identity churn', () => {
  const report = {
    scenarios: [
      scenario('chromium', 'react-single-1000', { select: 10 }),
      scenario('chromium', 'react-single-1000-controlled-stableref', { select: 11 }),
      scenario('chromium', 'react-single-1000-controlled-equivarrays', { select: 40 }),
      scenario('chromium', 'react-single-1000-controlled-sourcereplacement', { select: 60 }),
      scenario('chromium', 'react-single-1000-eager', { select: 12 }),
    ],
  };
  const d = experimentD(report);
  const stable = d.rows.find((r) => r.model === 'controlled-stable-ref');
  const equiv = d.rows.find((r) => r.model === 'controlled-equiv-arrays');
  assert.ok(equiv.selectMedian > stable.selectMedian * 1.5);
  assert.match(d.conclusion, /identity churn/i);
});

test('budgets: comparative max = baseline * factor, all uncertified', () => {
  const report = {
    scenarios: [scenario('chromium', 'native-single-1000', { select: 10, coldOpen: 340 })],
  };
  const b = budgets(report, { browsers: ['chromium'], regressionFactor: 1.25 });
  assert.equal(b.frameMs, FRAME_MS);
  const sel = b.comparative.find((c) => c.workload === 'select');
  assert.equal(sel.maxAllowedMedianMs, 12.5);
  assert.equal(sel.certified, false);
  assert.ok(b.absolute.every((a) => a.proposal.certified === false));
});

test('analyze returns A,B,C,D + budgets together', () => {
  const report = { scenarios: [scenario('chromium', 'native-single-1000', { select: 10 })] };
  const r = analyze(report);
  assert.deepEqual(r.experiments.map((e) => e.id), ['A', 'B', 'C', 'D']);
  assert.ok(r.budgets);
});

// §17 — settle-CI comparison: disjoint CIs => distinguishable difference.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function reportWith(ms, n) {
  const raw = [];
  for (let i = 0; i < n; i += 1) raw.push({ durationMs: ms + (i % 5), valid: true });
  return { scenarios: [{ browser: 'chromium', id: 'native-single-1000', workloads: { coldOpen: { raw } } }] };
}

test('settle-ci reports disjoint CIs as a distinguishable difference', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sm202-settle-'));
  const base = join(dir, 'b.json');
  const cand = join(dir, 'c.json');
  const out = join(dir, 'o.json');
  writeFileSync(base, JSON.stringify(reportWith(340, 40)));
  writeFileSync(cand, JSON.stringify(reportWith(300, 40)));
  const script = fileURLToPath(new URL('../settle-ci.mjs', import.meta.url));
  execFileSync(process.execPath, [script, '--baseline', base, '--candidate', cand, '--iterations', '1000', '--out', out], { stdio: 'ignore' });
  const r = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(r.rows.length, 1);
  assert.match(r.rows[0].verdict, /candidate faster/);
});
