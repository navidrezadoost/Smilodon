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
  RevisionUnavailableError,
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
import { digestChunk, digestChunks } from './integrity';
import {
  STORE_MANIFESTS,
  STORE_META,
  STORE_RECORDS,
  STORE_STAGING,
  manifestKey,
  metaActiveKey,
  metaGenerationKey,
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
  readonly recordCount: number;
}

/**
 * Result of one bounded reclamation pass (ADR-014 §6 — `reclaimRetired`).
 * `deferred` counts retired revisions that were kept because they are still within the retention
 * window, have a live/unknown lease, or are otherwise protected.
 */
export interface ReclaimResult {
  readonly reclaimedRevisions: DatasetRevision[];
  readonly deletedRecordRows: number;
  readonly deletedNavRows: number;
  readonly deferred: number;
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
  /** Cooperative cancellation: checked between deletion batches. */
  readonly signal?: { readonly aborted: boolean };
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
    opts: { readonly checkpoint?: unknown; readonly etag?: string } = {},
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
      await this.publish(ref, revision, generation, stagedManifest, integrityMetadata);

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
   * Atomically apply a DELTA change set onto the active revision (P05-W04).
   *
   * Reuses the SAME staged→published publish transaction as {@link install} — there is no
   * independent persistence path. The new revision is materialized by reading the base revision's
   * records, applying upserts/deletes, and staging the result under a fresh generation; the
   * publish step then copies staged→published and flips the active pointer atomically.
   *
   * Invariants:
   *  - The base revision MUST equal the currently-active revision (otherwise
   *    {@link SyncRevisionConflictError}); the caller must resync from a fresh base.
   *  - If `baseGeneration` is supplied, a newer already-published generation rejects the delta
   *    (stale) instead of applying onto a different base (transactional fencing).
   *  - On ANY failure the staged rows are abandoned; the previous published revision stays active.
   *  - The returned promise resolves only after the publish transaction commits (D12 ack rule).
   *  - A delta of zero ops is a no-op that still advances the checkpoint (see `advanceCheckpoint`).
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

    const generation = await this.store.allocateGeneration(ref);
    const stagingId = stagingIdFor(ref, generation);
    const revision: DatasetRevision = generation;
    const created = Date.now();

    // Base CAS at publication time handles the race; but verify base is active up front for
    // a fast, clear error (the publish transaction re-checks authoritatively).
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

    await this.writeStagedManifest(stagedManifest);

    let upserts = 0;
    let deletes = 0;
    const deletedKeys: string[] = [];
    try {
      // Build a key→value map from the base revision, streamed in bounded pages (never the whole
      // dataset at once beyond the materialized map, which is O(records in this revision) — the
      // new revision is a full materialization, same order as a snapshot at publish time).
      const materialized = new Map<string, unknown>();
      for await (const rec of this.store.streamOrdered(ref, opts.baseRevision)) {
        materialized.set(rec.optionKey, rec.value);
      }

      // Apply ops in order; last write for a key wins (deterministic).
      for (const op of ops) {
        if (op.op === 'upsert') {
          materialized.set(op.key, op.value);
          upserts += 1;
        } else {
          if (materialized.delete(op.key)) deletedKeys.push(op.key);
          deletes += 1;
        }
      }

      // Stage the materialized result in deterministic key order (chunked for bounded writes).
      const keys = [...materialized.keys()].sort();
      const per = 1000;
      const chunkDigests: string[] = [];
      let recordCount = 0;
      let chunkIndex = 0;
      for (let i = 0; i < keys.length; i += per) {
        const slice = keys.slice(i, i + per);
        const rows: StagedRow[] = slice.map((key, j) => ({
          id: stageKey(stagingId, chunkIndex, j),
          stagingId,
          chunkIndex,
          recordIndex: j,
          optionKey: key,
          value: materialized.get(key),
        }));
        await this.stageRows(rows);
        chunkDigests.push(
          digestChunk(slice.map((k) => ({ key: k, value: materialized.get(k) }))),
        );
        recordCount += rows.length;
        chunkIndex += 1;
      }
      // A fully-emptied dataset is legal: keys.length === 0 yields zero chunks / zero records,
      // and publishDelta validates by record count (not chunk count), so it publishes fine.

      const integrityMetadata: IntegrityMetadata = {
        algorithm: 'fnv1a32',
        recordCount,
        chunkCount: chunkDigests.length,
        chunkDigests,
        aggregateDigest: digestChunks(chunkDigests),
      };
      await this.updateStagedIntegrity(stagedManifest, integrityMetadata);

      // Atomic publish (guards: base revision must still be active + generation CAS).
      await this.publishDelta(ref, revision, generation, stagedManifest, integrityMetadata, opts.baseRevision);

      const result: DeltaApplyResult = {
        datasetKey: ref.datasetKey,
        scopeIdentity: ref.scopeIdentity,
        datasetRevision: revision,
        snapshotGeneration: generation,
        integrityMetadata,
        baseRevision: opts.baseRevision,
        upserts,
        deletes,
        deletedKeys,
      };
      opts.onPublished?.(result);
      return result;
    } catch (e) {
      await this.abandon(ref, revision, generation, stagingId).catch(() => undefined);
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
      throw new PublicationAbortedError('delta apply failed; staged data abandoned', e);
    }
  }

  /**
   * Atomic publish for a delta: same transaction shape as {@link publish}, but additionally
   * enforces that the base revision is still the active one (transactional fencing).
   */
  private async publishDelta(
    ref: DatasetRef,
    revision: DatasetRevision,
    generation: SnapshotGeneration,
    stagedManifest: StagedManifestRow,
    integrityMetadata: IntegrityMetadata,
    baseRevision: DatasetRevision,
  ): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS, STORE_RECORDS, STORE_STAGING],
      'readwrite',
      async (s) => {
        const activeMeta = await s.get<MetaRow>(
          STORE_META,
          metaActiveKey(ref.datasetKey, ref.scopeIdentity),
        );
        const activeRev = activeMeta ? (activeMeta.value as DatasetRevision) : 0;
        if (activeRev !== baseRevision) {
          // The base changed under us; refuse to apply onto a different base.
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

        const stagedRows = await s.getAll<StagedRow>(STORE_STAGING);
        const mine = stagedRows.filter((r) => r.stagingId === stagedManifest.stagingId);
        if (mine.length !== integrityMetadata.recordCount) {
          throw new SnapshotIntegrityError(
            `staged record count ${mine.length} != expected ${integrityMetadata.recordCount}`,
            { staged: mine.length, expected: integrityMetadata.recordCount },
          );
        }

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

        writes.push(
          s.put(STORE_MANIFESTS, {
            ...stagedManifest,
            integrityMetadata,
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
        for (const r of mine) writes.push(s.del(STORE_STAGING, r.id));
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
  ): Promise<void> {
    const db = await this.store.getDb();
    await withTransaction(
      db,
      [STORE_META, STORE_MANIFESTS, STORE_RECORDS, STORE_STAGING],
      'readwrite',
      async (s) => {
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
    const now = opts.now ?? (() => Date.now());
    const batchSize = Math.max(1, Math.floor(opts.batchSize ?? 512));

    const active = await this.store.getActiveManifest(ref);
    const activeRev = active ? active.datasetRevision : null;
    const manifests = await this.store.listManifests(ref);

    const reclaimedRevisions: DatasetRevision[] = [];
    let deletedRecordRows = 0;
    let deletedNavRows = 0;
    let deferred = 0;

    for (const m of manifests) {
      if (opts.signal?.aborted) break;
      const rev = m.datasetRevision;
      // Never treat the active revision as a candidate.
      if (rev === activeRev) continue;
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

      // Guard re-checked inside every batch transaction: abort if this revision became active.
      const guard = async (s: { get<T>(name: string, key: IDBValidKey): Promise<T | undefined> }) => {
        const meta = await s.get<MetaRow>(STORE_META, metaActiveKey(ref.datasetKey, ref.scopeIdentity));
        const nowActive = meta ? (meta.value as DatasetRevision) : 0;
        if (nowActive === rev) {
          throw new RevisionBecameActive(rev);
        }
      };

      try {
        deletedRecordRows += await this.store.deleteRevisionRecords(ref, rev, {
          batchSize,
          signal: opts.signal,
          guard,
        });
        deletedNavRows += await this.store.deleteRevisionNav(ref, rev, {
          batchSize,
          signal: opts.signal,
          guard,
        });
      } catch (e) {
        if (e instanceof RevisionBecameActive) {
          // A racing publish made this revision active: it is no longer reclaimable. Stop.
          deferred += 1;
          continue;
        }
        // Quota or other errors during reclamation: reclamation only frees space; stop this
        // revision (already-deleted batches remain committed) and continue with the next.
        deferred += 1;
        continue;
      }

      // Only after its rows are gone, remove the manifest — guarded so we never delete an active
      // manifest that a racing publish just installed.
      const removed = await this.deleteRetiredManifest(ref, rev);
      if (removed) {
        reclaimedRevisions.push(rev);
      } else {
        deferred += 1;
      }
    }

    return { reclaimedRevisions, deletedRecordRows, deletedNavRows, deferred };
  }

  /**
   * Delete a retired manifest, re-checking under the transaction that it is not the active
   * revision. Returns true if the manifest was deleted, false if the revision is now active (or
   * already gone → treated as reclaimed elsewhere / no-op).
   */
  private async deleteRetiredManifest(ref: DatasetRef, revision: DatasetRevision): Promise<boolean> {
    const db = await this.store.getDb();
    return withTransaction(db, [STORE_META, STORE_MANIFESTS], 'readwrite', async (s) => {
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

function isQuotaError(e: unknown): boolean {
  return (
    e instanceof DOMException &&
    (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  ) ||
    (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'QuotaExceededError');
}
