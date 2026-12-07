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
  AccessDeniedError,
  RevisionUnavailableError,
  RevokedError,
  ScanBudgetExceededError,
  StorageBlockedError,
  StorageCorruptError,
  StorageVersionError,
} from '../errors';
import type { OperationAuthorization } from '../access/operation-authorization';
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
import type { StoreScope } from './schema';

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
  /** ADR-015: explicit tombstone marker. When true, the key is DELETED at this revision and must
   * NOT fall through to the origin (distinguishes "deleted here" from "absent here"). */
  readonly deleted?: boolean;
}

interface MetaRecord {
  readonly id: string;
  readonly value: unknown;
}

/** One raw overlay/projection row (value or tombstone) as read for a single revision layer. */
interface LayerRow {
  readonly optionKey: OptionKey;
  readonly value: unknown;
  readonly deleted: boolean;
}

/**
 * Per-call work metrics reported by {@link IdbStore.readPage} via `onStats` (P05-R1). Lets callers
 * observe the real cost of an overlay page (raw rows examined, reads issued, live records emitted,
 * and the peak per-layer buffer) instead of assuming a fixed cost from `limit` alone.
 */
export interface PageScanStats {
  /** Number of revision layers merged (chain depth). */
  readonly layers: number;
  /** Raw rows examined from the record store across all layers in this call. */
  readonly rawRowsExamined: number;
  /** Number of bounded `readonly` read operations issued (one per layer refill). */
  readonly readOps: number;
  /** Live records emitted in the returned page (≤ `limit`). */
  readonly liveEmitted: number;
  /** Peak number of buffered raw rows held for any single layer. */
  readonly bufferedMax: number;
}

/** Mutable accumulator for {@link PageScanStats} (frozen before reporting). */
class MutableScanStats {
  layers = 0;
  rawRowsExamined = 0;
  readOps = 0;
  liveEmitted = 0;
  bufferedMax = 0;
  freeze(): PageScanStats {
    return Object.freeze({
      layers: this.layers,
      rawRowsExamined: this.rawRowsExamined,
      readOps: this.readOps,
      liveEmitted: this.liveEmitted,
      bufferedMax: this.bufferedMax,
    });
  }
}

/** Options for {@link IdbStore.readPage}. */
export interface PageReadOptions {
  /** Maximum records to return. */
  readonly limit: number;
  /** Exclusive cursor: last emitted `optionKey` of the previous page. */
  readonly afterKey?: OptionKey;
  /** Already-normalized key prefix (for prefix search). */
  readonly prefix?: string;
  /**
   * Optional cap on raw record rows examined in this call. If reached before a full page (with the
   * `limit + 1` lookahead) is assembled while data remains, {@link ScanBudgetExceededError} is
   * thrown rather than returning a truncated page or a false end-of-data. Resume from `afterKey`
   * (the last emitted key) or retry with a larger budget.
   */
  readonly scanBudget?: number;
  /** Optional observer for per-call work metrics. */
  readonly onStats?: (stats: PageScanStats) => void;
  /**
   * (DH-GA-SEC-01) Read-result ownership. When supplied, this read is bound to the authorization
   * lifecycle it was begun under and is RE-VALIDATED before the page result is delivered: if the
   * owning grant was replaced/revoked/expired/scope-changed while the (multi-transaction) page was
   * being assembled, the result is REJECTED with {@link AccessDeniedError} / {@link RevokedError}
   * rather than delivered as if it belonged to the current lifecycle. Data already handed to a
   * caller on a previous call cannot be withdrawn; this only ensures the operation does not deliver
   * an obsolete result *now*.
   */
  readonly authorization?: OperationAuthorization;
}

/** Result of {@link IdbStore.readPage}. */
export interface PageReadResult {
  readonly records: ReadonlyArray<{ optionKey: OptionKey; value: unknown }>;
  /** Next `afterKey` to request, or null when the revision is exhausted. */
  readonly nextCursor: OptionKey | null;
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

  /**
   * Resolve the ordered overlay chain for `revision` (ADR-015): `[revision, origin, origin.origin,
   * …, base]`, newest→oldest, terminating at a full base (a revision whose manifest has no
   * `origin`). The final entry is always a full materialization. Depth is bounded by ADR-015's
   * `maxDeltasPerBase`; a corrupt/over-deep chain is truncated defensively at a hard cap.
   *
   * Returns `[revision]` when the revision is a full base or has no manifest (defensive). Callers
   * that need to merge overlays iterate this list newest-first.
   */
  async resolveChain(ref: DatasetRef, revision: DatasetRevision): Promise<DatasetRevision[]> {
    const db = await this.open();
    const MAX_CHAIN = 1024; // defensive hard cap; ADR-015 keeps depth ≤ maxDeltasPerBase (8)
    return withTransaction(db, [STORE_MANIFESTS], 'readonly', async (s) => {
      const chain: DatasetRevision[] = [];
      let cur: DatasetRevision | undefined = revision;
      const seen = new Set<DatasetRevision>();
      while (cur !== undefined && chain.length < MAX_CHAIN && !seen.has(cur)) {
        seen.add(cur);
        chain.push(cur);
        const m: ManifestRecord | undefined = await s.get<ManifestRecord>(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, cur),
        );
        cur = m?.origin;
      }
      if (chain.length === 0) chain.push(revision);
      return chain;
    });
  }

  // ---- record resolution (W04) ---------------------------------------------

  /**
   * (ADR-015 INV-PIN) Guard a pinned read: if the requested revision's manifest no longer exists
   * (it was retired and reclaimed by ADR-014), surface {@link RevisionUnavailableError}
   * (`REVISION_UNAVAILABLE`) instead of silently returning an empty/partial view. A revision that
   * is still live (active or merely retired-but-present) resolves normally.
   *
   * (P06-S3-R3 / B2) Superseded on the pinned read paths by {@link assertRevisionReadable}, which
   * additionally rejects the additive `reclaiming` marker and (for full bases) verifies row-count
   * completeness — manifest existence alone is not sufficient to prove a *complete* revision.
   */
  private async assertRevisionResolvable(
    ref: DatasetRef,
    revision: DatasetRevision,
  ): Promise<void> {
    const m = await this.getManifest(ref, revision);
    if (m === null) {
      throw new RevisionUnavailableError('pinned revision is no longer available', {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        revision,
      });
    }
  }

  /**
   * (P06-S3-R3 / B2) Pinned-read consistency guard. A pinned read must either obtain a **consistent**
   * result or fail with {@link RevisionUnavailableError} — never a silent partial view. Manifest
   * existence alone is insufficient: an interrupted reclamation keeps the manifest while some rows
   * are deleted, so a naive read could return a *partial* revision (and, for an overlay, missing rows
   * could fall through to an **incorrect ancestor value**).
   *
   * Within ONE `STORE_MANIFESTS` (+`STORE_RECORDS`) `readonly` transaction we:
   *  1. read the manifest (missing ⇒ REVISION_UNAVAILABLE);
   *  2. reject if it carries the additive `reclaiming` marker (partial reclamation in progress);
   *  3. for a full base (`origin === undefined`) with a positive recorded `recordCount`, verify the
   *     revision's row count matches it (within the same transaction). A partially reclaimed base has
   *     fewer rows ⇒ REVISION_UNAVAILABLE. This is the structural backstop for any partial base.
   *
   * Overlay/tombstone handling is inherited from the existing resolution (`resolveByKeys`/`readPage`/
   * `streamOrdered`): a tombstone ("deleted here") is *never* fallen through to the ancestor. Because
   * a partially-reclaimed revision is rejected HERE, the merge never runs over a half-deleted layer
   * that could silently resolve a deleted/missing row to a stale ancestor value.
   *
   * The check runs in its own short transaction before the (possibly multi-transaction) read is
   * assembled. Combined with the in-transaction re-guard of the destructive path (rows only deleted
   * after the marker is committed) this bounds the race: a read that passes the guard reads a fully
   * present revision; a read that races a reclamation either sees the marker, or (worst case) sees the
   * revision missing after the manifest is gone ⇔ REVISION_UNAVAILABLE. It never surfaces a
   * *successful partial* result.
   */
  private async assertRevisionReadable(
    ref: DatasetRef,
    revision: DatasetRevision,
  ): Promise<void> {
    const db = await this.open();
    await withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], 'readonly', async (s) => {
      await this.assertRevisionReadableInTx(s, ref, revision);
    });
  }

  /**
   * (P06-S3-R4 / R4-A) The pinned-read consistency validation, runnable INSIDE a caller's existing
   * `readonly` transaction (`s`). Reading the manifest, rejecting `reclaiming`/missing, and the
   * full-base row-count check within the SAME transaction as the actual record reads is what closes
   * the read-to-GC TOCTOU: the validation and the reads observe one consistent snapshot, so GC cannot
   * commit a reclamation marker + destructive batch *between* validation and read.
   *
   * Returns the manifest row (so the caller can resolve the overlay chain within the same snapshot).
   */
  async assertRevisionReadableInTx(
    s: StoreScope,
    ref: DatasetRef,
    revision: DatasetRevision,
  ): Promise<ManifestRecord> {
    const m = await s.get<ManifestRecord>(
      STORE_MANIFESTS,
      manifestKey(ref.datasetKey, ref.scopeIdentity, revision),
    );
    if (!m) {
      throw new RevisionUnavailableError('pinned revision is no longer available', {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        revision,
        reason: 'manifest-missing',
      });
    }
    if ((m as { reclaiming?: boolean }).reclaiming === true) {
      throw new RevisionUnavailableError('pinned revision is being reclaimed (partial)', {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        revision,
        reason: 'reclaiming',
      });
    }
    // Structural backstop for a full base: the recorded live record count must match the rows
    // actually present (within this SAME snapshot). A partial base (some rows deleted, manifest
    // retained) is rejected here.
    const expected = m.integrityMetadata?.recordCount ?? 0;
    if (m.origin === undefined && expected > 0) {
      const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
      const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      const actual = await s.count(STORE_RECORDS, range);
      if (actual !== expected) {
        throw new RevisionUnavailableError('pinned revision is partially reclaimed', {
          datasetKey: ref.datasetKey,
          scopeIdentity: ref.scopeIdentity,
          revision,
          reason: 'row-count-mismatch',
          expected,
          actual,
        });
      }
    }
    return m;
  }

  /**
   * (P06-S3-R4 / R4-A) Resolve the overlay chain AND validate every dependency INSIDE one readonly
   * snapshot `s`. Walks `origin` manifests (same as {@link resolveChain}) but, for every entry that
   * is not the requested (already-validated) head, reads its manifest and rejects a `reclaiming`/
   * missing overlay-chain dependency. A partially-reclaimed ANCESTOR would otherwise silently resolve
   * a deleted/missing overlay row to a stale ancestor value — this closes that path within the same
   * transaction whose records are subsequently read. Returns the ordered chain newest→oldest.
   */
  private async resolveChainInTx(
    s: StoreScope,
    ref: DatasetRef,
    revision: DatasetRevision,
  ): Promise<DatasetRevision[]> {
    const MAX_CHAIN = 1024;
    const chain: DatasetRevision[] = [];
    let cur: DatasetRevision | undefined = revision;
    const seen = new Set<DatasetRevision>();
    while (cur !== undefined && chain.length < MAX_CHAIN && !seen.has(cur)) {
      seen.add(cur);
      chain.push(cur);
      const m: ManifestRecord | undefined = await s.get<ManifestRecord>(
        STORE_MANIFESTS,
        manifestKey(ref.datasetKey, ref.scopeIdentity, cur),
      );
      // The head was validated by assertRevisionReadableInTx; validate overlay-chain DEPENDENCIES.
      if (m === undefined) {
        if (cur !== revision) {
          throw new RevisionUnavailableError('overlay-chain dependency is no longer available', {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            dependency: cur,
            reason: 'dependency-missing',
          });
        }
      } else if (cur !== revision && (m as { reclaiming?: boolean }).reclaiming === true) {
        throw new RevisionUnavailableError('overlay-chain dependency is being reclaimed (partial)', {
          datasetKey: ref.datasetKey,
          scopeIdentity: ref.scopeIdentity,
          revision,
          dependency: cur,
          reason: 'dependency-reclaiming',
        });
      }
      cur = m?.origin;
    }
    if (chain.length === 0) chain.push(revision);
    return chain;
  }

  /**
   * (P06-S3-R4 / R4-A) Re-validate, in a FRESH readonly snapshot, that the head and EVERY
   * overlay-chain dependency are still readable: manifest present and NOT carrying the monotonic
   * `reclaiming` marker. Called at a multi-transaction page's RESULT BOUNDARY. Because the marker is
   * committed BEFORE the first destructive batch and only cleared by a completed reclamation (which
   * deletes the manifest), if reclamation began at any point during the page assembly this check
   * observes it and the page is rejected with {@link RevisionUnavailableError} — a page assembled
   * across a reclamation start is never returned as a successful partial.
   *
   * This deliberately does NOT re-count a full base's rows per page (that would be O(base) work on a
   * hot pagination path and is unnecessary: the monotonic marker is the required boundary signal; the
   * expensive row-count backstop remains on the whole-revision reads — resolveByKeys / countRecords —
   * where it runs inside their single transaction).
   */
  private async assertChainStillReadable(
    ref: DatasetRef,
    revision: DatasetRevision,
    chain: readonly DatasetRevision[],
  ): Promise<void> {
    const db = await this.open();
    await withTransaction(db, [STORE_MANIFESTS], 'readonly', async (s) => {
      for (const dep of chain) {
        const m = await s.get<ManifestRecord>(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, dep),
        );
        if (!m) {
          throw new RevisionUnavailableError('pinned revision is no longer available', {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            dependency: dep,
            reason: 'manifest-missing',
          });
        }
        if ((m as { reclaiming?: boolean }).reclaiming === true) {
          throw new RevisionUnavailableError('pinned revision is being reclaimed (partial)', {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            dependency: dep,
            reason: 'reclaiming',
          });
        }
      }
    });
  }

  /**
   * Resolve records by primary key for a pinned revision (no hydration, no index build).
   *
   * ADR-015: resolves through the overlay chain (`[revision, origin, …, base]`). For each key the
   * newest revision in the chain that mentions it wins: a value row ⇒ that value; an explicit
   * tombstone ⇒ absent (deleted); no row anywhere ⇒ absent. This is a bounded number of point
   * lookups (≤ chain depth, ≤ `maxDeltasPerBase+1`), never a scan.
   *
   * INV-PIN: if the pinned revision was reclaimed, throws {@link RevisionUnavailableError}.
   */
  async resolveByKeys(
    ref: DatasetRef,
    revision: DatasetRevision,
    keys: readonly OptionKey[],
  ): Promise<Map<OptionKey, unknown>> {
    const out = new Map<OptionKey, unknown>();
    if (keys.length === 0) return out;
    const db = await this.open();
    // (P06-S3-R4 / R4-A) Validate the manifest, the reclaiming marker, the overlay-chain
    // dependencies AND read the records in ONE readonly transaction: the validation and the reads
    // share a single consistent IndexedDB snapshot, so a GC pass cannot commit a reclamation marker
    // plus a destructive batch *between* validation and read (the read-to-GC TOCTOU is closed).
    return withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], 'readonly', async (s) => {
      await this.assertRevisionReadableInTx(s, ref, revision);
      const chain = await this.resolveChainInTx(s, ref, revision);
      for (const key of keys) {
        // Probe newest→oldest; the first revision that has a row decides.
        for (let i = 0; i < chain.length; i++) {
          const rec = await s.get<PublishedRecord>(
            STORE_RECORDS,
            recordKey(ref.datasetKey, ref.scopeIdentity, chain[i], key),
          );
          if (!rec) continue; // not mentioned at this revision → fall through to origin
          if (rec.deleted) {
            out.delete(key); // explicit tombstone → deleted at this revision
          } else {
            out.set(key, rec.value);
          }
          break; // a definitive row (value or tombstone) at the newest mentioning revision wins
        }
      }
      return out;
    });
  }

  /** Count records of a pinned revision (used by integrity verification). */
  async countRecords(ref: DatasetRef, revision: DatasetRevision): Promise<number> {
    // ADR-015: the resolved count is the base's rows minus keys tombstoned (or absent) at any
    // overlay above the base. For a full base (no origin) this is a pure count (fast path).
    // (P06-S3-R4 / R4-A) Resolve the chain and validate the manifest (incl. reclaiming marker and,
    // for a full base, the row-count backstop) in ONE readonly transaction. A single-layer read
    // counts within that SAME snapshot, so the full-base fast path no longer performs a separate
    // validation transaction and then a distinct count transaction (which let GC delete rows between
    // them and produce a partial-but-successful count).
    const db = await this.open();
    const chain = await withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], 'readonly', async (s) => {
      await this.assertRevisionReadableInTx(s, ref, revision);
      return this.resolveChainInTx(s, ref, revision);
    });
    if (chain.length === 1) {
      return withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], 'readonly', async (s) => {
        // Re-validate + count in one snapshot. (The reclaiming marker is monotonic: once set it is
        // only cleared by a completed reclamation which deletes the manifest; a re-validation here
        // guarantees the count and its validity come from the same snapshot.)
        await this.assertRevisionReadableInTx(s, ref, revision);
        const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
        const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
        return s.count(STORE_RECORDS, range);
      });
    }
    // Count resolved (live) records by streaming the merged page sequence. Every yielded item MUST
    // be a `{ optionKey, value }` record; a malformed yield is a stream-contract violation and must
    // fail loudly rather than be silently skipped (P05-R1).
    let n = 0;
    for await (const rec of this.streamOrdered(ref, revision)) {
      if (
        rec === null ||
        typeof rec !== 'object' ||
        typeof (rec as { optionKey?: unknown }).optionKey !== 'string'
      ) {
        throw new StorageCorruptError(
          'streamOrdered yielded a malformed record (expected { optionKey, value })',
          { datasetKey: ref.datasetKey, scopeIdentity: ref.scopeIdentity, revision },
        );
      }
      n += 1;
    }
    return n;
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
   * Read an ordered page of published records of a pinned revision (P03, additive; P05-R1
   * incremental merge).
   *
   * Serves `loadMore`/cursor pagination for bindings without enumerating the whole dataset:
   * records are stored keyed by `scope┆dataset┆revision┆optionKey`, so a bounded key range
   * yields records in option-key order. `afterKey` (the last **emitted** key of the previous page)
   * is the exclusive cursor; `prefix` (already-normalized) restricts to keys beginning with it.
   * Returns at most `limit` records and the next cursor (null when the revision is exhausted).
   *
   * ADR-015 / P05-R1: the page is an **incremental k-way merge** of the overlay chain
   * (`[R, origin, …, base]`, newest→oldest, depth ≤ `maxDeltasPerBase+1`). Each revision layer
   * keeps an independent forward cursor. The loop repeatedly:
   *   1. picks the globally smallest unconsumed `optionKey` across layer heads;
   *   2. resolves every version of that key (newest layer wins; a tombstone suppresses it);
   *   3. advances **every** layer past that key, and refills any layer buffer that ran dry with a
   *      bounded forward read;
   *   4. emits the key only if it resolved to a live value.
   * Raw rows are read **exactly once per call** — there is no restart-and-double rescan, so the
   * old 100×+ read amplification is gone. Stopping condition: `limit + 1` live records have been
   * resolved (so `nextCursor` can report further data) or every layer is genuinely exhausted.
   *
   * Work is NOT `O(depth · pageSize)`: a tombstone/shadow-dense head forces the merge to *examine*
   * many raw rows to find `limit` live ones. The unavoidable cost is
   *   O(rawRowsExamined + depth · liveEmitted),
   * where `rawRowsExamined` ≥ live records and grows with tombstone density. This is inherent to
   * an unsorted-overlay model without a live-key index; the guarantee this method makes is *no
   * re-scan of consumed rows*, bounded buffering, and explicit forward progress.
   *
   * Resource control: pass `scanBudget` to cap raw rows examined in this call. If the budget is
   * consumed before `limit + 1` live records are found while data remains, a structured
   * {@link ScanBudgetExceededError} is thrown (never a silent truncation / false end-of-data); the
   * caller resumes from `afterKey` (the last emitted key) or retries with a larger budget. When
   * `onStats` is provided, per-call work metrics are reported (see {@link PageScanStats}).
   *
   * Transaction strategy: each layer refill is a short-lived `readonly` transaction over a bounded
   * key range. The merge loop never holds a transaction open across an `await` boundary that could
   * be scheduled arbitrarily — the cursor state lives in JS between bounded reads.
   */
  async readPage(
    ref: DatasetRef,
    revision: DatasetRevision,
    opts: PageReadOptions = { limit: 0 },
  ): Promise<PageReadResult> {
    const limit = Math.max(0, Math.floor(opts.limit));
    if (limit === 0) return { records: [], nextCursor: null };
    const budget = opts.scanBudget !== undefined && opts.scanBudget >= 0 ? opts.scanBudget : undefined;
    // Always accumulate stats when a budget is set (the budget is enforced against it), or when the
    // caller asked for metrics.
    const stats = opts.onStats || budget !== undefined ? new MutableScanStats() : undefined;
    // (DH-GA-SEC-01) Read-result ownership: the delivery-unit check run immediately before a page is
    // handed back. The entry guard already ran in ScopedHub; this binds THIS page's delivery to the
    // lifecycle it began under, so a revoke/replacement during the multi-transaction assembly
    // rejects the page instead of delivering it under a superseded grant.
    const deliveryCheck = () => {
      if (opts.authorization && !opts.authorization.isCurrent()) {
        throw obsoleteReadResult(opts.authorization, 'readPage');
      }
    };
    deliveryCheck();
    await this.assertRevisionReadable(ref, revision);
    const chain = await this.resolveChain(ref, revision);

    // Refill granularity for a single layer read. Each refill advances only its own layer.
    const refill = Math.max(1, limit + 1);
    // Per-layer forward cursor: the last optionKey consumed from that revision (undefined = start).
    const cursors: Array<OptionKey | undefined> = chain.map(() => opts.afterKey);
    // Per-layer buffer of not-yet-merged raw rows (ascending optionKey) with a head index (avoids
    // O(n²) slicing), and a "done" flag once the layer has no more rows to fetch.
    const buffers: Array<LayerRow[]> = chain.map(() => []);
    const headIdx: number[] = chain.map(() => 0);
    const done: boolean[] = chain.map(() => false);
    const hasHead = (i: number) => headIdx[i] < buffers[i].length;
    const headKey = (i: number): OptionKey | undefined =>
      hasHead(i) ? buffers[i][headIdx[i]].optionKey : undefined;

    // Fast path: a full base has no overlay to merge; the single layer is already ordered.
    if (chain.length === 1) {
      const rows = await this.readRawLayer(ref, chain[0], opts.afterKey, opts.prefix, limit + 1, stats);
      const hasMore = rows.length > limit;
      const page = hasMore ? rows.slice(0, limit) : rows;
      const out = page.map((r) => ({ optionKey: r.optionKey, value: r.value }));
      if (stats) {
        // `readRawLayer` already accounted `rawRowsExamined` + `readOps`.
        stats.liveEmitted = out.length;
        stats.layers = 1;
      }
      if (opts.onStats) opts.onStats(stats!.freeze());
      // (P06-S3-R4 / R4-A) Result-boundary consistency check: if a reclamation began during this
      // page's read, reject rather than return a partial page.
      await this.assertChainStillReadable(ref, revision, chain);
      // (DH-GA-SEC-01) Read-result ownership: reject if the owning grant was superseded mid-read.
      deliveryCheck();
      return {
        records: out,
        nextCursor: hasMore && page.length > 0 ? page[page.length - 1].optionKey : null,
      };
    }

    const live: Array<{ optionKey: OptionKey; value: unknown }> = [];

    // Refill layer `i` with a bounded forward read if its buffer is drained and it is not done.
    const ensureBuffer = async (i: number): Promise<void> => {
      while (!done[i] && !hasHead(i)) {
        const rows = await this.readRawLayer(
          ref,
          chain[i],
          cursors[i],
          opts.prefix,
          refill,
          stats,
        );
        if (rows.length === 0) {
          done[i] = true;
          return;
        }
        buffers[i] = rows;
        headIdx[i] = 0;
        cursors[i] = rows[rows.length - 1].optionKey; // last fetched == last consumed (buffer was empty)
        if (rows.length < refill) done[i] = true; // reached the layer's end with this read
      }
    };

    while (live.length < limit + 1) {
      // Determine the smallest optionKey available across all layer heads.
      let minKey: OptionKey | undefined;
      for (let i = 0; i < chain.length; i++) {
        await ensureBuffer(i);
        const hk = headKey(i);
        if (hk !== undefined && (minKey === undefined || hk < minKey)) minKey = hk;
      }
      if (minKey === undefined) {
        break; // every layer exhausted
      }

      // Enforce the scan budget against rows actually examined (buffer fronts + consumed rows).
      if (
        budget !== undefined &&
        stats !== undefined &&
        stats.rawRowsExamined >= budget &&
        live.length < limit + 1
      ) {
        // We have more raw data to consume but are over budget: fail explicitly, never silently
        // truncate. Resume is possible from the last emitted key.
        throw new ScanBudgetExceededError(
          'overlay page scan budget exhausted before a full page could be assembled',
          {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            scanBudget: budget,
            rawRowsExamined: stats.rawRowsExamined,
            liveEmitted: live.length,
            nextCursor: live.length > 0 ? live[live.length - 1].optionKey : opts.afterKey ?? null,
          },
        );
      }

      // Resolve every version of `minKey`: newest layer (lowest index) that mentions it wins.
      // Advance EVERY layer past `minKey` (a layer can hold at most one row per key, but this
      // handles duplicates defensively and enforces the required "advance all layers" semantics).
      let resolved: { value: unknown; deleted: boolean } | undefined;
      for (let i = 0; i < chain.length; i++) {
        while (hasHead(i) && buffers[i][headIdx[i]].optionKey === minKey) {
          const row = buffers[i][headIdx[i]];
          headIdx[i] += 1;
          if (resolved === undefined) resolved = { value: row.value, deleted: row.deleted };
        }
      }

      if (resolved !== undefined && !resolved.deleted) {
        live.push({ optionKey: minKey, value: resolved.value });
      }
    }

    const page = live.slice(0, limit);
    const hasMore = live.length > limit; // we resolved at least one extra live record
    if (stats) {
      stats.liveEmitted = page.length;
      stats.layers = chain.length;
      stats.bufferedMax = buffers.reduce((m, b, i) => Math.max(m, b.length - headIdx[i]), 0);
    }
    if (opts.onStats) opts.onStats(stats!.freeze());
    // (P06-S3-R4 / R4-A) Result-boundary consistency check for the multi-transaction merge: all
    // produced pages must have been assembled over a chain that stayed readable. A reclamation that
    // started mid-assembly (monotonic `reclaiming` marker set, or a dependency removed) rejects the
    // page — a merge is never returned as a successful partial after a reclamation began.
    await this.assertChainStillReadable(ref, revision, chain);
    // (DH-GA-SEC-01) Read-result ownership: reject if the owning grant was superseded mid-assembly.
    deliveryCheck();
    return {
      records: page,
      nextCursor: hasMore && page.length > 0 ? page[page.length - 1].optionKey : null,
    };
  }

  /**
   * Read up to `limit` raw overlay/projection rows for a SINGLE revision in key order (including
   * tombstones), starting strictly after `afterKey`. Internal primitive used by {@link readPage};
   * one short `readonly` transaction per call, bounded by `limit`.
   */
  private async readRawLayer(
    ref: DatasetRef,
    revision: DatasetRevision,
    afterKey: OptionKey | undefined,
    prefix: string | undefined,
    limit: number,
    stats?: MutableScanStats,
  ): Promise<LayerRow[]> {
    const base = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
    let lower = base + (afterKey !== undefined ? afterKey + '\u0000' : '');
    let upper = base + '\uffff';
    if (prefix) {
      const prefixLower = base + prefix;
      if (prefixLower > lower) lower = prefixLower;
      const prefixUpper = prefixLower + '\uffff';
      if (prefixUpper < upper) upper = prefixUpper;
    }
    if (limit <= 0) return [];
    const db = await this.open();
    const rows = await withTransaction(db, [STORE_RECORDS], 'readonly', async (s) => {
      const entries = await s.page<PublishedRecord>(STORE_RECORDS, IDBKeyRange.bound(lower, upper), limit);
      return entries.map((e) => ({
        optionKey: e.value.optionKey,
        value: e.value.value,
        deleted: e.value.deleted === true,
      }));
    });
    if (stats) {
      stats.rawRowsExamined += rows.length;
      stats.readOps += 1;
    }
    return rows;
  }

  /**
   * Stream every published record of a pinned revision in key order (P04-S2).
   *
   * Yields `{ optionKey, value }` one at a time across bounded cursor pages (never loads the
   * whole revision into memory at once). Used by the navigation projection builder — a one-time
   * O(N) pass per snapshot; NOT used on the per-navigation hot path.
   *
   * P05-R1: drives {@link readPage}'s incremental merge. Each page always emits at least one live
   * record or reports exhaustion, so `afterKey` strictly advances and the stream cannot loop on a
   * tombstone-only (zero-record, non-terminal) page.
   */
  async *streamOrdered(
    ref: DatasetRef,
    revision: DatasetRevision,
    pageSize = 2000,
    authorization?: OperationAuthorization,
  ): AsyncGenerator<{ optionKey: OptionKey; value: unknown }, void, void> {
    const limit = Math.max(1, Math.floor(pageSize));
    let afterKey: OptionKey | undefined = undefined;
    for (;;) {
      const page = await this.readPage(ref, revision, {
        limit,
        afterKey,
        ...(authorization ? { authorization } : {}),
      });
      for (const r of page.records) {
        // (DH-GA-SEC-01) Stream delivery is bound to the owning lifecycle at EACH yielded record:
        // once the grant is superseded the stream stops delivering rather than feeding an obsolete
        // reader. Already-yielded records cannot be withdrawn (the consumer holds them).
        if (authorization && !authorization.isCurrent()) {
          throw obsoleteReadResult(authorization, 'streamOrdered');
        }
        yield r;
      }
      if (page.nextCursor === null) return;
      // Defensive: the incremental merge never returns a non-null cursor without progress, but a
      // guard here prevents a runaway loop if a future change violates that invariant.
      if (afterKey !== undefined && page.nextCursor <= afterKey) return;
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
export { recordKey, recordKeyPrefix, manifestKey } from './schema';
export type { StoredRecord };

/**
 * (DH-GA-SEC-01) Build the rejection raised when a read/stream would deliver a result assembled
 * under an authorization lifecycle that is no longer current. A revocation surfaces as
 * {@link RevokedError}; any other supersede (lock / newer epoch / scope change) as
 * {@link AccessDeniedError} carrying the captured vs current lifecycle for diagnostics.
 */
function obsoleteReadResult(authorization: OperationAuthorization, phase: string): Error {
  const snap = authorization.snapshot;
  const details = {
    phase,
    capturedScope: snap.scopeIdentity,
    capturedEpoch: snap.epoch,
  };
  // Distinguish a hard revocation; otherwise a generic denial (lock / newer epoch / scope change).
  if (authorization.currentState() === 'revoked') {
    return new RevokedError(`authorization revoked: ${phase} result rejected`);
  }
  return new AccessDeniedError(
    `authorization is no longer current: ${phase} result rejected`,
    details,
  );
}
