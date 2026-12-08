/**
 * §4.3 — Shared Data Hub fixture for framework Select integrations.
 *
 * Builds a REAL gated Data Hub (IdbStore over fake-indexeddb + ScopedHub) and installs a
 * small "customers" snapshot, so each framework Select integration test renders a REAL Select
 * fed by the shipped Data Hub rather than a synthetic array. Keeps the §4.3 fixtures honest:
 * the items a Select shows come from the hub (or the adapter), exactly as a consumer would see.
 */
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../../packages/data-hub/src/storage/idb-store';
import { SnapshotInstaller } from '../../../packages/data-hub/src/storage/installer';
import { AccessGate } from '../../../packages/data-hub/src/access/access-gate';
import { ScopedHub } from '../../../packages/data-hub/src/access/scoped-hub';
import { CURRENT_SCHEMA_VERSION } from '../../../packages/data-hub/src/storage/schema';
import type { DatasetRef, SnapshotChunk, StoredRecord } from '../../../packages/data-hub/src/types';
import type { SelectItem } from './framework-examples';

export const TENANT: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

let seq = 0;

export interface Fixture {
  hub: ScopedHub;
  store: IdbStore;
  ref: DatasetRef;
  revision: number;
  /** Record keys as installed (these become the option values). */
  keys: string[];
  /** The same data mapped to Select items ({ value: key, label: name }). */
  items: SelectItem[];
  dispose: () => Promise<void>;
}

function buildData(n: number, prefix = 'acme'): { chunks: SnapshotChunk[]; keys: string[]; items: SelectItem[] } {
  const chunks: SnapshotChunk[] = [];
  const keys: string[] = [];
  const items: SelectItem[] = [];
  for (let i = 0; i < n; i += 1) {
    const key = `${prefix}-${String(i).padStart(3, '0')}`;
    const name = `${prefix.toUpperCase()} ${String(i).padStart(3, '0')}`;
    keys.push(key);
    items.push({ value: key, label: name });
    const idx = Math.floor(i / 10);
    if (!chunks[idx]) chunks[idx] = { index: idx, records: [] };
    (chunks[idx].records as StoredRecord[]).push({ key, value: { name } });
  }
  return { chunks, keys, items };
}

/**
 * Create an unlocked hub with an installed snapshot of `n` records and return the ref, the
 * active revision, and the expected Select items. Call `dispose()` when done.
 */
export async function makeHub(n = 12): Promise<Fixture> {
  seq += 1;
  const databaseName = `sm-dh-contract-${seq}-${Math.random().toString(36).slice(2, 8)}`;
  const store = new IdbStore({ databaseName, schemaVersion: CURRENT_SCHEMA_VERSION, factory: new IDBFactory() });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  gate.unlock(TENANT.scopeIdentity, 1);
  const { chunks, keys, items } = buildData(n);
  const result = await hub.installSnapshot(TENANT, chunks);
  return {
    hub,
    store,
    ref: TENANT,
    revision: result.datasetRevision,
    keys,
    items,
    dispose: async () => {
      await store.close();
    },
  };
}

/**
 * Mode A helper: read the deterministic first page from the gated hub and map to Select items.
 * This is the "standalone" integration — the app owns paging and hands the Select an array.
 */
export async function modeAItems(f: Fixture, limit = 50): Promise<SelectItem[]> {
  const page = await f.hub.readPage(f.ref, f.revision, { limit });
  return page.records.map((r) => {
    const name = (r.value as { name?: string } | undefined)?.name;
    return { value: r.optionKey, label: name ?? r.optionKey };
  });
}
