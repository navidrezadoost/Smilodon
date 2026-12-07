// P05-W08.6 — Cross-engine synchronization qualification fixture.
//
// Runs a compact but representative battery of the atomic persist path against each browser
// engine's NATIVE IndexedDB (real SnapshotInstaller → real publish transaction), and asserts BOTH the
// returned result AND the committed persistent state. This is the W08.6 "does the sync durability
// contract hold on this engine?" check — not a timing benchmark (that is W08.5).
//
// Battery (returns a list of {name, ok, detail}):
//   E1 install-publishes     : full install → active manifest revision === returned revision, rows match.
//   E2 delta-atomic          : applyDelta upserts+deletes → revision advances, deletes gone, upserts present.
//   E3 delta-conflict        : applyDelta with a stale baseRevision → rejects SyncRevisionConflictError; active unchanged.
//   E4 generation-fence      : applyDelta with stale baseGeneration → rejects StaleGenerationError; active unchanged.
//   E5 partial-not-active    : an install whose chunk stream throws mid-way → rejects; prior revision stays active; no staging leaks.
//   E6 recovery-idempotent   : recover() on a clean dataset is a no-op (0) and active revision is preserved.
//   E7 delete-tombstone      : a delta that deletes all keys → published revision has 0 records (empty is legal).
//
// Bundled from SOURCE by esbuild; exposes window.__SP5W08_ENGINE__.
import { IdbStore, SnapshotInstaller, CURRENT_SCHEMA_VERSION } from './packages/data-hub/src/index';
import type { DatasetRef, SnapshotChunk, StoredRecord } from './packages/data-hub/src/types';
import { SyncRevisionConflictError, StaleGenerationError } from './packages/data-hub/src/errors';

let dbCounter = 0;
function freshDbName(prefix: string): string {
  dbCounter += 1;
  return `${prefix}-${Date.now()}-${dbCounter}-${Math.floor(Math.random() * 1e9)}`;
}

function makeRecords(n: number, prefix = 'k'): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push({ key: `${prefix}${String(i).padStart(5, '0')}`, value: { i } });
  }
  return out;
}

function toChunks(records: readonly StoredRecord[], per = 250): SnapshotChunk[] {
  const chunks: SnapshotChunk[] = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) {
    chunks.push({ index: idx, records: records.slice(i, i + per) });
  }
  return chunks;
}

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'engine' };

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

async function makeStore(): Promise<IdbStore> {
  return new IdbStore({ databaseName: freshDbName('p05w08e'), schemaVersion: CURRENT_SCHEMA_VERSION });
}

// A chunk stream that yields one good chunk then throws mid-way (E5 partial-install probe).
// Declared at module scope (not inside the per-case block) to satisfy `no-inner-declarations`.
async function* badChunks(): AsyncGenerator<SnapshotChunk> {
  const good = toChunks(makeRecords(80));
  yield good[0];
  throw new Error('simulated stream failure');
}

async function rowsOf(store: IdbStore, rev: number): Promise<string[]> {
  const keys: string[] = [];
  for await (const r of store.streamOrdered(REF, rev)) keys.push(r.optionKey);
  return keys;
}

async function activeRev(store: IdbStore): Promise<number> {
  return (await store.getActiveManifest(REF))?.datasetRevision ?? 0;
}

async function run(): Promise<{ engine: string; checks: Check[] }> {
  const checks: Check[] = [];

  // E1 — install publishes; active manifest + rows match.
  {
    const store = await makeStore();
    try {
      const inst = new SnapshotInstaller(store, { schemaVersion: 1 });
      const recs = makeRecords(300);
      const res = await inst.install(REF, toChunks(recs));
      const aRev = await activeRev(store);
      const rows = await rowsOf(store, aRev);
      const ok = aRev === res.datasetRevision && rows.length === 300 && rows[0] === 'k00000' && rows[299] === 'k00299';
      checks.push({ name: 'E1 install-publishes', ok, detail: `rev=${aRev}(want ${res.datasetRevision}) rows=${rows.length}` });
    } catch (e) {
      checks.push({ name: 'E1 install-publishes', ok: false, detail: String((e as Error)?.message ?? e) });
    } finally {
      await store.close();
    }
  }

  // E2 — delta atomic: upserts land, deletes vanish, revision advances.
  {
    const store = await makeStore();
    try {
      const inst = new SnapshotInstaller(store, { schemaVersion: 1 });
      const base = await inst.install(REF, toChunks(makeRecords(300)));
      const d = await inst.applyDelta(
        REF,
        [
          { op: 'upsert', key: 'k00000', value: { i: 9999 } },
          { op: 'upsert', key: 'newkey', value: { i: 1 } },
          { op: 'delete', key: 'k00299' },
        ],
        { baseRevision: base.datasetRevision },
      );
      const aRev = await activeRev(store);
      const resolved = await store.resolveByKeys(REF, aRev, ['k00000', 'newkey', 'k00299']);
      const ok =
        aRev === d.datasetRevision &&
        aRev === base.datasetRevision + 1 &&
        (resolved.get('k00000') as { i: number }).i === 9999 &&
        resolved.has('newkey') &&
        !resolved.has('k00299');
      checks.push({ name: 'E2 delta-atomic', ok, detail: `rev ${base.datasetRevision}->${aRev}; upsert/delete verified` });
    } catch (e) {
      checks.push({ name: 'E2 delta-atomic', ok: false, detail: String((e as Error)?.message ?? e) });
    } finally {
      await store.close();
    }
  }

  // E3 — delta conflict on stale baseRevision; active unchanged.
  {
    const store = await makeStore();
    try {
      const inst = new SnapshotInstaller(store, { schemaVersion: 1 });
      const base = await inst.install(REF, toChunks(makeRecords(50)));
      // Advance the revision out from under a captured base.
      await inst.applyDelta(REF, [{ op: 'upsert', key: 'k00000', value: { i: 1 } }], { baseRevision: base.datasetRevision });
      const before = await activeRev(store);
      let rejected = false;
      try {
        await inst.applyDelta(REF, [{ op: 'upsert', key: 'k00001', value: { i: 2 } }], { baseRevision: base.datasetRevision });
      } catch (e) {
        rejected = e instanceof SyncRevisionConflictError;
      }
      const after = await activeRev(store);
      checks.push({ name: 'E3 delta-conflict', ok: rejected && after === before, detail: `rejected=${rejected} active ${before}->${after}` });
    } catch (e) {
      checks.push({ name: 'E3 delta-conflict', ok: false, detail: String((e as Error)?.message ?? e) });
    } finally {
      await store.close();
    }
  }

  // E4 — generation fence on stale baseGeneration.
  {
    const store = await makeStore();
    try {
      const inst = new SnapshotInstaller(store, { schemaVersion: 1 });
      const base = await inst.install(REF, toChunks(makeRecords(50)));
      await inst.applyDelta(REF, [{ op: 'upsert', key: 'k00000', value: { i: 1 } }], { baseRevision: base.datasetRevision });
      const active = (await store.getActiveManifest(REF))!.snapshotGeneration;
      let rejected = false;
      try {
        await inst.applyDelta(
          REF,
          [{ op: 'upsert', key: 'k00001', value: { i: 2 } }],
          { baseRevision: base.datasetRevision + 1, baseGeneration: active - 1 },
        );
      } catch (e) {
        rejected = e instanceof StaleGenerationError;
      }
      checks.push({ name: 'E4 generation-fence', ok: rejected, detail: `rejected=${rejected}` });
    } catch (e) {
      checks.push({ name: 'E4 generation-fence', ok: false, detail: String((e as Error)?.message ?? e) });
    } finally {
      await store.close();
    }
  }

  // E5 — partial install (chunk stream throws mid-way) never becomes active; prior stays.
  {
    const store = await makeStore();
    try {
      const inst = new SnapshotInstaller(store, { schemaVersion: 1 });
      const prior = await inst.install(REF, toChunks(makeRecords(40)));
      const before = await activeRev(store);
      let rejected = false;
      try {
        await inst.install(REF, badChunks());
      } catch {
        rejected = true;
      }
      const after = await activeRev(store);
      const recovered = await inst.recover(REF); // GC any abandoned staging
      checks.push({
        name: 'E5 partial-not-active',
        ok: rejected && after === before && after === prior.datasetRevision && recovered === 0,
        detail: `rejected=${rejected} active=${after}(prior ${before}) recover=${recovered}`,
      });
    } catch (e) {
      checks.push({ name: 'E5 partial-not-active', ok: false, detail: String((e as Error)?.message ?? e) });
    } finally {
      await store.close();
    }
  }

  // E6 — recover() idempotent / no-op on a clean dataset.
  {
    const store = await makeStore();
    try {
      const inst = new SnapshotInstaller(store, { schemaVersion: 1 });
      const r = await inst.install(REF, toChunks(makeRecords(20)));
      const n1 = await inst.recover(REF);
      const n2 = await inst.recover(REF);
      const aRev = await activeRev(store);
      checks.push({ name: 'E6 recovery-idempotent', ok: n1 === 0 && n2 === 0 && aRev === r.datasetRevision, detail: `recover=${n1},${n2} active=${aRev}` });
    } catch (e) {
      checks.push({ name: 'E6 recovery-idempotent', ok: false, detail: String((e as Error)?.message ?? e) });
    } finally {
      await store.close();
    }
  }

  // E7 — delete tombstones: deleting all keys publishes an empty (legal) revision.
  {
    const store = await makeStore();
    try {
      const inst = new SnapshotInstaller(store, { schemaVersion: 1 });
      const recs = makeRecords(15);
      const base = await inst.install(REF, toChunks(recs));
      const ops = recs.map((r) => ({ op: 'delete' as const, key: r.key }));
      const d = await inst.applyDelta(REF, ops, { baseRevision: base.datasetRevision });
      const aRev = await activeRev(store);
      const rows = await rowsOf(store, aRev);
      checks.push({ name: 'E7 delete-tombstone', ok: aRev === d.datasetRevision && rows.length === 0 && d.deletedKeys.length === 15, detail: `rev=${aRev} rows=${rows.length} deleted=${d.deletedKeys.length}` });
    } catch (e) {
      checks.push({ name: 'E7 delete-tombstone', ok: false, detail: String((e as Error)?.message ?? e) });
    } finally {
      await store.close();
    }
  }

  return { engine: detectEngine(), checks };
}

function detectEngine(): string {
  const ua = navigator.userAgent;
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/AppleWebKit/.test(ua) && !/Chrome/.test(ua) && !/Chromium/.test(ua)) return 'webkit';
  if (/Chrome\//.test(ua) || /Chromium\//.test(ua)) return 'chromium';
  return 'unknown';
}

declare global {
  // eslint-disable-next-line no-var
  var __SP5W08_ENGINE__: { ready: boolean; run: typeof run };
}
globalThis.__SP5W08_ENGINE__ = { ready: true, run };
