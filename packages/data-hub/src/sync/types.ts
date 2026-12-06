/**
 * Synchronization domain types (P05-W01).
 *
 * A synchronization identity is the triple `ScopeIdentity + DatasetKey + DatasetDefinitionVersion`
 * — the unit over which single-flight execution and freshness tracking operate. Two different
 * definition versions of the same dataset/scope are DIFFERENT identities (a schema change is a
 * different synchronization problem), but they share the same physical storage namespace.
 */

import type { DatasetKey, DatasetRef, DatasetRevision, ScopeIdentity } from '../types';

/**
 * Version of the dataset *definition* (schema/contract the caller declared, e.g. "customers@3").
 * A bump means the shape/navigation semantics changed and prior checkpoints are not reusable.
 */
export type DatasetDefinitionVersion = string;

/** The full single-flight / freshness key. */
export interface SyncIdentity {
  readonly scopeIdentity: ScopeIdentity;
  readonly datasetKey: DatasetKey;
  readonly definitionVersion: DatasetDefinitionVersion;
}

export interface SyncIdentityInput {
  readonly scopeIdentity: ScopeIdentity;
  readonly datasetKey: DatasetKey;
  readonly definitionVersion: DatasetDefinitionVersion;
}

/** Stable string key for a sync identity (used to dedupe concurrent requests). */
export function syncIdentityKey(id: SyncIdentity): string {
  return `${id.scopeIdentity}\u0000${id.datasetKey}\u0000${id.definitionVersion}`;
}

/** The five synchronization policies (P05-W02). */
export type SyncPolicyKind =
  | 'snapshot-once'
  | 'snapshot-ttl'
  | 'conditional-snapshot'
  | 'incremental-since'
  | 'versioned-delta';

/**
 * The outcome classification of one synchronization attempt.
 *
 *  - `committed`        — a new revision (full or delta) was atomically published.
 *  - `no-change`        — validation confirmed the local snapshot is current (e.g. 304).
 *  - `access-blocked`   — authorization is unavailable; nothing was published.
 *  - `failed`           — the attempt failed; the last committed snapshot (if any) remains active.
 */
export type SyncOutcomeKind = 'committed' | 'no-change' | 'access-blocked' | 'failed';

/** A committed synchronization result (returned only after publication ack). */
export interface SyncCommitResult {
  readonly kind: 'committed';
  /** The revision that is now active. */
  readonly datasetRevision: DatasetRevision;
  /** How the new revision was produced. */
  readonly via: 'full-snapshot' | 'delta';
  /** Number of upserts applied (deltas only). */
  readonly upserts?: number;
  /** Number of deletes applied (deltas only). */
  readonly deletes?: number;
  /** New checkpoint committed alongside the revision (opaque). */
  readonly checkpoint?: unknown;
  /** Wall-clock commit time (ms). */
  readonly committedAt: number;
}

/** A no-change result: local snapshot was validated as current. */
export interface SyncNoChangeResult {
  readonly kind: 'no-change';
  readonly datasetRevision: DatasetRevision;
  readonly validatedAt: number;
}

/** Authorization prevented synchronization. */
export interface SyncAccessBlockedResult {
  readonly kind: 'access-blocked';
  readonly reason: string;
  readonly at: number;
}

/** A failed attempt; the previous committed revision (if any) is untouched. */
export interface SyncFailedResult {
  readonly kind: 'failed';
  /** Structured error code from the DataHubError taxonomy if applicable. */
  readonly code?: string;
  readonly message: string;
  /** The revision that remains active (null if there was none). */
  readonly activeRevision: DatasetRevision | null;
  readonly at: number;
}

export type SyncResult =
  | SyncCommitResult
  | SyncNoChangeResult
  | SyncAccessBlockedResult
  | SyncFailedResult;

/** Observable freshness state exposed to consumers (P05-W07). */
export interface FreshnessState {
  readonly identity: SyncIdentity;
  readonly state: import('./state-machine').SyncState;
  /** Currently committed revision, or null if none. */
  readonly committedRevision: DatasetRevision | null;
  /** Wall-clock of the last successful synchronization (commit or no-change), ms. */
  readonly lastSynchronizedAt: number | null;
  /** Wall-clock of the last successful *validation* (304/no-change), ms. */
  readonly lastValidatedAt: number | null;
  /** True while a synchronization attempt is in flight. */
  readonly refreshInProgress: boolean;
  /** True if the local data is considered stale under the active policy. */
  readonly stale: boolean;
  /** The last structured sync error, if the most recent attempt failed. */
  readonly lastError: { code?: string; message: string } | null;
  /** Whether the current authorization policy permits reading the cached snapshot. */
  readonly authorized: boolean;
}

/** The transport-facing request description for one sync attempt (P05-W03 builds on this). */
export interface SyncRequestContext {
  readonly ref: DatasetRef;
  readonly identity: SyncIdentity;
  readonly policy: SyncPolicyKind;
  /** Current committed revision (null when none). */
  readonly committedRevision: DatasetRevision | null;
  /** Current committed checkpoint (opaque), if any. */
  readonly checkpoint: unknown;
  /** ETag of the committed snapshot, if known (conditional-snapshot). */
  readonly etag: string | null;
}
