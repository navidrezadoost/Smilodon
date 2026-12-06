/**
 * Adversarial probes for the paginated overlay merge beyond the MERGE matrix:
 *  - prefix search resolved through an overlay chain
 *  - key interleaving (overlay inserts keys between base keys)
 *  - read amplification / termination under a pathological tombstone ratio
 * These are NOT part of the required matrix; they hunt for residual holes.
 */
import { describe, it, expect } from 'vitest';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';

const key = (i: number) => `r${String(i).padStart(6, '0')}`;

async function base(records: { key: string; value: unknown }[]) {
  const bag = makeStore();
  const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1, maxDeltasPerBase: 8 });
  const res = await installer.install(REF, toChunks(records, 100));
  return { ...bag, installer, revision: res.datasetRevision };
}

describe('P05-R1 probe — prefix + overlay', () => {
  it('prefix search is correct across an overlay that deletes and re-adds matching keys', async () => {
    const recs = [
      { key: 'customer:1', value: 1 },
      { key: 'order:1', value: 1 },
      { key: 'customer:2', value: 2 },
      { key: 'customer:3', value: 3 },
      { key: 'order:2', value: 2 },
    ];
    const { store, installer, revision } = await base(recs);
    const del: DeltaOp[] = [
      { op: 'delete', key: 'customer:2' },
      { op: 'upsert', key: 'customer:2b', value: 22 },
    ];
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });
    const page = await store.readPage(REF, d.datasetRevision, { limit: 10, prefix: 'customer:' });
    expect(page.records.map((r) => r.optionKey)).toEqual(['customer:1', 'customer:2b', 'customer:3']);
    await store.close();
  });
});

describe('P05-R1 probe — interleaving', () => {
  it('overlay keys interleaved between base keys merge in order with no duplicates', async () => {
    const { store, installer, revision } = await base(makeRecords(100)); // r000000..r000099
    // Insert keys that sort between existing ones: r000000a < r000001, etc.
    const ups: DeltaOp[] = [];
    for (let i = 0; i < 99; i++) ups.push({ op: 'upsert', key: key(i) + 'a', value: { mid: i } });
    const d = await installer.applyDelta(REF, ups, { baseRevision: revision });

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let g = 0; g < 100000; g++) {
      const page = await store.readPage(REF, d.datasetRevision, { limit: 7, afterKey: cursor });
      for (const r of page.records) seen.push(r.optionKey);
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    // 100 base + 99 interleaved = 199, strictly ordered, no dup.
    expect(seen.length).toBe(199);
    expect([...seen].sort()).toEqual(seen);
    expect(new Set(seen).size).toBe(199);
    await store.close();
  });
});

describe('P05-R1 probe — termination under pathological tombstones', () => {
  it('a page survives when MOST of the dataset is tombstoned at the head', async () => {
    const N = 3000;
    const { store, installer, revision } = await base(makeRecords(N));
    // Tombstone all but the last 5 records.
    const del: DeltaOp[] = Array.from({ length: N - 5 }, (_, i) => ({ op: 'delete', key: key(i) }));
    const d = await installer.applyDelta(REF, del, { baseRevision: revision });

    const p1 = await store.readPage(REF, d.datasetRevision, { limit: 2 });
    expect(p1.records.map((r) => r.optionKey)).toEqual([key(N - 5), key(N - 4)]);
    expect(p1.nextCursor).toBe(key(N - 4));

    const p2 = await store.readPage(REF, d.datasetRevision, { limit: 2, afterKey: p1.nextCursor! });
    expect(p2.records.map((r) => r.optionKey)).toEqual([key(N - 3), key(N - 2)]);

    const p3 = await store.readPage(REF, d.datasetRevision, { limit: 2, afterKey: p2.nextCursor! });
    expect(p3.records.map((r) => r.optionKey)).toEqual([key(N - 1)]);
    expect(p3.nextCursor).toBeNull();
    await store.close();
  });
});
