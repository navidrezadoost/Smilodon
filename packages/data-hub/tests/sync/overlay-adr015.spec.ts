/**
 * P05-R1 — ADR-015 incremental storage (copy-on-write overlays + compaction).
 *
 * NEW evidence for the overlay write/read path. These tests are NOT part of the P02–P05 baseline;
 * ADR-015 mandates dedicated failure-injection coverage because the baseline predates the overlay
 * implementation. Every test exercises the real persistence path (SnapshotInstaller + IdbStore over
 * fake-indexeddb with real commit/abort semantics).
 *
 * Invariants covered (ADR-015 "Invariants" §):
 *  1. INV-ATOMIC      — publishing an overlay is a single transaction (no half-applied overlay).
 *  2. INV-NOMIX       — a read for R reads only R's overlay + immutable origin; newer revs don't
 *                       affect R's view.
 *  3. INV-REPLAY      — replaying the same change set is idempotent; a stale base is rejected (CAS).
 *  4. INV-TOMBSTONE   — deletes persist across overlays, survive flatten (⇒ absent), and a
 *                       delete-then-reupsert resolves to the reupsert.
 *  5. INV-CHECKPOINT  — the checkpoint is committed atomically with the revision.
 *  6. INV-PIN         — pinned reads are stable while R lives; REVISION_UNAVAILABLE when reclaimed.
 *  7. INV-KEYID       — an untouched key resolves to the same value before/after a delta.
 *  8. INV-INVALIDATE  — a delta exposes its changed-key set for search/nav invalidation.
 *  9. INV-DEPTH       — depth stays ≤ maxDeltasPerBase; the next delta flattens.
 * Plus: O(change) write cost (no O(N) rows written by a delta), flatten crash-safety, and
 * flatten-vs-concurrent-delta.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import { STORE_RECORDS } from '../../src/storage/schema';
import { SyncRevisionConflictError } from '../../src/errors';
import type { DatasetRef } from '../../src/types';
import { REF, makeRecords } from '../helpers';

function setup(opts: { maxDeltasPerBase?: number } = {}) {
  const store = new IdbStore({
    databaseName: `ovl-${Date.now()}-${Math.random()}`,
    schemaVersion: 2,
    factory: new IDBFactory(),
  });
  const installer = new SnapshotInstaller(store, {
    schemaVersion: 2,
    ...(opts.maxDeltasPerBase !== undefined ? { maxDeltasPerBase: opts.maxDeltasPerBase } : {}),
  });
  return { store, installer, ref: REF };
}

async function seed(installer: SnapshotInstaller, ref: DatasetRef, n: number) {
  return installer.install(ref, [{ index: 0, records: makeRecords(n) }]);
}

/** Resolved live rows of a revision via the overlay-aware reader (public surface). */
async function resolve(
  store: IdbStore,
  ref: DatasetRef,
  revision: number,
  keys: readonly string[],
) {
  const m = await store.resolveByKeys(ref, revision, keys);
  return m;
}

/** All resolved live records of a revision, ordered (uses overlay-aware streamOrdered). */
async function readAll(store: IdbStore, ref: DatasetRef, revision: number) {
  const out = new Map<string, unknown>();
  for await (const r of store.streamOrdered(ref, revision, 3)) out.set(r.optionKey, r.value);
  return out;
}

/** Total rows physically stored in the `records` store (all revisions). */
async function physicalRecordRows(store: IdbStore): Promise<number> {
  const db = await store.getDb();
  return new Promise<number>((resolve, reject) => {
    const tx = db.transaction([STORE_RECORDS], 'readonly');
    const r = tx.objectStore(STORE_RECORDS).count();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

// ---------------------------------------------------------------------------
// INV-ATOMIC + O(change) write cost
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-ATOMIC + O(change) write cost', () => {
  it('a delta writes ONLY the changed rows (O(change)), never the whole base', async () => {
    const { store, installer, ref } = setup();
    const base = await seed(installer, ref, 500);
    expect(await physicalRecordRows(store)).toBe(500); // base = 500 rows

    // 3-key change on a 500-row base.
    await installer.applyDelta(
      ref,
      [
        { op: 'upsert', key: 'r000001', value: 'changed' },
        { op: 'delete', key: 'r000002' },
        { op: 'upsert', key: 'r000999', value: 'new' },
      ],
      { baseRevision: base.datasetRevision },
    );

    // Physical rows grew by exactly the 3 changed keys (2 upserts + 1 tombstone) — NOT by 500.
    expect(await physicalRecordRows(store)).toBe(500 + 3);

    // The active revision carries an origin (it is an overlay) + deltaCount + changedKeys.
    const active = await store.getActiveManifest(ref);
    expect(active?.origin).toBe(base.datasetRevision);
    expect(active?.deltaCount).toBe(1);
    expect(active?.changedKeys?.slice().sort()).toEqual(['r000001', 'r000002', 'r000999']);
  });

  it('a failed delta publish leaves NO partial overlay rows visible (atomicity)', async () => {
    const { store, installer, ref } = setup();
    const base = await seed(installer, ref, 20);
    const before = await physicalRecordRows(store);

    // Force the overlay publish transaction over `records` to throw, mimicking a crash mid-publish.
    const db = await store.getDb();
    const origTxn = db.transaction.bind(db);
    let armed = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).transaction = (names: string | string[], mode?: IDBTransactionMode) => {
      const list = Array.isArray(names) ? names : [names];
      if (armed && mode === 'readwrite' && list.includes(STORE_RECORDS)) {
        armed = false;
        // Abort the whole transaction before any write commits.
        throw new Error('simulated crash before overlay commit');
      }
      return origTxn(names as string | string[], mode);
    };

    await expect(
      installer.applyDelta(ref, [{ op: 'upsert', key: 'r000000', value: 'x' }], {
        baseRevision: base.datasetRevision,
      }),
    ).rejects.toBeInstanceOf(Error);

    // No partial rows; active pointer unchanged; base still fully readable.
    expect(await physicalRecordRows(store)).toBe(before);
    expect((await store.getActiveManifest(ref))!.datasetRevision).toBe(base.datasetRevision);
    const recs = await resolve(store, ref, base.datasetRevision, ['r000000']);
    expect(recs.get('r000000')).toEqual({ label: 'Label 0', n: 0 });
  });
});

// ---------------------------------------------------------------------------
// INV-NOMIX — no mixed-revision reads
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-NOMIX (no mixed-revision reads)', () => {
  it('a pinned read of R is unaffected by later revisions R+1, R+2', async () => {
    const { store, installer, ref } = setup();
    const r1 = await seed(installer, ref, 10);

    // Snapshot R1's resolved view.
    const before = await readAll(store, ref, r1.datasetRevision);

    const r2 = await installer.applyDelta(
      ref,
      [{ op: 'upsert', key: 'r000000', value: 'R2' }, { op: 'delete', key: 'r000001' }],
      { baseRevision: r1.datasetRevision },
    );
    const r3 = await installer.applyDelta(
      ref,
      [{ op: 'upsert', key: 'r000000', value: 'R3' }],
      { baseRevision: r2.datasetRevision },
    );
    void r3;

    // R1's resolved view is byte-for-byte unchanged (immutable origin + own namespace).
    const after = await readAll(store, ref, r1.datasetRevision);
    expect([...after.entries()]).toEqual([...before.entries()]);
    expect(after.get('r000000')).toEqual({ label: 'Label 0', n: 0 });
    expect(after.has('r000001')).toBe(true);

    // R2 sees R2's change; R3 sees R3's change — each pinned to its own immutable chain.
    expect((await resolve(store, ref, r2.datasetRevision, ['r000000'])).get('r000000')).toBe('R2');
    expect((await resolve(store, ref, r3.datasetRevision, ['r000000'])).get('r000000')).toBe('R3');
    expect((await resolve(store, ref, r2.datasetRevision, ['r000001'])).has('r000001')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// INV-REPLAY — idempotent replay + stale-base rejection
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-REPLAY (idempotent replay, stale base rejected)', () => {
  it('applying the same change set twice yields the same resolved state', async () => {
    const { store, installer, ref } = setup();
    const r1 = await seed(installer, ref, 10);
    const ops: DeltaOp[] = [
      { op: 'upsert', key: 'r000003', value: 'v' },
      { op: 'delete', key: 'r000004' },
    ];
    // First application.
    await installer.applyDelta(ref, ops, { baseRevision: r1.datasetRevision });
    const state1 = await readAll(store, ref, (await store.getActiveManifest(ref))!.datasetRevision);

    // Replaying the SAME ops onto the (new) active revision is safe and converges to the same state.
    const active2 = (await store.getActiveManifest(ref))!.datasetRevision;
    await installer.applyDelta(ref, ops, { baseRevision: active2 });
    const state2 = await readAll(store, ref, (await store.getActiveManifest(ref))!.datasetRevision);

    expect([...state2.entries()]).toEqual([...state1.entries()]);
    expect(state2.get('r000003')).toBe('v');
    expect(state2.has('r000004')).toBe(false);
  });

  it('a delta onto a stale base is rejected and does not mutate state', async () => {
    const { store, installer, ref } = setup();
    const r1 = await seed(installer, ref, 5);
    await installer.applyDelta(ref, [{ op: 'upsert', key: 'r000000', value: 'r2' }], {
      baseRevision: r1.datasetRevision,
    });
    // Replaying onto r1 (now stale) must be rejected.
    await expect(
      installer.applyDelta(ref, [{ op: 'upsert', key: 'r000001', value: 'stale' }], {
        baseRevision: r1.datasetRevision,
      }),
    ).rejects.toBeInstanceOf(SyncRevisionConflictError);
    // Active revision's content is untouched.
    const activeRev = (await store.getActiveManifest(ref))!.datasetRevision;
    expect((await resolve(store, ref, activeRev, ['r000001'])).get('r000001')).toEqual({
      label: 'Label 1',
      n: 1,
    });
  });
});

// ---------------------------------------------------------------------------
// INV-TOMBSTONE — deletes persist, survive flatten, delete→reupsert
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-TOMBSTONE', () => {
  it('a deleted key stays deleted across multiple overlays', async () => {
    const { store, installer, ref } = setup();
    let rev = (await seed(installer, ref, 10)).datasetRevision;
    rev = (
      await installer.applyDelta(ref, [{ op: 'delete', key: 'r000005' }], { baseRevision: rev })
    ).datasetRevision;
    rev = (
      await installer.applyDelta(
        ref,
        [{ op: 'upsert', key: 'r000001', value: 'touch' }],
        { baseRevision: rev },
      )
    ).datasetRevision;

    // r000005 remains deleted after later, unrelated deltas.
    expect((await resolve(store, ref, rev, ['r000005'])).has('r000005')).toBe(false);
    // And it is absent from the full resolved stream.
    expect((await readAll(store, ref, rev)).has('r000005')).toBe(false);
  });

  it('delete-then-reupsert resolves to the reupsert (last writer within chain order)', async () => {
    const { store, installer, ref } = setup();
    let rev = (await seed(installer, ref, 5)).datasetRevision;
    rev = (
      await installer.applyDelta(ref, [{ op: 'delete', key: 'r000002' }], { baseRevision: rev })
    ).datasetRevision;
    rev = (
      await installer.applyDelta(
        ref,
        [{ op: 'upsert', key: 'r000002', value: 'back' }],
        { baseRevision: rev },
      )
    ).datasetRevision;
    expect((await resolve(store, ref, rev, ['r000002'])).get('r000002')).toBe('back');
  });

  it('a tombstone survives flatten: after flattening the deleted key is truly absent', async () => {
    const { store, installer, ref } = setup();
    let rev = (await seed(installer, ref, 10)).datasetRevision;
    rev = (
      await installer.applyDelta(ref, [{ op: 'delete', key: 'r000004' }], { baseRevision: rev })
    ).datasetRevision;

    const flat = await installer.flatten(ref, rev);
    expect(flat.datasetRevision).not.toBe(rev);

    // The flattened base is a full revision (no origin) and has NO row for the tombstoned key.
    const m = await store.getManifest(ref, flat.datasetRevision);
    expect(m?.origin).toBeUndefined();
    expect(m?.integrityMetadata.recordCount).toBe(9);
    // Stream of the flattened base has 9 records, none of them r000004.
    const all = await readAll(store, ref, flat.datasetRevision);
    expect(all.size).toBe(9);
    expect(all.has('r000004')).toBe(false);
    // Resolve returns nothing for the deleted key (tombstone dropped, not resurrected from origin).
    expect((await resolve(store, ref, flat.datasetRevision, ['r000004'])).has('r000004')).toBe(
      false,
    );
  });
});

// ---------------------------------------------------------------------------
// INV-CHECKPOINT — atomic with the revision
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-CHECKPOINT', () => {
  it('checkpoint/etag are committed on the overlay revision', async () => {
    const { store, installer, ref } = setup();
    const base = await seed(installer, ref, 5);
    await installer.applyDelta(ref, [{ op: 'upsert', key: 'r000001', value: 'x' }], {
      baseRevision: base.datasetRevision,
      checkpoint: { cursor: 'c1' },
      etag: 'W/"r2"',
    });
    const active = await store.getActiveManifest(ref);
    expect(active?.checkpoint).toEqual({ cursor: 'c1' });
    expect(active?.etag).toBe('W/"r2"');
  });
});

// ---------------------------------------------------------------------------
// INV-PIN — pinned read stability + REVISION_UNAVAILABLE after reclaim
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-PIN', () => {
  it('pinned reads are stable (no flapping) across many newer overlays', async () => {
    const { store, installer, ref } = setup();
    const r1 = await seed(installer, ref, 8);
    const baseline = await readAll(store, ref, r1.datasetRevision);
    let rev = r1.datasetRevision;
    for (let i = 0; i < 5; i++) {
      rev = (
        await installer.applyDelta(ref, [{ op: 'upsert', key: `k${i}`, value: i }], {
          baseRevision: rev,
        })
      ).datasetRevision;
      // Reading r1 after each newer revision yields the identical snapshot every time.
      expect([...((await readAll(store, ref, r1.datasetRevision)).entries())]).toEqual([
        ...baseline.entries(),
      ]);
    }
  });

  it('a pinned read of a RECLAIMED revision surfaces REVISION_UNAVAILABLE', async () => {
    const store = new IdbStore({
      databaseName: `ovl-revunavail-${Date.now()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    // Two full installs so r1 is retired; reclaim it past the retention window.
    const r1 = await installer.install(REF, [{ index: 0, records: makeRecords(5) }]);
    await installer.install(REF, [{ index: 0, records: makeRecords(5) }]);
    const reclaimed = await installer.reclaimRetired(REF, {
      retentionMs: 0,
      now: () => Date.now() + 1_000_000,
    });
    expect(reclaimed.reclaimedRevisions).toContain(r1.datasetRevision);

    // Reading the reclaimed (gone) revision must raise REVISION_UNAVAILABLE, not an empty view.
    await expect(store.resolveByKeys(REF, r1.datasetRevision, ['r000000'])).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });
    await expect(store.readPage(REF, r1.datasetRevision, { limit: 10 })).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// INV-KEYID — untouched key identity is stable
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-KEYID', () => {
  it('a key untouched by a delta resolves to the same value/identity before and after', async () => {
    const { store, installer, ref } = setup();
    const r1 = await seed(installer, ref, 10);
    const beforeMap = await resolve(store, ref, r1.datasetRevision, ['r000007']);
    const value = beforeMap.get('r000007');

    const r2 = await installer.applyDelta(
      ref,
      [{ op: 'upsert', key: 'r000001', value: 'changed' }],
      { baseRevision: r1.datasetRevision },
    );
    const afterMap = await resolve(store, ref, r2.datasetRevision, ['r000007']);
    expect(afterMap.get('r000007')).toEqual(value);
    // The untouched value is served by the (immutable) origin, not rewritten in R2's namespace.
    const m2 = await store.getManifest(ref, r2.datasetRevision);
    expect(m2?.changedKeys).toEqual(['r000001']);
  });
});

// ---------------------------------------------------------------------------
// INV-INVALIDATE — changed-key set exposed for search/nav
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-INVALIDATE', () => {
  it('the overlay manifest exposes exactly the changed-key set of the delta', async () => {
    const { store, installer, ref } = setup();
    const base = await seed(installer, ref, 10);
    await installer.applyDelta(
      ref,
      [
        { op: 'upsert', key: 'r000002', value: 'a' },
        { op: 'delete', key: 'r000009' },
      ],
      { baseRevision: base.datasetRevision },
    );
    const active = await store.getActiveManifest(ref);
    expect(active?.changedKeys?.slice().sort()).toEqual(['r000002', 'r000009']);
  });
});

// ---------------------------------------------------------------------------
// INV-DEPTH — bounded chain, flatten at the cap
// ---------------------------------------------------------------------------

describe('ADR-015 — INV-DEPTH (bounded chain, flatten at cap)', () => {
  it('depth never exceeds maxDeltasPerBase; the delta past the cap triggers a flatten', async () => {
    // maxDeltasPerBase = 3: up to 3 overlays allowed above a base; the 4th delta flattens first.
    const { store, installer, ref } = setup({ maxDeltasPerBase: 3 });
    let rev = (await seed(installer, ref, 20)).datasetRevision;

    const depthOf = async (r: number) => (await store.resolveChain(ref, r)).length - 1;

    // Deltas 1..3 stack onto the base (depth grows 1→3).
    for (let i = 1; i <= 3; i++) {
      rev = (
        await installer.applyDelta(ref, [{ op: 'upsert', key: `k${i}`, value: i }], {
          baseRevision: rev,
        })
      ).datasetRevision;
      expect(await depthOf(rev)).toBe(i);
    }

    // The 4th delta flattens first, then overlays a fresh base: depth drops back to 1.
    rev = (
      await installer.applyDelta(ref, [{ op: 'upsert', key: 'k4', value: 4 }], {
        baseRevision: rev,
      })
    ).datasetRevision;
    expect(await depthOf(rev)).toBe(1);

    // Resolved content is still correct after the flatten+overlay (nothing lost).
    const all = await readAll(store, ref, rev);
    expect(all.size).toBe(20 + 4);
    for (let i = 1; i <= 4; i++) expect(all.get(`k${i}`)).toBe(i);
  });

  it('every live revision’s chain depth is ≤ maxDeltasPerBase over a long delta run', async () => {
    const { store, installer, ref } = setup({ maxDeltasPerBase: 4 });
    let rev = (await seed(installer, ref, 30)).datasetRevision;
    const depths: number[] = [];
    for (let i = 0; i < 12; i++) {
      rev = (
        await installer.applyDelta(ref, [{ op: 'upsert', key: `x${i}`, value: i }], {
          baseRevision: rev,
        })
      ).datasetRevision;
      depths.push((await store.resolveChain(ref, rev)).length - 1);
    }
    expect(Math.max(...depths)).toBeLessThanOrEqual(4);
    // Content integrity through repeated flattens: 30 base + 12 added keys.
    const all = await readAll(store, ref, rev);
    expect(all.size).toBe(30 + 12);
  });
});

// ---------------------------------------------------------------------------
// flatten: crash-safety + idempotence + flatten-vs-concurrent-delta
// ---------------------------------------------------------------------------

describe('ADR-015 — flatten crash-safety, idempotence, concurrency', () => {
  it('flattening an already-full base is a no-op (returns the same revision)', async () => {
    const { installer, ref } = setup();
    const base = await seed(installer, ref, 5);
    const flat = await installer.flatten(ref, base.datasetRevision);
    expect(flat.datasetRevision).toBe(base.datasetRevision);
  });

  it('a crash mid-flatten leaves the old chain fully readable and leaks no visible base', async () => {
    const { store, installer, ref } = setup();
    let rev = (await seed(installer, ref, 20)).datasetRevision;
    rev = (
      await installer.applyDelta(ref, [{ op: 'upsert', key: 'k', value: 'v' }], {
        baseRevision: rev,
      })
    ).datasetRevision;

    // Make the FIRST flatten batch transaction over `records` throw, simulating a crash mid-flatten.
    const db = await store.getDb();
    const origTxn = db.transaction.bind(db);
    let armed = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).transaction = (names: string | string[], mode?: IDBTransactionMode) => {
      const list = Array.isArray(names) ? names : [names];
      if (armed && mode === 'readwrite' && list.includes(STORE_RECORDS)) {
        armed = false;
        throw new Error('simulated crash during flatten');
      }
      return origTxn(names as string | string[], mode);
    };

    await expect(installer.flatten(ref, rev)).rejects.toBeInstanceOf(Error);

    // Old chain still active + readable; the delta's change is preserved.
    const active = await store.getActiveManifest(ref);
    expect(active?.datasetRevision).toBe(rev);
    const all = await readAll(store, ref, rev);
    expect(all.size).toBe(20 + 1);
    expect(all.get('k')).toBe('v');
  });

  it('flatten does not clobber a delta that published concurrently (pointer not moved back)', async () => {
    const { store, installer, ref } = setup();
    let rev = (await seed(installer, ref, 10)).datasetRevision;
    rev = (
      await installer.applyDelta(ref, [{ op: 'upsert', key: 'a', value: 1 }], { baseRevision: rev })
    ).datasetRevision;

    // Start flattening `rev` but concurrently advance the active pointer with a delta first.
    const flatPromise = installer.flatten(ref, rev);
    const concurrent = await installer.applyDelta(
      ref,
      [{ op: 'upsert', key: 'b', value: 2 }],
      { baseRevision: rev },
    );
    await flatPromise;

    // The concurrent delta's revision remains active (flatten must not move the pointer backwards).
    const active = await store.getActiveManifest(ref);
    expect(active?.datasetRevision).toBe(concurrent.datasetRevision);
    const all = await readAll(store, ref, active!.datasetRevision);
    expect(all.get('a')).toBe(1);
    expect(all.get('b')).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// countRecords / readPage stay correct through overlays
// ---------------------------------------------------------------------------

describe('ADR-015 — counts & paging resolve through overlays', () => {
  it('countRecords reflects tombstones across the overlay chain', async () => {
    const { store, installer, ref } = setup();
    // Use a small base then delete several keys across overlays.
    let rev = (await seed(installer, ref, 10)).datasetRevision;
    expect(await store.countRecords(ref, rev)).toBe(10);
    rev = (
      await installer.applyDelta(
        ref,
        [
          { op: 'delete', key: 'r000000' },
          { op: 'delete', key: 'r000001' },
          { op: 'upsert', key: 'zzz', value: 'new' },
        ],
        { baseRevision: rev },
      )
    ).datasetRevision;
    expect(await store.countRecords(ref, rev)).toBe(10 - 2 + 1);
  });

  it('readPage returns the merged, tombstone-suppressed, ordered page', async () => {
    const { store, installer, ref } = setup();
    let rev = (await seed(installer, ref, 8)).datasetRevision;
    rev = (
      await installer.applyDelta(
        ref,
        [
          { op: 'delete', key: 'r000003' },
          { op: 'upsert', key: 'r000100', value: 'tail' },
        ],
        { baseRevision: rev },
      )
    ).datasetRevision;

    const page = await store.readPage(ref, rev, { limit: 100 });
    const keys = page.records.map((r) => r.optionKey);
    expect(keys).not.toContain('r000003'); // tombstoned at the overlay
    expect(keys).toContain('r000100'); // added at the overlay
    expect(keys).toEqual([...keys].sort()); // ordered
    expect(page.nextCursor).toBeNull(); // single short page is final
  });
});
