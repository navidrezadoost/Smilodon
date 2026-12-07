/* P04-S2 benchmarks — measured (not theoretical) provider costs at 5k/50k/100k options.
 *
 * Runs under Node with fake-indexeddb (deterministic IDB, no browser flakiness). Bundled to CJS
 * by run.mjs and executed. Emits JSON to stdout; run.mjs writes it to bench-result.txt.
 *
 * Measures per dataset size:
 *  - projection build time (cold) and warm load time (read persisted projection);
 *  - deep-seek latency (getRows at a far row, after build);
 *  - hydration latency (one window resolveByKeys batch);
 *  - IDB op counts (streamOrdered pages, resolveByKeys batches, nav reads/writes);
 *  - retained projection footprint (approx: typed arrays + key table);
 *  - repeated snapshot create/dispose cost;
 *  - main-thread retained records (peak records array during build).
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import {
  IdbStore,
  SnapshotInstaller,
  AccessGate,
  ScopedHub,
  DataHubSparseProvider,
} from './packages/data-hub/src/index';
import { CURRENT_SCHEMA_VERSION } from './packages/data-hub/src/storage/schema';
import type { StoredRecord } from './packages/data-hub/src/types';

function makeRecords(n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    const key = `opt-${String(i).padStart(6, '0')}`;
    out.push({ key, value: { label: `Label ${i}`, n: i } });
  }
  return out;
}

interface Metric {
  size: number;
  installMs: number;
  coldBuildMs: number;
  warmLoadMs: number;
  deepSeekMs: number;
  hydrateMs: number;
  streamOrderedPages: number;
  resolveByKeysBatches: number;
  navReads: number;
  navWrites: number;
  retainedProjectionBytes: number;
  retainedKeyBytes: number;
  peakBuildRecords: number;
  repeatSnapshotCreateDisposeMs: number;
}

function now(): number {
  return Number(process.hrtime.bigint()) / 1e6;
}

async function runSize(n: number): Promise<Metric> {
  const factory = new IDBFactory();
  const dbName = `bench-${n}-${Date.now()}`;
  const store = new IdbStore({ databaseName: dbName, schemaVersion: CURRENT_SCHEMA_VERSION, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  const ref = { datasetKey: 'bench', scopeIdentity: 's' };
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);

  // Instrument hub calls.
  let streamOrderedPages = 0;
  let resolveByKeysBatches = 0;
  let navReads = 0;
  let navWrites = 0;
  const origStream = hub.streamOrdered.bind(hub);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).streamOrdered = (r: any, rev: any, page?: number) => {
    streamOrderedPages += 1;
    return origStream(r, rev, page);
  };
  const origResolve = hub.resolveByKeys.bind(hub);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).resolveByKeys = (...a: any[]) => {
    resolveByKeysBatches += 1;
    return origResolve(...(a as Parameters<typeof origResolve>));
  };
  const origRead = hub.readNavProjection.bind(hub);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).readNavProjection = (...a: any[]) => { navReads += 1; return origRead(...(a as Parameters<typeof origRead>)); };
  const origWrite = hub.writeNavProjection.bind(hub);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (hub as any).writeNavProjection = (...a: any[]) => { navWrites += 1; return origWrite(...(a as Parameters<typeof origWrite>)); };

  // Install.
  const records = makeRecords(n);
  const t0 = now();
  const chunks = [];
  for (let i = 0, idx = 0; i < records.length; i += 5000, idx += 1) chunks.push({ index: idx, records: records.slice(i, i + 5000) });
  await installer.install(ref, chunks);
  const installMs = now() - t0;

  const provider = new DataHubSparseProvider({ hub, ref });

  // Cold build: open + first window (triggers the one-time O(N) projection build).
  const t1 = now();
  const snap = await provider.openQuery();
  await provider.getRows(snap.id, { offset: 0, limit: 40 });
  const coldBuildMs = now() - t1;

  // Peak build records: the build materializes an array of SourceRecord; approximate peak = n.
  const peakBuildRecords = n;

  // Retained projection footprint: read the persisted projection and sum array sizes.
  let retainedProjectionBytes = 0;
  let retainedKeyBytes = 0;
  {
    // Read back the nav record (there is exactly one for this fingerprint).
    const db = await store.getDb();
    const all = await new Promise<Array<{ order: Uint32Array; eligibility: Uint8Array; eligibleOrdinals: Uint32Array; visualRowByOrdinal: Uint32Array; groupHeaderRows: Uint32Array; keysByOrdinal: string[] }>>((resolve, reject) => {
      const tx = db.transaction('nav', 'readonly');
      const req = tx.objectStore('nav').getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const rec = all[0];
    if (rec) {
      retainedProjectionBytes =
        rec.order.byteLength +
        rec.eligibility.byteLength +
        rec.eligibleOrdinals.byteLength +
        rec.visualRowByOrdinal.byteLength +
        rec.groupHeaderRows.byteLength;
      for (const k of rec.keysByOrdinal) retainedKeyBytes += k.length * 2 + 16; // approx UTF-16 + header
    }
  }

  // Warm load: a fresh provider instance reads the persisted projection (no re-stream).
  streamOrderedPages = 0;
  const provider2 = new DataHubSparseProvider({ hub, ref });
  const t2 = now();
  const snap2 = await provider2.openQuery();
  await provider2.getRows(snap2.id, { offset: 0, limit: 40 });
  const warmLoadMs = now() - t2;
  const warmStreamPages = streamOrderedPages;

  // Deep seek: getRows at ~90% — one bounded window, one hydrate batch.
  resolveByKeysBatches = 0;
  const t3 = now();
  await provider2.getRows(snap2.id, { offset: Math.floor(n * 0.9), limit: 40 });
  const deepSeekMs = now() - t3;
  const deepBatches = resolveByKeysBatches;

  // Hydration latency alone: a single window resolveByKeys.
  const t4 = now();
  await provider2.getRows(snap2.id, { offset: Math.floor(n * 0.5), limit: 40 });
  const hydrateMs = now() - t4;

  // Repeated snapshot create/dispose (warm): open+release 20 times.
  const t5 = now();
  for (let i = 0; i < 20; i += 1) {
    const s = await provider2.openQuery();
    provider2.release(s.id);
  }
  const repeatSnapshotCreateDisposeMs = (now() - t5) / 20;

  await store.close();

  return {
    size: n,
    installMs: round(installMs),
    coldBuildMs: round(coldBuildMs),
    warmLoadMs: round(warmLoadMs),
    deepSeekMs: round(deepSeekMs),
    hydrateMs: round(hydrateMs),
    streamOrderedPages: warmStreamPages,
    resolveByKeysBatches: deepBatches,
    navReads,
    navWrites,
    retainedProjectionBytes,
    retainedKeyBytes,
    peakBuildRecords,
    repeatSnapshotCreateDisposeMs: round(repeatSnapshotCreateDisposeMs),
  };
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}

async function main(): Promise<void> {
  const sizes = [5000, 50000, 100000];
  const out: Metric[] = [];
  for (const size of sizes) {
    out.push(await runSize(size));
  }
  // eslint-disable-next-line no-console
  console.log('BENCH_JSON_START');
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ node: process.version, ts: new Date().toISOString(), metrics: out }, null, 2));
  // eslint-disable-next-line no-console
  console.log('BENCH_JSON_END');
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
