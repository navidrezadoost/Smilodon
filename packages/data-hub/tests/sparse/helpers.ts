/**
 * P04-S2 test helpers: build a full gated data-hub stack (store + gate + installer + hub) over
 * a fresh in-memory IndexedDB and install a published revision.
 */
import type { DatasetRef, DatasetRevision, SnapshotChunk, StoredRecord } from '../../src/types';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { CURRENT_SCHEMA_VERSION } from '../../src/storage/schema';
import { freshFactory, makeRecords, uniqueDbName } from '../helpers';

export interface Stack {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
  ref: DatasetRef;
  dispose(): Promise<void>;
}

export function makeStack(
  ref: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' },
): Stack {
  const factory = freshFactory();
  const name = uniqueDbName('smilodon-sparse');
  const store = new IdbStore({ databaseName: name, schemaVersion: CURRENT_SCHEMA_VERSION, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: CURRENT_SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(ref.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);
  return {
    store,
    installer,
    gate,
    hub,
    ref,
    async dispose() {
      await store.close();
    },
  };
}

/** Install a published revision from raw records (chunked). Returns the revision. */
export async function install(
  stack: Stack,
  records: readonly StoredRecord[],
  per = 500,
): Promise<DatasetRevision> {
  const chunks: SnapshotChunk[] = [];
  for (let i = 0, idx = 0; i < records.length; i += per, idx += 1) {
    chunks.push({ index: idx, records: records.slice(i, i + per) });
  }
  const result = await stack.installer.install(stack.ref, chunks);
  return result.datasetRevision;
}

/** Convenience: install `n` default records. */
export async function installN(stack: Stack, n: number, prefix = 'r'): Promise<DatasetRevision> {
  return install(stack, makeRecords(n, prefix));
}

export { makeRecords };
