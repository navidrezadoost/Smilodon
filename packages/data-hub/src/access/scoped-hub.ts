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
import { captureAuthorization, type OperationAuthorization } from './operation-authorization';
import type { IdbStore, ManifestRecord } from '../storage/idb-store';
import type {
  SnapshotInstaller,
  InstallResult,
  ReclaimOptions,
  ReclaimResult,
  RevisionDescriptor,
} from '../storage/installer';
import type { NavProjectionData } from '../sparse/nav-projection';
import type { NavProjectionRecord } from '../sparse/nav-store';
import {
  readNavProjection,
  writeNavProjection as writeNavProjectionStore,
  writeNavProjectionIfLive,
  gcNavProjections,
  projectionId,
  toRecord,
} from '../sparse/nav-store';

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

  /**
   * (DH-GA-SEC-01) Capture the authorization lifecycle an async operation begins under, so the
   * operation can be rejected at its durable publication / destructive-mutation boundary if that
   * grant is replaced/revoked while it runs (the entry guard alone is a TOCTOU). MUST be called
   * AFTER {@link guard} so an operation never begins under a grant it did not pass the entry check
   * for. Returns undefined only when there is no active grant (which `guard` would already reject).
   */
  private capture(ref: DatasetRef): OperationAuthorization {
    return captureAuthorization(this.gate, ref.scopeIdentity);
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
    // (DH-GA-SEC-01) Bind the page's delivery to the lifecycle it began under.
    const authorization = this.capture(ref);
    return this.store.readPage(ref, revision, { ...opts, authorization });
  }

  /**
   * Ordered page read that also surfaces per-call work telemetry (gated). `onStats` receives the
   * `PageScanStats` for each underlying read; `scanBudget` caps raw rows examined. Returns the same
   * `{ records, nextCursor }` as {@link readPage}.
   */
  async readPageWithStats(
    ref: DatasetRef,
    revision: DatasetRevision,
    opts: {
      readonly limit: number;
      readonly afterKey?: OptionKey;
      readonly prefix?: string;
      readonly scanBudget?: number;
      readonly onStats?: (stats: import('../storage/idb-store').PageScanStats) => void;
    },
  ): Promise<{
    readonly records: ReadonlyArray<{ optionKey: OptionKey; value: unknown }>;
    readonly nextCursor: OptionKey | null;
  }> {
    this.guard(ref);
    // (DH-GA-SEC-01) Bind the page's delivery to the lifecycle it began under.
    const authorization = this.capture(ref);
    return this.store.readPage(ref, revision, { ...opts, authorization });
  }

  /**
   * Install/publish a snapshot (gated). (DH-GA-SEC-01) The authorization is captured at entry and
   * re-validated INSIDE the atomic publish transaction: a revoke/lock/epoch-change during download
   * or staging aborts the publish (staged rows abandoned, previous revision stays active) rather
   * than publishing a superseded operation's data.
   */
  async installSnapshot(
    ref: DatasetRef,
    chunks: AsyncIterable<SnapshotChunk> | Iterable<SnapshotChunk>,
  ): Promise<InstallResult> {
    this.guard(ref);
    const authorization = this.capture(ref);
    return this.installer.install(ref, chunks, { authorization });
  }

  /** Recover staged snapshots after a crash (gated). */
  async recover(ref: DatasetRef): Promise<number> {
    this.guard(ref);
    return this.installer.recover(ref);
  }

  // ---- revision lifecycle / GC (ADR-014 §6, additive, gated) ----------------

  /**
   * Run one bounded reclamation pass for `(scope, dataset)` (gated). Idempotent; safe to call at
   * bootstrap and after each publish. Never deletes the active revision; honors the time-based
   * retention floor and an optional cross-tab lease probe (P06-S1).
   */
  async reclaimRetired(ref: DatasetRef, opts: ReclaimOptions = {}): Promise<ReclaimResult> {
    this.guard(ref);
    // (DH-GA-SEC-01) Capture the authorization and thread it through so every destructive
    // reclamation transaction is fenced: a revoke/lock/epoch-change mid-pass aborts the remaining
    // deletion under an obsolete grant (reported truthfully as `access-obsolete`). A caller-supplied
    // `authorization` is not unit-tested for staleness here; the captured one is authoritative for
    // the ACCESS gate (the leader `authorize` remains independent).
    const authorization = opts.authorization ?? this.capture(ref);
    return this.installer.reclaimRetired(ref, { ...opts, authorization });
  }

  /** List every revision of `(scope, dataset)` with its derived lifecycle state (gated, diagnostic). */
  async listRevisions(ref: DatasetRef): Promise<RevisionDescriptor[]> {
    this.guard(ref);
    return this.installer.listRevisions(ref);
  }

  // ---- navigation projection (P04-S2, additive, gated) ----------------------

  /** Stream all records of a pinned revision in key order (gated). */
  async *streamOrdered(
    ref: DatasetRef,
    revision: DatasetRevision,
    pageSize?: number,
  ): AsyncGenerator<{ optionKey: OptionKey; value: unknown }, void, void> {
    // Guard on entry; every underlying page read re-guards via readPage through the store.
    this.guard(ref);
    // (DH-GA-SEC-01) Bind each streamed record's delivery to the lifecycle it began under: a
    // revoke/replacement mid-stream stops delivery rather than feeding an obsolete reader.
    const authorization = this.capture(ref);
    yield* this.store.streamOrdered(ref, revision, pageSize, authorization);
  }

  /** Read a persisted navigation projection (gated). */
  async readNavProjection(
    ref: DatasetRef,
    revision: DatasetRevision,
    fingerprint: string,
  ): Promise<NavProjectionRecord | null> {
    this.guard(ref);
    const db = await this.store.getDb();
    return readNavProjection(db, ref, revision, fingerprint);
  }

  /**
   * Persist a navigation projection (gated). B3: guarded — the projection is only written while its
   * pinned revision is still LIVE (active, or a readable retired revision). A late/obsolete build
   * for a superseded-and-reclaimed revision is skipped (returns `false`) rather than persisting dead
   * data, and cannot race a `gcNavProjections` sweep. Returns `true` when written.
   */
  async writeNavProjection(
    ref: DatasetRef,
    revision: DatasetRevision,
    fingerprint: string,
    data: NavProjectionData,
  ): Promise<boolean> {
    this.guard(ref);
    return writeNavProjectionIfLive(
      this.store,
      ref,
      revision,
      toRecord(projectionId(ref, revision, fingerprint), data),
    );
  }

  /**
   * Persist a navigation projection WITHOUT the B3 liveness guard (gated). Exposed for internal
   * maintenance / migration only; production callers should use {@link writeNavProjection}.
   */
  async writeNavProjectionUnchecked(
    ref: DatasetRef,
    revision: DatasetRevision,
    fingerprint: string,
    data: NavProjectionData,
  ): Promise<void> {
    this.guard(ref);
    const db = await this.store.getDb();
    await writeNavProjectionStore(db, toRecord(projectionId(ref, revision, fingerprint), data));
  }

  /** GC stale-revision projections for (dataset, scope) (gated). Returns count deleted. */
  async gcNavProjections(ref: DatasetRef, keepRevision: DatasetRevision): Promise<number> {
    this.guard(ref);
    const db = await this.store.getDb();
    return gcNavProjections(db, ref, keepRevision);
  }
}
