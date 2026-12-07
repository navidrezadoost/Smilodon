/**
 * Atomic snapshot installation (P02-W03) with crash recovery (D12).
 *
 * Lifecycle for a snapshot (datasetKey, scopeIdentity):
 *
 *   1. allocate a fresh `snapshotGeneration` (monotonic, per dataset+scope);
 *   2. write a `staged` manifest (invisible to readers);
 *   3. ingest chunks into the `staging` store, validating each chunk and accumulating
 *      per-chunk digests + record count;
 *   4. build integrity metadata and write it onto the staged manifest;
 *   5. verify completeness (record count matches), then in ONE transaction:
 *         - (generation CAS) reject if a newer generation has already published;
 *         - copy staged records → published `records` under (datasetKey, scope, newRevision);
 *         - mark the new manifest `published`;
 *         - advance the `meta` active pointer to `newRevision`;
 *         - delete the staged rows.
 *   6. On any failure the staged rows + staged manifest are abandoned and GC'd; the previous
 *      published revision remains active. A partially ingested snapshot is NEVER published.
 *
 * Recovery: {@link recover} abandons any `staged`/non-published manifest left behind by a
 * crash or worker termination, GC'ing its staged rows.
 *
 * The returned promise resolves ONLY after the publishing transaction commits (D12 ack rule).
 */

import {
  PublicationAbortedError,
  ScopeMismatchError,
  SnapshotIntegrityError,
  SnapshotInvalidError,
  StaleGenerationError,
  StorageQuotaError,
  SyncRevisionConflictError,
} from '../errors';
import type {
  DatasetRef,
  DatasetRevision,
  IntegrityMetadata,
  SnapshotChunk,
  SnapshotGeneration,
} from '../types';
import type { IdbStore, ManifestRecord } from './idb-store';
import type { OperationAuthorization } from '../access/operation-authorization';
import { digestChunk, digestChunks, digestDelta } from './integrity';
import {
  STORE_MANIFESTS,
  STORE_META,
  STORE_RECORDS,
  STORE_STAGING,
  manifestKey,
  metaActiveKey,
  metaGenerationKey,
  metaLeaderKey,
  recordKey,
  stageKey,
  withTransaction,
} from './schema';

interface StagedManifestRow {
  readonly id: string;
  readonly kind: 'manifest';
  readonly datasetKey: string;
  readonly scopeIdentity: string;
  readonly schemaVersion: number;
  readonly datasetRevision: DatasetRevision;
  readonly snapshotGeneration: SnapshotGeneration;
  /**
   * Lifecycle status (ADR-014): `staged` (invisible), `published` (committed server-side), `retired`
   * (superseded by a newer active revision), `abandoned` (failed/staged-then-abandoned).
   */
  readonly publicationStatus: 'staged' | 'published' | 'abandoned' | 'retired';
  readonly integrityMetadata: IntegrityMetadata;
  readonly stagingId: string;
  readonly createdAt: number;
  /** Opaque sync checkpoint committed atomically with this revision (P05). */
  readonly checkpoint?: unknown;
  /** ETag/validator of this representation (P05 conditional-snapshot). */
  readonly etag?: string;
  /** (ADR-014) When this revision ceased to be active (set at the next publish). Enables GC retention. */
  readonly retiredAt?: number;
  /** (ADR-015) Base revision this revision overlays; undefined => this revision is a full base. */
  readonly origin?: DatasetRevision;
  /** (ADR-015) Number of deltas since `origin`. Drives the flatten threshold. */
  readonly deltaCount?: number;
  /** (ADR-015) The upsert+delete key set of this delta (search/nav incremental update or invalidation). */
  readonly changedKeys?: readonly string[];
  /**
   * (P06-S3-R3 / B2) Reclamation-in-progress marker. Set on a retired manifest **before** its first
   * destructive batch so that an interrupted / partially-reclaimed revision is never exposed as a
   * valid *complete* pinned revision. The manifest stays present (rows already deleted remain, the
   * remainder is recoverable by a resumable pass); the marker is removed with the manifest only when
   * reclamation completes. Absent ⇒ the revision is not currently being reclaimed.
   */
  readonly reclaiming?: boolean;
  /** (P06-S3-R3 / B2) When reclamation of this revision began (diagnostic; with `reclaiming`). */
  readonly reclaimStartedAt?: number;
}

interface StagedRow {
  readonly id: string;
  readonly stagingId: string;
  readonly chunkIndex: number;
  readonly recordIndex: number;
  readonly optionKey: string;
  readonly value: unknown;
}

interface PublishedRow {
  readonly id: string;
  readonly datasetKey: string;
  readonly scopeIdentity: string;
  readonly datasetRevision: DatasetRevision;
  readonly optionKey: string;
  readonly value: unknown;
}

interface MetaRow {
  readonly id: string;
  readonly value: unknown;
}

export interface InstallResult {
  readonly datasetKey: string;
  readonly scopeIdentity: string;
  readonly datasetRevision: DatasetRevision;
  readonly snapshotGeneration: SnapshotGeneration;
  readonly integrityMetadata: IntegrityMetadata;
}

/** A single upsert (add/replace) or delete operation in a delta change set. */
export type DeltaOp =
  | { readonly op: 'upsert'; readonly key: string; readonly value: unknown }
  | { readonly op: 'delete'; readonly key: string };

/** Options for {@link SnapshotInstaller.applyDelta} (P05-W04). */
export interface ApplyDeltaOptions {
  /**
   * The revision the change set is based on. Must equal the currently-active revision or the
   * application is rejected with a {@link SyncRevisionConflictError} (the caller must resync).
   */
  readonly baseRevision: DatasetRevision;
  /**
   * CAS guard: the snapshot generation observed by the caller when it captured `baseRevision`.
   * If a newer generation has already published, the delta is rejected (stale) rather than applied
   * onto a different base. Optional; when omitted, baseRevision equality is the sole guard.
   */
  readonly baseGeneration?: SnapshotGeneration;
  /** The opaque sync checkpoint to commit atomically with the new revision (W04). */
  readonly checkpoint?: unknown;
  /** ETag/validator of the new representation, stored on the manifest (conditional-snapshot). */
  readonly etag?: string;
  /** Called after the publish transaction commits (never before the ack). */
  readonly onPublished?: (result: InstallResult) => void;
  /**
   * (DH-GA-SEC-01) Authorization the delta was begun under. When supplied, it is re-validated
   * INSIDE the atomic publish transaction (before the pointer flip): if the owning grant was revoked
   * /replaced/expired/scope-changed while the delta was computed, the transaction is ABORTED and no
   * overlay is published. This closes the TOCTOU between an entry check and the durable publish.
   */
  readonly authorization?: OperationAuthorization;
}

export interface DeltaApplyResult extends InstallResult {
  readonly baseRevision: DatasetRevision;
  readonly upserts: number;
  readonly deletes: number;
  readonly deletedKeys: readonly string[];
}

export interface InstallerOptions {
  /** Schema version recorded on the manifest (record-layout version). */
  readonly schemaVersion: number;
  /**
   * Optional integrity hook invoked with each chunk's records so callers may assemble the
   * dataset. Not required; the installer computes digests itself.
   */
  readonly onChunk?: (chunk: SnapshotChunk) => void;
  /**
   * (ADR-015) Maximum number of deltas allowed above a full base before the next delta triggers a
   * flatten (compaction) into a fresh base. Bounds read depth (INV-DEPTH). Default 8.
   */
  readonly maxDeltasPerBase?: number;
}

// ---- ADR-014 revision lifecycle / GC --------------------------------------

/**
 * Lifecycle state of a revision (ADR-014 §1), derived from the manifest's `publicationStatus` +
 * the active pointer. Distinct from the raw `PublicationStatus` because `COMMITTED_ACTIVE` vs
 * `RETIRED` both have `publicationStatus ∈ {published}` and are separated by active-pointer
 * identity.
 */
export type RevisionState =
  | 'STAGING'
  | 'ABANDONED'
  | 'COMMITTED_ACTIVE'
  | 'RETIRED';

/** Diagnostic descriptor of one revision (ADR-014 §6 — `listRevisions`). */
export interface RevisionDescriptor {
  readonly revision: DatasetRevision;
  readonly state: RevisionState;
  readonly generation: SnapshotGeneration;
  readonly createdAt: number;
  /** When the revision ceased to be active (absent while active). */
  readonly retiredAt?: number;
  /** (ADR-015) Base revision this revision overlays; absent for a full base. */
  readonly origin?: DatasetRevision;
  /** (ADR-015) Number of deltas since `origin`. */
  readonly deltaCount?: number;
  /** (ADR-015) The upsert+delete key set of this delta (search/nav invalidation). */
  readonly changedKeys?: readonly string[];
  readonly recordCount: number;
  /**
   * (P06-S3-R3 / B2) True while a retired revision is being reclaimed (marker present). A partial
   * reclamation is visible here (diagnostic) but never exposed as a valid complete pinned read.
   */
  readonly reclaiming?: boolean;
}

/**
 * (P06-S3-R3 / B3) Truthful outcome of one reclamation pass.
 *
 *  - `complete`      — the pass ran with no cancellation; every eligible revision was reclaimed (or
 *                      nothing was eligible). This is the ONLY status that means "a full, successful
 *                      reclamation pass".
 *  - `cancelled`     — cooperative cancellation was observed. The revision being reclaimed keeps its
 *                      manifest (marked reclaiming) and is resumable; already-committed batches stay
 *                      committed. **Not** a successful complete reclamation.
 *  - `interrupted`   — an unexpected error (quota/etc.) stopped a revision mid-stream; the manifest is
 *                      preserved (marked reclaiming) and resumable. Not complete.
 *  - `stale-leader`  — a leader-gated pass was fenced at a destructive transaction boundary (F01); the
 *                      mutation was rejected and the revision is preserved for the current leader.
 *  - `access-obsolete` — (DH-GA-SEC-01) the access grant the pass began under was revoked/locked/
 *                      replaced/scope-changed before a destructive transaction. The remaining
 *                      destructive work was ABORTED; already-committed batches stay committed and the
 *                      revision keeps its `reclaiming` marker (resumable by the current grant holder).
 *                      Not complete. Distinct from `cancelled` (cooperative cancellation) so the
 *                      pass is never reported as a successful or a plain-cancelled reclamation.
 */
export type ReclaimStatus = 'complete' | 'cancelled' | 'interrupted' | 'stale-leader' | 'access-obsolete';

/**
 * The lifecycle stage at which a non-complete pass stopped (B3 — distinguishes the documented
 * cancellation points). Only meaningful when {@link ReclaimResult.status} is not `complete`.
 *
 *  - `before-mutation`      — cancelled before any destructive batch was issued.
 *  - `after-authorization`  — cancelled after the pass passed authorization but before mutating.
 *  - `after-committed-batches` — cancelled after one or more batches had committed (rows deleted).
 *  - `between-batches`      — cancelled between the records/nav phases of a revision (nothing new
 *                             committed in the abrupt step, prior batches retained).
 *  - `before-manifest-delete`  — all rows of a revision were deleted but cancellation was observed
 *                             before the final manifest deletion (manifest preserved, resumable).
 *  - `already-completed`    — the targeted revision was already reclaimed (nothing to do).
 */
export type ReclaimCancellationStage =
  | 'before-mutation'
  | 'after-authorization'
  | 'after-committed-batches'
  | 'between-batches'
  | 'before-manifest-delete'
  | 'already-completed';

/**
 * Result of one bounded reclamation pass (ADR-014 §6 — `reclaimRetired`).
 * `deferred` counts retired revisions that were kept because they are still within the retention
 * window, have a live/unknown lease, or are otherwise protected.
 *
 * (P06-S3-R3 / B3) `status` + `stage` make cancellation truthful: an aborted/incomplete pass never
 * reports itself as a successful complete reclamation. `committedRecordRows` / `committedNavRows`
 * report the atomic batches that DID commit (they stay committed).
 */
export interface ReclaimResult {
  readonly reclaimedRevisions: DatasetRevision[];
  readonly deletedRecordRows: number;
  readonly deletedNavRows: number;
  readonly deferred: number;
  /** (B3) `complete` only when the pass fully completed without cancellation/interruption. */
  readonly status: ReclaimStatus;
  /** (B3) Where a non-complete pass stopped. */
  readonly stage?: ReclaimCancellationStage;
  /** (B3) Identities the pass marked `reclaiming` (recoverable, partially reclaimed) and did not finish. */
  readonly interruptedRevisions: DatasetRevision[];
}

/**
 * Lease probe contract consumed by GC (ADR-014 §3). P06-S1 provides the implementation; until it
 * lands, GC runs time-based retention only (treats lease state as `'unknown'`).
 */
export type LeaseProbe = (
  scopeIdentity: string,
  datasetKey: string,
  revision: DatasetRevision,
) => boolean | 'unknown';

/**
 * (P06-S3-R2 / F01) Authoritative leadership fencing for the reclamation mutation boundary.
 *
 * Carrying a preflight authorization *across* the reclamation path would leave a TOCTOU window: a
 * former leader could pass preflight authorization, lose leadership (another tab bumps the epoch),
 * and then still delete rows. To close it, the *authorized leader epoch* is carried into
 * {@link SnapshotInstaller.reclaimRetired} and re-validated **inside every destructive
 * leader-gated transaction** (records batches, nav batches, the final manifest deletion) — the same
 * `STORE_META` transaction that already owns the ADR-014 active-pointer guard.
 *
 * When `authorize` is supplied, the pass is *leader-gated*: each destructive transaction asserts the
 * epoch is still current and throws {@link StaleLeadershipError} (re-exported from the sync layer
 * to avoid a storage→sync dependency) if it is not. When omitted, reclamation behaves exactly as
 * before (manual / non-leader GC — no mandatory leadership ownership imposed on unrelated storage
 * maintenance callers such as `recover`).
 */
export interface ReclaimAuthorization {
  /** The leader epoch this pass is authorized under (must still be current in the persisted meta). */
  readonly leaderEpoch: number;
  /** Leader fencing generation key in `meta` (from `metaLeaderKey`). */
  readonly metaKey: string;
  /** Rejection raised when the epoch is no longer current at a destructive transaction boundary. */
  readonly onStale: (grantedEpoch: number, currentEpoch: number) => Error;
  /** Override the clock for retention when `ReclaimOptions.now` is absent (the leader clock). */
  readonly now?: () => number;
  /**
   * (P06-S3-R4 / R4-C) The exact `datasetKey` this authorization is valid for. The leader-gated GC
   * integration derives this from the authoritative {@link DatasetRef} (`grantForReclaim`). When
   * present, {@link SnapshotInstaller.reclaimRetired} rejects a mismatch against the pass's `ref`
   * BEFORE any destructive work — an authorization obtained for one dataset can never authorize
   * reclamation of another (no cross-dataset `metaLeaderKey` acceptance).
   */
  readonly datasetKey?: string;
  /**
   * (P06-S3-R4 / R4-C) The exact `scopeIdentity` this authorization is valid for. Checked together
   * with {@link datasetKey}; a mismatch against the pass's `ref` rejects the pass before mutation.
   */
  readonly scopeIdentity?: string;
}

export interface ReclaimOptions {
  /** Retention window (ms) after retirement before a revision may be reclaimed. Default 30000. */
  readonly retentionMs?: number;
  /** Bounded batch size for deletion (rows per transaction). Default 512. */
  readonly batchSize?: number;
  /**
   * Cross-tab lease probe (P06-S1). When it returns `true` the revision is protected; `'unknown'`
   * ⇒ falls back to the time-based retention floor (fail-safe). When omitted, behaves as `'unknown'`.
   */
  readonly isLeaseLive?: LeaseProbe;
  /**
   * Cooperative cancellation (P06-S3-R2 / F03): checked before the manifest stage and after every
   * atomic batch. An in-flight atomic batch retains its documented completion semantics; already
   * committed batches stay committed. On abort the pass throws {@link ReclaimCancelledError} so a
   * partially reclaimed revision keeps its manifest (never prematurely removed) and remains
   * recoverable by a later resumable pass.
   */
  readonly signal?: { readonly aborted: boolean };
  /**
   * (P06-S3-R2 / F01) Leader authorization carried through the destructive mutation boundary. When
   * set, each deletion transaction re-validates the leader epoch and throws
   * {@link StaleLeadershipError} if a newer leader took over. Omit for manual / non-leader GC.
   */
  readonly authorize?: ReclaimAuthorization;
  /**
   * (DH-GA-SEC-01) Access authorization the pass was begun under. When supplied, it is re-validated
   * INSIDE every destructive transaction (the same guarded `STORE_META` transaction that deletes
   * rows / removes the manifest): a revoke/lock/epoch-change during the pass ABORTS the remaining
   * destructive work rather than continuing to delete data under an obsolete grant. Already-committed
   * batches stay committed (a committed IndexedDB transaction cannot be rolled back); the marker
   * keeps the revision resumable by the current grant holder. A pass stopped this way reports
   * `status: 'access-obsolete'` (never `complete`).
   */
  readonly authorization?: OperationAuthorization;
  /** Override the clock (tests inject a controllable `now()`). */
  readonly now?: () => number;
}

function stagingIdFor(ref: DatasetRef, generation: SnapshotGeneration): string {
  return `${ref.scopeIdentity}\u0000${ref.datasetKey}\u0000g${String(generation).padStart(16, '0')}`;
}

export class SnapshotInstaller {
  constructor(
    private readonly store: IdbStore,
    private readonly opts: InstallerOptions,
  ) {}

  /**
   * Ensure an active published snapshot exists for `ref`. Returns the active manifest, or
   * null if none. Used by bootstrap (W07) to decide whether to download.
   */
  async getActive(ref: DatasetRef): Promise<ManifestRecord | null> {
    return this.store.getActiveManifest(ref);
  }

  /**
   * Install a full snapshot from an ordered async iterable of chunks.
   *
   * @param chunks ordered chunks (index 0..n-1). Any gap/duplicate index is rejected.
   */
  async install(
    ref: DatasetRef,
    chunks: AsyncIterable<SnapshotChunk> | Iterable<SnapshotChunk>,
    opts: {
      readonly checkpoint?: unknown;
      readonly etag?: string;
      /**
       * (DH-GA-SEC-01) Authorization the snapshot install was begun under. When supplied, it is
       * re-validated INSIDE the atomic publish transaction just before the pointer flip: if the
       * owning grant was revoked/replaced/expired/scope-changed during download or staging, the
       * publish is ABORTED (staged rows abandoned) and the previous revision stays active.
       */
      readonly authorization?: OperationAuthorization;
    } = {},
  ): Promise<InstallResult> {
    const generation = await this.store.allocateGeneration(ref);
    const stagingId = stagingIdFor(ref, generation);
    const revision: DatasetRevision = generation; // revision mirrors generation for full snapshots
    const created = Date.now();

    const stagedManifest: StagedManifestRow = {
      id: manifestKey(ref.datasetKey, ref.scopeIdentity, revision),
      kind: 'manifest',
      datasetKey: ref.datasetKey,
      scopeIdentity: ref.scopeIdentity,
      schemaVersion: this.opts.schemaVersion,
      datasetRevision: revision,
      snapshotGeneration: generation,
      publicationStatus: 'staged',
      integrityMetadata: {
        algorithm: 'fnv1a32',
        recordCount: 0,
        chunkCount: 0,
        chunkDigests: [],
        aggregateDigest: '',
      },
      stagingId,
      createdAt: created,
      checkpoint: opts.checkpoint,
      etag: opts.etag,
    };

    // (2) write the staged manifest, invisible to readers (readers only follow the active pointer).
    await this.writeStagedManifest(stagedManifest);

    try {
      // (3) ingest chunks with validation + digest accumulation.
      const chunkDigests: string[] = [];
      let recordCount = 0;
      let expectedIndex = 0;
      for await (const chunk of chunks as AsyncIterable<SnapshotChunk>) {
        if (!chunk || typeof chunk !== 'object') {
          throw new SnapshotInvalidError('chunk is not an object');
        }
        if (chunk.index !== expectedIndex) {
          throw new SnapshotInvalidError(
            `chunk index out of order: expected ${expectedIndex}, got ${chunk.index}`,
            { expectedIndex, gotIndex: chunk.index },
          );
        }
        if (!Array.isArray(chunk.records)) {
          throw new SnapshotInvalidError('chunk.records must be an array');
        }
        this.opts.onChunk?.(chunk);

        // Validate records and stage them in ONE transaction (all chunks land in staging).
        const stagedRows: StagedRow[] = chunk.records.map((r, i) => {
          if (!r || typeof r.key !== 'string' || r.key.length === 0) {
            throw new SnapshotInvalidError('record key must be a non-empty string');
          }
          return {
            id: stageKey(stagingId, chunk.index, i),
            stagingId,
            chunkIndex: chunk.index,
            recordIndex: i,
            optionKey: r.key,
            value: r.value,
          };
        });
        const digest = digestChunk(chunk.records);
        chunkDigests.push(digest);
        recordCount += chunk.records.length;

        await this.stageRows(stagedRows);
        expectedIndex += 1;
      }

      if (expectedIndex === 0) {
        throw new SnapshotInvalidError('snapshot has zero chunks');
      }

      // (4) finalize integrity metadata on the staged manifest.
      const integrityMetadata: IntegrityMetadata = {
        algorithm: 'fnv1a32',
        recordCount,
        chunkCount: chunkDigests.length,
        chunkDigests,
        aggregateDigest: digestChunks(chunkDigests),
      };
      await this.updateStagedIntegrity(stagedManifest, integrityMetadata);

      // (5) atomic publish.
      await this.publish(ref, revision, generation, stagedManifest, integrityMetadata, opts.authorization);

      return {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        datasetRevision: revision,
        snapshotGeneration: generation,
        integrityMetadata,
      };
    } catch (e) {
      // (6) abandon on any failure; nothing becomes visible.
      await this.abandon(ref, revision, generation, stagingId).catch(() => {
        /* best-effort GC; recovery will clean up */
      });
      if (e instanceof SnapshotInvalidError || e instanceof SnapshotIntegrityError) {
        throw e;
      }
      if (isQuotaError(e)) {
        throw new StorageQuotaError('storage quota exceeded during snapshot install', e);
      }
      throw new PublicationAbortedError('snapshot install failed; staged data abandoned', e);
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
  async applyDelta(
    ref: DatasetRef,
    ops: readonly DeltaOp[],
    opts: ApplyDeltaOptions,
  ): Promise<DeltaApplyResult> {
    // Validate ops before doing any work.
    for (const op of ops) {
      if (!op || typeof op !== 'object') throw new SnapshotInvalidError('delta op is not an object');
      if (typeof op.key !== 'string' || op.key.length === 0) {
        throw new SnapshotInvalidError('delta op key must be a non-empty string');
      }
      if (op.op !== 'upsert' && op.op !== 'delete') {
        throw new SnapshotInvalidError(`unknown delta op: ${String((op as { op?: unknown }).op)}`);
      }
    }

    // Base CAS: verify base is active up front for a fast, clear error (publish re-checks).
    const active = await this.store.getActiveManifest(ref);
    const activeRev = active ? active.datasetRevision : null;
    if (activeRev !== opts.baseRevision) {
      throw new SyncRevisionConflictError('delta base revision is not the active revision', {
        baseRevision: opts.baseRevision,
        activeRevision: activeRev,
      });
    }
    if (opts.baseGeneration !== undefined && active && active.snapshotGeneration > opts.baseGeneration) {
      throw new StaleGenerationError('a newer generation published since delta was captured', {
        capturedGeneration: opts.baseGeneration,
        activeGeneration: active.snapshotGeneration,
      });
    }

    // Each overlay chains to the IMMEDIATELY PRECEDING active revision (`origin` = previous
    // revision), forming a linear parent chain that `resolveChain` walks. This is what preserves
    // tombstones: a delete in revision N is visible to every later revision because they descend
    // from N. `deltaCount` counts overlays above the base (a full revision with no `origin`); when
    // it reaches `maxDeltasPerBase`, the next delta flattens the active revision into a fresh full
    // base first, then overlays onto it (INV-DEPTH).
    const maxDeltas = Math.max(1, Math.floor(this.opts.maxDeltasPerBase ?? 8));
    let writeOrigin: DatasetRevision | undefined = active?.datasetRevision;
    const priorDeltaCount = active?.origin === undefined ? 0 : (active.deltaCount ?? 1);

    // Capacity: if stacking one more delta would exceed `maxDeltasPerBase` above the base, flatten
    // the active revision into a fresh full base first, then overlay onto it (deltaCount resets).
    // The flatten advances the active pointer to the new base, which becomes the fencing base for
    // this delta's publish (semantically identical to `opts.baseRevision`).
    let deltaCount = priorDeltaCount + 1;
    let fenceBase = opts.baseRevision;
    if (active && priorDeltaCount >= maxDeltas) {
      // (DH-GA-SEC-01) A flatten triggered inside this delta is part of the SAME authorized
      // operation: thread the authorization through so the flatten's pointer flip is also rejected
      // once the owning grant is obsolete (a revoke during flatten must not publish a new base).
      const flat = await this.flatten(ref, active.datasetRevision, { authorization: opts.authorization });
      writeOrigin = flat.datasetRevision;
      fenceBase = flat.datasetRevision;
      deltaCount = 1;
    }

    const generation = await this.store.allocateGeneration(ref);
    const revision: DatasetRevision = generation;
    const created = Date.now();

    // Collapse ops to a per-key change set (last-write-wins within the change set).
    const changed = new Map<string, { value: unknown; deleted: boolean }>();
    let upserts = 0;
    let deletes = 0;
    const deletedKeys: string[] = [];
    for (const op of ops) {
      if (op.op === 'upsert') {
        changed.set(op.key, { value: op.value, deleted: false });
        upserts += 1;
      } else {
        // A delete of a key that does not exist anywhere in the resolved state is still a
        // tombstone at this revision (idempotent, harmless); record it for search invalidation.
        changed.set(op.key, { value: undefined, deleted: true });
        deletes += 1;
        deletedKeys.push(op.key);
      }
    }
    const changedKeys = [...changed.keys()].sort();
    // Resolved record count after this delta = base count + net live change (for integrity only;
    // the publish no longer enumerates rows). Compute net only when cheap: from the base count and
    // the set of changed keys we could resolve each changed key's prior existence; we do that here
    // in O(change) point lookups rather than an O(N) scan.
    let recordCount = active?.integrityMetadata.recordCount ?? 0;
    if (writeOrigin !== undefined) {
      const priorLive = await this.store.resolveByKeys(ref, writeOrigin, changedKeys);
      for (const key of changedKeys) {
        const existed = priorLive.has(key);
        const nowLive = !changed.get(key)!.deleted;
        if (!existed && nowLive) recordCount += 1;
        else if (existed && !nowLive) recordCount -= 1;
      }
    } else {
      // First delta with no prior base is impossible (base CAS above requires an active rev).
      recordCount = [...changed.values()].filter((c) => !c.deleted).length;
    }

    // (P05-R1 Task 4) Delta integrity: a delta has no full-content chunk list, so we define its
    // own integrity contract — a single logical "chunk" whose digest covers the delta's base
    // identity + canonical ordered change set. This is internally consistent
    // (`chunkCount === chunkDigests.length === 1`, `aggregateDigest === digestChunks([deltaDigest])`)
    // and content-distinguishing: two different deltas (or the same ops on different bases) never
    // share an aggregate digest. It is NOT the digest of the resulting full logical dataset; that
    // distinction is documented on `digestDelta` and relied on by bootstrap (which must not treat a
    // delta digest as an HTTP ETag).
    const deltaDigest = digestDelta(writeOrigin ?? opts.baseRevision, [...changed.entries()].map(
      ([key, c]) => ({ key, deleted: c.deleted, value: c.value }),
    ));

    const stagedManifest: StagedManifestRow = {
      id: manifestKey(ref.datasetKey, ref.scopeIdentity, revision),
      kind: 'manifest',
      datasetKey: ref.datasetKey,
      scopeIdentity: ref.scopeIdentity,
      schemaVersion: this.opts.schemaVersion,
      datasetRevision: revision,
      snapshotGeneration: generation,
      publicationStatus: 'staged',
      integrityMetadata: {
        algorithm: 'fnv1a32',
        recordCount,
        chunkCount: 1,
        chunkDigests: [deltaDigest],
        aggregateDigest: digestChunks([deltaDigest]),
      },
      stagingId: '',
      createdAt: created,
      checkpoint: opts.checkpoint,
      etag: opts.etag,
      ...(writeOrigin !== undefined ? { origin: writeOrigin } : {}),
      deltaCount,
      changedKeys,
    };

    try {
      // (DH-GA-SEC-01) A client-cancel/abort of the delta is not itself an authorization boundary,
      // but if the owning grant was replaced while the delta was computed, we must not even begin
      // the publish transaction. The load-bearing check is inside the transaction (below); this is a
      // cheap fast-fail so a clearly-obsolete delta never reaches the txn.
      opts.authorization?.assertCurrent('delta apply (pre-publish)');
      // Atomic publish: put only the changed overlay rows + tombstone rows + manifest in ONE txn.
      await this.publishDeltaOverlay(
        ref,
        revision,
        generation,
        stagedManifest,
        fenceBase,
        changed,
        opts.authorization,
      );

      const result: DeltaApplyResult = {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        datasetRevision: revision,
        snapshotGeneration: generation,
        integrityMetadata: stagedManifest.integrityMetadata,
        baseRevision: opts.baseRevision,
        upserts,
        deletes,
        deletedKeys,
      };
      opts.onPublished?.(result);
      return result;
    } catch (e) {
      if (
        e instanceof SnapshotInvalidError ||
        e instanceof SnapshotIntegrityError ||
        e instanceof SyncRevisionConflictError ||
        e instanceof StaleGenerationError
      ) {
        throw e;
      }
      if (isQuotaError(e)) {
        throw new StorageQuotaError('storage quota exceeded during delta apply', e);
      }
      throw new PublicationAbortedError('delta apply failed; overlay abandoned', e);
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
  private async publishDeltaOverlay(
    ref: DatasetRef,
    revision: DatasetRevision,
    generation: SnapshotGeneration,
    stagedManifest: StagedManifestRow,
    baseRevision: DatasetRevision,
    changed: ReadonlyMap<string, { value: unknown; deleted: boolean }>,
    authorization?: OperationAuthorization,
  ): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS, STORE_RECORDS],
      'readwrite',
      async (s) => {
        // (DH-GA-SEC-01) Re-validate authorization INSIDE the delta publish transaction, BEFORE any
        // overlay write or pointer flip. A revoke/lock/epoch-change during delta computation throws
        // here and ABORTS the transaction: no overlay is published. (An already-committed tx cannot
        // be rolled back; the guarantee is that this one is never allowed to commit.)
        authorization?.assertCurrent('delta publish');
        const activeMeta = await s.get<MetaRow>(
          STORE_META,
          metaActiveKey(ref.datasetKey, ref.scopeIdentity),
        );
        const activeRev = activeMeta ? (activeMeta.value as DatasetRevision) : 0;
        if (activeRev !== baseRevision) {
          throw new SyncRevisionConflictError('base revision changed during delta publish', {
            baseRevision,
            activeRevision: activeRev,
          });
        }
        const activeManifest = activeRev
          ? await s.get<StagedManifestRow>(
              STORE_MANIFESTS,
              manifestKey(ref.datasetKey, ref.scopeIdentity, activeRev),
            )
          : undefined;
        if (activeManifest && activeManifest.snapshotGeneration >= generation) {
          throw new StaleGenerationError('a newer/equal generation is already published', {
            attemptedGeneration: generation,
            activeGeneration: activeManifest.snapshotGeneration,
          });
        }

        const writes: Promise<unknown>[] = [];
        // Write only the changed overlay rows (upserts and tombstones) into the new revision.
        for (const [key, change] of changed) {
          writes.push(
            s.put(STORE_RECORDS, {
              id: recordKey(ref.datasetKey, ref.scopeIdentity, revision, key),
              datasetKey: ref.datasetKey,
              scopeIdentity: ref.scopeIdentity,
              datasetRevision: revision,
              optionKey: key,
              value: change.deleted ? undefined : change.value,
              ...(change.deleted ? { deleted: true } : {}),
            } satisfies PublishedRow & { deleted?: boolean }),
          );
        }

        writes.push(
          s.put(STORE_MANIFESTS, {
            ...stagedManifest,
            publicationStatus: 'published',
          } satisfies StagedManifestRow),
        );
        // (ADR-014) Retire the base revision in the same transaction that flips the pointer.
        if (activeManifest && activeManifest.datasetRevision !== revision) {
          writes.push(
            s.put(STORE_MANIFESTS, {
              ...activeManifest,
              publicationStatus: 'retired',
              retiredAt: activeManifest.retiredAt ?? Date.now(),
            } satisfies StagedManifestRow),
          );
        }
        writes.push(
          s.put(STORE_META, {
            id: metaActiveKey(ref.datasetKey, ref.scopeIdentity),
            value: revision,
          } satisfies MetaRow),
        );
        writes.push(
          s.put(STORE_META, {
            id: metaGenerationKey(ref.datasetKey, ref.scopeIdentity),
            value: generation,
          } satisfies MetaRow),
        );
        await Promise.all(writes);
      },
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
  async flatten(
    ref: DatasetRef,
    revision: DatasetRevision,
    opts: { readonly pageSize?: number; readonly authorization?: OperationAuthorization } = {},
  ): Promise<{ readonly datasetRevision: DatasetRevision }> {
    const manifest = await this.store.getManifest(ref, revision);
    if (!manifest) {
      throw new SnapshotInvalidError('flatten target manifest not found', { revision });
    }
    // A full base has nothing to flatten.
    if (manifest.origin === undefined) {
      return { datasetRevision: revision };
    }

    const pageSize = Math.max(1, Math.floor(opts.pageSize ?? 2000));
    const generation = await this.store.allocateGeneration(ref);
    const newRevision: DatasetRevision = generation;
    const created = Date.now();

    // The resolved live state is streamed through the overlay-aware reader below (bounded merge,
    // tombstones already filtered out), so no separate chain resolution is needed here.

    const stagedManifest: StagedManifestRow = {
      id: manifestKey(ref.datasetKey, ref.scopeIdentity, newRevision),
      kind: 'manifest',
      datasetKey: ref.datasetKey,
      scopeIdentity: ref.scopeIdentity,
      schemaVersion: this.opts.schemaVersion,
      datasetRevision: newRevision,
      snapshotGeneration: generation,
      publicationStatus: 'staged',
      integrityMetadata: {
        algorithm: 'fnv1a32',
        recordCount: 0,
        chunkCount: 0,
        chunkDigests: [],
        aggregateDigest: '',
      },
      stagingId: '',
      createdAt: created,
    };

    // Ingest resolved records into a *fresh revision namespace* in bounded batches. We write
    // directly to `records` keyed by the new revision — no staging store, no full-set transaction.
    let recordCount = 0;
    // Per-batch digests accumulated in write (== key) order, so the flattened base carries a
    // real full-content integrity manifest: `chunkCount === chunkDigests.length` and
    // `aggregateDigest === digestChunks(chunkDigests)`, matching the snapshot-install contract.
    const chunkDigests: string[] = [];
    try {
      let batch: Array<{ optionKey: string; value: unknown }> = [];
      const flush = async () => {
        if (batch.length === 0) return;
        const rows = batch;
        batch = [];
        const db = await this.store.getDb();
        await withTransaction(db, [STORE_RECORDS], 'readwrite', async (s) => {
          const writes = rows.map((r) =>
            s.put(STORE_RECORDS, {
              id: recordKey(ref.datasetKey, ref.scopeIdentity, newRevision, r.optionKey),
              datasetKey: ref.datasetKey,
              scopeIdentity: ref.scopeIdentity,
              datasetRevision: newRevision,
              optionKey: r.optionKey,
              value: r.value,
            } satisfies PublishedRow),
          );
          await Promise.all(writes);
        });
        recordCount += rows.length;
        // Digest the actual stored rows (key + value) exactly as a snapshot chunk would be hashed.
        chunkDigests.push(digestChunk(rows.map((r) => ({ key: r.optionKey, value: r.value }))));
        // Yield between batches so a long flatten never starves a concurrent delta/publish.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      };

      for await (const rec of this.store.streamOrdered(ref, revision, pageSize)) {
        batch.push({ optionKey: rec.optionKey, value: rec.value });
        if (batch.length >= pageSize) await flush();
      }
      await flush();

      // Finalize the staged manifest, then atomically publish the new base. The integrity manifest
      // is the real full-content one accumulated during flush (chunkDigests covers every batch).
      const finalizedIntegrity = {
        algorithm: 'fnv1a32' as const,
        recordCount,
        chunkCount: chunkDigests.length,
        chunkDigests,
        aggregateDigest: digestChunks(chunkDigests),
      };
      await this.writeStagedManifest({
        ...stagedManifest,
        integrityMetadata: finalizedIntegrity,
      });
      await this.publishFlattenedBase(
        ref,
        newRevision,
        generation,
        {
          ...stagedManifest,
          integrityMetadata: finalizedIntegrity,
        },
        manifest.datasetRevision,
        opts.authorization,
      );
      return { datasetRevision: newRevision };
    } catch (e) {
      // Crash/abort mid-flatten: drop the partial base's rows; the old chain stays intact.
      await this.store.deleteRevisionRecords(ref, newRevision).catch(() => undefined);
      await this.deleteRetiredManifest(ref, newRevision).catch(() => undefined);
      if (
        e instanceof SnapshotInvalidError ||
        e instanceof SnapshotIntegrityError ||
        e instanceof SyncRevisionConflictError ||
        e instanceof StaleGenerationError
      ) {
        throw e;
      }
      if (isQuotaError(e)) {
        throw new StorageQuotaError('storage quota exceeded during flatten', e);
      }
      throw new PublicationAbortedError('flatten failed; partial base abandoned', e);
    }
  }

  /**
   * Atomically publish a flattened full base: mark it `published`, retire the previous active
   * revision, and advance the active pointer — but ONLY if the previous active revision is still
   * the one we flattened. If a concurrent delta already advanced past it, the flattened base is
   * kept as a non-active published base (it is still a valid full base and may be used as an
   * origin by a later delta) but the pointer is not moved backwards.
   */
  private async publishFlattenedBase(
    ref: DatasetRef,
    revision: DatasetRevision,
    generation: SnapshotGeneration,
    stagedManifest: StagedManifestRow,
    flattenedFrom: DatasetRevision,
    authorization?: OperationAuthorization,
  ): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS],
      'readwrite',
      async (s) => {
        // (DH-GA-SEC-01) Re-validate authorization INSIDE the flatten publish transaction, before
        // the active-pointer flip. A revoke during a long flatten aborts the pointer advance: the
        // partial base is abandoned (its rows GC'd by the caller's catch), the old chain stays
        // active. A committed transaction cannot be rolled back — this transaction is simply never
        // allowed to commit once its grant is obsolete.
        authorization?.assertCurrent('flatten publish');
        const activeMeta = await s.get<MetaRow>(
          STORE_META,
          metaActiveKey(ref.datasetKey, ref.scopeIdentity),
        );
        const activeRev = activeMeta ? (activeMeta.value as DatasetRevision) : 0;
        const writes: Promise<unknown>[] = [];
        if (activeRev !== flattenedFrom) {
          // A concurrent delta advanced already; do NOT clobber it. Record the base as a published
          // (non-active) base then bail — it remains addressable as an origin.
          writes.push(
            s.put(STORE_MANIFESTS, { ...stagedManifest, publicationStatus: 'published' } satisfies StagedManifestRow),
          );
          await Promise.all(writes);
          return;
        }
        const activeManifest = await s.get<StagedManifestRow>(
          STORE_MANIFESTS,
          manifestKey(ref.datasetKey, ref.scopeIdentity, flattenedFrom),
        );
        writes.push(
          s.put(STORE_MANIFESTS, { ...stagedManifest, publicationStatus: 'published' } satisfies StagedManifestRow),
        );
        if (activeManifest) {
          writes.push(
            s.put(STORE_MANIFESTS, {
              ...activeManifest,
              publicationStatus: 'retired',
              retiredAt: activeManifest.retiredAt ?? Date.now(),
            } satisfies StagedManifestRow),
          );
        }
        writes.push(
          s.put(STORE_META, {
            id: metaActiveKey(ref.datasetKey, ref.scopeIdentity),
            value: revision,
          } satisfies MetaRow),
        );
        writes.push(
          s.put(STORE_META, {
            id: metaGenerationKey(ref.datasetKey, ref.scopeIdentity),
            value: generation,
          } satisfies MetaRow),
        );
        await Promise.all(writes);
      },
    );
  }

  private async writeStagedManifest(row: StagedManifestRow): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_MANIFESTS], 'readwrite', async (s) => {
      await s.put(STORE_MANIFESTS, row);
    });
  }

  private async stageRows(rows: StagedRow[]): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_STAGING], 'readwrite', async (s) => {
      // Issue all puts synchronously in this tick so the transaction stays active.
      const reqs = rows.map((r) => s.put(STORE_STAGING, r));
      await Promise.all(reqs);
    });
  }

  private async updateStagedIntegrity(
    row: StagedManifestRow,
    integrityMetadata: IntegrityMetadata,
  ): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_MANIFESTS], 'readwrite', async (s) => {
      const existing = await s.get<StagedManifestRow>(STORE_MANIFESTS, row.id);
      if (!existing) {
        throw new SnapshotInvalidError('staged manifest vanished before finalize');
      }
      await s.put(STORE_MANIFESTS, { ...existing, integrityMetadata });
    });
  }

  /**
   * (5) The single atomic publishing transaction. Everything commits together or not at all.
   */
  private async publish(
    ref: DatasetRef,
    revision: DatasetRevision,
    generation: SnapshotGeneration,
    stagedManifest: StagedManifestRow,
    integrityMetadata: IntegrityMetadata,
    authorization?: OperationAuthorization,
  ): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS, STORE_RECORDS, STORE_STAGING],
      'readwrite',
      async (s) => {
        // (DH-GA-SEC-01) Re-validate authorization INSIDE the publish transaction, BEFORE any
        // pointer flip or row write. If the owning grant was revoked/replaced/expired/scope-changed
        // during download or staging, throwing here ABORTS this transaction: nothing publishes and
        // the caller's catch abandons the staged rows. This is the load-bearing boundary check
        // (the entry guard in ScopedHub is necessary but not sufficient — it runs before many awaits).
        authorization?.assertCurrent('snapshot publish');
        // Generation CAS: refuse to publish if a newer generation already advanced active.
        const activeMeta = await s.get<MetaRow>(
          STORE_META,
          metaActiveKey(ref.datasetKey, ref.scopeIdentity),
        );
        const activeRev = activeMeta ? (activeMeta.value as DatasetRevision) : 0;
        const activeManifest = activeRev
          ? await s.get<StagedManifestRow>(
              STORE_MANIFESTS,
              manifestKey(ref.datasetKey, ref.scopeIdentity, activeRev),
            )
          : undefined;
        if (activeManifest && activeManifest.snapshotGeneration > generation) {
          // A newer generation has already published; reject this stale publish.
          throw new StaleGenerationError('a newer snapshot generation is already published', {
            attemptedGeneration: generation,
            activeGeneration: activeManifest.snapshotGeneration,
          });
        }

        // Scan the staging store and filter by this snapshot's staging id.
        const stagedRows = await s.getAll<StagedRow>(STORE_STAGING);
        const mine = stagedRows.filter((r) => r.stagingId === stagedManifest.stagingId);
        if (mine.length !== integrityMetadata.recordCount) {
          throw new SnapshotIntegrityError(
            `staged record count ${mine.length} != expected ${integrityMetadata.recordCount}`,
            { staged: mine.length, expected: integrityMetadata.recordCount },
          );
        }

        // Issue all writes synchronously in this tick so the transaction stays active.
        const writes: Promise<unknown>[] = [];
        for (const r of mine) {
          const pub: PublishedRow = {
            id: recordKey(ref.datasetKey, ref.scopeIdentity, revision, r.optionKey),
            datasetKey: ref.datasetKey,
            scopeIdentity: ref.scopeIdentity,
            datasetRevision: revision,
            optionKey: r.optionKey,
            value: r.value,
          };
          writes.push(s.put(STORE_RECORDS, pub));
        }

        // Mark the new manifest published.
        const published: StagedManifestRow = {
          ...stagedManifest,
          integrityMetadata,
          publicationStatus: 'published',
        };
        writes.push(s.put(STORE_MANIFESTS, published));

        // (ADR-014) Stamp the previously-active revision as retired in the SAME transaction that
        // flips the pointer, so a crash cannot leave a revision both active and retired.
        if (activeManifest && activeManifest.datasetRevision !== revision) {
          writes.push(
            s.put(STORE_MANIFESTS, {
              ...activeManifest,
              publicationStatus: 'retired',
              retiredAt: activeManifest.retiredAt ?? Date.now(),
            } satisfies StagedManifestRow),
          );
        }

        // Advance the active pointer (the atomic visibility flip) + generation counter.
        writes.push(
          s.put(STORE_META, {
            id: metaActiveKey(ref.datasetKey, ref.scopeIdentity),
            value: revision,
          } satisfies MetaRow),
        );
        writes.push(
          s.put(STORE_META, {
            id: metaGenerationKey(ref.datasetKey, ref.scopeIdentity),
            value: generation,
          } satisfies MetaRow),
        );

        // Delete staged rows for this staging id.
        for (const r of mine) {
          writes.push(s.del(STORE_STAGING, r.id));
        }

        await Promise.all(writes);
      },
    );
  }

  /** Abandon a failed in-flight snapshot: GC staged rows, mark manifest abandoned. */
  private async abandon(
    ref: DatasetRef,
    revision: DatasetRevision,
    _generation: SnapshotGeneration,
    stagingId: string,
  ): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(db, [STORE_MANIFESTS, STORE_STAGING], 'readwrite', async (s) => {
      const rows = await s.getAll<StagedRow>(STORE_STAGING);
      const writes: Promise<unknown>[] = [];
      for (const r of rows) {
        if (r.stagingId === stagingId) writes.push(s.del(STORE_STAGING, r.id));
      }
      const id = manifestKey(ref.datasetKey, ref.scopeIdentity, revision);
      const existing = await s.get<StagedManifestRow>(STORE_MANIFESTS, id);
      if (existing && existing.publicationStatus === 'staged') {
        writes.push(s.put(STORE_MANIFESTS, { ...existing, publicationStatus: 'abandoned' }));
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
  async recover(ref: DatasetRef): Promise<number> {
    const db = await this.store.getDb();
    const recovered = await withTransaction(db, [STORE_MANIFESTS, STORE_STAGING], 'readwrite', async (s) => {
      const all = await s.request<StagedManifestRow[]>(STORE_MANIFESTS, (store) =>
        store.index('byActive').getAll(),
      );
      const staged = all.filter(
        (m) =>
          m.datasetKey === ref.datasetKey &&
          m.scopeIdentity === ref.scopeIdentity &&
          m.publicationStatus === 'staged',
      );
      const stagingRows = await s.getAll<StagedRow>(STORE_STAGING);
      const writes: Promise<unknown>[] = [];
      for (const m of staged) {
        for (const r of stagingRows) {
          if (r.stagingId === m.stagingId) writes.push(s.del(STORE_STAGING, r.id));
        }
        writes.push(s.put(STORE_MANIFESTS, { ...m, publicationStatus: 'abandoned' }));
      }
      await Promise.all(writes);
      return staged.length;
    });
    // Kick one bounded reclamation pass (fail-safe: never let GC break recovery).
    await this.reclaimRetired(ref).catch(() => undefined);
    return recovered;
  }

  /**
   * List every revision of `(scope, dataset)` with its derived lifecycle state (ADR-014 §6).
   * Diagnostic/observability surface; not used by readers. State is derived from the manifest's
   * `publicationStatus` plus active-pointer identity (`COMMITTED_ACTIVE` vs `RETIRED`).
   */
  async listRevisions(ref: DatasetRef): Promise<RevisionDescriptor[]> {
    const active = await this.store.getActiveManifest(ref);
    const activeRev = active ? active.datasetRevision : null;
    const manifests = await this.store.listManifests(ref);
    return manifests.map((m) => this.describeRevision(m, activeRev));
  }

  private describeRevision(m: ManifestRecord, activeRev: DatasetRevision | null): RevisionDescriptor {
    let state: RevisionState;
    switch (m.publicationStatus) {
      case 'staged':
        state = 'STAGING';
        break;
      case 'abandoned':
        state = 'ABANDONED';
        break;
      case 'retired':
        state = 'RETIRED';
        break;
      case 'published':
      default:
        // Published manifest: active-pointer identity distinguishes active from retired (ADR-014).
        // A published-but-not-active manifest (e.g. retired but not yet re-stamped) is treated as
        // RETIRED — it is never the active revision.
        state = activeRev === m.datasetRevision ? 'COMMITTED_ACTIVE' : 'RETIRED';
        break;
    }
    return {
      revision: m.datasetRevision,
      state,
      generation: m.snapshotGeneration,
      createdAt: m.createdAt,
      ...(m.retiredAt !== undefined ? { retiredAt: m.retiredAt } : {}),
      ...(m.origin !== undefined ? { origin: m.origin } : {}),
      ...(m.deltaCount !== undefined ? { deltaCount: m.deltaCount } : {}),
      ...(m.reclaiming === true ? { reclaiming: true } : {}),
      recordCount: m.integrityMetadata?.recordCount ?? 0,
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
  async reclaimRetired(ref: DatasetRef, opts: ReclaimOptions = {}): Promise<ReclaimResult> {
    const retentionMs = Math.max(0, opts.retentionMs ?? 30_000);
    const now = opts.now ?? opts.authorize?.now ?? (() => Date.now());
    const batchSize = Math.max(1, Math.floor(opts.batchSize ?? 512));
    const authorize = opts.authorize;

    // (P06-S3-R4 / R4-C) Bind the authorization to the EXACT target dataset/scope. An authorization
    // obtained for one (datasetKey, scopeIdentity) must NEVER authorize reclamation of another: a
    // caller could otherwise pass a `ref` for dataset X while presenting a leader grant (metaKey) for
    // dataset Y and delete X's rows under Y's leadership. Reject a mismatch BEFORE any destructive
    // work (before the preflight epoch check and before any batch), and additionally require that the
    // carried metaKey is exactly the fencing key derived from THIS ref (no unrelated metaLeaderKey).
    if (authorize) {
      const expectedMetaKey = metaLeaderKey(ref.datasetKey, ref.scopeIdentity);
      const datasetMismatch =
        authorize.datasetKey !== undefined && authorize.datasetKey !== ref.datasetKey;
      const scopeMismatch =
        authorize.scopeIdentity !== undefined && authorize.scopeIdentity !== ref.scopeIdentity;
      if (datasetMismatch || scopeMismatch || authorize.metaKey !== expectedMetaKey) {
        throw new ScopeMismatchError('ReclaimAuthorization does not match the target dataset/scope', {
          ref: { datasetKey: ref.datasetKey, scopeIdentity: ref.scopeIdentity },
          authorize: {
            datasetKey: authorize.datasetKey,
            scopeIdentity: authorize.scopeIdentity,
            metaKey: authorize.metaKey,
          },
          expectedMetaKey,
        });
      }
    }

    // (P06-S3-R2 / F01) Front (preflight) leadership check — fast-fail a leader already known to be
    // stale, and keep the preflight behaviour of P06-S2. This is NOT the load-bearing fence: the
    // epoch is re-validated again *inside every destructive transaction* below, which is what closes
    // the authorize→takeover→resume TOCTOU. When no `authorize` is set this is manual/non-leader GC.
    if (authorize) {
      await this.assertLeaderEpoch(ref, authorize);
    }

    // (DH-GA-SEC-01) Fast-fail a pass whose access grant is already obsolete at entry: issue NO
    // destructive work at all (nothing to resume — no marker, no batch). The in-transaction guard
    // below is the load-bearing fence for a grant that goes obsolete *during* the pass.
    if (opts.authorization && !opts.authorization.isCurrent()) {
      return {
        reclaimedRevisions: [],
        deletedRecordRows: 0,
        deletedNavRows: 0,
        deferred: 0,
        status: 'access-obsolete',
        interruptedRevisions: [],
      };
    }

    // (B3) Truthful cancellation: the accumulator records whether/when the pass stopped short of a
    // full, successful reclamation. `aborted(stage)` finalizes a non-`complete` result. A pass that
    // completes with no cancellation is the only one that reports `status: 'complete'`.
    const reclaimedRevisions: DatasetRevision[] = [];
    const interruptedRevisions: DatasetRevision[] = [];
    let deletedRecordRows = 0;
    let deletedNavRows = 0;
    let deferred = 0;
    const finish = (
      status: ReclaimStatus,
      stage?: ReclaimCancellationStage,
    ): ReclaimResult => ({
      reclaimedRevisions,
      deletedRecordRows,
      deletedNavRows,
      deferred,
      status,
      ...(stage !== undefined ? { stage } : {}),
      interruptedRevisions,
    });
    // Cancellation observed while iterating (before beginning the NEXT revision's destructive
    // mutations). Rows committed for previously-finished revisions (if any) are already inside
    // `reclaimedRevisions`; this stops before a new destructive mutation becomes visible.
    const abortedBefore = (): ReclaimResult => finish('cancelled', 'before-mutation');

    // Cancellation observed at/after the preflight authorization but before the first destructive
    // mutation: we have authorized but issued nothing.
    if (opts.signal?.aborted) return finish('cancelled', 'after-authorization');

    const active = await this.store.getActiveManifest(ref);
    const activeRev = active ? active.datasetRevision : null;
    const manifests = await this.store.listManifests(ref);

    // (ADR-015 protective chain) The active revision's overlay-chain ancestors (`origin`,
    // `origin.origin`, … base) are STRUCTURALLY live: a delta only stores its changed keys and
    // resolves every other key by walking up the chain. Reclaiming an ancestor would silently
    // corrupt the active resolved view. Protect the entire `resolveChain(activeRev)` — not just
    // the active revision itself — for the whole pass.
    const protectedRevs = new Set<DatasetRevision>(
      activeRev !== null ? await this.store.resolveChain(ref, activeRev) : [],
    );
    if (activeRev !== null) protectedRevs.add(activeRev);

    for (const m of manifests) {
      if (opts.signal?.aborted) return abortedBefore();
      const rev = m.datasetRevision;
      // Never treat the active revision — or any ancestor its resolved view depends on — as a
      // candidate.
      if (protectedRevs.has(rev)) continue;
      // Only published-then-superseded (or already retired) revisions are reclaimable.
      const isRetiredState = m.publicationStatus === 'retired' || m.publicationStatus === 'published';
      if (!isRetiredState) continue;

      // Retention floor: measure from `retiredAt` when available, otherwise createdAt (fail-safe:
      // a manifest without a retirement stamp is only reclaimable after a full window from creation).
      const retiredAt = m.retiredAt ?? m.createdAt;
      const withinWindow = now() - retiredAt < retentionMs;

      // Lease check (ADR-014 §3). A live lease ALWAYS protects (a healthy reader holds it).
      // 'unknown' lease state ⇒ fall back to the time-based retention floor. Reclaim only when the
      // mandatory retention window has elapsed AND no live lease protects the revision.
      const lease = opts.isLeaseLive
        ? opts.isLeaseLive(ref.scopeIdentity, ref.datasetKey, rev)
        : 'unknown';
      if (withinWindow || lease === true) {
        // Keep: still within the mandatory time-based floor, or a live reader holds a lease.
        deferred += 1;
        continue;
      }

      // Combined in-transaction guard, re-validated at the START of EVERY destructive batch txn
      // (records, nav, and the final manifest delete):
      //  (a) F01: the authorized leader epoch is still current — a takeover mid-pass fences the
      //      remaining mutations (throws the caller's StaleLeadershipError);
      //  (b) ADR-014 §2: this revision did not become the active revision (throws RevisionBecameActive).
      // Both are checked inside the same `STORE_META` transaction that deletes rows, so neither can
      // be bypassed by a race between the check and the mutation.
      const guard = async (s: { get<T>(name: string, key: IDBValidKey): Promise<T | undefined> }) => {
        // (DH-GA-SEC-01) The access grant this pass began under must still be current. A revoke/
        // lock/epoch-change during the pass throws here and ABORTS this destructive transaction:
        // the remaining rows are not deleted under an obsolete grant. Already-committed batches
        // stay committed; the marker keeps the revision resumable by the current grant holder.
        if (opts.authorization && !opts.authorization.isCurrent()) {
          throw new AccessObsoleteError(opts.authorization);
        }
        if (authorize) {
          const leaderRow = await s.get<{ value: unknown }>(STORE_META, authorize.metaKey);
          const curEpoch = leaderRow ? Number(leaderRow.value) || 0 : 0;
          if (curEpoch !== authorize.leaderEpoch) {
            throw authorize.onStale(authorize.leaderEpoch, curEpoch);
          }
        }
        const meta = await s.get<MetaRow>(STORE_META, metaActiveKey(ref.datasetKey, ref.scopeIdentity));
        const nowActive = meta ? (meta.value as DatasetRevision) : 0;
        if (nowActive === rev) {
          throw new RevisionBecameActive(rev);
        }
      };

      // Cancellation between the previous complex stage and this one: never begin mutating a fresh
      // revision if the pass was already aborted (e.g. disposal after authorization).
      if (opts.signal?.aborted) return abortedBefore();

      // (B2) Establish the reclamation marker BEFORE the first destructive batch becomes visible.
      // This is a guarded transaction: it re-checks (a) the leader epoch and (b) that the revision
      // is not the active one, and only marks a still-retired manifest. If the revision was
      // concurrently made active / reclaimed, it returns false and we defer it.
      // (P06-S3-R5 / B) Cancellation observed at the ENTRY to the marker transaction: do not open a
      // fresh destructive/marking transaction for a pass that has already been aborted.
      if (opts.signal?.aborted) return finish('cancelled', 'before-mutation');

      let marked: boolean;
      try {
        marked = await this.markReclaiming(ref, rev, guard, now(), opts.signal);
      } catch (e) {
        // (DH-GA-SEC-01) The access grant was revoked/locked/replaced before the marker write:
        // stop the pass — nothing was marked or deleted for this revision. Truthful, non-complete.
        if (e instanceof AccessObsoleteError) return finish('access-obsolete');
        if (authorize && isStaleLeadership(e, authorize)) return finish('stale-leader');
        // (P06-S3-LC-03) ReclaimAbortedBeforeMutation (raised after the marker txn's getDb boundary)
        // is a ReclaimCancelledError, so isCancellation classifies it as the pre-mutation cancellation
        // it is — no fresh marker transaction was opened.
        if (isCancellation(e, opts.signal)) return finish('cancelled', 'before-mutation');
        if (e instanceof RevisionBecameActive) {
          deferred += 1;
          continue;
        }
        // (P06-S3-R5 / B) A FAILED marker write is a failed mutation, NOT an ordinary policy deferral:
        // the pass did not complete. The revision keeps its (unmarked) manifest, stays incomplete and
        // recoverable by a later eligible pass. Record it as interrupted so the pass never reports
        // `complete`, but continue to the next candidate (the failure is scoped to this revision).
        interruptedRevisions.push(rev);
        continue;
      }
      if (!marked) {
        // Already gone / became active — nothing to reclaim here (ordinary policy deferral).
        deferred += 1;
        continue;
      }

      // The revision now carries the `reclaiming` marker (partially-reclaimed, NOT a valid complete
      // pinned view). Delete its rows in bounded, guarded, interruptible batches.
      try {
        const recRows = await this.store.deleteRevisionRecords(ref, rev, {
          batchSize,
          signal: opts.signal,
          guard,
        });
        deletedRecordRows += recRows;
        const navRows = await this.store.deleteRevisionNav(ref, rev, {
          batchSize,
          signal: opts.signal,
          guard,
        });
        deletedNavRows += navRows;
      } catch (e) {
        // (DH-GA-SEC-01) The access grant went obsolete mid-pass: a prior atomic batch committed,
        // but no further rows are deleted. Stop; the revision keeps its marker (resumable by the
        // current grant holder). Reported truthfully as `access-obsolete` (never `complete`/
        // `cancelled`). Checked BEFORE isCancellation so a coincident abort never masks it.
        if (e instanceof AccessObsoleteError) {
          interruptedRevisions.push(rev);
          return finish('access-obsolete');
        }
        // Cancellation: an in-flight atomic batch completed; stop the whole pass. The manifest is
        // preserved (marked reclaiming), so the revision is never exposed as complete and stays
        // recoverable by a later resumable pass. Reported truthfully as `cancelled`, never complete.
        if (isCancellation(e, opts.signal)) {
          interruptedRevisions.push(rev);
          return finish('cancelled', 'after-committed-batches');
        }
        // Leadership was invalidated at a mutation boundary (F01): a stale leader MUST NOT keep
        // deleting. The revision stays marked for the current leader. Already-committed batches stay.
        if (authorize && isStaleLeadership(e, authorize)) {
          interruptedRevisions.push(rev);
          return finish('stale-leader');
        }
        if (e instanceof RevisionBecameActive) {
          // A racing publish made this revision active: it is no longer reclaimable. Stop.
          deferred += 1;
          continue;
        }
        // Quota or other errors during reclamation: reclamation only frees space; stop this
        // revision (already-deleted batches remain committed) and continue with the next. It stays
        // marked (recoverable). (P06-S3-R5 / B) This is a FAILED mutation, not an ordinary policy
        // deferral — record it as interrupted only (it keeps the pass from reporting `complete`), and
        // do NOT inflate the policy-`deferred` count.
        interruptedRevisions.push(rev);
        continue;
      }

      // (B3) Cancellation observed between the destructive phases and the final manifest delete: do
      // NOT remove the manifest. A partial reclamation must remain visible to the resumable GC.
      // (P06-S3-R5 / B) This is also the ENTRY boundary of the final-mutation transaction: a pass
      // aborted here must not open it.
      if (opts.signal?.aborted) {
        interruptedRevisions.push(rev);
        return finish('cancelled', 'before-manifest-delete');
      }

      // Only after its rows are gone, remove the manifest — guarded (same F01 epoch check + never
      // delete an active manifest a racing publish just installed). Removing the manifest also
      // removes the reclaiming marker (they are the same row).
      let removed: boolean;
      try {
        removed = await this.deleteRetiredManifest(ref, rev, guard, opts.signal);
      } catch (e) {
        // (DH-GA-SEC-01) Obsolete grant at the final-manifest-delete boundary: do NOT remove the
        // manifest. All rows are already gone but the marker is retained so the revision stays
        // visible to the resumable GC and is never exposed as a valid complete view.
        if (e instanceof AccessObsoleteError) {
          interruptedRevisions.push(rev);
          return finish('access-obsolete');
        }
        if (isCancellation(e, opts.signal)) {
          interruptedRevisions.push(rev);
          return finish('cancelled', 'before-manifest-delete');
        }
        if (authorize && isStaleLeadership(e, authorize)) {
          interruptedRevisions.push(rev);
          return finish('stale-leader');
        }
        if (e instanceof RevisionBecameActive) {
          // Manifest deletion raced with a publish/activation: ordinary deferral (not reclaimable).
          deferred += 1;
          continue;
        }
        // (P06-S3-R5 / B) A FAILED final manifest deletion is a failed mutation, NOT ordinary policy
        // deferral. The revision keeps its `reclaiming` marker (rows already deleted stay deleted), so
        // it is left INCOMPLETE and RECOVERABLE by a later eligible pass — never reported reclaimed and
        // never counted as `complete`. Record it as interrupted; the failure is scoped to this revision.
        interruptedRevisions.push(rev);
        continue;
      }
      if (removed) {
        reclaimedRevisions.push(rev);
      } else {
        // Became active / already gone elsewhere — ordinary policy deferral, not a failure.
        deferred += 1;
      }
    }

    // (P06-S3-R4 / R4-B) A pass that reached the end of the loop WITHOUT cancellation but left one or
    // more revisions `interruptedRevisions` (a generic/quota error stopped them mid-stream, they keep
    // the `reclaiming` marker, and they were skipped via `continue`) is NOT a fully successful pass.
    // Report it truthfully as `interrupted` (recoverable) — never unconditional `complete`. Only a
    // pass with no interrupted revisions is `complete`.
    if (interruptedRevisions.length > 0) {
      return finish('interrupted');
    }
    return finish('complete');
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
  private async markReclaiming(
    ref: DatasetRef,
    revision: DatasetRevision,
    guard: (s: { get<T>(name: string, key: IDBValidKey): Promise<T | undefined> }) => Promise<void>,
    startedAt: number,
    signal?: { readonly aborted: boolean },
  ): Promise<boolean> {
    // (P06-S3-LC-03) Check cancellation AFTER the async getDb() boundary and BEFORE opening the
    // marker's readwrite transaction, so a disposal during that await never opens a fresh mutation.
    const db = await getDbAfterAbortCheck(this.store, ref, revision, signal);
    return withTransaction(db, [STORE_META, STORE_MANIFESTS], 'readwrite', async (s) => {
      await guard(s); // F01 epoch + active-pointer re-check inside this txn
      const id = manifestKey(ref.datasetKey, ref.scopeIdentity, revision);
      const existing = await s.get<StagedManifestRow>(STORE_MANIFESTS, id);
      if (!existing) return false; // already gone — nothing to reclaim / idempotent no-op
      if (existing.publicationStatus === 'published' || existing.publicationStatus === 'staged') {
        // A concurrent publish made it active/published again: not reclaimable, do not mark.
        return false;
      }
      if (existing.reclaiming === true) return true; // marker already established (resume)
      await s.put(STORE_MANIFESTS, {
        ...existing,
        reclaiming: true,
        reclaimStartedAt: existing.reclaimStartedAt ?? startedAt,
      } satisfies StagedManifestRow);
      return true;
    });
  }

  /**
   * (F01) Preflight leader-epoch assertion for a leader-gated pass: throws the caller's stale error
   * if the persisted epoch differs from the authorized epoch. Public so callers/tests can probe it;
   * the load-bearing check is the in-transaction guard inside {@link reclaimRetired}.
   */
  async assertLeaderEpoch(ref: DatasetRef, authorize: ReclaimAuthorization): Promise<void> {
    const db = await this.store.getDb();
    const cur = await withTransaction(db, [STORE_META], 'readonly', async (s) => {
      const row = await s.get<{ value: unknown }>(STORE_META, authorize.metaKey);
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
  private async deleteRetiredManifest(
    ref: DatasetRef,
    revision: DatasetRevision,
    guard?: (s: { get<T>(name: string, key: IDBValidKey): Promise<T | undefined> }) => Promise<void>,
    signal?: { readonly aborted: boolean },
  ): Promise<boolean> {
    // (P06-S3-LC-03) Check cancellation AFTER the async getDb() boundary and BEFORE opening the
    // final-manifest-delete readwrite transaction. The caller already checks `signal.aborted` before
    // calling this, but that check precedes this helper's `getDb()` await; a disposal during that
    // await would otherwise still open the final mutation. This closes that window while preserving
    // an already-started transaction's completion semantics.
    const db = await getDbAfterAbortCheck(this.store, ref, revision, signal);
    return withTransaction(db, [STORE_META, STORE_MANIFESTS], 'readwrite', async (s) => {
      if (guard) await guard(s); // F01 epoch re-check + active-pointer re-check, inside this txn
      const meta = await s.get<MetaRow>(STORE_META, metaActiveKey(ref.datasetKey, ref.scopeIdentity));
      const activeRev = meta ? (meta.value as DatasetRevision) : 0;
      if (activeRev === revision) return false;
      const id = manifestKey(ref.datasetKey, ref.scopeIdentity, revision);
      const existing = await s.get<StagedManifestRow>(STORE_MANIFESTS, id);
      if (!existing) return true; // already gone — idempotent no-op, count as reclaimed
      if (existing.publicationStatus === 'published' || existing.publicationStatus === 'staged') {
        // A concurrent publish flipped it back to active/published; never delete a live revision.
        return false;
      }
      await s.del(STORE_MANIFESTS, id);
      return true;
    });
  }
}

/** Internal control-flow signal: a revision targeted for reclamation became the active revision. */
class RevisionBecameActive extends Error {
  constructor(readonly revision: DatasetRevision) {
    super(`revision ${revision} became active during reclamation`);
    this.name = 'RevisionBecameActive';
  }
}

/**
 * (DH-GA-SEC-01) Internal control-flow signal: the access authorization a reclamation pass began
 * under is no longer current at a destructive transaction boundary. Raised from the in-transaction
 * `guard` so the enclosing `readwrite` transaction ABORTS; `reclaimRetired` then finalizes a truthful
 * `access-obsolete` result (never `complete`). Distinguished from cooperative cancellation on purpose.
 */
class AccessObsoleteError extends Error {
  constructor(readonly authorization: OperationAuthorization) {
    super(`access authorization is no longer current: destructive reclamation aborted`);
    this.name = 'AccessObsoleteError';
  }
}

/**
 * (P06-S3-R2 / F03) Raised when a reclamation pass is cancelled (its `signal` aborted) before it
 * completes a revision. A partially reclaimed revision keeps its manifest (rows already deleted stay
 * deleted) so a later resumable pass completes it; the pass never reports itself as successful.
 *
 * (P06-S3-R3 / B3) `reclaimRetired` no longer THROWS this on cancellation — it returns a truthful
 * non-`complete` {@link ReclaimResult} (`status: 'cancelled'` + `stage`) so a caller cannot mistake a
 * cancelled pass for a successful one. This class is retained for lower-level primitives and
 * back-compatibility of callers/tests that observe it.
 */
export class ReclaimCancelledError extends Error {
  constructor(
    readonly ref: DatasetRef,
    readonly revision: DatasetRevision,
  ) {
    super(`reclamation cancelled for revision ${revision}`);
    this.name = 'ReclaimCancelledError';
  }
}

/**
 * (P06-S3-LC-03) Raised by a mutation-transaction helper when the reclamation `signal` was observed
 * aborted AFTER the helper awaited its database handle (`getDb()`) but BEFORE it opened a new
 * `readwrite` transaction. It is a {@link ReclaimCancelledError}, so the caller's {@link isCancellation}
 * classification treats it as the (pre-mutation) cancellation it is. It guarantees a cancelled pass
 * never opens a fresh marker / final-manifest mutation transaction once cancellation is observed.
 */
class ReclaimAbortedBeforeMutation extends ReclaimCancelledError {}

/**
 * (P06-S3-LC-03) Abort check placed AFTER the asynchronous `getDb()` boundary and BEFORE opening a new
 * `readwrite` transaction. The caller-level checks that precede `SnapshotInstaller.markReclaiming` /
 * `SnapshotInstaller.deleteRetiredManifest` run *before* those helpers await `getDb()`, so a
 * disposal during that await could otherwise still open a fresh mutation transaction. This closes
 * that window. Already-started atomic transactions are unaffected (this only guards the ENTRY of a
 * new mutation transaction; their completion semantics are preserved).
 */
async function getDbAfterAbortCheck(
  store: { getDb(): Promise<IDBDatabase> },
  ref: DatasetRef,
  revision: DatasetRevision,
  signal?: { readonly aborted: boolean },
): Promise<IDBDatabase> {
  const db = await store.getDb();
  if (signal?.aborted) throw new ReclaimAbortedBeforeMutation(ref, revision);
  return db;
}

/** True when `e`/`signal` indicates cooperative cancellation (F03). */
function isCancellation(e: unknown, signal?: { readonly aborted: boolean }): boolean {
  if (e instanceof ReclaimCancelledError) return true;
  if (signal?.aborted) {
    // A guard/delete primitives may surface an AbortError or a generic error once aborted.
    return true;
  }
  return (
    typeof e === 'object' &&
    e !== null &&
    ((e as { name?: string }).name === 'AbortError' ||
      (e as { name?: string }).name === 'SyncCancelledError')
  );
}

/**
 * True when `e` is the stale-leadership rejection produced by the supplied authorization's
 * `onStale` (matched by constructor so storage stays free of a sync-layer import).
 */
function isStaleLeadership(e: unknown, authorize: ReclaimAuthorization): boolean {
  const probe = authorize.onStale(authorize.leaderEpoch, authorize.leaderEpoch + 1);
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { constructor?: unknown }).constructor === (probe as { constructor?: unknown }).constructor
  );
}

function isQuotaError(e: unknown): boolean {
  return (
    e instanceof DOMException &&
    (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  ) ||
    (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'QuotaExceededError');
}
