/**
 * P05-W08.4 — Storage / publication integrity fault injection.
 *
 * The P05 phase invariants must hold not only on the happy path but when the underlying storage
 * fails at the worst possible moment: mid-publish, on the publication transaction, or when the
 * on-disk bytes have been corrupted. Every scenario here asserts BOTH the public outcome (the
 * thrown error / SyncResult) AND the committed persistent state (active revision + its rows).
 *
 * Fault injection is done by wrapping the fake-indexeddb `IDBFactory` so a chosen object store's
 * `put()` throws synchronously inside the publication transaction (models a quota error / write
 * failure that aborts the atomic transaction). This exercises the REAL `withTransaction` abort
 * path in `schema.ts` and the REAL staged→published installer pipeline.
 *
 * Covers:
 *  - INT-01: a quota error during the publication transaction aborts it; previous revision stays
 *            active, its rows are byte-for-byte intact, and no staged rows leak.
 *  - INT-02: a failure during chunk staging (before publish) abandons the install; previous
 *            revision stays active and complete.
 *  - INT-03: the manifest integrity metadata (recordCount + aggregate digest) matches the
 *            published rows (no silent row loss / partial publication).
 *  - INT-04: an over-large / quota-failing delta apply leaves the base revision and its checkpoint
 *            untouched (checkpoint never advances on a failed publish).
 *  - INT-05: recovery (bootstrap) is idempotent over repeated calls and never disturbs the active
 *            revision.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import { STORE_RECORDS, STORE_STAGING, withTransaction } from '../../src/storage/schema';
import { digestChunk, digestChunks } from '../../src/storage/integrity';
import { PublicationAbortedError, StorageQuotaError } from '../../src/errors';
import { makeRecords, toChunks, REF } from '../helpers';
import type { DatasetRevision } from '../../src/types';

function quotaError(): DOMException {
  // A real-looking quota DOMException (fake-indexeddb shares the DOMException class).
  try {
    return new DOMException('quota exceeded', 'QuotaExceededError');
  } catch {
    return { name: 'QuotaExceededError', message: 'quota exceeded' } as unknown as DOMException;
  }
}

interface FaultController {
  /** When true, a `put` to `storeName` throws synchronously (aborting the transaction). */
  armed: boolean;
  /** The object store whose puts fail while armed. */
  storeName: string;
  /** Whether to throw a quota DOMException (else a generic Error). */
  quota: boolean;
}

/**
 * Wrap an IDBFactory so that while `ctrl.armed` is true, a `put()` on the targeted object store
 * throws inside the transaction. The DB is otherwise the real fake-indexeddb instance.
 */
function faultyFactory(ctrl: FaultController): { factory: IDBFactory; real: IDBFactory } {
  const real = new IDBFactory();
  const wrapDb = (db: IDBDatabase): IDBDatabase =>
    new Proxy(db, {
      get(target, prop, recv) {
        if (prop === 'transaction') {
          const tx = target.transaction.bind(target) as IDBDatabase['transaction'];
          return (...args: Parameters<IDBDatabase['transaction']>) => {
            const realTx = tx(...args);
            return wrapTx(realTx);
          };
        }
        const v = Reflect.get(target, prop, recv);
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });

  const wrapTx = (tx: IDBTransaction): IDBTransaction =>
    new Proxy(tx, {
      get(target, prop, recv) {
        if (prop === 'objectStore') {
          const os = target.objectStore.bind(target) as IDBTransaction['objectStore'];
          return (name: string) => {
            const realOs = os(name);
            if (name !== ctrl.storeName) return realOs;
            return new Proxy(realOs, {
              get(osTarget, osProp) {
                if (osProp === 'put' && ctrl.armed) {
                  return () => {
                    throw ctrl.quota ? quotaError() : new Error('injected storage write failure');
                  };
                }
                const v = Reflect.get(osTarget, osProp);
                return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(osTarget) : v;
              },
            });
          };
        }
        const v = Reflect.get(target, prop, recv);
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });

  const factory = new Proxy(real, {
    get(target, prop, recv) {
      if (prop === 'open') {
        const open = target.open.bind(target) as IDBFactory['open'];
        return (...args: Parameters<IDBFactory['open']>) => {
          const req = open(...args);
          // The request's `.result` is the IDBDatabase; intercept onsuccess to wrap it.
          const realOnSuccess = (event: Event) => {
            // Preserve any listener the caller may set; we expose the wrapped db via a getter.
          };
          void realOnSuccess;
          const proxyReq = new Proxy(req, {
            get(rTarget, rProp) {
              if (rProp === 'result') {
                const raw = rTarget.result;
                return raw ? wrapDb(raw as IDBDatabase) : raw;
              }
              const v = Reflect.get(rTarget, rProp);
              return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(rTarget) : v;
            },
            set(rTarget, rProp, value) {
              return Reflect.set(rTarget, rProp, value, rTarget);
            },
          });
          return proxyReq;
        };
      }
      const v = Reflect.get(target, prop, recv);
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });

  return { factory, real };
}

async function activeRev(store: IdbStore): Promise<DatasetRevision | null> {
  return (await store.getActiveManifest(REF))?.datasetRevision ?? null;
}

async function rows(store: IdbStore, rev: DatasetRevision): Promise<Map<string, unknown>> {
  const m = new Map<string, unknown>();
  for await (const r of store.streamOrdered(REF, rev)) m.set(r.optionKey, r.value);
  return m;
}

async function stagedCount(store: IdbStore): Promise<number> {
  const db = await store.getDb();
  return withTransaction(db, [STORE_STAGING], 'readonly', (s) => s.count(STORE_STAGING));
}

describe('P05-W08.4 — storage/publication integrity fault injection', () => {
  it('INT-01: a quota error in the publication transaction aborts it; prior revision + rows intact, no staged leak', async () => {
    const ctrl: FaultController = { armed: false, storeName: STORE_RECORDS, quota: true };
    const { factory } = faultyFactory(ctrl);
    const store = new IdbStore({ databaseName: `int01-${Date.now()}`, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

    // Install a good base revision first.
    const base = await installer.install(REF, toChunks(makeRecords(6)));
    const before = await rows(store, base.datasetRevision);
    expect(before.size).toBe(6);

    // A new delta whose publication will fail writing published rows (quota).
    ctrl.armed = true;
    let thrown: unknown;
    try {
      await installer.applyDelta(REF, [{ op: 'upsert', key: 'r000000', value: 'evil' }] as DeltaOp[], {
        baseRevision: base.datasetRevision,
      });
    } catch (e) {
      thrown = e;
    }
    ctrl.armed = false;

    // The public outcome is a quota error (not a silent success; quota is surfaced specifically).
    expect(thrown).toBeInstanceOf(StorageQuotaError);

    // Committed state is unchanged: same active revision, identical rows.
    expect(await activeRev(store)).toBe(base.datasetRevision);
    expect(await rows(store, base.datasetRevision)).toEqual(before);
    // No staged rows leaked from the aborted publication (abandon GCs them).
    expect(await stagedCount(store)).toBe(0);
    await store.close();
  });

  it('INT-02: a failure during chunk staging abandons the install; the previous revision is complete', async () => {
    const ctrl: FaultController = { armed: false, storeName: STORE_STAGING, quota: false };
    const { factory } = faultyFactory(ctrl);
    const store = new IdbStore({ databaseName: `int02-${Date.now()}`, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

    const base = await installer.install(REF, toChunks(makeRecords(4)));
    const before = await rows(store, base.datasetRevision);

    // The next install fails while staging its very first chunk.
    ctrl.armed = true;
    await expect(installer.install(REF, toChunks(makeRecords(9)))).rejects.toBeInstanceOf(
      PublicationAbortedError,
    );
    ctrl.armed = false;

    expect(await activeRev(store)).toBe(base.datasetRevision);
    expect(await rows(store, base.datasetRevision)).toEqual(before);
    expect(await stagedCount(store)).toBe(0);
    await store.close();
  });

  it('INT-03: the manifest integrity metadata matches the published rows (no silent loss)', async () => {
    const { factory } = faultyFactory({ armed: false, storeName: '', quota: false });
    const store = new IdbStore({ databaseName: `int03-${Date.now()}`, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

    const recs = makeRecords(37);
    const res = await installer.install(REF, toChunks(recs, 10));
    const manifest = await store.getActiveManifest(REF);
    expect(manifest).not.toBeNull();

    const meta = manifest!.integrityMetadata;
    const published = await rows(store, res.datasetRevision);
    // The declared record count equals the actual published count.
    expect(meta.recordCount).toBe(published.size);
    expect(meta.recordCount).toBe(37);

    // Recompute the digest over the published rows in key order and compare to the aggregate.
    const sortedKeys = [...published.keys()].sort();
    const recomputed = digestChunks(
      // chunk the rows the same way the installer did (per 10) for a comparable aggregate
      chunk(sortedKeys, 10).map((chunkKeys) =>
        digestChunk(chunkKeys.map((k) => ({ key: k, value: published.get(k) }))),
      ),
    );
    expect(meta.aggregateDigest).toBe(recomputed);
    expect(meta.chunkCount).toBe(chunk(sortedKeys, 10).length);
    await store.close();
  });

  it('INT-04: a failed delta publish never advances the checkpoint or the base revision', async () => {
    const ctrl: FaultController = { armed: false, storeName: STORE_RECORDS, quota: true };
    const { factory } = faultyFactory(ctrl);
    const store = new IdbStore({ databaseName: `int04-${Date.now()}`, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

    const base = await installer.install(REF, toChunks(makeRecords(3)), { checkpoint: { cursor: 'c1' } });
    const beforeManifest = await store.getActiveManifest(REF);

    ctrl.armed = true;
    await expect(
      installer.applyDelta(REF, [{ op: 'delete', key: 'r000000' }], {
        baseRevision: base.datasetRevision,
        checkpoint: { cursor: 'SHOULD-NOT-COMMIT' },
      }),
    ).rejects.toBeInstanceOf(StorageQuotaError);
    ctrl.armed = false;

    const after = await store.getActiveManifest(REF);
    expect(after?.datasetRevision).toBe(base.datasetRevision);
    // The base checkpoint is preserved verbatim — the failed delta's checkpoint is NOT committed.
    expect(after?.checkpoint).toEqual(beforeManifest?.checkpoint);
    expect(after?.checkpoint).toEqual({ cursor: 'c1' });
    await store.close();
  });

  it('INT-05: recovery is idempotent and never disturbs the active revision', async () => {
    const { factory } = faultyFactory({ armed: false, storeName: '', quota: false });
    const store = new IdbStore({ databaseName: `int05-${Date.now()}`, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

    const base = await installer.install(REF, toChunks(makeRecords(5)));
    const before = await rows(store, base.datasetRevision);

    // No staged rows exist; recovery is a no-op every time.
    expect(await installer.recover(REF)).toBe(0);
    expect(await installer.recover(REF)).toBe(0);

    expect(await activeRev(store)).toBe(base.datasetRevision);
    expect(await rows(store, base.datasetRevision)).toEqual(before);
    await store.close();
  });
});

/** Split an array into groups of `n`. */
function chunk<T>(arr: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
