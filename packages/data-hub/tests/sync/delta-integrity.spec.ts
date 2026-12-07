/**
 * P05-R1 Task 4 — Delta & flatten integrity.
 *
 * The review found two defects:
 *  - a DELTA revision declared `aggregateDigest: '811c9dc5'` (the FNV offset basis, i.e. the digest
 *    of the EMPTY string) because it had no chunk list, so every delta collided on the same
 *    constant; and
 *  - `flatten` (compaction) published a full base whose manifest also carried an empty-content
 *    digest (`digestChunks([])`), so the "full content" integrity contract was vacuous.
 *
 * These tests prove the remediation:
 *  - delta digests are content-distinguishing: different change sets and different bases never
 *    share an aggregate digest; an empty delta still digests its base identity; replay onto the
 *    same base is deterministic;
 *  - flattened bases carry a REAL full-content manifest (chunkCount === chunkDigests.length,
 *    aggregateDigest === digestChunks(chunkDigests), and the digests recompute from the rows).
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import { digestChunk, digestChunks, digestDelta } from '../../src/storage/integrity';
import { makeStore, makeRecords, toChunks, REF } from '../helpers';

const installerOn = (store: IdbStore) => new SnapshotInstaller(store, { schemaVersion: 1 });

/** Read all published rows for a revision ordered by optionKey (matches flatten write order). */
async function readRowsByKey(store: IdbStore, revision: number, pageSize = 100_000) {
  const rows: Array<{ key: string; value: unknown }> = [];
  for await (const rec of store.streamOrdered(REF, revision, pageSize)) {
    rows.push({ key: rec.optionKey, value: rec.value });
  }
  return rows;
}

describe('P05-R1 Task 4 — delta integrity', () => {
  it('OLD BUG is gone: two different deltas do NOT share the FNV-empty constant 811c9dc5', async () => {
    const a = digestDelta(1, [{ key: 'r000001', deleted: false, value: { v: 1 } }]);
    const b = digestDelta(1, [{ key: 'r000002', deleted: false, value: { v: 2 } }]);
    expect(a).not.toBe(b);
    expect(a).not.toBe('811c9dc5');
    expect(b).not.toBe('811c9dc5');
    // (the digest of the empty chunk list is exactly the old buggy constant)
    expect(digestChunks([])).toBe('811c9dc5');
  });

  it('same ops on DIFFERENT bases digest differently (base identity is covered)', () => {
    const ops: DeltaOp[] = [{ op: 'upsert', key: 'r000000', value: { v: 9 } }];
    const d1 = digestDelta(1, ops.map((o) => ({ key: o.key, deleted: false, value: o.op === 'upsert' ? o.value : undefined })));
    const d2 = digestDelta(2, ops.map((o) => ({ key: o.key, deleted: false, value: o.op === 'upsert' ? o.value : undefined })));
    expect(d1).not.toBe(d2);
  });

  it('an EMPTY change set still digests its base (a no-op at base R differs from base R+1)', () => {
    expect(digestDelta(1, [])).not.toBe(digestDelta(2, []));
    // ...and it is not the vacuous empty-string digest.
    expect(digestDelta(1, [])).not.toBe(digestChunks([]));
  });

  it('delta digest is order-independent over the op set (canonical) and idempotent on replay', () => {
    const ops: DeltaOp[] = [
      { op: 'upsert', key: 'r000002', value: { v: 2 } },
      { op: 'delete', key: 'r000001' },
      { op: 'upsert', key: 'r000000', value: { v: 0 } },
    ];
    const toOps = (xs: DeltaOp[]) =>
      xs.map((o) =>
        o.op === 'delete'
          ? { key: o.key, deleted: true }
          : { key: o.key, deleted: false, value: o.value },
      );
    const forward = digestDelta(5, toOps(ops));
    const reversed = digestDelta(5, toOps([...ops].reverse()));
    expect(forward).toBe(reversed); // canonical sort → same digest regardless of delivery order
    expect(forward).toBe(digestDelta(5, toOps(ops))); // deterministic replay
  });

  it('applying DIFFERENT deltas onto the same base produces DISTINCT manifest aggregate digests', async () => {
    const { store } = makeStore();
    const installer = installerOn(store);
    const baseA = await installer.install(REF, toChunks(makeRecords(10), 10));

    // Base's digest is a real content digest.
    const baseManifest = (await store.getActiveManifest(REF))!;
    expect(baseManifest.integrityMetadata.aggregateDigest).not.toBe('811c9dc5');

    // Deltas chain: each applies onto the immediately preceding active revision.
    const r1 = await installer.applyDelta(
      REF,
      [{ op: 'upsert', key: 'r000000', value: { v: 'A' } }],
      { baseRevision: baseA.datasetRevision },
    );
    const r2 = await installer.applyDelta(
      REF,
      [{ op: 'upsert', key: 'r000001', value: { v: 'B' } }],
      { baseRevision: r1.datasetRevision },
    );
    expect(r1.integrityMetadata.aggregateDigest).not.toBe(r2.integrityMetadata.aggregateDigest);
    expect(r1.integrityMetadata.aggregateDigest).not.toBe('811c9dc5');
    expect(r2.integrityMetadata.aggregateDigest).not.toBe('811c9dc5');
    // Delta contract stays internally consistent with its single logical chunk.
    expect(r1.integrityMetadata.chunkCount).toBe(1);
    expect(r1.integrityMetadata.chunkDigests).toHaveLength(1);
    expect(r1.integrityMetadata.aggregateDigest).toBe(
      digestChunks(r1.integrityMetadata.chunkDigests),
    );
    await store.close();
  });
});

describe('P05-R1 Task 4 — flatten produces a REAL full-content integrity manifest', () => {
  it('flattened base: chunkCount === chunkDigests.length and aggregateDigest recomputes from rows', async () => {
    const { store } = makeStore();
    const installer = installerOn(store);

    // Build a base then stack deltas so the next delta (or an explicit flatten) compacts.
    const base = await installer.install(REF, toChunks(makeRecords(50), 10));
    // Two more overlays above the base (deltaCount grows); then force a flatten.
    await installer.applyDelta(REF, [{ op: 'delete', key: 'r000000' }], {
      baseRevision: base.datasetRevision,
    });
    const active = (await store.getActiveManifest(REF))!;
    expect(active.origin).toBeDefined();

    const { datasetRevision: flatRev } = await installer.flatten(REF, active.datasetRevision, {
      pageSize: 8,
    });
    const flat = (await store.getActiveManifest(REF))!;
    expect(flat.datasetRevision).toBe(flatRev);
    expect(flat.origin).toBeUndefined(); // a full base

    const meta = flat.integrityMetadata;
    // OLD BUG: these were 0 / [] / empty-content digest. Now they are the real content manifest.
    expect(meta.chunkCount).toBeGreaterThan(0);
    expect(meta.chunkDigests.length).toBe(meta.chunkCount);
    expect(meta.aggregateDigest).not.toBe(digestChunks([]));
    expect(meta.aggregateDigest).toBe(digestChunks(meta.chunkDigests));

    // The digests recompute exactly from the stored rows in key order, in pageSize chunks.
    const rows = await readRowsByKey(store, flatRev, 8);
    expect(meta.recordCount).toBe(rows.length);
    const recomputedChunks: string[] = [];
    for (let i = 0; i < rows.length; i += 8) {
      recomputedChunks.push(digestChunk(rows.slice(i, i + 8)));
    }
    expect(meta.chunkDigests).toEqual(recomputedChunks);
    expect(meta.aggregateDigest).toBe(digestChunks(recomputedChunks));
    // Tombstoned record is gone from the compacted base.
    expect(rows.some((r) => r.key === 'r000000')).toBe(false);
    expect(rows.length).toBe(49);
    await store.close();
  });
});
