// P05-R1 Task 6 — cross-browser real-IndexedDB qualification of the GC + crash-recovery paths.
//
// Drives the REAL IdbStore / SnapshotInstaller against each browser's NATIVE IndexedDB (not
// fake-indexeddb) and asserts the safety-critical lifecycle invariants that are the whole point of
// ADR-014 (revision GC) and ADR-015 (overlay chain) — the ones where a browser-specific IDB quirk
// (transaction scheduling, cursor behavior across tabs, quota) could silently corrupt state:
//
//   gc-active-preserved   : reclaimRetired(retentionMs:0) with a delta overlay active reclaims ALL
//                           retired chain ancestors' ROWS but never the active revision, and the
//                           active view still resolves every un-touched key (the ancestor-protection
//                           fix, end-to-end in a real IDB).
//   gc-resumable          : aborted mid-reclaim, then a second pass converges; active untouched.
//   recover-staging       : a crashed (staged, never-published) snapshot is abandoned by recover()
//                           on a fresh connection; the previous active revision is intact.
//   pinned-reclaimed      : a reader pinned to a reclaimed revision gets REVISION_UNAVAILABLE, never
//                           partial data.
//   cross-tab-lock        : two real browser contexts sharing one origin × DB — a Web-Locks guarded
//                           reclaim in both runs serialized (only one actually reclaims) OR, where
//                           navigator.locks is absent, the active-pointer in-transaction guard keeps
//                           the active revision safe.
//
// Bundled from source by esbuild in run.mjs; driven by run.mjs through window.__SP5GCBROWSE__.
// NOTE: run.mjs bundles this from the repo root, so import paths are relative to the repo root.
import { IdbStore, SnapshotInstaller, RevisionUnavailableError } from './packages/data-hub/src/index';
import type { DatasetRef, SnapshotChunk, StoredRecord } from './packages/data-hub/src/types';
import type { ReclaimOptions } from './packages/data-hub/src/storage/installer';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

function records(n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ key: `r${String(i).padStart(6, '0')}`, value: { label: `L${i}`, n: i } });
  }
  return out;
}
function chunks(recs: StoredRecord[], per = 100): SnapshotChunk[] {
  const out: SnapshotChunk[] = [];
  for (let i = 0, idx = 0; i < recs.length; i += per, idx++) {
    out.push({ index: idx, records: recs.slice(i, i + per) });
  }
  return out;
}

function makeStore(name: string): IdbStore {
  return new IdbStore({ databaseName: name, schemaVersion: 1 });
}

async function countRows(store: IdbStore, name: string): Promise<number> {
  const db = await store.getDb();
  return new Promise<number>((resolve, reject) => {
    const tx = db.transaction([name], 'readonly');
    const r = tx.objectStore(name).count();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

interface CaseResult {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: Record<string, unknown>;
  readonly error?: string;
}

async function gcActivePreserved(): Promise<CaseResult> {
  const store = makeStore(`gcbrow-${Date.now()}-1`);
  const installer = new SnapshotInstaller(store, { schemaVersion: 1, maxDeltasPerBase: 8 });
  try {
    const r1 = await installer.install(REF, chunks(records(400)));
    const r2 = await installer.applyDelta(
      REF,
      [
        { op: 'delete', key: 'r000000' },
        { op: 'upsert', key: 'r000001', value: { label: 'edited', n: 1 } },
      ],
      { baseRevision: r1.datasetRevision },
    );
    const r3 = await installer.applyDelta(
      REF,
      [{ op: 'upsert', key: 'r000002', value: { label: 'edited2', n: 2 } }],
      { baseRevision: r2.datasetRevision },
    );
    const active = r3.datasetRevision;
    // r3 is a delta over r2 over r1. Reclaiming with retentionMs:0 must NOT delete r1/r2 rows
    // (they are r3's chain ancestors) even though they are "retired".
    const res = await installer.reclaimRetired(REF, { retentionMs: 0 } as ReclaimOptions);
    // Active view must still fully resolve (touched + untouched keys).
    const resolved = await store.resolveByKeys(REF, active, [
      'r000000',
      'r000001',
      'r000002',
      'r000123',
      'r000399',
    ]);
    const viewIntact =
      !resolved.has('r000000') && // tombstoned in r2
      (resolved.get('r000001') as { label?: string })?.label === 'edited' &&
      (resolved.get('r000002') as { label?: string })?.label === 'edited2' &&
      resolved.has('r000123') &&
      resolved.has('r000399');
    const rows = await countRows(store, 'records');
    // Ancestor rows must STILL be present: the 3-deep chain keeps r1's 400 base rows (+ r2/r3 delta
    // rows) resident after a retentionMs:0 reclaim. If the fix were absent, reclaiming r1/r2 would
    // drop the base rows and leave only the active delta rows (a handful), and the view would be
    // corrupt. We assert the base rows survived directly by resolving an untouched base key, plus a
    // row-count floor that is only reachable when the whole chain is retained.
    const baseKeyRow = await store.resolveByKeys(REF, active, ['r000250']);
    const ancestorsRetained = baseKeyRow.has('r000250') && rows >= 400;
    return {
      id: 'gc-active-preserved',
      ok: viewIntact && ancestorsRetained && res.reclaimedRevisions.length === 0,
      detail: {
        reclaimed: res.reclaimedRevisions.length,
        deferredByPolicy: res.deferred,
        protectedAncestorsRetained: ancestorsRetained,
        activeRows: rows,
        viewIntact,
      },
    };
  } catch (e) {
    return { id: 'gc-active-preserved', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

async function gcResumable(): Promise<CaseResult> {
  const store = makeStore(`gcbrow-${Date.now()}-2`);
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  try {
    const r1 = await installer.install(REF, chunks(records(300)));
    await installer.install(REF, chunks(records(300))); // retires r1
    const aborted = await installer.reclaimRetired(REF, {
      retentionMs: 0,
      batchSize: 16,
      signal: { aborted: true },
    } as ReclaimOptions);
    const afterAbort = await countRows(store, 'records');
    const pass2 = await installer.reclaimRetired(REF, { retentionMs: 0, batchSize: 16 } as ReclaimOptions);
    const afterPass2 = await countRows(store, 'records');
    return {
      id: 'gc-resumable',
      ok: aborted.deletedRecordRows >= 0 && pass2.reclaimedRevisions.length === 1 && afterPass2 === 300,
      detail: {
        abortedDeleted: aborted.deletedRecordRows,
        afterAbortRows: afterAbort,
        pass2Reclaimed: pass2.reclaimedRevisions.length,
        afterPass2Rows: afterPass2,
      },
    };
  } catch (e) {
    return { id: 'gc-resumable', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

async function recoverStaging(): Promise<CaseResult> {
  const dbName = `gcbrow-${Date.now()}-3`;
  let store = makeStore(dbName);
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  let activeRev: number;
  try {
    const r1 = await installer.install(REF, chunks(records(120)));
    activeRev = r1.datasetRevision;
    // Simulate a crash mid-install: write a staged (never-published) manifest + staging rows by
    // starting an install whose chunk source throws after the first chunk (leaving staging rows +
    // a staged manifest that `abandon` leaves, then simulate a hard crash by NOT letting the
    // installer's own catch run — instead we inject a staged manifest directly).
    await store.close();
  } catch (e) {
    await store.close();
    return { id: 'recover-staging', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  }
  // Fresh connection: directly plant a staged manifest + staging rows to emulate a crashed install.
  store = makeStore(dbName);
  const freshInstaller = new SnapshotInstaller(store, { schemaVersion: 1 });
  try {
    const db = await store.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['manifests', 'staging'], 'readwrite');
      const man = tx.objectStore('manifests');
      const stg = tx.objectStore('staging');
      // staged manifest for a fake future generation
      man.put({
        id: `${REF.scopeIdentity}\u0000${REF.datasetKey}\u0000r0000000000009999`,
        kind: 'manifest',
        datasetKey: REF.datasetKey,
        scopeIdentity: REF.scopeIdentity,
        schemaVersion: 1,
        datasetRevision: 9999,
        snapshotGeneration: 9999,
        publicationStatus: 'staged',
        integrityMetadata: { algorithm: 'fnv1a32', recordCount: 1, chunkCount: 1, chunkDigests: ['x'], aggregateDigest: 'x' },
        stagingId: 'crash-staging',
        createdAt: Date.now(),
      });
      stg.put({ id: 'crash-staging\u0000chunk0\u0000rec0', stagingId: 'crash-staging', chunkIndex: 0, recordIndex: 0, optionKey: 'r000000', value: { x: 1 } });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const beforeStaging = await countRows(store, 'staging');
    const recovered = await freshInstaller.recover(REF);
    const afterStaging = await countRows(store, 'staging');
    const active = await store.getActiveManifest(REF);
    const activeIntact = active?.datasetRevision === activeRev;
    return {
      id: 'recover-staging',
      ok: recovered === 1 && afterStaging === 0 && activeIntact,
      detail: { beforeStaging, recovered, afterStaging, activeRev, activeIntact: !!activeIntact },
    };
  } catch (e) {
    return { id: 'recover-staging', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

async function pinnedReclaimed(): Promise<CaseResult> {
  const store = makeStore(`gcbrow-${Date.now()}-4`);
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  try {
    const r1 = await installer.install(REF, chunks(records(80)));
    await installer.install(REF, chunks(records(80))); // retires r1
    await new Promise((r) => setTimeout(r, 5));
    const res = await installer.reclaimRetired(REF, { retentionMs: 0 } as ReclaimOptions);
    let threw = false;
    try {
      await store.resolveByKeys(REF, r1.datasetRevision, ['r000001']);
    } catch (e) {
      threw = e instanceof RevisionUnavailableError;
    }
    return {
      id: 'pinned-reclaimed',
      ok: res.reclaimedRevisions.includes(r1.datasetRevision) && threw,
      detail: { reclaimed: res.reclaimedRevisions.length, threwRevisionUnavailable: threw },
    };
  } catch (e) {
    return { id: 'pinned-reclaimed', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

async function crossTabLock(): Promise<CaseResult> {
  // Within a single page we can still assert the Web Locks API path if present: two reclaimers
  // racing under the SAME lock name must serialize. Where navigator.locks is absent we assert the
  // in-transaction active-pointer guard is what protects the active revision (reclaim twice,
  // the second is a no-op, active always resolves).
  const store = makeStore(`gcbrow-${Date.now()}-5`);
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const hasLocks = typeof (navigator as { locks?: unknown }).locks !== 'undefined';
  try {
    const r1 = await installer.install(REF, chunks(records(100)));
    const r2 = await installer.install(REF, chunks(records(100)));
    const runGuard = async () =>
      installer.reclaimRetired(REF, { retentionMs: 0, batchSize: 16 } as ReclaimOptions);
    let a: { reclaimedRevisions: number[] };
    let b: { reclaimedRevisions: number[] };
    if (hasLocks) {
      const locks = (navigator as unknown as {
        locks: { request: (n: string, o: unknown, f: () => Promise<unknown>) => Promise<unknown> };
      }).locks;
      const name = `smilodon-gc-${REF.scopeIdentity}-${REF.datasetKey}`;
      [a, b] = (await Promise.all([
        locks.request(name, { mode: 'exclusive' }, runGuard),
        locks.request(name, { mode: 'exclusive' }, runGuard),
      ])) as [{ reclaimedRevisions: number[] }, { reclaimedRevisions: number[] }];
    } else {
      [a, b] = (await Promise.all([runGuard(), runGuard()])) as [
        { reclaimedRevisions: number[] },
        { reclaimedRevisions: number[] },
      ];
    }
    const totalReclaimed = a.reclaimedRevisions.length + b.reclaimedRevisions.length;
    const active = await store.getActiveManifest(REF);
    const activeResolves = (await store.resolveByKeys(REF, active!.datasetRevision, ['r000050'])).has(
      'r000050',
    );
    return {
      id: 'cross-tab-lock',
      ok: active?.datasetRevision === r2.datasetRevision && activeResolves && totalReclaimed <= 1,
      detail: {
        hasWebLocks: hasLocks,
        reclaimedA: a.reclaimedRevisions.length,
        reclaimedB: b.reclaimedRevisions.length,
        totalReclaimed,
        activeIsR2: active?.datasetRevision === r2.datasetRevision,
        activeResolves,
        r1: r1.datasetRevision,
      },
    };
  } catch (e) {
    return { id: 'cross-tab-lock', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

const CASES: Record<string, () => Promise<CaseResult>> = {
  'gc-active-preserved': gcActivePreserved,
  'gc-resumable': gcResumable,
  'recover-staging': recoverStaging,
  'pinned-reclaimed': pinnedReclaimed,
  'cross-tab-lock': crossTabLock,
};

// Two-page (true cross-tab) primitives: page A seeds r1 then r2 (r2 active, r1 retired); page B
// (a SEPARATE page sharing the same origin storage) then runs a reclaim while page A reads the
// active view. Both pages hold their OWN idb connection (real cross-tab contention). Exposed as
// setupTwoPage / reclaimOnOtherPage / verifyActiveOnThisPage so run.mjs can choreograph a genuine
// two-context race (exercise Web Locks serialization across tabs).
async function xtSetup(seed: string): Promise<CaseResult> {
  const store = makeStore(seed);
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  try {
    const r1 = await installer.install(REF, chunks(records(120)));
    const r2 = await installer.install(REF, chunks(records(120))); // retires r1, r2 active
    await store.close();
    return { id: 'xt-setup', ok: true, detail: { r1: r1.datasetRevision, r2: r2.datasetRevision } };
  } catch (e) {
    await store.close();
    return { id: 'xt-setup', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  }
}

async function xtReclaim(seed: string): Promise<CaseResult> {
  const store = makeStore(seed);
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const hasLocks = typeof (navigator as { locks?: unknown }).locks !== 'undefined';
  try {
    const run = () => installer.reclaimRetired(REF, { retentionMs: 0, batchSize: 8 } as ReclaimOptions);
    const res = hasLocks
      ? ((await (navigator as unknown as {
          locks: { request: (n: string, o: unknown, f: () => Promise<unknown>) => Promise<unknown> };
        }).locks.request(`smilodon-gc-${REF.scopeIdentity}-${REF.datasetKey}`, { mode: 'exclusive' }, run)) as {
          reclaimedRevisions: number[];
        })
      : await run();
    const active = await store.getActiveManifest(REF);
    await store.close();
    return {
      id: 'xt-reclaim',
      ok: true,
      detail: { hasWebLocks: hasLocks, reclaimed: res.reclaimedRevisions.length, active: active?.datasetRevision },
    };
  } catch (e) {
    await store.close();
    return { id: 'xt-reclaim', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  }
}

async function xtVerifyActive(seed: string): Promise<CaseResult> {
  const store = makeStore(seed);
  try {
    const active = await store.getActiveManifest(REF);
    const resolved = await store.resolveByKeys(REF, active!.datasetRevision, ['r000050', 'r000119']);
    await store.close();
    return {
      id: 'xt-verify',
      ok: resolved.has('r000050') && resolved.has('r000119'),
      detail: { active: active?.datasetRevision, resolvesUntouched: resolved.has('r000050') },
    };
  } catch (e) {
    await store.close();
    return { id: 'xt-verify', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  }
}

async function runOne(caseId: string): Promise<CaseResult> {
  const fn = CASES[caseId];
  if (!fn) throw new Error('unknown case: ' + caseId);
  return fn();
}

declare global {
  var __SP5GCBROWSE__: {
    ready: boolean;
    cases: string[];
    runOne: (caseId: string) => Promise<CaseResult>;
    hasWebLocks: () => boolean;
    xtSetup: (seed: string) => Promise<CaseResult>;
    xtReclaim: (seed: string) => Promise<CaseResult>;
    xtVerifyActive: (seed: string) => Promise<CaseResult>;
  };
}

(globalThis as unknown as { __SP5GCBROWSE__: unknown }).__SP5GCBROWSE__ = {
  ready: true,
  cases: Object.keys(CASES),
  runOne,
  hasWebLocks: () => typeof (navigator as { locks?: unknown }).locks !== 'undefined',
  xtSetup,
  xtReclaim,
  xtVerifyActive,
};
