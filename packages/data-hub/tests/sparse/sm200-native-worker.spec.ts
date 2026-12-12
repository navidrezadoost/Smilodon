/**
 * SM-200-SPARSE-PROJECTION-01-R1 §3 — REAL native worker build at 250k.
 *
 * This is the genuine OFF-THREAD proof that the earlier `sm200-offthread-scale.spec.ts` does NOT
 * provide: that spec uses a FAKE worker (it runs the request handler on the main thread and replies
 * via `queueMicrotask`), so it proves routing / request-handler compatibility — NOT off-thread
 * execution. Here we spawn a real OS thread (`node:worker_threads`), bundle the CURRENT builder
 * source into the worker via esbuild, and build a 250k-record projection INSIDE that worker. The
 * main thread only receives the structured-cloned result.
 *
 * Assertions:
 *  - the worker ran on a DIFFERENT thread (`threadId !== 0`), i.e. truly off the main thread;
 *  - the result has exact 250k option accounting (no truncation / RangeError);
 *  - the main thread never built it (we never call the builder on the main thread here).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProvenance } from '../../qualification/sm200-published-projection/provenance.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const OFFTHREAD_SRC = join(HERE, '..', '..', 'src', 'sparse', 'offthread-build.ts');

/**
 * R2.1 — machine-readable evidence. When `SM200_NATIVE_EVIDENCE` points at a path, this suite writes
 * ONE JSON record describing every native-worker case it ran (threadId, dataset n, shape, exact
 * accounting), stamped with the shared provenance block so the hosted aggregator can tie it to the
 * same tested commit / workflow run. This evidence is a `node:worker_threads` proof — NOT browser Web
 * Worker certification.
 */
interface EvidenceCase {
  name: string;
  n: number;
  shape: 'flat' | 'grouped-alternating' | 'grouped-contiguous';
  threadId: number;
  ok: boolean;
}
const EVIDENCE_CASES: EvidenceCase[] = [];
const EVIDENCE_PATH = process.env.SM200_NATIVE_EVIDENCE || null;

interface WorkerResult {
  threadId: number;
  totalOptions: number;
  eligibleOptions: number;
  groupCount: number;
  totalRows: number;
  firstKey: string;
  lastKey: string;
}

/** Bundle a tiny worker that imports the REAL builder source and builds a 250k projection. */
async function runNativeWorker(
  n: number,
  opts: { grouped?: boolean; contiguousRegions?: boolean } = {},
): Promise<{ threadId: number; data: WorkerResult }> {
  const grouped = opts.grouped ?? false;
  const contiguous = opts.contiguousRegions ?? false;
  const dir = mkdtempSync(join(tmpdir(), 'sm200-native-worker-'));
  try {
    const entry = join(dir, 'worker-entry.mjs');
    // The worker body imports the builder from source (bundled) and runs the exact same request
    // handler the shipped `dist/worker.mjs` uses for `buildNavProjection`.
    const src = `
import { parentPort, threadId } from 'node:worker_threads';
import { runBuildNavProjectionRequest } from ${JSON.stringify(OFFTHREAD_SRC)};
const n = ${n};
const grouped = ${grouped ? 'true' : 'false'};
const contiguous = ${contiguous ? 'true' : 'false'};
const records = new Array(n);
for (let i = 0; i < n; i += 1) {
  // contiguous: region is a BLOCK (5 large groups in key order). otherwise region alternates each
  // record (n single-record group runs in key order).
  const region = contiguous ? 'g' + Math.floor((i * 5) / n) : 'g' + (i % 5);
  records[i] = { key: 'k' + String(i).padStart(7, '0'), value: { n: i, region } };
}
const predicates = grouped
  ? { group: { kind: 'field', path: 'region' }, disabled: { kind: 'none' }, filter: { kind: 'none' } }
  : { group: { kind: 'none' }, disabled: { kind: 'none' }, filter: { kind: 'none' } };
const req = {
  records,
  config: { query: '', fingerprint: 'fp-native-' + n, revision: 7, selectedFirst: [], predicates },
};
const proj = runBuildNavProjectionRequest(req);
parentPort.postMessage({
  threadId,
  totalOptions: proj.totalOptions,
  eligibleOptions: proj.eligibleOptions,
  groupCount: proj.groupCount,
  totalRows: proj.totalRows,
  firstKey: proj.keysByOrdinal[0],
  lastKey: proj.keysByOrdinal[proj.keysByOrdinal.length - 1],
});
`;
    writeFileSync(entry, src);
    const outfile = join(dir, 'bundle.mjs');
    await build({
      entryPoints: [entry],
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile,
      logLevel: 'silent',
      // The builder is pure; keep node builtins external.
      external: ['node:worker_threads'],
    });
    return await new Promise<{ threadId: number; data: WorkerResult }>((resolve, reject) => {
      const w = new Worker(outfile);
      let resolved = false;
      w.once('message', (msg: WorkerResult) => {
        resolved = true;
        resolve({ threadId: msg.threadId, data: msg });
        void w.terminate();
      });
      w.once('error', (e) => {
        if (!resolved) reject(e);
      });
      w.once('exit', (code) => {
        if (!resolved && code !== 0) reject(new Error(`worker exited ${code}`));
      });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('SM-200-R1 §3 — REAL native worker builds a 250k projection off the main thread', () => {
  it('flat 250k: runs on a non-main thread with exact option accounting', async () => {
    const n = 250_000;
    const { threadId, data } = await runNativeWorker(n, { grouped: false });
    EVIDENCE_CASES.push({ name: 'flat', n, shape: 'flat', threadId: data.threadId, ok: data.threadId !== 0 && data.totalOptions === n && data.totalRows === n });
    expect(threadId).not.toBe(0); // genuinely a different OS thread
    expect(data.threadId).not.toBe(0);
    expect(data.totalOptions).toBe(n);
    expect(data.eligibleOptions).toBe(n);
    expect(data.groupCount).toBe(0);
    expect(data.totalRows).toBe(n);
    expect(data.firstKey).toBe('k0000000');
    expect(data.lastKey).toBe('k0249999');
  }, 120_000);

  it('grouped 250k with alternating regions: every record is its own group run (n headers)', async () => {
    const n = 250_000;
    const { threadId, data } = await runNativeWorker(n, { grouped: true });
    EVIDENCE_CASES.push({ name: 'grouped-alternating', n, shape: 'grouped-alternating', threadId: data.threadId, ok: data.threadId !== 0 && data.totalOptions === n && data.groupCount === n && data.totalRows === n * 2 });
    expect(threadId).not.toBe(0);
    expect(data.threadId).not.toBe(0);
    expect(data.totalOptions).toBe(n);
    // Records are emitted in key order and `region = g{i%5}` alternates each record, so every
    // record opens a NEW group run: n single-record groups ⇒ n headers ⇒ totalRows = 2n.
    expect(data.groupCount).toBe(n);
    expect(data.totalRows).toBe(n * 2);
    expect(data.firstKey).toBe('k0000000');
    expect(data.lastKey).toBe('k0249999');
  }, 120_000);
});

describe('SM-200-R1 §4 — REAL native worker builds a GROUPED 250k projection (contiguous groups)', () => {
  it('contiguous 5-group 250k: 5 headers, exact option/row accounting, off the main thread', async () => {
    const n = 250_000;
    const { threadId, data } = await runNativeWorker(n, { grouped: true, contiguousRegions: true });
    EVIDENCE_CASES.push({ name: 'grouped-contiguous', n, shape: 'grouped-contiguous', threadId: data.threadId, ok: data.threadId !== 0 && data.totalOptions === n && data.groupCount === 5 && data.totalRows === n + 5 });
    expect(threadId).not.toBe(0);
    expect(data.threadId).not.toBe(0);
    expect(data.totalOptions).toBe(n);
    expect(data.eligibleOptions).toBe(n);
    // 5 contiguous region blocks in key order ⇒ exactly 5 group headers.
    expect(data.groupCount).toBe(5);
    expect(data.totalRows).toBe(n + 5);
    expect(data.firstKey).toBe('k0000000');
    expect(data.lastKey).toBe('k0249999');
  }, 120_000);
});

// Emit the machine-readable evidence once, after all cases have run (R2.1 §6).
afterAll(() => {
  if (!EVIDENCE_PATH) return;
  const allOk = EVIDENCE_CASES.length === 3 && EVIDENCE_CASES.every((c) => c.ok);
  const record = {
    task: 'SM-200-SPARSE-PROJECTION-01',
    mode: 'native-worker',
    runner: 'node:worker_threads',
    // NOT browser Web Worker certification — OS thread evidence only.
    certification: 'node-worker-threads',
    cases: EVIDENCE_CASES,
    provenance: buildProvenance(),
    verdict: allOk && EVIDENCE_CASES.every((c) => c.threadId !== 0) ? 'PASS' : 'FAIL',
    date: new Date().toISOString(),
  };
  mkdirSync(dirname(EVIDENCE_PATH), { recursive: true });
  writeFileSync(EVIDENCE_PATH, JSON.stringify(record, null, 2));
});
