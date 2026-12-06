/**
 * Sync backend abstraction (P05-W02/W03).
 *
 * Policies are written against a narrow, protocol-agnostic {@link SyncBackend} so the wire
 * protocol (P05-SYNC-PROTOCOL) and its deterministic mock can be swapped underneath without
 * touching policy logic. A real host-backed implementation adapts the host `HostTransport`
 * (see `transport/transport.ts`); the W03 mock implements the same interface deterministically.
 *
 * Every method takes an `AbortSignal` and MUST honor it (throw a cancellation error).
 * A backend returns either materialized snapshot chunks, a versioned delta change set, an
 * explicit no-change, or a resync directive — it never partially applies anything itself.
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
}

/** Conditional revalidation result. */
export type ConditionalResponse =
  | { readonly kind: 'not-modified'; readonly etag?: string }
  | SnapshotResponse
  /** The server cannot serve a conditional response; caller must do a full snapshot. */
  | { readonly kind: 'cannot-validate' };

/** Incremental (since-checkpoint) result. */
export type IncrementalResponse =
  | { readonly kind: 'not-modified'; readonly checkpoint?: SyncCheckpoint }
  | SnapshotResponse
  /** The checkpoint is too old / invalid; a full resync is required. */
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
  /** Download a full snapshot. */
  fetchSnapshot(ref: DatasetRef, signal: AbortSignal): Promise<SnapshotResponse>;

  /** Conditional revalidation by ETag (conditional-snapshot). */
  fetchConditional(
    ref: DatasetRef,
    ifNoneMatch: string | null,
    signal: AbortSignal,
  ): Promise<ConditionalResponse>;

  /** Incremental fetch since a prior checkpoint (incremental-since). */
  fetchIncremental(
    ref: DatasetRef,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<IncrementalResponse>;

  /** Fetch a versioned delta since a base revision (versioned-delta). */
  fetchVersionedDelta(
    ref: DatasetRef,
    baseRevision: DatasetRevision,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<VersionedDeltaResponse>;
}
