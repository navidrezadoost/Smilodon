/**
 * Scoped hub facade (P02-W06): the single public surface for data access.
 *
 * Every read, write, publication and bootstrap operation is routed through
 * {@link AccessGate.assertAccess} FIRST, so authorization is enforced uniformly on ALL entry
 * points — not only Select resolution. Storage primitives (`IdbStore`, `SnapshotInstaller`)
 * stay gate-agnostic and are only reachable through this facade for callers.
 *
 * Cross-scope isolation: callers pass a `DatasetRef` whose `scopeIdentity` must match the
 * unlocked scope; a mismatch is rejected by the gate before any storage access.
 */

import type { DatasetRef, DatasetRevision, OptionKey, SnapshotChunk } from '../types';
import type { AccessGate } from './access-gate';
import type { IdbStore, ManifestRecord } from '../storage/idb-store';
import type { SnapshotInstaller, InstallResult } from '../storage/installer';

export class ScopedHub {
  constructor(
    private readonly gate: AccessGate,
    private readonly store: IdbStore,
    private readonly installer: SnapshotInstaller,
  ) {}

  /** Assert access for a ref's scope (throws if locked/revoked/mismatched). */
  private guard(ref: DatasetRef): void {
    this.gate.assertAccess(ref.scopeIdentity);
  }

  /** Read the active published manifest (gated). */
  async getActiveManifest(ref: DatasetRef): Promise<ManifestRecord | null> {
    this.guard(ref);
    return this.store.getActiveManifest(ref);
  }

  /** Resolve selected records by key for a pinned revision (gated). */
  async resolveByKeys(
    ref: DatasetRef,
    revision: DatasetRevision,
    keys: readonly OptionKey[],
  ): Promise<Map<OptionKey, unknown>> {
    this.guard(ref);
    return this.store.resolveByKeys(ref, revision, keys);
  }

  /** Count records (gated). */
  async countRecords(ref: DatasetRef, revision: DatasetRevision): Promise<number> {
    this.guard(ref);
    return this.store.countRecords(ref, revision);
  }

  /**
   * Read an ordered page of records for cursor pagination / prefix search (gated, P03).
   * `prefix` must already be normalized by the caller (see normalize.ts).
   */
  async readPage(
    ref: DatasetRef,
    revision: DatasetRevision,
    opts: { readonly limit: number; readonly afterKey?: OptionKey; readonly prefix?: string },
  ): Promise<{ readonly records: ReadonlyArray<{ optionKey: OptionKey; value: unknown }>; readonly nextCursor: OptionKey | null }> {
    this.guard(ref);
    return this.store.readPage(ref, revision, opts);
  }

  /** Install/publish a snapshot (gated at every step boundary via the guard up front). */
  async installSnapshot(
    ref: DatasetRef,
    chunks: AsyncIterable<SnapshotChunk> | Iterable<SnapshotChunk>,
  ): Promise<InstallResult> {
    this.guard(ref);
    return this.installer.install(ref, chunks);
  }

  /** Recover staged snapshots after a crash (gated). */
  async recover(ref: DatasetRef): Promise<number> {
    this.guard(ref);
    return this.installer.recover(ref);
  }
}
