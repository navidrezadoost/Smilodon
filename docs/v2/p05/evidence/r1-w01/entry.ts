// P05-R1-W01 — Root-cause profiling of the synchronization persistence pipeline.
//
// Instruments IndexedDB at the PROTOTYPE level (every transaction + request on a tracked DB is
// counted and timed per object store) and times each pipeline stage of the REAL SnapshotInstaller /
// IdbStore independently. Runs against Chromium's native IndexedDB, from source, bundled by esbuild.
//
// The goal is to explain the observed 100k stall BEFORE any redesign, by attributing time, operation
// counts and transaction counts to each stage:
//   1 snapshot acquisition (chunk list build)   2 decode/parse (digest)   3 validate/normalize
//   4 staging writes   5 existing-revision materialization (streamOrdered into a Map)
//   6 delta application   7 nav metadata   8 manifest publication (getAll staging + N puts + N dels)
//   9 search/nav invalidation   10 retired-revision storage (physical rows of superseded revisions)
//   11 GC candidates (retired manifest count)   12 main-thread vs worker (single-threaded here)
//
// Why prototype interception (not a factory Proxy): the IdbStore repeatedly calls
// factory.open(...).result and reads request.result inside its own handlers; replacing the
// returned request's `result` from a listener races the store's handlers and often misses. Patching
// IDBDatabase.prototype.transaction once, gated by an enabled flag and a tracked-DB-name set, is
// deterministic and sees the exact transactions the real code opens.
//
// exposes window.__SP5R1W01__ = { ready, runOne(size, workload) }.
// NOTE: run.mjs copies this file to the repo root and bundles from there, so these paths are
// relative to the repository root (not this directory).
import { IdbStore, SnapshotInstaller, CURRENT_SCHEMA_VERSION } from './packages/data-hub/src/index';
import type { DatasetRef, SnapshotChunk, StoredRecord } from './packages/data-hub/src/types';

// ---------- prototype-level IDB probe ---------------------------------------

interface TxStat {
  stores: string[];
  mode: string;
  requests: number;
  byStore: Record<string, number>;
  ms: number;
}

class IdbProbe {
  enabled = false;
  txCount = 0;
  requestCount = 0;
  byStore: Record<string, number> = {};
  byMode: Record<string, number> = {};
  txDurations: number[] = [];
  rowsWritten = 0;
  getAllRows = 0; // rows materialized by getAll() (staging scans) — the O(N) publish cost marker
  cursorSteps = 0; // records walked by openCursor (streamOrdered / readPage)
  tracked = new Set<string>();
  private txs: TxStat[] = [];
  private installed = false;
  private origTransaction: ((stores: string | string[], mode?: IDBTransactionMode) => IDBTransaction) | null = null;
  private origDbName: (() => string) | null = null;

  install(): void {
    if (this.installed) return;
    this.installed = true;
    const proto = IDBDatabase.prototype as unknown as {
      transaction: (stores: string | string[], mode?: IDBTransactionMode) => IDBTransaction;
    };
    this.origTransaction = proto.transaction;
    const self = this;
    proto.transaction = function (stores: string | string[], mode?: IDBTransactionMode): IDBTransaction {
      const tx = self.origTransaction!.call(this, stores, mode ?? 'readonly');
      const dbName = (this as unknown as { name: string }).name;
      if (!self.enabled || !self.tracked.has(dbName)) return tx;
      const storeList = typeof stores === 'string' ? [stores] : stores;
      const stat: TxStat = { stores: storeList, mode: mode ?? 'readonly', requests: 0, byStore: {}, ms: 0 };
      self.txCount += 1;
      self.byMode[stat.mode] = (self.byMode[stat.mode] ?? 0) + 1;
      const t0 = performance.now();
      tx.addEventListener('complete', () => {
        stat.ms = performance.now() - t0;
        self.txDurations.push(stat.ms);
        self.txs.push(stat);
      });
      return self.wrapTx(tx, stat);
    };
    void this.origDbName;
  }

  private wrapTx(tx: IDBTransaction, stat: TxStat): IDBTransaction {
    const self = this;
    const origStore = tx.objectStore.bind(tx);
    return new Proxy(tx, {
      get(target, prop) {
        if (prop === 'objectStore') {
          return (n: string) => self.wrapStore(origStore(n), stat);
        }
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
      // Native IDB accessors (e.g. `oncomplete`, `onerror`) reject a Proxy as receiver with an
      // "Illegal invocation" brand error; always set on the real target.
      set(target, prop, value) {
        (target as unknown as Record<string | symbol, unknown>)[prop] = value;
        return true;
      },
    });
  }

  private wrapStore(store: IDBObjectStore, stat: TxStat): IDBObjectStore {
    const self = this;
    const name = store.name;
    const count = () => {
      self.requestCount += 1;
      self.byStore[name] = (self.byStore[name] ?? 0) + 1;
      stat.requests += 1;
      stat.byStore[name] = (stat.byStore[name] ?? 0) + 1;
    };
    return new Proxy(store, {
      get(target, prop) {
        const orig = Reflect.get(target, prop, target);
        if (typeof orig !== 'function') return orig;
        if (prop === 'put' || prop === 'add') {
          return (...args: unknown[]) => {
            count();
            self.rowsWritten += 1;
            return (orig as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        if (prop === 'delete' || prop === 'get' || prop === 'count') {
          return (...args: unknown[]) => {
            count();
            return (orig as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        if (prop === 'getAll') {
          return (...args: unknown[]) => {
            count();
            const req = (orig as (...a: unknown[]) => IDBRequest).apply(target, args);
            req.addEventListener('success', () => {
              const r = req.result as unknown;
              if (Array.isArray(r)) self.getAllRows += r.length;
            });
            return req;
          };
        }
        if (prop === 'openCursor') {
          return (...args: unknown[]) => {
            count();
            const req = (orig as (...a: unknown[]) => IDBRequest).apply(target, args);
            req.addEventListener('success', () => {
              if (req.result) self.cursorSteps += 1;
            });
            return req;
          };
        }
        if (prop === 'index') {
          return (...args: unknown[]) => self.wrapStore((orig as (...a: unknown[]) => IDBObjectStore).apply(target, args), stat);
        }
        return orig.bind(target);
      },
    });
  }

  reset(): void {
    this.txCount = 0;
    this.requestCount = 0;
    this.byStore = {};
    this.byMode = {};
    this.txDurations = [];
    this.rowsWritten = 0;
    this.getAllRows = 0;
    this.cursorSteps = 0;
    this.txs = [];
  }

  stats() {
    return {
      txCount: this.txCount,
      requestCount: this.requestCount,
      byStore: this.byStore,
      byMode: this.byMode,
      rowsWritten: this.rowsWritten,
      getAllRows: this.getAllRows,
      cursorSteps: this.cursorSteps,
      txDurMs: summarize(this.txDurations),
      txByStore: this.txSlowest(),
    };
  }

  private txSlowest() {
    const byMode: Record<string, { count: number; totalMs: number; requests: number }> = {};
    for (const t of this.txs) {
      const k = t.stores.join(',') + ':' + t.mode;
      byMode[k] = byMode[k] ?? { count: 0, totalMs: 0, requests: 0 };
      byMode[k].count += 1;
      byMode[k].totalMs += t.ms;
      byMode[k].requests += t.requests;
    }
    const out: Record<string, { count: number; totalMs: number; requests: number }> = {};
    for (const [k, v] of Object.entries(byMode)) {
      out[k] = { count: v.count, totalMs: Math.round(v.totalMs), requests: v.requests };
    }
    return out;
  }
}

// ---------- dataset + timing helpers ----------------------------------------

function makeRecords(n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push({ key: `opt-${String(i).padStart(7, '0')}`, value: { label: `Label ${i}`, n: i, blob: 'x'.repeat(24) } });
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
const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'r1' };
let dbc = 0;
function freshName(p: string) {
  dbc += 1;
  return `${p}-${Date.now()}-${dbc}-${Math.floor(Math.random() * 1e9)}`;
}

async function time<T>(fn: () => Promise<T> | T): Promise<{ ms: number; value: T }> {
  const t0 = performance.now();
  const value = await fn();
  return { ms: performance.now() - t0, value };
}

function summarize(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  const n = s.length || 1;
  const at = (p: number) => s[Math.min(n - 1, Math.max(0, Math.floor(p * (n - 1))))];
  return { n: v.length, p50: Math.round(at(0.5)), p95: Math.round(at(0.95)), max: Math.round(s[n - 1] ?? 0), sum: Math.round(s.reduce((a, b) => a + b, 0)) };
}

async function storageEstimate(): Promise<{ usage: number; quota: number }> {
  try {
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return { usage: -1, quota: -1 };
  }
}

// Count physical rows per store WITHOUT going through the tracked connection.
async function countStore(dbName: string, store: string): Promise<number> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(dbName);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  try {
    return await new Promise<number>((res, rej) => {
      const tx = db.transaction(store, 'readonly');
      const cr = tx.objectStore(store).count();
      cr.onsuccess = () => res(cr.result);
      cr.onerror = () => rej(cr.error);
    });
  } finally {
    db.close();
  }
}

async function countManifestsByStatus(dbName: string): Promise<Record<string, number>> {
  const db = await new Promise<IDBDatabase>((res, rej) => {
    const r = indexedDB.open(dbName);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  try {
    return await new Promise<Record<string, number>>((res, rej) => {
      const tx = db.transaction('manifests', 'readonly');
      const out: Record<string, number> = {};
      const req = tx.objectStore('manifests').openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) {
          res(out);
          return;
        }
        const status = (c.value as { publicationStatus?: string }).publicationStatus ?? '?';
        out[status] = (out[status] ?? 0) + 1;
        c.continue();
      };
      req.onerror = () => rej(req.error);
    });
  } finally {
    db.close();
  }
}

// ---------- per-stage timing via method wrapping ---------------------------

interface StageTimes {
  acquire: number; // chunk list build (mock acquisition/decode/parse surrogate)
  validate: number; // chunk validation / digest during ingest
  staging: number; // stageRows writes across all chunks
  materialize: number; // applyDelta: streamOrdered into Map
  delta: number; // applyDelta: apply ops to the Map
  publish: number; // the single publish transaction (getAll staging + N puts + N dels)
  nav: number; // (reserved; navigation projection not exercised here)
  total: number;
}

const GLOBAL_PROBE = new IdbProbe();
GLOBAL_PROBE.install();

interface SampleResult {
  size: number;
  workload: string;
  totalMs: number;
  stages: StageTimes;
  probe: ReturnType<IdbProbe['stats']>;
  storage: {
    usageBefore: number;
    usageAfter: number;
    usageDelta: number;
    rowsRecords: number;
    rowsStaging: number;
    manifestsByStatus: Record<string, number>;
    retiredRevisions: number;
    retiredRecordRows: number; // rows in `records` belonging to non-active revisions
  };
  activeRevision: number;
  recordCount: number;
}

async function runOne(size: number, workload: string): Promise<SampleResult> {
  const dbName = freshName('r1w01');
  const store = new IdbStore({ databaseName: dbName, schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const stages: StageTimes = { acquire: 0, validate: 0, staging: 0, materialize: 0, delta: 0, publish: 0, nav: 0, total: 0 };

  GLOBAL_PROBE.reset();
  GLOBAL_PROBE.tracked.add(dbName);
  const usageBefore = (await storageEstimate()).usage;

  // Stage-level timing: wrap installer private helpers + store streamOrdered.
  const inst = installer as unknown as {
    stageRows: (rows: unknown[]) => Promise<void>;
    publish: (...a: unknown[]) => Promise<void>;
    publishDelta: (...a: unknown[]) => Promise<void>;
  };
  const origStageRows = inst.stageRows.bind(installer);
  inst.stageRows = async (rows: unknown[]) => {
    const t = await time(() => origStageRows(rows));
    stages.staging += t.ms;
    return t.value;
  };
  const origPublish = inst.publish.bind(installer);
  inst.publish = async (...a: unknown[]) => {
    const t = await time(() => origPublish(...a));
    stages.publish += t.ms;
    return t.value;
  };
  const origPublishDelta = inst.publishDelta.bind(installer);
  inst.publishDelta = async (...a: unknown[]) => {
    const t = await time(() => origPublishDelta(...a));
    stages.publish += t.ms;
    return t.value;
  };
  const origStream = store.streamOrdered.bind(store);
  // streamOrdered is a generator; time the full drain by proxying into a counting wrapper.
  (store as unknown as { streamOrdered: typeof store.streamOrdered }).streamOrdered = async function* (
    ref: DatasetRef,
    rev: number,
    pageSize?: number,
  ) {
    const t0 = performance.now();
    try {
      for await (const r of origStream(ref, rev, pageSize)) yield r;
    } finally {
      stages.materialize += performance.now() - t0;
    }
  };

  GLOBAL_PROBE.enabled = true;
  const overall0 = performance.now();
  try {
    if (workload === 'cold') {
      const acq = await time(() => { const recs = makeRecords(size); return toChunks(recs); });
      stages.acquire = acq.ms;
      await installer.install(REF, acq.value);
    } else if (workload === 'warm') {
      // Seed a full revision, then measure a second full re-install over an existing revision.
      await installer.install(REF, toChunks(makeRecords(size)));
      GLOBAL_PROBE.reset();
      stages.staging = 0;
      stages.publish = 0;
      const acq = await time(() => toChunks(makeRecords(size)));
      stages.acquire = acq.ms;
      await installer.install(REF, acq.value);
    } else if (workload === 'small-delta' || workload === 'medium-delta' || workload === 'large-delta') {
      const base = await installer.install(REF, toChunks(makeRecords(size)));
      GLOBAL_PROBE.reset();
      stages.acquire = 0;
      stages.staging = 0;
      stages.publish = 0;
      stages.materialize = 0;
      const frac = workload === 'small-delta' ? 0.01 : workload === 'medium-delta' ? 0.1 : 0.2;
      const n = Math.max(1, Math.floor(size * frac));
      const ops: Array<{ op: 'upsert'; key: string; value: unknown }> = [];
      for (let i = 0; i < n; i += 1) ops.push({ op: 'upsert', key: `opt-${String(i).padStart(7, '0')}`, value: { changed: i } });
      // applyDelta wall-clock = materialize (streamOrdered) + staged re-write (stageRows) +
      // in-memory op application + publish (getAll staging + N puts + N dels). stageRows, publish
      // and streamOrdered are measured directly; the in-memory op application is the remainder.
      const deltaStart = performance.now();
      await installer.applyDelta(REF, ops, { baseRevision: base.datasetRevision });
      const deltaElapsed = performance.now() - deltaStart;
      stages.delta = Math.max(0, deltaElapsed - stages.materialize - stages.staging - stages.publish);
    } else if (workload === 'successive') {
      for (let k = 0; k < 20; k += 1) await installer.install(REF, toChunks(makeRecords(size)));
    } else {
      throw new Error('unknown workload ' + workload);
    }
  } finally {
    GLOBAL_PROBE.enabled = false;
  }
  const elapsed = performance.now() - overall0;
  stages.total = Math.round(elapsed);

  const active = await installer.getActive(REF);
  const activeRevision = active ? active.datasetRevision : 0;
  const recordCount = activeRevision ? await store.countRecords(REF, activeRevision) : 0;
  await store.close();

  const usageAfter = (await storageEstimate()).usage;
  const rowsRecords = await countStore(dbName, 'records');
  const rowsStaging = await countStore(dbName, 'staging');
  const manifestsByStatus = await countManifestsByStatus(dbName);
  const retiredRevisions = (manifestsByStatus.published ?? 0) - (activeRevision ? 1 : 0);
  // Physical `records` rows minus the active revision's records ≈ rows belonging to retired revisions.
  const retiredRecordRows = Math.max(0, rowsRecords - recordCount);

  return {
    size,
    workload,
    totalMs: stages.total,
    stages: {
      acquire: Math.round(stages.acquire),
      validate: Math.round(stages.validate),
      staging: Math.round(stages.staging),
      materialize: Math.round(stages.materialize),
      delta: Math.round(stages.delta),
      publish: Math.round(stages.publish),
      nav: Math.round(stages.nav),
      total: stages.total,
    },
    probe: GLOBAL_PROBE.stats(),
    storage: {
      usageBefore,
      usageAfter,
      usageDelta: usageAfter - usageBefore,
      rowsRecords,
      rowsStaging,
      manifestsByStatus,
      retiredRevisions,
      retiredRecordRows,
    },
    activeRevision,
    recordCount,
  };
}

declare global {
  // eslint-disable-next-line no-var
  var __SP5R1W01__: { ready: boolean; runOne: (size: number, workload: string) => Promise<SampleResult> };
}
globalThis.__SP5R1W01__ = { ready: true, runOne };
