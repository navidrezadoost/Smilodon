/**
 * Core durable domain types for `@smilodon/data-hub` (P02-W01/P02-W02).
 *
 * Identity/revision types are DUPLICATED here rather than imported from `@smilodon/core`
 * (P01 decision D1) so that Data Hub has a literal zero-`@smilodon/*` dependency and a
 * trivially clean dependency story. These are structurally compatible with Core's
 * provider types and are the source of truth for Data Hub internals.
 *
 * The `DatasetManifest` model is mandated by D11 (V2-GATE-002): it must persist durable
 * revision identity and snapshot metadata that P05 sync can extend additively without a
 * destructive migration.
 */

/** Opaque dataset identity (logical data-set name, e.g. "customers"). */
export type DatasetKey = string;

/** Isolation boundary (tenant/scope). Never crossed by cache or storage reads (T4). */
export type ScopeIdentity = string;

/** Monotonic dataset revision. This is the pinning unit for readers (ADR-002 D3). */
export type DatasetRevision = number;

/** Monotonic generation, used to invalidate obsolete in-flight publishes (D12). */
export type SnapshotGeneration = number;

/** Stable option key within a dataset (identity is keyed, not positional). */
export type OptionKey = string;

/** Publication lifecycle state of a manifest. Staged is never visible to readers. */
export type PublicationStatus = 'staged' | 'published' | 'abandoned' | 'retired';

/** Integrity metadata for a snapshot: per-chunk and whole-snapshot content hashes. */
export interface IntegrityMetadata {
  /** Algorithm used (e.g. 'fnv1a32', 'sha256' where SubtleCrypto is available). */
  readonly algorithm: string;
  /** Number of records the published snapshot must contain. */
  readonly recordCount: number;
  /** Number of chunks ingested. */
  readonly chunkCount: number;
  /** Ordered per-chunk digests (hex). */
  readonly chunkDigests: readonly string[];
  /** Whole-snapshot digest (hex) computed over the ordered concatenation of chunk digests. */
  readonly aggregateDigest: string;
}

/**
 * The durable, atomically-published dataset manifest (D11).
 *
 * Persisted as a single record; publication flips `publicationStatus` to `published`
 * and advances the active pointer in ONE IndexedDB transaction (D12, ADR-006 §8.2).
 */
export interface DatasetManifest {
  /** Logical dataset name (stable across revisions). */
  readonly datasetKey: DatasetKey;
  /** Owning scope (isolation boundary). */
  readonly scopeIdentity: ScopeIdentity;
  /** Integer schema version of the record layout. */
  readonly schemaVersion: number;
  /** Monotonic revision; readers pin to this value. */
  readonly datasetRevision: DatasetRevision;
  /** Generation used for obsolete-publish rejection. */
  readonly snapshotGeneration: SnapshotGeneration;
  /** Integrity metadata; verified before publication. */
  readonly integrityMetadata: IntegrityMetadata;
  /** Publication lifecycle state. */
  readonly publicationStatus: PublicationStatus;
  /** Reserved, opaque sync checkpoint for P05 (stored, never interpreted by P02). */
  readonly checkpoint?: unknown;
  /** ETag/validator of this representation as seen by the sync transport (P05 conditional-snapshot). */
  readonly etag?: string;
  /** Wall-clock creation time (ms). Informational only. */
  readonly createdAt: number;
  /** (ADR-014) When this revision ceased to be active; set at the next publish. Enables GC retention. */
  readonly retiredAt?: number;
  /** (ADR-015) Base revision this revision overlays; undefined => full base. */
  readonly origin?: DatasetRevision;
  /** (ADR-015) Number of deltas since `origin` (drives flatten threshold). */
  readonly deltaCount?: number;
  /** (ADR-015) The upsert+delete key set of this delta (drives search/nav update or invalidation). */
  readonly changedKeys?: readonly string[];
  /**
   * (P06-S3-R3 / B2) Reclamation-in-progress marker. Set on a retired manifest before its first
   * destructive reclamation batch so a partially-reclaimed revision is never exposed as a valid
   * complete pinned revision. Absent ⇒ not currently being reclaimed.
   */
  readonly reclaiming?: boolean;
  /** (P06-S3-R3 / B2) When reclamation of this revision began (diagnostic; with `reclaiming`). */
  readonly reclaimStartedAt?: number;
}

/** A stored record (opaque payload plus mandatory primary key). */
export interface StoredRecord {
  readonly key: OptionKey;
  readonly value: unknown;
}

/** A chunk of a snapshot as delivered by the transport / ingest pipeline. */
export interface SnapshotChunk {
  /** Zero-based chunk index within the snapshot. */
  readonly index: number;
  /** Records in this chunk. */
  readonly records: readonly StoredRecord[];
}

/** Identifies a dataset within a scope (composite key). */
export interface DatasetRef {
  readonly datasetKey: DatasetKey;
  readonly scopeIdentity: ScopeIdentity;
}
