/**
 * WP C — Core + adapter integration: route adapter search through the package's search runtime.
 *
 * Verifies the React item source's optional `search` routing:
 *  - default (no `search`) behaviour is UNCHANGED (direct gated prefix read),
 *  - with `createHubSearch`, prefix search runs through the registry (same normalized keys),
 *  - substring via the `worker-scan` engine finds mid-label matches the prefix path cannot,
 *  - gate enforcement is preserved on the routed path (revoked source still rejects).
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
import { createDataHubItemSource } from '../src/select-context';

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
    databaseName: `react-wpc-${Date.now()}-${Math.random()}`,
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

describe('WP C — React item source search-runtime integration', () => {
  it('default path (no search) is unchanged: direct gated prefix read', async () => {
    const { store, hub, revision } = await setup([...records('cust-', 5), { key: 'ord-1', value: { label: 'order 1' } }]);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, revision });
    const page = await source.first('cust-');
    expect(page.items.map((i) => i.value)).toEqual(['cust-000', 'cust-001', 'cust-002', 'cust-003', 'cust-004']);
    await store.close();
  });

  it('routed prefix search via createHubSearch matches the same keys', async () => {
    const { store, hub, revision } = await setup([...records('cust-', 8), ...records('ord-', 3)]);
    const search = createHubSearch(hub);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, revision, search });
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
      hub, ref: REF, pageSize: 100, revision, search, match: 'substring', engine: 'worker-scan',
    });
    // Labels are `cust- NN`; 'ust- 2' matches the label of cust- 2, cust- 20..29.
    const page = await source.first('ust- 2');
    const values = page.items.map((i) => i.value);
    expect(values.length).toBeGreaterThan(0);
    // Every hit's rendered label contains the (normalized) substring.
    for (const item of page.items) {
      expect(item.label.includes('ust- 2')).toBe(true);
    }
    // And a mid-label hit (cust- 20) is present — impossible on a pure key-prefix path.
    expect(values).toContain('cust-020');
    await store.close();
  });

  it('gate enforcement is preserved on the routed path (revoked source rejects)', async () => {
    const { store, hub, revision, gate } = await setup(records('x', 3));
    const search = createHubSearch(hub);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, revision, search });
    gate.revoke();
    await expect(source.first('x')).rejects.toBeInstanceOf(RevokedError);
    await store.close();
  });
});
