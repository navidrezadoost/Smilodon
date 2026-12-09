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
class ConfigError extends DataHubError {
  constructor(message, details) {
    super("CONFIG_INVALID", message, { details });
    this.name = "ConfigError";
  }
}
class EnvironmentError extends DataHubError {
  constructor(message) {
    super("ENVIRONMENT_UNSUPPORTED", message);
    this.name = "EnvironmentError";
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
class TransportError extends DataHubError {
  constructor(message, options = {}) {
    super("TRANSPORT_FAILED", message, options);
    this.name = "TransportError";
  }
}
class TransportAbortedError extends DataHubError {
  constructor(message = "transport request aborted") {
    super("TRANSPORT_ABORTED", message);
    this.name = "TransportAbortedError";
  }
}
class BackpressureError extends DataHubError {
  constructor(message, details) {
    super("BACKPRESSURE_EXCEEDED", message, { details });
    this.name = "BackpressureError";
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
class WorkerError extends DataHubError {
  constructor(message, cause) {
    super("WORKER_FAILED", message, { cause });
    this.name = "WorkerError";
  }
}
class RecordNotFoundError extends DataHubError {
  constructor(message, details) {
    super("RECORD_NOT_FOUND", message, { details });
    this.name = "RecordNotFoundError";
  }
}
class SyncProtocolError extends DataHubError {
  constructor(message, details) {
    super("SYNC_PROTOCOL", message, { details });
    this.name = "SyncProtocolError";
  }
}
class SyncRevisionConflictError extends DataHubError {
  constructor(message, details) {
    super("SYNC_REVISION_CONFLICT", message, { details });
    this.name = "SyncRevisionConflictError";
  }
}
class SyncCheckpointInvalidError extends DataHubError {
  constructor(message, details) {
    super("SYNC_CHECKPOINT_INVALID", message, { details });
    this.name = "SyncCheckpointInvalidError";
  }
}
class SyncGapError extends DataHubError {
  constructor(message, details) {
    super("SYNC_GAP", message, { details });
    this.name = "SyncGapError";
  }
}
class SyncCancelledError extends DataHubError {
  constructor(message = "synchronization cancelled") {
    super("SYNC_CANCELLED", message);
    this.name = "SyncCancelledError";
  }
}
class SyncAccessBlockedError extends DataHubError {
  constructor(message, details) {
    super("SYNC_ACCESS_BLOCKED", message, { details });
    this.name = "SyncAccessBlockedError";
  }
}
class SyncNetworkError extends DataHubError {
  constructor(message, options = {}) {
    super("SYNC_NETWORK", message, options);
    this.name = "SyncNetworkError";
  }
}
class SyncBackoffExhaustedError extends DataHubError {
  constructor(message, details) {
    super("SYNC_BACKOFF_EXHAUSTED", message, { details });
    this.name = "SyncBackoffExhaustedError";
  }
}
class SyncDisposedError extends DataHubError {
  constructor(message = "sync coordinator disposed") {
    super("SYNC_DISPOSED", message);
    this.name = "SyncDisposedError";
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
function navKey(datasetKey, scopeIdentity, revision, queryFingerprint) {
  return `${scopeIdentity}${SEP}${datasetKey}${SEP}${String(revision).padStart(16, "0")}${SEP}${queryFingerprint}`;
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
  const store = (name) => tx.objectStore(name);
  return {
    tx,
    request: (name, op) => issue(op(store(name))),
    get: (name, key) => issue(store(name).get(key)),
    put: (name, value) => issue(store(name).put(value)),
    del: (name, key) => issue(store(name).delete(key)),
    getAll: (name) => issue(store(name).getAll()),
    count: (name, query) => issue(store(name).count(query)),
    page: (name, range, limit) => new Promise((resolve, reject) => {
      const out = [];
      if (limit <= 0) {
        resolve(out);
        return;
      }
      const req = store(name).openCursor(range, "next");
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
const DEFAULT_CONFIG = {
  databaseName: "smilodon-data-hub",
  // The default schema version MUST equal CURRENT_SCHEMA_VERSION so a fresh install creates every
  // object store (including the additive `nav` store added in v2). Opening an existing older DB at
  // this version triggers an additive `upgradeneeded` (nav store created; no existing store/data
  // altered). A lower default would stamp fresh DBs at an older version and leave a v1 DB without
  // `nav`, breaking the sparse viewport on later open.
  schemaVersion: CURRENT_SCHEMA_VERSION,
  accessMode: "locked",
  maxChunkBytes: 8 * 1024 * 1024,
  // 8 MiB
  maxInFlightBytes: 16 * 1024 * 1024,
  // 16 MiB
  maxQueuedChunks: 64,
  downloadConcurrency: 4,
  eagerAcquire: false,
  offlinePolicy: "strict-online",
  maxStalenessMs: 5 * 60 * 1e3
};
function requireString$1(v, name) {
  if (typeof v !== "string" || v.length === 0) {
    throw new ConfigError(`config.${name} must be a non-empty string`, { field: name });
  }
  return v;
}
function requirePositiveInt(v, name) {
  if (typeof v !== "number" || !Number.isInteger(v) || v <= 0) {
    throw new ConfigError(`config.${name} must be a positive integer`, { field: name });
  }
  return v;
}
function requireNonNegativeInt(v, name) {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
    throw new ConfigError(`config.${name} must be a non-negative integer`, { field: name });
  }
  return v;
}
function resolveConfig(partial = {}) {
  if (partial === null || typeof partial !== "object") {
    throw new ConfigError("config must be an object");
  }
  const merged = { ...DEFAULT_CONFIG, ...partial };
  requireString$1(merged.databaseName, "databaseName");
  requirePositiveInt(merged.schemaVersion, "schemaVersion");
  if (merged.accessMode !== "locked" && merged.accessMode !== "unlocked") {
    throw new ConfigError("config.accessMode must be 'locked' or 'unlocked'", {
      field: "accessMode"
    });
  }
  requirePositiveInt(merged.maxChunkBytes, "maxChunkBytes");
  requirePositiveInt(merged.maxInFlightBytes, "maxInFlightBytes");
  requirePositiveInt(merged.maxQueuedChunks, "maxQueuedChunks");
  requirePositiveInt(merged.downloadConcurrency, "downloadConcurrency");
  if (typeof merged.eagerAcquire !== "boolean") {
    throw new ConfigError("config.eagerAcquire must be a boolean", { field: "eagerAcquire" });
  }
  if (merged.offlinePolicy !== "strict-online" && merged.offlinePolicy !== "bounded-offline") {
    throw new ConfigError("config.offlinePolicy must be 'strict-online' or 'bounded-offline'", {
      field: "offlinePolicy"
    });
  }
  requireNonNegativeInt(merged.maxStalenessMs, "maxStalenessMs");
  return Object.freeze(merged);
}
function detectCapabilities(scope = globalThis) {
  const g = scope;
  const idb = g["indexedDB"];
  const hasIdb = typeof idb === "object" && idb !== null && typeof idb.open === "function";
  const hasWorker = typeof g["Worker"] === "function" || typeof g["SharedWorker"] === "function";
  const hasSubtle = typeof g["crypto"] === "object" && g["crypto"] !== null && typeof g["crypto"].subtle === "object";
  const hasStructuredClone = typeof g["structuredClone"] === "function";
  const isBrowser = typeof g["window"] === "object" && g["window"] !== null && g["window"] === scope;
  return {
    indexedDB: hasIdb,
    idbTransactions: hasIdb,
    webWorker: hasWorker,
    moduleWorker: hasWorker,
    // module workers are assumed available wherever Worker is
    subtleCrypto: hasSubtle,
    structuredClone: hasStructuredClone,
    isBrowser
  };
}
function canPersist(caps) {
  return caps.indexedDB && caps.idbTransactions;
}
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
        (store) => store.index("byActive").getAll()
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
  constructor(store, opts) {
    this.store = store;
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
        (store) => store.index("byActive").getAll()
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
async function getDbAfterAbortCheck(store, ref, revision, signal) {
  const db = await store.getDb();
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
class AccessGate {
  constructor(opts = {}) {
    this.opts = opts;
    this.state = "locked";
    this.grant = null;
    this.revoked = false;
    this.now = opts.now ?? (() => Date.now());
  }
  /** Current state. */
  currentState() {
    return this.state;
  }
  /** The active grant (if unlocked). */
  currentGrant() {
    return this.grant;
  }
  /**
   * Unlock for a scope at an authorization epoch. Rejects if the gate has been revoked
   * (fail closed) or if the epoch is not strictly greater than the last accepted epoch.
   */
  unlock(scopeIdentity, epoch) {
    if (this.revoked) {
      throw new RevokedError("access gate is revoked; cannot unlock until re-armed");
    }
    if (typeof scopeIdentity !== "string" || scopeIdentity.length === 0) {
      throw new AccessDeniedError("scopeIdentity is required to unlock");
    }
    if (!Number.isInteger(epoch) || epoch < 1) {
      throw new AccessDeniedError("epoch must be a positive integer");
    }
    if (this.grant && epoch <= this.grant.epoch) {
      throw new AccessDeniedError("stale authorization epoch rejected", {
        providedEpoch: epoch,
        lastEpoch: this.grant.epoch
      });
    }
    this.grant = { scopeIdentity, epoch, issuedAt: this.now() };
    this.state = "unlocked";
  }
  /**
   * Re-arm after a revocation with a fresh grant. Requires a strictly greater epoch.
   */
  rearm(scopeIdentity, epoch) {
    if (this.grant && epoch <= this.grant.epoch) {
      throw new AccessDeniedError("rearm requires a strictly greater epoch", {
        providedEpoch: epoch,
        lastEpoch: this.grant.epoch
      });
    }
    this.grant = { scopeIdentity, epoch, issuedAt: this.now() };
    this.revoked = false;
    this.state = "unlocked";
  }
  /** Lock (relinquish access) without revoking; preserves last epoch for replay protection. */
  lock() {
    if (this.grant) {
      this.state = this.revoked ? "revoked" : "locked";
    } else {
      this.state = "locked";
    }
  }
  /** revoke: all access fails closed until re-armed. */
  revoke() {
    this.revoked = true;
    this.state = "revoked";
    this.grant = null;
  }
  /**
   * Guard: assert that a data access for `scopeIdentity` is currently permitted.
   * Throws AccessDeniedError / RevokedError / ScopeMismatchError on failure.
   *
   * Call this at the TOP of every public read/write entry point, before touching storage.
   */
  assertAccess(scopeIdentity) {
    if (this.revoked || this.state === "revoked") {
      throw new RevokedError("access denied: authorization revoked");
    }
    if (this.state !== "unlocked" || !this.grant) {
      throw new AccessDeniedError("access denied: gate is locked");
    }
    if (scopeIdentity !== this.grant.scopeIdentity) {
      throw new ScopeMismatchError("access denied: scope does not match unlocked scope", {
        requested: scopeIdentity,
        unlocked: this.grant.scopeIdentity
      });
    }
    const maxAge = this.opts.maxGrantAgeMs;
    if (maxAge !== void 0 && maxAge > 0) {
      if (this.now() - this.grant.issuedAt > maxAge) {
        throw new AccessDeniedError("access denied: grant has expired; re-authorize");
      }
    }
    return this.grant;
  }
  /** True if access for the scope is currently permitted (non-throwing convenience). */
  allows(scopeIdentity) {
    try {
      this.assertAccess(scopeIdentity);
      return true;
    } catch {
      return false;
    }
  }
}
function captureAuthorization(gate, scopeIdentity) {
  const grant = gate.currentGrant();
  const snapshot = {
    scopeIdentity,
    epoch: grant && grant.scopeIdentity === scopeIdentity ? grant.epoch : 0
  };
  const isCurrent = () => {
    const current = gate.currentGrant();
    return current !== null && current.scopeIdentity === snapshot.scopeIdentity && current.epoch === snapshot.epoch && gate.allows(snapshot.scopeIdentity);
  };
  return {
    snapshot,
    isCurrent,
    currentState() {
      return gate.currentState();
    },
    assertCurrent(phase) {
      var _a;
      if (isCurrent()) return;
      if (gate.currentState() === "revoked") {
        throw new RevokedError(`authorization revoked: ${phase} rejected`);
      }
      throw new AccessDeniedError(`authorization is no longer current: ${phase} rejected`, {
        phase,
        capturedScope: snapshot.scopeIdentity,
        capturedEpoch: snapshot.epoch,
        currentState: gate.currentState(),
        currentEpoch: ((_a = gate.currentGrant()) == null ? void 0 : _a.epoch) ?? null
      });
    }
  };
}
function projectionId(ref, revision, fingerprint) {
  return navKey(ref.datasetKey, ref.scopeIdentity, revision, fingerprint);
}
function toRecord(id, p) {
  return { ...p, id };
}
async function readNavProjection(db, ref, revision, fingerprint) {
  const id = projectionId(ref, revision, fingerprint);
  return withTransaction(db, [STORE_NAV], "readonly", async (s) => {
    const rec = await s.get(STORE_NAV, id);
    return rec ?? null;
  });
}
async function writeNavProjection(db, rec) {
  await withTransaction(db, [STORE_NAV], "readwrite", async (s) => {
    await s.put(STORE_NAV, rec);
  });
}
async function writeNavProjectionIfLive(store, ref, revision, rec) {
  const db = await store.getDb();
  return withTransaction(
    db,
    [STORE_MANIFESTS, STORE_RECORDS, STORE_META, STORE_NAV],
    "readwrite",
    async (s) => {
      const verdict = await classifyNavWrite(store, s, ref, revision);
      if (verdict === "unavailable") return false;
      await s.put(STORE_NAV, rec);
      return true;
    }
  );
}
async function classifyNavWrite(store, s, ref, revision) {
  try {
    await store.assertRevisionReadableInTx(s, ref, revision);
  } catch (e) {
    if (e instanceof RevisionUnavailableError) return "unavailable";
    throw e;
  }
  const meta = await s.get(
    STORE_META,
    metaActiveKey(ref.datasetKey, ref.scopeIdentity)
  );
  if (meta && meta.value === revision) return "active";
  return "live";
}
async function gcNavProjections(db, ref, keepRevision) {
  const prefix = navKeyPrefix(ref.datasetKey, ref.scopeIdentity);
  return withTransaction(db, [STORE_NAV], "readwrite", async (s) => {
    const range = IDBKeyRange.bound(prefix, prefix + "￿");
    const entries = await s.page(STORE_NAV, range, Number.MAX_SAFE_INTEGER);
    const doomed = entries.filter((e) => e.value.revision !== keepRevision);
    if (doomed.length === 0) return 0;
    await Promise.all(doomed.map((e) => s.del(STORE_NAV, e.key)));
    return doomed.length;
  });
}
class ScopedHub {
  constructor(gate, store, installer) {
    this.gate = gate;
    this.store = store;
    this.installer = installer;
  }
  /** Assert access for a ref's scope (throws if locked/revoked/mismatched). */
  guard(ref) {
    this.gate.assertAccess(ref.scopeIdentity);
  }
  /**
   * (DH-GA-SEC-01) Capture the authorization lifecycle an async operation begins under, so the
   * operation can be rejected at its durable publication / destructive-mutation boundary if that
   * grant is replaced/revoked while it runs (the entry guard alone is a TOCTOU). MUST be called
   * AFTER {@link guard} so an operation never begins under a grant it did not pass the entry check
   * for. Returns undefined only when there is no active grant (which `guard` would already reject).
   */
  capture(ref) {
    return captureAuthorization(this.gate, ref.scopeIdentity);
  }
  /** Read the active published manifest (gated). */
  async getActiveManifest(ref) {
    this.guard(ref);
    return this.store.getActiveManifest(ref);
  }
  /** Resolve selected records by key for a pinned revision (gated). */
  async resolveByKeys(ref, revision, keys) {
    this.guard(ref);
    return this.store.resolveByKeys(ref, revision, keys);
  }
  /** Count records (gated). */
  async countRecords(ref, revision) {
    this.guard(ref);
    return this.store.countRecords(ref, revision);
  }
  /**
   * Read an ordered page of records for cursor pagination / prefix search (gated, P03).
   * `prefix` must already be normalized by the caller (see normalize.ts).
   */
  async readPage(ref, revision, opts) {
    this.guard(ref);
    const authorization = this.capture(ref);
    return this.store.readPage(ref, revision, { ...opts, authorization });
  }
  /**
   * Ordered page read that also surfaces per-call work telemetry (gated). `onStats` receives the
   * `PageScanStats` for each underlying read; `scanBudget` caps raw rows examined. Returns the same
   * `{ records, nextCursor }` as {@link readPage}.
   */
  async readPageWithStats(ref, revision, opts) {
    this.guard(ref);
    const authorization = this.capture(ref);
    return this.store.readPage(ref, revision, { ...opts, authorization });
  }
  /**
   * Install/publish a snapshot (gated). (DH-GA-SEC-01) The authorization is captured at entry and
   * re-validated INSIDE the atomic publish transaction: a revoke/lock/epoch-change during download
   * or staging aborts the publish (staged rows abandoned, previous revision stays active) rather
   * than publishing a superseded operation's data.
   */
  async installSnapshot(ref, chunks) {
    this.guard(ref);
    const authorization = this.capture(ref);
    return this.installer.install(ref, chunks, { authorization });
  }
  /** Recover staged snapshots after a crash (gated). */
  async recover(ref) {
    this.guard(ref);
    return this.installer.recover(ref);
  }
  // ---- revision lifecycle / GC (ADR-014 §6, additive, gated) ----------------
  /**
   * Run one bounded reclamation pass for `(scope, dataset)` (gated). Idempotent; safe to call at
   * bootstrap and after each publish. Never deletes the active revision; honors the time-based
   * retention floor and an optional cross-tab lease probe (P06-S1).
   */
  async reclaimRetired(ref, opts = {}) {
    this.guard(ref);
    const authorization = opts.authorization ?? this.capture(ref);
    return this.installer.reclaimRetired(ref, { ...opts, authorization });
  }
  /** List every revision of `(scope, dataset)` with its derived lifecycle state (gated, diagnostic). */
  async listRevisions(ref) {
    this.guard(ref);
    return this.installer.listRevisions(ref);
  }
  // ---- navigation projection (P04-S2, additive, gated) ----------------------
  /** Stream all records of a pinned revision in key order (gated). */
  async *streamOrdered(ref, revision, pageSize) {
    this.guard(ref);
    const authorization = this.capture(ref);
    yield* this.store.streamOrdered(ref, revision, pageSize, authorization);
  }
  /** Read a persisted navigation projection (gated). */
  async readNavProjection(ref, revision, fingerprint) {
    this.guard(ref);
    const db = await this.store.getDb();
    return readNavProjection(db, ref, revision, fingerprint);
  }
  /**
   * Persist a navigation projection (gated). B3: guarded — the projection is only written while its
   * pinned revision is still LIVE (active, or a readable retired revision). A late/obsolete build
   * for a superseded-and-reclaimed revision is skipped (returns `false`) rather than persisting dead
   * data, and cannot race a `gcNavProjections` sweep. Returns `true` when written.
   */
  async writeNavProjection(ref, revision, fingerprint, data) {
    this.guard(ref);
    return writeNavProjectionIfLive(
      this.store,
      ref,
      revision,
      toRecord(projectionId(ref, revision, fingerprint), data)
    );
  }
  /**
   * Persist a navigation projection WITHOUT the B3 liveness guard (gated). Exposed for internal
   * maintenance / migration only; production callers should use {@link writeNavProjection}.
   */
  async writeNavProjectionUnchecked(ref, revision, fingerprint, data) {
    this.guard(ref);
    const db = await this.store.getDb();
    await writeNavProjection(db, toRecord(projectionId(ref, revision, fingerprint), data));
  }
  /** GC stale-revision projections for (dataset, scope) (gated). Returns count deleted. */
  async gcNavProjections(ref, keepRevision) {
    this.guard(ref);
    const db = await this.store.getDb();
    return gcNavProjections(db, ref, keepRevision);
  }
}
class ByteBudget {
  constructor(capacity) {
    this.capacity = capacity;
    this.inUse = 0;
    this.waiters = [];
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new TransportError("ByteBudget capacity must be a positive integer");
    }
  }
  get used() {
    return this.inUse;
  }
  get available() {
    return Math.max(0, this.capacity - this.inUse);
  }
  /** Acquire `n` bytes, waiting (backpressure) until available, or throwing if it can never fit. */
  async acquire(n, signal) {
    if (n > this.capacity) {
      throw new TransportError(`chunk of ${n} bytes exceeds in-flight capacity ${this.capacity}`);
    }
    while (this.inUse + n > this.capacity) {
      await this.waitForSpace(signal);
    }
    this.inUse += n;
  }
  /** Release `n` bytes and wake waiters. */
  release(n) {
    this.inUse = Math.max(0, this.inUse - n);
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w();
  }
  waitForSpace(signal) {
    return new Promise((resolve, reject) => {
      if (signal == null ? void 0 : signal.aborted) {
        reject(new TransportAbortedError());
        return;
      }
      const onAbort = () => {
        reject(new TransportAbortedError());
      };
      signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
      this.waiters.push(() => {
        signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
        resolve();
      });
    });
  }
}
class BoundedQueue {
  constructor(capacity) {
    this.capacity = capacity;
    this.items = [];
    this.pushWaiters = [];
    this.shiftWaiters = [];
    this.closed = false;
    this.cancelled = null;
    this.rejectWaiters = [];
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new BackpressureError("BoundedQueue capacity must be a positive integer");
    }
  }
  get size() {
    return this.items.length;
  }
  get isFull() {
    return this.items.length >= this.capacity;
  }
  get isClosed() {
    return this.closed;
  }
  /** Push an item, awaiting backpressure when full. Rejects if cancelled. */
  async push(item) {
    this.throwIfCancelled();
    if (this.closed) throw new BackpressureError("cannot push to a closed queue");
    while (this.items.length >= this.capacity) {
      await this.waitForSpace();
      this.throwIfCancelled();
    }
    this.items.push(item);
    const w = this.shiftWaiters.shift();
    if (w) w(this.items.length ? this.items.shift() : null);
  }
  /** Shift the next item; resolves null after close when drained. Rejects if cancelled. */
  async shift() {
    this.throwIfCancelled();
    if (this.items.length > 0) {
      const item = this.items.shift();
      const w = this.pushWaiters.shift();
      if (w) w();
      return item;
    }
    if (this.closed) return null;
    return new Promise((resolve, reject) => {
      this.shiftWaiters.push(resolve);
      this.rejectWaiters.push(reject);
    });
  }
  /** Close: no more pushes; consumers drain then get null. */
  close() {
    this.closed = true;
    for (const w of this.shiftWaiters.splice(0)) w(this.items.length ? this.items.shift() : null);
    for (const w of this.pushWaiters.splice(0)) w();
  }
  /** Cancel: reject all pending operations and future ones with an aborted error. */
  cancel(reason) {
    if (this.cancelled) return;
    this.cancelled = reason instanceof Error ? reason : new TransportAbortedError();
    for (const r of this.rejectWaiters.splice(0)) r(this.cancelled);
    for (const w of this.pushWaiters.splice(0)) w();
  }
  throwIfCancelled() {
    if (this.cancelled) throw this.cancelled;
  }
  waitForSpace() {
    return new Promise((resolve, reject) => {
      this.pushWaiters.push(resolve);
      this.rejectWaiters.push(reject);
    });
  }
}
function defaultSizeOf(chunk) {
  try {
    return JSON.stringify(chunk).length;
  } catch {
    return 1;
  }
}
class StreamDownloader {
  constructor(source, opts) {
    this.source = source;
    this.opts = opts;
  }
  /**
   * Stream chunks as an async iterable. Cancellation via `signal` aborts in-flight + queued
   * chunks and rejects the consumer with {@link TransportAbortedError}.
   */
  async *download(signal) {
    const queue = new BoundedQueue(this.opts.maxQueuedChunks);
    const budget = new ByteBudget(this.opts.maxInFlightBytes);
    const sizeOf = this.opts.sizeOf ?? defaultSizeOf;
    let producerError = null;
    const onAbort = () => queue.cancel(new TransportAbortedError());
    signal == null ? void 0 : signal.addEventListener("abort", onAbort, { once: true });
    const producer = (async () => {
      try {
        for (; ; ) {
          if (signal == null ? void 0 : signal.aborted) throw new TransportAbortedError();
          const chunk = await this.source.next(signal);
          if (chunk === null) break;
          const bytes = sizeOf(chunk);
          await budget.acquire(bytes, signal);
          chunk.__bytes = bytes;
          await queue.push(chunk);
        }
        queue.close();
      } catch (e) {
        producerError = e;
        queue.cancel(e);
      }
    })();
    try {
      for (; ; ) {
        const chunk = await queue.shift();
        if (chunk === null) break;
        const bytes = chunk.__bytes ?? sizeOf(chunk);
        budget.release(bytes);
        yield chunk;
      }
      await producer;
      if (producerError) throw producerError;
    } finally {
      signal == null ? void 0 : signal.removeEventListener("abort", onAbort);
      await producer.catch(() => void 0);
    }
  }
}
function createHttpChunkSource(opts) {
  let index = 0;
  return {
    async next(signal) {
      if (index >= opts.totalChunks) return null;
      const url = `${opts.baseUrl}?chunk=${index}`;
      const res = await opts.host.request({ url, method: "GET", signal });
      if (!res.ok) {
        throw new TransportError(`chunk ${index} fetch failed with status ${res.status}`, {
          details: { status: res.status, index }
        });
      }
      const body = res.body;
      if (!body || typeof body !== "object" || !Array.isArray(body["records"])) {
        throw new TransportError(`chunk ${index} response malformed`, { details: { index } });
      }
      index += 1;
      return { index: body.index ?? index - 1, records: body.records };
    }
  };
}
class WorkerBridge {
  constructor(opts) {
    this.opts = opts;
    this.nextId = 1;
    this.pending = /* @__PURE__ */ new Map();
    this.disposed = false;
    const Ctor = opts.WorkerCtor ?? globalThis.Worker;
    if (!Ctor) {
      throw new WorkerError("Worker is not available in this environment");
    }
    this.worker = new Ctor(opts.workerUrl, { type: "module" });
    this.worker.onmessage = (ev) => this.onMessage(ev);
    this.worker.onerror = (ev) => this.onError(ev);
  }
  onMessage(ev) {
    const msg = ev.data;
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (msg.ok) {
      p.resolve(msg.result);
    } else {
      p.reject(new WorkerError(msg.error.message));
    }
  }
  onError(ev) {
    const err = new WorkerError(ev.message ?? "worker error");
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }
  call(type, payload) {
    if (this.disposed) return Promise.reject(new WorkerError("bridge disposed"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const req = {
        id,
        type,
        payload,
        init: { databaseName: this.opts.databaseName, schemaVersion: this.opts.schemaVersion }
      };
      try {
        this.worker.postMessage(req);
      } catch (e) {
        this.pending.delete(id);
        reject(new WorkerError("postMessage failed", e));
      }
    });
  }
  ping() {
    return this.call("ping", null);
  }
  getActiveManifest(ref) {
    return this.call("getActiveManifest", ref);
  }
  async resolveByKeys(ref, revision, keys) {
    const pairs = await this.call("resolveByKeys", { ref, revision, keys });
    return new Map(pairs);
  }
  recover(ref) {
    return this.call("recover", ref);
  }
  installSnapshot(ref, chunks) {
    return this.call("installSnapshot", { ref, chunks });
  }
  /** Cancel a pending request by id (rejects the caller's promise). */
  cancel() {
    for (const p of this.pending.values()) p.reject(new TransportAbortedError());
    this.pending.clear();
  }
  /** Deterministic teardown: reject pending, terminate the worker. */
  terminate() {
    this.disposed = true;
    this.cancel();
    try {
      this.worker.terminate();
    } catch {
    }
  }
}
function dataHubWorkerUrl() {
  let metaUrl;
  try {
    const meta = import.meta;
    metaUrl = meta == null ? void 0 : meta.url;
  } catch {
    metaUrl = void 0;
  }
  if (!metaUrl) return null;
  try {
    return new URL("./worker.mjs", metaUrl);
  } catch {
    return null;
  }
}
function decideReuse(ageMs, config, opts = {}) {
  const policy = config.offlinePolicy;
  const max = config.maxStalenessMs;
  const hasCache = Number.isFinite(ageMs);
  const fresh = hasCache && ageMs <= max;
  if (policy === "strict-online") {
    return {
      outcome: opts.hasValidator ? "revalidate" : "downloaded",
      reason: opts.hasValidator ? "strict-online: conditional refresh (304 avoids full download)" : "strict-online: cache never served without validation",
      cacheAgeMs: ageMs,
      cacheServable: false
    };
  }
  if (opts.refresh && hasCache) {
    return {
      outcome: "revalidate",
      reason: "bounded-offline: explicit revalidation requested",
      cacheAgeMs: ageMs,
      cacheServable: fresh
    };
  }
  if (fresh) {
    return {
      outcome: "cache-hit",
      reason: `bounded-offline: cache age ${ageMs}ms <= ${max}ms`,
      cacheAgeMs: ageMs,
      cacheServable: true
    };
  }
  if (!hasCache) {
    return {
      outcome: "downloaded",
      reason: "bounded-offline: no cache; acquiring snapshot",
      cacheAgeMs: ageMs,
      cacheServable: false
    };
  }
  return {
    outcome: "refused",
    reason: `bounded-offline: cache stale (${ageMs}ms > ${max}ms)`,
    cacheAgeMs: ageMs,
    cacheServable: false
  };
}
async function getCachedManifest(deps, ref) {
  const manifest = await deps.hub.getActiveManifest(ref);
  if (!manifest) return null;
  return { manifest, ageMs: deps.now() - manifest.createdAt };
}
function authoritativeValidator(manifest) {
  if (!manifest) return null;
  if (manifest.origin !== void 0) return null;
  const etag = manifest.etag;
  return typeof etag === "string" && etag.length > 0 ? etag : null;
}
function isManifestResponse(v) {
  return typeof v === "object" && v !== null && typeof v.status === "number" && typeof v.ok === "boolean";
}
async function bootstrap(ref, options, opts = {}) {
  const deps = {
    hub: options.hub,
    config: options.config,
    transport: options.transport,
    provider: options.provider,
    now: options.now ?? (() => Date.now())
  };
  const cached = await getCachedManifest(deps, ref);
  const validator = cached ? authoritativeValidator(cached.manifest) : null;
  const canValidate = Boolean(deps.transport) && validator !== null;
  const decision = decideReuse(cached ? cached.ageMs : Number.POSITIVE_INFINITY, deps.config, {
    refresh: opts.refresh,
    hasValidator: canValidate
  });
  if (decision.outcome === "cache-hit" && cached) {
    return served(decision, cached.manifest);
  }
  if (decision.outcome === "refused") {
    return { decision, manifest: null, revision: null };
  }
  if (decision.outcome === "revalidate" && deps.transport && canValidate && validator !== null) {
    const resp = await deps.transport.request({
      url: manifestProbeUrl(ref),
      method: "GET",
      headers: { "If-None-Match": validator },
      signal: opts.signal
    });
    if (resp.status === 304 && cached) {
      return served({ ...decision, outcome: "revalidated" }, cached.manifest);
    }
    if (!resp.ok && !isManifestResponse(resp.body)) {
      throw new TransportError(
        `manifest probe failed with status ${resp.status}`,
        { details: { status: resp.status } }
      );
    }
  }
  if (!deps.provider) {
    throw new TransportError(
      "a snapshot provider is required to acquire data, but none was supplied"
    );
  }
  const downloader = deps.provider.createDownloader(opts.signal);
  const install = await deps.hub.installSnapshot(ref, downloader.download(opts.signal));
  const installed = await deps.hub.getActiveManifest(ref);
  if (!installed) {
    throw new TransportError("snapshot install committed but no active manifest is visible");
  }
  return {
    decision: {
      ...decision,
      outcome: "downloaded",
      reason: `${decision.reason}; acquired new snapshot revision ${install.datasetRevision}`
    },
    manifest: installed,
    revision: install.datasetRevision,
    install
  };
}
function served(decision, manifest) {
  return { decision, manifest, revision: manifest.datasetRevision };
}
function manifestProbeUrl(ref) {
  const enc = encodeURIComponent;
  return `/datasets/${enc(ref.datasetKey)}/manifest?scope=${enc(ref.scopeIdentity)}`;
}
function lastGoodRevision(cached) {
  return cached ? cached.manifest.datasetRevision : null;
}
const ARABIC_DIACRITICS = /[\u064B-\u065F\u0670]/g;
const TATWEEL = /\u0640/g;
const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g;
const ALEF_VARIANTS = /[\u0622\u0623\u0625\u0671\u0627]/g;
const ALEF = "ا";
const YEH_VARIANTS = /[\u0649\u064A\u06CC]/g;
const YEH = "ي";
const TEH_MARBUTA = /\u0629/g;
const HEH = "ه";
const WAW_HAMZA = /\u0624/g;
const WAW = "و";
const YEH_HAMZA = /\u0626/g;
const KAF_ANY = /[\u0643\u06A9]/g;
function policyFor(preset = "fa", overrides = {}) {
  const base = {
    id: `${preset}@1`,
    preset,
    kaf: "ک",
    lowercase: true,
    stripDiacritics: true,
    stripJoiners: true,
    foldLetters: preset !== "en",
    nfc: true,
    collapseWhitespace: true
  };
  if (Object.keys(overrides).length === 0) return base;
  const merged = { ...base, ...overrides };
  const kafTag = merged.kaf === "ك" ? "arf-kaf" : "fa-kaf";
  return { ...merged, id: `${preset}@1.${kafTag}` };
}
const FA_POLICY = policyFor("fa");
const AR_POLICY = policyFor("ar");
const EN_POLICY = policyFor("en");
function foldLettersWith(s, policy) {
  let out = s;
  out = out.replace(ALEF_VARIANTS, ALEF);
  out = out.replace(YEH_VARIANTS, YEH);
  out = out.replace(KAF_ANY, policy.kaf);
  out = out.replace(TEH_MARBUTA, HEH);
  out = out.replace(WAW_HAMZA, WAW);
  out = out.replace(YEH_HAMZA, YEH);
  return out;
}
function normalize(input, policy = FA_POLICY) {
  if (typeof input !== "string") {
    throw new TypeError("normalize() expects a string");
  }
  let out = policy.nfc ? input.normalize("NFC") : input;
  if (policy.stripDiacritics) out = out.replace(ARABIC_DIACRITICS, "");
  if (policy.stripJoiners) out = out.replace(TATWEEL, "").replace(ZERO_WIDTH, "");
  if (policy.foldLetters) out = foldLettersWith(out, policy);
  if (policy.collapseWhitespace) out = out.replace(/\s+/g, " ").trim();
  if (policy.lowercase) out = out.toLowerCase();
  return { value: out, policyId: policy.id };
}
function normalizeString(input, policy = FA_POLICY) {
  return normalize(input, policy).value;
}
function isPrefixMatch(text, query, policy = FA_POLICY) {
  const t = normalizeString(text, policy);
  const q = normalizeString(query, policy);
  if (q.length === 0) return true;
  return t.startsWith(q) || t.split(" ").some((tok) => tok.startsWith(q));
}
function isExactMatch(text, query, policy = FA_POLICY) {
  const t = normalizeString(text, policy);
  const q = normalizeString(query, policy);
  if (q.length === 0) return true;
  return t === q || t.split(" ").includes(q);
}
function isIndexStale(indexedPolicyId, policy) {
  return indexedPolicyId !== policy.id;
}
function policyId(policy) {
  return policy.id;
}
const CAPABILITIES = {
  kind: "indexeddb-range",
  prefix: true,
  substring: false,
  worker: false,
  searchField: "key",
  maxPageSize: 500,
  memoryTier: "tiny"
};
const indexeddbRangeEngine = {
  kind: "indexeddb-range",
  capabilities: CAPABILITIES,
  async build(ctx) {
    if (ctx.signal.aborted) throw new DOMException("build aborted", "AbortError");
    const { identity, reader, policy } = ctx;
    let disposed = false;
    return {
      identity,
      capabilities: CAPABILITIES,
      async query(opts) {
        if (disposed) return { rows: [], nextCursor: null, cancelled: true, scanned: 0 };
        const limit = clampLimit$1(opts.limit, CAPABILITIES.maxPageSize);
        const normalized = normalizeString(opts.query ?? "", policy);
        const prefix = normalized.length > 0 ? normalized : void 0;
        const page = await reader.readPage({ limit, afterKey: opts.afterKey, prefix });
        const rows = page.records.map((r) => ({
          optionKey: r.optionKey,
          score: prefix && r.optionKey === prefix ? 2 : 1
        }));
        return {
          rows,
          nextCursor: page.nextCursor,
          cancelled: false,
          scanned: rows.length
        };
      },
      dispose() {
        disposed = true;
      }
    };
  }
};
function clampLimit$1(limit, max) {
  if (!Number.isFinite(limit)) return max;
  const n = Math.floor(limit);
  if (n < 0) return 0;
  return Math.min(n, max);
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
const CAPABILITIES_INLINE = {
  kind: "worker-scan",
  prefix: true,
  substring: true,
  worker: false,
  searchField: "label",
  maxPageSize: 500,
  memoryTier: "large"
};
function createWorkerScanEngine(opts = {}) {
  const useWorker = Boolean(opts.workerFactory);
  const capabilities = useWorker ? { ...CAPABILITIES_INLINE, worker: true } : CAPABILITIES_INLINE;
  return {
    kind: "worker-scan",
    capabilities,
    async build(ctx) {
      if (ctx.signal.aborted) throw new DOMException("build aborted", "AbortError");
      const { identity, reader, policy } = ctx;
      const materialized = await materialize(reader, policy, ctx.signal);
      const worker = useWorker ? opts.workerFactory.create() : null;
      let disposed = false;
      const pending = /* @__PURE__ */ new Map();
      let nextId = 1;
      if (worker) {
        worker.onmessage = (ev) => {
          const msg = ev.data;
          const p = pending.get(msg.id);
          if (!p) return;
          pending.delete(msg.id);
          if (msg.ok && msg.result) p.resolve(msg.result);
          else p.reject(new Error(msg.error ?? "worker scan failed"));
        };
      }
      return {
        identity,
        capabilities,
        async query(q) {
          if (disposed) return { rows: [], nextCursor: null, cancelled: true, scanned: 0 };
          const limit = clampLimit(q.limit, capabilities.maxPageSize);
          const match = q.match ?? "prefix";
          const normalizedQuery = normalizeString(q.query ?? "", policy);
          const payload = {
            records: materialized,
            normalizedQuery,
            match,
            limit,
            afterKey: q.afterKey
          };
          if (!worker) {
            const r = scanPage(materialized, normalizedQuery, match, limit, q.afterKey);
            return { ...r, cancelled: false };
          }
          const id = nextId++;
          const result = await new Promise((resolve, reject) => {
            pending.set(id, { resolve, reject });
            try {
              worker.postMessage({ id, kind: "query", payload });
            } catch (e) {
              pending.delete(id);
              reject(e);
            }
          }).catch(() => null);
          if (result === null) return { rows: [], nextCursor: null, cancelled: true, scanned: 0 };
          return { ...result, cancelled: false };
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          for (const p of pending.values()) p.reject(new Error("index disposed"));
          pending.clear();
          worker == null ? void 0 : worker.terminate();
        }
      };
    }
  };
}
async function materialize(reader, policy, signal) {
  const out = [];
  let afterKey;
  let pages = 0;
  for (; ; ) {
    if (signal.aborted) throw new DOMException("build aborted", "AbortError");
    const page = await reader.readPage({ limit: 500, afterKey });
    if (page.records.length === 0) break;
    for (const r of page.records) {
      const value = r.value;
      const label = value && typeof value.label === "string" ? value.label : String(r.optionKey);
      out.push({ key: r.optionKey, searchable: normalizeString(label, policy) });
    }
    afterKey = page.nextCursor ?? void 0;
    pages++;
    if (afterKey === void 0) break;
    if (signal.aborted) throw new DOMException("build aborted", "AbortError");
    if (pages > 1e6) break;
  }
  return out;
}
function clampLimit(limit, max) {
  if (!Number.isFinite(limit)) return max;
  const n = Math.floor(limit);
  if (n < 0) return 0;
  return Math.min(n, max);
}
function runScanQuery(payload) {
  return scanPage(payload.records, payload.normalizedQuery, payload.match, payload.limit, payload.afterKey);
}
function createModuleScanWorkerFactory(workerUrl, WorkerCtor) {
  const Ctor = WorkerCtor ?? globalThis.Worker;
  return {
    create() {
      if (!Ctor) throw new Error("Worker is not available in this environment");
      const worker = new Ctor(workerUrl, { type: "module" });
      const api = {
        onmessage: null,
        postMessage(msg) {
          const req = msg;
          worker.postMessage({ id: req.id, type: "scanQuery", payload: req });
        },
        terminate() {
          worker.onmessage = null;
          worker.terminate();
        }
      };
      worker.onmessage = (ev) => {
        var _a, _b;
        const res = ev.data;
        (_b = api.onmessage) == null ? void 0 : _b.call(api, {
          data: {
            id: res.id,
            ok: res.ok,
            result: res.result,
            error: (_a = res.error) == null ? void 0 : _a.message
          }
        });
      };
      return api;
    }
  };
}
function sameIdentity(a, b) {
  return a.ref.datasetKey === b.ref.datasetKey && a.ref.scopeIdentity === b.ref.scopeIdentity && a.revision === b.revision && a.policyId === b.policyId;
}
function identityKey(id) {
  return `${id.ref.scopeIdentity}\0${id.ref.datasetKey}\0${id.revision}\0${id.policyId}`;
}
class IndexRegistry {
  constructor(opts) {
    this.entries = /* @__PURE__ */ new Map();
    this.engines = /* @__PURE__ */ new Map();
    this.clock = 0;
    this.disposed = false;
    this.builds = { started: 0, completed: 0 };
    this.readerFor = opts.readerFor;
    this.policyResolver = opts.policyFor ?? (() => policyFor("fa"));
    this.defaultEngine = opts.defaultEngine ?? "indexeddb-range";
    this.maxIndexes = Math.max(1, opts.maxIndexes ?? 4);
    const list = opts.engines ?? [indexeddbRangeEngine];
    for (const e of list) this.engines.set(e.kind, e);
    if (!this.engines.has(this.defaultEngine)) {
      this.engines.set(this.defaultEngine, indexeddbRangeEngine);
    }
  }
  /** Register/override an engine (e.g. a `worker-scan` engine with a real worker factory). */
  register(engine) {
    this.engines.set(engine.kind, engine);
  }
  /** The capabilities of an engine kind (for callers choosing an engine by capability). */
  capabilities(kind) {
    const e = this.engines.get(kind ?? this.defaultEngine);
    if (!e) throw new Error(`unknown search engine: ${kind}`);
    return e.capabilities;
  }
  /** Build the identity for a pinned (ref, revision, policy). */
  identityFor(ref, revision, policy) {
    return { ref, revision, policyId: policy.id };
  }
  /**
   * Query a pinned identity. Returns rows tagged with a generation, honoring cancellation via
   * `signal` and supersession: if a NEWER query for the same identity starts while this one is in
   * flight, the older one resolves as `{ cancelled: true }`.
   */
  async query(identity, opts) {
    var _a, _b, _c;
    const cancelled = (generation2) => ({
      rows: [],
      nextCursor: null,
      cancelled: true,
      scanned: 0,
      generation: generation2,
      identity
    });
    if (this.disposed) return cancelled(0);
    if ((_a = opts.signal) == null ? void 0 : _a.aborted) return cancelled(0);
    const engineKind = opts.engine ?? this.defaultEngine;
    const engine = this.engines.get(engineKind);
    if (!engine) throw new Error(`unknown search engine: ${engineKind}`);
    const entry = this.entryFor(identity, engine);
    const generation = ++entry.generation;
    entry.lastUsed = ++this.clock;
    const index = await this.ensureBuilt(entry);
    if (this.disposed) return cancelled(generation);
    if (entry.generation !== generation || ((_b = opts.signal) == null ? void 0 : _b.aborted)) return cancelled(generation);
    const page = await index.query(opts);
    if (entry.generation !== generation || ((_c = opts.signal) == null ? void 0 : _c.aborted) || page.cancelled) {
      return { ...cancelled(generation), scanned: page.scanned };
    }
    return { ...page, generation, identity };
  }
  /** Evict (dispose) an identity explicitly (e.g. when its revision is superseded). */
  evict(identity) {
    var _a;
    const key = identityKey(identity);
    const e = this.entries.get(key);
    if (!e) return;
    (_a = e.index) == null ? void 0 : _a.dispose();
    this.entries.delete(key);
  }
  /** Dispose ALL indexes and reject in-flight builds. Idempotent. */
  dispose() {
    var _a;
    if (this.disposed) return;
    this.disposed = true;
    for (const e of this.entries.values()) (_a = e.index) == null ? void 0 : _a.dispose();
    this.entries.clear();
  }
  // ---- internals -----------------------------------------------------------
  entryFor(identity, engine) {
    const key = identityKey(identity);
    const existing = this.entries.get(key);
    if (existing) return existing;
    this.evictIfNeeded();
    const entry = {
      key,
      identity,
      engine,
      building: null,
      index: null,
      lastUsed: ++this.clock,
      generation: 0
    };
    this.entries.set(key, entry);
    return entry;
  }
  async ensureBuilt(entry) {
    if (entry.index) return entry.index;
    if (entry.building) return entry.building;
    const policy = this.policyResolver(entry.identity);
    if (isIndexStale(entry.identity.policyId, policy)) {
      throw new Error(
        `index identity policy ${entry.identity.policyId} is stale under ${policy.id}`
      );
    }
    const controller = new AbortController();
    this.builds.started += 1;
    const building = entry.engine.build({
      identity: entry.identity,
      reader: this.readerFor(entry.identity),
      policy,
      signal: controller.signal
    }).then((index) => {
      if (this.disposed) {
        index.dispose();
        throw new Error("registry disposed");
      }
      entry.index = index;
      this.builds.completed += 1;
      return index;
    }).finally(() => {
      entry.building = null;
    });
    entry.building = building;
    return building;
  }
  evictIfNeeded() {
    var _a;
    if (this.entries.size < this.maxIndexes) return;
    let lru = null;
    for (const e of this.entries.values()) {
      if (!lru || e.lastUsed < lru.lastUsed) lru = e;
    }
    if (lru) {
      (_a = lru.index) == null ? void 0 : _a.dispose();
      this.entries.delete(lru.key);
    }
  }
}
function rowKeys(rows) {
  return rows.map((r) => r.optionKey);
}
function createHubSearch(hub, opts = {}) {
  const policy = opts.policy ?? policyFor(opts.preset ?? "fa");
  const readerFor = (identity) => ({
    readPage: (req) => hub.readPage(identity.ref, identity.revision, req)
  });
  const registryOpts = {
    readerFor,
    policyFor: () => policy,
    engines: opts.engines,
    defaultEngine: opts.defaultEngine,
    maxIndexes: opts.maxIndexes
  };
  const registry = new IndexRegistry(registryOpts);
  return {
    registry,
    policy,
    identityFor: (ref, revision) => registry.identityFor(ref, revision, policy)
  };
}
class StaleSnapshotError extends Error {
  constructor(snapshot, message = `Snapshot ${String(snapshot)} is stale or released`) {
    super(message);
    this.name = "StaleSnapshotError";
    this.snapshot = snapshot;
  }
}
class ViewportAbortedError extends Error {
  constructor(message = "Viewport read aborted") {
    super(message);
    this.name = "ViewportAbortedError";
  }
}
class InvalidRangeError extends Error {
  constructor(range, message) {
    super(message);
    this.name = "InvalidRangeError";
    this.range = range;
  }
}
class WindowLengthError extends Error {
  constructor(range, returned, message) {
    super(message);
    this.name = "WindowLengthError";
    this.range = range;
    this.returned = returned;
  }
}
const MAX_WINDOW_LIMIT = 1e5;
function clampRowRange(range, totalRows) {
  const { offset, limit } = range;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new InvalidRangeError(range, `offset must be a non-negative integer, got ${offset}`);
  }
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new InvalidRangeError(range, `limit must be a positive integer, got ${limit}`);
  }
  if (limit > MAX_WINDOW_LIMIT) {
    throw new InvalidRangeError(range, `limit ${limit} exceeds MAX_WINDOW_LIMIT ${MAX_WINDOW_LIMIT}`);
  }
  const safeTotal = Number.isFinite(totalRows) ? Math.max(0, Math.trunc(totalRows)) : 0;
  const clampedOffset = Math.min(offset, safeTotal);
  const clampedLimit = Math.min(limit, safeTotal - clampedOffset);
  return { offset: clampedOffset, limit: Math.max(0, clampedLimit) };
}
function throwIfAborted(signal) {
  if (signal == null ? void 0 : signal.aborted) throw new ViewportAbortedError();
}
function isHeaderRow(p, row) {
  const rows = p.groupHeaderRows;
  let lo = 0;
  let hi = rows.length - 1;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    const v = rows[mid];
    if (v === row) return true;
    if (v < row) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}
function eligibleRank(p, ordinal) {
  if (ordinal < 0 || ordinal >= p.totalOptions) return -1;
  if (p.eligibility[ordinal] !== 1) return -1;
  const arr = p.eligibleOrdinals;
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (arr[mid] < ordinal) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function targetOf(p, ordinal) {
  return {
    key: p.keysByOrdinal[ordinal],
    rowOffset: p.visualRowByOrdinal[ordinal],
    optionOrdinal: ordinal
  };
}
function seekEligibleFromRow(p, fromRow, direction, includeCurrent) {
  if (p.eligibleOptions === 0) return null;
  const ord = ordinalNearestRow(p, fromRow, direction, includeCurrent);
  return ord === null ? null : targetOf(p, ord);
}
function ordinalNearestRow(p, fromRow, direction, includeCurrent) {
  const rows = p.visualRowByOrdinal;
  const n = rows.length;
  if (n === 0) return null;
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (rows[mid] < fromRow) lo = mid + 1;
    else hi = mid;
  }
  let start;
  if (direction === "forward") {
    start = lo;
    if (!includeCurrent && start < n && rows[start] === fromRow) start += 1;
    for (let o = start; o < n; o += 1) if (p.eligibility[o] === 1) return o;
    return null;
  }
  let idx = lo - 1;
  if (!includeCurrent && idx >= 0 && rows[idx] === fromRow) idx -= 1;
  for (let o = idx; o >= 0; o -= 1) if (p.eligibility[o] === 1) return o;
  return null;
}
function locateKeyInProjection(p, key) {
  for (let o = 0; o < p.keysByOrdinal.length; o += 1) {
    if (p.keysByOrdinal[o] === key) {
      return { key, rowOffset: p.visualRowByOrdinal[o], optionOrdinal: o };
    }
  }
  return null;
}
function fingerprintOf(cfg) {
  const sel = [...cfg.selectedFirst].sort();
  const raw = JSON.stringify({
    q: cfg.query ?? "",
    g: cfg.grouping ?? "",
    s: sel,
    o: cfg.sortKey ?? "",
    p: cfg.presentation ?? ""
  });
  return fnv1a32Hex(raw);
}
function fnv1a32Hex(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
function buildNavProjection(records, cfg) {
  return runBuild(Array.isArray(records) ? records : Array.from(records), cfg);
}
function createPhasedBuild(records, cfg) {
  return new BuildPhases(records, cfg);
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
let lastReport = { execution: "main-thread-sync", mainThreadSlices: 0, longestSliceMs: 0, totalMs: 0 };
function lastBuildReport() {
  return lastReport;
}
const DEFAULT_SLICE = 4096;
function defaultYield() {
  if (typeof setTimeout === "function") return new Promise((resolve) => setTimeout(resolve, 0));
  return Promise.resolve();
}
function nowMs() {
  const g = globalThis;
  if (g.performance && typeof g.performance.now === "function") return g.performance.now();
  return Date.now();
}
async function buildNavProjectionOffThread(records, cfg, opts = {}) {
  const t0 = nowMs();
  const factory = opts.workerFactory;
  if (factory && opts.predicates) {
    try {
      const request = {
        records,
        config: {
          query: cfg.query,
          fingerprint: cfg.fingerprint,
          revision: cfg.revision,
          selectedFirst: [...cfg.selectedFirst ?? /* @__PURE__ */ new Set()],
          predicates: opts.predicates
        }
      };
      const projection2 = await buildInWorker(factory.create(), request);
      lastReport = { execution: "worker", mainThreadSlices: 0, longestSliceMs: 0, totalMs: nowMs() - t0 };
      return projection2;
    } catch {
    }
  }
  const projection = await buildCooperative(records, cfg, opts.sliceSize ?? DEFAULT_SLICE, opts.yieldTo ?? defaultYield);
  lastReport = { ...lastReport, totalMs: nowMs() - t0 };
  return projection;
}
function buildInWorker(worker, request) {
  return new Promise((resolve, reject) => {
    const id = Math.floor(Math.random() * 1e9) + 1;
    worker.onmessage = (ev) => {
      var _a;
      const msg = ev.data;
      if (msg.id !== id) return;
      try {
        worker.terminate();
      } catch {
      }
      if (msg.ok && msg.result) resolve(msg.result);
      else reject(new Error(((_a = msg.error) == null ? void 0 : _a.message) ?? "worker build failed"));
    };
    try {
      worker.postMessage({ id, type: "buildNavProjection", payload: request });
    } catch (e) {
      try {
        worker.terminate();
      } catch {
      }
      reject(e);
    }
  });
}
async function buildCooperative(records, cfg, sliceSize, yieldTo) {
  const phases = createPhasedBuild(records, cfg);
  let slices = 0;
  let longest = 0;
  for (; ; ) {
    const t = nowMs();
    const done = phases.step(sliceSize);
    const dt = nowMs() - t;
    if (dt > longest) longest = dt;
    slices += 1;
    if (done) break;
    await yieldTo();
  }
  lastReport = { execution: "main-thread-cooperative", mainThreadSlices: slices, longestSliceMs: longest, totalMs: 0 };
  return phases.result();
}
function runBuildNavProjectionRequest(request) {
  return buildNavProjection(request.records, deserializeConfig(request.config));
}
function createModuleNavWorkerFactory(workerUrl, Ctor) {
  const CtorImpl = Ctor ?? globalThis.Worker;
  return {
    create() {
      if (!CtorImpl) throw new Error("Worker is not available in this environment");
      const worker = new CtorImpl(workerUrl, { type: "module" });
      const api = {
        onmessage: null,
        postMessage(msg) {
          worker.postMessage(msg);
        },
        terminate() {
          worker.onmessage = null;
          worker.terminate();
        }
      };
      worker.onmessage = (ev) => {
        var _a;
        (_a = api.onmessage) == null ? void 0 : _a.call(api, ev);
      };
      return api;
    }
  };
}
class DataHubNavigationIndex {
  constructor(p) {
    this.p = p;
    this.keyToOrdinal = null;
  }
  /** Exact counts for the projection. */
  getCounts() {
    return {
      totalRows: this.p.totalRows,
      totalOptions: this.p.totalOptions,
      eligibleOptions: this.p.eligibleOptions
    };
  }
  /** First eligible (selectable) option in visual order, or null. O(1). */
  firstEligible() {
    if (this.p.eligibleOptions === 0) return null;
    return targetOf(this.p, this.p.eligibleOrdinals[0]);
  }
  /** Last eligible option in visual order, or null. O(1). */
  lastEligible() {
    if (this.p.eligibleOptions === 0) return null;
    const last = this.p.eligibleOrdinals[this.p.eligibleOptions - 1];
    return targetOf(this.p, last);
  }
  /** First eligible option strictly after the given option ordinal, or null. O(log n). */
  nextEligibleAfter(ordinal) {
    const rank = eligibleRank(this.p, ordinal);
    const startRank = rank >= 0 ? rank + 1 : insertionRank(this.p, ordinal);
    if (startRank >= this.p.eligibleOptions) return null;
    return targetOf(this.p, this.p.eligibleOrdinals[startRank]);
  }
  /** Last eligible option strictly before the given option ordinal, or null. O(log n). */
  previousEligibleBefore(ordinal) {
    const rank = eligibleRank(this.p, ordinal);
    const endRank = rank >= 0 ? rank - 1 : insertionRank(this.p, ordinal) - 1;
    if (endRank < 0) return null;
    return targetOf(this.p, this.p.eligibleOrdinals[endRank]);
  }
  /**
   * Nearest eligible option at/after (`forward`) or at/before (`backward`) a visual ROW.
   * Used by the P04-S1 adapter, which speaks in logical rows (headers counted).
   */
  seekFromRow(row, direction, includeCurrent) {
    return seekEligibleFromRow(this.p, row, direction, includeCurrent);
  }
  /** Locate a key → target (key + row + ordinal), or null when absent. O(1) after first call. */
  locateKey(key) {
    let map = this.keyToOrdinal;
    if (!map) {
      map = /* @__PURE__ */ new Map();
      const keys = this.p.keysByOrdinal;
      for (let o = 0; o < keys.length; o += 1) {
        if (!map.has(keys[o])) map.set(keys[o], o);
      }
      this.keyToOrdinal = map;
    }
    const ord = map.get(key);
    if (ord === void 0) return null;
    return targetOf(this.p, ord);
  }
  /** Option ordinal occupying a given visual row, or null if the row is a header / empty. */
  ordinalAtRow(row) {
    const rows = this.p.visualRowByOrdinal;
    let lo = 0;
    let hi = rows.length - 1;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      if (rows[mid] === row) return mid;
      if (rows[mid] < row) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }
  /** The projection (for tests/inspection). */
  projection() {
    return this.p;
  }
  /** Key at an ordinal. */
  keyAtOrdinal(ordinal) {
    return this.p.keysByOrdinal[ordinal];
  }
}
function toP04S1NavigationIndex(index) {
  const p = index.projection();
  return {
    async firstSelectable() {
      const t = index.firstEligible();
      return t ? t.rowOffset : null;
    },
    async lastSelectable() {
      const t = index.lastEligible();
      return t ? t.rowOffset : null;
    },
    async nextSelectable(optionIndex) {
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= p.totalOptions) {
        return null;
      }
      const t = index.nextEligibleAfter(optionIndex);
      return t ? t.rowOffset : null;
    },
    async previousSelectable(optionIndex) {
      if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= p.totalOptions) {
        return null;
      }
      const t = index.previousEligibleBefore(optionIndex);
      return t ? t.rowOffset : null;
    }
  };
}
function insertionRank(p, ordinal) {
  const arr = p.eligibleOrdinals;
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (arr[mid] <= ordinal) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
let snapshotSeq = 0;
function mintSnapshotId(revision, fingerprint) {
  snapshotSeq += 1;
  return `dh:${revision}:${fingerprint}:${snapshotSeq}`;
}
function toDataHubAccess(e) {
  if (e instanceof DataHubError && (e.code === "ACCESS_DENIED" || e.code === "REVOCATION" || e.code === "SCOPE_MISMATCH")) {
    throw new AccessDeniedError(e.message, e.details);
  }
  throw e;
}
class DataHubSparseProvider {
  constructor(opts) {
    this.snapshots = /* @__PURE__ */ new Map();
    this.hub = opts.hub;
    this.ref = opts.ref;
    this.config = opts.config ?? {};
    this.buildPolicy = opts.buildPolicy ?? "auto";
    this.defaultQuery = opts.defaultQuery ?? "";
    this.navWorkerFactory = opts.navWorkerFactory;
    this.serializablePredicates = opts.serializablePredicates;
  }
  /** P04-S3 W00 telemetry: how the most recent projection build executed (worker/cooperative). */
  lastBuildReport() {
    return lastBuildReport();
  }
  // ---- query lifecycle ------------------------------------------------------
  async openQuery(options = {}) {
    throwIfAborted(options.signal);
    const query = options.query ?? this.defaultQuery;
    const selectedFirst = options.selectedFirst ?? /* @__PURE__ */ new Set();
    let manifest;
    try {
      manifest = await this.hub.getActiveManifest(this.ref);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    if (!manifest || manifest.publicationStatus !== "published") {
      throw new StaleSnapshotError("", "no active published revision for dataset");
    }
    const revision = options.revision ?? manifest.datasetRevision;
    if (revision !== manifest.datasetRevision) {
      throw new StaleSnapshotError(
        "",
        `requested revision ${revision} is not the active revision ${manifest.datasetRevision}`
      );
    }
    throwIfAborted(options.signal);
    const grouping = this.config.groupOf ? this.config.grouping ?? "grouped" : "none";
    const fingerprint = fingerprintOf({
      query,
      grouping,
      selectedFirst: new Set([...selectedFirst].map(String)),
      sortKey: this.config.sortKey ?? "key",
      presentation: this.config.presentation ?? "list"
    });
    const id = mintSnapshotId(revision, fingerprint);
    const filteredOrGrouped = Boolean(this.config.filter || this.config.groupOf);
    const entry = {
      id,
      revision,
      query,
      fingerprint,
      selectedFirst,
      released: false,
      projection: null,
      navIndex: null,
      cheapCounts: filteredOrGrouped ? null : { totalOptions: manifest.integrityMetadata.recordCount, totalRows: manifest.integrityMetadata.recordCount }
    };
    if (this.buildPolicy === "eager") {
      await this.ensureProjection(entry);
    }
    this.snapshots.set(id, entry);
    const counts = await this.countsFor(entry);
    return {
      id,
      snapshot: id,
      revision,
      totalOptions: counts.totalOptions,
      totalRows: counts.totalRows
    };
  }
  release(snapshot) {
    const entry = this.snapshots.get(snapshot);
    if (!entry) return;
    entry.released = true;
    entry.projection = null;
    entry.navIndex = null;
    this.snapshots.delete(snapshot);
  }
  // ---- reads ----------------------------------------------------------------
  async getCounts(snapshot, signal) {
    throwIfAborted(signal);
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    throwIfAborted(signal);
    const counts = await this.countsFor(entry);
    return {
      snapshot,
      revision: entry.revision,
      totalOptions: counts.totalOptions,
      totalRows: counts.totalRows
    };
  }
  async getRows(snapshot, range, signal) {
    throwIfAborted(signal);
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    if (!Number.isInteger(range.offset) || range.offset < 0) {
      throw new InvalidRangeError(range, `offset must be a non-negative integer`);
    }
    if (!Number.isInteger(range.limit) || range.limit <= 0) {
      throw new InvalidRangeError(range, `limit must be a positive integer`);
    }
    const proj = await this.ensureProjection(entry);
    throwIfAborted(signal);
    const clamped = clampRowRange(range, proj.totalRows);
    if (clamped.limit === 0) {
      return { snapshot, revision: entry.revision, range: clamped, rows: [] };
    }
    const slice = sliceRows(proj, clamped.offset, clamped.limit);
    const optionKeys = slice.filter((r) => r.kind === "option" && r.optionKey !== null).map((r) => r.optionKey);
    throwIfAborted(signal);
    let resolved;
    try {
      resolved = await this.hub.resolveByKeys(this.ref, entry.revision, optionKeys);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    for (const k of optionKeys) {
      if (!resolved.has(k)) {
        throw new RecordNotFoundError(`missing record ${k} in revision ${entry.revision}`, {
          datasetKey: this.ref.datasetKey,
          revision: entry.revision,
          key: k
        });
      }
    }
    const rows = slice.map(
      (r) => r.kind === "group-header" ? { rowKey: r.rowKey, kind: "group-header", optionIndex: null, optionKey: null, groupKey: r.groupKey } : {
        rowKey: r.rowKey,
        kind: "option",
        optionIndex: r.optionIndex,
        optionKey: r.optionKey,
        groupKey: r.groupKey,
        disabled: r.disabled
      }
    );
    return { snapshot, revision: entry.revision, range: clamped, rows };
  }
  async locateOption(snapshot, optionKey, signal) {
    throwIfAborted(signal);
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    const proj = await this.ensureProjection(entry);
    throwIfAborted(signal);
    const idx = this.navIndexFor(entry, proj).locateKey(String(optionKey));
    if (!idx) return { optionIndex: null, rowIndex: null };
    return { optionIndex: idx.optionOrdinal, rowIndex: idx.rowOffset };
  }
  /** P04-S1 `NavigationIndex` adapter (logical row indices). */
  navigationIndex(snapshot) {
    const entry = this.live(snapshot);
    const self = this;
    let cached = null;
    const get = () => {
      if (!cached) {
        cached = (async () => {
          await self.assertCurrent(entry);
          const proj = await self.ensureProjection(entry);
          const rich = self.navIndexFor(entry, proj);
          return toP04S1NavigationIndex(rich);
        })();
      }
      return cached;
    };
    return {
      firstSelectable: async () => (await get()).firstSelectable(),
      lastSelectable: async () => (await get()).lastSelectable(),
      nextSelectable: async (o) => (await get()).nextSelectable(o),
      previousSelectable: async (o) => (await get()).previousSelectable(o)
    };
  }
  /** Richer data-hub-native index over the projection (targets + counts). */
  async dataHubNavigationIndex(snapshot) {
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    const proj = await this.ensureProjection(entry);
    return this.navIndexFor(entry, proj);
  }
  // ---- internals ------------------------------------------------------------
  live(snapshot) {
    const entry = this.snapshots.get(snapshot);
    if (!entry || entry.released) throw new StaleSnapshotError(snapshot);
    return entry;
  }
  /** Reject if the active revision has advanced past this snapshot's pinned revision. */
  async assertCurrent(entry) {
    let manifest;
    try {
      manifest = await this.hub.getActiveManifest(this.ref);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    if (!manifest || manifest.datasetRevision !== entry.revision) {
      throw new StaleSnapshotError(
        entry.id,
        `snapshot pinned revision ${entry.revision} but active is ${(manifest == null ? void 0 : manifest.datasetRevision) ?? "none"}`
      );
    }
  }
  async countsFor(entry) {
    if (entry.cheapCounts) return entry.cheapCounts;
    const proj = await this.ensureProjection(entry);
    return { totalOptions: proj.totalOptions, totalRows: proj.totalRows };
  }
  navIndexFor(entry, proj) {
    if (!entry.navIndex) entry.navIndex = new DataHubNavigationIndex(proj);
    return entry.navIndex;
  }
  /** Load-or-build the projection exactly once per snapshot (persisted in the `nav` store). */
  ensureProjection(entry) {
    if (entry.projection) return entry.projection;
    const promise = this.loadOrBuildProjection(entry);
    entry.projection = promise;
    promise.catch(() => {
      if (entry.projection === promise) entry.projection = null;
    });
    return promise;
  }
  async loadOrBuildProjection(entry) {
    let existing = null;
    try {
      existing = await this.hub.readNavProjection(this.ref, entry.revision, entry.fingerprint);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    if (existing) return existing;
    const selectedFirst = new Set([...entry.selectedFirst].map(String));
    const cfg = {
      query: entry.query,
      filter: this.config.filter,
      isDisabled: this.config.isDisabled,
      groupOf: this.config.groupOf,
      selectedFirst,
      fingerprint: entry.fingerprint,
      revision: entry.revision
    };
    const records = [];
    try {
      for await (const rec of this.hub.streamOrdered(this.ref, entry.revision)) {
        records.push({ key: rec.optionKey, value: rec.value });
      }
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    const proj = await buildNavProjectionOffThread(records, cfg, {
      workerFactory: this.navWorkerFactory,
      predicates: this.serializablePredicates
    });
    try {
      await this.hub.writeNavProjection(this.ref, entry.revision, entry.fingerprint, proj);
    } catch (e) {
      if (e instanceof DataHubError && e.code === "ACCESS_DENIED") {
        toDataHubAccess(e);
      }
    }
    return proj;
  }
}
function sliceRows(p, offset, limit) {
  const out = [];
  const end = offset + limit;
  const rows = p.visualRowByOrdinal;
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = lo + hi >> 1;
    if (rows[mid] < offset) lo = mid + 1;
    else hi = mid;
  }
  let o = lo;
  let hLo = 0;
  let hHi = p.groupHeaderRows.length;
  while (hLo < hHi) {
    const mid = hLo + hHi >> 1;
    if (p.groupHeaderRows[mid] < offset) hLo = mid + 1;
    else hHi = mid;
  }
  let h = hLo;
  const groupHeaderBefore = (row2) => {
    let a = 0;
    let b = p.groupHeaderRows.length;
    while (a < b) {
      const mid = a + b >> 1;
      if (p.groupHeaderRows[mid] < row2) a = mid + 1;
      else b = mid;
    }
    if (a === 0) return { groupKey: null, headerIdx: -1 };
    return { groupKey: p.groupKeys[a - 1], headerIdx: a - 1 };
  };
  let row = offset;
  while (row < end) {
    const nextHeader = h < p.groupHeaderRows.length ? p.groupHeaderRows[h] : Infinity;
    const nextOptionRow = o < rows.length ? rows[o] : Infinity;
    if (nextHeader === row && nextHeader <= nextOptionRow) {
      out.push({
        kind: "group-header",
        rowKey: `gh:${nextHeader}`,
        optionKey: null,
        optionIndex: null,
        groupKey: p.groupKeys[h],
        disabled: false
      });
      h += 1;
      row += 1;
    } else if (nextOptionRow === row) {
      const g = groupHeaderBefore(row);
      out.push({
        kind: "option",
        rowKey: `opt:${p.keysByOrdinal[o]}`,
        optionKey: p.keysByOrdinal[o],
        optionIndex: o,
        groupKey: g.groupKey,
        disabled: p.eligibility[o] !== 1
      });
      o += 1;
      row += 1;
    } else {
      break;
    }
  }
  return out;
}
const TRANSITIONS = {
  idle: ["checking", "access-blocked", "disposed"],
  checking: ["downloading", "idle", "backoff", "access-blocked", "disposed"],
  // `downloading` and `applying` may settle DIRECTLY back to `idle`: an attempt can be cancelled
  // (AbortSignal) or fail mid-transfer / mid-install BEFORE reaching `publishing`. `idle` from a
  // mid-flight state is a terminal SETTLE (cancel/fail), never a "committed" publish — that is only
  // reached via `publishing -> idle`. Without these edges `reset()` (used by `settleCancelled`/`fail`
  // and the coordinator's success paths) would throw from a legitimately mid-flight attempt.
  downloading: ["applying", "checking", "idle", "backoff", "access-blocked", "disposed"],
  applying: ["publishing", "idle", "backoff", "access-blocked", "disposed"],
  publishing: ["idle", "backoff", "access-blocked", "disposed"],
  backoff: ["checking", "idle", "access-blocked", "disposed"],
  "access-blocked": ["idle", "disposed"],
  disposed: []
};
class SyncStateMachine {
  constructor() {
    this._state = "idle";
    this._seq = 0;
    this.listeners = /* @__PURE__ */ new Set();
  }
  get state() {
    return this._state;
  }
  get isTerminal() {
    return this._state === "disposed";
  }
  /** True while a synchronization attempt is actively in flight. */
  get isBusy() {
    return this._state === "checking" || this._state === "downloading" || this._state === "applying" || this._state === "publishing" || this._state === "backoff";
  }
  /** Static predicate: is `to` a legal direct successor of `from`? */
  static canTransition(from, to) {
    return TRANSITIONS[from].includes(to);
  }
  /**
   * Move to `to`. Throws if the transition is not allowed from the current state (this catches
   * logic errors in the coordinator early rather than allowing an inconsistent observable state).
   * A transition to the current state is a no-op and returns false.
   */
  transition(to, reason) {
    if (to === this._state) return false;
    if (!SyncStateMachine.canTransition(this._state, to)) {
      throw new Error(`illegal sync state transition: ${this._state} -> ${to}`);
    }
    const from = this._state;
    this._state = to;
    this._seq += 1;
    const event = { from, to, seq: this._seq, reason };
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch {
      }
    }
    return true;
  }
  /** Register a transition listener. Returns an unsubscribe function. */
  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  /** Reset a non-terminal machine back to idle (used after a completed/failed attempt). */
  reset(reason) {
    if (this._state === "disposed") return;
    if (this._state !== "idle") this.transition("idle", reason);
  }
}
function syncIdentityKey(id) {
  return `${id.scopeIdentity}\0${id.datasetKey}\0${id.definitionVersion}`;
}
function isRetryable(e) {
  if (e instanceof SyncCancelledError || e instanceof SyncAccessBlockedError) return false;
  if (e instanceof DataHubError) return e.code === "SYNC_NETWORK" || e.code === "TRANSPORT_FAILED";
  return false;
}
function isAccessObsolete(e) {
  if (e instanceof RevokedError || e instanceof AccessDeniedError) return true;
  if (e instanceof PublicationAbortedError) {
    const cause = e.cause;
    return cause instanceof RevokedError || cause instanceof AccessDeniedError;
  }
  return false;
}
const defaultSleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal.aborted) {
    reject(new SyncCancelledError());
    return;
  }
  const onAbort = () => {
    clearTimeout(t);
    reject(new SyncCancelledError());
  };
  const t = setTimeout(() => {
    signal.removeEventListener("abort", onAbort);
    resolve();
  }, ms);
  signal.addEventListener("abort", onAbort, { once: true });
});
class SyncCoordinator {
  constructor(opts) {
    this.machine = new SyncStateMachine();
    this.inFlight = /* @__PURE__ */ new Map();
    this.registry = /* @__PURE__ */ new Map();
    this.disposed = false;
    this.gcController = new AbortController();
    this.gcState = /* @__PURE__ */ new Map();
    this.gcDrainers = /* @__PURE__ */ new Set();
    this.gate = opts.gate;
    this.resolveStrategy = opts.resolveStrategy;
    this.now = opts.now ?? (() => Date.now());
    this.maxRetries = Math.max(0, opts.maxRetries ?? 3);
    this.backoff = opts.backoff ?? ((attempt) => Math.min(5e3, 50 * Math.pow(2, Math.max(0, attempt - 1))));
    this.sleep = opts.sleep ?? defaultSleep;
    this.postPublishGc = opts.postPublishGc;
    this.onPostPublishGc = opts.onPostPublishGc;
  }
  get state() {
    return this.machine.state;
  }
  get isDisposed() {
    return this.disposed;
  }
  /** Subscribe to state transitions. Returns an unsubscribe fn. */
  onTransition(fn) {
    return this.machine.onChange(fn);
  }
  /** Seed the known committed revision (e.g. from a pre-existing P02 snapshot at bootstrap). */
  seedCommitted(identity, revision) {
    const rec = this.ensureRegistry(identity);
    rec.committedRevision = revision;
  }
  /** The current freshness state for an identity. */
  freshness(identity, opts = {}) {
    const rec = this.registry.get(syncIdentityKey(identity));
    return {
      identity,
      state: this.machine.state,
      committedRevision: (rec == null ? void 0 : rec.committedRevision) ?? null,
      lastSynchronizedAt: (rec == null ? void 0 : rec.lastSynchronizedAt) ?? null,
      lastValidatedAt: (rec == null ? void 0 : rec.lastValidatedAt) ?? null,
      refreshInProgress: this.machine.isBusy,
      stale: opts.stale ?? false,
      lastError: (rec == null ? void 0 : rec.lastError) ?? null,
      authorized: this.gate.allows(identity.scopeIdentity)
    };
  }
  /**
   * Trigger one synchronization attempt for an identity. Single-flight: concurrent calls for the
   * same identity while one is in flight share the SAME promise.
   *
   * Resolves with a {@link SyncResult}; expected failures resolve as `kind: 'failed'` rather than
   * rejecting (so callers branch on the result). Rejects only when disposed.
   */
  sync(identity, opts = {}) {
    if (this.disposed) return Promise.reject(new SyncDisposedError());
    const key = syncIdentityKey(identity);
    const existing = this.inFlight.get(key);
    if (existing) return existing.promise;
    const controller = new AbortController();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener("abort", () => controller.abort(), { once: true });
    }
    const promise = this.runAttempt(identity, controller.signal).finally(() => {
      this.inFlight.delete(key);
    });
    promise.then(
      (result) => {
        if (result.kind === "committed") {
          this.schedulePostPublishGc(identity, result.datasetRevision);
        }
      },
      () => {
      }
    );
    this.inFlight.set(key, { key, controller, promise });
    return promise;
  }
  /** Cancel all in-flight attempts (does not dispose). */
  cancelAll() {
    for (const entry of this.inFlight.values()) entry.controller.abort();
  }
  /** Dispose the coordinator. Idempotent. Cancels in-flight attempts; terminal `disposed` state. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelAll();
    this.gcController.abort();
    if (this.machine.state !== "disposed") {
      try {
        this.machine.transition("disposed", "dispose");
      } catch {
        this.machine.reset("dispose");
        this.machine.transition("disposed", "dispose");
      }
    }
  }
  /**
   * (P06-S3) Await quiescence of post-publish GC: resolves once no GC pass is running and none is
   * pending for any identity. Intended for deterministic tests and orderly shutdown; not required
   * for correctness (the passes are independently safe). Does not start new passes.
   */
  async whenGcIdle() {
    while (this.gcDrainers.size > 0) {
      await Promise.allSettled([...this.gcDrainers]);
    }
  }
  // ---------------------------------------------------------------------------
  // (P06-S3) Post-publish GC scheduling
  // ---------------------------------------------------------------------------
  /**
   * Schedule one coalesced leader-gated GC pass for `identity` after a committed publication.
   * At most one pass runs per identity; if one is already running a single follow-up is queued
   * (dirty flag), so a burst of N commits collapses to ≤ 2 passes — never an unbounded queue.
   */
  schedulePostPublishGc(identity, committedRevision) {
    if (!this.postPublishGc) return;
    if (this.disposed || this.gcController.signal.aborted) return;
    const key = syncIdentityKey(identity);
    const st = this.gcState.get(key) ?? {
      running: false,
      dirty: false,
      latestCommittedRevision: committedRevision
    };
    this.gcState.set(key, st);
    st.latestCommittedRevision = committedRevision;
    if (st.running) {
      st.dirty = true;
      return;
    }
    st.running = true;
    const drainer = this.drainPostPublishGc(identity, key).finally(() => {
      st.running = false;
      this.gcDrainers.delete(drainer);
    });
    this.gcDrainers.add(drainer);
  }
  async drainPostPublishGc(identity, key) {
    var _a, _b, _c;
    const st = this.gcState.get(key);
    for (; ; ) {
      st.dirty = false;
      const ctx = {
        identity,
        ref: { datasetKey: identity.datasetKey, scopeIdentity: identity.scopeIdentity },
        committedRevision: st.latestCommittedRevision,
        at: this.now()
      };
      if (this.gcController.signal.aborted) {
        (_a = this.onPostPublishGc) == null ? void 0 : _a.call(this, { type: "cancelled", identity });
        return;
      }
      try {
        await this.postPublishGc(ctx, this.gcController.signal);
      } catch (error) {
        if (this.gcController.signal.aborted) {
          (_b = this.onPostPublishGc) == null ? void 0 : _b.call(this, { type: "cancelled", identity });
        } else {
          (_c = this.onPostPublishGc) == null ? void 0 : _c.call(this, { type: "failed", identity, error });
        }
      }
      if (!st.dirty) return;
    }
  }
  // ---------------------------------------------------------------------------
  ensureRegistry(identity) {
    const key = syncIdentityKey(identity);
    let rec = this.registry.get(key);
    if (!rec) {
      rec = {
        identity,
        committedRevision: null,
        lastSynchronizedAt: null,
        lastValidatedAt: null,
        lastError: null
      };
      this.registry.set(key, rec);
    }
    return rec;
  }
  async runAttempt(identity, signal) {
    var _a;
    const rec = this.ensureRegistry(identity);
    const ref = { datasetKey: identity.datasetKey, scopeIdentity: identity.scopeIdentity };
    if (!this.gate.allows(identity.scopeIdentity)) {
      this.machine.transition("access-blocked", "access-denied-at-start");
      const at = this.now();
      rec.lastError = { code: "SYNC_ACCESS_BLOCKED", message: "access denied at start" };
      this.machine.reset("access-blocked-settled");
      return { kind: "access-blocked", reason: "access-denied-at-start", at };
    }
    const startEpoch = ((_a = this.gate.currentGrant()) == null ? void 0 : _a.epoch) ?? 0;
    this.machine.transition("checking", "begin");
    let strategy;
    try {
      strategy = this.resolveStrategy(identity);
    } catch (e) {
      return this.fail(rec, e, "no-strategy");
    }
    for (let attempt = 1; ; attempt += 1) {
      if (signal.aborted) return this.settleCancelled(rec);
      if (this.machine.state === "idle") this.machine.transition("checking", "retry");
      try {
        const ctx = this.makeRunContext(ref, identity, strategy.kind, startEpoch, signal, rec);
        const outcome = await strategy.run(ctx);
        if (signal.aborted) return this.settleCancelled(rec);
        if (!this.gate.allows(identity.scopeIdentity) || this.epochChanged(startEpoch)) {
          this.machine.transition("access-blocked", "access-denied-at-commit");
          const at2 = this.now();
          rec.lastError = { code: "SYNC_ACCESS_BLOCKED", message: "access changed before commit" };
          this.machine.reset("access-blocked-settled");
          return { kind: "access-blocked", reason: "access-changed-before-commit", at: at2 };
        }
        const at = this.now();
        if (outcome.kind === "committed") {
          rec.committedRevision = outcome.datasetRevision;
          rec.lastSynchronizedAt = at;
          rec.lastValidatedAt = at;
          rec.lastError = null;
          this.machine.reset("committed");
          return {
            kind: "committed",
            datasetRevision: outcome.datasetRevision,
            via: outcome.via,
            upserts: outcome.upserts,
            deletes: outcome.deletes,
            checkpoint: outcome.checkpoint,
            committedAt: at
          };
        }
        rec.committedRevision = outcome.datasetRevision;
        rec.lastValidatedAt = at;
        rec.lastSynchronizedAt = at;
        rec.lastError = null;
        this.machine.reset("no-change");
        return { kind: "no-change", datasetRevision: outcome.datasetRevision, validatedAt: at };
      } catch (e) {
        if (signal.aborted) return this.settleCancelled(rec);
        if (e instanceof SyncAccessBlockedError) {
          this.machine.transition("access-blocked", "access-blocked-error");
          const at = this.now();
          rec.lastError = { code: e.code, message: e.message };
          this.machine.reset("access-blocked-settled");
          return { kind: "access-blocked", reason: e.message, at };
        }
        if (isAccessObsolete(e)) {
          this.machine.transition("access-blocked", "access-obsolete-at-publish");
          const at = this.now();
          const msg = e instanceof Error ? e.message : String(e);
          rec.lastError = { code: "SYNC_ACCESS_BLOCKED", message: msg };
          this.machine.reset("access-blocked-settled");
          return { kind: "access-blocked", reason: "access-obsolete-at-publish", at };
        }
        if (isRetryable(e)) {
          if (attempt > this.maxRetries) {
            return this.fail(
              rec,
              new SyncBackoffExhaustedError("retry budget exhausted", {
                attempts: attempt - 1,
                lastCode: e.code
              }),
              "backoff-exhausted"
            );
          }
          this.machine.transition("backoff", "retryable");
          try {
            await this.sleep(this.backoff(attempt), signal);
          } catch {
            return this.settleCancelled(rec);
          }
          if (signal.aborted) return this.settleCancelled(rec);
          this.machine.transition("checking", "backoff-elapsed");
          continue;
        }
        return this.fail(rec, e, "strategy-error");
      }
    }
  }
  makeRunContext(ref, identity, policy, epoch, signal, rec) {
    const machine = this.machine;
    const authorization = captureAuthorization(this.gate, identity.scopeIdentity);
    return {
      request: {
        ref,
        identity,
        policy,
        committedRevision: rec.committedRevision,
        checkpoint: void 0,
        etag: null
      },
      signal,
      epoch,
      authorization,
      checkAccess: () => {
        if (signal.aborted) throw new SyncCancelledError();
        if (!this.gate.allows(identity.scopeIdentity) || this.epochChanged(epoch)) {
          throw new SyncAccessBlockedError("access blocked during sync");
        }
      },
      enter: (state, reason) => {
        if (this.disposed) throw new SyncDisposedError();
        machine.transition(state, reason);
      }
    };
  }
  epochChanged(startEpoch) {
    var _a;
    const cur = ((_a = this.gate.currentGrant()) == null ? void 0 : _a.epoch) ?? 0;
    return cur !== startEpoch;
  }
  settleCancelled(rec) {
    this.machine.reset("cancelled");
    if (this.disposed) {
      rec.lastError = { code: "SYNC_DISPOSED", message: "cancelled by disposal" };
      return {
        kind: "failed",
        code: "SYNC_DISPOSED",
        message: "cancelled by disposal",
        activeRevision: rec.committedRevision,
        at: this.now()
      };
    }
    rec.lastError = { code: "SYNC_CANCELLED", message: "cancelled" };
    return {
      kind: "failed",
      code: "SYNC_CANCELLED",
      message: "cancelled",
      activeRevision: rec.committedRevision,
      at: this.now()
    };
  }
  fail(rec, e, reason) {
    const code = e instanceof DataHubError ? e.code : void 0;
    const message = e instanceof Error ? e.message : String(e);
    rec.lastError = { code, message };
    if (this.machine.state !== "idle" && this.machine.state !== "disposed") {
      try {
        this.machine.reset(reason);
      } catch {
      }
    }
    return { kind: "failed", code, message, activeRevision: rec.committedRevision, at: this.now() };
  }
}
async function readCommitted(installer, ref) {
  const manifest = await installer.getActive(ref);
  if (!manifest) {
    return { revision: null, checkpoint: null, etag: null, createdAt: null };
  }
  const checkpointRaw = manifest.checkpoint;
  return {
    revision: manifest.datasetRevision,
    checkpoint: checkpointRaw && typeof checkpointRaw === "object" ? checkpointRaw : null,
    etag: manifest.etag ?? null,
    createdAt: manifest.createdAt ?? null
  };
}
async function installSnapshot(ctx, installer, ref, response) {
  ctx.enter("downloading", "snapshot");
  ctx.checkAccess();
  ctx.enter("applying", "snapshot");
  ctx.checkAccess();
  ctx.enter("publishing", "snapshot");
  const result = await installer.install(ref, response.chunks, {
    checkpoint: response.checkpoint,
    etag: response.etag,
    authorization: ctx.authorization
  });
  return { kind: "committed", via: "full-snapshot", datasetRevision: result.datasetRevision };
}
async function applyDeltaOrResync(ctx, deps, ref, committed, response) {
  if (response.kind === "no-change") {
    return committed.revision !== null ? { kind: "no-change", datasetRevision: committed.revision } : { kind: "no-change", datasetRevision: 0 };
  }
  if (response.kind === "resync-required") {
    const snap = await deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, deps.installer, ref, snap);
  }
  if (committed.revision === null || response.baseRevision !== committed.revision) {
    const snap = await deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, deps.installer, ref, snap);
  }
  ctx.enter("downloading", "delta");
  ctx.checkAccess();
  ctx.enter("applying", "delta");
  ctx.checkAccess();
  ctx.enter("publishing", "delta");
  const result = await deps.installer.applyDelta(ref, response.ops, {
    baseRevision: committed.revision,
    checkpoint: response.checkpoint,
    etag: response.etag,
    authorization: ctx.authorization
  });
  return {
    kind: "committed",
    via: "delta",
    datasetRevision: result.datasetRevision,
    upserts: result.upserts,
    deletes: result.deletes,
    checkpoint: response.checkpoint
  };
}
class SnapshotOncePolicy {
  constructor(deps) {
    this.deps = deps;
    this.kind = "snapshot-once";
  }
  async run(ctx) {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);
    if (committed.revision !== null) {
      return { kind: "no-change", datasetRevision: committed.revision };
    }
    const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, this.deps.installer, ref, snap);
  }
}
class SnapshotTtlPolicy {
  constructor(deps) {
    this.deps = deps;
    this.kind = "snapshot-ttl";
    this.now = deps.now ?? (() => Date.now());
  }
  async run(ctx) {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);
    const fresh = committed.revision !== null && committed.createdAt !== null && this.now() - committed.createdAt < this.deps.ttlMs;
    if (fresh) {
      return { kind: "no-change", datasetRevision: committed.revision };
    }
    const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
    return installSnapshot(ctx, this.deps.installer, ref, snap);
  }
}
class ConditionalSnapshotPolicy {
  constructor(deps) {
    this.deps = deps;
    this.kind = "conditional-snapshot";
  }
  async run(ctx) {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);
    if (committed.revision === null) {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    ctx.enter("checking", "conditional");
    const res = await this.deps.backend.fetchConditional(ref, committed.etag, ctx.signal);
    if (res.kind === "not-modified") {
      return { kind: "no-change", datasetRevision: committed.revision };
    }
    if (res.kind === "cannot-validate") {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    return installSnapshot(ctx, this.deps.installer, ref, res);
  }
}
class IncrementalSincePolicy {
  constructor(deps) {
    this.deps = deps;
    this.kind = "incremental-since";
    this.maxPages = Math.max(1, deps.maxPages ?? 1e4);
  }
  async run(ctx) {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);
    if (committed.revision === null) {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    ctx.enter("checking", "incremental");
    const first = await this.deps.backend.fetchIncremental(ref, committed.checkpoint, ctx.signal, null);
    if (first.kind === "no-change") {
      return { kind: "no-change", datasetRevision: committed.revision };
    }
    if (first.kind === "resync-required") {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    if (first.kind === "snapshot") {
      return installSnapshot(ctx, this.deps.installer, ref, first);
    }
    return this.applyChangeInterval(ctx, ref, committed, first);
  }
  /**
   * Fetch all pages of one change interval, enforcing page-consistency (same `intervalId` and
   * `fromCheckpoint`) and accumulating upserts/deletes, then apply atomically and commit the
   * terminal `toCheckpoint`. The checkpoint cannot advance before the final page is applied and
   * published.
   */
  async applyChangeInterval(ctx, ref, committed, first) {
    const expectedFrom = first.fromCheckpoint;
    const intervalId = first.intervalId;
    const upserts = [];
    const deletes = [];
    let upsertCount = 0;
    let deleteCount = 0;
    let page = first;
    let pages = 0;
    for (; ; ) {
      pages += 1;
      if (pages > this.maxPages) {
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
      if (page.intervalId !== intervalId || page.fromCheckpoint !== expectedFrom) {
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
      for (const u of page.upserts) {
        upserts.push({ op: "upsert", key: u.key, value: u.value });
        upsertCount += 1;
      }
      for (const d of page.deletes) {
        deletes.push({ op: "delete", key: d.key });
        deleteCount += 1;
      }
      if (!page.hasMore) break;
      if (!page.nextCursor) {
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
      ctx.enter("downloading", "incremental-page");
      page = await this.deps.backend.fetchIncremental(
        ref,
        committed.checkpoint,
        ctx.signal,
        page.nextCursor
      );
      if (page.kind !== "changes") {
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
    }
    const ops = [...upserts, ...deletes];
    if (ops.length === 0 && !page.toCheckpoint) {
      return { kind: "no-change", datasetRevision: committed.revision };
    }
    ctx.checkAccess();
    ctx.enter("downloading", "incremental-changes");
    ctx.checkAccess();
    ctx.enter("applying", "incremental-changes");
    ctx.checkAccess();
    ctx.enter("publishing", "incremental-changes");
    const result = await this.deps.installer.applyDelta(ref, ops, {
      baseRevision: committed.revision,
      checkpoint: page.toCheckpoint,
      etag: page.etag,
      authorization: ctx.authorization
    });
    return {
      kind: "committed",
      via: "delta",
      datasetRevision: result.datasetRevision,
      upserts: upsertCount,
      deletes: deleteCount,
      checkpoint: page.toCheckpoint
    };
  }
}
class VersionedDeltaPolicy {
  constructor(deps) {
    this.deps = deps;
    this.kind = "versioned-delta";
  }
  async run(ctx) {
    const ref = ctx.request.ref;
    const committed = await readCommitted(this.deps.installer, ref);
    if (committed.revision === null) {
      const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
      return installSnapshot(ctx, this.deps.installer, ref, snap);
    }
    ctx.enter("checking", "versioned-delta");
    let res;
    try {
      res = await this.deps.backend.fetchVersionedDelta(
        ref,
        committed.revision,
        committed.checkpoint,
        ctx.signal
      );
    } catch (e) {
      if (e instanceof SyncRevisionConflictError) {
        const snap = await this.deps.backend.fetchSnapshot(ref, ctx.signal);
        return installSnapshot(ctx, this.deps.installer, ref, snap);
      }
      throw e;
    }
    return applyDeltaOrResync(ctx, this.deps, ref, committed, res);
  }
}
function makeStrategyResolver(deps, resolveConfig2) {
  return (identity) => {
    const config = resolveConfig2(identity);
    return makePolicy(config, deps);
  };
}
function makePolicy(config, deps) {
  switch (config.kind) {
    case "snapshot-once":
      return new SnapshotOncePolicy(deps);
    case "snapshot-ttl":
      return new SnapshotTtlPolicy({ ...deps, ttlMs: config.ttlMs ?? 0 });
    case "conditional-snapshot":
      return new ConditionalSnapshotPolicy(deps);
    case "incremental-since":
      return new IncrementalSincePolicy(deps);
    case "versioned-delta":
      return new VersionedDeltaPolicy(deps);
    default: {
      const _exhaustive = config.kind;
      throw new Error(`unknown sync policy: ${String(_exhaustive)}`);
    }
  }
}
const PROTOCOL_VERSION = 1;
const HEADERS = {
  /** Client → server: the checkpoint cursor to fetch changes from. */
  SINCE_CURSOR: "x-sync-since",
  /** Client → server: the dataset definition version. */
  DEFINITION_VERSION: "x-dataset-definition",
  /** Client → server: the page cursor for a paginated change interval. */
  PAGE_CURSOR: "x-sync-cursor",
  /** Server → client: the dataset revision this response represents. */
  DATASET_REVISION: "x-dataset-revision",
  /** Server → client: the change interval id (must be stable across pages). */
  INTERVAL_ID: "x-sync-interval",
  /** Server → client: `1` if more pages, `0` otherwise. */
  HAS_MORE: "x-sync-has-more",
  /** Server → client: the checkpoint cursor after this interval completes. */
  TO_CURSOR: "x-sync-to",
  /** Server → client: the from-checkpoint the server bound this page to (echo). */
  FROM_CURSOR: "x-sync-from",
  /** Standard representation validator (possibly weak). */
  ETAG: "etag",
  /** Standard conditional request header. */
  IF_NONE_MATCH: "if-none-match"
};
function snapshotPath(scope, dataset) {
  return `/datasets/${encodeURIComponent(scope)}/${encodeURIComponent(dataset)}/snapshot`;
}
function incrementalPath(scope, dataset) {
  return `/datasets/${encodeURIComponent(scope)}/${encodeURIComponent(dataset)}/changes`;
}
function deltaPath(scope, dataset) {
  return `/datasets/${encodeURIComponent(scope)}/${encodeURIComponent(dataset)}/delta`;
}
function isObj(x) {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function requireString(o, field, ctx) {
  const v = o[field];
  if (typeof v !== "string" || v.length === 0) {
    throw new SyncProtocolError(`malformed protocol: ${ctx}.${field} must be a non-empty string`, {
      field,
      context: ctx
    });
  }
  return v;
}
function requireNumber(o, field, ctx) {
  const v = o[field];
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new SyncProtocolError(`malformed protocol: ${ctx}.${field} must be a finite number`, {
      field,
      context: ctx
    });
  }
  return v;
}
function optionalString(o, field) {
  const v = o[field];
  if (v === void 0 || v === null) return void 0;
  if (typeof v !== "string") {
    throw new SyncProtocolError(`malformed protocol: ${field} must be a string`, { field });
  }
  return v;
}
function requireArray(o, field, ctx) {
  const v = o[field];
  if (!Array.isArray(v)) {
    throw new SyncProtocolError(`malformed protocol: ${ctx}.${field} must be an array`, {
      field,
      context: ctx
    });
  }
  return v;
}
function validateEnvelope(input) {
  if (!isObj(input)) {
    throw new SyncProtocolError("malformed protocol: response body is not an object");
  }
  const version = input["protocolVersion"];
  if (version !== PROTOCOL_VERSION) {
    throw new SyncProtocolError("unsupported protocol version", {
      got: version,
      expected: PROTOCOL_VERSION
    });
  }
  const type = input["type"];
  if (typeof type !== "string") {
    throw new SyncProtocolError("malformed protocol: missing discriminator `type`");
  }
  return { body: input, type };
}
function validateOps(arr, ctx) {
  return arr.map((raw, i) => {
    if (!isObj(raw)) {
      throw new SyncProtocolError(`malformed protocol: ${ctx}[${i}] is not an object`);
    }
    const op = raw["op"];
    if (op !== "upsert" && op !== "delete") {
      throw new SyncProtocolError(`malformed protocol: ${ctx}[${i}].op is invalid`, {
        op: String(op)
      });
    }
    const key = requireString(raw, "key", `${ctx}[${i}]`);
    const opId = optionalString(raw, "opId");
    if (op === "upsert") {
      return { op: "upsert", key, value: raw["value"], opId };
    }
    return { op: "delete", key, opId };
  });
}
function validateSnapshotBody(input) {
  const { body, type } = validateEnvelope(input);
  if (type !== "snapshot") {
    throw new SyncProtocolError(`malformed protocol: expected snapshot, got ${type}`, { type });
  }
  const datasetRevision = requireNumber(body, "datasetRevision", "snapshot");
  const rawChunks = requireArray(body, "chunks", "snapshot");
  const chunks = rawChunks.map((c, i) => {
    if (!isObj(c)) throw new SyncProtocolError(`malformed protocol: snapshot.chunks[${i}] not an object`);
    const index = requireNumber(c, "index", `snapshot.chunks[${i}]`);
    const records = requireArray(c, "records", `snapshot.chunks[${i}]`).map((r, j) => {
      if (!isObj(r)) throw new SyncProtocolError(`malformed protocol: record[${i}][${j}] not an object`);
      return { key: requireString(r, "key", `record[${i}][${j}]`), value: r["value"] };
    });
    return { index, records };
  });
  const toCursor = optionalString(body, "toCursor");
  return { protocolVersion: PROTOCOL_VERSION, type: "snapshot", datasetRevision, chunks, toCursor };
}
function validateChangesBody(input) {
  const { body, type } = validateEnvelope(input);
  if (type !== "changes") {
    throw new SyncProtocolError(`malformed protocol: expected changes, got ${type}`, { type });
  }
  const intervalId = requireString(body, "intervalId", "changes");
  const fromCursor = requireString(body, "fromCursor", "changes");
  const ops = validateOps(requireArray(body, "ops", "changes"), "changes.ops");
  const hasMore = body["hasMore"];
  if (typeof hasMore !== "boolean") {
    throw new SyncProtocolError("malformed protocol: changes.hasMore must be a boolean");
  }
  const nextCursor = optionalString(body, "nextCursor");
  const toCursor = optionalString(body, "toCursor");
  if (hasMore && !nextCursor) {
    throw new SyncProtocolError("malformed protocol: changes.hasMore=true requires nextCursor");
  }
  if (!hasMore && !toCursor) {
    throw new SyncProtocolError("malformed protocol: terminal changes page requires toCursor");
  }
  const targetRevision = body["targetRevision"] === void 0 ? void 0 : requireNumber(body, "targetRevision", "changes");
  return {
    protocolVersion: PROTOCOL_VERSION,
    type: "changes",
    intervalId,
    fromCursor,
    targetRevision,
    ops,
    hasMore,
    nextCursor,
    toCursor
  };
}
function validateDeltaBody(input) {
  const { body, type } = validateEnvelope(input);
  if (type !== "delta") {
    throw new SyncProtocolError(`malformed protocol: expected delta, got ${type}`, { type });
  }
  const baseRevision = requireNumber(body, "baseRevision", "delta");
  const ops = validateOps(requireArray(body, "ops", "delta"), "delta.ops");
  const toCursor = optionalString(body, "toCursor");
  const targetRevision = body["targetRevision"] === void 0 ? void 0 : requireNumber(body, "targetRevision", "delta");
  return { protocolVersion: PROTOCOL_VERSION, type: "delta", baseRevision, targetRevision, ops, toCursor };
}
function validateNoChangeBody(input) {
  const { body, type } = validateEnvelope(input);
  if (type !== "no-change") {
    throw new SyncProtocolError(`malformed protocol: expected no-change, got ${type}`, { type });
  }
  return { protocolVersion: PROTOCOL_VERSION, type: "no-change", toCursor: optionalString(body, "toCursor") };
}
function validateResyncBody(input) {
  const { body, type } = validateEnvelope(input);
  if (type !== "resync-required") {
    throw new SyncProtocolError(`malformed protocol: expected resync-required, got ${type}`, { type });
  }
  return {
    protocolVersion: PROTOCOL_VERSION,
    type: "resync-required",
    reason: requireString(body, "reason", "resync-required")
  };
}
function chunksFromWire(body) {
  return body.chunks.map((c) => ({
    index: c.index,
    records: c.records.map((r) => ({ key: r.key, value: r.value }))
  }));
}
function bodyOf(res) {
  const b = res.body;
  if (typeof b === "string") {
    try {
      return JSON.parse(b);
    } catch {
      throw new SyncProtocolError("malformed protocol: response body is not valid JSON");
    }
  }
  return b;
}
class HostTransportBackend {
  constructor(opts) {
    this.transport = opts.transport;
    this.definitionVersion = opts.definitionVersion;
    this.baseUrl = opts.baseUrl ?? "";
  }
  async request(ref, path, headers, signal) {
    if (signal.aborted) throw new SyncNetworkError("request aborted before send");
    try {
      return await this.transport.request({
        url: `${this.baseUrl}${path}`,
        method: "GET",
        headers: { ...headers },
        signal
      });
    } catch (e) {
      if (signal.aborted) throw new SyncNetworkError("request aborted during transport", { cause: e });
      throw new SyncNetworkError("transport request failed", { cause: e });
    }
  }
  /** Map a non-2xx, non-304 status to a structured domain error/response. */
  classifyStatus(res, allow304) {
    if (res.status === 304 && allow304) return "not-modified";
    if (res.status === 401) {
      throw new SyncAccessBlockedError("authorization required (401); host must authenticate", {
        status: 401
      });
    }
    if (res.status === 403) {
      throw new SyncAccessBlockedError("forbidden (403); failing closed", { status: 403 });
    }
    if (res.status === 409) return "resync";
    if (res.status >= 200 && res.status < 300) return "ok";
    throw new SyncProtocolError(`unexpected HTTP status ${res.status}`, { status: res.status });
  }
  commonHeaders() {
    return { [HEADERS.DEFINITION_VERSION]: this.definitionVersion };
  }
  async fetchSnapshot(ref, signal) {
    const res = await this.request(
      ref,
      snapshotPath(ref.scopeIdentity, ref.datasetKey),
      this.commonHeaders(),
      signal
    );
    const kind = this.classifyStatus(
      res,
      /*allow304*/
      false
    );
    if (kind === "resync") {
      throw new SyncProtocolError("unexpected 409 on snapshot request", { status: 409 });
    }
    const body = validateSnapshotBody(bodyOf(res));
    return {
      kind: "snapshot",
      chunks: chunksFromWire(body),
      checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.datasetRevision } : void 0,
      etag: res.etag,
      datasetRevision: body.datasetRevision
    };
  }
  async fetchConditional(ref, ifNoneMatch, signal) {
    const headers = this.commonHeaders();
    if (ifNoneMatch) headers[HEADERS.IF_NONE_MATCH] = ifNoneMatch;
    const res = await this.request(
      ref,
      snapshotPath(ref.scopeIdentity, ref.datasetKey),
      headers,
      signal
    );
    const kind = this.classifyStatus(
      res,
      /*allow304*/
      true
    );
    if (kind === "not-modified") {
      return { kind: "not-modified", etag: res.etag ?? ifNoneMatch ?? void 0 };
    }
    if (kind === "resync") {
      throw new SyncProtocolError("unexpected 409 on conditional request", { status: 409 });
    }
    const body = validateSnapshotBody(bodyOf(res));
    return {
      kind: "snapshot",
      chunks: chunksFromWire(body),
      checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.datasetRevision } : void 0,
      etag: res.etag,
      datasetRevision: body.datasetRevision
    };
  }
  async fetchIncremental(ref, since, signal, cursor) {
    const headers = this.commonHeaders();
    if (since == null ? void 0 : since.cursor) headers[HEADERS.SINCE_CURSOR] = since.cursor;
    if (cursor) headers[HEADERS.PAGE_CURSOR] = cursor;
    const res = await this.request(
      ref,
      incrementalPath(ref.scopeIdentity, ref.datasetKey),
      headers,
      signal
    );
    const kind = this.classifyStatus(
      res,
      /*allow304*/
      true
    );
    if (kind === "not-modified") {
      return { kind: "no-change", checkpoint: since ?? void 0 };
    }
    if (kind === "resync") {
      return { kind: "resync-required", reason: "server 409 conflict" };
    }
    const raw = bodyOf(res);
    const envelope = typeof raw === "object" && raw !== null ? raw : {};
    switch (envelope.type) {
      case "no-change":
        return { kind: "no-change", checkpoint: since ?? void 0 };
      case "resync-required":
        return { kind: "resync-required", reason: validateResyncBody(raw).reason };
      case "snapshot": {
        const body = validateSnapshotBody(raw);
        return {
          kind: "snapshot",
          chunks: chunksFromWire(body),
          checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.datasetRevision } : void 0,
          etag: res.etag,
          datasetRevision: body.datasetRevision
        };
      }
      case "changes":
        return this.toChanges(validateChangesBody(raw), res.etag);
      default:
        throw new SyncProtocolError("malformed protocol: unknown incremental response type", {
          type: String(envelope.type)
        });
    }
  }
  toChanges(body, etag) {
    const upserts = [];
    const deletes = [];
    for (const op of body.ops) {
      if (op.op === "upsert") upserts.push({ op: "upsert", key: op.key, value: op.value, opId: op.opId });
      else deletes.push({ op: "delete", key: op.key, opId: op.opId });
    }
    return {
      kind: "changes",
      intervalId: body.intervalId,
      fromCheckpoint: body.fromCursor,
      targetRevision: body.targetRevision,
      upserts,
      deletes,
      hasMore: body.hasMore,
      nextCursor: body.nextCursor,
      toCheckpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.targetRevision } : void 0,
      etag
    };
  }
  async fetchVersionedDelta(ref, baseRevision, since, signal) {
    const headers = this.commonHeaders();
    headers[HEADERS.DATASET_REVISION] = String(baseRevision);
    if (since == null ? void 0 : since.cursor) headers[HEADERS.SINCE_CURSOR] = since.cursor;
    const res = await this.request(
      ref,
      deltaPath(ref.scopeIdentity, ref.datasetKey),
      headers,
      signal
    );
    const kind = this.classifyStatus(
      res,
      /*allow304*/
      true
    );
    if (kind === "not-modified") {
      return { kind: "no-change", checkpoint: since ?? void 0 };
    }
    if (kind === "resync") {
      return { kind: "resync-required", reason: "server 409 conflict/gap" };
    }
    const raw = bodyOf(res);
    const envelope = typeof raw === "object" && raw !== null ? raw : {};
    switch (envelope.type) {
      case "no-change":
        return { kind: "no-change", checkpoint: since ?? void 0 };
      case "resync-required":
        return { kind: "resync-required", reason: validateResyncBody(raw).reason };
      case "delta": {
        const body = validateDeltaBody(raw);
        const ops = body.ops.map(
          (o) => o.op === "upsert" ? { op: "upsert", key: o.key, value: o.value } : { op: "delete", key: o.key }
        );
        return {
          kind: "delta",
          baseRevision: body.baseRevision,
          ops,
          checkpoint: body.toCursor ? { cursor: body.toCursor, baseRevision: body.targetRevision } : void 0,
          etag: res.etag,
          targetRevision: body.targetRevision
        };
      }
      default:
        throw new SyncProtocolError("malformed protocol: unknown delta response type", {
          type: String(envelope.type)
        });
    }
  }
}
function datasetScopeKey(ref) {
  return `${ref.scopeIdentity}\0${ref.datasetKey}`;
}
class RevisionTracker {
  constructor(opts = {}) {
    this.active = /* @__PURE__ */ new Map();
    this.stats = { advanced: 0, held: 0 };
    this.onChange = opts.onChange;
  }
  /** The last observed active revision for a dataset, or null if never observed. */
  current(ref) {
    return this.active.get(datasetScopeKey(ref)) ?? null;
  }
  /**
   * Record the active revision (e.g. after a sync commit). Returns whether it advanced past the
   * previously-observed revision. A `null` observation (no published revision) clears the record
   * without firing an advance.
   */
  observe(ref, revision) {
    const key = datasetScopeKey(ref);
    const previous = this.active.get(key) ?? null;
    if (revision === null) {
      this.active.delete(key);
      const obs2 = { previous, active: previous ?? 0, advanced: false };
      return obs2;
    }
    const advanced = previous === null || revision > previous;
    this.active.set(key, revision);
    if (advanced) this.stats.advanced += 1;
    else this.stats.held += 1;
    const obs = { previous, active: revision, advanced };
    if (advanced && this.onChange) this.onChange(ref, obs);
    return obs;
  }
  /** True if an artifact pinned to `artifactRevision` is stale vs. the observed active revision. */
  isStale(ref, artifactRevision) {
    const current = this.current(ref);
    if (current === null) return false;
    return artifactRevision !== current;
  }
}
class IncompatibleRevisionError extends Error {
  constructor(message, details) {
    super(message);
    this.details = details;
    this.code = "INCOMPATIBLE_REVISION";
    this.name = "IncompatibleRevisionError";
  }
}
function assertRevisionMatches(kind, expected, actual) {
  if (expected === null || actual === null || expected !== actual) {
    throw new IncompatibleRevisionError(
      `cannot combine ${kind} data across revisions (expected ${String(expected)}, got ${String(actual)})`,
      { artifactRevision: actual, activeRevision: expected, kind }
    );
  }
}
function assertConsistentRevisions(parts) {
  if (parts.length === 0) return;
  const first = parts[0];
  for (let i = 1; i < parts.length; i += 1) {
    const p = parts[i];
    if (p.revision !== first.revision || p.revision === null) {
      throw new IncompatibleRevisionError(
        `inconsistent revisions across ${first.kind}/${p.kind} (${String(first.revision)} vs ${String(p.revision)})`,
        { artifactRevision: p.revision, activeRevision: first.revision, kind: p.kind }
      );
    }
  }
}
class RevisionChangedSignal {
  constructor() {
    this.listeners = /* @__PURE__ */ new Set();
    this.tracker = new RevisionTracker({
      onChange: (ref, obs) => {
        for (const l of this.listeners) l(ref, obs);
      }
    });
  }
  /** Subscribe; returns an unsubscribe fn. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  /** Record a sync commit / observed active revision (fires subscribers only when it advances). */
  observe(ref, revision) {
    return this.tracker.observe(ref, revision);
  }
}
function refSyncIdentityKey(ref, definitionVersion) {
  return syncIdentityKey({ ...ref, definitionVersion });
}
const CHANGE_EVENT_NAME = "dataset-change";
function parseChangeNotification(raw) {
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new SyncProtocolError("SSE notification is not valid JSON", { raw });
  }
  if (typeof body !== "object" || body === null) {
    throw new SyncProtocolError("SSE notification must be a JSON object", { raw });
  }
  const b = body;
  const event = b.event;
  if (event !== "revision-changed" && event !== "deleted") {
    throw new SyncProtocolError("SSE notification has unknown event type", { event });
  }
  const scopeIdentity = b.scopeIdentity;
  const datasetKey = b.datasetKey;
  const revision = b.revision;
  if (typeof scopeIdentity !== "string" || scopeIdentity.length === 0) {
    throw new SyncProtocolError("SSE notification missing scopeIdentity", { scopeIdentity });
  }
  if (typeof datasetKey !== "string" || datasetKey.length === 0) {
    throw new SyncProtocolError("SSE notification missing datasetKey", { datasetKey });
  }
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
    throw new SyncProtocolError("SSE notification has invalid revision", { revision });
  }
  return { event, scopeIdentity, datasetKey, revision };
}
class ServerSentNotifications {
  constructor(opts) {
    this.listener = (ev) => this.handleMessage(ev);
    this.cancelPendingReopen = null;
    this.closed = false;
    this.stats = { delivered: 0, filtered: 0, malformed: 0 };
    this.source = opts.source;
    this.gate = opts.gate;
    this.onNotify = opts.onNotify;
    this.onMalformed = opts.onMalformed;
    this.onFiltered = opts.onFiltered;
    this.reconnect = opts.reconnect;
    this.source.addEventListener(CHANGE_EVENT_NAME, this.listener);
  }
  /** Detach listeners and close the source. Idempotent. */
  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.cancelPendingReopen) {
      this.cancelPendingReopen();
      this.cancelPendingReopen = null;
    }
    try {
      this.source.removeEventListener(CHANGE_EVENT_NAME, this.listener);
    } finally {
      this.source.close();
    }
  }
  handleMessage(ev) {
    var _a, _b, _c;
    if (this.closed) return;
    const data = ev == null ? void 0 : ev.data;
    if (typeof data !== "string") {
      this.stats.malformed += 1;
      (_a = this.onMalformed) == null ? void 0 : _a.call(this, "", new SyncProtocolError("SSE message has non-string data"));
      return;
    }
    let n;
    try {
      n = parseChangeNotification(data);
    } catch (e) {
      this.stats.malformed += 1;
      (_b = this.onMalformed) == null ? void 0 : _b.call(this, data, e);
      return;
    }
    if (!this.gate.allows(n.scopeIdentity)) {
      this.stats.filtered += 1;
      (_c = this.onFiltered) == null ? void 0 : _c.call(this, n);
      return;
    }
    this.stats.delivered += 1;
    this.onNotify(n);
  }
}
const defaultSchedule$1 = (delayMs, fn) => setTimeout(fn, delayMs);
const defaultCancel$1 = (handle) => clearTimeout(handle);
class SyncTriggerScheduler {
  constructor(opts) {
    this.timer = null;
    this.started = false;
    this.disposed = false;
    this.inFlight = /* @__PURE__ */ new Set();
    this.log = [];
    this.stats = { manual: 0, interval: 0, online: 0, sse: 0, initial: 0 };
    this.coordinator = opts.coordinator;
    this.gate = opts.gate;
    this.targets = opts.targets;
    this.intervalMs = Math.max(0, opts.intervalMs ?? 0);
    this.syncOnStart = opts.syncOnStart ?? false;
    this.schedule = opts.schedule ?? defaultSchedule$1;
    this.cancelFn = opts.cancel ?? defaultCancel$1;
    this.onCommitted = opts.onCommitted;
    this.onSkipped = opts.onSkipped;
    this.isOnline = opts.isOnline ?? (() => true);
  }
  get isStarted() {
    return this.started && !this.disposed;
  }
  /** Resolve once all scheduler-initiated work (interval / sync-on-start) has settled. */
  async settled() {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
  }
  /** Start the scheduler: optionally sync-once, then begin interval polling. Idempotent. */
  start() {
    if (this.started || this.disposed) return;
    this.started = true;
    if (this.syncOnStart) {
      for (const t of this.targets) this.track(this.trigger(t.identity, "initial"));
    }
    this.armInterval();
  }
  /** Stop polling (in-flight attempts are NOT cancelled; use coordinator.cancelAll for that). */
  stop() {
    this.started = false;
    this.clearTimer();
  }
  /** Dispose: stop polling and release. Idempotent. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
  }
  /** A connectivity-regained event: sync every target once. */
  onOnline() {
    return this.runAll(this.targets.map((t) => () => this.trigger(t.identity, "online")));
  }
  /** A manual refresh of one identity (by key) or all targets. */
  refresh(identity) {
    if (identity) return this.runAll([() => this.trigger(identity, "manual")]);
    return this.runAll(this.targets.map((t) => () => this.trigger(t.identity, "manual")));
  }
  /**
   * Handle an SSE change notification: trigger a sync for the matching target. The pushed
   * `revision` is a HINT only — we reconcile through the coordinator and let it decide. If no
   * target matches the notification's scope+dataset, it is a no-op (recorded as skipped).
   */
  onNotify(n) {
    const match = this.targets.find(
      (t) => t.identity.scopeIdentity === n.scopeIdentity && t.identity.datasetKey === n.datasetKey
    );
    if (!match) {
      this.record({
        identity: { scopeIdentity: n.scopeIdentity, datasetKey: n.datasetKey, definitionVersion: "?" },
        cause: "sse",
        outcome: "skipped",
        reason: "no-matching-target"
      });
      return Promise.resolve([]);
    }
    return this.runAll([() => this.trigger(match.identity, "sse")]);
  }
  async runAll(runs) {
    const batches = await Promise.all(runs.map((run) => run()));
    const out = [];
    for (const batch of batches) out.push(...batch);
    return out;
  }
  /**
   * Run one trigger for an identity: access pre-filter, then single-flight sync via the
   * coordinator. Never rejects for expected failures (they resolve as `SyncResult`), and never
   * throws when the scheduler is stopped/disposed (returns an empty list).
   */
  async trigger(identity, cause) {
    var _a, _b, _c, _d;
    if (this.disposed) {
      this.record({ identity, cause, outcome: "skipped", reason: "disposed" });
      return [];
    }
    if (cause !== "online" && !this.isOnline()) {
      this.record({ identity, cause, outcome: "skipped", reason: "offline" });
      (_a = this.onSkipped) == null ? void 0 : _a.call(this, identity, cause, "offline");
      return [];
    }
    if (!this.gate.allows(identity.scopeIdentity)) {
      this.record({ identity, cause, outcome: "skipped", reason: "access-blocked" });
      (_b = this.onSkipped) == null ? void 0 : _b.call(this, identity, cause, "access-blocked");
      return [];
    }
    this.record({ identity, cause, outcome: "requested" });
    this.stats[cause] += 1;
    let result;
    try {
      result = await this.coordinator.sync(identity);
    } catch {
      (_c = this.onSkipped) == null ? void 0 : _c.call(this, identity, cause, "coordinator-disposed");
      return [];
    }
    if (result.kind === "committed" || result.kind === "no-change") {
      (_d = this.onCommitted) == null ? void 0 : _d.call(this, identity, result);
    }
    return [result];
  }
  // ---------------------------------------------------------------------------
  armInterval() {
    if (this.intervalMs <= 0 || !this.started || this.disposed) return;
    this.timer = this.schedule(this.intervalMs, () => {
      this.timer = null;
      if (!this.started || this.disposed) return;
      for (const t of this.targets) {
        if (t.auto === false) continue;
        this.track(this.trigger(t.identity, "interval"));
      }
      this.armInterval();
    });
  }
  /** Track a fire-and-forget promise so {@link settled} can await it. */
  track(p) {
    this.inFlight.add(p);
    void p.finally(() => this.inFlight.delete(p));
  }
  clearTimer() {
    if (this.timer !== null) {
      this.cancelFn(this.timer);
      this.timer = null;
    }
  }
  record(rec) {
    this.log.push(rec);
    if (this.log.length > 256) this.log.shift();
  }
}
function identityToRef(identity) {
  return { scopeIdentity: identity.scopeIdentity, datasetKey: identity.datasetKey };
}
function observeRevisionOnCommit(signal) {
  return (identity, result) => {
    const revision = result.kind === "committed" || result.kind === "no-change" ? result.datasetRevision : null;
    if (revision === null) return;
    signal.observe(identityToRef(identity), revision);
  };
}
function accessStatus(gate, scopeIdentity) {
  const state = gate.currentState();
  if (state === "revoked") return "revoked";
  if (state === "locked") return "locked";
  return gate.allows(scopeIdentity) ? "authorized" : "locked";
}
function assessFreshness(input) {
  const { state, now, access, connectivity, options } = input;
  const canSync = access === "authorized" && connectivity === "online";
  const committedAt = state.lastSynchronizedAt ?? state.lastValidatedAt ?? null;
  const ageMs = committedAt === null ? Infinity : Math.max(0, now - committedAt);
  const ttl = options.ttlMs ?? options.maxStalenessMs;
  const stale = committedAt === null ? true : ageMs > ttl;
  let servability;
  if (access !== "authorized") {
    servability = "access-blocked";
  } else if (state.committedRevision === null) {
    servability = "empty";
  } else if (!stale) {
    servability = "fresh";
  } else if (options.offlinePolicy === "bounded-offline" && ageMs <= options.maxStalenessMs) {
    servability = "stale-served";
  } else {
    servability = "stale-refused";
  }
  return {
    identity: state.identity,
    access,
    connectivity,
    refreshInProgress: state.refreshInProgress,
    stale,
    ageMs,
    committedRevision: state.committedRevision,
    servability,
    canSync,
    lastError: state.lastError
  };
}
class FreshnessMonitor {
  constructor(opts) {
    this.connectivityState = "online";
    this.gate = opts.gate;
    this.options = opts.options;
    this.now = opts.now ?? (() => Date.now());
    this.onReconnect = opts.onReconnect;
  }
  get connectivity() {
    return this.connectivityState;
  }
  /** Host reports a connectivity transition. Fires `onReconnect` only on offline → online. */
  setConnectivity(next) {
    var _a;
    const prev = this.connectivityState;
    this.connectivityState = next;
    if (prev === "offline" && next === "online") (_a = this.onReconnect) == null ? void 0 : _a.call(this);
  }
  /** Resolve the full view for a raw freshness state (pure; see {@link assessFreshness}). */
  view(state) {
    const access = accessStatus(this.gate, state.identity.scopeIdentity);
    return assessFreshness({
      state,
      now: this.now(),
      access,
      connectivity: this.connectivityState,
      options: this.options
    });
  }
}
class TabLocks {
  constructor(locks, identity) {
    this.locks = locks;
    this.identity = identity;
  }
  get mode() {
    return this.locks ? "web-locks" : "degraded";
  }
  lockName(kind) {
    return `sm:${kind}:${this.identity}`;
  }
  /**
   * Run `fn` while holding an **exclusive** lock named `kind` for this identity. With Web Locks this
   * serializes across tabs; without it, `fn` runs directly (correct, just unserialized). The lock is
   * released when `fn` settles or `signal` aborts.
   */
  async exclusive(kind, fn, opts = {}) {
    if (!this.locks) return fn();
    return this.locks.request(
      this.lockName(kind),
      { mode: "exclusive", signal: opts.signal },
      () => fn()
    );
  }
  /**
   * Run `fn` while holding a **shared** lock (`sm:read`) — advisory: lets GC observe an in-progress
   * pinned read. Degrades to running `fn` directly.
   */
  async shared(fn, opts = {}) {
    if (!this.locks) return fn();
    return this.locks.request(
      `sm:read:${this.identity}`,
      { mode: "shared", signal: opts.signal },
      () => fn()
    );
  }
  /**
   * Attempt to become the (single) leader for this identity **without blocking**: resolves
   * `{ leader: true, result }` if the exclusive `sm:leader` lock was free and `fn` ran, else
   * `{ leader: false }`. Never waits on another tab — leadership is a *marker*, never a lock held
   * across network I/O (P06-S1 W02 rule 1). Without Web Locks, every caller is trusted as leader
   * (single-tab semantics: correct, just unserialized).
   */
  async withLeadership(fn, opts = {}) {
    if (!this.locks) {
      const result2 = await fn();
      return { leader: true, result: result2 };
    }
    let acquired = false;
    let result;
    await this.locks.request(
      this.lockName("leader"),
      { mode: "exclusive", ifAvailable: true, signal: opts.signal },
      async (lock) => {
        if (lock === null) return;
        acquired = true;
        result = await fn();
      }
    );
    return acquired ? { leader: true, result } : { leader: false };
  }
}
class RevisionChannel {
  constructor(channelFactory, scopeIdentity, tabId, now = () => Date.now()) {
    this.scopeIdentity = scopeIdentity;
    this.tabId = tabId;
    this.now = now;
    this.bc = channelFactory ? channelFactory(`sm:revisions:${scopeIdentity}`) : null;
  }
  get available() {
    return this.bc !== null;
  }
  /** Subscribe to advisory messages. Returns an unsubscribe function. */
  subscribe(handler) {
    if (!this.bc) return () => void 0;
    const onmessage = (ev) => {
      const msg = ev.data;
      if (msg && typeof msg === "object" && typeof msg.type === "string") {
        handler(msg);
      }
    };
    this.bc.onmessage = onmessage;
    return () => {
      if (this.bc) this.bc.onmessage = null;
    };
  }
  // ---- emit helpers (advisory) --------------------------------------------
  emitRevisionCommitted(datasetKey, revision, generation) {
    this.post({
      type: "revision-committed",
      datasetKey,
      revision,
      generation,
      originTabId: this.tabId,
      at: this.now()
    });
  }
  emitRevisionsReclaimed(datasetKey, revisions) {
    this.post({ type: "revisions-reclaimed", datasetKey, revisions, at: this.now() });
  }
  emitLeaderChanged(datasetKey, leaderTabId) {
    this.post({ type: "leader-changed", datasetKey, leaderTabId, at: this.now() });
  }
  emitAccessInvalidated(epoch) {
    this.post({ type: "access-invalidated", epoch, at: this.now() });
  }
  /** (SM-DH-GA-01 · B1) Mirror this tab's currently-live pin leases onto the shared channel. */
  emitLeaseHeartbeat(scopeIdentity, leases) {
    this.post({ type: "lease-heartbeat", scopeIdentity, tabId: this.tabId, leases, at: this.now() });
  }
  close() {
    var _a;
    (_a = this.bc) == null ? void 0 : _a.close();
  }
  post(msg) {
    var _a;
    (_a = this.bc) == null ? void 0 : _a.postMessage(msg);
  }
}
class LeaseRegistry {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.leases = /* @__PURE__ */ new Map();
    this.peer = /* @__PURE__ */ new Map();
    this.heartbeatTimer = null;
    this.maxSilenceMs = 1e4;
  }
  key(scope, dataset, revision) {
    return `${scope}\0${dataset}\0${String(revision)}`;
  }
  /**
   * Register a lease for `revision`, live for `ttlMs` from now. Returns a release function.
   * A pin that wants to stay protected across a long hold should periodically call
   * {@link renew} (bounded optimistic renewal) so a GC pass sees it as live.
   */
  acquire(scopeIdentity, datasetKey, revision, ttlMs, tabId) {
    const k = this.key(scopeIdentity, datasetKey, revision);
    this.leases.set(k, {
      scopeIdentity,
      datasetKey,
      revision,
      expiresAt: this.now() + Math.max(0, ttlMs),
      tabId
    });
    return () => {
      this.leases.delete(k);
    };
  }
  /**
   * (B1) Optimistically renew a lease held by this tab — bump its expiry to `now + ttlMs`. Returns
   * `true` if a lease existed and was renewed, `false` if it already lapsed/was released (so the
   * holder knows the pin's protection window reopened and it must re-acquire). Renewal can only
   * extend up to `ttlMs` beyond *now*; it never resurrects a lease for a revision the caller no
   * longer owns (absent ⇒ false).
   */
  renew(scopeIdentity, datasetKey, revision, ttlMs) {
    const k = this.key(scopeIdentity, datasetKey, revision);
    const e = this.leases.get(k);
    if (!e) return false;
    if (this.now() >= e.expiresAt) {
      this.leases.delete(k);
      return false;
    }
    this.leases.set(k, { ...e, expiresAt: this.now() + Math.max(0, ttlMs) });
    return true;
  }
  /**
   * GC probe (co-located). Returns `true` while a live (unexpired) local lease exists for the
   * revision, else `false`. Expired leases are pruned. This is the *same-tab* view; for a cross-tab
   * GC use {@link probe}.
   */
  isLeaseLive(scopeIdentity, datasetKey, revision) {
    const k = this.key(scopeIdentity, datasetKey, revision);
    const e = this.leases.get(k);
    if (!e) return false;
    if (this.now() >= e.expiresAt) {
      this.leases.delete(k);
      return false;
    }
    return true;
  }
  /**
   * (B1) Mirror this tab's currently-live leases onto the shared channel as one heartbeat message.
   * No-op-safe when the channel is absent. Coalesced to a single message carrying every live lease.
   */
  broadcast(channel, scopeIdentity) {
    this.pruneExpired();
    const leases = [...this.leases.values()].map((e) => ({
      datasetKey: e.datasetKey,
      revision: e.revision,
      expiresAt: e.expiresAt
    }));
    if (leases.length === 0) return;
    channel.emitLeaseHeartbeat(scopeIdentity, leases);
  }
  /**
   * (B1) Start a bounded, coalesced heartbeat: every `intervalMs` this tab broadcasts its live
   * leases. `maxSilenceMs` is how long a *peer* may go without a heartbeat before its mirrored
   * leases are treated as lapsed (must be ≥ `intervalMs`; it bounds how long a frozen tab can pin).
   * Idempotent: a second call replaces the timer. A timer-only cadence (no busy-poll); the caller
   * MUST {@link stopHeartbeat} (or dispose the {@link CrossTabCoordinator}) to release it.
   */
  startHeartbeat(channel, scopeIdentity, opts = {}) {
    var _a;
    this.stopHeartbeat();
    const intervalMs = Math.max(1, Math.floor(opts.intervalMs ?? 5e3));
    this.maxSilenceMs = Math.max(intervalMs, Math.floor(opts.maxSilenceMs ?? intervalMs * 2));
    if (!channel.available) return;
    this.heartbeatTimer = setInterval(() => this.broadcast(channel, scopeIdentity), intervalMs);
    const t = this.heartbeatTimer;
    (_a = t.unref) == null ? void 0 : _a.call(t);
  }
  /** (B1) Stop the heartbeat timer (if running). Safe to call repeatedly. */
  stopHeartbeat() {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
  /** (B1) Ingest a peer's heartbeat: replace that peer's claimed leases with the latest snapshot. */
  observeHeartbeat(msg) {
    const observedAt = this.now();
    for (const l of msg.leases) {
      this.peer.set(this.key(msg.scopeIdentity, l.datasetKey, l.revision), {
        expiresAt: l.expiresAt,
        observedAt
      });
    }
  }
  /**
   * (B1) Cross-tab GC probe: `true` if a *peer* holds a live (fresh, unexpired) mirrored lease,
   * `false` if the peer's heartbeat has lapsed, else `'unknown'` (no knowledge ⇒ fall back to the
   * retention floor). Never returns `false` on mere absence — absence is `'unknown'` (fail-safe:
   * ADR-014 then waits the mandatory window, so it can never shorten protection).
   */
  probe(scopeIdentity, datasetKey, revision) {
    if (this.isLeaseLive(scopeIdentity, datasetKey, revision)) return true;
    const k = this.key(scopeIdentity, datasetKey, revision);
    const p = this.peer.get(k);
    if (!p) return "unknown";
    const t = this.now();
    const holderAlive = t < p.expiresAt && t - p.observedAt < this.maxSilenceMs;
    if (holderAlive) return true;
    this.peer.delete(k);
    return false;
  }
  pruneExpired() {
    for (const [k, e] of this.leases) {
      if (this.now() >= e.expiresAt) this.leases.delete(k);
    }
  }
  /** All currently live local leases (diagnostics/tests). */
  snapshot() {
    const out = [];
    for (const [k, e] of this.leases) {
      if (this.now() >= e.expiresAt) this.leases.delete(k);
      else out.push(e);
    }
    return out;
  }
}
class CrossTabCoordinator {
  constructor(opts) {
    this.opts = opts;
    this.heartbeatUnsub = null;
    const now = opts.now ?? (() => Date.now());
    this.locks = new TabLocks(opts.locks ?? null, opts.identity);
    this.channel = new RevisionChannel(
      opts.channelFactory ?? null,
      opts.scopeIdentity,
      opts.tabId,
      now
    );
    this.leases = new LeaseRegistry(now);
  }
  get tabId() {
    return this.opts.tabId;
  }
  get scopeIdentity() {
    return this.opts.scopeIdentity;
  }
  /** Coordination capability summary for hosts to surface. */
  capabilities() {
    return { locks: this.locks.mode, channel: this.channel.available };
  }
  /**
   * (SM-DH-GA-01 · B1) Start mirroring this tab's live leases to peers and ingest peers' heartbeats.
   * A peer's lapsed heartbeat (frozen/closed tab) is treated as a definitive "not live" by
   * {@link gcLeaseProbe}, but only after a bounded `maxSilenceMs`, so a frozen tab can never pin a
   * revision forever. The heartbeat is cancelled by {@link dispose}.
   */
  enableLeaseHeartbeats(opts = {}) {
    const unsub = this.channel.subscribe((msg) => {
      if (msg.type === "lease-heartbeat" && msg.scopeIdentity === this.scopeIdentity) {
        this.leases.observeHeartbeat(msg);
      }
    });
    this.heartbeatUnsub = unsub;
    this.leases.startHeartbeat(this.channel, this.scopeIdentity, opts);
  }
  /** (SM-DH-GA-01 · B1) Stop mirroring leases and release the heartbeat timer. */
  disableLeaseHeartbeats() {
    this.leases.stopHeartbeat();
    if (this.heartbeatUnsub) {
      this.heartbeatUnsub();
      this.heartbeatUnsub = null;
    }
  }
  /**
   * (SM-DH-GA-01 · B1) The cross-tab lease probe to hand to GC (`ReclaimOptions.isLeaseLive`): a live
   * local or peer lease ⇒ `true`; a lapsed peer lease ⇒ `false`; no knowledge ⇒ `'unknown'` (ADR-014
   * then waits the mandatory retention floor). Never shortens protection below the floor.
   */
  gcLeaseProbe() {
    return (scopeIdentity, datasetKey, revision) => this.leases.probe(scopeIdentity, datasetKey, revision);
  }
  dispose() {
    this.disableLeaseHeartbeats();
    this.channel.close();
  }
}
function createCrossTab(opts) {
  const g = opts.scope ?? globalThis;
  const nav = g["navigator"];
  const locks = nav && nav.locks ? nav.locks : null;
  const BC = g["BroadcastChannel"];
  const channelFactory = typeof BC === "function" ? (name) => new BC(name) : null;
  const { scope: _scope, ...rest } = opts;
  return new CrossTabCoordinator({ ...rest, locks, channelFactory });
}
const ALLOWED_TRANSITIONS = {
  follower: ["candidate", "disposed"],
  candidate: ["leader", "follower", "disposed"],
  leader: ["relinquishing", "suspended", "follower", "disposed"],
  relinquishing: ["follower", "disposed"],
  // A suspended tab may resume to leader (if its epoch is still current) or drop to follower (if it
  // was fenced by a newer leader), or be disposed outright.
  suspended: ["leader", "follower", "relinquishing", "disposed"],
  disposed: []
};
class LeaderStateError extends Error {
  constructor(from, to) {
    super(`illegal leader transition: ${from} → ${to}`);
    this.from = from;
    this.to = to;
    this.name = "LeaderStateError";
  }
}
class LeaderStateMachine {
  constructor() {
    this.current = "follower";
    this.listeners = /* @__PURE__ */ new Set();
  }
  get state() {
    return this.current;
  }
  isLeader() {
    return this.current === "leader";
  }
  /** Attempt `from → to`; throws {@link LeaderStateError} if illegal. Returns the new state. */
  transition(to) {
    const from = this.current;
    if (from === to) return from;
    if (!ALLOWED_TRANSITIONS[from].includes(to)) {
      throw new LeaderStateError(from, to);
    }
    this.current = to;
    for (const l of this.listeners) l(to, from);
    return to;
  }
  /** True if `to` is reachable from the current state. */
  canTransition(to) {
    return this.current === to || ALLOWED_TRANSITIONS[this.current].includes(to);
  }
  onTransition(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
class LeaderEpoch {
  constructor(getDb) {
    this.getDb = getDb;
    this.cache = /* @__PURE__ */ new Map();
  }
  key(ref) {
    return metaLeaderKey(ref.datasetKey, ref.scopeIdentity);
  }
  /** Read the current persisted leader epoch for `ref` (0 if never set). */
  async read(ref) {
    const db = await this.getDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_META], "readonly");
      const req = tx.objectStore(STORE_META).get(this.key(ref));
      req.onsuccess = () => {
        const row = req.result;
        const v = row ? Number(row.value) || 0 : 0;
        this.cache.set(this.key(ref), v);
        resolve(v);
      };
      req.onerror = () => reject(req.error);
    });
  }
  /**
   * Bump the persisted epoch to `current + 1` and return the new value, in a single atomic
   * read-modify-write transaction. Two racing bumpers cannot both observe the same pre-image, so the
   * returned values are distinct and strictly increasing.
   */
  async bump(ref) {
    const db = await this.getDb();
    const key = this.key(ref);
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_META], "readwrite");
      const store = tx.objectStore(STORE_META);
      const getReq = store.get(key);
      let next = 0;
      getReq.onsuccess = () => {
        const row = getReq.result;
        const cur = row ? Number(row.value) || 0 : 0;
        next = cur + 1;
        store.put({ id: key, value: next });
      };
      tx.oncomplete = () => {
        this.cache.set(key, next);
        resolve(next);
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("leader epoch bump aborted"));
    });
  }
  /**
   * (P06-S3-R3 / A) **Compare-and-bump** in ONE atomic `readwrite` transaction over `STORE_META`:
   * read the persisted epoch, compare it with `expected`, and advance to `expected + 1` **only if**
   * `expected` is still current. Closes the split-validation TOCTOU where a successor acquires a
   * newer epoch (bumping between a separate validate and an unconditional bump) and is then needlessly
   * fenced by the obsolete leader's bump.
   *
   * Returns `{ advanced, expected, observed }`:
   *  - `observed` is the epoch value actually seen inside this transaction;
   *  - `advanced` is `true` iff the transaction committed an increment (i.e. `observed === expected`).
   * If the compare fails, the transaction makes no write and `advanced` is `false`.
   */
  async compareAndBump(ref, expected) {
    const db = await this.getDb();
    const key = this.key(ref);
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_META], "readwrite");
      const store = tx.objectStore(STORE_META);
      const getReq = store.get(key);
      let observed = 0;
      let advanced = false;
      getReq.onsuccess = () => {
        const row = getReq.result;
        observed = row ? Number(row.value) || 0 : 0;
        if (observed === expected) {
          advanced = true;
          store.put({ id: key, value: observed + 1 });
        }
      };
      tx.oncomplete = () => {
        this.cache.set(key, advanced ? observed + 1 : observed);
        resolve({ advanced, expected, observed });
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("leader epoch compare-and-bump aborted"));
    });
  }
  /**
   * Is `expected` still the current persisted epoch? Read inside a short transaction (the fence
   * check). Returns the current stored value and whether `expected` matches it (and `expected > 0`).
   */
  async validate(ref, expected) {
    const db = await this.getDb();
    const key = this.key(ref);
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_META], "readonly");
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => {
        const row = req.result;
        const current = row ? Number(row.value) || 0 : 0;
        this.cache.set(key, current);
        resolve({ current, valid: current === expected && expected > 0 });
      };
      req.onerror = () => reject(req.error);
    });
  }
  /** Last value read/bumped/validated locally (diagnostics; does not hit IDB). */
  lastKnown(ref) {
    return this.cache.get(this.key(ref));
  }
}
class StaleLeadershipError extends Error {
  constructor(grantedEpoch, currentEpoch) {
    super(`stale leadership: granted epoch ${grantedEpoch} != current ${currentEpoch}`);
    this.grantedEpoch = grantedEpoch;
    this.currentEpoch = currentEpoch;
    this.name = "StaleLeadershipError";
  }
}
class NotLeaderError extends Error {
  constructor() {
    super("this tab is not the leader");
    this.name = "NotLeaderError";
  }
}
class LeaderCoordinator {
  constructor(opts) {
    this.opts = opts;
    this.machine = new LeaderStateMachine();
    this.grant = null;
    this.epoch = new LeaderEpoch(opts.getDb);
    this.now = opts.now ?? (() => Date.now());
  }
  get state() {
    return this.machine.state;
  }
  /**
   * (P06-S3-R5 / C) Re-read the lifecycle state after an `await`. TS narrows a `this.machine.state`
   * getter to a non-`disposed` type across an await (it cannot know a concurrent `dispose()` changed
   * it), so subsequent `=== 'disposed'` checks would be flagged unreachable. Reading it through this
   * method yields the full {@link LeaderState} union and reflects the post-await reality.
   */
  stateNow() {
    return this.machine.state;
  }
  get currentGrant() {
    return this.grant;
  }
  isLeader() {
    return this.machine.isLeader();
  }
  /** Current persisted leader epoch (diagnostics). */
  async currentEpoch() {
    return this.epoch.read(this.opts.ref);
  }
  /**
   * Attempt to become leader **without blocking**. Acquires the `sm:leader` Web Lock via the
   * non-blocking `ifAvailable` probe (P06-S1), and if granted: bumps the persisted epoch, records a
   * grant, transitions to `leader`, and announces `leader-changed`. If another tab holds the lock,
   * stays/returns `follower` and returns `null`. If already leader, re-validates and returns the
   * grant if still current.
   */
  async tryAcquireLeadership() {
    if (this.machine.state === "disposed") return null;
    if (this.machine.isLeader()) {
      const grantAtStart = this.grant;
      const ok = await this.validate();
      if (!ok || this.grant !== grantAtStart) return null;
      return this.grant;
    }
    if (this.machine.canTransition("candidate")) this.machine.transition("candidate");
    const probe = await this.opts.locks.withLeadership(async () => {
      const leaderEpoch = await this.epoch.bump(this.opts.ref);
      const grant = {
        tabId: this.opts.tabId,
        leaderEpoch,
        authEpoch: this.opts.authEpoch()
      };
      return grant;
    });
    if (this.stateNow() === "disposed") return null;
    if (this.machine.state !== "candidate") {
      return probe.leader && probe.result ? this.grant : null;
    }
    if (!probe.leader || !probe.result) {
      if (this.machine.state === "candidate") this.machine.transition("follower");
      return null;
    }
    this.grant = probe.result;
    this.machine.transition("leader");
    this.opts.channel.emitLeaderChanged(this.opts.ref.datasetKey, this.opts.tabId);
    return this.grant;
  }
  /**
   * Is this tab still the leader? True iff the state machine says `leader` **and** both the
   * persisted fencing epoch and the authorization epoch still match the grant. Re-reads the
   * persisted epoch (cheap, single-key). A frozen tab that missed a takeover resolves false.
   */
  async validate() {
    if (!this.machine.isLeader() || !this.grant) return false;
    const grantAtStart = this.grant;
    const { valid } = await this.epoch.validate(this.opts.ref, grantAtStart.leaderEpoch);
    if (!valid) return false;
    if (this.opts.authEpoch() !== grantAtStart.authEpoch) return false;
    if (this.grant !== grantAtStart || !this.machine.isLeader()) return false;
    return true;
  }
  /**
   * Guard a leader-only action (e.g. "run one GC pass"). Re-validates inside a short transaction
   * (persisted epoch) plus the auth epoch. Throws {@link NotLeaderError} if not leader,
   * {@link StaleLeadershipError} if fenced. On success returns the validated grant. This is the
   * *load-bearing* stale-leader prevention: even if a frozen tab's Web Lock was silently released
   * and a newer leader took over, the newer leader bumped the persisted epoch, so this tab's action
   * is rejected here — before it touches any revision.
   */
  async authorizeLeadership() {
    if (!this.machine.isLeader() || !this.grant) throw new NotLeaderError();
    const grantAtStart = this.grant;
    const { current, valid } = await this.epoch.validate(this.opts.ref, grantAtStart.leaderEpoch);
    if (!valid) throw new StaleLeadershipError(grantAtStart.leaderEpoch, current);
    if (this.opts.authEpoch() !== grantAtStart.authEpoch) {
      throw new StaleLeadershipError(grantAtStart.leaderEpoch, current);
    }
    if (this.grant !== grantAtStart || !this.machine.isLeader()) {
      throw new NotLeaderError();
    }
    return grantAtStart;
  }
  /**
   * (P06-S3-R2 / F01) Obtain the current authoritative leadership grant as a value suitable for
   * carrying into the **destructive mutation boundary** of a reclamation pass. Re-validates first
   * (throwing {@link NotLeaderError}/{@link StaleLeadershipError} exactly like
   * {@link authorizeLeadership}) so a pass only ever starts under a grant that is current *now*;
   * the returned object then lets each deletion transaction re-assert that same epoch.
   *
   * The `onStale` factory produces a {@link StaleLeadershipError}, so the storage layer can reject a
   * mid-pass takeover without importing the sync layer. `metaKey` is the persisted-leader fence key
   * (`metaLeaderKey`) the storage layer reads inside each destructive transaction. `now` uses the
   * coordinator clock so retention stays consistent with the leader's view of time.
   */
  async grantForReclaim() {
    const grant = await this.authorizeLeadership();
    const datasetKey = this.opts.ref.datasetKey;
    const scopeIdentity = this.opts.ref.scopeIdentity;
    return {
      leaderEpoch: grant.leaderEpoch,
      metaKey: metaLeaderKey(datasetKey, scopeIdentity),
      onStale: (granted, current) => new StaleLeadershipError(granted, current),
      now: this.now,
      datasetKey,
      scopeIdentity
    };
  }
  /**
   * Clean handoff: advance the epoch once more (invalidating **this** tab's grant before anyone else
   * can act on it), announce `leader-changed` with an empty leader id (indicating "no current
   * leader"), drop to follower and forget the grant. Idempotent: relinquishing when not leader is a
   * no-op.
   *
   * (P06-S3-R3 / A) **Atomic compare-and-bump.** The step-down advances the persisted epoch in ONE
   * `STORE_META` readwrite transaction that reads the epoch, compares it with the immutable grant
   * epoch captured at the top of this method (before any async work), and writes `expected + 1` only
   * if the expected epoch is still current. This removes the prior split validate→unconditional-bump
   * TOCTOU: a successor that acquired a newer epoch (E → E+1) between our (now removed) up-front
   * validation and the bump can no longer be fenced by an obsolete leader. The vacancy notification
   * is emitted ONLY when the conditional advancement actually committed.
   *
   * Lifecycle ownership: if this tab has already been disposed (or is no longer the owner of the
   * grant) by the time the (asynchronous) compare-and-bump resolves, we still drop our grant to
   * follower but never resurrect leader-ish state.
   */
  async relinquish() {
    if (this.machine.state === "disposed") return;
    const wasLeaderish = this.machine.isLeader() || this.machine.state === "suspended";
    if (!this.machine.canTransition("relinquishing") && !wasLeaderish) {
      return;
    }
    const ownedGrant = this.grant;
    const expectedEpoch = ownedGrant == null ? void 0 : ownedGrant.leaderEpoch;
    const ownedByUs = ownedGrant !== null;
    if (this.machine.canTransition("relinquishing")) this.machine.transition("relinquishing");
    let advanced = false;
    if (ownedByUs && expectedEpoch !== void 0) {
      const res = await this.epoch.compareAndBump(this.opts.ref, expectedEpoch);
      advanced = res.advanced;
    }
    if (this.stateNow() === "disposed") return;
    if (this.grant !== ownedGrant) return;
    this.grant = null;
    if (this.machine.canTransition("follower")) this.machine.transition("follower");
    if (advanced) this.opts.channel.emitLeaderChanged(this.opts.ref.datasetKey, "");
  }
  /**
   * The tab was frozen / backgrounded / descheduled. Marks `suspended` and keeps the (now possibly
   * stale) grant so {@link resumeLeadership} can decide whether it is still valid. A suspended tab
   * must NOT act as leader; `authorizeLeadership` rejects it because the state machine is no longer
   * `leader`.
   */
  suspend() {
    if (this.machine.state === "disposed") return;
    if (this.machine.isLeader() && this.machine.canTransition("suspended")) {
      this.machine.transition("suspended");
    }
  }
  /**
   * Resume after {@link suspend} (frozen-tab recovery). Re-validates the retained grant against the
   * persisted epoch:
   *  - epoch still current ⇒ transition `suspended → leader` (we were never displaced), return true;
   *  - epoch advanced (another tab took over while we were frozen) ⇒ drop the grant and transition
   *    `suspended → follower`, return false (we are fenced — safe to re-try acquiring later).
   */
  async resumeLeadership() {
    if (this.machine.state === "disposed") return false;
    if (this.machine.state !== "suspended") {
      return this.validate();
    }
    if (!this.grant) {
      this.machine.transition("follower");
      return false;
    }
    const grantAtStart = this.grant;
    const { valid } = await this.epoch.validate(this.opts.ref, grantAtStart.leaderEpoch);
    const authOk = this.opts.authEpoch() === grantAtStart.authEpoch;
    if (this.stateNow() === "disposed") return false;
    if (this.grant !== grantAtStart) return false;
    if (valid && authOk) {
      this.machine.transition("leader");
      return true;
    }
    this.grant = null;
    if (this.machine.canTransition("follower")) this.machine.transition("follower");
    return false;
  }
  /** Terminal disposal: drop leadership (without handoff bump) and stop being leader. */
  dispose() {
    if (this.machine.state === "disposed") return;
    this.grant = null;
    this.machine.transition("disposed");
  }
}
function createLeaderCoordinator(crossTab, opts) {
  return new LeaderCoordinator({
    ...opts,
    locks: crossTab.locks,
    channel: crossTab.channel
  });
}
function readReclaimStatus(result) {
  if (result && typeof result === "object") {
    const status = result.status;
    if (status === "complete" || status === "cancelled" || status === "interrupted" || status === "stale-leader" || status === "access-obsolete") {
      return status;
    }
  }
  return "unknown";
}
function asCount(v) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}
function asLen(v) {
  return Array.isArray(v) ? v.length : 0;
}
function readReclaimStats(result) {
  if (result && typeof result === "object") {
    const r = result;
    return {
      reclaimedRevisions: asLen(r.reclaimedRevisions),
      deletedRecordRows: asCount(r.deletedRecordRows),
      deletedNavRows: asCount(r.deletedNavRows),
      deferred: asCount(r.deferred),
      interruptedRevisions: asLen(r.interruptedRevisions)
    };
  }
  return {
    reclaimedRevisions: 0,
    deletedRecordRows: 0,
    deletedNavRows: 0,
    deferred: 0,
    interruptedRevisions: 0
  };
}
function statsPerformed(stats) {
  return stats.reclaimedRevisions > 0 || stats.deletedRecordRows > 0 || stats.deletedNavRows > 0;
}
async function runLeaderGc(coordinator, opts) {
  const requireExisting = opts.requireExistingLeadership === true;
  let leader = coordinator.isLeader();
  if (!leader) {
    if (requireExisting) return { ran: false, outcome: "not-leader", status: "not-leader" };
    const grant = await coordinator.tryAcquireLeadership();
    leader = grant !== null;
  }
  if (!leader) return { ran: false, outcome: "not-leader", status: "not-leader" };
  let authorize;
  try {
    await coordinator.authorizeLeadership();
    authorize = await coordinator.grantForReclaim();
  } catch (err) {
    if (err instanceof StaleLeadershipError) return { ran: false, outcome: "fenced", status: "stale-leader" };
    if (err instanceof NotLeaderError) return { ran: false, outcome: "not-leader", status: "not-leader" };
    throw err;
  }
  let result;
  try {
    result = await opts.reclaim({
      authorize,
      signal: opts.signal,
      ...opts.authorization ? { authorization: opts.authorization } : {}
    });
  } catch (err) {
    if (err instanceof StaleLeadershipError) return { ran: true, outcome: "ran", status: "stale-leader" };
    throw err;
  }
  return { ran: true, outcome: "ran", result, status: readReclaimStatus(result) };
}
function createLeaderGatedGcHook(coordinator, reclaim, onOutcome, authorizationProvider) {
  return async (_ctx, signal) => {
    const authorization = authorizationProvider == null ? void 0 : authorizationProvider();
    const res = await runLeaderGc(coordinator, {
      reclaim,
      requireExistingLeadership: true,
      signal,
      ...authorization ? { authorization } : {}
    });
    const status = res.outcome === "ran" ? res.status ?? readReclaimStatus(res.result) : res.outcome === "fenced" ? "stale-leader" : "not-leader";
    const attempted = res.outcome === "ran";
    const completed = status === "complete";
    const stats = readReclaimStats(res.result);
    const reclaimed = completed && statsPerformed(stats);
    const outcome = {
      attempted,
      completed,
      reclaimed,
      outcome: res.outcome,
      status,
      stats
    };
    onOutcome == null ? void 0 : onOutcome(outcome);
    return outcome;
  };
}
const defaultSchedule = (intervalMs, fn) => {
  var _a;
  const h = setInterval(fn, intervalMs);
  (_a = h.unref) == null ? void 0 : _a.call(h);
  return h;
};
const defaultCancel = (handle) => clearInterval(handle);
class IdleGcScheduler {
  constructor(opts) {
    this.timer = null;
    this.started = false;
    this.disposed = false;
    this.disposalController = new AbortController();
    this.running = /* @__PURE__ */ new Map();
    this.dirty = /* @__PURE__ */ new Set();
    this.hooks = /* @__PURE__ */ new Map();
    this.log = [];
    this.resolveLeader = opts.resolveLeader;
    this.targets = opts.targets;
    this.intervalMs = Math.max(0, opts.intervalMs ?? 0);
    this.runOnStart = opts.runOnStart ?? false;
    this.isAuthorized = opts.isAuthorized ?? (() => true);
    this.schedule = opts.schedule ?? defaultSchedule;
    this.cancelFn = opts.cancel ?? defaultCancel;
    this.onOutcome = opts.onOutcome;
  }
  get isStarted() {
    return this.started && !this.disposed;
  }
  get isDisposed() {
    return this.disposed;
  }
  /** Stable key for an identity (scope + dataset; the definition version is irrelevant to GC). */
  key(identity) {
    return `${identity.scopeIdentity}\0${identity.datasetKey}`;
  }
  /** Start the idle cadence (optionally one immediate pass). Idempotent. */
  start() {
    if (this.started || this.disposed) return;
    this.started = true;
    if (this.runOnStart) this.tick();
    this.arm();
  }
  /** Stop ticking (an in-flight pass is allowed to settle; use {@link dispose} to cancel it). */
  stop() {
    this.started = false;
    this.clearTimer();
  }
  /**
   * Dispose: stop the cadence and release the timer. Idempotent. In-flight passes are halted at their
   * next cooperative cancellation point via their forwarded `signal` (disposal sets it aborted); a
   * disposed scheduler never starts a new pass.
   */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.disposalController.abort();
  }
  /** Resolve once every in-flight idle pass has settled (deterministic shutdown / tests). */
  async whenIdle() {
    while (this.running.size > 0) {
      await Promise.allSettled([...this.running.values()]);
    }
  }
  /**
   * Run ONE bounded idle pass, respecting coalescing: if a pass is already in flight for the same
   * identity, mark it dirty (one follow-up when it settles) and return the in-flight promise. Returns
   * the outcome of this pass (or of the target that just settled).
   */
  tick() {
    if (this.disposed) return;
    for (const t of this.targets) {
      if (t.auto === false) continue;
      this.runTarget(t.identity);
    }
  }
  runTarget(identity) {
    const k = this.key(identity);
    const existing = this.running.get(k);
    if (existing) {
      this.dirty.add(k);
      return existing;
    }
    const p = this.doPass(identity).catch(() => ({ identity, outcome: "skipped", reason: "not-authoritative" })).finally(() => {
      this.running.delete(k);
      if (this.dirty.delete(k) && !this.disposed) {
        void this.runTarget(identity);
      }
    });
    this.running.set(k, p);
    return p;
  }
  async doPass(identity) {
    if (this.disposed) return this.record({ identity, outcome: "skipped", reason: "disposed" });
    if (!this.isAuthorized(identity)) {
      return this.record({ identity, outcome: "skipped", reason: "not-authoritative" });
    }
    const hook = this.hookFor(identity);
    if (!hook) return this.record({ identity, outcome: "skipped", reason: "not-authoritative" });
    const outcome = await hook(void 0, this.disposalController.signal);
    if (outcome.attempted) {
      return this.record({ identity, outcome: "ran", result: outcome });
    }
    const reason = outcome.status === "stale-leader" ? "stale-leader" : "not-leader";
    return this.record({ identity, outcome: "skipped", reason, result: outcome });
  }
  hookFor(identity) {
    const k = this.key(identity);
    const cached = this.hooks.get(k);
    if (cached) return cached;
    let resolved;
    try {
      resolved = this.resolveLeader(identity);
    } catch {
      return null;
    }
    const hook = createLeaderGatedGcHook(
      resolved.coordinator,
      resolved.reclaim,
      void 0,
      resolved.authorization
    );
    this.hooks.set(k, hook);
    return hook;
  }
  /** Derive a dataset ref for an identity (GC is per (scope, dataset)). */
  static refOf(identity) {
    return { scopeIdentity: identity.scopeIdentity, datasetKey: identity.datasetKey };
  }
  arm() {
    if (this.intervalMs <= 0 || !this.started || this.disposed) return;
    this.timer = this.schedule(this.intervalMs, () => {
      this.timer = null;
      if (!this.started || this.disposed) return;
      this.tick();
      this.arm();
    });
  }
  clearTimer() {
    if (this.timer !== null) {
      this.cancelFn(this.timer);
      this.timer = null;
    }
  }
  record(rec) {
    var _a;
    this.log.push(rec);
    if (this.log.length > 256) this.log.shift();
    (_a = this.onOutcome) == null ? void 0 : _a.call(this, rec);
    return rec;
  }
}
function createIdleGcScheduler(opts) {
  return new IdleGcScheduler(opts);
}
export {
  AR_POLICY,
  AccessDeniedError,
  AccessGate,
  BackpressureError,
  BoundedQueue,
  ByteBudget,
  CHANGE_EVENT_NAME,
  CURRENT_SCHEMA_VERSION,
  ConditionalSnapshotPolicy,
  ConfigError,
  CrossTabCoordinator,
  DEFAULT_CONFIG,
  DataHubError,
  DataHubNavigationIndex,
  DataHubSparseProvider,
  EN_POLICY,
  EnvironmentError,
  FA_POLICY,
  FreshnessMonitor,
  HEADERS,
  HostTransportBackend,
  IdbStore,
  IdleGcScheduler,
  IncompatibleRevisionError,
  IncrementalSincePolicy,
  IndexRegistry,
  InvalidRangeError,
  LeaderCoordinator,
  LeaderEpoch,
  LeaderStateError,
  LeaderStateMachine,
  LeaseRegistry,
  MAX_WINDOW_LIMIT,
  NotLeaderError,
  PROTOCOL_VERSION,
  PublicationAbortedError,
  RecordNotFoundError,
  RevisionChangedSignal,
  RevisionChannel,
  RevisionTracker,
  RevisionUnavailableError,
  RevokedError,
  ScanBudgetExceededError,
  ScopeMismatchError,
  ScopedHub,
  ServerSentNotifications,
  SnapshotInstaller,
  SnapshotIntegrityError,
  SnapshotInvalidError,
  SnapshotOncePolicy,
  SnapshotTtlPolicy,
  StaleGenerationError,
  StaleLeadershipError,
  StaleSnapshotError,
  StorageBlockedError,
  StorageCorruptError,
  StorageQuotaError,
  StorageVersionError,
  StreamDownloader,
  SyncAccessBlockedError,
  SyncBackoffExhaustedError,
  SyncCancelledError,
  SyncCheckpointInvalidError,
  SyncCoordinator,
  SyncDisposedError,
  SyncGapError,
  SyncNetworkError,
  SyncProtocolError,
  SyncRevisionConflictError,
  SyncStateMachine,
  SyncTriggerScheduler,
  TabLocks,
  TransportAbortedError,
  TransportError,
  VersionedDeltaPolicy,
  ViewportAbortedError,
  WindowLengthError,
  WorkerBridge,
  WorkerError,
  accessStatus,
  assertConsistentRevisions,
  assertRevisionMatches,
  assessFreshness,
  bootstrap,
  buildNavProjection,
  buildNavProjectionOffThread,
  canPersist,
  captureAuthorization,
  chunksFromWire,
  clampRowRange,
  classifyNavWrite,
  createCrossTab,
  createHttpChunkSource,
  createHubSearch,
  createIdleGcScheduler,
  createLeaderCoordinator,
  createLeaderGatedGcHook,
  createModuleNavWorkerFactory,
  createModuleScanWorkerFactory,
  createPhasedBuild,
  createWorkerScanEngine,
  dataHubWorkerUrl,
  decideReuse,
  deltaPath,
  deserializeConfig,
  detectCapabilities,
  digestChunk,
  digestChunks,
  eligibleRank,
  fingerprintOf,
  fnv1a32,
  fnv1a32Hex,
  gcNavProjections,
  getCachedManifest,
  identityToRef,
  incrementalPath,
  indexeddbRangeEngine,
  isExactMatch,
  isHeaderRow,
  isIndexStale,
  isPrefixMatch,
  lastBuildReport,
  lastGoodRevision,
  locateKeyInProjection,
  makePolicy,
  makeStrategyResolver,
  manifestProbeUrl,
  normalize,
  normalizeString,
  observeRevisionOnCommit,
  parseChangeNotification,
  policyFor,
  policyId,
  projectionId,
  readNavProjection,
  refSyncIdentityKey,
  resolveConfig,
  rowKeys,
  runBuildNavProjectionRequest,
  runLeaderGc,
  runScanQuery,
  sameIdentity,
  scanMatch,
  seekEligibleFromRow,
  snapshotPath,
  stableStringify,
  syncIdentityKey,
  targetOf,
  throwIfAborted,
  toP04S1NavigationIndex,
  validateChangesBody,
  validateDeltaBody,
  validateEnvelope,
  validateNoChangeBody,
  validateResyncBody,
  validateSnapshotBody,
  writeNavProjection,
  writeNavProjectionIfLive
};
//# sourceMappingURL=index.mjs.map
