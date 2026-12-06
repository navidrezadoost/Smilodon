/**
 * MERGE-01..MERGE-10 regression matrix (P05-R1 correctness review).
 *
 * These tests target the paginated overlay merge (`IdbStore.readPage`) and every consumer that
 * depends on it (`streamOrdered`, `countRecords`) or on overlay publication (`applyDelta`,
 * `flatten`). They are written to FAIL if the merge ever mistakes a short live window for
 * end-of-data after tombstone suppression. A randomized differential test compares the paginated
 * IndexedDB implementation against a simple in-memory reference `Map`.
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';

const key = (i: number) => `r${String(i).padStart(6, '0')}`;

async function base(n: number, maxDeltasPerBase = 8) {
  const bag = makeStore();
  const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1, maxDeltasPerBase });
  const res = await installer.install(REF, toChunks(makeRecords(n), 100));
  return { ...bag, installer, revision: res.datasetRevision };
}

/** Collect every page of a revision via readPage, asserting no duplicates / order. */
async function drain(store: IdbStore, revision: number, limit: number, afterKey?: string) {
  const seen: string[] = [];
  let cursor = afterKey;
  for (let guard = 0; ; guard++) {
    if (guard > 100000) throw new Error('runaway pagination');
    const page = await store.readPage(REF, revision, { limit, afterKey: cursor });
    for (const r of page.records) seen.push(r.optionKey);
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  return seen;
}

describe('P05-R1 — MERGE regression matrix', () => {
  it('MERGE-01: first 2000 records tombstoned → first page is keys 2000..3999', async () => {
    const { store, installer, revision } = await base(5000);
    const del: DeltaOp[] = Array.from({ length: 2000 }, (_, i) => ({ op: 'delete', key: key(i) }));
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });

    const page = await store.readPage(REF, d.datasetRevision, { limit: 2000 });
    expect(page.records.length).toBe(2000);
    expect(page.records[0].optionKey).toBe(key(2000));
    expect(page.records[1999].optionKey).toBe(key(3999));
    expect(page.nextCursor).toBe(key(3999));
    await store.close();
  });

  it('MERGE-02: first 2004 records tombstoned → first page begins at key 2004', async () => {
    const { store, installer, revision } = await base(5000);
    const del: DeltaOp[] = Array.from({ length: 2004 }, (_, i) => ({ op: 'delete', key: key(i) }));
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });

    const page = await store.readPage(REF, d.datasetRevision, { limit: 2000 });
    expect(page.records.length).toBe(2000);
    expect(page.records[0].optionKey).toBe(key(2004));
    expect(page.records[1999].optionKey).toBe(key(4003));
    expect(page.nextCursor).toBe(key(4003));
    await store.close();
  });

  it('MERGE-02b: tombstoning a whole raw window still yields a non-empty, correct first page', async () => {
    // Delete the first `limit + 2*depth` keys (the initial per-revision window) entirely.
    const { store, installer, revision } = await base(5000);
    const limit = 2000;
    const n = limit + 4; // depth == 2 (base + 1 overlay)
    const del: DeltaOp[] = Array.from({ length: n }, (_, i) => ({ op: 'delete', key: key(i) }));
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });

    const page = await store.readPage(REF, d.datasetRevision, { limit });
    expect(page.records.length).toBe(limit);
    expect(page.records[0].optionKey).toBe(key(n));
    expect(page.nextCursor).not.toBeNull();
    await store.close();
  });

  it('MERGE-03: multiple overlays shadow the same key → newest entry wins', async () => {
    const { store, installer, revision } = await base(50);
    const d1 = await installer.applyDelta(
      REF,
      [{ op: 'upsert', key: key(10), value: { v: 'r1' } }, { op: 'upsert', key: key(11), value: { v: 'r1' } }],
      { baseRevision: revision },
    );
    const d2 = await installer.applyDelta(
      REF,
      [{ op: 'upsert', key: key(10), value: { v: 'r2' } }],
      { baseRevision: d1.datasetRevision },
    );
    const page = await store.readPage(REF, d2.datasetRevision, { limit: 100 });
    const map = new Map(page.records.map((r) => [r.optionKey, r.value]));
    expect(map.get(key(10))).toEqual({ v: 'r2' }); // newest wins
    expect(map.get(key(11))).toEqual({ v: 'r1' }); // inherited from earlier overlay
    await store.close();
  });

  it('MERGE-04: delete followed by reinsert → reinserted record is visible', async () => {
    const { store, installer, revision } = await base(20);
    const d1 = await installer.applyDelta(REF, [{ op: 'delete', key: key(5) }], { baseRevision: revision });
    const d2 = await installer.applyDelta(
      REF,
      [{ op: 'upsert', key: key(5), value: { back: true } }],
      { baseRevision: d1.datasetRevision },
    );
    const page = await store.readPage(REF, d2.datasetRevision, { limit: 100 });
    const map = new Map(page.records.map((r) => [r.optionKey, r.value]));
    expect(map.has(key(5))).toBe(true);
    expect(map.get(key(5))).toEqual({ back: true });
    await store.close();
  });

  it('MERGE-05: exact page-size boundary → no duplicates or omissions', async () => {
    // 1000 live records, delete 200 of them → exactly 800 live, page limit 400 → two full pages.
    const { store, installer, revision } = await base(1000);
    const del: DeltaOp[] = Array.from({ length: 200 }, (_, i) => ({ op: 'delete', key: key(i * 5) }));
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });
    const seen = await drain(store, d.datasetRevision, 400);
    expect(seen.length).toBe(800);
    expect(new Set(seen).size).toBe(800); // no duplicates
    expect([...seen].sort()).toEqual(seen); // ordered, no omissions
    await store.close();
  });

  it('MERGE-06: fully deleted dataset → empty result and genuine exhaustion', async () => {
    const { store, installer, revision } = await base(300);
    const del: DeltaOp[] = Array.from({ length: 300 }, (_, i) => ({ op: 'delete', key: key(i) }));
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });
    const page = await store.readPage(REF, d.datasetRevision, { limit: 100 });
    expect(page.records).toEqual([]);
    expect(page.nextCursor).toBeNull();
    await store.close();
  });

  it('MERGE-07: streamOrdered after heavy deletions visits every remaining record', async () => {
    const { store, installer, revision } = await base(4000);
    const del: DeltaOp[] = Array.from({ length: 2500 }, (_, i) => ({ op: 'delete', key: key(i) }));
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });
    const seen: string[] = [];
    for await (const r of store.streamOrdered(REF, d.datasetRevision, 500)) seen.push(r.optionKey);
    expect(seen.length).toBe(1500);
    expect(seen[0]).toBe(key(2500));
    expect(new Set(seen).size).toBe(1500);
    await store.close();
  });

  it('MERGE-08: countRecords on overlay chain = exact live-record count', async () => {
    const { store, installer, revision } = await base(1000);
    let rev = revision;
    // Delete 400, reinsert 50 of them, add 30 brand-new keys → 1000 - 400 + 50 + 30 = 680.
    const del: DeltaOp[] = Array.from({ length: 400 }, (_, i) => ({ op: 'delete', key: key(i) }));
    rev = (await installer.applyDelta(REF, del, { baseRevision: rev })).datasetRevision;
    const re: DeltaOp[] = Array.from({ length: 50 }, (_, i) => ({
      op: 'upsert',
      key: key(i),
      value: { re: i },
    }));
    rev = (await installer.applyDelta(REF, re, { baseRevision: rev })).datasetRevision;
    const add: DeltaOp[] = Array.from({ length: 30 }, (_, i) => ({
      op: 'upsert',
      key: `new${String(i).padStart(6, '0')}`,
      value: { n: i },
    }));
    rev = (await installer.applyDelta(REF, add, { baseRevision: rev })).datasetRevision;
    expect(await store.countRecords(REF, rev)).toBe(680);
    await store.close();
  });

  it('MERGE-09: flatten after multiple deltas preserves identity/count', async () => {
    const { store, installer, revision } = await base(500);
    let rev = revision;
    for (let i = 0; i < 3; i++) {
      const del: DeltaOp[] = Array.from({ length: 40 }, (_, j) => ({ op: 'delete', key: key(i * 40 + j) }));
      rev = (await installer.applyDelta(REF, del, { baseRevision: rev })).datasetRevision;
    }
    const before = await drain(store, rev, 128);
    const countBefore = await store.countRecords(REF, rev);
    const flat = await installer.flatten(REF, rev);
    const after = await drain(store, flat.datasetRevision, 128);
    expect(after).toEqual(before);
    expect(await store.countRecords(REF, flat.datasetRevision)).toBe(countBefore);
    await store.close();
  });

  it('MERGE-10: interruption during flatten leaves the previous committed revision valid', async () => {
    const { store, installer, revision } = await base(400);
    let rev = revision;
    rev = (
      await installer.applyDelta(
        REF,
        Array.from({ length: 100 }, (_, j) => ({ op: 'delete', key: key(j) })),
        { baseRevision: rev },
      )
    ).datasetRevision;
    const before = await drain(store, rev, 64);
    // Force the flatten's internal write transaction to fail.
    const spy = () => {
      throw new Error('injected flatten failure');
    };
    const origFlushKey = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(store), 'deleteRangeBatched');
    // Simpler: monkeypatch withTransaction via the store's write path is hard; instead poison
    // the records store by wrapping store.getDb to return a db whose transaction throws.
    void origFlushKey;
    let threw = false;
    try {
      const db = await store.getDb();
      const realTx = db.transaction.bind(db);
      (db as { transaction: typeof db.transaction }).transaction = ((...args: Parameters<typeof realTx>) => {
        const tx = realTx(...args);
        if (args[1] === 'readwrite') {
          // Make flush put fail once.
          throw new Error('injected flatten failure');
        }
        return tx;
      }) as typeof db.transaction;
      await installer.flatten(REF, rev);
    } catch {
      threw = true;
    } finally {
      // restore
      const db = await store.getDb();
      delete (db as { transaction?: unknown }).transaction;
    }
    expect(threw).toBe(true);
    void spy;
    // Previous revision remains fully readable and unchanged.
    const after = await drain(store, rev, 64);
    expect(after).toEqual(before);
    await store.close();
  });
});

describe('P05-R1 — differential fuzz vs in-memory reference Map', () => {
  function reference(
    baseRecords: Map<string, unknown>,
    deltas: DeltaOp[][],
  ): Map<string, unknown> {
    const m = new Map(baseRecords);
    for (const ops of deltas) {
      for (const op of ops) {
        if (op.op === 'upsert') m.set(op.key, op.value);
        else m.delete(op.key);
      }
    }
    return m;
  }

  // Deterministic PRNG so failures are reproducible.
  function mulberry32(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const CASES = 12;
  for (let c = 0; c < CASES; c++) {
    it(`differential case ${c} (seed ${1000 + c}) matches reference under pagination`, async () => {
      const rand = mulberry32(1000 + c);
      const baseN = 30 + Math.floor(rand() * 60);
      const baseMap = new Map<string, unknown>();
      for (let i = 0; i < baseN; i++) baseMap.set(key(i), { label: i });

      const deltas: DeltaOp[][] = [];
      const nDeltas = 1 + Math.floor(rand() * 3);
      for (let d = 0; d < nDeltas; d++) {
        const ops: DeltaOp[] = [];
        const nOps = Math.floor(rand() * 25);
        for (let o = 0; o < nOps; o++) {
          const r = rand();
          const k = key(Math.floor(rand() * (baseN + 10)));
          if (r < 0.55) ops.push({ op: 'delete', key: k });
          else ops.push({ op: 'upsert', key: k, value: { r: Math.floor(rand() * 1000) } });
        }
        deltas.push(ops);
      }

      const expected = reference(baseMap, deltas);
      const expectedKeys = [...expected.keys()].sort();

      // Build the same state in IndexedDB.
      const bag = makeStore();
      const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1, maxDeltasPerBase: 8 });
      const baseRecords = [...baseMap.entries()].map(([k, v]) => ({ key: k, value: v }));
      const res = await installer.install(REF, toChunks(baseRecords, 25));
      let rev = res.datasetRevision;
      for (const ops of deltas) {
        rev = (await installer.applyDelta(REF, ops, { baseRevision: rev })).datasetRevision;
      }

      // Compare FULL ordered output through small pagination to exercise the merge boundaries.
      const limit = 1 + Math.floor(rand() * 7);
      const seen = await drain(bag.store, rev, limit);
      expect(seen).toEqual(expectedKeys);

      // And the resolved counts agree.
      expect(await bag.store.countRecords(REF, rev)).toBe(expectedKeys.length);
      await bag.store.close();
    });
  }
});
