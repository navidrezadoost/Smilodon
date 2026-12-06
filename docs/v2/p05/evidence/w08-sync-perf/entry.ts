// P05-W08.5 — Real-browser synchronization performance evidence.
//
// Measures, at 5k/50k/100k records, the costs the P05-W08.5 budget reports, against Chromium's
// NATIVE IndexedDB through the REAL SnapshotInstaller (the same atomic staged→published path every
// sync policy uses):
//  - COLD full-snapshot install wall time (no prior data);
//  - WARM full-snapshot install wall time (replacing an existing revision);
//  - DELTA apply wall time (a small change set materialized + published onto the active revision);
//  - records materialized / published; new revision number;
//  - median / p95 / max over N samples per (size, operation).
//
// Cold vs warm are reported SEPARATELY (they are different durability/IO shapes). All timings are
// wall-clock around the `await` of the installer call (i.e. resolved only after the publish
// transaction commits — the D12 ack rule), so they include transaction commit, not just staging.
//
// Bundled from SOURCE by esbuild; exposes window.__SP5W08__.
import { IdbStore, SnapshotInstaller, CURRENT_SCHEMA_VERSION } from './packages/data-hub/src/index';
import type { DatasetRef, SnapshotChunk, StoredRecord } from './packages/data-hub/src/types';

let dbCounter = 0;
function freshDbName(prefix: string): string {
  dbCounter += 1;
  return `${prefix}-${Date.now()}-${dbCounter}`;
}

function makeRecords(n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    const key = `opt-${String(i).padStart(6, '0')}`;
    out.push({ key, value: { label: `Label ${i}`, n: i } });
  }
  return out;
}

function toChunks(records: readonly StoredRecord[], per = 500): SnapshotChunk[] {
  const chunks: SnapshotChunk[] = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) {
    chunks.push({ index: idx, records: records.slice(i, i + per) });
  }
  return chunks;
}

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

async function timeIt(fn: () => Promise<unknown>): Promise<number> {
  const t0 = performance.now();
  await fn();
  const t1 = performance.now();
  return t1 - t0;
}

// NOTE: the installer has no old-revision GC, so every full install leaves the prior published
// revision behind. To keep each measurement independent and storage-bounded, the runner drives ONE
// operation per fresh browser context (one fresh DB) via runOne; see run.mjs.

function makeStore(): IdbStore {
  const dbName = freshDbName(`p05w08`);
  return new IdbStore({ databaseName: dbName, schemaVersion: CURRENT_SCHEMA_VERSION });
}

function log(msg: string): void {
  // eslint-disable-next-line no-console
  console.log(`[sp5w08] ${msg}`);
}

/**
 * Build the deterministic delta change set for a given dataset size:
 * 1% upserts (keys 0..ceil(size*0.01)-1) + up to 10 deletes of the highest keys.
 */
function deltaOps(size: number): { op: 'upsert' | 'delete'; key: string; value?: unknown }[] {
  const upsertCount = Math.max(1, Math.floor(size * 0.01));
  const ops: { op: 'upsert' | 'delete'; key: string; value?: unknown }[] = [];
  for (let i = 0; i < upsertCount; i += 1) {
    const k = `opt-${String(i).padStart(6, '0')}`;
    ops.push({ op: 'upsert' as const, key: k, value: { label: `Changed ${i}`, n: i } });
  }
  for (let i = 0; i < 10 && i < size; i += 1) {
    ops.push({ op: 'delete' as const, key: `opt-${String(size - 1 - i).padStart(6, '0')}` });
  }
  return ops;
}

export type Op = 'cold' | 'warm' | 'delta';

export interface OneResult {
  op: Op;
  size: number;
  ms: number;
  revision: number;
  recordCount: number;
}

/**
 * Run ONE measured sample of a single operation on a FRESH database. The installer has no
 * old-revision GC, so isolating each sample in its own browser context (one fresh DB) prevents
 * prior revisions from accumulating storage/memory across samples — that accumulation, not any
 * single operation, was what exhausted the renderer in the combined runner.
 *
 *  - cold : time the FIRST install into an empty DB;
 *  - warm : seed one revision (untimed), then time a full re-install over it;
 *  - delta: seed one revision (untimed), then time applyDelta of deltaOps(size).
 */
async function runOne(size: number, op: Op): Promise<OneResult> {
  const chunks = toChunks(makeRecords(size));
  const store = makeStore();
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  let ms: number;
  try {
    if (op === 'cold') {
      ms = await timeIt(() => installer.install(REF, chunks));
    } else if (op === 'warm') {
      await installer.install(REF, chunks); // seed (untimed)
      ms = await timeIt(() => installer.install(REF, chunks));
    } else {
      const base = await installer.install(REF, chunks); // seed (untimed)
      const ops = deltaOps(size);
      ms = await timeIt(() =>
        installer.applyDelta(REF, ops, { baseRevision: base.datasetRevision }),
      );
    }
    const revision = (await store.getActiveManifest(REF))!.datasetRevision;
    const recordCount = await store.countRecords(REF, revision);
    log(`size=${size} ${op} ${Math.round(ms)}ms rev=${revision} records=${recordCount}`);
    return { op, size, ms, revision, recordCount };
  } finally {
    await store.close();
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __SP5W08__: { ready: boolean; runOne: typeof runOne };
}
globalThis.__SP5W08__ = { ready: true, runOne };
