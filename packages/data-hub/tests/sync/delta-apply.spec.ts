/**
 * P05-W04 — Atomic delta application (SnapshotInstaller.applyDelta).
 *
 * Verifies the delta path reuses the SAME staged→published transaction as full snapshots and
 * upholds the P05 invariants:
 *  - a partially-applied delta NEVER becomes the active revision;
 *  - a delta based on a no-longer-active revision is rejected (SyncRevisionConflictError);
 *  - a stale base generation is rejected (StaleGenerationError);
 *  - checkpoint + etag commit atomically with the new revision;
 *  - zero-op / full-delete deltas are legal;
 *  - recovery abandons an un-published (staged) delta.
 *
 * Real IndexedDB (fake-indexeddb) semantics: commit / abort / recovery are tested for real.
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import { STORE_MANIFESTS, STORE_STAGING, manifestKey, stageKey, withTransaction } from '../../src/storage/schema';
import {
  SyncRevisionConflictError,
  StaleGenerationError,
  SnapshotInvalidError,
} from '../../src/errors';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';

async function countStagedRows(store: IdbStore): Promise<number> {
  const db = await store.getDb();
  return withTransaction(db, [STORE_STAGING], 'readonly', (s) => s.count(STORE_STAGING));
}

async function readActiveRecords(
  store: IdbStore,
  revision: number,
): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  for await (const rec of store.streamOrdered(REF, revision)) {
    out.set(rec.optionKey, rec.value);
  }
  return out;
}

/** Install a fresh base snapshot and return its revision + generation + installer. */
async function installBase(
  store: IdbStore,
  installer: SnapshotInstaller,
  records: ReturnType<typeof makeRecords>,
  opts?: { checkpoint?: unknown; etag?: string },
) {
  const res = await installer.install(REF, toChunks(records), opts);
  return res;
}

describe('P05-W04 — applyDelta: normal upsert/delete', () => {
  it('applies an upsert+delete change set onto the active revision (new revision, correct records)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

    const base = await installBase(store, installer, makeRecords(10));
    expect(base.datasetRevision).toBe(1);

    const ops: DeltaOp[] = [
      { op: 'upsert', key: 'r000003', value: { label: 'changed', n: 3 } }, // modify
      { op: 'upsert', key: 'r000099', value: { label: 'new', n: 99 } }, // add
      { op: 'delete', key: 'r000005' }, // remove
    ];

    const res = await installer.applyDelta(REF, ops, { baseRevision: base.datasetRevision });
    expect(res.baseRevision).toBe(1);
    expect(res.datasetRevision).toBe(2);
    expect(res.upserts).toBe(2);
    expect(res.deletes).toBe(1);
    expect(res.deletedKeys).toEqual(['r000005']);

    // Active pointer advanced.
    const active = await store.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(2);

    // New revision contents are exactly base with the ops applied.
    const records = await readActiveRecords(store, 2);
    expect(records.size).toBe(10); // 10 - 1 delete + 1 add
    expect(records.get('r000003')).toEqual({ label: 'changed', n: 3 });
    expect(records.get('r000099')).toEqual({ label: 'new', n: 99 });
    expect(records.has('r000005')).toBe(false);
    // untouched record preserved
    expect(records.get('r000001')).toEqual({ label: 'Label 1', n: 1 });

    await store.close();
  });

  it('still stages→publishes via the single transaction (no staged rows left behind)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(5));

    await installer.applyDelta(
      REF,
      [{ op: 'upsert', key: 'r000002', value: 2 }],
      { baseRevision: base.datasetRevision },
    );
    expect(await countStagedRows(store)).toBe(0);
    await store.close();
  });
});

describe('P05-W04 — applyDelta: base divergence is rejected', () => {
  it('rejects a delta whose baseRevision is not active (old revision stays active)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(5));

    // Advance active to rev 2.
    await installer.applyDelta(REF, [{ op: 'upsert', key: 'r000000', value: 'v2' }], {
      baseRevision: base.datasetRevision,
    });

    // A delta based on the now-stale rev 1 must be rejected.
    await expect(
      installer.applyDelta(REF, [{ op: 'upsert', key: 'r000001', value: 'stale' }], {
        baseRevision: base.datasetRevision,
      }),
    ).rejects.toBeInstanceOf(SyncRevisionConflictError);

    // Active stays at rev 2, and its content is unaffected by the rejected delta.
    const active = await store.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(2);
    const records = await readActiveRecords(store, 2);
    expect(records.get('r000000')).toBe('v2');
    expect(records.get('r000001')).toEqual({ label: 'Label 1', n: 1 });

    // No staged rows remain from the rejected attempt.
    expect(await countStagedRows(store)).toBe(0);
    await store.close();
  });

  it('rejects a stale base generation with StaleGenerationError (no partial apply)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(5));
    const capturedGeneration = base.snapshotGeneration;

    // Another delta advances active to a newer generation.
    await installer.applyDelta(REF, [{ op: 'delete', key: 'r000000' }], {
      baseRevision: base.datasetRevision,
    });
    const after = await store.getActiveManifest(REF);
    expect(after!.snapshotGeneration).toBeGreaterThan(capturedGeneration);

    // A delta captured at the old generation with that baseGeneration is rejected as stale.
    // (Its baseRevision is also stale, but baseGeneration is checked for the fast, explicit error.)
    await expect(
      installer.applyDelta(REF, [{ op: 'upsert', key: 'x', value: 1 }], {
        baseRevision: after!.datasetRevision, // make baseRevision CURRENT so only generation is stale
        baseGeneration: capturedGeneration, // but a newer generation already published
      }),
    ).rejects.toBeInstanceOf(StaleGenerationError);

    // Active/history unchanged.
    expect((await store.getActiveManifest(REF))!.datasetRevision).toBe(after!.datasetRevision);
    await store.close();
  });
});

describe('P05-W04 — applyDelta: checkpoint + etag atomicity', () => {
  it('commits checkpoint and etag onto the new manifest', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(5));

    const checkpoint = { cursor: 'abc123', serverTime: 1234 };
    await installer.applyDelta(REF, [{ op: 'upsert', key: 'r000000', value: 'v2' }], {
      baseRevision: base.datasetRevision,
      checkpoint,
      etag: 'W/"rev-2"',
    });

    const active = await store.getActiveManifest(REF);
    expect(active?.checkpoint).toEqual(checkpoint);
    expect(active?.etag).toBe('W/"rev-2"');
    await store.close();
  });

  it('does not leave a committed checkpoint when the delta is rejected', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(5), {
      checkpoint: { cursor: 'base' },
    });

    await expect(
      installer.applyDelta(REF, [{ op: 'upsert', key: 'k', value: 1 }], {
        baseRevision: base.datasetRevision + 99, // wrong base → reject
        checkpoint: { cursor: 'should-not-commit' },
      }),
    ).rejects.toBeInstanceOf(SyncRevisionConflictError);

    const active = await store.getActiveManifest(REF);
    expect(active?.checkpoint).toEqual({ cursor: 'base' });
    await store.close();
  });
});

describe('P05-W04 — applyDelta: edge cases', () => {
  it('applies a zero-op delta as a legal empty change (advances revision, same records)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(5));

    const res = await installer.applyDelta(REF, [], {
      baseRevision: base.datasetRevision,
      checkpoint: { cursor: 'tick' },
    });
    expect(res.upserts).toBe(0);
    expect(res.deletes).toBe(0);
    expect(res.deletedKeys).toEqual([]);
    expect(res.datasetRevision).toBe(2);

    const records = await readActiveRecords(store, 2);
    expect(records.size).toBe(5);
    await store.close();
  });

  it('a delta that deletes every record publishes an empty (zero-record) dataset legally', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(4));

    const ops: DeltaOp[] = makeRecords(4).map((r) => ({ op: 'delete', key: r.key }));
    const res = await installer.applyDelta(REF, ops, { baseRevision: base.datasetRevision });
    expect(res.deletedKeys.length).toBe(4);

    const active = await store.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(2);
    expect(active?.integrityMetadata.recordCount).toBe(0);
    const records = await readActiveRecords(store, 2);
    expect(records.size).toBe(0);
    await store.close();
  });

  it('rejects malformed ops before touching storage', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(3));

    await expect(
      // @ts-expect-error intentionally malformed op
      installer.applyDelta(REF, [{ op: 'frobnicate', key: 'x' }], {
        baseRevision: base.datasetRevision,
      }),
    ).rejects.toBeInstanceOf(SnapshotInvalidError);

    await expect(
      installer.applyDelta(REF, [{ op: 'delete', key: '' }], { baseRevision: base.datasetRevision }),
    ).rejects.toBeInstanceOf(SnapshotInvalidError);

    // Base revision untouched.
    expect((await store.getActiveManifest(REF))!.datasetRevision).toBe(base.datasetRevision);
    await store.close();
  });

  it('honours last-write-wins for repeated upserts to the same key', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(3));

    await installer.applyDelta(
      REF,
      [
        { op: 'upsert', key: 'r000001', value: 'first' },
        { op: 'upsert', key: 'r000001', value: 'second' },
      ],
      { baseRevision: base.datasetRevision },
    );
    const records = await readActiveRecords(store, 2);
    expect(records.get('r000001')).toBe('second');
    await store.close();
  });
});

describe('P05-W04 — applyDelta: crash / partial recovery', () => {
  it('recovery abandons a staged (never-published) delta, leaving the old revision active', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const base = await installBase(store, installer, makeRecords(5));

    // Simulate a crash AFTER a staged manifest + staged rows were written but BEFORE publish.
    // We do this by hand: write a staged manifest row + a staged row with a synthetic stagingId.
    const db = await store.getDb();
    const stagedRevision = base.datasetRevision + 100;
    const stagingId = `${REF.scopeIdentity}\u0000${REF.datasetKey}\u0000g${stagedRevision}`;
    await withTransaction(db, [STORE_MANIFESTS, STORE_STAGING], 'readwrite', async (s) => {
      await s.put(STORE_MANIFESTS, {
        id: manifestKey(REF.datasetKey, REF.scopeIdentity, stagedRevision),
        kind: 'manifest',
        datasetKey: REF.datasetKey,
        scopeIdentity: REF.scopeIdentity,
        schemaVersion: 1,
        datasetRevision: stagedRevision,
        snapshotGeneration: stagedRevision,
        publicationStatus: 'staged',
        integrityMetadata: {
          algorithm: 'fnv1a32',
          recordCount: 1,
          chunkCount: 1,
          chunkDigests: ['x'],
          aggregateDigest: 'x',
        },
        stagingId,
        createdAt: Date.now(),
      });
      await s.put(STORE_STAGING, {
        id: stageKey(stagingId, 0, 0),
        stagingId,
        chunkIndex: 0,
        recordIndex: 0,
        optionKey: 'r000000',
        value: 'partial',
      });
    });
    expect(await countStagedRows(store)).toBeGreaterThan(0);

    // Recovery run at bootstrap abandons the staged delta + GCs staged rows.
    const recovered = await installer.recover(REF);
    expect(recovered).toBeGreaterThanOrEqual(1);
    expect(await countStagedRows(store)).toBe(0);

    // The base revision remains the active one, unaffected.
    const active = await store.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(base.datasetRevision);
    const records = await readActiveRecords(store, base.datasetRevision);
    expect(records.get('r000000')).toEqual({ label: 'Label 0', n: 0 });
    await store.close();
  });
});
