/**
 * P05-R1 A1 — GC revision-identity safety & liveness (V2-GATE-014 closeout).
 *
 * Complements gc-adr014.spec.ts (aggregate-count-inclusive) by asserting on ACTUAL REVISION
 * IDENTITIES and their ASSOCIATED PERSISTED ROWS (per-revision `records` key ranges), never relying
 * on aggregate row count alone as proof of revision ownership.
 *
 * Each test reads the concrete rows owned by a specific `datasetRevision` via its `recordKeyPrefix`
 * key range and asserts presence/absence for that exact revision identity. Covers the directive's
 * A1 checklist:
 *   - active revision + every required overlay-chain ancestor physically present;
 *   - an UNRELATED retired revision becomes reclaimable after retention/lease expiry;
 *   - reclamation actually reduces retained storage;
 *   - a successful flatten removes dependence on superseded ancestors (origin === undefined);
 *   - superseded ancestors are eventually reclaimed once no longer protected;
 *   - interrupted GC resumes without repeating unsafe deletions;
 *   - frozen tabs cannot indefinitely prevent reclamation (retention floor does not depend on lease);
 *   - expired pinned readers return the defined REVISION_UNAVAILABLE error.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { recordKeyPrefix } from '../../src/storage/schema';
import type { DatasetRef, DatasetRevision, SnapshotChunk, StoredRecord } from '../../src/types';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

function makeStore() {
  return new IdbStore({
    databaseName: `gcid-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    schemaVersion: 2,
    factory: new IDBFactory(),
  });
}

function records(n: number, tag = 'L'): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ key: `r${String(i).padStart(6, '0')}`, value: { label: `${tag}${i}`, n: i } });
  }
  return out;
}
function chunks(recs: readonly StoredRecord[]): SnapshotChunk[] {
  return [{ index: 0, records: recs as StoredRecord[] }];
}

/** The exact set of record keys persisted under one revision's namespace. */
async function rowsForRevision(store: IdbStore, ref: DatasetRef, rev: DatasetRevision): Promise<Set<string>> {
  const db = await store.getDb();
  const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, rev);
  return new Promise<Set<string>>((resolve, reject) => {
    const tx = db.transaction(['records'], 'readonly');
    const os = tx.objectStore('records');
    const keys = new Set<string>();
    const req = os.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) {
        const id = String(cur.value.id);
        // optionKey is the last segment after the revision prefix.
        keys.add(id.slice(prefix.length));
        cur.continue();
      }
    };
    tx.oncomplete = () => resolve(keys);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function anchoredClock() {
  let t = Date.now();
  return {
    now: () => t,
    advance: (ms: number) => {
      t = Math.max(t, Date.now()) + ms;
    },
  };
}

describe('P05-R1 A1 — active revision + overlay ancestors physically present', () => {
  it('3-deep delta chain: r1/r2/r3 each own their persisted rows; nothing reclaimed', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2, maxDeltasPerBase: 8 });
    try {
      const r1 = (await installer.install(REF, chunks(records(40, 'A')))).datasetRevision;
      const r2 = (
        await installer.applyDelta(
          REF,
          [
            { op: 'delete', key: 'r000000' },
            { op: 'upsert', key: 'r000001', value: { label: 'B1', n: 1 } },
          ],
          { baseRevision: r1 },
        )
      ).datasetRevision;
      const r3 = (
        await installer.applyDelta(REF, [{ op: 'upsert', key: 'r000002', value: { label: 'C2', n: 2 } }], {
          baseRevision: r2,
        })
      ).datasetRevision;

      // Prove the exact composition by revision identity.
      const chain = await store.resolveChain(REF, r3);
      expect(chain).toEqual([r3, r2, r1]);

      const rows1 = await rowsForRevision(store, REF, r1);
      const rows2 = await rowsForRevision(store, REF, r2);
      const rows3 = await rowsForRevision(store, REF, r3);
      expect(rows1.size).toBe(40); // full base persisted under r1
      expect(rows2).toEqual(new Set(['r000000', 'r000001'])); // delta rows only
      expect(rows3).toEqual(new Set(['r000002']));

      // Reclaim with retentionMs:0 must protect the whole chain.
      const res = await installer.reclaimRetired(REF, { retentionMs: 0 });
      expect(res.reclaimedRevisions).toEqual([]);

      // Every ancestor's persisted rows are STILL physically present (per identity).
      expect(await rowsForRevision(store, REF, r1)).toEqual(rows1);
      expect(await rowsForRevision(store, REF, r2)).toEqual(rows2);
      expect(await rowsForRevision(store, REF, r3)).toEqual(rows3);

      // And the active view resolves correctly through the chain.
      const view = await store.resolveByKeys(REF, r3, ['r000000', 'r000001', 'r000002', 'r000025']);
      expect(view.has('r000000')).toBe(false); // tombstone
      expect((view.get('r000001') as { label: string }).label).toBe('B1');
      expect((view.get('r000002') as { label: string }).label).toBe('C2');
      expect((view.get('r000025') as { label: string }).label).toBe('A25');
    } finally {
      await store.close();
    }
  });
});

describe('P05-R1 A1 — unrelated retired revision is reclaimable; storage actually shrinks', () => {
  it('two full installs: the retired revision and ONLY its rows are removed', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const clock = anchoredClock();
    try {
      const r1 = (await installer.install(REF, chunks(records(25, 'A')))).datasetRevision;
      const r2 = (await installer.install(REF, chunks(records(25, 'B')))).datasetRevision;

      // Both revisions own their own full rows.
      expect((await rowsForRevision(store, REF, r1)).size).toBe(25);
      expect((await rowsForRevision(store, REF, r2)).size).toBe(25);

      // Within retention → nothing reclaimed, rows unchanged (liveness: not reclaimable early).
      const early = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now });
      expect(early.reclaimedRevisions).toEqual([]);
      expect((await rowsForRevision(store, REF, r1)).size).toBe(25);

      // Past retention → the UNRELATED retired revision r1 is reclaimed, storage shrinks.
      clock.advance(30_001);
      const res = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now });
      expect(res.reclaimedRevisions).toEqual([r1]);
      expect(res.deletedRecordRows).toBe(25);

      // r1's rows are gone, r2's (active) rows are exactly intact — by identity, not count.
      expect((await rowsForRevision(store, REF, r1)).size).toBe(0);
      expect((await rowsForRevision(store, REF, r2)).size).toBe(25);
      expect(await store.getManifest(REF, r1)).toBeNull();
      const active = await store.getActiveManifest(REF);
      expect(active?.datasetRevision).toBe(r2);
    } finally {
      await store.close();
    }
  });

  it('a live lease blocks reclaim past retention; once the lease expires r1 is reclaimed', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const clock = anchoredClock();
    let leaseLive = true;
    try {
      const r1 = (await installer.install(REF, chunks(records(10, 'A')))).datasetRevision;
      await installer.install(REF, chunks(records(10, 'B')));
      clock.advance(120_000);

      const blocked = await installer.reclaimRetired(REF, {
        retentionMs: 30_000,
        now: clock.now,
        isLeaseLive: (_s, _d, rev) => rev === r1 && leaseLive,
      });
      expect(blocked.reclaimedRevisions).toEqual([]);
      expect((await rowsForRevision(store, REF, r1)).size).toBe(10);

      leaseLive = false; // reader released its lease
      const freed = await installer.reclaimRetired(REF, {
        retentionMs: 30_000,
        now: clock.now,
        isLeaseLive: () => false,
      });
      expect(freed.reclaimedRevisions).toEqual([r1]);
      expect((await rowsForRevision(store, REF, r1)).size).toBe(0);
    } finally {
      await store.close();
    }
  });
});

describe('P05-R1 A1 — flatten removes dependence on superseded ancestors', () => {
  it('after flatten the new base has origin===undefined and no longer needs r1/r2 rows', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2, maxDeltasPerBase: 8 });
    const clock = anchoredClock();
    try {
      const r1 = (await installer.install(REF, chunks(records(20, 'A')))).datasetRevision;
      const r2 = (
        await installer.applyDelta(
          REF,
          [
            { op: 'delete', key: 'r000003' },
            { op: 'upsert', key: 'r000005', value: { label: 'E5', n: 5 } },
          ],
          { baseRevision: r1 },
        )
      ).datasetRevision;
      const r3 = await installer.flatten(REF, r2);
      const flat = r3.datasetRevision;
      expect(flat).not.toBe(r2);

      // Flatten produced a full base: no origin (no ancestor dependence).
      const mFlat = await store.getManifest(REF, flat);
      expect(mFlat?.origin).toBeUndefined();
      // Its chain is just itself.
      expect(await store.resolveChain(REF, flat)).toEqual([flat]);
      // The flattened base owns a full set of rows (tombstone dropped).
      const flatRows = await rowsForRevision(store, REF, flat);
      expect(flatRows.size).toBe(19);
      expect(flatRows.has('r000003')).toBe(false);

      // Now flattening's supersession means r1/r2 are unrelated retired revisions. Past retention,
      // reclaim them; the flat base is unaffected because it no longer references them.
      clock.advance(30_001);
      const res = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now });
      expect(new Set(res.reclaimedRevisions)).toEqual(new Set([r1, r2]));
      expect((await rowsForRevision(store, REF, r1)).size).toBe(0);
      expect((await rowsForRevision(store, REF, r2)).size).toBe(0);
      // Flattened base rows still present and the active view resolves.
      expect(await rowsForRevision(store, REF, flat)).toEqual(flatRows);
      const active = await store.getActiveManifest(REF);
      expect(active?.datasetRevision).toBe(flat);
      const view = await store.resolveByKeys(REF, flat, ['r000004', 'r000005']);
      expect((view.get('r000005') as { label: string }).label).toBe('E5');
      expect(view.has('r000004')).toBe(true);
    } finally {
      await store.close();
    }
  });

  it('superseded ancestors are eventually reclaimed once no longer protected', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2, maxDeltasPerBase: 8 });
    const clock = anchoredClock();
    try {
      // Build a delta chain r1<r2<r3 (three revisions, r3 active).
      const r1 = (await installer.install(REF, chunks(records(12, 'A')))).datasetRevision;
      const r2 = (await installer.applyDelta(REF, [{ op: 'upsert', key: 'r000001', value: { n: 1 } }], {
        baseRevision: r1,
      })).datasetRevision;
      const r3 = (await installer.applyDelta(REF, [{ op: 'upsert', key: 'r000002', value: { n: 2 } }], {
        baseRevision: r2,
      })).datasetRevision;
      expect(await store.resolveChain(REF, r3)).toEqual([r3, r2, r1]);

      // While r3 is active, r1/r2 are structurally protected: reclaim removes nothing.
      clock.advance(30_001);
      const protectedPass = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now });
      expect(protectedPass.reclaimedRevisions).toEqual([]);
      expect((await rowsForRevision(store, REF, r1)).size).toBe(12);

      // Flatten r3 → new full base; the old chain r1<r2<r3 is now retired and unprotected.
      const flat = (await installer.flatten(REF, r3)).datasetRevision;
      clock.advance(30_001);
      const res = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now });
      // All three former-chain revisions are reclaimed once the flat base no longer depends on them.
      expect(new Set(res.reclaimedRevisions)).toEqual(new Set([r1, r2, r3]));
      expect((await rowsForRevision(store, REF, r1)).size).toBe(0);
      expect((await rowsForRevision(store, REF, r2)).size).toBe(0);
      expect((await rowsForRevision(store, REF, r3)).size).toBe(0);
      // Only the flat base remains, with its full rows.
      expect((await rowsForRevision(store, REF, flat)).size).toBe(12);
      const revs = await installer.listRevisions(REF);
      expect(revs).toHaveLength(1);
      expect(revs[0]).toMatchObject({ revision: flat, state: 'COMMITTED_ACTIVE' });
    } finally {
      await store.close();
    }
  });
});

describe('P05-R1 A1 — interrupted GC resumes without unsafe deletions', () => {
  it('partial r1 rows already deleted, then resume: only remaining rows deleted, active intact', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const clock = anchoredClock();
    try {
      const r1 = (await installer.install(REF, chunks(records(30, 'A')))).datasetRevision;
      const r2 = (await installer.install(REF, chunks(records(30, 'B')))).datasetRevision;
      clock.advance(30_001);

      // Simulate an interrupted reclaim: delete 12 of r1's 30 rows, then "crash".
      const db = await store.getDb();
      const prefix = recordKeyPrefix(REF.datasetKey, REF.scopeIdentity, r1);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['records'], 'readwrite');
        const os = tx.objectStore('records');
        const req = os.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
        let n = 0;
        req.onsuccess = () => {
          const cur = req.result;
          if (cur && n < 12) {
            cur.delete();
            n += 1;
            cur.continue();
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      const remainingAfterCrash = await rowsForRevision(store, REF, r1);
      expect(remainingAfterCrash.size).toBe(18); // 12 already gone
      expect((await rowsForRevision(store, REF, r2)).size).toBe(30); // active untouched

      // Resume: idempotent completion deletes exactly the remaining 18, preserves r2 exactly.
      const res = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now, batchSize: 8 });
      expect(res.reclaimedRevisions).toEqual([r1]);
      expect(res.deletedRecordRows).toBe(18);
      expect((await rowsForRevision(store, REF, r1)).size).toBe(0);
      expect((await rowsForRevision(store, REF, r2)).size).toBe(30);
      // No unsafe double-delete of the active revision's rows.
      const active = await store.getActiveManifest(REF);
      expect(active?.datasetRevision).toBe(r2);
    } finally {
      await store.close();
    }
  });
});

describe('P05-R1 A1 — frozen tab cannot indefinitely prevent reclamation', () => {
  it('unknown lease + elapsed retention floor ⇒ reclamation proceeds (no lease dependency)', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const clock = anchoredClock();
    try {
      const r1 = (await installer.install(REF, chunks(records(10, 'A')))).datasetRevision;
      await installer.install(REF, chunks(records(10, 'B')));

      // A frozen tab cannot renew a lease; its lease status is "unknown". The time-based floor is
      // the safety mechanism, so once it elapses reclamation MUST proceed regardless of lease.
      clock.advance(30_001);
      const res = await installer.reclaimRetired(REF, {
        retentionMs: 30_000,
        now: clock.now,
        isLeaseLive: () => 'unknown',
      });
      expect(res.reclaimedRevisions).toEqual([r1]);
      expect((await rowsForRevision(store, REF, r1)).size).toBe(0);
    } finally {
      await store.close();
    }
  });
});

describe('P05-R1 A1 — expired pinned reader returns REVISION_UNAVAILABLE', () => {
  it('a reader pinned to a reclaimed revision gets the defined error, never partial data', async () => {
    const store = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    try {
      const r1 = (await installer.install(REF, chunks(records(8, 'A')))).datasetRevision;
      await installer.install(REF, chunks(records(8, 'B')));
      const res = await installer.reclaimRetired(REF, { retentionMs: 0, now: () => Date.now() + 1_000_000 });
      expect(res.reclaimedRevisions).toContain(r1);

      // Pinned reads of the reclaimed revision fail deterministically.
      await expect(store.resolveByKeys(REF, r1, ['r000000'])).rejects.toMatchObject({
        code: 'REVISION_UNAVAILABLE',
      });
      await expect(store.readPage(REF, r1, { limit: 5 })).rejects.toMatchObject({
        code: 'REVISION_UNAVAILABLE',
      });
    } finally {
      await store.close();
    }
  });
});
