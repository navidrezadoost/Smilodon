/* eslint-env node */
/**
 * SM-200-SPARSE-PROJECTION-01-R2.1 §4 — deterministic aggregator regression tests.
 *
 * These tests exercise the fail-closed settlement gate (`aggregate-qualification.mjs`) against
 * synthetic, hand-built evidence fixtures in a temp directory. They do NOT run any browser or IndexedDB.
 * Each case asserts BOTH the machine verdict written to `aggregate-verdict.json` AND the process exit
 * status, per R2.1 §4.
 *
 * The fixtures are constructed from a single valid baseline ("complete, valid, passing") and then
 * degraded one property at a time so each of the 14 required failure classes is proven to produce a
 * non-zero (FAIL) settlement with the right cause.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProvenance } from '../../qualification/sm200-published-projection/provenance.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..', '..', '..', '..');
const AGGREGATOR = resolve(REPO, 'packages/data-hub/qualification/sm200-published-projection/aggregate-qualification.mjs');

const ENGINES = ['chromium', 'firefox', 'webkit'] as const;
const SIZES = [100000, 250000];

// A deterministic, consistent provenance block shared by every synthetic record. We reuse the real
// builder (so its shape stays in lockstep with what the harness emits) but pin identity fields so the
// fixtures are reproducible across local runs and CI.
const BASE_SHA = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
const RUN_ID = '123456789';
const RUN_ATTEMPT = '1';

type Prov = ReturnType<typeof buildProvenance>;

function prov(engine?: string): Prov {
  const p = buildProvenance(engine) as Prov;
  p.candidateSha = BASE_SHA;
  p.workflow.runId = RUN_ID;
  p.workflow.runAttempt = RUN_ATTEMPT;
  return p;
}

function candidateStages(sizes: number[] = SIZES) {
  const stages: any[] = [];
  for (const n of sizes) {
    for (const kind of ['flat', 'grouped']) {
      stages.push({ n, kind, ok: true, cleanedUp: true, error: null, cleanup: { ok: true } });
    }
  }
  return stages;
}

function candidateRecord(engine: string, opts: { stages?: any[]; verdict?: string; pageErrors?: any[]; prov?: Prov } = {}) {
  return {
    task: 'SM-200-SPARSE-PROJECTION-01',
    mode: 'candidate',
    browser: engine,
    sizes: SIZES,
    floor: null,
    floorKnown: null,
    provenance: opts.prov ?? prov(engine),
    stages: opts.stages ?? candidateStages(),
    pageErrors: opts.pageErrors ?? [],
    verdict: opts.verdict ?? 'PASS',
  };
}

function negativeControlRecord(engine: string, opts: { verdict?: string; reason?: string; prov?: Prov; floor?: number | null; floorKnown?: boolean } = {}) {
  return {
    task: 'SM-200-SPARSE-PROJECTION-01',
    mode: 'negative-control',
    browser: engine,
    sizes: SIZES,
    floor: opts.floor ?? 250000,
    floorKnown: opts.floorKnown ?? true,
    provenance: opts.prov ?? prov(engine),
    stages: [],
    pageErrors: [],
    verdict: opts.verdict ?? 'PASS',
    reason: opts.reason,
  };
}

function publishedNodeRecord(opts: { verdict?: string; stages?: any[]; prov?: Prov } = {}) {
  return {
    task: 'SM-200-SPARSE-PROJECTION-01',
    mode: 'published-node',
    provenance: opts.prov ?? prov(),
    stages:
      opts.stages ??
      [
        { N: 60000, kind: 'flat', verdict: 'ok' },
        { N: 60000, kind: 'grouped', verdict: 'ok' },
        { N: 250000, kind: 'flat', verdict: 'reproduced' },
        { N: 250000, kind: 'grouped', verdict: 'reproduced' },
      ],
    verdict: opts.verdict ?? 'PASS',
  };
}

function nativeWorkerRecord(opts: { verdict?: string; cases?: any[]; prov?: Prov } = {}) {
  return {
    task: 'SM-200-SPARSE-PROJECTION-01',
    mode: 'native-worker',
    runner: 'node:worker_threads',
    certification: 'node-worker-threads',
    provenance: opts.prov ?? prov(),
    cases:
      opts.cases ??
      [
        { name: 'flat 250k', n: 250000, shape: 'flat', threadId: 1, ok: true },
        { name: 'grouped-alternating 250k', n: 250000, shape: 'grouped-alternating', threadId: 2, ok: true },
        { name: 'grouped-contiguous 250k', n: 250000, shape: 'grouped-contiguous', threadId: 3, ok: true },
      ],
    verdict: opts.verdict ?? 'PASS',
  };
}

interface FixtureSet {
  candidate: Record<string, any>;
  negativeControl: Record<string, any>;
  publishedNode: any;
  nativeWorker?: any; // omitted ("absent") when undefined
}

function completeFixture(): FixtureSet {
  const candidate: Record<string, any> = {};
  const negativeControl: Record<string, any> = {};
  for (const e of ENGINES) {
    candidate[e] = candidateRecord(e);
    negativeControl[e] = negativeControlRecord(e);
  }
  return { candidate, negativeControl, publishedNode: publishedNodeRecord(), nativeWorker: nativeWorkerRecord() };
}

interface RunResult {
  verdict: string | null; // parsed from aggregate-verdict.json (null if file absent)
  status: number;
  failures: string[];
}

/** Materialise a fixture set to disk and run the aggregator. */
function runAggregator(fx: FixtureSet, extraArgs: string[] = [], expectArgs: { sha?: string | null } = {}): RunResult {
  const dir = mkdtempSync(join(tmpdir(), 'sm200-agg-'));
  mkdirSync(join(dir, 'evidence'), { recursive: true });
  const args = [AGGREGATOR, '--sizes', '100000,250000'];
  // Default the expected SHA to the fixture SHA unless the caller deliberately omits it (null).
  const sha = expectArgs.sha === undefined ? BASE_SHA : expectArgs.sha;
  if (sha !== null) args.push('--expect-sha', sha);
  args.push('--expect-run-id', RUN_ID, '--expect-run-attempt', RUN_ATTEMPT);

  for (const e of ENGINES) {
    if (fx.candidate[e]) {
      const p = join(dir, 'evidence', `candidate-${e}.json`);
      writeFileSync(p, JSON.stringify(fx.candidate[e], null, 2));
      args.push('--candidate', `${e}=${p}`);
    }
  }
  for (const e of ENGINES) {
    if (fx.negativeControl[e]) {
      const p = join(dir, 'evidence', `negative-control-${e}.json`);
      writeFileSync(p, JSON.stringify(fx.negativeControl[e], null, 2));
      args.push('--negative-control', `${e}=${p}`);
    }
  }
  if (fx.publishedNode) {
    const p = join(dir, 'evidence', 'published-node.json');
    writeFileSync(p, JSON.stringify(fx.publishedNode, null, 2));
    args.push('--published-node', p);
  }
  if (fx.nativeWorker) {
    const p = join(dir, 'evidence', 'native-worker.json');
    writeFileSync(p, JSON.stringify(fx.nativeWorker, null, 2));
    args.push('--native-worker', p);
  }
  const outPath = join(dir, 'aggregate-verdict.json');
  args.push('--out', outPath, ...extraArgs);

  const res = spawnSync(process.execPath, args, { encoding: 'utf8' });
  let verdict: string | null = null;
  let failures: string[] = [];
  try {
    const summary = JSON.parse(readFileSync(outPath, 'utf8'));
    verdict = summary.verdict ?? null;
    failures = Array.isArray(summary.failures) ? summary.failures : [];
  } catch {
    verdict = null;
  }
  return { verdict, status: res.status ?? -1, failures };
}

function expectPass(r: RunResult) {
  expect(r.verdict).toBe('PASS');
  expect(r.status).toBe(0);
  expect(r.failures).toEqual([]);
}

function expectFail(r: RunResult, causeMatch?: RegExp) {
  expect(r.verdict).toBe('FAIL');
  expect(r.status).not.toBe(0);
  expect(r.status).toBe(1); // not a usage error
  expect(r.failures.length).toBeGreaterThan(0);
  if (causeMatch) expect(r.failures.join('\n')).toMatch(causeMatch);
}

describe('SM-200-R2.1 aggregator settlement gate (fail-closed)', () => {
  it('case 1 — complete, valid evidence ⇒ PASS (exit 0)', () => {
    expectPass(runAggregator(completeFixture()));
  });

  it('case 2 — a missing candidate scenario ⇒ FAIL', () => {
    const fx = completeFixture();
    // Drop the 250k grouped candidate stage for webkit.
    fx.candidate.webkit.stages = fx.candidate.webkit.stages.filter((s: any) => !(s.n === 250000 && s.kind === 'grouped'));
    expectFail(runAggregator(fx), /250000:grouped/);
  });

  it('case 3 — a candidate correctness failure (stage not ok) ⇒ FAIL', () => {
    const fx = completeFixture();
    fx.candidate.firefox.stages = fx.candidate.firefox.stages.map((s: any) =>
      s.n === 250000 && s.kind === 'flat' ? { ...s, ok: false, error: { message: 'wrong windows' } } : s,
    );
    // Only the stage fails — verdict may still claim PASS, which is a contradiction too; either way FAIL.
    expectFail(runAggregator(fx), /firefox|contradiction/);
  });

  it('case 4 — a cleanup failure (stage cleanedUp false) ⇒ FAIL', () => {
    const fx = completeFixture();
    fx.candidate.chromium.stages = fx.candidate.chromium.stages.map((s: any) =>
      s.n === 100000 && s.kind === 'flat' ? { ...s, cleanedUp: false } : s,
    );
    expectFail(runAggregator(fx), /cleanup/);
  });

  it('case 5 — WebKit required negative control INCONCLUSIVE ⇒ FAIL (no exception)', () => {
    const fx = completeFixture();
    fx.negativeControl.webkit = negativeControlRecord('webkit', { verdict: 'INCONCLUSIVE', reason: 'floor not reproduced', floor: null, floorKnown: false });
    expectFail(runAggregator(fx), /INCONCLUSIVE/);
  });

  it('case 6 — a negative control BLOCKED ⇒ FAIL', () => {
    const fx = completeFixture();
    fx.negativeControl.firefox = negativeControlRecord('firefox', { verdict: 'BLOCKED', reason: 'engine launch blocked' });
    expectFail(runAggregator(fx), /BLOCKED/);
  });

  it('case 7 — a negative control FAIL ⇒ FAIL', () => {
    const fx = completeFixture();
    fx.negativeControl.chromium = negativeControlRecord('chromium', { verdict: 'FAIL', reason: 'defect not reproduced' });
    expectFail(runAggregator(fx), /negative-control.*FAIL|FAIL/);
  });

  it('case 8 — published Node evidence missing ⇒ FAIL', () => {
    const fx = completeFixture();
    // Remove published-node entirely (not supplied).
    (fx as any).publishedNode = undefined;
    expectFail(runAggregator(fx as any), /published-node/i);
  });

  it('case 9 — native-worker evidence missing or unsuccessful ⇒ FAIL', () => {
    const missing = completeFixture();
    (missing as any).nativeWorker = undefined;
    expectFail(runAggregator(missing as any), /native-worker/i);

    const failed = completeFixture();
    failed.nativeWorker = nativeWorkerRecord({ verdict: 'FAIL' });
    expectFail(runAggregator(failed), /native-worker/i);
  });

  it('case 10 — mismatched candidate SHA (evidence proves a different commit) ⇒ FAIL', () => {
    const fx = completeFixture();
    const staleProv = prov('chromium');
    staleProv.candidateSha = '0'.repeat(40);
    fx.candidate.chromium.provenance = staleProv;
    // Expect the *baseline* SHA; the record proves a different one.
    expectFail(runAggregator(fx), /candidateSha|SHA/i);
  });

  it('case 11 — mismatched workflow run id / attempt ⇒ FAIL', () => {
    const fx = completeFixture();
    const p = prov('firefox');
    p.workflow.runAttempt = '2'; // a different attempt
    fx.candidate.firefox.provenance = p;
    expectFail(runAggregator(fx), /runAttempt|runId/i);
  });

  it('case 12 — duplicate / conflicting scenario records ⇒ FAIL', () => {
    const fx = completeFixture();
    // Duplicate the 250k flat candidate stage (one passing, one failing — conflicting).
    const dup = { ...fx.candidate.webkit.stages[2], ok: false, error: { message: 'conflict' } };
    fx.candidate.webkit.stages = [...fx.candidate.webkit.stages, dup];
    expectFail(runAggregator(fx), /duplicate/i);
  });

  it('case 13 — missing / malformed provenance ⇒ FAIL', () => {
    const missing = completeFixture();
    // Null the provenance on a specific engine's candidate record so the serialized file genuinely
    // lacks a provenance block and the aggregator sees an absent one. (A `delete` on a typed property
    // is a no-op under our tsconfig; null it explicitly.)
    missing.candidate.chromium.provenance = null;
    expectFail(runAggregator(missing), /provenance/i);

    const malformed = completeFixture();
    malformed.publishedNode = { not: 'a valid record' };
    expectFail(runAggregator(malformed as any), /provenance|published-node/i);
  });

  it('case 14 — a required engine is entirely absent ⇒ FAIL (required engine missing)', () => {
    const fx = completeFixture();
    delete (fx.candidate as any).webkit;
    expectFail(runAggregator(fx), /webkit.*required engine missing/i);
  });

  it('extra — --expect-sha omitted ⇒ usage error (exit 2)', () => {
    const fx = completeFixture();
    const r = runAggregator(fx, [], { sha: null });
    expect(r.status).toBe(2);
  });

  it('extra — a record that claims PASS but has a failing stage is contradictory ⇒ FAIL', () => {
    const fx = completeFixture();
    // Verdict says PASS, but flip a stage to failing — the record contradicts itself.
    fx.candidate.webkit.stages = fx.candidate.webkit.stages.map((s: any) =>
      s.n === 100000 && s.kind === 'grouped' ? { ...s, ok: false } : s,
    );
    expectFail(runAggregator(fx), /contradiction|not ok/i);
  });
});
