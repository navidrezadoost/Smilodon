/**
 * P03 — Data Hub vanilla binding: gated item source + select wiring.
 */
import { describe, it, expect, vi } from 'vitest';
import { IdbStore } from '../../data-hub/src/storage/idb-store';
import { SnapshotInstaller } from '../../data-hub/src/storage/installer';
import { AccessGate } from '../../data-hub/src/access/access-gate';
import { ScopedHub } from '../../data-hub/src/access/scoped-hub';
import { RevokedError } from '../../data-hub/src/errors';
import type { DatasetRef, StoredRecord } from '../../data-hub/src/types';
import { createDataHubItemSource } from '../src/item-source';
import { attachDataHubSelect, type SelectHost } from '../src/attach';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

function freshFactory(): IDBFactory {
  // `tests/setup.ts` installs fake-indexeddb globals (real IDB semantics).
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
  const store = new IdbStore({ databaseName: `bind-${Date.now()}-${Math.random()}`, schemaVersion: 1, factory: freshFactory() });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  gate.unlock(REF.scopeIdentity, 1);
  const res = await installer.install(REF, [{ index: 0, records: seed }]);
  return { store, installer, gate, hub, revision: res.datasetRevision };
}

describe('P03 — createDataHubItemSource', () => {
  it('loads the first page after unlocking and pages with the cursor', async () => {
    const { store, hub, revision } = await setup(records('c', 120));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 50 });
    source.refresh(revision);

    const p1 = await source.first();
    expect(p1.count).toBe(50);
    expect(p1.items[0]).toEqual({ value: 'c000', label: 'c000' });
    expect(p1.nextCursor).toBe('c049');

    const p2 = await source.more(p1.nextCursor!);
    expect(p2.items[0].value).toBe('c050');
    const p3 = await source.more(p2.nextCursor!);
    expect(p3.count).toBe(20);
    expect(p3.nextCursor).toBeNull();
    await store.close();
  });

  it('filters by a normalized prefix on search', async () => {
    const mixed: StoredRecord[] = [
      ...records('cust-', 3),
      { key: 'ord-1', value: { label: 'order' } },
    ];
    const { store, hub, revision } = await setup(mixed);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10 });
    source.refresh(revision);
    const page = await source.first('cust-');
    expect(page.items.map((i) => i.value)).toEqual(['cust-000', 'cust-001', 'cust-002']);
    await store.close();
  });

  it('enforces the gate before any fetch (locked source)', async () => {
    const { store, hub, revision, gate } = await setup(records('x', 3));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10 });
    source.refresh(revision);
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
    });
    source.refresh(revision);
    await expect(source.first()).rejects.toBeInstanceOf(Error);
    await store.close();
  });

  it('uses a custom toItem mapper', async () => {
    const { store, hub, revision } = await setup([{ key: 'k1', value: { name: 'Ali', d: true } }]);
    const source = createDataHubItemSource({
      hub,
      ref: REF,
      pageSize: 5,
      toItem: (key, v) => ({ value: key, label: (v as { name: string }).name, disabled: (v as { d: boolean }).d }),
    });
    source.refresh(revision);
    const page = await source.first();
    expect(page.items[0]).toEqual({ value: 'k1', label: 'Ali', disabled: true });
    await store.close();
  });
});

describe('P03 — attachDataHubSelect', () => {
  function fakeHost() {
    const calls: Array<{ type: string; listener: (e: { detail?: unknown }) => void }> = [];
    const items: unknown[][] = [];
    const host: SelectHost = {
      setItems(pageItems) {
        items.push([...pageItems]);
      },
      addEventListener(type, listener) {
        calls.push({ type, listener });
      },
      removeEventListener(type) {
        for (let i = calls.length - 1; i >= 0; i--) if (calls[i].type === type) calls.splice(i, 1);
      },
    };
    const fire = (type: string, detail?: unknown) => calls.find((c) => c.type === type)?.listener({ detail });
    return { host, items, fire, calls };
  }

  it('loads the initial page into the host on attach', async () => {
    const { store, hub, revision } = await setup(records('i', 30));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10 });
    source.refresh(revision);
    const { host, items } = fakeHost();
    const binding = attachDataHubSelect({ host, source });
    await binding.search('');
    expect(items.at(-1)!.length).toBe(10);
    binding.detach();
    await store.close();
  });

  it('reacts to the element search event with a filtered first page', async () => {
    const mixed: StoredRecord[] = [...records('aaa', 2), ...records('bbb', 2)];
    const { store, hub, revision } = await setup(mixed);
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10 });
    source.refresh(revision);
    const { host, items, fire } = fakeHost();
    const binding = attachDataHubSelect({ host, source });
    await binding.search('');
    fire('search', { query: 'bbb' });
    await new Promise((r) => setTimeout(r, 10));
    expect(items.at(-1)!.map((i) => (i as { value: string }).value)).toEqual(['bbb000', 'bbb001']);
    binding.detach();
    await store.close();
  });

  it('loads more pages via loadMore and stops at the end', async () => {
    const { store, hub, revision } = await setup(records('m', 25));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10 });
    source.refresh(revision);
    const { host, items } = fakeHost();
    const binding = attachDataHubSelect({ host, source });
    // Let the attach-time initial load settle before overriding the cursor.
    await new Promise((r) => setTimeout(r, 10));
    await binding.search('');
    await binding.loadMore();
    await binding.loadMore();
    // The attach-time initial load also calls setItems, so compare the tail of the sequence.
    expect(items.slice(-3).map((p) => p.length)).toEqual([10, 10, 5]);
    expect(await binding.loadMore()).toBeNull();
    binding.detach();
    await store.close();
  });

  it('reports access errors through onError (does not throw into the event loop)', async () => {
    const { store, hub, revision, gate } = await setup(records('e', 3));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10 });
    source.refresh(revision);
    const { host, fire } = fakeHost();
    const errors: unknown[] = [];
    const binding = attachDataHubSelect({ host, source, onError: (e) => errors.push(e) });
    gate.revoke();
    fire('search', { query: '' });
    await new Promise((r) => setTimeout(r, 10));
    expect(errors[0]).toBeInstanceOf(RevokedError);
    binding.detach();
    await store.close();
  });

  it('detach removes listeners and makes methods inert', async () => {
    const { store, hub, revision } = await setup(records('d', 3));
    const source = createDataHubItemSource({ hub, ref: REF, pageSize: 10 });
    source.refresh(revision);
    const { host, calls } = fakeHost();
    const binding = attachDataHubSelect({ host, source });
    binding.detach();
    expect(calls.length).toBe(0);
    await expect(binding.search('')).rejects.toThrow(/detached/);
    await store.close();
  });
});
