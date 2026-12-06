/**
 * P03 Search Runtime — lazy `IndexRegistry`.
 *
 * Owns one {@link SearchIndex} per {@link IndexIdentity} (ref + revision + versioned policy id).
 * Responsibilities:
 *  - **Lazy**: an index is only built the first time it is queried for an identity.
 *  - **Single-flight**: concurrent requests for the same identity share ONE in-flight build
 *    (no duplicate work, no duplicate workers).
 *  - **Identity-correct**: a different revision or policy id is a DIFFERENT index; stale identities
 *    are never reused for a new policy/revision (identity equality is structural).
 *  - **Budgeted + evictable**: tracks a coarse working-set cost per identity and evicts least-
 *    recently-used indexes when a budget is exceeded (disposing their resources).
 *  - **Cancellable / generation-isolated**: `query()` returns rows tagged with the query generation;
 *    a call whose generation is superseded (a newer query for the same logical target started) or
 *    whose signal aborts resolves as `{ cancelled: true }` and never yields rows.
 *
 * The registry is framework-free and gate-agnostic: the caller provides a `readerFor(identity)`
 * that returns a gate-enforced {@link EngineRecordReader} (typically from `ScopedHub.readPage`).
 */

import type { DatasetRef, DatasetRevision, OptionKey } from '../types';
import { isIndexStale, policyFor, type NormalizationPolicy } from '../normalize';
import type {
  EngineRecordReader,
  IndexIdentity,
  SearchEngineAdapter,
  SearchIndex,
  SearchPage,
  SearchQueryOptions,
  SearchRow,
} from './spi';
import { indexeddbRangeEngine } from './indexeddb-range';

export interface IndexRegistryOptions {
  /** Resolve a gate-enforced reader for an identity (caller wires this to `ScopedHub`). */
  readonly readerFor: (identity: IndexIdentity) => EngineRecordReader;
  /** Resolve the normalization policy for an identity (defaults to the `fa` preset). */
  readonly policyFor?: (identity: IndexIdentity) => NormalizationPolicy;
  /** Engines available, by kind. Defaults to `[indexeddb-range]`; `worker-scan` must be added. */
  readonly engines?: readonly SearchEngineAdapter[];
  /** Default engine kind. Defaults to `indexeddb-range`. */
  readonly defaultEngine?: string;
  /** Max number of live indexes before LRU eviction. Defaults to 4. */
  readonly maxIndexes?: number;
}

/** Result of a registry query: rows plus cancellation/generation metadata. */
export interface RegistryQueryResult extends SearchPage {
  /** Monotonic generation assigned to this query (stable for the query's logical target). */
  readonly generation: number;
  /** The identity the query ran against (null when cancelled before any index was used). */
  readonly identity: IndexIdentity | null;
}

/** Identity equality is structural over ref + revision + versioned policy id. */
export function sameIdentity(a: IndexIdentity, b: IndexIdentity): boolean {
  return (
    a.ref.datasetKey === b.ref.datasetKey &&
    a.ref.scopeIdentity === b.ref.scopeIdentity &&
    a.revision === b.revision &&
    a.policyId === b.policyId
  );
}

function identityKey(id: IndexIdentity): string {
  return `${id.ref.scopeIdentity}\u0000${id.ref.datasetKey}\u0000${id.revision}\u0000${id.policyId}`;
}

interface Entry {
  readonly key: string;
  readonly identity: IndexIdentity;
  readonly engine: SearchEngineAdapter;
  /** In-flight build (single-flight). Cleared once resolved/rejected. */
  building: Promise<SearchIndex> | null;
  index: SearchIndex | null;
  lastUsed: number;
  /** Logical query generation, so a superseded query for this target can be detected. */
  generation: number;
}

export class IndexRegistry {
  private readonly entries = new Map<string, Entry>();
  private readonly readerFor: (identity: IndexIdentity) => EngineRecordReader;
  private readonly policyResolver: (identity: IndexIdentity) => NormalizationPolicy;
  private readonly engines = new Map<string, SearchEngineAdapter>();
  private readonly defaultEngine: string;
  private readonly maxIndexes: number;
  private clock = 0;
  private disposed = false;
  /** Build counters (diagnostics: proves single-flight). */
  readonly builds = { started: 0, completed: 0 };

  constructor(opts: IndexRegistryOptions) {
    this.readerFor = opts.readerFor;
    this.policyResolver = opts.policyFor ?? (() => policyFor('fa'));
    this.defaultEngine = opts.defaultEngine ?? 'indexeddb-range';
    this.maxIndexes = Math.max(1, opts.maxIndexes ?? 4);
    const list = opts.engines ?? [indexeddbRangeEngine];
    for (const e of list) this.engines.set(e.kind, e);
    if (!this.engines.has(this.defaultEngine)) {
      this.engines.set(this.defaultEngine, indexeddbRangeEngine);
    }
  }

  /** Register/override an engine (e.g. a `worker-scan` engine with a real worker factory). */
  register(engine: SearchEngineAdapter): void {
    this.engines.set(engine.kind, engine);
  }

  /** The capabilities of an engine kind (for callers choosing an engine by capability). */
  capabilities(kind?: string): SearchEngineAdapter['capabilities'] {
    const e = this.engines.get(kind ?? this.defaultEngine);
    if (!e) throw new Error(`unknown search engine: ${kind}`);
    return e.capabilities;
  }

  /** Build the identity for a pinned (ref, revision, policy). */
  identityFor(ref: DatasetRef, revision: DatasetRevision, policy: NormalizationPolicy): IndexIdentity {
    return { ref, revision, policyId: policy.id };
  }

  /**
   * Query a pinned identity. Returns rows tagged with a generation, honoring cancellation via
   * `signal` and supersession: if a NEWER query for the same identity starts while this one is in
   * flight, the older one resolves as `{ cancelled: true }`.
   */
  async query(
    identity: IndexIdentity,
    opts: SearchQueryOptions & { readonly signal?: AbortSignal; readonly engine?: string },
  ): Promise<RegistryQueryResult> {
    const cancelled = (generation: number): RegistryQueryResult => ({
      rows: [],
      nextCursor: null,
      cancelled: true,
      scanned: 0,
      generation,
      identity,
    });
    if (this.disposed) return cancelled(0);
    if (opts.signal?.aborted) return cancelled(0);

    const engineKind = opts.engine ?? this.defaultEngine;
    const engine = this.engines.get(engineKind);
    if (!engine) throw new Error(`unknown search engine: ${engineKind}`);

    const entry = this.entryFor(identity, engine);
    const generation = ++entry.generation; // supersede any in-flight query for this identity
    entry.lastUsed = ++this.clock;

    const index = await this.ensureBuilt(entry);
    if (this.disposed) return cancelled(generation);
    // Superseded by a newer query while we built/awaited? Then discard.
    if (entry.generation !== generation || opts.signal?.aborted) return cancelled(generation);

    const page = await index.query(opts);
    // Re-check after the (possibly async) query: a newer query or abort supersedes us.
    if (entry.generation !== generation || opts.signal?.aborted || page.cancelled) {
      return { ...cancelled(generation), scanned: page.scanned };
    }
    return { ...page, generation, identity };
  }

  /** Evict (dispose) an identity explicitly (e.g. when its revision is superseded). */
  evict(identity: IndexIdentity): void {
    const key = identityKey(identity);
    const e = this.entries.get(key);
    if (!e) return;
    e.index?.dispose();
    this.entries.delete(key);
  }

  /** Dispose ALL indexes and reject in-flight builds. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const e of this.entries.values()) e.index?.dispose();
    this.entries.clear();
  }

  // ---- internals -----------------------------------------------------------

  private entryFor(identity: IndexIdentity, engine: SearchEngineAdapter): Entry {
    const key = identityKey(identity);
    const existing = this.entries.get(key);
    if (existing) return existing;
    this.evictIfNeeded();
    const entry: Entry = {
      key,
      identity,
      engine,
      building: null,
      index: null,
      lastUsed: ++this.clock,
      generation: 0,
    };
    this.entries.set(key, entry);
    return entry;
  }

  private async ensureBuilt(entry: Entry): Promise<SearchIndex> {
    if (entry.index) return entry.index;
    if (entry.building) return entry.building; // single-flight: join the in-flight build
    const policy = this.policyResolver(entry.identity);
    // Guard: if the resolved policy's id does not match the identity (stale), refuse to build.
    if (isIndexStale(entry.identity.policyId, policy)) {
      throw new Error(
        `index identity policy ${entry.identity.policyId} is stale under ${policy.id}`,
      );
    }
    const controller = new AbortController();
    this.builds.started += 1;
    const building = entry.engine
      .build({
        identity: entry.identity,
        reader: this.readerFor(entry.identity),
        policy,
        signal: controller.signal,
      })
      .then((index) => {
        if (this.disposed) {
          index.dispose();
          throw new Error('registry disposed');
        }
        entry.index = index;
        this.builds.completed += 1;
        return index;
      })
      .finally(() => {
        entry.building = null;
      });
    entry.building = building;
    return building;
  }

  private evictIfNeeded(): void {
    if (this.entries.size < this.maxIndexes) return;
    // Evict the least-recently-used entry.
    let lru: Entry | null = null;
    for (const e of this.entries.values()) {
      if (!lru || e.lastUsed < lru.lastUsed) lru = e;
    }
    if (lru) {
      lru.index?.dispose();
      this.entries.delete(lru.key);
    }
  }
}

/** Convenience: describe a row list as plain option keys (for callers that only need keys). */
export function rowKeys(rows: ReadonlyArray<SearchRow>): OptionKey[] {
  return rows.map((r) => r.optionKey);
}
