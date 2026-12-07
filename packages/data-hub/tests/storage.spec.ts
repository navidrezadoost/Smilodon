/**
 * P02-W02 — Persistent storage + P02-W03 — atomic snapshot installation.
 * Real IndexedDB semantics (fake-indexeddb): commit/abort/recovery tested for real.
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../src/storage/idb-store';
import { SnapshotInstaller } from '../src/storage/installer';
import { STORE_MANIFESTS, STORE_STAGING, withTransaction } from '../src/storage/schema';
import {
  StorageVersionError,
  SnapshotInvalidError,
  PublicationAbortedError,
} from '../src/errors';
import {
  makeStore,
  toChunks,
  makeRecords,
  iterateWithFailure,
  REF,
  freshFactory,
  uniqueDbName,
} from './helpers';

async function countStagedRows(store: IdbStore): Promise<number> {
  const db = await store.getDb();
  return withTransaction(db, [STORE_STAGING], 'readonly', (s) => s.count(STORE_STAGING));
}

describe('W02 — IdbStore open/version/manifest', () => {
  it('opens a fresh database and has no active manifest', async () => {
    const { store } = makeStore();
    const active = await store.getActiveManifest(REF);
    expect(active).toBeNull();
    await store.close();
  });

  it('rejects a newer stored schema version (downgrade protection)', async () => {
    const factory = freshFactory();
    const name = uniqueDbName();
    // First, create DB at version 5.
    const high = new IdbStore({ databaseName: name, schemaVersion: 5, factory });
    await high.open();
    await high.close();
    // Now try to open at version 1 → must reject as a downgrade at the DB level.
    const low = new IdbStore({ databaseName: name, schemaVersion: 1, factory, blockedTimeoutMs: 300 });
    await expect(low.open()).rejects.toBeInstanceOf(StorageVersionError);
    await low.close();
  });

  it('auto-closes on versionchange and notifies owner (multi-tab upgrade safety)', async () => {
    const factory = freshFactory();
    const name = uniqueDbName();
    let notified = 0;
    const tab1 = new IdbStore({
      databaseName: name,
      schemaVersion: 1,
      factory,
      onVersionChange: () => {
        notified += 1;
      },
    });
    await tab1.open();

    // Tab 2 opens the SAME db at a higher version; tab 1 must release its connection so the
    // upgrade is not blocked, then fire onVersionChange.
    const tab2 = new IdbStore({ databaseName: name, schemaVersion: 2, factory, blockedTimeoutMs: 2000 });
    await tab2.open();
    // Give the versionchange event a tick to propagate (fake-indexeddb is async).
    await new Promise((r) => setTimeout(r, 20));
    expect(notified).toBe(1);

    // Tab 1's connection was closed; using it again reopens at its version, which is now a
    // downgrade of the (v2) on-disk schema and must be rejected rather than silently accepted.
    await expect(tab1.getActiveManifest(REF)).rejects.toBeInstanceOf(StorageVersionError);
    await tab2.close();
    await tab1.close();
  });

  it('dispose is idempotent and closes cleanly', async () => {
    const { store } = makeStore();
    await store.open();
    await store.close();
    await store.close();
    await expect(store.open()).rejects.toBeTruthy();
  });
});

describe('W03 — atomic snapshot installation', () => {
  it('installs a full snapshot and makes it visible only after commit', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const records = makeRecords(250);
    const result = await installer.install(REF, toChunks(records, 100));

    expect(result.integrityMetadata.recordCount).toBe(250);
    expect(result.integrityMetadata.chunkCount).toBe(3);
    const active = await installer.getActive(REF);
    expect(active?.publicationStatus).toBe('published');
    expect(active?.integrityMetadata.recordCount).toBe(250);
    // staged rows GC'd after publish.
    expect(await countStagedRows(store)).toBe(0);
    await store.close();
  });

  it('never publishes a partially ingested snapshot (injected failure mid-stream)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const records = makeRecords(300);
    const chunks = toChunks(records, 100);

    await expect(
      installer.install(REF, iterateWithFailure(chunks, 1)),
    ).rejects.toBeInstanceOf(PublicationAbortedError);

    // No active manifest should exist.
    expect(await installer.getActive(REF)).toBeNull();
    // Staged rows cleaned up by abandon.
    expect(await countStagedRows(store)).toBe(0);
    await store.close();
  });

  it('rejects out-of-order chunks and publishes nothing', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const bad = [
      { index: 0, records: makeRecords(2) },
      { index: 2, records: makeRecords(2) }, // gap
    ];
    await expect(installer.install(REF, bad)).rejects.toBeInstanceOf(SnapshotInvalidError);
    expect(await installer.getActive(REF)).toBeNull();
    await store.close();
  });

  it('resolves records by primary key for a pinned revision (no hydration)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const records = makeRecords(1000);
    const res = await installer.install(REF, toChunks(records, 100));

    const keys = ['r000000', 'r000123', 'r000999'];
    const map = await store.resolveByKeys(REF, res.datasetRevision, keys);
    expect(map.size).toBe(3);
    expect(map.get('r000123')).toEqual({ label: 'Label 123', n: 123 });
    expect(map.get('missing')).toBeUndefined();
    await store.close();
  });

  it('counts published records for a revision (integrity completeness)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const res = await installer.install(REF, toChunks(makeRecords(77), 20));
    expect(await store.countRecords(REF, res.datasetRevision)).toBe(77);
    await store.close();
  });

  it('a newer install supersedes the active pointer; old revision still readable', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const r1 = await installer.install(REF, toChunks(makeRecords(50), 25));
    const r2 = await installer.install(REF, toChunks(makeRecords(60), 25));
    expect(r2.datasetRevision).toBeGreaterThan(r1.datasetRevision);
    const active = await installer.getActive(REF);
    expect(active?.datasetRevision).toBe(r2.datasetRevision);
    // Old revision data still readable.
    expect(await store.countRecords(REF, r1.datasetRevision)).toBe(50);
    expect(await store.countRecords(REF, r2.datasetRevision)).toBe(60);
    await store.close();
  });
});

describe('W03/D12 — crash recovery', () => {
  it('recover() abandons staged rows left by an interrupted install', async () => {
    const factory = freshFactory();
    const { store } = makeStore(factory);
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

    // Simulate a crash: start an install with a stream that never completes after staging.
    const chunks = toChunks(makeRecords(300), 100);
    async function* stallAfterFirst(): AsyncGenerator<(typeof chunks)[number]> {
      yield chunks[0];
      // Simulate "worker terminated": throw a non-Error to escape the installer's own path
      // is not possible here, so instead we directly leave a staged manifest + rows by
      // calling internal staging via a partial install that we abort by throwing.
      throw new Error('worker terminated mid-stream');
    }
    await expect(installer.install(REF, stallAfterFirst())).rejects.toBeTruthy();

    // After the (failed) install, abandon should already have GC'd; force the "crash" case by
    // writing a fabricated staged manifest + staged row that recover() must clean.
    const db = await store.getDb();
    await withTransaction(db, [STORE_MANIFESTS, STORE_STAGING], 'readwrite', async (s) => {
      await Promise.all([
        s.put(STORE_MANIFESTS, {
          id: 'tenant-a\u0000customers\u00009999999999999',
          kind: 'manifest',
          datasetKey: REF.datasetKey,
          scopeIdentity: REF.scopeIdentity,
          schemaVersion: 1,
          datasetRevision: 999999,
          snapshotGeneration: 999999,
          publicationStatus: 'staged',
          integrityMetadata: { algorithm: 'fnv1a32', recordCount: 1, chunkCount: 1, chunkDigests: [], aggregateDigest: '' },
          stagingId: 'crashed-stage',
          createdAt: Date.now(),
        }),
        s.put(STORE_STAGING, {
          id: 'crashed-stage\u000000000000\u000000000000',
          stagingId: 'crashed-stage',
          chunkIndex: 0,
          recordIndex: 0,
          optionKey: 'orphan',
          value: { x: 1 },
        }),
      ]);
    });
    expect(await countStagedRows(store)).toBe(1);

    const recovered = await installer.recover(REF);
    expect(recovered).toBe(1);
    expect(await countStagedRows(store)).toBe(0);
    // No active manifest from the crash; still null (nothing was published).
    expect(await installer.getActive(REF)).toBeNull();
    await store.close();
  });
});
