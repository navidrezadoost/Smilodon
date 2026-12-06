/**
 * P03-S3 — Data Hub React binding: framework-free gated item source.
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../../data-hub/src/storage/idb-store';
import { SnapshotInstaller } from '../../data-hub/src/storage/installer';
import { AccessGate } from '../../data-hub/src/access/access-gate';
import { ScopedHub } from '../../data-hub/src/access/scoped-hub';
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
    const key = `${prefix}${String(i).padStart(3, '0')}`;
    out.push({ key, value: { label: `Label ${prefix}${i}` } });
  }
  return out;
}

async function setup(seed: StoredRecord[]) {
  const store = new IdbStore({ databaseName: `react-bind-${Date.now()}-${Math.random()}`, schemaVersion: 1, factory: freshFactory() });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  gate.unlock(REF.scopeIdentity, 1);
  const res = await installer.install(REF, [{ index: 0, records: seed }]);
  return { store, installer, gate, hub, revision: res.datasetRevision };
}

describe('P03-S3 — createDataHubItemSource', () => {
  it('loads the first page after unlocking and pages with the cursor', async () => {
    const { store, hub, revision } = await setup(records('c', 120));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 50, revision });
    const p1 = await source.first();
    expect(p1.count).toBe(50);
    // Default toItem uses value.label when present.
    expect(p1.items[0]).toEqual({ value: 'c000', label: 'Label c0' });
    expect(p1.nextCursor).toBe('c049');

    const p2 = await source.more(p1.nextCursor!);
    expect(p2.items[0].value).toBe('c050');
    const p3 = await source.more(p2.nextCursor!);
    expect(p3.count).toBe(20);
    expect(p3.nextCursor).toBeNull();
    await store.close();
  });

  it('filters by a normalized key prefix on search', async () => {
    const mixed: StoredRecord[] = [
      ...records('cust-', 3),
      { key: 'ord-1', value: { label: 'order' } },
    ];
    const { store, hub, revision } = await setup(mixed);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, revision });
    const page = await source.first('cust-');
    expect(page.items.map((i) => i.value)).toEqual(['cust-000', 'cust-001', 'cust-002']);
    await store.close();
  });

  it('enforces the gate before any fetch (revoked source)', async () => {
    const { store, hub, revision, gate } = await setup(records('x', 3));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, revision });
    gate.revoke();
    await expect(source.first()).rejects.toBeInstanceOf(RevokedError);
    await store.close();
  });

  it('rejects cross-scope reads', async () => {
    const { store, hub, revision } = await setup(records('x', 3));
    const source = createDataHubItemSource({
      hub,
      ref: { ...REF, scopeIdentity: 'tenant-b' },
      pageSize: 10,
      revision,
    });
    await expect(source.first()).rejects.toBeInstanceOf(Error);
    await store.close();
  });

  it('uses a custom toItem mapper (key as value, custom label)', async () => {
    const { store, hub, revision } = await setup([{ key: 'k1', value: { name: 'Ali', d: true } }]);
    const source = createDataHubItemSource({
      hub,
      ref: REF,
      pageSize: 5,
      revision,
      toItem: (key, v) => ({ value: key, label: (v as { name: string }).name, disabled: (v as { d: boolean }).d }),
    });
    const page = await source.first();
    expect(page.items[0]).toEqual({ value: 'k1', label: 'Ali', disabled: true });
    await store.close();
  });

  it('refresh re-pins to a new revision and does not mix revisions within a page', async () => {
    const { store, hub, installer, revision } = await setup(records('r', 3));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10, revision });
    const before = await source.first();
    expect(before.items.map((i) => i.value)).toEqual(['r000', 'r001', 'r002']);
    // Install a new revision with a single record; re-pin.
    const next = await installer.install(REF, [{ index: 0, records: [{ key: 'z9', value: { label: 'Z' } }] }]);
    source.refresh(next.datasetRevision);
    const after = await source.first();
    expect(after.items.map((i) => i.value)).toEqual(['z9']);
    expect(source.currentRevision()).toBe(next.datasetRevision);
    await store.close();
  });
});
