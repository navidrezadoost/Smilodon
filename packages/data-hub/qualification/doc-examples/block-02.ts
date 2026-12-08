import {
  AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION,
} from '@smilodon/data-hub';

const store = new IdbStore({ databaseName: 'app-data', schemaVersion: CURRENT_SCHEMA_VERSION });
const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
const gate = new AccessGate();                       // locked by default
const hub = new ScopedHub(gate, store, installer);

const ref = { datasetKey: 'customers', scopeIdentity: 'tenant-42' };

// 1) Unlock after your backend authorizes; epoch must strictly increase.
gate.unlock(ref.scopeIdentity, 1);

// 2) Publish a snapshot (atomic, gated).
const chunks = [
  { index: 0, records: [{ key: 'a', value: { name: 'A' } }] },
  { index: 1, records: [{ key: 'b', value: { name: 'B' } }] },
];
const { datasetRevision } = await hub.installSnapshot(ref, chunks);

// 3) Read pages pinned to that revision.
const page = await hub.readPage(ref, datasetRevision, { limit: 50, prefix: 'a' });
console.log(page.records, page.nextCursor);
