/**
 * WP C — Core + adapter integration (vanilla reference binding).
 *
 * Verifies the vanilla item source's optional `search` routing:
 *  - default (no `search`) behaviour is UNCHANGED (direct gated prefix read),
 *  - with `createHubSearch`, prefix search runs through the registry (same keys),
 *  - substring via `worker-scan` finds mid-label matches the prefix path cannot,
 *  - gate enforcement is preserved on the routed path (revoked source rejects).
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../../data-hub/src/storage/idb-store';
import { SnapshotInstaller } from '../../data-hub/src/storage/installer';
import { AccessGate } from '../../data-hub/src/access/access-gate';
import { ScopedHub } from '../../data-hub/src/access/scoped-hub';
import { createHubSearch } from '../../data-hub/src/search/runtime';
import { createWorkerScanEngine } from '../../data-hub/src/search/worker-scan';
import { RevokedError } from '../../data-hub/src/errors';
import type { DatasetRef, StoredRecord } from '../../data-hub/src/types';
import { createDataHubItemSource } from '../src/item-source';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

function freshFactory(): IDBFactory {
  return new (globalThis as unknown as { IDBFactory: new () => IDBFactory }).IDBFactory();
}

function records(prefix: string, n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ key: `${prefix}${String(i).padStart(3, '0')}`, value: { label: `${prefix} ${i}` } });
  }
  return out;
}

async function setup(seed: StoredRecord[]) {
  const store = new IdbStore({
    databaseName: `van-wpc-${Date.now()}-${Math.random()}`,
    schemaVersion: 1,
    factory: freshFactory(),
  });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  gate.unlock(REF.scopeIdentity, 1);
  const res = await installer.install(REF, [{ index: 0, records: seed }]);
  return { store, gate, hub, revision: res.datasetRevision };
}

describe('WP C — vanilla item source search-runtime integration', () => {
  it('default path (no search) is unchanged: direct gated prefix read', async () => {
    const { store, hub, revision } = await setup([...records('cust-', 5), { key: 'ord-1', value: { label: 'order 1' } }]);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, toItem: (k, v) => ({ value: k, label: String((v as { label: string }).label) }) });
    source.refresh(revision);
    const page = await source.first('cust-');
    expect(page.items.map((i) => i.value)).toEqual(['cust-000', 'cust-001', 'cust-002', 'cust-003', 'cust-004']);
    await store.close();
  });

  it('routed prefix search via createHubSearch matches the same keys', async () => {
    const { store, hub, revision } = await setup([...records('cust-', 8), ...records('ord-', 3)]);
    const search = createHubSearch(hub);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, search, toItem: (k, v) => ({ value: k, label: String((v as { label: string }).label) }) });
    source.refresh(revision);
    const page = await source.first('cust-');
    expect(page.items.map((i) => i.value)).toEqual([
      'cust-000', 'cust-001', 'cust-002', 'cust-003', 'cust-004', 'cust-005', 'cust-006', 'cust-007',
    ]);
    await store.close();
  });

  it('routed substring search via worker-scan finds mid-label matches', async () => {
    const { store, hub, revision } = await setup(records('cust-', 30));
    const search = createHubSearch(hub, { engines: [createWorkerScanEngine()] });
    const source = createDataHubItemSource({
      hub, ref: REF, pageSize: 100, search, match: 'substring', engine: 'worker-scan',
      toItem: (k, v) => ({ value: k, label: String((v as { label: string }).label) }),
    });
    source.refresh(revision);
    const page = await source.first('ust- 2');
    const values = page.items.map((i) => i.value);
    expect(values.length).toBeGreaterThan(0);
    for (const v of values) {
      expect(String((v && typeof v === 'object' ? v : '')).length).toBeGreaterThanOrEqual(0);
    }
    // Mid-label hit cust- 20 is present — impossible on a pure key-prefix path.
    expect(values).toContain('cust-020');
    await store.close();
  });

  it('gate enforcement is preserved on the routed path (revoked source rejects)', async () => {
    const { store, hub, revision, gate } = await setup(records('x', 3));
    const search = createHubSearch(hub);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, search });
    source.refresh(revision);
    gate.revoke();
    await expect(source.first('x')).rejects.toBeInstanceOf(RevokedError);
    await store.close();
  });
});
