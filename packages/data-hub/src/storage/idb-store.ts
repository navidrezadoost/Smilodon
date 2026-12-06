/**
 * Persistent IndexedDB storage adapter (P02-W02).
 *
 * Responsibilities:
 *  - open the database, install/upgrade the schema, reject downgrade (StorageVersionError);
 *  - handle `versionchange` (close this connection so another tab can upgrade) and `blocked`
 *    (surface StorageBlockedError so callers can inform the user to close other tabs);
 *  - deterministic disposal (`close()`), idempotent;
 *  - read the active published manifest, resolve records by primary key, scan records of a
 *    revision (for staged→published copy), and read/allocate generation counters.
 *
 * All commits are durable by IndexedDB semantics; {@link withTransaction} resolves only on
 * `oncomplete` (D12).
 */

import {
  StorageBlockedError,
  StorageCorruptError,
  StorageVersionError,
} from '../errors';
import type {
  DatasetKey,
  DatasetManifest,
  DatasetRef,
  DatasetRevision,
  OptionKey,
  ScopeIdentity,
  SnapshotGeneration,
  StoredRecord,
} from '../types';
import {
  STORE_MANIFESTS,
  STORE_META,
  STORE_NAV,
  STORE_RECORDS,
  STORE_STAGING,
  activeKey,
  assertSchemaVersion,
  installSchema,
  manifestKey,
  metaActiveKey,
  metaGenerationKey,
  navKeyPrefix,
  recordKey,
  recordKeyPrefix,
  withTransaction,
} from './schema';

/** Internal persisted shapes. */
export interface ManifestRecord extends DatasetManifest {
  /** Primary key (composite). */
  readonly id: string;
}

interface PublishedRecord {
  readonly id: string;
  readonly datasetKey: DatasetKey;
  readonly scopeIdentity: ScopeIdentity;
  readonly datasetRevision: DatasetRevision;
  readonly optionKey: OptionKey;
  readonly value: unknown;
}

interface MetaRecord {
  readonly id: string;
  readonly value: unknown;
}

export interface IdbStoreOptions {
  readonly databaseName: string;
  readonly schemaVersion: number;
  /** Injectable IDB factory (defaults to global `indexedDB`; tests pass fake-indexeddb). */
  readonly factory?: IDBFactory;
  /** Optional hook invoked when another connection requests a version upgrade. */
  readonly onVersionChange?: () => void;
  /** How long (ms) to wait for `blocked` before rejecting. Default 5000. */
  readonly blockedTimeoutMs?: number;
}

export class IdbStore {
  private db: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;
  private disposed = false;
  private readonly factory: IDBFactory;
  private readonly blockedTimeoutMs: number;

  constructor(private readonly opts: IdbStoreOptions) {
    const factory = opts.factory ?? (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    if (!factory) {
      throw new StorageBlockedError('IndexedDB is not available in this environment');
    }
    this.factory = factory;
    this.blockedTimeoutMs = opts.blockedTimeoutMs ?? 5000;
  }

  /** Open (lazily) and return the live database. */
  async open(): Promise<IDBDatabase> {
    if (this.disposed) throw new StorageBlockedError('store is disposed');
    if (this.db) return this.db;
    if (!this.opening) {
      this.opening = this.openInternal();
    }
    try {
      this.db = await this.opening;
      return this.db;
    } finally {
      this.opening = null;
    }
  }

  private openInternal(): Promise<IDBDatabase> {
    return new Promise<IDBDatabase>((resolve, reject) => {
      let settled = false;
      let blockedTimer: ReturnType<typeof setTimeout> | undefined;
      const request = this.factory.open(this.opts.databaseName, this.opts.schemaVersion);

      const fail = (e: unknown) => {
        if (settled) return;
        settled = true;
        if (blockedTimer) clearTimeout(blockedTimer);
        reject(e);
      };

      request.onupgradeneeded = () => {
        const db = request.result;
        // Reject downgrade before install (open() with a lower version triggers this only
        // when the DB did not yet exist at a higher version; the version check also guards
        // reads via assertSchemaVersion after success).
        installSchema(db);
      };

      request.onsuccess = () => {
        const db = request.result;
        try {
          assertSchemaVersion(db, this.opts.schemaVersion);
        } catch (e) {
          db.close();
          fail(e);
          return;
        }
        db.onversionchange = () => {
          // Another tab needs to upgrade: close so it is not blocked, notify owner.
          db.close();
          this.db = null;
          this.opts.onVersionChange?.();
        };
        if (settled) return;
        settled = true;
        if (blockedTimer) clearTimeout(blockedTimer);
        resolve(db);
      };

      request.onerror = () => {
        const err = request.error;
        // A downgrade open throws a raw VersionError DOMException; surface the structured error.
        if (err && (err.name === 'VersionError')) {
          fail(
            new StorageVersionError(
              'refusing to open a database whose stored schema version is newer than requested',
              { requestedVersion: this.opts.schemaVersion },
            ),
          );
          return;
        }
        fail(err ?? new Error('failed to open IndexedDB'));
      };
      request.onblocked = () => {
        // Another open connection is preventing this open/upgrade. Wait a bounded time.
        blockedTimer = setTimeout(() => {
          fail(
            new StorageBlockedError(
              'IndexedDB open is blocked by another connection; close other tabs',
            ),
          );
        }, this.blockedTimeoutMs);
      };
    });
  }

  /** Deterministic, idempotent disposal. */
  async close(): Promise<void> {
    this.disposed = true;
    if (this.opening) {
      try {
        const db = await this.opening;
        db.close();
      } catch {
        /* ignore */
      }
    }
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  // ---- manifest reads -------------------------------------------------------

  /** Read the active (published) manifest for a dataset in a scope, or null. */
  async getActiveManifest(ref: DatasetRef): Promise<ManifestRecord | null> {
    const db = await this.open();
    return withTransaction(db, [STORE_META, STORE_MANIFESTS], 'readonly', async (s) => {
      const meta = await s.get<MetaRecord>(STORE_META, metaActiveKey(ref.datasetKey, ref.scopeIdentity));
      if (!meta) return null;
      const revision = meta.value as DatasetRevision;
      const rec = await s.get<ManifestRecord>(
        STORE_MANIFESTS,
        manifestKey(ref.datasetKey, ref.scopeIdentity, revision),
      );
      if (!rec) {
        throw new StorageCorruptError('active pointer references a missing manifest', {
          datasetKey: ref.datasetKey,
          revision,
        });
      }
      return rec;
    });
  }

  /** Read a specific manifest by revision, or null. */
  async getManifest(ref: DatasetRef, revision: DatasetRevision): Promise<ManifestRecord | null> {
    const db = await this.open();
    return withTransaction(db, [STORE_MANIFESTS], 'readonly', async (s) => {
      const rec = await s.get<ManifestRecord>(
        STORE_MANIFESTS,
        manifestKey(ref.datasetKey, ref.scopeIdentity, revision),
      );
      return rec ?? null;
    });
  }

  /** List all manifests (any state) for a dataset in a scope. Used for staging recovery/GC. */
  async listManifests(ref: DatasetRef): Promise<ManifestRecord[]> {
    const db = await this.open();
    return withTransaction(db, [STORE_MANIFESTS], 'readonly', async (s) => {
      const all = await s.request<ManifestRecord[]>(STORE_MANIFESTS, (store) =>
        store.index('byActive').getAll(),
      );
      return all.filter(
        (m) => m.datasetKey === ref.datasetKey && m.scopeIdentity === ref.scopeIdentity,
      );
    });
  }

  // ---- record resolution (W04) ---------------------------------------------

  /** Resolve records by primary key for a pinned revision (no hydration, no index build). */
  async resolveByKeys(
    ref: DatasetRef,
    revision: DatasetRevision,
    keys: readonly OptionKey[],
  ): Promise<Map<OptionKey, unknown>> {
    const db = await this.open();
    const out = new Map<OptionKey, unknown>();
    if (keys.length === 0) return out;
    return withTransaction(db, [STORE_RECORDS], 'readonly', async (s) => {
      const results = await Promise.all(
        keys.map((k) =>
          s.get<PublishedRecord>(STORE_RECORDS, recordKey(ref.datasetKey, ref.scopeIdentity, revision, k)),
        ),
      );
      results.forEach((rec, i) => {
        if (rec) out.set(keys[i], rec.value);
      });
      return out;
    });
  }

  /** Count records of a pinned revision (used by integrity verification). */
  async countRecords(ref: DatasetRef, revision: DatasetRevision): Promise<number> {
    const db = await this.open();
    return withTransaction(db, [STORE_RECORDS], 'readonly', async (s) => {
      const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
      const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      return s.count(STORE_RECORDS, range);
    });
  }

  /**
   * Batched, resumable, interruptible range delete (ADR-014 GC primitive).
   *
   * Deletes all keys of `storeName` in the key range `[lower, upper]` **in batches of at most
   * `batchSize`**, each batch committed in its own short `readwrite` transaction, yielding to the
   * event loop between batches. This keeps reclamation:
   *  - **bounded** — never one giant transaction over an unbounded key set;
   *  - **interruptible** — an in-flight delta/publish is never starved; callers may abort via
   *    `signal` between batches;
   *  - **resumable / idempotent** — a crash between batches leaves earlier batches committed and
   *    later keys present; a re-run simply deletes the remainder. The operation is safe to repeat.
   *
   * An optional `guard` is awaited at the START of each batch's transaction (inside that
   * transaction) and may `throw` to abort remaining work — used by GC to re-validate, under the
   * transaction, that the target revision is still reclaimable and not the active one.
   *
   * Returns the total number of keys deleted.
   */
  async deleteRangeBatched(
    storeName: string,
    lower: IDBValidKey,
    upper: IDBValidKey,
    opts: {
      readonly batchSize?: number;
      readonly signal?: { readonly aborted: boolean };
      /**
       * Called inside each batch transaction before deleting. Receives the StoreScope-like access
       * to `meta` (always available) so it can re-check the active pointer atomically. Throw to
       * stop deleting further batches (already-committed batches stay deleted).
       */
      readonly guard?: (s: {
        get<T>(name: string, key: IDBValidKey): Promise<T | undefined>;
      }) => Promise<void>;
    } = {},
  ): Promise<number> {
    const batchSize = Math.max(1, Math.floor(opts.batchSize ?? 512));
    const db = await this.open();
    let deleted = 0;
    for (;;) {
      if (opts.signal?.aborted) return deleted;
      // One short transaction per batch: page (read the cursor) then delete those keys.
      const n = await withTransaction(db, [storeName, STORE_META], 'readwrite', async (s) => {
        if (opts.signal?.aborted) return 0;
        if (opts.guard) await opts.guard(s);
        const entries = await s.page<unknown>(storeName, IDBKeyRange.bound(lower, upper), batchSize);
        if (entries.length === 0) return 0;
        const dels = entries.map((e) => s.del(storeName, e.key));
        await Promise.all(dels);
        return entries.length;
      });
      if (n === 0) return deleted;
      deleted += n;
      // Yield to the event loop between batches so long reclamation never blocks a publish/delta.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  /**
   * Convenience wrapper: delete every record row of a specific pinned revision (ADR-014). Each
   * `records` row is keyed `scope┆dataset┆revision┆optionKey`, so the revision's rows form a
   * contiguous key range. Honors the same batching/guard/signal semantics as
   * {@link deleteRangeBatched}.
   */
  async deleteRevisionRecords(
    ref: DatasetRef,
    revision: DatasetRevision,
    opts: Parameters<IdbStore['deleteRangeBatched']>[3] = {},
  ): Promise<number> {
    const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
    return this.deleteRangeBatched(STORE_RECORDS, prefix, prefix + '\uffff', opts);
  }

  /**
   * Convenience wrapper: delete every navigation-projection row of a specific pinned revision
   * (ADR-014). Projections are keyed `scope┆dataset┆revision┆fingerprint`.
   */
  async deleteRevisionNav(
    ref: DatasetRef,
    revision: DatasetRevision,
    opts: Parameters<IdbStore['deleteRangeBatched']>[3] = {},
  ): Promise<number> {
    const prefix =
      navKeyPrefix(ref.datasetKey, ref.scopeIdentity) + `${String(revision).padStart(16, '0')}\u0000`;
    return this.deleteRangeBatched(STORE_NAV, prefix, prefix + '\uffff', opts);
  }

  /**
   * Read an ordered page of published records of a pinned revision (P03, additive).
   *
   * Serves `loadMore`/cursor pagination for bindings without enumerating the whole dataset:
   * records are stored keyed by `scope┆dataset┆revision┆optionKey`, so a bounded key range
   * yields records in option-key order. `afterKey` (the last key of the previous page) is the
   * exclusive cursor; `prefix` (already-normalized) restricts to keys beginning with it and is
   * used for prefix search. Returns at most `limit` records and the next cursor (null when done).
   */
  async readPage(
    ref: DatasetRef,
    revision: DatasetRevision,
    opts: { readonly limit: number; readonly afterKey?: OptionKey; readonly prefix?: string } = { limit: 0 },
  ): Promise<{ readonly records: ReadonlyArray<{ optionKey: OptionKey; value: unknown }>; readonly nextCursor: OptionKey | null }> {
    const limit = Math.max(0, Math.floor(opts.limit));
    if (limit === 0) return { records: [], nextCursor: null };
    const base = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
    let lower = base + (opts.afterKey !== undefined ? opts.afterKey + '\u0000' : '');
    let upper = base + '\uffff';
    if (opts.prefix) {
      const prefixLower = base + opts.prefix;
      if (prefixLower > lower) lower = prefixLower;
      const prefixUpper = prefixLower + '\uffff';
      if (prefixUpper < upper) upper = prefixUpper;
    }
    const db = await this.open();
    return withTransaction(db, [STORE_RECORDS], 'readonly', async (s) => {
      // Read `limit + 1` to know whether a further page exists.
      const entries = await s.page<PublishedRecord>(
        STORE_RECORDS,
        IDBKeyRange.bound(lower, upper),
        limit + 1,
      );
      const hasMore = entries.length > limit;
      const page = hasMore ? entries.slice(0, limit) : entries;
      const records = page.map((e) => ({ optionKey: e.value.optionKey, value: e.value.value }));
      const nextCursor =
        hasMore && records.length > 0 ? records[records.length - 1].optionKey : null;
      return { records, nextCursor };
    });
  }

  /**
   * Stream every published record of a pinned revision in key order (P04-S2).
   *
   * Yields `{ optionKey, value }` one at a time across bounded cursor pages (never loads the
   * whole revision into memory at once). Used by the navigation projection builder — a one-time
   * O(N) pass per snapshot; NOT used on the per-navigation hot path.
   */
  async *streamOrdered(
    ref: DatasetRef,
    revision: DatasetRevision,
    pageSize = 2000,
  ): AsyncGenerator<{ optionKey: OptionKey; value: unknown }, void, void> {
    const limit = Math.max(1, Math.floor(pageSize));
    let afterKey: OptionKey | undefined = undefined;
    for (;;) {
      const page = await this.readPage(ref, revision, {
        limit,
        afterKey,
      });
      for (const r of page.records) yield r;
      if (page.nextCursor === null) return;
      afterKey = page.nextCursor;
    }
  }

  // ---- generation counters --------------------------------------------------

  /** Peek the last allocated generation without incrementing. */
  async peekGeneration(ref: DatasetRef): Promise<SnapshotGeneration> {
    const db = await this.open();
    return withTransaction(db, [STORE_META], 'readonly', async (s) => {
      const meta = await s.get<MetaRecord>(
        STORE_META,
        metaGenerationKey(ref.datasetKey, ref.scopeIdentity),
      );
      return meta ? (meta.value as SnapshotGeneration) : 0;
    });
  }

  /** Atomically allocate the next generation. */
  async allocateGeneration(ref: DatasetRef): Promise<SnapshotGeneration> {
    const db = await this.open();
    return withTransaction(db, [STORE_META], 'readwrite', async (s) => {
      const key = metaGenerationKey(ref.datasetKey, ref.scopeIdentity);
      const meta = await s.get<MetaRecord>(STORE_META, key);
      const next = (meta ? (meta.value as SnapshotGeneration) : 0) + 1;
      await s.put(STORE_META, { id: key, value: next } satisfies MetaRecord);
      return next;
    });
  }

  /** Expose the underlying db for higher-level atomic install (W03) in the same connection. */
  async getDb(): Promise<IDBDatabase> {
    return this.open();
  }

  /** Utility: current active key (for diagnostics). */
  static activeKeyFor(ref: DatasetRef): string {
    return activeKey(ref.datasetKey, ref.scopeIdentity);
  }

  /** Utility: staging store name (exported for W03). */
  static get STAGING(): string {
    return STORE_STAGING;
  }
}

// Re-export a couple of key builders used by callers/tests.
export { recordKey, recordKeyPrefix } from './schema';
export type { StoredRecord };
