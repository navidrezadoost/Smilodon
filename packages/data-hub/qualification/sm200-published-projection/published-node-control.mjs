#!/usr/bin/env node
/* eslint-env node */
/**
 * SM-200-SPARSE-PROJECTION-01-R2 §5 — Node-side negative control (hosted CI).
 *
 * Verifies the EXACT published `@smilodon/data-hub` archive (version + sha512 integrity) and then
 * reproduces the unbounded-spread `RangeError: Maximum call stack size exceeded` by driving the real
 * published projection builder (`runBuildNavProjectionRequest` → `buildNavProjection`) — the exact
 * `stepOrder`/`flushGroup` spread locus of the defect — at engine-specific Node sizes:
 *
 *   N=60_000   → expected OK (below Node's default-stack floor)
 *   N=FLOOR (default 130_000) → expected RangeError (at/above Node's floor)
 *   N=250_000   → expected RangeError
 *
 * Why the builder directly (not `DataHubSparseProvider` over IndexedDB): the browser harness already
 * covers the provider + NATIVE IndexedDB path in real engines. The Node control's job is a fast,
 * deterministic reproduction of the published build-phase defect; installing 130k/250k rows through a
 * pure-JS IndexedDB takes many minutes in Node, whereas the builder is the actual failure site and
 * runs in seconds. This is Node evidence, NOT browser Web Worker qualification (the native
 * worker_threads proof is `sm200-native-worker.spec.ts`).
 *
 * Failure classification is strict (§5): only a RangeError whose message carries the argument-limit
 * signature counts as reproduction. A timeout, an OOM, or an unrelated exception does NOT.
 *
 * Usage:
 *   node qualification/sm200-published-projection/published-node-control.mjs \
 *     [--evidence-path <file>] [--floor 130000]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildProvenance } from './provenance.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const EVIDENCE = resolve(HERE, 'evidence');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const EVIDENCE_PATH = opt('--evidence-path', null);
const FLOOR = Number(opt('--floor', process.env.SM200_NODE_FLOOR || 130000));
// Sizes: below floor, at floor, target. SM200_NODE_SIZES overrides for a fast smoke run.
const SIZES = (process.env.SM200_NODE_SIZES
  ? process.env.SM200_NODE_SIZES.split(',').map(Number)
  : [60000, FLOOR, 250000]
)
  .filter((v) => Number.isFinite(v) && v > 0)
  .filter((v, i, a) => a.indexOf(v) === i);

const NAME = '@smilodon/data-hub';
const VERSION = process.env.SM200_PUBLISHED_VERSION || '1.0.0';
const KNOWN_INTEGRITY_1_0_0 =
  'sha512-iZR6XPAZjsMGhseQL1V9QtfLX5P/l6yGMmNLtYwVJ5HYHW5OMCuFADj7P9b6F3Ift+bMqy/PWVYlsBKNmLr9Tg==';
const EXPECTED_INTEGRITY =
  process.env.SM200_PUBLISHED_INTEGRITY || (VERSION === '1.0.0' ? KNOWN_INTEGRITY_1_0_0 : null);

function npm(argv, opts = {}) {
  const cli = join(dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (existsSync(cli)) return execFileSync(process.execPath, [cli, ...argv], opts);
  return execFileSync('npm', argv, opts);
}
function writeEvidence(obj) {
  const target = EVIDENCE_PATH ? resolve(EVIDENCE_PATH) : join(EVIDENCE, 'published-node-fail-before.json');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(obj, null, 2));
  return target;
}
const CALLSTACK = /Maximum call stack size exceeded|too many function arguments/i;

async function main() {
  const tmp = mkdtempSync(join(tmpdir(), 'sm200-node-control-'));
  try {
    const pack = join(tmp, 'pack');
    mkdirSync(pack, { recursive: true });
    const out = npm(['pack', `${NAME}@${VERSION}`, '--pack-destination', pack], {
      cwd: tmp,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const tgz = join(pack, out.trim().split('\n').pop());
    const integrity = 'sha512-' + createHash('sha512').update(readFileSync(tgz)).digest('base64');
    const integrityVerified = EXPECTED_INTEGRITY ? integrity === EXPECTED_INTEGRITY : null;
    if (EXPECTED_INTEGRITY && !integrityVerified) {
      throw new Error(`archive integrity mismatch: got ${integrity}, expected ${EXPECTED_INTEGRITY}`);
    }
    const app = join(tmp, 'app');
    mkdirSync(app, { recursive: true });
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'sm200-node', private: true, type: 'module' }));
    npm(['install', '--no-audit', '--no-fund', tgz], { cwd: app, stdio: 'inherit' });

    const SDK = pathToFileURL(join(app, 'node_modules', NAME, 'dist', 'index.mjs')).href;
    // Drives the PUBLISHED projection builder directly — the exact stepOrder/flushGroup spread site.
    // `build` is the reproduction stage (there is no IndexedDB install phase in the builder path).
    const driver = `
import { runBuildNavProjectionRequest } from ${JSON.stringify(SDK)};
function keyOf(i) { return 'k' + String(i).padStart(7, '0'); }
function makeRecords(n, region) {
  const a = new Array(n);
  for (let i = 0; i < n; i += 1) a[i] = { key: keyOf(i), value: { n: i, region: region(i) } };
  return a;
}
const stages = [];
for (const n of ${JSON.stringify(SIZES)}) {
  for (const kind of ['flat', 'grouped']) {
    const stage = { N: n, kind, phase: 'build' };
    try {
      // flat: no grouping. grouped: ONE group ('g') — matching the browser harness. A single large
      // group is what makes the grouped emission push a dataset-sized array in one spread; many
      // single-record groups would NOT trigger the defect (each run is tiny).
      const region = () => 'g';
      const records = makeRecords(n, region);
      const predicates = kind === 'grouped'
        ? { group: { kind: 'field', path: 'region' }, disabled: { kind: 'none' }, filter: { kind: 'none' } }
        : { group: { kind: 'none' }, disabled: { kind: 'none' }, filter: { kind: 'none' } };
      const t = performance.now();
      const proj = runBuildNavProjectionRequest({
        records,
        config: { query: '', fingerprint: 'node-' + kind + '-' + n, revision: 1, selectedFirst: [], predicates },
      });
      stage.ms = Math.round((performance.now() - t) * 100) / 100;
      stage.ok = proj && proj.totalOptions === n;
      stage.totalOptions = proj && proj.totalOptions;
      stage.totalRows = proj && proj.totalRows;
    } catch (e) {
      stage.ok = false;
      stage.error = (e && e.name ? e.name + ': ' : '') + (e && e.message ? e.message : String(e));
      stage.errorStage = 'build';
    }
    stages.push(stage);
  }
}
process.stdout.write(JSON.stringify({ stages }) + '\\n');
`;
    const driverFile = join(app, 'driver.mjs');
    writeFileSync(driverFile, driver);
    let raw;
    try {
      raw = execFileSync(process.execPath, [driverFile], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    } catch (e) {
      throw new Error('driver failed: ' + (e && e.message ? e.message : e));
    }
    const { stages } = JSON.parse(raw.trim().split('\n').pop());

    const failures = [];
    const perStage = stages.map((s) => {
      const expectedCrash = s.N >= FLOOR;
      // Reproduction = a RangeError with the argument-limit signature thrown from the build phase.
      const reproduced = Boolean(s.error && CALLSTACK.test(s.error) && s.errorStage === 'build');
      const verdict = expectedCrash ? (reproduced ? 'reproduced' : 'FAIL') : (s.ok ? 'ok' : 'FAIL');
      if (verdict === 'FAIL') {
        failures.push(
          `N=${s.N} ${s.kind}: ${expectedCrash ? 'no RangeError reproduction (' + (s.error || 'succeeded') + ')' : 'unexpected failure ' + s.error}`,
        );
      }
      return {
        N: s.N, kind: s.kind, expectedCrash, reproduced,
        errorStage: s.errorStage || null, error: s.error || null,
        totalOptions: s.totalOptions ?? null, totalRows: s.totalRows ?? null, ms: s.ms ?? null,
        verdict,
      };
    });

    const summary = {
      task: 'SM-200-SPARSE-PROJECTION-01',
      mode: 'published-node',
      engine: process.version,
      identity: { name: NAME, version: VERSION, integrity, expectedIntegrity: EXPECTED_INTEGRITY, integrityVerified },
      floor: FLOOR,
      stages: perStage,
      provenance: buildProvenance(),
      failures,
      verdict: failures.length === 0 ? 'PASS' : 'FAIL',
      date: new Date().toISOString(),
    };
    const target = writeEvidence(summary);
    for (const s of perStage) {
      console.log(`  N=${s.N} ${s.kind.padEnd(7)} expectedCrash=${s.expectedCrash} → ${s.verdict}${s.error ? '  (' + s.error + ' @' + s.errorStage + ')' : ''}`);
    }
    console.log(`\n[sm200-node] ${summary.verdict} → ${target}`);
    process.exitCode = summary.verdict === 'PASS' ? 0 : 1;
  } catch (e) {
    console.error('[sm200-node] harness failure:', e && e.stack ? e.stack : e);
    process.exitCode = 2;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main();
