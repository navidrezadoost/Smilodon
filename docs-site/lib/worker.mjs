class DataHubError extends Error {
  constructor(code, message, options = {}) {
    super(message);
    this.name = "DataHubError";
    this.code = code;
    this.cause = options.cause;
    this.details = options.details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
  static isDataHubError(e) {
    return e instanceof DataHubError;
  }
}
class StorageVersionError extends DataHubError {
  constructor(message, details) {
    super("STORAGE_VERSION_MISMATCH", message, { details });
    this.name = "StorageVersionError";
  }
}
class StorageQuotaError extends DataHubError {
  constructor(message, cause) {
    super("STORAGE_QUOTA_EXCEEDED", message, { cause });
    this.name = "StorageQuotaError";
  }
}
class StorageBlockedError extends DataHubError {
  constructor(message) {
    super("STORAGE_BLOCKED", message);
    this.name = "StorageBlockedError";
  }
}
class StorageCorruptError extends DataHubError {
  constructor(message, details) {
    super("STORAGE_CORRUPT", message, { details });
    this.name = "StorageCorruptError";
  }
}
class SnapshotInvalidError extends DataHubError {
  constructor(message, details) {
    super("SNAPSHOT_INVALID", message, { details });
    this.name = "SnapshotInvalidError";
  }
}
class SnapshotIntegrityError extends DataHubError {
  constructor(message, details) {
    super("SNAPSHOT_INTEGRITY", message, { details });
    this.name = "SnapshotIntegrityError";
  }
}
class StaleGenerationError extends DataHubError {
  constructor(message, details) {
    super("SNAPSHOT_STALE_GENERATION", message, { details });
    this.name = "StaleGenerationError";
  }
}
class PublicationAbortedError extends DataHubError {
  constructor(message, cause) {
    super("PUBLICATION_ABORTED", message, { cause });
    this.name = "PublicationAbortedError";
  }
}
class AccessDeniedError extends DataHubError {
  constructor(message, details) {
    super("ACCESS_DENIED", message, { details });
    this.name = "AccessDeniedError";
  }
}
class ScopeMismatchError extends DataHubError {
  constructor(message, details) {
    super("SCOPE_MISMATCH", message, { details });
    this.name = "ScopeMismatchError";
  }
}
class RevokedError extends DataHubError {
  constructor(message) {
    super("REVOCATION", message);
    this.name = "RevokedError";
  }
}
class SyncRevisionConflictError extends DataHubError {
  constructor(message, details) {
    super("SYNC_REVISION_CONFLICT", message, { details });
    this.name = "SyncRevisionConflictError";
  }
}
class RevisionUnavailableError extends DataHubError {
  constructor(message = "the requested revision is no longer available (reclaimed)", details) {
    super("REVISION_UNAVAILABLE", message, { details });
    this.name = "RevisionUnavailableError";
  }
}
class ScanBudgetExceededError extends DataHubError {
  constructor(message = "overlay page scan budget exhausted before a full page could be assembled", details) {
    super("SCAN_BUDGET_EXCEEDED", message, { details });
    this.name = "ScanBudgetExceededError";
  }
}
const STORE_MANIFESTS = "manifests";
const STORE_RECORDS = "records";
const STORE_STAGING = "staging";
const STORE_META = "meta";
const STORE_NAV = "nav";
const MANIFEST_INDEX_BY_ACTIVE = "byActive";
const CURRENT_SCHEMA_VERSION = 2;
const SEP = "\0";
function manifestKey(datasetKey, scopeIdentity, revision) {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, "0")}`;
}
function activeKey(datasetKey, scopeIdentity) {
  return `${scopeIdentity}${SEP}${datasetKey}`;
}
function recordKey(datasetKey, scopeIdentity, revision, optionKey) {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, "0")}${SEP}${optionKey}`;
}
function recordKeyPrefix(datasetKey, scopeIdentity, revision) {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, "0")}${SEP}`;
}
function stageKey(stagingId, chunkIndex, recordIndex) {
  return `${stagingId}${SEP}${String(chunkIndex).padStart(8, "0")}${SEP}${String(recordIndex).padStart(8, "0")}`;
}
function metaActiveKey(datasetKey, scopeIdentity) {
  return `active:${activeKey(datasetKey, scopeIdentity)}`;
}
function metaGenerationKey(datasetKey, scopeIdentity) {
  return `gen:${activeKey(datasetKey, scopeIdentity)}`;
}
function metaLeaderKey(datasetKey, scopeIdentity) {
  return `leader-gen:${activeKey(datasetKey, scopeIdentity)}`;
}
function navKeyPrefix(datasetKey, scopeIdentity) {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}`;
}
function installSchema(db) {
  if (!db.objectStoreNames.contains(STORE_MANIFESTS)) {
    const s = db.createObjectStore(STORE_MANIFESTS, { keyPath: "id" });
    s.createIndex(MANIFEST_INDEX_BY_ACTIVE, ["datasetKey", "scopeIdentity", "publicationStatus"], {
      unique: false
    });
  }
  if (!db.objectStoreNames.contains(STORE_RECORDS)) {
    db.createObjectStore(STORE_RECORDS, { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains(STORE_STAGING)) {
    db.createObjectStore(STORE_STAGING, { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains(STORE_META)) {
    db.createObjectStore(STORE_META, { keyPath: "id" });
  }
  if (!db.objectStoreNames.contains(STORE_NAV)) {
    db.createObjectStore(STORE_NAV, { keyPath: "id" });
  }
}
function assertSchemaVersion(db, expected) {
  if (db.version > expected) {
    throw new StorageVersionError(
      `stored schema version ${db.version} is newer than supported ${expected}`,
      { storedVersion: db.version, supportedVersion: expected }
    );
  }
}
function issue(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}
function makeScope(tx) {
  const store2 = (name) => tx.objectStore(name);
  return {
    tx,
    request: (name, op) => issue(op(store2(name))),
    get: (name, key) => issue(store2(name).get(key)),
    put: (name, value) => issue(store2(name).put(value)),
    del: (name, key) => issue(store2(name).delete(key)),
    getAll: (name) => issue(store2(name).getAll()),
    count: (name, query) => issue(store2(name).count(query)),
    page: (name, range, limit) => new Promise((resolve, reject) => {
      const out = [];
      if (limit <= 0) {
        resolve(out);
        return;
      }
      const req = store2(name).openCursor(range, "next");
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || out.length >= limit) {
          resolve(out);
          return;
        }
        out.push({ key: cursor.key, value: cursor.value });
        cursor.continue();
      };
      req.onerror = () => reject(req.error ?? new Error("IndexedDB cursor failed"));
    })
  };
}
function withStore(db, stores, mode, body) {
  return new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(stores, mode);
    } catch (e) {
      reject(e);
      return;
    }
    let settled = false;
    let result;
    let bodySettled = false;
    let bodyError;
    let txComplete = false;
    const maybeResolve = () => {
      if (settled) return;
      if (txComplete && bodySettled) {
        settled = true;
        if (bodyError !== void 0) reject(bodyError);
        else resolve(result);
      }
    };
    const abortTx = (e) => {
      bodyError = e;
      bodySettled = true;
      try {
        tx.abort();
      } catch {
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
      reject(tx.error ?? new Error("IndexedDB transaction error"));
    };
    tx.onabort = () => {
      if (settled) return;
      settled = true;
      reject(bodyError ?? tx.error ?? new Error("IndexedDB transaction aborted"));
    };
    let ret;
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
      (e) => abortTx(e)
    );
  });
}
const withTransaction = withStore;
class MutableScanStats {
  constructor() {
    this.layers = 0;
    this.rawRowsExamined = 0;
    this.readOps = 0;
    this.liveEmitted = 0;
    this.bufferedMax = 0;
  }
  freeze() {
    return Object.freeze({
      layers: this.layers,
      rawRowsExamined: this.rawRowsExamined,
      readOps: this.readOps,
      liveEmitted: this.liveEmitted,
      bufferedMax: this.bufferedMax
    });
  }
}
class IdbStore {
  constructor(opts) {
    this.opts = opts;
    this.db = null;
    this.opening = null;
    this.disposed = false;
    const factory = opts.factory ?? globalThis.indexedDB;
    if (!factory) {
      throw new StorageBlockedError("IndexedDB is not available in this environment");
    }
    this.factory = factory;
    this.blockedTimeoutMs = opts.blockedTimeoutMs ?? 5e3;
  }
  /** Open (lazily) and return the live database. */
  async open() {
    if (this.disposed) throw new StorageBlockedError("store is disposed");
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
  openInternal() {
    return new Promise((resolve, reject) => {
      let settled = false;
      let blockedTimer;
      const request = this.factory.open(this.opts.databaseName, this.opts.schemaVersion);
      const fail = (e) => {
        if (settled) return;
        settled = true;
        if (blockedTimer) clearTimeout(blockedTimer);
        reject(e);
      };
      request.onupgradeneeded = () => {
        const db = request.result;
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
          var _a, _b;
          db.close();
          this.db = null;
          (_b = (_a = this.opts).onVersionChange) == null ? void 0 : _b.call(_a);
        };
        if (settled) return;
        settled = true;
        if (blockedTimer) clearTimeout(blockedTimer);
        resolve(db);
      };
      request.onerror = () => {
        const err = request.error;
        if (err && err.name === "VersionError") {
          fail(
            new StorageVersionError(
              "refusing to open a database whose stored schema version is newer than requested",
              { requestedVersion: this.opts.schemaVersion }
            )
          );
          return;
        }
        fail(err ?? new Error("failed to open IndexedDB"));
      };
      request.onblocked = () => {
        blockedTimer = setTimeout(() => {
          fail(
            new StorageBlockedError(
              "IndexedDB open is blocked by another connection; close other tabs"
            )
          );
        }, this.blockedTimeoutMs);
      };
    });
  }
  /** Deterministic, idempotent disposal. */
  async close() {
    this.disposed = true;
    if (this.opening) {
      try {
        const db = await this.opening;
        db.close();
      } catch {
      }
    }
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
  // ---- manifest reads -------------------------------------------------------
  /** Read the active (published) manifest for a dataset in a scope, or null. */
  async getActiveManifest(ref) {
    const db = await this.open();
    return withTransaction(db, [STORE_META, STORE_MANIFESTS], "readonly", async (s) => {
      const meta = await s.get(STORE_META, metaActiveKey(ref.datasetKey, ref.scopeIdentity));
      if (!meta) return null;
      const revision = meta.value;
      const rec = await s.get(
        STORE_MANIFESTS,
        manifestKey(ref.datasetKey, ref.scopeIdentity, revision)
      );
      if (!rec) {
        throw new StorageCorruptError("active pointer references a missing manifest", {
          datasetKey: ref.datasetKey,
          revision
        });
      }
      return rec;
    });
  }
  /** Read a specific manifest by revision, or null. */
  async getManifest(ref, revision) {
    const db = await this.open();
    return withTransaction(db, [STORE_MANIFESTS], "readonly", async (s) => {
      const rec = await s.get(
        STORE_MANIFESTS,
        manifestKey(ref.datasetKey, ref.scopeIdentity, revision)
      );
      return rec ?? null;
    });
  }
  /** List all manifests (any state) for a dataset in a scope. Used for staging recovery/GC. */
  async listManifests(ref) {
    const db = await this.open();
    return withTransaction(db, [STORE_MANIFESTS], "readonly", async (s) => {
      const all = await s.request(
        STORE_MANIFESTS,
        (store2) => store2.index("byActive").getAll()
      );
      return all.filter(
        (m) => m.datasetKey === ref.datasetKey && m.scopeIdentity === ref.scopeIdentity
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
  async resolveChain(ref, revision) {
    const db = await this.open();
    const MAX_CHAIN = 1024;
    return withTransaction(db, [STORE_MANIFESTS], "readonly", async (s) => {
      const chain = [];
      let cur = revision;
      const seen = /* @__PURE__ */ new Set();
      while (cur !== void 0 && chain.length < MAX_CHAIN && !seen.has(cur)) {
        seen.add(cur);
        chain.push(cur);
        const m = await s.get(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, cur)
        );
        cur = m == null ? void 0 : m.origin;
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
  async assertRevisionResolvable(ref, revision) {
    const m = await this.getManifest(ref, revision);
    if (m === null) {
      throw new RevisionUnavailableError("pinned revision is no longer available", {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        revision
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
  async assertRevisionReadable(ref, revision) {
    const db = await this.open();
    await withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], "readonly", async (s) => {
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
  async assertRevisionReadableInTx(s, ref, revision) {
    var _a;
    const m = await s.get(
      STORE_MANIFESTS,
      manifestKey(ref.datasetKey, ref.scopeIdentity, revision)
    );
    if (!m) {
      throw new RevisionUnavailableError("pinned revision is no longer available", {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        revision,
        reason: "manifest-missing"
      });
    }
    if (m.reclaiming === true) {
      throw new RevisionUnavailableError("pinned revision is being reclaimed (partial)", {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        revision,
        reason: "reclaiming"
      });
    }
    const expected = ((_a = m.integrityMetadata) == null ? void 0 : _a.recordCount) ?? 0;
    if (m.origin === void 0 && expected > 0) {
      const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
      const range = IDBKeyRange.bound(prefix, prefix + "￿");
      const actual = await s.count(STORE_RECORDS, range);
      if (actual !== expected) {
        throw new RevisionUnavailableError("pinned revision is partially reclaimed", {
          datasetKey: ref.datasetKey,
          scopeIdentity: ref.scopeIdentity,
          revision,
          reason: "row-count-mismatch",
          expected,
          actual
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
  async resolveChainInTx(s, ref, revision) {
    const MAX_CHAIN = 1024;
    const chain = [];
    let cur = revision;
    const seen = /* @__PURE__ */ new Set();
    while (cur !== void 0 && chain.length < MAX_CHAIN && !seen.has(cur)) {
      seen.add(cur);
      chain.push(cur);
      const m = await s.get(
        STORE_MANIFESTS,
        manifestKey(ref.datasetKey, ref.scopeIdentity, cur)
      );
      if (m === void 0) {
        if (cur !== revision) {
          throw new RevisionUnavailableError("overlay-chain dependency is no longer available", {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            dependency: cur,
            reason: "dependency-missing"
          });
        }
      } else if (cur !== revision && m.reclaiming === true) {
        throw new RevisionUnavailableError("overlay-chain dependency is being reclaimed (partial)", {
          datasetKey: ref.datasetKey,
          scopeIdentity: ref.scopeIdentity,
          revision,
          dependency: cur,
          reason: "dependency-reclaiming"
        });
      }
      cur = m == null ? void 0 : m.origin;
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
  async assertChainStillReadable(ref, revision, chain) {
    const db = await this.open();
    await withTransaction(db, [STORE_MANIFESTS], "readonly", async (s) => {
      for (const dep of chain) {
        const m = await s.get(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, dep)
        );
        if (!m) {
          throw new RevisionUnavailableError("pinned revision is no longer available", {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            dependency: dep,
            reason: "manifest-missing"
          });
        }
        if (m.reclaiming === true) {
          throw new RevisionUnavailableError("pinned revision is being reclaimed (partial)", {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            dependency: dep,
            reason: "reclaiming"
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
  async resolveByKeys(ref, revision, keys) {
    const out = /* @__PURE__ */ new Map();
    if (keys.length === 0) return out;
    const db = await this.open();
    return withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], "readonly", async (s) => {
      await this.assertRevisionReadableInTx(s, ref, revision);
      const chain = await this.resolveChainInTx(s, ref, revision);
      for (const key of keys) {
        for (let i = 0; i < chain.length; i++) {
          const rec = await s.get(
            STORE_RECORDS,
            recordKey(ref.datasetKey, ref.scopeIdentity, chain[i], key)
          );
          if (!rec) continue;
          if (rec.deleted) {
            out.delete(key);
          } else {
            out.set(key, rec.value);
          }
          break;
        }
      }
      return out;
    });
  }
  /** Count records of a pinned revision (used by integrity verification). */
  async countRecords(ref, revision) {
    const db = await this.open();
    const chain = await withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], "readonly", async (s) => {
      await this.assertRevisionReadableInTx(s, ref, revision);
      return this.resolveChainInTx(s, ref, revision);
    });
    if (chain.length === 1) {
      return withTransaction(db, [STORE_MANIFESTS, STORE_RECORDS], "readonly", async (s) => {
        await this.assertRevisionReadableInTx(s, ref, revision);
        const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
        const range = IDBKeyRange.bound(prefix, prefix + "￿");
        return s.count(STORE_RECORDS, range);
      });
    }
    let n = 0;
    for await (const rec of this.streamOrdered(ref, revision)) {
      if (rec === null || typeof rec !== "object" || typeof rec.optionKey !== "string") {
        throw new StorageCorruptError(
          "streamOrdered yielded a malformed record (expected { optionKey, value })",
          { datasetKey: ref.datasetKey, scopeIdentity: ref.scopeIdentity, revision }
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
  async deleteRangeBatched(storeName, lower, upper, opts = {}) {
    var _a;
    const batchSize = Math.max(1, Math.floor(opts.batchSize ?? 512));
    const db = await this.open();
    let deleted = 0;
    for (; ; ) {
      if ((_a = opts.signal) == null ? void 0 : _a.aborted) return deleted;
      const n = await withTransaction(db, [storeName, STORE_META], "readwrite", async (s) => {
        var _a2;
        if ((_a2 = opts.signal) == null ? void 0 : _a2.aborted) return 0;
        if (opts.guard) await opts.guard(s);
        const entries = await s.page(storeName, IDBKeyRange.bound(lower, upper), batchSize);
        if (entries.length === 0) return 0;
        const dels = entries.map((e) => s.del(storeName, e.key));
        await Promise.all(dels);
        return entries.length;
      });
      if (n === 0) return deleted;
      deleted += n;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  /**
   * Convenience wrapper: delete every record row of a specific pinned revision (ADR-014). Each
   * `records` row is keyed `scope┆dataset┆revision┆optionKey`, so the revision's rows form a
   * contiguous key range. Honors the same batching/guard/signal semantics as
   * {@link deleteRangeBatched}.
   */
  async deleteRevisionRecords(ref, revision, opts = {}) {
    const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
    return this.deleteRangeBatched(STORE_RECORDS, prefix, prefix + "￿", opts);
  }
  /**
   * Convenience wrapper: delete every navigation-projection row of a specific pinned revision
   * (ADR-014). Projections are keyed `scope┆dataset┆revision┆fingerprint`.
   */
  async deleteRevisionNav(ref, revision, opts = {}) {
    const prefix = navKeyPrefix(ref.datasetKey, ref.scopeIdentity) + `${String(revision).padStart(16, "0")}\0`;
    return this.deleteRangeBatched(STORE_NAV, prefix, prefix + "￿", opts);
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
  async readPage(ref, revision, opts = { limit: 0 }) {
    const limit = Math.max(0, Math.floor(opts.limit));
    if (limit === 0) return { records: [], nextCursor: null };
    const budget = opts.scanBudget !== void 0 && opts.scanBudget >= 0 ? opts.scanBudget : void 0;
    const stats = opts.onStats || budget !== void 0 ? new MutableScanStats() : void 0;
    const deliveryCheck = () => {
      if (opts.authorization && !opts.authorization.isCurrent()) {
        throw obsoleteReadResult(opts.authorization, "readPage");
      }
    };
    deliveryCheck();
    await this.assertRevisionReadable(ref, revision);
    const chain = await this.resolveChain(ref, revision);
    const refill = Math.max(1, limit + 1);
    const cursors = chain.map(() => opts.afterKey);
    const buffers = chain.map(() => []);
    const headIdx = chain.map(() => 0);
    const done = chain.map(() => false);
    const hasHead = (i) => headIdx[i] < buffers[i].length;
    const headKey = (i) => hasHead(i) ? buffers[i][headIdx[i]].optionKey : void 0;
    if (chain.length === 1) {
      const rows = await this.readRawLayer(ref, chain[0], opts.afterKey, opts.prefix, limit + 1, stats);
      const hasMore2 = rows.length > limit;
      const page2 = hasMore2 ? rows.slice(0, limit) : rows;
      const out = page2.map((r) => ({ optionKey: r.optionKey, value: r.value }));
      if (stats) {
        stats.liveEmitted = out.length;
        stats.layers = 1;
      }
      if (opts.onStats) opts.onStats(stats.freeze());
      await this.assertChainStillReadable(ref, revision, chain);
      deliveryCheck();
      return {
        records: out,
        nextCursor: hasMore2 && page2.length > 0 ? page2[page2.length - 1].optionKey : null
      };
    }
    const live = [];
    const ensureBuffer = async (i) => {
      while (!done[i] && !hasHead(i)) {
        const rows = await this.readRawLayer(
          ref,
          chain[i],
          cursors[i],
          opts.prefix,
          refill,
          stats
        );
        if (rows.length === 0) {
          done[i] = true;
          return;
        }
        buffers[i] = rows;
        headIdx[i] = 0;
        cursors[i] = rows[rows.length - 1].optionKey;
        if (rows.length < refill) done[i] = true;
      }
    };
    while (live.length < limit + 1) {
      let minKey;
      for (let i = 0; i < chain.length; i++) {
        await ensureBuffer(i);
        const hk = headKey(i);
        if (hk !== void 0 && (minKey === void 0 || hk < minKey)) minKey = hk;
      }
      if (minKey === void 0) {
        break;
      }
      if (budget !== void 0 && stats !== void 0 && stats.rawRowsExamined >= budget && live.length < limit + 1) {
        throw new ScanBudgetExceededError(
          "overlay page scan budget exhausted before a full page could be assembled",
          {
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            revision,
            scanBudget: budget,
            rawRowsExamined: stats.rawRowsExamined,
            liveEmitted: live.length,
            nextCursor: live.length > 0 ? live[live.length - 1].optionKey : opts.afterKey ?? null
          }
        );
      }
      let resolved;
      for (let i = 0; i < chain.length; i++) {
        while (hasHead(i) && buffers[i][headIdx[i]].optionKey === minKey) {
          const row = buffers[i][headIdx[i]];
          headIdx[i] += 1;
          if (resolved === void 0) resolved = { value: row.value, deleted: row.deleted };
        }
      }
      if (resolved !== void 0 && !resolved.deleted) {
        live.push({ optionKey: minKey, value: resolved.value });
      }
    }
    const page = live.slice(0, limit);
    const hasMore = live.length > limit;
    if (stats) {
      stats.liveEmitted = page.length;
      stats.layers = chain.length;
      stats.bufferedMax = buffers.reduce((m, b, i) => Math.max(m, b.length - headIdx[i]), 0);
    }
    if (opts.onStats) opts.onStats(stats.freeze());
    await this.assertChainStillReadable(ref, revision, chain);
    deliveryCheck();
    return {
      records: page,
      nextCursor: hasMore && page.length > 0 ? page[page.length - 1].optionKey : null
    };
  }
  /**
   * Read up to `limit` raw overlay/projection rows for a SINGLE revision in key order (including
   * tombstones), starting strictly after `afterKey`. Internal primitive used by {@link readPage};
   * one short `readonly` transaction per call, bounded by `limit`.
   */
  async readRawLayer(ref, revision, afterKey, prefix, limit, stats) {
    const base = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
    let lower = base + (afterKey !== void 0 ? afterKey + "\0" : "");
    let upper = base + "￿";
    if (prefix) {
      const prefixLower = base + prefix;
      if (prefixLower > lower) lower = prefixLower;
      const prefixUpper = prefixLower + "￿";
      if (prefixUpper < upper) upper = prefixUpper;
    }
    if (limit <= 0) return [];
    const db = await this.open();
    const rows = await withTransaction(db, [STORE_RECORDS], "readonly", async (s) => {
      const entries = await s.page(STORE_RECORDS, IDBKeyRange.bound(lower, upper), limit);
      return entries.map((e) => ({
        optionKey: e.value.optionKey,
        value: e.value.value,
        deleted: e.value.deleted === true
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
  async *streamOrdered(ref, revision, pageSize = 2e3, authorization) {
    const limit = Math.max(1, Math.floor(pageSize));
    let afterKey = void 0;
    for (; ; ) {
      const page = await this.readPage(ref, revision, {
        limit,
        afterKey,
        ...authorization ? { authorization } : {}
      });
      for (const r of page.records) {
        if (authorization && !authorization.isCurrent()) {
          throw obsoleteReadResult(authorization, "streamOrdered");
        }
        yield r;
      }
      if (page.nextCursor === null) return;
      if (afterKey !== void 0 && page.nextCursor <= afterKey) return;
      afterKey = page.nextCursor;
    }
  }
  // ---- generation counters --------------------------------------------------
  /** Peek the last allocated generation without incrementing. */
  async peekGeneration(ref) {
    const db = await this.open();
    return withTransaction(db, [STORE_META], "readonly", async (s) => {
      const meta = await s.get(
        STORE_META,
        metaGenerationKey(ref.datasetKey, ref.scopeIdentity)
      );
      return meta ? meta.value : 0;
    });
  }
  /** Atomically allocate the next generation. */
  async allocateGeneration(ref) {
    const db = await this.open();
    return withTransaction(db, [STORE_META], "readwrite", async (s) => {
      const key = metaGenerationKey(ref.datasetKey, ref.scopeIdentity);
      const meta = await s.get(STORE_META, key);
      const next = (meta ? meta.value : 0) + 1;
      await s.put(STORE_META, { id: key, value: next });
      return next;
    });
  }
  /** Expose the underlying db for higher-level atomic install (W03) in the same connection. */
  async getDb() {
    return this.open();
  }
  /** Utility: current active key (for diagnostics). */
  static activeKeyFor(ref) {
    return activeKey(ref.datasetKey, ref.scopeIdentity);
  }
  /** Utility: staging store name (exported for W03). */
  static get STAGING() {
    return STORE_STAGING;
  }
}
function obsoleteReadResult(authorization, phase) {
  const snap = authorization.snapshot;
  const details = {
    phase,
    capturedScope: snap.scopeIdentity,
    capturedEpoch: snap.epoch
  };
  if (authorization.currentState() === "revoked") {
    return new RevokedError(`authorization revoked: ${phase} result rejected`);
  }
  return new AccessDeniedError(
    `authorization is no longer current: ${phase} result rejected`,
    details
  );
}
const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;
function fnv1a32(input) {
  let hash = FNV_OFFSET >>> 0;
  const bytes = utf8Bytes(input);
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
function utf8Bytes(input) {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(input);
  }
  const out = [];
  for (let i = 0; i < input.length; i++) {
    let code = input.charCodeAt(i);
    if (code < 128) {
      out.push(code);
    } else if (code < 2048) {
      out.push(192 | code >> 6, 128 | code & 63);
    } else if (code >= 55296 && code <= 56319 && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      const cp = 65536 + (code - 55296 << 10) + (next - 56320);
      out.push(
        240 | cp >> 18,
        128 | cp >> 12 & 63,
        128 | cp >> 6 & 63,
        128 | cp & 63
      );
      i++;
    } else {
      out.push(224 | code >> 12, 128 | code >> 6 & 63, 128 | code & 63);
    }
  }
  return Uint8Array.from(out);
}
function digestChunk(records) {
  let acc = "";
  for (const r of records) {
    acc += `${r.key}${stableStringify(r.value)}`;
  }
  return fnv1a32(acc);
}
function digestChunks(chunkDigests) {
  return fnv1a32(chunkDigests.join(""));
}
function digestDelta(baseRevision, ops) {
  const sorted = [...ops].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  let acc = `base${String(baseRevision)}`;
  for (const op of sorted) {
    acc += `${op.deleted ? "D" : "U"}${op.key}${op.deleted ? "" : stableStringify(op.value)}`;
  }
  return fnv1a32(acc);
}
function stableStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}
function stagingIdFor(ref, generation) {
  return `${ref.scopeIdentity}\0${ref.datasetKey}\0g${String(generation).padStart(16, "0")}`;
}
class SnapshotInstaller {
  constructor(store2, opts) {
    this.store = store2;
    this.opts = opts;
  }
  /**
   * Ensure an active published snapshot exists for `ref`. Returns the active manifest, or
   * null if none. Used by bootstrap (W07) to decide whether to download.
   */
  async getActive(ref) {
    return this.store.getActiveManifest(ref);
  }
  /**
   * Install a full snapshot from an ordered async iterable of chunks.
   *
   * @param chunks ordered chunks (index 0..n-1). Any gap/duplicate index is rejected.
   */
  async install(ref, chunks, opts = {}) {
    var _a, _b;
    const generation = await this.store.allocateGeneration(ref);
    const stagingId = stagingIdFor(ref, generation);
    const revision = generation;
    const created = Date.now();
    const stagedManifest = {
      id: manifestKey(ref.datasetKey, ref.scopeIdentity, revision),
      kind: "manifest",
      datasetKey: ref.datasetKey,
      scopeIdentity: ref.scopeIdentity,
      schemaVersion: this.opts.schemaVersion,
      datasetRevision: revision,
      snapshotGeneration: generation,
      publicationStatus: "staged",
      integrityMetadata: {
        algorithm: "fnv1a32",
        recordCount: 0,
        chunkCount: 0,
        chunkDigests: [],
        aggregateDigest: ""
      },
      stagingId,
      createdAt: created,
      checkpoint: opts.checkpoint,
      etag: opts.etag
    };
    await this.writeStagedManifest(stagedManifest);
    try {
      const chunkDigests = [];
      let recordCount = 0;
      let expectedIndex = 0;
      for await (const chunk of chunks) {
        if (!chunk || typeof chunk !== "object") {
          throw new SnapshotInvalidError("chunk is not an object");
        }
        if (chunk.index !== expectedIndex) {
          throw new SnapshotInvalidError(
            `chunk index out of order: expected ${expectedIndex}, got ${chunk.index}`,
            { expectedIndex, gotIndex: chunk.index }
          );
        }
        if (!Array.isArray(chunk.records)) {
          throw new SnapshotInvalidError("chunk.records must be an array");
        }
        (_b = (_a = this.opts).onChunk) == null ? void 0 : _b.call(_a, chunk);
        const stagedRows = chunk.records.map((r, i) => {
          if (!r || typeof r.key !== "string" || r.key.length === 0) {
            throw new SnapshotInvalidError("record key must be a non-empty string");
          }
          return {
            id: stageKey(stagingId, chunk.index, i),
            stagingId,
            chunkIndex: chunk.index,
            recordIndex: i,
            optionKey: r.key,
            value: r.value
          };
        });
        const digest = digestChunk(chunk.records);
        chunkDigests.push(digest);
        recordCount += chunk.records.length;
        await this.stageRows(stagedRows);
        expectedIndex += 1;
      }
      if (expectedIndex === 0) {
        throw new SnapshotInvalidError("snapshot has zero chunks");
      }
      const integrityMetadata = {
        algorithm: "fnv1a32",
        recordCount,
        chunkCount: chunkDigests.length,
        chunkDigests,
        aggregateDigest: digestChunks(chunkDigests)
      };
      await this.updateStagedIntegrity(stagedManifest, integrityMetadata);
      await this.publish(ref, revision, generation, stagedManifest, integrityMetadata, opts.authorization);
      return {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        datasetRevision: revision,
        snapshotGeneration: generation,
        integrityMetadata
      };
    } catch (e) {
      await this.abandon(ref, revision, generation, stagingId).catch(() => {
      });
      if (e instanceof SnapshotInvalidError || e instanceof SnapshotIntegrityError) {
        throw e;
      }
      if (isQuotaError(e)) {
        throw new StorageQuotaError("storage quota exceeded during snapshot install", e);
      }
      throw new PublicationAbortedError("snapshot install failed; staged data abandoned", e);
    }
  }
  /**
   * Atomically apply a DELTA change set onto the active revision (P05-W04 / ADR-015).
   *
   * ADR-015 overlay write path: the new revision records **only the changed keys and tombstones**
   * in its own `records` namespace and declares the current base as its `origin`. Work is
   * O(change) — there is NO full materialization, NO `streamOrdered` scan, and NO O(N)
   * getAll/put/delete in the publish transaction. Reads resolve through the overlay chain
   * (`resolveByKeys`/`readPage`/`streamOrdered`), bounded by ADR-015 depth (INV-DEPTH).
   *
   * Invariants:
   *  - The base revision MUST equal the currently-active revision (otherwise
   *    {@link SyncRevisionConflictError}); the caller must resync from a fresh base.
   *  - If `baseGeneration` is supplied, a newer already-published generation rejects the delta
   *    (stale) instead of applying onto a different base (transactional fencing).
   *  - Depth is bounded: each overlay chains to the immediately-preceding active revision; when
   *    the number of deltas since the base reaches `maxDeltasPerBase`, the delta first **flattens**
   *    into a fresh full base (see {@link flatten}), keeping every live revision ≤
   *    `maxDeltasPerBase` overlays above a full base (INV-DEPTH).
   *  - On ANY failure no overlay becomes visible; the previous published revision stays active.
   *  - The returned promise resolves only after the publish transaction commits (D12 ack rule).
   *  - A delta of zero ops is a no-op that still advances the revision/checkpoint.
   */
  async applyDelta(ref, ops, opts) {
    var _a, _b;
    for (const op of ops) {
      if (!op || typeof op !== "object") throw new SnapshotInvalidError("delta op is not an object");
      if (typeof op.key !== "string" || op.key.length === 0) {
        throw new SnapshotInvalidError("delta op key must be a non-empty string");
      }
      if (op.op !== "upsert" && op.op !== "delete") {
        throw new SnapshotInvalidError(`unknown delta op: ${String(op.op)}`);
      }
    }
    const active = await this.store.getActiveManifest(ref);
    const activeRev = active ? active.datasetRevision : null;
    if (activeRev !== opts.baseRevision) {
      throw new SyncRevisionConflictError("delta base revision is not the active revision", {
        baseRevision: opts.baseRevision,
        activeRevision: activeRev
      });
    }
    if (opts.baseGeneration !== void 0 && active && active.snapshotGeneration > opts.baseGeneration) {
      throw new StaleGenerationError("a newer generation published since delta was captured", {
        capturedGeneration: opts.baseGeneration,
        activeGeneration: active.snapshotGeneration
      });
    }
    const maxDeltas = Math.max(1, Math.floor(this.opts.maxDeltasPerBase ?? 8));
    let writeOrigin = active == null ? void 0 : active.datasetRevision;
    const priorDeltaCount = (active == null ? void 0 : active.origin) === void 0 ? 0 : active.deltaCount ?? 1;
    let deltaCount = priorDeltaCount + 1;
    let fenceBase = opts.baseRevision;
    if (active && priorDeltaCount >= maxDeltas) {
      const flat = await this.flatten(ref, active.datasetRevision, { authorization: opts.authorization });
      writeOrigin = flat.datasetRevision;
      fenceBase = flat.datasetRevision;
      deltaCount = 1;
    }
    const generation = await this.store.allocateGeneration(ref);
    const revision = generation;
    const created = Date.now();
    const changed = /* @__PURE__ */ new Map();
    let upserts = 0;
    let deletes = 0;
    const deletedKeys = [];
    for (const op of ops) {
      if (op.op === "upsert") {
        changed.set(op.key, { value: op.value, deleted: false });
        upserts += 1;
      } else {
        changed.set(op.key, { value: void 0, deleted: true });
        deletes += 1;
        deletedKeys.push(op.key);
      }
    }
    const changedKeys = [...changed.keys()].sort();
    let recordCount = (active == null ? void 0 : active.integrityMetadata.recordCount) ?? 0;
    if (writeOrigin !== void 0) {
      const priorLive = await this.store.resolveByKeys(ref, writeOrigin, changedKeys);
      for (const key of changedKeys) {
        const existed = priorLive.has(key);
        const nowLive = !changed.get(key).deleted;
        if (!existed && nowLive) recordCount += 1;
        else if (existed && !nowLive) recordCount -= 1;
      }
    } else {
      recordCount = [...changed.values()].filter((c) => !c.deleted).length;
    }
    const deltaDigest = digestDelta(writeOrigin ?? opts.baseRevision, [...changed.entries()].map(
      ([key, c]) => ({ key, deleted: c.deleted, value: c.value })
    ));
    const stagedManifest = {
      id: manifestKey(ref.datasetKey, ref.scopeIdentity, revision),
      kind: "manifest",
      datasetKey: ref.datasetKey,
      scopeIdentity: ref.scopeIdentity,
      schemaVersion: this.opts.schemaVersion,
      datasetRevision: revision,
      snapshotGeneration: generation,
      publicationStatus: "staged",
      integrityMetadata: {
        algorithm: "fnv1a32",
        recordCount,
        chunkCount: 1,
        chunkDigests: [deltaDigest],
        aggregateDigest: digestChunks([deltaDigest])
      },
      stagingId: "",
      createdAt: created,
      checkpoint: opts.checkpoint,
      etag: opts.etag,
      ...writeOrigin !== void 0 ? { origin: writeOrigin } : {},
      deltaCount,
      changedKeys
    };
    try {
      (_a = opts.authorization) == null ? void 0 : _a.assertCurrent("delta apply (pre-publish)");
      await this.publishDeltaOverlay(
        ref,
        revision,
        generation,
        stagedManifest,
        fenceBase,
        changed,
        opts.authorization
      );
      const result = {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        datasetRevision: revision,
        snapshotGeneration: generation,
        integrityMetadata: stagedManifest.integrityMetadata,
        baseRevision: opts.baseRevision,
        upserts,
        deletes,
        deletedKeys
      };
      (_b = opts.onPublished) == null ? void 0 : _b.call(opts, result);
      return result;
    } catch (e) {
      if (e instanceof SnapshotInvalidError || e instanceof SnapshotIntegrityError || e instanceof SyncRevisionConflictError || e instanceof StaleGenerationError) {
        throw e;
      }
      if (isQuotaError(e)) {
        throw new StorageQuotaError("storage quota exceeded during delta apply", e);
      }
      throw new PublicationAbortedError("delta apply failed; overlay abandoned", e);
    }
  }
  /**
   * Overlay publish transaction (ADR-015): a single `readwrite` transaction over
   * `meta`+`manifests`+`records` that
   *  - re-checks the base revision is still active (fencing) and generation CAS;
   *  - writes ONLY the changed keys (upsert value rows / tombstone rows) into the new revision;
   *  - writes the new overlay manifest (origin/deltaCount/changedKeys);
   *  - retires the base revision;
   *  - flips the active pointer + generation.
   * Request count is O(change), never O(N).
   */
  async publishDeltaOverlay(ref, revision, generation, stagedManifest, baseRevision, changed, authorization) {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS, STORE_RECORDS],
      "readwrite",
      async (s) => {
        authorization == null ? void 0 : authorization.assertCurrent("delta publish");
        const activeMeta = await s.get(
          STORE_META,
          metaActiveKey(ref.datasetKey, ref.scopeIdentity)
        );
        const activeRev = activeMeta ? activeMeta.value : 0;
        if (activeRev !== baseRevision) {
          throw new SyncRevisionConflictError("base revision changed during delta publish", {
            baseRevision,
            activeRevision: activeRev
          });
        }
        const activeManifest = activeRev ? await s.get(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, activeRev)
        ) : void 0;
        if (activeManifest && activeManifest.snapshotGeneration >= generation) {
          throw new StaleGenerationError("a newer/equal generation is already published", {
            attemptedGeneration: generation,
            activeGeneration: activeManifest.snapshotGeneration
          });
        }
        const writes = [];
        for (const [key, change] of changed) {
          writes.push(
            s.put(STORE_RECORDS, {
              id: recordKey(ref.datasetKey, ref.scopeIdentity, revision, key),
              datasetKey: ref.datasetKey,
              scopeIdentity: ref.scopeIdentity,
              datasetRevision: revision,
              optionKey: key,
              value: change.deleted ? void 0 : change.value,
              ...change.deleted ? { deleted: true } : {}
            })
          );
        }
        writes.push(
          s.put(STORE_MANIFESTS, {
            ...stagedManifest,
            publicationStatus: "published"
          })
        );
        if (activeManifest && activeManifest.datasetRevision !== revision) {
          writes.push(
            s.put(STORE_MANIFESTS, {
              ...activeManifest,
              publicationStatus: "retired",
              retiredAt: activeManifest.retiredAt ?? Date.now()
            })
          );
        }
        writes.push(
          s.put(STORE_META, {
            id: metaActiveKey(ref.datasetKey, ref.scopeIdentity),
            value: revision
          })
        );
        writes.push(
          s.put(STORE_META, {
            id: metaGenerationKey(ref.datasetKey, ref.scopeIdentity),
            value: generation
          })
        );
        await Promise.all(writes);
      }
    );
  }
  /**
   * Flatten a revision into a fresh full base (ADR-015 compaction). Resolves the overlay chain of
   * `revision` into a NEW revision namespace whose `records` rows are the fully-resolved live
   * state (tombstones dropped), with no `origin`. The new base is written under a NEW revision id
   * in bounded batches; only on completion is the active pointer advanced to the new base. A crash
   * mid-flatten leaves the old chain fully readable (the partial base is `ABANDONED`, reclaimed by
   * ADR-014). Idempotent: flattening an already-full-base revision is a no-op that returns it.
   *
   * Returns `{ datasetRevision }` of the (new or unchanged) full base.
   */
  async flatten(ref, revision, opts = {}) {
    const manifest = await this.store.getManifest(ref, revision);
    if (!manifest) {
      throw new SnapshotInvalidError("flatten target manifest not found", { revision });
    }
    if (manifest.origin === void 0) {
      return { datasetRevision: revision };
    }
    const pageSize = Math.max(1, Math.floor(opts.pageSize ?? 2e3));
    const generation = await this.store.allocateGeneration(ref);
    const newRevision = generation;
    const created = Date.now();
    const stagedManifest = {
      id: manifestKey(ref.datasetKey, ref.scopeIdentity, newRevision),
      kind: "manifest",
      datasetKey: ref.datasetKey,
      scopeIdentity: ref.scopeIdentity,
      schemaVersion: this.opts.schemaVersion,
      datasetRevision: newRevision,
      snapshotGeneration: generation,
      publicationStatus: "staged",
      integrityMetadata: {
        algorithm: "fnv1a32",
        recordCount: 0,
        chunkCount: 0,
        chunkDigests: [],
        aggregateDigest: ""
      },
      stagingId: "",
      createdAt: created
    };
    let recordCount = 0;
    const chunkDigests = [];
    try {
      let batch = [];
      const flush = async () => {
        if (batch.length === 0) return;
        const rows = batch;
        batch = [];
        const db = await this.store.getDb();
        await withTransaction(db, [STORE_RECORDS], "readwrite", async (s) => {
          const writes = rows.map(
            (r) => s.put(STORE_RECORDS, {
              id: recordKey(ref.datasetKey, ref.scopeIdentity, newRevision, r.optionKey),
              datasetKey: ref.datasetKey,
              scopeIdentity: ref.scopeIdentity,
              datasetRevision: newRevision,
              optionKey: r.optionKey,
              value: r.value
            })
          );
          await Promise.all(writes);
        });
        recordCount += rows.length;
        chunkDigests.push(digestChunk(rows.map((r) => ({ key: r.optionKey, value: r.value }))));
        await new Promise((resolve) => setTimeout(resolve, 0));
      };
      for await (const rec of this.store.streamOrdered(ref, revision, pageSize)) {
        batch.push({ optionKey: rec.optionKey, value: rec.value });
        if (batch.length >= pageSize) await flush();
      }
      await flush();
      const finalizedIntegrity = {
        algorithm: "fnv1a32",
        recordCount,
        chunkCount: chunkDigests.length,
        chunkDigests,
        aggregateDigest: digestChunks(chunkDigests)
      };
      await this.writeStagedManifest({
        ...stagedManifest,
        integrityMetadata: finalizedIntegrity
      });
      await this.publishFlattenedBase(
        ref,
        newRevision,
        generation,
        {
          ...stagedManifest,
          integrityMetadata: finalizedIntegrity
        },
        manifest.datasetRevision,
        opts.authorization
      );
      return { datasetRevision: newRevision };
    } catch (e) {
      await this.store.deleteRevisionRecords(ref, newRevision).catch(() => void 0);
      await this.deleteRetiredManifest(ref, newRevision).catch(() => void 0);
      if (e instanceof SnapshotInvalidError || e instanceof SnapshotIntegrityError || e instanceof SyncRevisionConflictError || e instanceof StaleGenerationError) {
        throw e;
      }
      if (isQuotaError(e)) {
        throw new StorageQuotaError("storage quota exceeded during flatten", e);
      }
      throw new PublicationAbortedError("flatten failed; partial base abandoned", e);
    }
  }
  /**
   * Atomically publish a flattened full base: mark it `published`, retire the previous active
   * revision, and advance the active pointer — but ONLY if the previous active revision is still
   * the one we flattened. If a concurrent delta already advanced past it, the flattened base is
   * kept as a non-active published base (it is still a valid full base and may be used as an
   * origin by a later delta) but the pointer is not moved backwards.
   */
  async publishFlattenedBase(ref, revision, generation, stagedManifest, flattenedFrom, authorization) {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS],
      "readwrite",
      async (s) => {
        authorization == null ? void 0 : authorization.assertCurrent("flatten publish");
        const activeMeta = await s.get(
          STORE_META,
          metaActiveKey(ref.datasetKey, ref.scopeIdentity)
        );
        const activeRev = activeMeta ? activeMeta.value : 0;
        const writes = [];
        if (activeRev !== flattenedFrom) {
          writes.push(
            s.put(STORE_MANIFESTS, { ...stagedManifest, publicationStatus: "published" })
          );
          await Promise.all(writes);
          return;
        }
        const activeManifest = await s.get(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, flattenedFrom)
        );
        writes.push(
          s.put(STORE_MANIFESTS, { ...stagedManifest, publicationStatus: "published" })
        );
        if (activeManifest) {
          writes.push(
            s.put(STORE_MANIFESTS, {
              ...activeManifest,
              publicationStatus: "retired",
              retiredAt: activeManifest.retiredAt ?? Date.now()
            })
          );
        }
        writes.push(
          s.put(STORE_META, {
            id: metaActiveKey(ref.datasetKey, ref.scopeIdentity),
            value: revision
          })
        );
        writes.push(
          s.put(STORE_META, {
            id: metaGenerationKey(ref.datasetKey, ref.scopeIdentity),
            value: generation
          })
        );
        await Promise.all(writes);
      }
    );
  }
  async writeStagedManifest(row) {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_MANIFESTS], "readwrite", async (s) => {
      await s.put(STORE_MANIFESTS, row);
    });
  }
  async stageRows(rows) {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_STAGING], "readwrite", async (s) => {
      const reqs = rows.map((r) => s.put(STORE_STAGING, r));
      await Promise.all(reqs);
    });
  }
  async updateStagedIntegrity(row, integrityMetadata) {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_MANIFESTS], "readwrite", async (s) => {
      const existing = await s.get(STORE_MANIFESTS, row.id);
      if (!existing) {
        throw new SnapshotInvalidError("staged manifest vanished before finalize");
      }
      await s.put(STORE_MANIFESTS, { ...existing, integrityMetadata });
    });
  }
  /**
   * (5) The single atomic publishing transaction. Everything commits together or not at all.
   */
  async publish(ref, revision, generation, stagedManifest, integrityMetadata, authorization) {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS, STORE_RECORDS, STORE_STAGING],
      "readwrite",
      async (s) => {
        authorization == null ? void 0 : authorization.assertCurrent("snapshot publish");
        const activeMeta = await s.get(
          STORE_META,
          metaActiveKey(ref.datasetKey, ref.scopeIdentity)
        );
        const activeRev = activeMeta ? activeMeta.value : 0;
        const activeManifest = activeRev ? await s.get(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, activeRev)
        ) : void 0;
        if (activeManifest && activeManifest.snapshotGeneration > generation) {
          throw new StaleGenerationError("a newer snapshot generation is already published", {
            attemptedGeneration: generation,
            activeGeneration: activeManifest.snapshotGeneration
          });
        }
        const stagedRows = await s.getAll(STORE_STAGING);
        const mine = stagedRows.filter((r) => r.stagingId === stagedManifest.stagingId);
        if (mine.length !== integrityMetadata.recordCount) {
          throw new SnapshotIntegrityError(
            `staged record count ${mine.length} != expected ${integrityMetadata.recordCount}`,
            { staged: mine.length, expected: integrityMetadata.recordCount }
          );
        }
        const writes = [];
        for (const r of mine) {
          const pub = {
            id: recordKey(ref.datasetKey, ref.scopeIdentity, revision, r.optionKey),
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            datasetRevision: revision,
            optionKey: r.optionKey,
            value: r.value
          };
          writes.push(s.put(STORE_RECORDS, pub));
        }
        const published = {
          ...stagedManifest,
          integrityMetadata,
          publicationStatus: "published"
        };
        writes.push(s.put(STORE_MANIFESTS, published));
        if (activeManifest && activeManifest.datasetRevision !== revision) {
          writes.push(
            s.put(STORE_MANIFESTS, {
              ...activeManifest,
              publicationStatus: "retired",
              retiredAt: activeManifest.retiredAt ?? Date.now()
            })
          );
        }
        writes.push(
          s.put(STORE_META, {
            id: metaActiveKey(ref.datasetKey, ref.scopeIdentity),
            value: revision
          })
        );
        writes.push(
          s.put(STORE_META, {
            id: metaGenerationKey(ref.datasetKey, ref.scopeIdentity),
            value: generation
          })
        );
        for (const r of mine) {
          writes.push(s.del(STORE_STAGING, r.id));
        }
        await Promise.all(writes);
      }
    );
  }
  /** Abandon a failed in-flight snapshot: GC staged rows, mark manifest abandoned. */
  async abandon(ref, revision, _generation, stagingId) {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_MANIFESTS, STORE_STAGING], "readwrite", async (s) => {
      const rows = await s.getAll(STORE_STAGING);
      const writes = [];
      for (const r of rows) {
        if (r.stagingId === stagingId) writes.push(s.del(STORE_STAGING, r.id));
      }
      const id = manifestKey(ref.datasetKey, ref.scopeIdentity, revision);
      const existing = await s.get(STORE_MANIFESTS, id);
      if (existing && existing.publicationStatus === "staged") {
        writes.push(s.put(STORE_MANIFESTS, { ...existing, publicationStatus: "abandoned" }));
      }
      await Promise.all(writes);
    });
  }
  /**
   * Recovery: abandon & GC any staged (never-published) manifests for a dataset. Safe to call
   * at bootstrap; idempotent. Returns the number of staged snapshots recovered.
   *
   * (ADR-014 §6) After reclaiming abandoned staging rows, also runs ONE conservative reclamation
   * pass for retired revisions (best-effort; failures are swallowed so recovery never throws for
   * an unrelated reclaim problem).
   */
  async recover(ref) {
    const db = await this.store.getDb();
    const recovered = await withTransaction(db, [STORE_MANIFESTS, STORE_STAGING], "readwrite", async (s) => {
      const all = await s.request(
        STORE_MANIFESTS,
        (store2) => store2.index("byActive").getAll()
      );
      const staged = all.filter(
        (m) => m.datasetKey === ref.datasetKey && m.scopeIdentity === ref.scopeIdentity && m.publicationStatus === "staged"
      );
      const stagingRows = await s.getAll(STORE_STAGING);
      const writes = [];
      for (const m of staged) {
        for (const r of stagingRows) {
          if (r.stagingId === m.stagingId) writes.push(s.del(STORE_STAGING, r.id));
        }
        writes.push(s.put(STORE_MANIFESTS, { ...m, publicationStatus: "abandoned" }));
      }
      await Promise.all(writes);
      return staged.length;
    });
    await this.reclaimRetired(ref).catch(() => void 0);
    return recovered;
  }
  /**
   * List every revision of `(scope, dataset)` with its derived lifecycle state (ADR-014 §6).
   * Diagnostic/observability surface; not used by readers. State is derived from the manifest's
   * `publicationStatus` plus active-pointer identity (`COMMITTED_ACTIVE` vs `RETIRED`).
   */
  async listRevisions(ref) {
    const active = await this.store.getActiveManifest(ref);
    const activeRev = active ? active.datasetRevision : null;
    const manifests = await this.store.listManifests(ref);
    return manifests.map((m) => this.describeRevision(m, activeRev));
  }
  describeRevision(m, activeRev) {
    var _a;
    let state;
    switch (m.publicationStatus) {
      case "staged":
        state = "STAGING";
        break;
      case "abandoned":
        state = "ABANDONED";
        break;
      case "retired":
        state = "RETIRED";
        break;
      case "published":
      default:
        state = activeRev === m.datasetRevision ? "COMMITTED_ACTIVE" : "RETIRED";
        break;
    }
    return {
      revision: m.datasetRevision,
      state,
      generation: m.snapshotGeneration,
      createdAt: m.createdAt,
      ...m.retiredAt !== void 0 ? { retiredAt: m.retiredAt } : {},
      ...m.origin !== void 0 ? { origin: m.origin } : {},
      ...m.deltaCount !== void 0 ? { deltaCount: m.deltaCount } : {},
      ...m.reclaiming === true ? { reclaiming: true } : {},
      recordCount: ((_a = m.integrityMetadata) == null ? void 0 : _a.recordCount) ?? 0
    };
  }
  /**
   * Run one bounded reclamation pass for `(scope, dataset)` (ADR-014 §6). Deletes `records` and
   * `nav` rows of retired revisions whose retention window has elapsed and which no live lease
   * protects, deleting in bounded key-range batches (short transactions, yielding between batches).
   *
   * Safety (ADR-014 §2): the active revision is NEVER a candidate — it is excluded by revision
   * identity against the active pointer AND re-checked inside each deletion transaction (a racing
   * publish that makes the target active aborts the remaining deletion). A live lease protects a
   * revision; `'unknown'` lease state falls back to the time-based retention floor (fail-safe).
   * Idempotent and resumable: re-running converges; already-deleted keys are no-ops.
   */
  async reclaimRetired(ref, opts = {}) {
    var _a, _b, _c, _d, _e, _f;
    const retentionMs = Math.max(0, opts.retentionMs ?? 3e4);
    const now = opts.now ?? ((_a = opts.authorize) == null ? void 0 : _a.now) ?? (() => Date.now());
    const batchSize = Math.max(1, Math.floor(opts.batchSize ?? 512));
    const authorize = opts.authorize;
    if (authorize) {
      const expectedMetaKey = metaLeaderKey(ref.datasetKey, ref.scopeIdentity);
      const datasetMismatch = authorize.datasetKey !== void 0 && authorize.datasetKey !== ref.datasetKey;
      const scopeMismatch = authorize.scopeIdentity !== void 0 && authorize.scopeIdentity !== ref.scopeIdentity;
      if (datasetMismatch || scopeMismatch || authorize.metaKey !== expectedMetaKey) {
        throw new ScopeMismatchError("ReclaimAuthorization does not match the target dataset/scope", {
          ref: { datasetKey: ref.datasetKey, scopeIdentity: ref.scopeIdentity },
          authorize: {
            datasetKey: authorize.datasetKey,
            scopeIdentity: authorize.scopeIdentity,
            metaKey: authorize.metaKey
          },
          expectedMetaKey
        });
      }
    }
    if (authorize) {
      await this.assertLeaderEpoch(ref, authorize);
    }
    if (opts.authorization && !opts.authorization.isCurrent()) {
      return {
        reclaimedRevisions: [],
        deletedRecordRows: 0,
        deletedNavRows: 0,
        deferred: 0,
        status: "access-obsolete",
        interruptedRevisions: []
      };
    }
    const reclaimedRevisions = [];
    const interruptedRevisions = [];
    let deletedRecordRows = 0;
    let deletedNavRows = 0;
    let deferred = 0;
    const finish = (status, stage) => ({
      reclaimedRevisions,
      deletedRecordRows,
      deletedNavRows,
      deferred,
      status,
      ...stage !== void 0 ? { stage } : {},
      interruptedRevisions
    });
    const abortedBefore = () => finish("cancelled", "before-mutation");
    if ((_b = opts.signal) == null ? void 0 : _b.aborted) return finish("cancelled", "after-authorization");
    const active = await this.store.getActiveManifest(ref);
    const activeRev = active ? active.datasetRevision : null;
    const manifests = await this.store.listManifests(ref);
    const protectedRevs = new Set(
      activeRev !== null ? await this.store.resolveChain(ref, activeRev) : []
    );
    if (activeRev !== null) protectedRevs.add(activeRev);
    for (const m of manifests) {
      if ((_c = opts.signal) == null ? void 0 : _c.aborted) return abortedBefore();
      const rev = m.datasetRevision;
      if (protectedRevs.has(rev)) continue;
      const isRetiredState = m.publicationStatus === "retired" || m.publicationStatus === "published";
      if (!isRetiredState) continue;
      const retiredAt = m.retiredAt ?? m.createdAt;
      const withinWindow = now() - retiredAt < retentionMs;
      const lease = opts.isLeaseLive ? opts.isLeaseLive(ref.scopeIdentity, ref.datasetKey, rev) : "unknown";
      if (withinWindow || lease === true) {
        deferred += 1;
        continue;
      }
      const guard = async (s) => {
        if (opts.authorization && !opts.authorization.isCurrent()) {
          throw new AccessObsoleteError(opts.authorization);
        }
        if (authorize) {
          const leaderRow = await s.get(STORE_META, authorize.metaKey);
          const curEpoch = leaderRow ? Number(leaderRow.value) || 0 : 0;
          if (curEpoch !== authorize.leaderEpoch) {
            throw authorize.onStale(authorize.leaderEpoch, curEpoch);
          }
        }
        const meta = await s.get(STORE_META, metaActiveKey(ref.datasetKey, ref.scopeIdentity));
        const nowActive = meta ? meta.value : 0;
        if (nowActive === rev) {
          throw new RevisionBecameActive(rev);
        }
      };
      if ((_d = opts.signal) == null ? void 0 : _d.aborted) return abortedBefore();
      if ((_e = opts.signal) == null ? void 0 : _e.aborted) return finish("cancelled", "before-mutation");
      let marked;
      try {
        marked = await this.markReclaiming(ref, rev, guard, now(), opts.signal);
      } catch (e) {
        if (e instanceof AccessObsoleteError) return finish("access-obsolete");
        if (authorize && isStaleLeadership(e, authorize)) return finish("stale-leader");
        if (isCancellation(e, opts.signal)) return finish("cancelled", "before-mutation");
        if (e instanceof RevisionBecameActive) {
          deferred += 1;
          continue;
        }
        interruptedRevisions.push(rev);
        continue;
      }
      if (!marked) {
        deferred += 1;
        continue;
      }
      try {
        const recRows = await this.store.deleteRevisionRecords(ref, rev, {
          batchSize,
          signal: opts.signal,
          guard
        });
        deletedRecordRows += recRows;
        const navRows = await this.store.deleteRevisionNav(ref, rev, {
          batchSize,
          signal: opts.signal,
          guard
        });
        deletedNavRows += navRows;
      } catch (e) {
        if (e instanceof AccessObsoleteError) {
          interruptedRevisions.push(rev);
          return finish("access-obsolete");
        }
        if (isCancellation(e, opts.signal)) {
          interruptedRevisions.push(rev);
          return finish("cancelled", "after-committed-batches");
        }
        if (authorize && isStaleLeadership(e, authorize)) {
          interruptedRevisions.push(rev);
          return finish("stale-leader");
        }
        if (e instanceof RevisionBecameActive) {
          deferred += 1;
          continue;
        }
        interruptedRevisions.push(rev);
        continue;
      }
      if ((_f = opts.signal) == null ? void 0 : _f.aborted) {
        interruptedRevisions.push(rev);
        return finish("cancelled", "before-manifest-delete");
      }
      let removed;
      try {
        removed = await this.deleteRetiredManifest(ref, rev, guard, opts.signal);
      } catch (e) {
        if (e instanceof AccessObsoleteError) {
          interruptedRevisions.push(rev);
          return finish("access-obsolete");
        }
        if (isCancellation(e, opts.signal)) {
          interruptedRevisions.push(rev);
          return finish("cancelled", "before-manifest-delete");
        }
        if (authorize && isStaleLeadership(e, authorize)) {
          interruptedRevisions.push(rev);
          return finish("stale-leader");
        }
        if (e instanceof RevisionBecameActive) {
          deferred += 1;
          continue;
        }
        interruptedRevisions.push(rev);
        continue;
      }
      if (removed) {
        reclaimedRevisions.push(rev);
      } else {
        deferred += 1;
      }
    }
    if (interruptedRevisions.length > 0) {
      return finish("interrupted");
    }
    return finish("complete");
  }
  /**
   * (B2) Mark a retired revision as `reclaiming`, atomically and only when it is still eligible.
   *
   * Runs in ONE `STORE_META`+`STORE_MANIFESTS` readwrite transaction (reusing the same `guard` that
   * enforces leader fencing (F01) and the ADR-014 active-pointer check) so the marker cannot race
   * with a publish that makes the revision active again. The marker is **additive** — no schema
   * change, no migration — and is recognised by the pinned-read paths in `IdbStore` so a partially
   * reclaimed revision is never returned as a valid complete view.
   *
   * Returns `true` if the marker was written (or already present), `false` if the manifest is gone
   * or is no longer a reclaimable retired revision (became active / published).
   */
  async markReclaiming(ref, revision, guard, startedAt, signal) {
    const db = await getDbAfterAbortCheck(this.store, ref, revision, signal);
    return withTransaction(db, [STORE_META, STORE_MANIFESTS], "readwrite", async (s) => {
      await guard(s);
      const id = manifestKey(ref.datasetKey, ref.scopeIdentity, revision);
      const existing = await s.get(STORE_MANIFESTS, id);
      if (!existing) return false;
      if (existing.publicationStatus === "published" || existing.publicationStatus === "staged") {
        return false;
      }
      if (existing.reclaiming === true) return true;
      await s.put(STORE_MANIFESTS, {
        ...existing,
        reclaiming: true,
        reclaimStartedAt: existing.reclaimStartedAt ?? startedAt
      });
      return true;
    });
  }
  /**
   * (F01) Preflight leader-epoch assertion for a leader-gated pass: throws the caller's stale error
   * if the persisted epoch differs from the authorized epoch. Public so callers/tests can probe it;
   * the load-bearing check is the in-transaction guard inside {@link reclaimRetired}.
   */
  async assertLeaderEpoch(ref, authorize) {
    const db = await this.store.getDb();
    const cur = await withTransaction(db, [STORE_META], "readonly", async (s) => {
      const row = await s.get(STORE_META, authorize.metaKey);
      return row ? Number(row.value) || 0 : 0;
    });
    if (cur !== authorize.leaderEpoch) {
      throw authorize.onStale(authorize.leaderEpoch, cur);
    }
  }
  /**
   * Delete a retired manifest, re-checking under the transaction that (a) the leader epoch is still
   * current when `guard` is supplied (F01) and (b) it is not the active revision. Returns true if
   * the manifest was deleted, false if the revision is now active (or already gone → treated as
   * reclaimed elsewhere / no-op). The whole check+delete runs in ONE `STORE_META`+`STORE_MANIFESTS`
   * transaction so a takeover or a racing publish cannot slip between the check and the delete.
   */
  async deleteRetiredManifest(ref, revision, guard, signal) {
    const db = await getDbAfterAbortCheck(this.store, ref, revision, signal);
    return withTransaction(db, [STORE_META, STORE_MANIFESTS], "readwrite", async (s) => {
      if (guard) await guard(s);
      const meta = await s.get(STORE_META, metaActiveKey(ref.datasetKey, ref.scopeIdentity));
      const activeRev = meta ? meta.value : 0;
      if (activeRev === revision) return false;
      const id = manifestKey(ref.datasetKey, ref.scopeIdentity, revision);
      const existing = await s.get(STORE_MANIFESTS, id);
      if (!existing) return true;
      if (existing.publicationStatus === "published" || existing.publicationStatus === "staged") {
        return false;
      }
      await s.del(STORE_MANIFESTS, id);
      return true;
    });
  }
}
class RevisionBecameActive extends Error {
  constructor(revision) {
    super(`revision ${revision} became active during reclamation`);
    this.revision = revision;
    this.name = "RevisionBecameActive";
  }
}
class AccessObsoleteError extends Error {
  constructor(authorization) {
    super(`access authorization is no longer current: destructive reclamation aborted`);
    this.authorization = authorization;
    this.name = "AccessObsoleteError";
  }
}
class ReclaimCancelledError extends Error {
  constructor(ref, revision) {
    super(`reclamation cancelled for revision ${revision}`);
    this.ref = ref;
    this.revision = revision;
    this.name = "ReclaimCancelledError";
  }
}
class ReclaimAbortedBeforeMutation extends ReclaimCancelledError {
}
async function getDbAfterAbortCheck(store2, ref, revision, signal) {
  const db = await store2.getDb();
  if (signal == null ? void 0 : signal.aborted) throw new ReclaimAbortedBeforeMutation(ref, revision);
  return db;
}
function isCancellation(e, signal) {
  if (e instanceof ReclaimCancelledError) return true;
  if (signal == null ? void 0 : signal.aborted) {
    return true;
  }
  return typeof e === "object" && e !== null && (e.name === "AbortError" || e.name === "SyncCancelledError");
}
function isStaleLeadership(e, authorize) {
  const probe = authorize.onStale(authorize.leaderEpoch, authorize.leaderEpoch + 1);
  return typeof e === "object" && e !== null && e.constructor === probe.constructor;
}
function isQuotaError(e) {
  return e instanceof DOMException && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED") || typeof e === "object" && e !== null && e.name === "QuotaExceededError";
}
function scanMatch(text, normalizedQuery, match) {
  if (normalizedQuery.length === 0) return true;
  const t = text;
  return match === "substring" ? t.includes(normalizedQuery) : t.startsWith(normalizedQuery);
}
function scanPage(records, normalizedQuery, match, limit, afterKey) {
  const rows = [];
  let idx = 0;
  if (afterKey !== void 0) {
    while (idx < records.length && records[idx].key <= afterKey) idx++;
  }
  let scanned = 0;
  for (; idx < records.length; idx++) {
    scanned++;
    const rec = records[idx];
    if (scanMatch(rec.searchable, normalizedQuery, match)) {
      rows.push({
        optionKey: rec.key,
        score: match === "substring" ? substringScore(rec.searchable, normalizedQuery) : rec.searchable === normalizedQuery ? 2 : 1
      });
    }
    if (rows.length >= limit) {
      const nextCursor = idx + 1 < records.length ? records[idx].key : null;
      return { rows, nextCursor, scanned };
    }
  }
  return { rows, nextCursor: null, scanned };
}
function substringScore(text, q) {
  if (q.length === 0) return 1;
  const at = text.indexOf(q);
  if (at < 0) return 0;
  return 10 + (at === 0 ? 5 : 0) + Math.max(0, 20 - at);
}
function runScanQuery(payload) {
  return scanPage(payload.records, payload.normalizedQuery, payload.match, payload.limit, payload.afterKey);
}
function buildNavProjection(records, cfg) {
  return runBuild(Array.isArray(records) ? records : Array.from(records), cfg);
}
function runBuild(records, cfg) {
  const phases = new BuildPhases(records, cfg);
  while (!phases.step(Number.MAX_SAFE_INTEGER)) {
  }
  return phases.result();
}
class BuildPhases {
  constructor(records, cfg) {
    this.phase = "filter";
    this.cursor = 0;
    this.matched = [];
    this.disabledByKey = /* @__PURE__ */ new Map();
    this.orderSourceIdx = [];
    this.headerGroups = [];
    this.headerBeforeOrdinal = [];
    this.groupStart = 0;
    this.currentGroup = null;
    this.ord = 0;
    this.row = 0;
    this.eligibleCount = 0;
    this.groupHeaderRows = [];
    this.groupKeys = [];
    this.eligibleOrdinals = [];
    this.resultData = null;
    this.orderInitialized = false;
    this.records = records;
    this.cfg = cfg;
    this.total = records.length;
    this.grouping = cfg.groupOf !== void 0;
  }
  step(sliceSize) {
    const slice = Math.max(1, Math.trunc(sliceSize)) || 1;
    const phase = this.phase;
    if (phase === "done") return true;
    if (phase === "filter") {
      const end = Math.min(this.total, this.cursor + slice);
      for (; this.cursor < end; this.cursor += 1) {
        const rec = this.records[this.cursor];
        if (this.cfg.filter && !this.cfg.filter(rec)) continue;
        this.matched.push(rec);
        if (this.cfg.isDisabled) this.disabledByKey.set(rec.key, this.cfg.isDisabled(rec));
      }
      if (this.cursor >= this.total) {
        this.phase = "order";
        this.cursor = 0;
      }
    } else if (phase === "order") {
      this.stepOrder(slice);
    } else if (phase === "assign") {
      this.stepAssign(slice);
    }
    return this.phase === "done";
  }
  progress() {
    if (this.phase === "done") return 1;
    const filterShare = this.total === 0 ? 0 : this.cursor / this.total;
    if (this.phase === "filter") return filterShare * 0.5;
    if (this.phase === "order") return 0.5 + (this.matched.length === 0 ? 0 : 0.25);
    const n = this.matched.length;
    return 0.75 + (n === 0 ? 0.25 : this.ord / n * 0.25);
  }
  result() {
    if (!this.resultData) throw new Error("build not complete");
    return this.resultData;
  }
  // --- order phase -----------------------------------------------------------
  stepOrder(_slice) {
    const selectedFirst = this.cfg.selectedFirst;
    if (!this.grouping) {
      if (!this.orderInitialized) {
        const sel = [];
        const rest = [];
        for (let i = 0; i < this.matched.length; i += 1) {
          if (selectedFirst && selectedFirst.has(this.matched[i].key)) sel.push(i);
          else rest.push(i);
        }
        this.orderSourceIdx.push(...sel, ...rest);
        this.orderInitialized = true;
        this.beginAssign();
      }
      return;
    }
    const groupOf = this.cfg.groupOf;
    for (; this.cursor < this.matched.length; this.cursor += 1) {
      const g = groupOf(this.matched[this.cursor]);
      if (this.currentGroup === null) {
        this.currentGroup = g;
        this.groupStart = this.cursor;
      } else if (g !== this.currentGroup) {
        this.flushGroup(this.cursor, this.currentGroup);
        this.currentGroup = g;
        this.groupStart = this.cursor;
      }
    }
    if (this.currentGroup !== null) this.flushGroup(this.matched.length, this.currentGroup);
    this.beginAssign();
  }
  flushGroup(end, groupKey) {
    this.headerBeforeOrdinal.push(this.orderSourceIdx.length);
    this.headerGroups.push(groupKey);
    const selectedFirst = this.cfg.selectedFirst;
    const sel = [];
    const rest = [];
    for (let i = this.groupStart; i < end; i += 1) {
      if (selectedFirst && selectedFirst.has(this.matched[i].key)) sel.push(i);
      else rest.push(i);
    }
    this.orderSourceIdx.push(...sel, ...rest);
  }
  // --- assign phase ----------------------------------------------------------
  beginAssign() {
    const totalOptions = this.matched.length;
    this.order = new Uint32Array(totalOptions);
    this.keysByOrdinal = new Array(totalOptions);
    this.eligibility = new Uint8Array(totalOptions);
    this.visualRowByOrdinal = new Uint32Array(totalOptions);
    this.headersByBefore = /* @__PURE__ */ new Map();
    if (this.grouping) {
      for (let h = 0; h < this.headerBeforeOrdinal.length; h += 1) {
        this.headersByBefore.set(this.headerBeforeOrdinal[h], h);
      }
    }
    this.ord = 0;
    this.row = 0;
    this.phase = "assign";
    if (totalOptions === 0) this.finishAssign();
  }
  stepAssign(slice) {
    const totalOptions = this.matched.length;
    const end = Math.min(totalOptions, this.ord + Math.max(1, slice));
    for (; this.ord < end; this.ord += 1) {
      const o = this.ord;
      const hIdx = this.grouping ? this.headersByBefore.get(o) : void 0;
      if (hIdx !== void 0) {
        this.groupHeaderRows.push(this.row);
        this.groupKeys.push(this.headerGroups[hIdx]);
        this.row += 1;
      }
      const srcIdx = this.orderSourceIdx[o];
      this.order[o] = srcIdx;
      this.keysByOrdinal[o] = this.matched[srcIdx].key;
      const disabled = this.disabledByKey.get(this.matched[srcIdx].key) === true;
      this.eligibility[o] = disabled ? 0 : 1;
      if (!disabled) {
        this.eligibleCount += 1;
        this.eligibleOrdinals.push(o);
      }
      this.visualRowByOrdinal[o] = this.row;
      this.row += 1;
    }
    if (this.ord >= totalOptions) this.finishAssign();
  }
  finishAssign() {
    this.resultData = {
      v: 1,
      revision: this.cfg.revision,
      fingerprint: this.cfg.fingerprint,
      totalOptions: this.matched.length,
      totalRows: this.row,
      eligibleOptions: this.eligibleCount,
      groupCount: this.groupKeys.length,
      order: this.order ?? new Uint32Array(0),
      keysByOrdinal: this.keysByOrdinal ?? [],
      eligibility: this.eligibility ?? new Uint8Array(0),
      eligibleOrdinals: Uint32Array.from(this.eligibleOrdinals),
      visualRowByOrdinal: this.visualRowByOrdinal ?? new Uint32Array(0),
      groupHeaderRows: Uint32Array.from(this.groupHeaderRows),
      groupKeys: this.groupKeys
    };
    this.phase = "done";
  }
}
function pick(rec, path) {
  let cur = rec.value;
  for (const seg of path.split(".")) {
    if (cur && typeof cur === "object" && seg in cur) {
      cur = cur[seg];
    } else {
      return void 0;
    }
  }
  return cur;
}
function deserializeConfig(req) {
  const { predicates } = req;
  const cfg = {
    query: req.query,
    fingerprint: req.fingerprint,
    revision: req.revision,
    selectedFirst: new Set(req.selectedFirst)
  };
  const withPredicates = {
    ...cfg,
    groupOf: predicates.group && predicates.group.kind === "field" ? (rec) => String(pick(rec, predicates.group.path) ?? "") : void 0,
    isDisabled: predicates.disabled && predicates.disabled.kind === "fieldEquals" ? (rec) => pick(rec, predicates.disabled.path) === predicates.disabled.value : void 0,
    filter: predicates.filter && predicates.filter.kind === "contains" ? (rec) => String(pick(rec, predicates.filter.path) ?? "").toLowerCase().includes(predicates.filter.needle.toLowerCase()) : void 0
  };
  return withPredicates;
}
function runBuildNavProjectionRequest(request) {
  return buildNavProjection(request.records, deserializeConfig(request.config));
}
let store = null;
let installer = null;
function ensureStore(init) {
  if (!store) {
    store = new IdbStore({ databaseName: init.databaseName, schemaVersion: init.schemaVersion });
  }
  if (!installer) {
    installer = new SnapshotInstaller(store, { schemaVersion: init.schemaVersion });
  }
  return { store, installer };
}
const scope = self;
function reply(msg) {
  scope.postMessage(msg);
}
scope.onmessage = (ev) => {
  const req = ev.data;
  void handle(req).catch((e) => {
    const err = e instanceof DataHubError ? { code: e.code, message: e.message } : { code: "WORKER_FAILED", message: e instanceof Error ? e.message : String(e) };
    reply({ id: req.id, ok: false, error: err });
  });
};
async function handle(req) {
  const init = req.init ?? { databaseName: "smilodon-data-hub", schemaVersion: CURRENT_SCHEMA_VERSION };
  const { store: s, installer: inst } = ensureStore(init);
  switch (req.type) {
    case "ping":
      reply({ id: req.id, ok: true, result: "pong" });
      return;
    case "getActiveManifest": {
      const ref = req.payload;
      const active = await s.getActiveManifest(ref);
      reply({ id: req.id, ok: true, result: active });
      return;
    }
    case "resolveByKeys": {
      const p = req.payload;
      const map = await s.resolveByKeys(p.ref, p.revision, p.keys);
      reply({ id: req.id, ok: true, result: Array.from(map.entries()) });
      return;
    }
    case "recover": {
      const ref = req.payload;
      const n = await inst.recover(ref);
      reply({ id: req.id, ok: true, result: n });
      return;
    }
    case "installSnapshot": {
      const p = req.payload;
      const result = await inst.install(p.ref, p.chunks);
      reply({ id: req.id, ok: true, result });
      return;
    }
    case "scanQuery": {
      const scanReq = req.payload;
      const result = runScanQuery(scanReq.payload);
      reply({ id: req.id, ok: true, result });
      return;
    }
    case "buildNavProjection": {
      const buildReq = req.payload;
      const projection = runBuildNavProjectionRequest(buildReq);
      reply({ id: req.id, ok: true, result: projection });
      return;
    }
    default:
      reply({
        id: req.id,
        ok: false,
        error: { code: "WORKER_FAILED", message: `unknown request type ${String(req.type)}` }
      });
  }
}
//# sourceMappingURL=worker.mjs.map
