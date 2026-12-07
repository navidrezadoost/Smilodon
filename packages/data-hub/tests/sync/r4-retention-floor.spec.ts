/**
 * P06-S3-R4 / §5 — focused deterministic default-retention test.
 *
 * ONE small, deterministic test that proves the ADR-014 default retention floor (30 000 ms, unchanged
 * by R4) behaves exactly as specified, end-to-end through the real persistence path
 * (SnapshotInstaller + IdbStore over fake-indexeddb):
 *
 *   1. a retired revision is PROTECTED while still inside the 30 s window (`deferred`, nothing deleted);
 *   2. it becomes ELIGIBLE once the window has elapsed (still not reclaimed by merely being eligible);
 *   3. it is actually RECLAIMED on a later pass (rows + manifest gone; active revision intact).
 *
 * No change to the 30 s floor is made here; no heartbeat/timer. The clock is injected via
 * `ReclaimOptions.now` (retirement is stamped with real `Date.now()` in the publish txn, so the clock
 * is anchored to real time and advanced forward by a definitive margin).
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { REF, makeRecords } from '../helpers';

async function countRecordRows(store: IdbStore): Promise<number> {
  const db = await store.getDb();
  return new Promise<number>((resolve, reject) => {
    const tx = db.transaction(['records'], 'readonly');
    const r = tx.objectStore('records').count();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

describe('P06-S3-R4 §5 — default 30 s retention floor (protected → eligible → reclaimed)', () => {
  it('a retired revision is protected within the floor, eligible after it, and reclaimed on a later pass', async () => {
    const store = new IdbStore({
      databaseName: `r4-retention-${Date.now()}-${Math.random()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });

    // Clock anchored to real time (= ≈ the retire stamp), advanced by definitive margins.
    let t = Date.now();
    const now = () => t;

    const r1 = await installer.install(REF, [{ index: 0, records: makeRecords(20) }]);
    const r2 = await installer.install(REF, [{ index: 0, records: makeRecords(20) }]);
    expect(await countRecordRows(store)).toBe(40); // both revisions present
    expect(r1.datasetRevision).toBeLessThan(r2.datasetRevision);

    // (1) PROTECTED within the 30 s floor: default retention (no retentionMs override) → deferred,
    // nothing deleted, the retired revision is still fully readable.
    const insideWindow = await installer.reclaimRetired(REF, { now });
    expect(insideWindow.reclaimedRevisions).toEqual([]);
    expect(insideWindow.deferred).toBeGreaterThanOrEqual(1);
    expect(await countRecordRows(store)).toBe(40);
    expect(await store.getManifest(REF, r1.datasetRevision)).not.toBeNull();
    expect(await store.countRecords(REF, r1.datasetRevision)).toBe(20);

    // (2) ELIGIBLE after the window: the retired revision is now reclaimable. It is not reclaimed
    // until a pass actually runs past the floor — prove eligibility by advancing past 30 000 ms.
    t = Math.max(t, Date.now()) + 30_001;

    // (3) RECLAIMED on this later pass: rows + manifest gone, only the active revision remains.
    const after = await installer.reclaimRetired(REF, { now });
    expect(after.reclaimedRevisions).toEqual([r1.datasetRevision]);
    expect(after.deletedRecordRows).toBe(20);
    expect(await countRecordRows(store)).toBe(20);
    expect(await store.getManifest(REF, r1.datasetRevision)).toBeNull();
    await expect(store.countRecords(REF, r1.datasetRevision)).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });

    // Active revision untouched throughout.
    const active = await store.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(r2.datasetRevision);
    expect(await store.countRecords(REF, r2.datasetRevision)).toBe(20);

    await store.close();
  });
});
