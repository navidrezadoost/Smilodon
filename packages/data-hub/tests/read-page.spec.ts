/**
 * P03 — cursor-paged reads (readPage) for bindings: loadMore ordering, prefix search,
 * exhaustive pagination, and gate-before-fetch through ScopedHub.
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../src/storage/idb-store';
import { SnapshotInstaller } from '../src/storage/installer';
import { AccessGate } from '../src/access/access-gate';
import { ScopedHub } from '../src/access/scoped-hub';
import { AccessDeniedError } from '../src/errors';
import { makeStore, toChunks, makeRecords, REF } from './helpers';

async function seeded(n = 250) {
  const bag = makeStore();
  const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1 });
  const res = await installer.install(REF, toChunks(makeRecords(n), 100));
  return { ...bag, installer, res };
}

describe('P03 — IdbStore.readPage', () => {
  it('returns the first page in option-key order', async () => {
    const { store, res } = await seeded(250);
    const page = await store.readPage(REF, res.datasetRevision, { limit: 3 });
    expect(page.records.map((r) => r.optionKey)).toEqual(['r000000', 'r000001', 'r000002']);
    expect(page.records[0].value).toEqual({ label: 'Label 0', n: 0 });
    expect(page.nextCursor).toBe('r000002');
    await store.close();
  });

  it('paginates exhaustively via the cursor until nextCursor is null', async () => {
    const { store, res } = await seeded(25);
    const seen: string[] = [];
    let afterKey: string | undefined;
    let guard = 0;
    for (;;) {
      if (guard++ > 100) throw new Error('runaway pagination');
      const page = await store.readPage(REF, res.datasetRevision, { limit: 10, afterKey });
      for (const r of page.records) seen.push(r.optionKey);
      if (page.nextCursor === null) break;
      afterKey = page.nextCursor;
    }
    expect(seen.length).toBe(25);
    expect(seen[0]).toBe('r000000');
    expect(seen[24]).toBe('r000024');
    // No duplicates (strictly increasing).
    expect([...seen].sort()).toEqual(seen);
    await store.close();
  });

  it('limits a prefix search to matching keys', async () => {
    // Seed a mixed dataset directly on a fresh store.
    const bag = makeStore();
    const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1 });
    const mixed = [
      { key: 'customer:1', value: { kind: 'customer' } },
      { key: 'customer:2', value: { kind: 'customer' } },
      { key: 'order:1', value: { kind: 'order' } },
      { key: 'customer:3', value: { kind: 'customer' } },
    ];
    const res = await installer.install(REF, [{ index: 0, records: mixed }]);
    const page = await bag.store.readPage(REF, res.datasetRevision, { limit: 10, prefix: 'customer:' });
    expect(page.records.map((r) => r.optionKey)).toEqual(['customer:1', 'customer:2', 'customer:3']);
    expect(page.nextCursor).toBeNull();
    await bag.store.close();
  });

  it('returns an empty page and null cursor with limit 0', async () => {
    const { store, res } = await seeded(5);
    const page = await store.readPage(REF, res.datasetRevision, { limit: 0 });
    expect(page.records).toEqual([]);
    expect(page.nextCursor).toBeNull();
    await store.close();
  });
});

describe('P03 — ScopedHub.readPage is gated', () => {
  it('denies a page read while locked', async () => {
    const { store, installer, res } = await seeded(10);
    const gate = new AccessGate();
    const hub = new ScopedHub(gate, store, installer);
    await expect(hub.readPage(REF, res.datasetRevision, { limit: 5 })).rejects.toBeInstanceOf(
      AccessDeniedError,
    );
    await store.close();
  });

  it('permits a page read once the scope is unlocked', async () => {
    const { store, installer, res } = await seeded(10);
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    const hub = new ScopedHub(gate, store, installer);
    const page = await hub.readPage(REF, res.datasetRevision, { limit: 4 });
    expect(page.records.length).toBe(4);
    expect(page.nextCursor).toBe('r000003');
    await store.close();
  });
});
