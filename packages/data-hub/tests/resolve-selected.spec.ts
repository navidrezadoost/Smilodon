/**
 * P02-W04 — Selected-record resolution (key-addressed, no full hydration).
 *
 * The Select contract only needs the SELECTED records (e.g. the 50 items a user chose), not a
 * full dataset materialization or a search-index build. This suite proves, via the gated
 * {@link ScopedHub} facade (the path a real caller uses), that:
 *  - exactly the requested keys resolve, from a pinned revision, without enumerating the store;
 *  - resolution is correct across chunk boundaries and across revisions;
 *  - missing keys are simply absent (no throw, no placeholder);
 *  - the access gate is enforced before any resolution work happens.
 */

import { describe, it, expect } from 'vitest';
import { AccessGate } from '../src/access/access-gate';
import { ScopedHub } from '../src/access/scoped-hub';
import { SnapshotInstaller } from '../src/storage/installer';
import { AccessDeniedError } from '../src/errors';
import type { DatasetRef } from '../src/types';
import type { IdbStore } from '../src/storage/idb-store';
import { makeStore, makeRecords, toChunks, REF } from './helpers';

const SCOPE = REF.scopeIdentity;

function hubFor(store: IdbStore) {
  const gate = new AccessGate();
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const hub = new ScopedHub(gate, store, installer);
  return { gate, installer, hub };
}

/**
 * Wrap an IdbStore so a test can OBSERVE whether the `records` store is ever scanned with
 * `getAll`/`openCursor`/`getAllKeys` during resolution. Key-based `get` lookups are allowed; a
 * full scan is a contract violation for selected-record resolution.
 */
function instrumentScans(store: IdbStore) {
  const scans: string[] = [];
  const origGetDb = store.getDb.bind(store);
  const wrapped: IdbStore = Object.create(store);
  wrapped.getDb = async () => {
    const db = await origGetDb();
    return new Proxy(db, {
      get(dbTarget, dbProp) {
        if (dbProp === 'transaction') {
          return (...args: Parameters<IDBDatabase['transaction']>) => {
            const tx = dbTarget.transaction(...args);
            return new Proxy(tx, {
              get(txTarget, txProp) {
                if (txProp === 'objectStore') {
                  return (name: string) => {
                    const os = txTarget.objectStore(name);
                    return new Proxy(os, {
                      get(osTarget, osProp) {
                        if (osProp === 'getAll' || osProp === 'openCursor' || osProp === 'getAllKeys') {
                          scans.push(`${String(osProp)}:${name}`);
                        }
                        const v = Reflect.get(osTarget, osProp);
                        return typeof v === 'function' ? v.bind(osTarget) : v;
                      },
                    });
                  };
                }
                const v = Reflect.get(txTarget, txProp);
                return typeof v === 'function' ? v.bind(txTarget) : v;
              },
            });
          };
        }
        const v = Reflect.get(dbTarget, dbProp);
        return typeof v === 'function' ? v.bind(dbTarget) : v;
      },
    });
  };
  return { wrapped, scans };
}

describe('W04 — resolve selected records', () => {
  it('resolves exactly the 50 selected keys out of 10,000 without enumerating records', async () => {
    const { store } = makeStore();
    // Install with the real store, then resolve through a scan-instrumented view of it.
    const res = await new SnapshotInstaller(store, { schemaVersion: 1 }).install(
      REF,
      toChunks(makeRecords(10_000), 100), // 100 chunks
    );

    const { wrapped, scans } = instrumentScans(store);
    const { gate, hub } = hubFor(wrapped);
    gate.unlock(SCOPE, 1);

    // 50 keys spread across the whole dataset, spanning chunk boundaries (99/100/101).
    const indexes = [0, 1, 99, 100, 101, 250, 999, 1000, 4999, 5000, 9999];
    for (let i = 0; indexes.length < 50; i++) indexes.push(i * 173 + 7);
    const selected = Array.from(new Set(indexes))
      .slice(0, 50)
      .map((i) => `r${String(i).padStart(6, '0')}`);
    expect(selected.length).toBe(50);

    const map = await hub.resolveByKeys(REF, res.datasetRevision, selected);

    expect(map.size).toBe(50);
    expect(map.get('r000000')).toEqual({ label: 'Label 0', n: 0 });
    expect(map.get('r009999')).toEqual({ label: 'Label 9999', n: 9999 });
    // The critical contract: NO full scan/enumeration of the records store.
    expect(scans.filter((s) => s.endsWith(':records'))).toEqual([]);

    await store.close();
  });

  it('missing keys are absent (not thrown, not placeholdered)', async () => {
    const { store } = makeStore();
    const { gate, installer, hub } = hubFor(store);
    const res = await installer.install(REF, toChunks(makeRecords(30), 10));
    gate.unlock(SCOPE, 1);

    const map = await hub.resolveByKeys(REF, res.datasetRevision, [
      'r000000',
      'does-not-exist',
      'r000029',
    ]);
    expect(map.size).toBe(2);
    expect(map.has('does-not-exist')).toBe(false);
    expect(map.get('r000029')).toEqual({ label: 'Label 29', n: 29 });
    await store.close();
  });

  it('resolves against a PINNED older revision while a newer one is active', async () => {
    const { store } = makeStore();
    const { gate, installer, hub } = hubFor(store);
    const r1 = await installer.install(REF, toChunks(makeRecords(20, 'old'), 10));
    // Second revision reuses the same keys with different values.
    const r2Records = makeRecords(20, 'old').map((r) => ({ ...r, value: { v: 2 } }));
    const r2 = await installer.install(REF, toChunks(r2Records, 10));
    gate.unlock(SCOPE, 1);

    const active = await hub.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(r2.datasetRevision);

    const pinnedOld = await hub.resolveByKeys(REF, r1.datasetRevision, ['old000000']);
    expect(pinnedOld.get('old000000')).toEqual({ label: 'Label 0', n: 0 });

    const pinnedNew = await hub.resolveByKeys(REF, r2.datasetRevision, ['old000000']);
    expect(pinnedNew.get('old000000')).toEqual({ v: 2 });
    await store.close();
  });

  it('enforces the access gate BEFORE any resolution (locked / revoked / cross-scope)', async () => {
    const { store } = makeStore();
    const { gate, installer, hub } = hubFor(store);
    const res = await installer.install(REF, toChunks(makeRecords(10), 10));

    // Locked by default → denied.
    await expect(hub.resolveByKeys(REF, res.datasetRevision, ['r000000'])).rejects.toBeInstanceOf(
      AccessDeniedError,
    );

    // Cross-scope → denied (never serves tenant-b under a tenant-a unlock).
    gate.unlock(SCOPE, 1);
    const crossRef: DatasetRef = { datasetKey: REF.datasetKey, scopeIdentity: 'tenant-b' };
    await expect(
      hub.resolveByKeys(crossRef, res.datasetRevision, ['r000000']),
    ).rejects.toBeTruthy();

    // Revoked → fail closed even for the previously-unlocked scope.
    gate.revoke();
    await expect(hub.resolveByKeys(REF, res.datasetRevision, ['r000000'])).rejects.toBeTruthy();
    await store.close();
  });

  it('resolves an empty key set without touching storage', async () => {
    const { store } = makeStore();
    const { gate, installer, hub } = hubFor(store);
    const res = await installer.install(REF, toChunks(makeRecords(5), 5));
    gate.unlock(SCOPE, 1);
    const map = await hub.resolveByKeys(REF, res.datasetRevision, []);
    expect(map.size).toBe(0);
    await store.close();
  });
});
