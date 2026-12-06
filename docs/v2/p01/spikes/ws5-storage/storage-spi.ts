/**
 * P01 / WS5 — Storage / Search / Engine-capability SPI (ADR-005 candidates).
 *
 * Types + pure capability logic. The concrete IndexedDB implementation is a
 * P02+ concern; here we define the CONTRACT and prove the capability/
 * no-silent-fallback semantics with an in-memory mock.
 */
import { normalizeSearch } from './normalize';

// ---------------- Capability declaration ----------------

export type SearchCapability = 'exact' | 'prefix' | 'fulltext' | 'fuzzy';

export interface EngineCapabilities {
  readonly engine: string;
  /** Capabilities the engine ACTUALLY supports in this environment. */
  readonly supported: ReadonlySet<SearchCapability>;
  /** Whether normalization is applied by the engine (vs by us). */
  readonly normalizes: boolean;
}

/** A required capability the policy demands. */
export interface SearchRequirement {
  readonly need: ReadonlySet<SearchCapability>;
  /** If a capability is missing: fail hard, or allow a *declared* degradation. */
  readonly onMissing: 'throw' | 'degrade';
}

export class IncompatibleEngineError extends Error {
  constructor(readonly missing: ReadonlyArray<SearchCapability>, readonly engine: string) {
    super(`Engine '${engine}' is missing required capabilities: ${missing.join(', ')}`);
    this.name = 'IncompatibleEngineError';
  }
}

/**
 * Check engine capabilities against a requirement. If `onMissing:'throw'`, any
 * missing capability throws. If `'degrade'`, returns the missing set so the
 * caller can LOG an explicit degradation (never silently). There is NO path
 * that returns success while silently dropping a required capability.
 */
export function assertEngine(
  caps: EngineCapabilities,
  req: SearchRequirement,
): { ok: boolean; missing: SearchCapability[]; degraded: boolean } {
  const missing = [...req.need].filter((c) => !caps.supported.has(c));
  if (missing.length === 0) return { ok: true, missing: [], degraded: false };
  if (req.onMissing === 'throw') throw new IncompatibleEngineError(missing, caps.engine);
  // degrade: caller must observe `missing`; returning it IS the notification.
  return { ok: false, missing, degraded: true };
}

// ---------------- Search engine SPI ----------------

export interface SearchHit {
  readonly optionKey: string;
  readonly score: number;
}

export interface SearchEngine {
  readonly capabilities: EngineCapabilities;
  /** Build/lookup index over normalized text. */
  search(query: string): Promise<readonly SearchHit[]>;
  /** Single-flight disposal; idempotent. */
  dispose(): Promise<void>;
}

/** Minimal in-memory exact/prefix engine used by the mock + fallback. */
export class LinearExactPrefixEngine implements SearchEngine {
  readonly capabilities: EngineCapabilities = {
    engine: 'linear-exact-prefix',
    supported: new Set<SearchCapability>(['exact', 'prefix']),
    normalizes: true,
  };
  private entries: Array<{ key: string; text: string }> = [];
  private disposed = false;

  constructor(items: ReadonlyArray<{ optionKey: string; text: string }>) {
    this.entries = items.map((it) => ({ key: it.optionKey, text: normalizeSearch(it.text) }));
  }

  async search(query: string): Promise<readonly SearchHit[]> {
    if (this.disposed) throw new Error('search() after dispose()');
    const q = normalizeSearch(query);
    if (q.length === 0) return this.entries.map((e) => ({ optionKey: e.key, score: 1 }));
    const hits: SearchHit[] = [];
    q.split(' ').forEach(() => void 0);
    for (const e of this.entries) {
      const tokens = e.text.split(' ');
      let score = 0;
      for (const qt of q.split(' ')) {
        if (tokens.includes(qt)) score += 2; // exact token
        else if (tokens.some((t) => t.startsWith(qt))) score += 1; // prefix
      }
      if (score > 0) hits.push({ optionKey: e.key, score });
    }
    return hits.sort((a, b) => b.score - a.score);
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.entries = [];
  }
}

// ---------------- Storage (IndexedDB-shaped) SPI ----------------

/**
 * Stable schema: a versioned document store with ATOMIC publication. A "build"
 * produces a new immutable revision; it becomes visible only after `commit()`
 * succeeds (all-or-nothing). Readers always see a consistent snapshot.
 */
export interface StoredRecord {
  readonly optionKey: string;
  readonly payload: unknown;
  readonly normText: string;
}

export interface StorageSnapshot {
  readonly revision: number;
  readonly count: number;
}

export interface StorageBackend {
  /** Open with an explicit schema version; reject incompatible downgrade. */
  open(schemaVersion: number): Promise<void>;
  /** Atomically publish a full revision (all records or none). */
  publish(revision: number, records: readonly StoredRecord[]): Promise<StorageSnapshot>;
  /** Read a committed snapshot by revision. */
  getSnapshot(revision: number): Promise<StorageSnapshot | null>;
  /** Resolve by primary key without consulting the search index. */
  getByPrimaryKey(revision: number, optionKey: string): Promise<StoredRecord | null>;
  close(): Promise<void>;
}

export class StorageVersionError extends Error {
  constructor(readonly requested: number, readonly existing: number) {
    super(`Cannot open schema v${requested} over existing v${existing} (downgrade rejected)`);
    this.name = 'StorageVersionError';
  }
}

/** In-memory backend proving atomic publication + PK resolution semantics. */
export class InMemoryStorage implements StorageBackend {
  private schema = 0;
  private committed = new Map<number, Map<string, StoredRecord>>();
  private currentRevision = 0;

  async open(schemaVersion: number): Promise<void> {
    if (this.schema === 0) {
      this.schema = schemaVersion;
      return;
    }
    if (schemaVersion < this.schema) throw new StorageVersionError(schemaVersion, this.schema);
    this.schema = schemaVersion;
  }

  async publish(revision: number, records: readonly StoredRecord[]): Promise<StorageSnapshot> {
    // Build a NEW map (never mutate an existing committed one) => atomic swap.
    const next = new Map<string, StoredRecord>();
    for (const r of records) next.set(r.optionKey, r);
    this.committed.set(revision, next); // visible only on success (no throw path below)
    if (revision > this.currentRevision) this.currentRevision = revision;
    return { revision, count: next.size };
  }

  async getSnapshot(revision: number): Promise<StorageSnapshot | null> {
    const m = this.committed.get(revision);
    return m ? { revision, count: m.size } : null;
  }

  async getByPrimaryKey(revision: number, optionKey: string): Promise<StoredRecord | null> {
    return this.committed.get(revision)?.get(optionKey) ?? null;
  }

  async close(): Promise<void> {
    /* no-op */
  }
}

// ---------------- Single-flight build ----------------

/** Coalesces concurrent index builds/disposals into one in-flight operation. */
export class SingleFlight<T> {
  private inflight: Promise<T> | null = null;
  constructor(private readonly factory: () => Promise<T>) {}
  run(): Promise<T> {
    if (this.inflight) return this.inflight;
    this.inflight = this.factory().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }
  get isInflight(): boolean {
    return this.inflight !== null;
  }
}
