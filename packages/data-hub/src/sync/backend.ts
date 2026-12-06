/**
 * Sync backend abstraction (P05-W02/W03).
 *
 * Policies are written against a narrow, protocol-agnostic {@link SyncBackend} so the wire
 * protocol (P05-SYNC-PROTOCOL) and its deterministic mock can be swapped underneath without
 * touching policy logic. A real host-backed implementation adapts the host `HostTransport`
 * (see `host-transport-backend.ts`); the W03 mock implements the same interface deterministically.
 *
 * Every method takes an `AbortSignal` and MUST honor it (throw a cancellation error).
 * A backend never partially applies anything itself.
 *
 * ### Response-kind discipline (P05-W03 contract correction)
 *
 * The response kinds below are DISTINCT operations and MUST NOT be conflated:
 *
 *  - `snapshot`        — a FULL dataset replacement (ordered chunks). Installing replaces all rows.
 *  - `changes`         — an INCREMENTAL change interval (upserts + tombstones) applied onto the
 *                        current committed revision via `applyDelta`. It is NOT a full snapshot.
 *  - `no-change`       — an APPLICATION-LEVEL "nothing to do since the supplied checkpoint".
 *                        This is NOT the same as an HTTP `304 Not Modified` (which is a
 *                        representation-validation outcome meaningful only for conditional GET and
 *                        lives on {@link ConditionalResponse.not-modified}).
 *  - `resync-required` — incremental/snapshot continuity cannot be established; the caller must
 *                        fall back to a full snapshot.
 *
 * An ETag is an HTTP representation validator (possibly weak) and is NEVER proof of cryptographic
 * integrity nor a substitute for the authoritative dataset revision. See P05-SYNC-PROTOCOL.md.
 */

import type { DatasetRef, DatasetRevision, SnapshotChunk } from '../types';

/** The validator/opaque state carried between sync attempts. */
export interface SyncCheckpoint {
  /** Opaque, server-defined cursor (must be round-tripped verbatim). */
  readonly cursor: string;
  /** The revision this checkpoint corresponds to (for diagnostics/fencing). */
  readonly baseRevision?: DatasetRevision;
}

/** A full-snapshot response: ordered chunks + the checkpoint/etag that produced them. */
export interface SnapshotResponse {
  readonly kind: 'snapshot';
  /** Ordered snapshot chunks (index 0..n-1). */
  readonly chunks: readonly SnapshotChunk[];
  /** Opaque checkpoint to commit atomically with this snapshot. */
  readonly checkpoint?: SyncCheckpoint;
  /** ETag/validator of this representation (for conditional-snapshot). */
  readonly etag?: string;
  /**
   * Authoritative dataset revision this snapshot represents, if known. Used for identity
   * assertions/fencing; independent of the checkpoint cursor and of the ETag.
   */
  readonly datasetRevision?: DatasetRevision;
}

/** Conditional revalidation result (HTTP-conditional GET semantics). */
export type ConditionalResponse =
  | { readonly kind: 'not-modified'; readonly etag?: string }
  | SnapshotResponse
  /** The server cannot serve a conditional response; caller must do a full snapshot. */
  | { readonly kind: 'cannot-validate' };

/**
 * A single incremental change operation.
 *
 *  - `upsert` — insert or replace the record at `key`.
 *  - `delete` — tombstone: remove the record at `key`. A delete MUST be represented explicitly
 *               (never as an absence) so deletions can not "disappear".
 *
 * `opId` is an optional stable operation identity used for replay/idempotent deduplication.
 */
export type IncrementalOp =
  | {
      readonly op: 'upsert';
      readonly key: string;
      readonly value: unknown;
      readonly opId?: string;
    }
  | { readonly op: 'delete'; readonly key: string; readonly opId?: string };

/**
 * One page of an incremental change interval.
 *
 * Consistency contract (P05-SYNC-PROTOCOL.md §B):
 *  - `fromCheckpoint` is the checkpoint the caller asked from (echoed for verification);
 *  - `toCheckpoint` is the checkpoint the COMPLETE interval will commit as (only when the interval
 *    is complete, i.e. `hasMore === false`);
 *  - `nextCursor` addresses the subsequent page when `hasMore === true`;
 *  - every page of one interval MUST share the same `intervalId` and `fromCheckpoint`, so the
 *    client can prove all pages belong to a consistent change interval;
 *  - the checkpoint MUST NOT advance to `toCheckpoint` until the final page has been fully applied
 *    and published (a page is not a commit).
 */
export interface IncrementalChanges {
  readonly kind: 'changes';
  /** Stable id for the whole change interval; identical across all pages of one interval. */
  readonly intervalId: string;
  /** The checkpoint this interval starts from (echoed; must equal the requested `fromCheckpoint`). */
  readonly fromCheckpoint: string;
  /** The target/next dataset revision this interval advances toward. */
  readonly targetRevision?: DatasetRevision;
  /** Ordered upsert/delete ops on this page (may be empty on a terminal page). */
  readonly upserts: readonly (IncrementalOp & { readonly op: 'upsert' })[];
  /** Tombstone deletes on this page. */
  readonly deletes: readonly (IncrementalOp & { readonly op: 'delete' })[];
  /** True if more pages must be fetched to complete the interval. */
  readonly hasMore: boolean;
  /** Cursor for the next page (present iff `hasMore`). */
  readonly nextCursor?: string;
  /** The checkpoint the interval commits as (present iff `!hasMore`). */
  readonly toCheckpoint?: SyncCheckpoint;
  /** ETag of the resulting representation after this interval completes. */
  readonly etag?: string;
}

/** Incremental (since-checkpoint) result. */
export type IncrementalResponse =
  /** Application-level "no changes since the checkpoint" (NOT an HTTP 304). */
  | { readonly kind: 'no-change'; readonly checkpoint?: SyncCheckpoint }
  /** An incremental change interval page (upserts + tombstones) — NOT a full replacement. */
  | IncrementalChanges
  /** A full dataset replacement (server chose to send a snapshot instead of changes). */
  | SnapshotResponse
  /** Incremental continuity cannot be established; a full resync is required. */
  | { readonly kind: 'resync-required'; readonly reason: string };

/** Versioned-delta result. */
export type VersionedDeltaResponse =
  | {
      readonly kind: 'delta';
      /** The revision the ops apply onto; MUST equal the local committed revision. */
      readonly baseRevision: DatasetRevision;
      /** Ordered upsert/delete operations. */
      readonly ops: readonly VersionedDeltaOp[];
      /** New checkpoint committed atomically with this delta. */
      readonly checkpoint?: SyncCheckpoint;
      /** ETag of the resulting representation. */
      readonly etag?: string;
      /** The dataset revision this delta produces (for identity/fencing assertions). */
      readonly targetRevision?: DatasetRevision;
    }
  | { readonly kind: 'no-change'; readonly checkpoint?: SyncCheckpoint }
  /** The base revision is too far behind / unknown; a full resync is required. */
  | { readonly kind: 'resync-required'; readonly reason: string };

/** A single versioned-delta operation (structurally identical to the installer's DeltaOp). */
export type VersionedDeltaOp =
  | { readonly op: 'upsert'; readonly key: string; readonly value: unknown }
  | { readonly op: 'delete'; readonly key: string };

/**
 * The protocol-agnostic synchronization backend.
 *
 * Implementations adapt the wire protocol; policies never see HTTP status codes or wire shapes.
 */
export interface SyncBackend {
  /** Download a full snapshot (FULL replacement). */
  fetchSnapshot(ref: DatasetRef, signal: AbortSignal): Promise<SnapshotResponse>;

  /** Conditional revalidation by ETag (conditional-snapshot; HTTP 304 → `not-modified`). */
  fetchConditional(
    ref: DatasetRef,
    ifNoneMatch: string | null,
    signal: AbortSignal,
  ): Promise<ConditionalResponse>;

  /**
   * Fetch incremental changes since a prior checkpoint (incremental-since).
   *
   * `cursor` addresses the next page when continuing a paginated interval from
   * `sinceIntervals` — on the FIRST call it is `null` and `since` is the committed checkpoint.
   */
  fetchIncremental(
    ref: DatasetRef,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
    cursor?: string | null,
  ): Promise<IncrementalResponse>;

  /** Fetch a versioned delta since a base revision (versioned-delta). */
  fetchVersionedDelta(
    ref: DatasetRef,
    baseRevision: DatasetRevision,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<VersionedDeltaResponse>;
}
