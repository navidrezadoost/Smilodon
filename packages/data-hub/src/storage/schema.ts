/**
 * IndexedDB schema definition and transaction primitives (P02-W02).
 *
 * Object stores (schema version 1):
 *  - `manifests`: DatasetManifest records, keyed by `manifestKey(datasetKey, scopeIdentity, datasetRevision)`.
 *       index `byActive` by [datasetKey, scopeIdentity, publicationStatus].
 *  - `records`: published records, keyed by `recordKey(datasetKey, scopeIdentity, datasetRevision, optionKey)`.
 *       Enables O(1) primary-key resolution (ADR-005 D1, W04) with NO dataset hydration / index build.
 *  - `staging`: staged records, keyed by `stageKey(stagingId, chunkIndex, recordIndex)`. Never read
 *       by readers; GC'd on abandon (D12).
 *  - `meta`: small key/value store (active pointer, generation counters).
 *
 * ### Transaction activity rule (important)
 * IndexedDB auto-commits a transaction once control returns to the event loop with no pending
 * requests. Therefore every request in a transaction MUST be issued **synchronously** from within
 * a request's success callback (or synchronously at the start), not after an `await` that merely
 * waits for a prior request. The helpers below enforce this pattern:
 *  - {@link withStore} opens a transaction and lets you issue requests synchronously;
 *  - {@link request} / {@link putIn} / {@link getAllIn} issue requests synchronously;
 *  - {@link callIn} runs a callback inside a request's success handler so chained requests stay
 *    in the same active transaction.
 *
 * All multi-store writes that must be atomic are performed within one {@link withStore} scope and
 * the promise resolves only after `oncomplete` (the D12 ack rule).
 */

import { StorageVersionError } from '../errors';
import type { DatasetKey, DatasetRevision, OptionKey, ScopeIdentity } from '../types';

export const STORE_MANIFESTS = 'manifests';
export const STORE_RECORDS = 'records';
export const STORE_STAGING = 'staging';
export const STORE_META = 'meta';
/**
 * ADDITIVE (P04-S2): compact, revision-scoped navigation/ordinal projection store.
 *
 * Never read by legacy readers; built lazily by the sparse provider through {@link ScopedHub}.
 * Keyed `scope┆dataset┆revision┆queryFingerprint`; values are compact ordinal/eligibility/group
 * blobs (see `sparse/nav-store.ts`). Purely additive — no existing store is altered.
 */
export const STORE_NAV = 'nav';

export const MANIFEST_INDEX_BY_ACTIVE = 'byActive';
/** Schema v2 adds the additive `nav` store (P04-S2). Opening an older DB upgrades in place. */
export const CURRENT_SCHEMA_VERSION = 2;

const SEP = '\u0000';

export function manifestKey(
  datasetKey: DatasetKey,
  scopeIdentity: ScopeIdentity,
  revision: DatasetRevision,
): string {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, '0')}`;
}

export function activeKey(datasetKey: DatasetKey, scopeIdentity: ScopeIdentity): string {
  return `${scopeIdentity}${SEP}${datasetKey}`;
}

export function recordKey(
  datasetKey: DatasetKey,
  scopeIdentity: ScopeIdentity,
  revision: DatasetRevision,
  optionKey: OptionKey,
): string {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, '0')}${SEP}${optionKey}`;
}

export function recordKeyPrefix(
  datasetKey: DatasetKey,
  scopeIdentity: ScopeIdentity,
  revision: DatasetRevision,
): string {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, '0')}${SEP}`;
}

export function stageKey(stagingId: string, chunkIndex: number, recordIndex: number): string {
  return `${stagingId}${SEP}${String(chunkIndex).padStart(8, '0')}${SEP}${String(recordIndex).padStart(8, '0')}`;
}

export function metaActiveKey(datasetKey: DatasetKey, scopeIdentity: ScopeIdentity): string {
  return `active:${activeKey(datasetKey, scopeIdentity)}`;
}

export function metaGenerationKey(datasetKey: DatasetKey, scopeIdentity: ScopeIdentity): string {
  return `gen:${activeKey(datasetKey, scopeIdentity)}`;
}

/**
 * Primary key for the persisted **leader fencing generation** (P06-S2). Stored in `meta` (keyPath
 * `id`, additive — no schema bump): a monotonically increasing counter a tab must present to act as
 * the GC/reclamation leader, and that a newer leader bumps to fence any stale (frozen/suspended)
 * former leader. Distinct from `metaGenerationKey` (which fences *publishes*); this fences
 * *leadership*.
 */
export function metaLeaderKey(datasetKey: DatasetKey, scopeIdentity: ScopeIdentity): string {
  return `leader-gen:${activeKey(datasetKey, scopeIdentity)}`;
}

/**
 * Primary key for a navigation projection (P04-S2, additive). Bound to a revision AND a query
 * fingerprint (filter/sort/group/selected-first/open-time presentation), so a projection can only
 * ever be read back for the exact query configuration that produced it.
 */
export function navKey(
  datasetKey: DatasetKey,
  scopeIdentity: ScopeIdentity,
  revision: DatasetRevision,
  queryFingerprint: string,
): string {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, '0')}${SEP}${queryFingerprint}`;
}

/** Prefix of all navigation projections for a (dataset, scope) across revisions (for GC). */
export function navKeyPrefix(datasetKey: DatasetKey, scopeIdentity: ScopeIdentity): string {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}`;
}

/** Create object stores on `upgradeneeded`. */
export function installSchema(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(STORE_MANIFESTS)) {
    const s = db.createObjectStore(STORE_MANIFESTS, { keyPath: 'id' });
    s.createIndex(MANIFEST_INDEX_BY_ACTIVE, ['datasetKey', 'scopeIdentity', 'publicationStatus'], {
      unique: false,
    });
  }
  if (!db.objectStoreNames.contains(STORE_RECORDS)) {
    db.createObjectStore(STORE_RECORDS, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(STORE_STAGING)) {
    db.createObjectStore(STORE_STAGING, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(STORE_META)) {
    db.createObjectStore(STORE_META, { keyPath: 'id' });
  }
  // ADDITIVE (P04-S2): navigation projection store. Created only when missing (v1→v2 upgrade),
  // never touches existing stores or data.
  if (!db.objectStoreNames.contains(STORE_NAV)) {
    db.createObjectStore(STORE_NAV, { keyPath: 'id' });
  }
}

export function assertSchemaVersion(db: IDBDatabase, expected: number): void {
  if (db.version > expected) {
    throw new StorageVersionError(
      `stored schema version ${db.version} is newer than supported ${expected}`,
      { storedVersion: db.version, supportedVersion: expected },
    );
  }
}

/**
 * A synchronously-usable transaction scope. Open a transaction, then issue requests via the
 * helper methods. Awaiting the returned promise resolves after COMMIT.
 */
export interface StoreScope {
  readonly tx: IDBTransaction;
  /** Issue a single request synchronously. */
  request<T>(storeName: string, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T>;
  /** get by key synchronously. */
  get<T>(storeName: string, key: IDBValidKey): Promise<T | undefined>;
  /** put synchronously (issues request immediately). */
  put(storeName: string, value: unknown): Promise<void>;
  /** delete by key synchronously. */
  del(storeName: string, key: IDBValidKey): Promise<void>;
  /** getAll synchronously. */
  getAll<T>(storeName: string): Promise<T[]>;
  /** count synchronously. */
  count(storeName: string, query?: IDBKeyRange | IDBValidKey): Promise<number>;
  /**
   * Collect up to `limit` entries from a key range in ascending key order (P03).
   * Uses a cursor so only `limit` records are read, never the whole range.
   */
  page<T>(
    storeName: string,
    range: IDBKeyRange,
    limit: number,
  ): Promise<Array<{ key: IDBValidKey; value: T }>>;
}

/**
 * Wrap a request so it stays in the active transaction even across microtasks. The request is
 * issued SYNCHRONOUSLY when this function is called (so callers must call it in the same tick
 * as prior requests when chaining), and the returned promise resolves on `onsuccess`.
 */
function issue<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function makeScope(tx: IDBTransaction): StoreScope {
  const store = (name: string): IDBObjectStore => tx.objectStore(name);
  return {
    tx,
    request: (name, op) => issue(op(store(name))),
    get: <T,>(name: string, key: IDBValidKey) => issue<T | undefined>(store(name).get(key) as IDBRequest<T | undefined>),
    put: (name, value) => issue(store(name).put(value)) as unknown as Promise<void>,
    del: (name, key) => issue(store(name).delete(key)) as unknown as Promise<void>,
    getAll: <T,>(name: string) => issue<T[]>(store(name).getAll() as IDBRequest<T[]>),
    count: (name, query) => issue(store(name).count(query)),
    page: <T,>(name: string, range: IDBKeyRange, limit: number) =>
      new Promise<Array<{ key: IDBValidKey; value: T }>>((resolve, reject) => {
        const out: Array<{ key: IDBValidKey; value: T }> = [];
        if (limit <= 0) {
          resolve(out);
          return;
        }
        const req = store(name).openCursor(range, 'next');
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor || out.length >= limit) {
            resolve(out);
            return;
          }
          out.push({ key: cursor.key, value: cursor.value as T });
          cursor.continue();
        };
        req.onerror = () => reject(req.error ?? new Error('IndexedDB cursor failed'));
      }),
  };
}

/**
 * Open a transaction and run `body` synchronously to issue requests, then resolve after the
 * transaction COMMITS. `body` may be async ONLY if every `await` awaits a scope request issued
 * synchronously (the scope methods issue requests immediately, so the transaction stays active
 * request-to-request). Rejects on `onerror`/`onabort`.
 */
export function withStore<T>(
  db: IDBDatabase,
  stores: string | string[],
  mode: IDBTransactionMode,
  body: (scope: StoreScope) => T | Promise<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(stores, mode);
    } catch (e) {
      reject(e);
      return;
    }
    let settled = false;
    let result: T;
    let bodySettled = false;
    let bodyError: unknown;
    let txComplete = false;

    const maybeResolve = () => {
      if (settled) return;
      if (txComplete && bodySettled) {
        settled = true;
        if (bodyError !== undefined) reject(bodyError);
        else resolve(result);
      }
    };

    const abortTx = (e: unknown) => {
      bodyError = e;
      bodySettled = true;
      try {
        tx.abort();
      } catch {
        // If abort throws (tx already finished), fall through to the capability check.
        if (!settled) {
          settled = true;
          reject(e);
        }
      }
    };

    tx.oncomplete = () => {
      txComplete = true;
      maybeResolve();
    };
    tx.onerror = () => {
      if (settled) return;
      settled = true;
      reject(tx.error ?? new Error('IndexedDB transaction error'));
    };
    tx.onabort = () => {
      if (settled) return;
      settled = true;
      reject(bodyError ?? tx.error ?? new Error('IndexedDB transaction aborted'));
    };

    // Issue requests synchronously in this tick.
    let ret: T | Promise<T>;
    try {
      ret = body(makeScope(tx));
    } catch (e) {
      abortTx(e);
      return;
    }
    Promise.resolve(ret).then(
      (r) => {
        result = r;
        bodySettled = true;
        maybeResolve();
      },
      (e) => abortTx(e),
    );
  });
}

/** One-shot request helper (own implicit transaction). */
export function reqAsPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

/** Backwards-compatible alias used across the codebase. */
export const withTransaction = withStore;
