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
  SnapshotIntegrityError,
  SnapshotInvalidError,
  StaleGenerationError,
  StorageQuotaError,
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
  readonly publicationStatus: 'staged' | 'published' | 'abandoned';
  readonly integrityMetadata: IntegrityMetadata;
  readonly stagingId: string;
  readonly createdAt: number;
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

export interface InstallerOptions {
  /** Schema version recorded on the manifest (record-layout version). */
  readonly schemaVersion: number;
  /**
   * Optional integrity hook invoked with each chunk's records so callers may assemble the
   * dataset. Not required; the installer computes digests itself.
   */
  readonly onChunk?: (chunk: SnapshotChunk) => void;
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
   */
  async recover(ref: DatasetRef): Promise<number> {
    const db = await this.store.getDb();
    return withTransaction(db, [STORE_MANIFESTS, STORE_STAGING], 'readwrite', async (s) => {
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
  }
}

function isQuotaError(e: unknown): boolean {
  return (
    e instanceof DOMException &&
    (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')
  ) ||
    (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'QuotaExceededError');
}
