/**
 * P06-S3-R4 / R4-A — pinned-read consistency boundary (read-to-GC TOCTOU).
 *
 * The defect: the pinned-read validation (`assertRevisionReadable`) used to run in a SEPARATE
 * `readonly` transaction BEFORE the actual record reads. Between the validation committing and the
 * record read transactions running, a GC reclamation pass could commit the `reclaiming` marker and
 * delete rows, so the reader returned a SUCCESSFUL PARTIAL view.
 *
 * R4-A closes this:
 *  - point-lookup / count reads (`resolveByKeys`, `countRecords`, incl. the full-base row-count
 *    backstop) validate the manifest, the `reclaiming` marker, the overlay-chain dependencies AND
 *    read the records in ONE `readonly` transaction (one consistent snapshot);
 *  - multi-transaction page reads (`readPage`/`streamOrdered`) re-validate the head + every chain
 *    dependency at the RESULT BOUNDARY via the monotonic `reclaiming` marker, so a reclamation that
 *    begins WHILE a page is being assembled is detected and the page is rejected.
 *
 * The negative controls below drive a read that has ALREADY passed its initial readability
 * validation, then — deterministically parked mid-read — commit a real reclamation (marker + at
 * least one destructive batch), and only then resume the reader. The read must NOT return a
 * successful partial result.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { recordKeyPrefix, withTransaction } from '../../src/storage/schema';
import { REF, makeRecords } from '../helpers';

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}

function makeTab(name = `p06-r4a-${Date.now()}-${Math.random()}`, factory = new IDBFactory()): Tab {
  const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function barrier(): { wait: Promise<void>; release: () => void } {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { wait, release };
}

/**
 * Park `readRawLayer` AFTER its first completed raw read (so the reader has passed start validation
 * AND fetched some rows) but BEFORE the page is assembled/returned. A test-controlled barrier runs
 * in place of the next layer read. A `renderDeletes` callback can be invoked while parked to commit a
 * real reclamation. Restores the original on `restore()`.
 */
function parkAfterFirstRawRead(store: IdbStore) {
  const reached = barrier();
  const resume = barrier();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const orig = (store as any).readRawLayer.bind(store);
  let calls = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (store as any).readRawLayer = async (...args: any[]) => {
    const rows = await orig(...args);
    calls += 1;
    if (calls === 1) {
      // Park AFTER the first refill resolved. The reader has real rows in hand but has not returned.
      reached.release();
      await resume.wait;
    }
    return rows;
  };
  return {
    reached: reached.wait,
    resume: () => resume.release(),
    restore: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).readRawLayer = orig;
    },
  };
}

/**
 * Commit ONE destructive whole-revision reclamation of `rev` DIRECTLY (marker + delete all its rows),
 * exactly what a GC pass does, while a reader is parked. Returns once the deletes are committed.
 */
async function reclaimOnce(store: IdbStore, revision: number): Promise<void> {
  const prefix = recordKeyPrefix(REF.datasetKey, REF.scopeIdentity, revision);
  const db = await store.getDb();
  await withTransaction(db, ['records', 'manifests'], 'readwrite', async (s) => {
    // Delete every row of the revision in this single transaction (a committed destructive batch).
    const entries = await s.page('records', IDBKeyRange.bound(prefix, prefix + '\uffff'), 100000);
    await Promise.all(entries.map((e) => s.del('records', e.key)));
    // Deleting the manifest clears any reclaiming marker (same row).
    const mid = `${REF.scopeIdentity}\u0000${REF.datasetKey}\u0000${String(revision).padStart(16, '0')}`;
    await s.del('manifests', mid);
  });
}

describe('P06-S3-R4 / R4-A — read-to-GC race: a read that started before reclamation cannot return a partial', () => {
  it('A-1: readPage (full base) parked mid-read, then reclaimed → REJECTED at the result boundary (no partial success)', async () => {
    const tab = makeTab();
    const r1 = await tab.installer.install(REF, [{ index: 0, records: makeRecords(60) }]);
    await tab.installer.install(REF, [{ index: 0, records: makeRecords(60) }]);

    const park = parkAfterFirstRawRead(tab.store);
    // Start the pinned read of the RETIRED r1; it passes start validation and reads its first page of
    // rows, then parks BEFORE returning.
    const readP = tab.store.readPage(REF, r1.datasetRevision, { limit: 40 });
    const readSettled = readP.then(
      (v) => ({ threw: false as const, v }),
      (e) => ({ threw: true as const, e }),
    );
    await park.reached;

    // Now a GC reclamation of r1 commits during the parked read (marker + destructive batch).
    await reclaimOnce(tab.store, r1.datasetRevision);
    // The manifest is genuinely gone now.
    expect(await tab.store.getManifest(REF, r1.datasetRevision)).toBeNull();

    park.resume();
    const settled = await readSettled;
    park.restore();

    // The read MUST have failed (no successful partial); it must be REVISION_UNAVAILABLE.
    expect(settled.threw).toBe(true);
    if (settled.threw) expect(settled.e).toMatchObject({ code: 'REVISION_UNAVAILABLE' });
    await tab.store.close();
  });

  it('A-2: streamOrdered parked mid-stream, then reclaimed → the in-flight page REJECTS (never a silent partial tail)', async () => {
    const tab = makeTab();
    const r1 = await tab.installer.install(REF, [{ index: 0, records: makeRecords(200) }]);
    await tab.installer.install(REF, [{ index: 0, records: makeRecords(200) }]);

    const park = parkAfterFirstRawRead(tab.store);
    let emitted = 0;
    let threw: unknown;
    const runP = (async () => {
      try {
        // pageSize small ⇒ multiple page reads; park triggers on the first refill of the first page.
        for await (const _rec of tab.store.streamOrdered(REF, r1.datasetRevision, 20)) {
          emitted += 1;
        }
      } catch (e) {
        threw = e;
      }
    })();

    await park.reached;
    await reclaimOnce(tab.store, r1.datasetRevision);
    park.resume();
    await runP;
    park.restore();

    // It must have thrown REVISION_UNAVAILABLE (never completed as if all records were read).
    expect(threw).toMatchObject({ code: 'REVISION_UNAVAILABLE' });
    // And it certainly did not "successfully" emit the full 200 records of a deleted revision.
    expect(emitted).toBeLessThan(200);
    await tab.store.close();
  });

  it('A-3: resolveByKeys validate+read share ONE snapshot — a partial (no-marker) deletion the txn observes is rejected by the row-count backstop, never returned as a sparse map', async () => {
    // This drives the SAME defect through the point-lookup path: validation alone only checks the
    // manifest + `reclaiming` marker. A PARTIAL base (rows deleted, marker NOT yet set — the exact
    // window before the destructive batch's first commit in a real GC resume) is only caught by the
    // row-count backstop. Pre-R4-A the backstop ran in a DIFFERENT transaction than the reads, so a
    // deletion could slip between validation and read. Post-R4-A the backstop is inside the SAME
    // readonly transaction as the record reads: a deletion already committed when that transaction's
    // snapshot is taken makes the validation fail atomically — resolveByKeys rejects, never returns a
    // map missing the drained keys.
    const tab = makeTab();
    const r1 = await tab.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    await tab.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);

    const prefix = recordKeyPrefix(REF.datasetKey, REF.scopeIdentity, r1.datasetRevision);
    const keys = Array.from({ length: 40 }, (_, i) => `r${String(i).padStart(6, '0')}`);

    const db = await tab.store.getDb();
    // Commit a 30-row partial deletion + keep the manifest (marker unset) BEFORE the read reaches its
    // single validation+read transaction. "Already committed when the snapshot is taken" is exactly
    // the reader-observable state the TOCTOU window exposes; because the row-count backstop now runs
    // inside that same snapshot, the reader deterministically observes the drained base and rejects.
    await withTransaction(db, ['records'], 'readwrite', async (s) => {
      const entries = await s.page('records', IDBKeyRange.bound(prefix, prefix + '\uffff'), 30);
      await Promise.all(entries.map((e) => s.del('records', e.key)));
    });
    // Manifest retained, marker unset, 10 rows remain ⇒ a partial base the read must NOT accept.
    expect(await tab.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();
    await expect(tab.store.resolveByKeys(REF, r1.datasetRevision, keys)).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
      details: expect.objectContaining({ reason: 'row-count-mismatch' }),
    });

    // And a FULL reclamation committed before the read is likewise rejected (not a partial map).
    await reclaimOnce(tab.store, r1.datasetRevision);
    await expect(tab.store.resolveByKeys(REF, r1.datasetRevision, keys)).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });
    await tab.store.close();
  });

  it('A-4: countRecords (full base) validates the row count in the SAME snapshot as the count', async () => {
    const tab = makeTab();
    const r1 = await tab.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    await tab.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);

    // Sanity: a live full base counts correctly.
    expect(await tab.store.countRecords(REF, r1.datasetRevision)).toBe(40);

    // Simulate a PARTIAL base WITHOUT the reclaiming marker (some rows deleted) — the row-count
    // backstop, now running in the SAME snapshot as the count, must reject it.
    const prefix = recordKeyPrefix(REF.datasetKey, REF.scopeIdentity, r1.datasetRevision);
    const db = await tab.store.getDb();
    await withTransaction(db, ['records'], 'readwrite', async (s) => {
      const entries = await s.page('records', IDBKeyRange.bound(prefix, prefix + '\uffff'), 8);
      await Promise.all(entries.map((e) => s.del('records', e.key)));
    });
    await expect(tab.store.countRecords(REF, r1.datasetRevision)).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });
    await tab.store.close();
  });

  it('A-5: overlay/tombstone — an ancestor reclaimed mid-page rejects the overlay page (no stale fall-through)', async () => {
    const tab = makeTab();
    // R1 = full base (ancestor). R2 = overlay of R1 (tombstone + upsert) and is the ACTIVE revision.
    const r1 = await tab.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    const r2 = await tab.installer.applyDelta(
      REF,
      [
        { op: 'delete', key: 'r000005' },
        { op: 'upsert', key: 'r000006', value: { label: 'Label 6 CHANGED', n: 6 } },
      ],
      { baseRevision: r1.datasetRevision },
    );
    expect(r2.datasetRevision).toBeGreaterThan(r1.datasetRevision);

    // Park the overlay page read after its first layer refill, then commit a destructive removal of
    // the ANCESTOR (r1) — exactly the dangerous case where a deleted overlay row would otherwise fall
    // through to a now-missing ancestor. The result-boundary re-check must reject the page.
    const park = parkAfterFirstRawRead(tab.store);
    const readP = tab.store.readPage(REF, r2.datasetRevision, { limit: 40 });
    const readSettled = readP.then(
      (v) => ({ threw: false as const, v }),
      (e) => ({ threw: true as const, e }),
    );
    await park.reached;
    await reclaimOnce(tab.store, r1.datasetRevision); // remove the ancestor mid-read
    park.resume();
    const settled = await readSettled;
    park.restore();

    expect(settled.threw).toBe(true);
    if (settled.threw) expect(settled.e).toMatchObject({ code: 'REVISION_UNAVAILABLE' });
    await tab.store.close();
  });
});
