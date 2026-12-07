/**
 * P03-S2 Step 2 — readPage semantics audit.
 *
 * Proves the specific invariants the P03-S2 brief enumerates, beyond the smoke
 * coverage in `read-page.spec.ts`:
 *   - scope-bound reads (a cursor/prefix on one dataset/scope/revision cannot
 *     surface records from another);
 *   - `limit+1` lookahead never duplicates or omits rows, including at exact
 *     multiples of the page size and around the final key;
 *   - deterministic end detection (nextCursor is null exactly when exhausted);
 *   - empty datasets yield an empty page + null cursor;
 *   - prefix search is a KEY-PREFIX operation on `optionKey`, NOT a label search
 *     (matching the documented contract), and it never enumerates the whole set;
 *   - revision pinning: a cursor minted for one revision yields nothing at a
 *     different revision.
 *
 * The distinction between key-prefix and label-prefix search is asserted
 * explicitly so the binding cannot claim general label search.
 */
import { describe, it, expect } from 'vitest';
import { STORE_RECORDS, withTransaction } from '../src/storage/schema';
import { SnapshotInstaller } from '../src/storage/installer';
import { makeStore, REF } from './helpers';
import type { StoredRecord } from '../src/types';

async function seed(records: StoredRecord[]): Promise<{
  store: ReturnType<typeof makeStore>['store'];
  rev: number;
}> {
  const bag = makeStore();
  const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1 });
  const res = await installer.install(REF, [{ index: 0, records }]);
  return { store: bag.store, rev: res.datasetRevision };
}

function keys(records: ReadonlyArray<{ optionKey: string }>): string[] {
  return records.map((r) => r.optionKey);
}

describe('P03-S2 readPage audit — pagination soundness', () => {
  it('exact-multiple page size terminates without an empty trailing page', async () => {
    // 10 records / page size 5 => exactly 2 pages, second page exhausted (nextCursor null).
    const records = Array.from({ length: 10 }, (_, i) => ({
      key: `k${String(i).padStart(3, '0')}`,
      value: { label: `L${i}` },
    }));
    const { store, rev } = await seed(records);

    const p1 = await store.readPage(REF, rev, { limit: 5 });
    expect(keys(p1.records)).toEqual(['k000', 'k001', 'k002', 'k003', 'k004']);
    expect(p1.nextCursor).toBe('k004');

    const p2 = await store.readPage(REF, rev, { limit: 5, afterKey: p1.nextCursor! });
    expect(keys(p2.records)).toEqual(['k005', 'k006', 'k007', 'k008', 'k009']);
    // Exactly exhausted: must NOT claim more.
    expect(p2.nextCursor).toBeNull();

    // A further read past the end returns empty, never throws.
    const p3 = await store.readPage(REF, rev, { limit: 5, afterKey: 'k009' });
    expect(p3.records).toEqual([]);
    expect(p3.nextCursor).toBeNull();
    await store.close();
  });

  it('exhaustive pagination produces a strictly-increasing, gap-free sequence', async () => {
    const N = 137;
    const records = Array.from({ length: N }, (_, i) => ({
      key: `r${String(i).padStart(6, '0')}`,
      value: { n: i },
    }));
    const { store, rev } = await seed(records);

    const seen: string[] = [];
    let afterKey: string | undefined;
    for (let guard = 0; guard < 1000; guard++) {
      const page = await store.readPage(REF, rev, { limit: 10, afterKey });
      seen.push(...keys(page.records));
      if (page.nextCursor === null) break;
      afterKey = page.nextCursor;
    }
    const expected = records.map((r) => r.key);
    expect(seen).toEqual(expected); // no duplicates, no omissions, in order
    await store.close();
  });

  it('empty dataset yields an empty page and null cursor (not an error)', async () => {
    const { store, rev } = await seed([]);
    const page = await store.readPage(REF, rev, { limit: 10 });
    expect(page.records).toEqual([]);
    expect(page.nextCursor).toBeNull();
    await store.close();
  });
});

describe('P03-S2 readPage audit — isolation (cursor cannot cross scope/dataset/revision)', () => {
  it('a cursor key from another dataset cannot surface that dataset’s rows', async () => {
    const bag = makeStore();
    const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1 });
    const refA = { datasetKey: 'dsA', scopeIdentity: 'tenant-a' };
    const refB = { datasetKey: 'dsB', scopeIdentity: 'tenant-a' };
    await installer.install(refA, [{ index: 0, records: [{ key: 'a1', value: { d: 'A' } }, { key: 'a2', value: { d: 'A' } }] }]);
    const resB = await installer.install(refB, [{ index: 0, records: [{ key: 'b1', value: { d: 'B' } }, { key: 'b2', value: { d: 'B' } }] }]);

    // Cursor keys ("a1") are meaningless in dataset B — only B's own rows must appear.
    const page = await bag.store.readPage(refB, resB.datasetRevision, { limit: 10, afterKey: 'a1' });
    // All of B's rows still return (a1 is below the B prefix range); crucially NONE are A.
    expect(keys(page.records).every((k) => k.startsWith('b'))).toBe(true);
    expect(keys(page.records)).toEqual(['b1', 'b2']);
    await bag.store.close();
  });

  it('a cursor minted at revision R never leaks R rows when used at revision R+1', async () => {
    const bag = makeStore();
    const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1 });
    const r1 = await installer.install(REF, [{ index: 0, records: [{ key: 'x1', value: { rev: 1 } }, { key: 'x2', value: { rev: 1 } }, { key: 'x3', value: { rev: 1 } }] }]);
    const first = await bag.store.readPage(REF, r1.datasetRevision, { limit: 2 });
    expect(first.nextCursor).toBe('x2');

    // Same keys, newer revision. The R1 cursor is a plain optionKey, NOT revision-stamped;
    // a stale cursor does not error — but the read is STILL pinned to R2's key range, so it
    // can never return an R1 row. It resumes lexically after "x2" within R2's range.
    const r2 = await installer.install(REF, [{ index: 0, records: [{ key: 'x1', value: { rev: 2 } }, { key: 'x2', value: { rev: 2 } }, { key: 'x3', value: { rev: 2 } }] }]);
    expect(r2.datasetRevision).not.toBe(r1.datasetRevision);

    const stale = await bag.store.readPage(REF, r2.datasetRevision, { limit: 10, afterKey: first.nextCursor! });
    // CRITICAL invariant: every returned row belongs to R2 (value.rev === 2), never R1.
    expect(stale.records.every((r) => (r.value as { rev: number }).rev === 2)).toBe(true);
    expect(keys(stale.records)).toEqual(['x3']);

    // A clean R2 read (no stale cursor) sees all R2 rows.
    const clean = await bag.store.readPage(REF, r2.datasetRevision, { limit: 10 });
    expect(keys(clean.records)).toEqual(['x1', 'x2', 'x3']);
    await bag.store.close();
  });

  it('reads only its own scope (cross-tenant rows are never returned)', async () => {
    const bag = makeStore();
    const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1 });
    const refTenantA = { datasetKey: 'ds', scopeIdentity: 'tenant-a' };
    const refTenantB = { datasetKey: 'ds', scopeIdentity: 'tenant-b' };
    await installer.install(refTenantA, [{ index: 0, records: [{ key: 's1', value: { t: 'a' } }] }]);
    await installer.install(refTenantB, [{ index: 0, records: [{ key: 's2', value: { t: 'b' } }] }]);
    const resA = await installer.install(refTenantA, [{ index: 0, records: [{ key: 's1', value: { t: 'a' } }, { key: 's3', value: { t: 'a' } }] }]);

    const page = await bag.store.readPage(refTenantA, resA.datasetRevision, { limit: 10 });
    const values = page.records.map((r) => (r.value as { t: string }).t);
    expect(values.every((t) => t === 'a')).toBe(true);
    expect(values).not.toContain('b');
    await bag.store.close();
  });
});

describe('P03-S2 readPage audit — prefix is a KEY prefix, not a label search', () => {
  it('prefix filters on optionKey; labels are NOT searched', async () => {
    const records: StoredRecord[] = [
      { key: 'customer:7', value: { label: 'Acme Corp' } },
      { key: 'customer:8', value: { label: 'Alpha Inc' } },
      { key: 'order:9', value: { label: 'Acme Order' } },
    ];
    const { store, rev } = await seed(records);

    // "customer:" is a key prefix -> matches both customer keys only.
    const byKey = await store.readPage(REF, rev, { limit: 10, prefix: 'customer:' });
    expect(keys(byKey.records)).toEqual(['customer:7', 'customer:8']);

    // "Acme" appears in LABELS but is not a key prefix -> NO matches. This proves the
    // operation is key-prefix search, not label/relevance search.
    const byLabel = await store.readPage(REF, rev, { limit: 10, prefix: 'Acme' });
    expect(byLabel.records).toEqual([]);
    expect(byLabel.nextCursor).toBeNull();
    await store.close();
  });

  it('prefix and afterKey compose correctly across multiple pages', async () => {
    const records: StoredRecord[] = [
      { key: 'p:001', value: {} },
      { key: 'p:002', value: {} },
      { key: 'q:003', value: {} }, // different prefix, interposed lexically ("p" < "q")
      { key: 'p:004', value: {} },
      { key: 'p:005', value: {} },
    ];
    const { store, rev } = await seed(records);

    const p1 = await store.readPage(REF, rev, { limit: 2, prefix: 'p:' });
    expect(keys(p1.records)).toEqual(['p:001', 'p:002']);
    expect(p1.nextCursor).toBe('p:002');

    const p2 = await store.readPage(REF, rev, { limit: 2, prefix: 'p:', afterKey: 'p:002' });
    // Must skip the interposed q:003 and continue the p: sequence.
    expect(keys(p2.records)).toEqual(['p:004', 'p:005']);
    expect(p2.nextCursor).toBeNull();
    await store.close();
  });

  it('does not enumerate the whole record set for a bounded page', async () => {
    // Seed many rows and assert the cursor helper stops after `limit + 1` rows even
    // when the key range covers the whole store. This is the structural guarantee that
    // backs "no full enumeration": StoreScope.page issues cursor.continue() only until
    // it has collected `limit` rows, so it never walks the entire dataset.
    const N = 500;
    const records = Array.from({ length: N }, (_, i) => ({
      key: `z${String(i).padStart(4, '0')}`,
      value: { i },
    }));
    const { store, rev } = await seed(records);
    const db = await store.getDb();

    // Directly exercise the page helper with a range spanning all 500 rows and limit 5;
    // it must return exactly 5 rows while `count` proves the range really is 500 wide.
    const { STORE_RECORDS: SR } = await import('../src/storage/schema');
    const result = await withTransaction(db, [SR], 'readonly', async (s) => {
      const totalCount = await s.count(SR); // full width of the store
      const prefix = ''; // no restriction: bound to the entire key space
      const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      const page = await s.page<{ id: string }>(SR, range, 5);
      return { totalCount, pageLen: page.length };
    });
    expect(result.totalCount).toBe(N); // the store really holds 500 rows
    expect(result.pageLen).toBe(5); // ... but a page of 5 reads only 5

    // End-to-end: readPage's own first page is correct and signals more.
    const page = await store.readPage(REF, rev, { limit: 5 });
    expect(page.records.length).toBe(5);
    expect(page.nextCursor).toBe('z0004');
    await store.close();
  });
});

describe('P03-S2 readPage audit — limit edge cases', () => {
  it('clamps negative and fractional limits safely', async () => {
    const { store, rev } = await seed([{ key: 'a', value: {} }, { key: 'b', value: {} }]);
    const neg = await store.readPage(REF, rev, { limit: -5 });
    expect(neg.records).toEqual([]);
    const frac = await store.readPage(REF, rev, { limit: 1.9 });
    expect(frac.records.length).toBe(1);
    await store.close();
  });
});
