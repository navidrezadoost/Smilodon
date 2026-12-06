/**
 * P03 Search Runtime — Search Engine SPI (`SearchEngineAdapter`).
 *
 * A search engine turns a normalized query into ordered result rows over a PINNED dataset
 * revision. Engines are pluggable: the built-in `indexeddb-range` engine uses key-prefix range
 * scans via `ScopedHub.readPage` (the delivered path), while `worker-scan` performs an explicit
 * full scan in a module worker for match modes that key ranges cannot express.
 *
 * Design invariants (P03):
 *  - **Gate-respecting**: engines never touch storage directly; the `indexeddb-range` engine goes
 *    through `ScopedHub` (gated). Engines receive no credentials.
 *  - **Revision-pinned**: a query result is always attributable to one `IndexIdentity`
 *    (ref + revision + normalization policy + engine kind). Engines never mix revisions.
 *  - **Cancellable + generation-isolated**: every query returns a result tagged with its request
 *    generation; a cancelled or superseded query resolves as `{ cancelled: true }` and never
 *    yields rows. `IndexRegistry` de-duplicates concurrent builds of the same identity.
 *  - **Capability-declared**: an engine declares what it supports (prefix, substring, worker,
 *    max page size, memory tier) so the registry/caller can pick an engine without guessing.
 *
 * This module is framework-free and provider-agnostic; it imports only data-hub primitives.
 */

import type { DatasetRef, DatasetRevision, OptionKey } from '../types';
import type { NormalizationPolicy } from '../normalize';

/** Stable identity of a searchable index over one revision of one dataset. */
export interface IndexIdentity {
  readonly ref: DatasetRef;
  readonly revision: DatasetRevision;
  /**
   * Versioned normalization identity — the policy's own versioned `id` (e.g. `fa@1`). A change
   * to the policy (or its version) yields a different index identity, so stale indexes are never
   * queried under a new policy (see `isIndexStale`).
   */
  readonly policyId: string;
}

/** What an engine can do. Callers select engines by capability, not by kind guesswork. */
export interface SearchCapabilities {
  readonly kind: SearchEngineKind;
  /** Prefix / range matching (fast, index-backed). */
  readonly prefix: boolean;
  /** Substring / contains matching (typically a scan). */
  readonly substring: boolean;
  /** Whether matching runs off the main thread (module worker). */
  readonly worker: boolean;
  /**
   * Which record field the engine matches against:
   *  - `key`: the option key (e.g. `indexeddb-range` — a key-prefix range scan);
   *  - `label`: the human label (e.g. `worker-scan` — substring/prefix over labels).
   * A `label` engine can match content a `key` engine cannot (and vice versa).
   */
  readonly searchField: 'key' | 'label';
  /** Maximum rows a single query page will return (engines may cap). */
  readonly maxPageSize: number;
  /** Rough working-set tier for budgets/eviction decisions. */
  readonly memoryTier: 'tiny' | 'small' | 'medium' | 'large';
}

export type SearchEngineKind = 'indexeddb-range' | 'worker-scan' | string;

/** One ordered result row: the option key plus a relevance score (higher = better). */
export interface SearchRow {
  readonly optionKey: OptionKey;
  readonly score: number;
}

/** A single page of query results plus the cursor to fetch the next page (null = exhausted). */
export interface SearchPage {
  readonly rows: ReadonlyArray<SearchRow>;
  readonly nextCursor: OptionKey | null;
  /** True when the query was cancelled/superseded; `rows` is empty and must be ignored. */
  readonly cancelled: boolean;
  /** Total keys scanned by this page (for diagnostics/cost accounting). */
  readonly scanned: number;
}

/** Options for a single query page. */
export interface SearchQueryOptions {
  /** Raw (un-normalized) query text. Engines normalize with the identity policy. */
  readonly query: string;
  /** Max rows to return for this page (engines clamp to `capabilities.maxPageSize`). */
  readonly limit: number;
  /** Continue after this option key (page 2+). */
  readonly afterKey?: OptionKey;
  /** Match mode; defaults to `prefix`. Engines downgrade unsupported modes explicitly. */
  readonly match?: 'prefix' | 'substring';
}

/**
 * Minimal record reader handed to scan engines. This is the ONLY storage surface an engine may
 * use, and it is already gate-enforced by the caller (the registry obtains it from `ScopedHub`).
 */
export interface EngineRecordReader {
  /** Read an ordered page of records for the pinned revision, optionally key-prefixed. */
  readPage(opts: {
    readonly limit: number;
    readonly afterKey?: OptionKey;
    readonly prefix?: string;
  }): Promise<{
    readonly records: ReadonlyArray<{ optionKey: OptionKey; value: unknown }>;
    readonly nextCursor: OptionKey | null;
  }>;
}

/** Context an engine receives on build (one per pinned identity). */
export interface SearchBuildContext {
  readonly identity: IndexIdentity;
  /** Gate-enforced record reader bound to the identity's ref/revision. */
  readonly reader: EngineRecordReader;
  /** Normalization policy resolved from the identity. */
  readonly policy: NormalizationPolicy;
  /** Cooperative cancellation for a long build; abort means discard the partial index. */
  readonly signal: AbortSignal;
}

/** A built, queryable search engine over one pinned identity. */
export interface SearchIndex {
  readonly identity: IndexIdentity;
  readonly capabilities: SearchCapabilities;
  /** Run one page of a query. Never throws on cancellation; returns `{ cancelled: true }`. */
  query(opts: SearchQueryOptions): Promise<SearchPage>;
  /** Release any worker/resources held by this index. Idempotent. */
  dispose(): void;
}

/** The pluggable engine adapter: knows how to describe itself and build an index. */
export interface SearchEngineAdapter {
  readonly kind: SearchEngineKind;
  readonly capabilities: SearchCapabilities;
  /** Build (or lazily warm) the index for one identity. Must honor `signal` for cancellation. */
  build(ctx: SearchBuildContext): Promise<SearchIndex>;
}

/** Construct the versioned policy identity string from a normalization policy. */
export function policyId(policy: NormalizationPolicy): string {
  return policy.id;
}
