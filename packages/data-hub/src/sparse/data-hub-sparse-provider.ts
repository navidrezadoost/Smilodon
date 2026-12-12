/**
 * P04-S2 — Data Hub sparse viewport provider (real `@smilodon/data-hub` provider).
 *
 * Implements the Core `@smilodon/core/sparse` `ViewportDataSource` contract (structurally, via
 * `spi.ts`, keeping D1's zero-`@smilodon/*` dependency) backed by real IndexedDB data through the
 * gated {@link ScopedHub}. It is OPT-IN and never touched by the legacy path.
 *
 * Consistency model (directive Step 5):
 *  - `openQuery` pins the ACTIVE revision at open time (gated read of the active manifest).
 *  - Every snapshot is bound to `(ref, revision, fingerprint)`; a query snapshot id only ever
 *    resolves against that exact revision + query configuration.
 *  - If the active revision advances AFTER a snapshot is opened, reads against the old snapshot
 *    reject with {@link StaleSnapshotError} (an old id must never silently resolve against a
 *    reordered dataset). Use a fresh `openQuery` to observe new data.
 *
 * Deep-seek architecture (directive Step 3): a compact {@link NavProjectionData} (ordinals,
 * eligibility ladder, group-header rows) is built ONCE per (revision, fingerprint), lazily on
 * first navigation use, and persisted in the additive `nav` store. Navigation and deep ordinal
 * → row resolution are answered from that projection (O(1)/O(log n)) — never by paging through
 * preceding records. Window reads hydrate ONLY the requested window's keys via
 * `ScopedHub.resolveByKeys` (no full hydration, no index build).
 */

import type { DatasetRef, DatasetRevision, OptionKey } from '../types';
import type { ScopedHub } from '../access/scoped-hub';
import type { ManifestRecord } from '../storage/idb-store';
import { RecordNotFoundError, AccessDeniedError as HubAccessDeniedError } from '../errors';
import type {
  NavProjectionData,
} from './nav-projection';
import type {
  NavBuildConfig,
  SourceRecord,
} from './nav-build';
import { fingerprintOf } from './nav-build';
import { buildNavProjectionOffThread } from './offthread-build';
import type {
  NavBuildWorkerFactory,
  OffThreadBuildReport,
  SerializablePredicateDescriptors,
} from './offthread-build';
import { lastBuildReport } from './offthread-build';
import { DataHubNavigationIndex, toP04S1NavigationIndex } from './data-hub-navigation-index';
import type {
  NavigationIndex,
  OpenQueryOptions,
  OptionLocation,
  QuerySnapshot,
  QuerySnapshotId,
  RowRange,
  RowWindow,
  SelectKeyLike,
  SnapshotRevision,
  ViewportCounts,
  ViewportDataSource,
  ViewportRow,
} from './spi';
import {
  InvalidRangeError,
  StaleSnapshotError,
  clampRowRange,
  throwIfAborted,
} from './spi';
import { DataHubError } from '../errors';

/** How a projection is obtained when first needed. */
export type NavBuildPolicy = 'auto' | 'eager' | 'on-demand';

/** Query configuration that shapes a snapshot's ordering/rows (part of the fingerprint). */
export interface ProviderQueryConfig {
  /** Filter predicate over source records (query text already folded into it). Default: keep all. */
  readonly filter?: (record: SourceRecord) => boolean;
  /** Disabled predicate over source records. Default: none disabled. */
  readonly isDisabled?: (record: SourceRecord) => boolean;
  /** Group key per source record. Default: ungrouped (no headers). */
  readonly groupOf?: (record: SourceRecord) => string;
  /** Grouping label for the fingerprint (e.g. 'none' | 'region'). */
  readonly grouping?: string;
  /** Sort label for the fingerprint (records are streamed in key order; label only). */
  readonly sortKey?: string;
  /** Presentation label for the fingerprint (e.g. 'list' | 'grid'). */
  readonly presentation?: string;
}

export interface DataHubSparseProviderOptions {
  readonly hub: ScopedHub;
  readonly ref: DatasetRef;
  /** Base query configuration shaping every snapshot. */
  readonly config?: ProviderQueryConfig;
  /** Projection build policy (default 'auto': build on first navigation/count-needing use). */
  readonly buildPolicy?: NavBuildPolicy;
  /** Optional default query text used when `openQuery` omits `query`. */
  readonly defaultQuery?: string;
  /**
   * P04-S3 W00: optional module-worker factory for running the O(N) projection build OFF the main
   * thread. When provided AND `serializablePredicates` is supplied, the build runs in the worker.
   * Otherwise it falls back to a cooperative (yielding) main-thread build — never a single blocking
   * O(N) Long Task.
   */
  readonly navWorkerFactory?: NavBuildWorkerFactory;
  /**
   * Serializable mirror of `config`'s predicates (filter/disabled/group) enabling the worker path.
   * When omitted, the build cannot run in the worker (closures cannot cross postMessage) and uses
   * the cooperative main-thread path.
   */
  readonly serializablePredicates?: SerializablePredicateDescriptors;
}

interface SnapshotEntry {
  readonly id: QuerySnapshotId;
  readonly revision: DatasetRevision;
  readonly query: string;
  readonly fingerprint: string;
  readonly selectedFirst: ReadonlySet<SelectKeyLike>;
  released: boolean;
  /** Cached projection promise (built/loaded lazily). */
  projection: Promise<NavProjectionData> | null;
  /** Cached nav index over the projection. */
  navIndex: DataHubNavigationIndex | null;
  /** Cheap counts when no projection is needed (unfiltered, ungrouped). */
  cheapCounts: { totalOptions: number; totalRows: number } | null;
}

let snapshotSeq = 0;

function mintSnapshotId(revision: DatasetRevision, fingerprint: string): QuerySnapshotId {
  snapshotSeq += 1;
  return `dh:${revision}:${fingerprint}:${snapshotSeq}` as QuerySnapshotId;
}

function toDataHubAccess(e: unknown): never {
  // Map data-hub gate errors to the module's existing AccessDeniedError so callers branch
  // on a single, stable error type (name 'AccessDeniedError', code 'ACCESS_DENIED').
  if (
    e instanceof DataHubError &&
    (e.code === 'ACCESS_DENIED' || e.code === 'REVOCATION' || e.code === 'SCOPE_MISMATCH')
  ) {
    throw new HubAccessDeniedError(e.message, e.details);
  }
  throw e;
}

export class DataHubSparseProvider implements ViewportDataSource {
  private readonly hub: ScopedHub;
  private readonly ref: DatasetRef;
  private readonly config: ProviderQueryConfig;
  private readonly buildPolicy: NavBuildPolicy;
  private readonly defaultQuery: string;
  private readonly navWorkerFactory?: NavBuildWorkerFactory;
  private readonly serializablePredicates?: SerializablePredicateDescriptors;
  private readonly snapshots = new Map<QuerySnapshotId, SnapshotEntry>();

  constructor(opts: DataHubSparseProviderOptions) {
    this.hub = opts.hub;
    this.ref = opts.ref;
    this.config = opts.config ?? {};
    this.buildPolicy = opts.buildPolicy ?? 'auto';
    this.defaultQuery = opts.defaultQuery ?? '';
    this.navWorkerFactory = opts.navWorkerFactory;
    this.serializablePredicates = opts.serializablePredicates;
  }

  /** P04-S3 W00 telemetry: how the most recent projection build executed (worker/cooperative). */
  lastBuildReport(): OffThreadBuildReport {
    return lastBuildReport();
  }

  // ---- query lifecycle ------------------------------------------------------

  async openQuery(options: OpenQueryOptions = {}): Promise<QuerySnapshot> {
    throwIfAborted(options.signal);
    const query = options.query ?? this.defaultQuery;
    const selectedFirst: ReadonlySet<SelectKeyLike> = options.selectedFirst ?? new Set();

    let manifest: ManifestRecord | null;
    try {
      manifest = await this.hub.getActiveManifest(this.ref);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    if (!manifest || manifest.publicationStatus !== 'published') {
      throw new StaleSnapshotError('' as QuerySnapshotId, 'no active published revision for dataset');
    }
    const revision = options.revision ?? manifest.datasetRevision;
    // If an explicit revision was requested, it must be the active one (we don't time-travel).
    if (revision !== manifest.datasetRevision) {
      throw new StaleSnapshotError(
        '' as QuerySnapshotId,
        `requested revision ${revision} is not the active revision ${manifest.datasetRevision}`,
      );
    }
    throwIfAborted(options.signal);

    const grouping = this.config.groupOf ? (this.config.grouping ?? 'grouped') : 'none';
    const fingerprint = fingerprintOf({
      query,
      grouping,
      selectedFirst: new Set([...selectedFirst].map(String)),
      sortKey: this.config.sortKey ?? 'key',
      presentation: this.config.presentation ?? 'list',
    });

    const id = mintSnapshotId(revision, fingerprint);
    const filteredOrGrouped = Boolean(this.config.filter || this.config.groupOf);
    const entry: SnapshotEntry = {
      id,
      revision,
      query,
      fingerprint,
      selectedFirst,
      released: false,
      projection: null,
      navIndex: null,
      cheapCounts: filteredOrGrouped
        ? null
        : { totalOptions: manifest.integrityMetadata.recordCount, totalRows: manifest.integrityMetadata.recordCount },
    };
    // Test/opt-in eager build: warm the projection now (still off the legacy path).
    if (this.buildPolicy === 'eager') {
      await this.ensureProjection(entry);
    }
    this.snapshots.set(id, entry);
    try {
      const counts = await this.countsFor(entry, options.signal);
      throwIfAborted(options.signal);
      return {
        id,
        snapshot: id,
        revision,
        totalOptions: counts.totalOptions,
        totalRows: counts.totalRows,
      };
    } catch (e) {
      // SM-200-R1 §5: opening a grouped/filtered query CONSTRUCTS the projection inline (via
      // countsFor). If the caller aborted, or the snapshot became unreleased/stale during that
      // construction, the snapshot must not leak into the live map — drop it before rethrowing so a
      // half-open query can never be read later.
      if (this.snapshots.get(id) === entry) this.snapshots.delete(id);
      throw e;
    }
  }

  release(snapshot: QuerySnapshotId): void {
    const entry = this.snapshots.get(snapshot);
    if (!entry) return;
    entry.released = true;
    entry.projection = null;
    entry.navIndex = null;
    this.snapshots.delete(snapshot);
  }

  // ---- reads ----------------------------------------------------------------

  async getCounts(snapshot: QuerySnapshotId, signal?: AbortSignal): Promise<ViewportCounts> {
    throwIfAborted(signal);
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    throwIfAborted(signal);
    const counts = await this.countsFor(entry, signal);
    throwIfAborted(signal);
    return {
      snapshot,
      revision: entry.revision,
      totalOptions: counts.totalOptions,
      totalRows: counts.totalRows,
    };
  }

  async getRows(snapshot: QuerySnapshotId, range: RowRange, signal?: AbortSignal): Promise<RowWindow> {
    throwIfAborted(signal);
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    // Validate structure up front (throws InvalidRangeError for bad input).
    if (!Number.isInteger(range.offset) || range.offset < 0) {
      throw new InvalidRangeError(range, `offset must be a non-negative integer`);
    }
    if (!Number.isInteger(range.limit) || range.limit <= 0) {
      throw new InvalidRangeError(range, `limit must be a positive integer`);
    }
    const proj = await this.ensureProjection(entry);
    throwIfAborted(signal);
    // Cancellation of THIS read: if the snapshot was released or the revision advanced during the
    // (yielding) build, reject rather than return rows from an obsolete projection.
    await this.reassertLive(entry);
    throwIfAborted(signal);
    const clamped = clampRowRange(range, proj.totalRows);
    if (clamped.limit === 0) {
      return { snapshot, revision: entry.revision, range: clamped, rows: [] };
    }

    // Materialize the requested slice from the projection (headers + option rows).
    const slice = sliceRows(proj, clamped.offset, clamped.limit);
    // Hydrate ONLY the option keys in this window (gated), never the whole dataset.
    const optionKeys = slice.filter((r) => r.kind === 'option' && r.optionKey !== null).map((r) => r.optionKey as OptionKey);
    throwIfAborted(signal);
    let resolved: Map<OptionKey, unknown>;
    try {
      resolved = await this.hub.resolveByKeys(this.ref, entry.revision, optionKeys);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    // Hydration must be complete for the window (a missing record is a storage inconsistency).
    for (const k of optionKeys) {
      if (!resolved.has(k)) {
        throw new RecordNotFoundError(`missing record ${k} in revision ${entry.revision}`, {
          datasetKey: this.ref.datasetKey,
          revision: entry.revision,
          key: k,
        });
      }
    }
    const rows: ViewportRow[] = slice.map((r) =>
      r.kind === 'group-header'
        ? { rowKey: r.rowKey, kind: 'group-header', optionIndex: null, optionKey: null, groupKey: r.groupKey }
        : {
            rowKey: r.rowKey,
            kind: 'option',
            optionIndex: r.optionIndex,
            optionKey: r.optionKey,
            groupKey: r.groupKey,
            disabled: r.disabled,
          },
    );
    return { snapshot, revision: entry.revision, range: clamped, rows };
  }

  async locateOption(
    snapshot: QuerySnapshotId,
    optionKey: SelectKeyLike,
    signal?: AbortSignal,
  ): Promise<OptionLocation> {
    throwIfAborted(signal);
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    const proj = await this.ensureProjection(entry);
    throwIfAborted(signal);
    await this.reassertLive(entry);
    throwIfAborted(signal);
    const idx = this.navIndexFor(entry, proj).locateKey(String(optionKey));
    if (!idx) return { optionIndex: null, rowIndex: null };
    return { optionIndex: idx.optionOrdinal, rowIndex: idx.rowOffset };
  }

  /** P04-S1 `NavigationIndex` adapter (logical row indices). */
  navigationIndex(snapshot: QuerySnapshotId): NavigationIndex {
    const entry = this.live(snapshot);
    const self = this;
    // The adapter builds/loads the projection lazily on first call.
    let cached: Promise<NavigationIndex> | null = null;
    const get = (): Promise<NavigationIndex> => {
      if (!cached) {
        cached = (async () => {
          await self.assertCurrent(entry);
          const proj = await self.ensureProjection(entry);
          await self.reassertLive(entry);
          const rich = self.navIndexFor(entry, proj);
          return toP04S1NavigationIndex(rich);
        })();
      }
      return cached;
    };
    return {
      firstSelectable: async () => (await get()).firstSelectable(),
      lastSelectable: async () => (await get()).lastSelectable(),
      nextSelectable: async (o) => (await get()).nextSelectable(o),
      previousSelectable: async (o) => (await get()).previousSelectable(o),
    };
  }

  /** Richer data-hub-native index over the projection (targets + counts). */
  async dataHubNavigationIndex(snapshot: QuerySnapshotId): Promise<DataHubNavigationIndex> {
    const entry = this.live(snapshot);
    await this.assertCurrent(entry);
    const proj = await this.ensureProjection(entry);
    await this.reassertLive(entry);
    return this.navIndexFor(entry, proj);
  }

  // ---- internals ------------------------------------------------------------

  private live(snapshot: QuerySnapshotId): SnapshotEntry {
    const entry = this.snapshots.get(snapshot);
    if (!entry || entry.released) throw new StaleSnapshotError(snapshot);
    return entry;
  }

  /** Reject if the active revision has advanced past this snapshot's pinned revision. */
  private async assertCurrent(entry: SnapshotEntry): Promise<void> {
    let manifest: ManifestRecord | null;
    try {
      manifest = await this.hub.getActiveManifest(this.ref);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    if (!manifest || manifest.datasetRevision !== entry.revision) {
      throw new StaleSnapshotError(
        entry.id,
        `snapshot pinned revision ${entry.revision} but active is ${manifest?.datasetRevision ?? 'none'}`,
      );
    }
  }

  /**
   * Re-assert, AFTER a (potentially long, yielding) projection construction, that neither the
   * snapshot was released nor the active revision advanced while the build was in flight.
   *
   * SM-200-R1 §5: a projection is built cooperatively/off-thread and can take many event-loop
   * turns. A read that began against revision R must never return rows produced from a projection
   * whose revision is no longer active (stale publication) or whose snapshot was released. The
   * design intentionally lets the SHARED construction settle and cache (so a concurrent valid
   * read is not cancelled), but the individual OBSOLETE read must reject — this is cancellation of
   * the read, not of the shared build.
   */
  private async reassertLive(entry: SnapshotEntry): Promise<void> {
    if (entry.released || !this.snapshots.has(entry.id)) throw new StaleSnapshotError(entry.id);
    await this.assertCurrent(entry);
  }

  private async countsFor(
    entry: SnapshotEntry,
    signal?: AbortSignal,
  ): Promise<{ totalOptions: number; totalRows: number }> {
    if (entry.cheapCounts) {
      throwIfAborted(signal);
      return entry.cheapCounts;
    }
    const proj = await this.ensureProjection(entry);
    // SM-200-R1 §5: countsFor may wait on a cooperative construction; re-check caller abort and
    // liveness (release/stale revision) AFTER the build, before returning counts from it.
    throwIfAborted(signal);
    await this.reassertLive(entry);
    throwIfAborted(signal);
    return { totalOptions: proj.totalOptions, totalRows: proj.totalRows };
  }

  private navIndexFor(entry: SnapshotEntry, proj: NavProjectionData): DataHubNavigationIndex {
    if (!entry.navIndex) entry.navIndex = new DataHubNavigationIndex(proj);
    return entry.navIndex;
  }

  /** Load-or-build the projection exactly once per snapshot (persisted in the `nav` store). */
  private ensureProjection(entry: SnapshotEntry): Promise<NavProjectionData> {
    if (entry.projection) return entry.projection;
    const promise = this.loadOrBuildProjection(entry);
    entry.projection = promise;
    // If the build fails, clear the cache so a later call can retry.
    promise.catch(() => {
      if (entry.projection === promise) entry.projection = null;
    });
    return promise;
  }

  private async loadOrBuildProjection(entry: SnapshotEntry): Promise<NavProjectionData> {
    // 1) Try the persisted projection (gated).
    let existing: NavProjectionData | null = null;
    try {
      existing = await this.hub.readNavProjection(this.ref, entry.revision, entry.fingerprint);
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    if (existing) return existing;

    // 2) Build from the ordered stream (gated), then persist.
    const selectedFirst = new Set<string>([...entry.selectedFirst].map(String));
    const cfg: NavBuildConfig = {
      query: entry.query,
      filter: this.config.filter,
      isDisabled: this.config.isDisabled,
      groupOf: this.config.groupOf,
      selectedFirst,
      fingerprint: entry.fingerprint,
      revision: entry.revision,
    };
    const records: SourceRecord[] = [];
    try {
      for await (const rec of this.hub.streamOrdered(this.ref, entry.revision)) {
        records.push({ key: rec.optionKey, value: rec.value });
      }
    } catch (e) {
      toDataHubAccess(e);
      throw e;
    }
    // P04-S3 W00: run the O(N) build OFF the hot path. Worker when a factory + serializable
    // predicates are available; otherwise a cooperative (yielding) main-thread build. Never a
    // single blocking O(N) Long Task on the UI thread.
    const proj = await buildNavProjectionOffThread(records, cfg, {
      workerFactory: this.navWorkerFactory,
      predicates: this.serializablePredicates,
    });
    try {
      await this.hub.writeNavProjection(this.ref, entry.revision, entry.fingerprint, proj);
    } catch (e) {
      // Persisting is a cache optimization; a write failure (e.g. quota) must not break reads.
      if (e instanceof DataHubError && e.code === 'ACCESS_DENIED') {
        toDataHubAccess(e);
      }
      // best-effort: keep the built projection in memory.
    }
    return proj;
  }
}

// ---- projection slicing -----------------------------------------------------

interface SliceRow {
  kind: 'option' | 'group-header';
  rowKey: string;
  optionKey: string | null;
  optionIndex: number | null;
  groupKey: string | null;
  disabled: boolean;
}

/**
 * Slice logical rows `[offset, offset+limit)` from a projection without scanning from 0.
 *
 * Strategy: binary-search the first option ordinal whose visual row >= offset, then walk forward.
 * Header rows are interleaved from `groupHeaderRows`. Cost O(limit + headerOverlap).
 */
function sliceRows(p: NavProjectionData, offset: number, limit: number): SliceRow[] {
  const out: SliceRow[] = [];
  const end = offset + limit;
  const rows = p.visualRowByOrdinal;

  // First ordinal with visual row >= offset.
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid] < offset) lo = mid + 1;
    else hi = mid;
  }
  let o = lo;

  // Header pointer: first header row >= offset.
  let hLo = 0;
  let hHi = p.groupHeaderRows.length;
  while (hLo < hHi) {
    const mid = (hLo + hHi) >> 1;
    if (p.groupHeaderRows[mid] < offset) hLo = mid + 1;
    else hHi = mid;
  }
  let h = hLo;

  // Group key lookup for an option ordinal: the header with the greatest row < visualRow(ordinal).
  const groupHeaderBefore = (row: number): { groupKey: string | null; headerIdx: number } => {
    let a = 0;
    let b = p.groupHeaderRows.length;
    while (a < b) {
      const mid = (a + b) >> 1;
      if (p.groupHeaderRows[mid] < row) a = mid + 1;
      else b = mid;
    }
    if (a === 0) return { groupKey: null, headerIdx: -1 };
    return { groupKey: p.groupKeys[a - 1], headerIdx: a - 1 };
  };

  let row = offset;
  while (row < end) {
    // Is the next event a header at `row` or an option at `row`?
    const nextHeader = h < p.groupHeaderRows.length ? p.groupHeaderRows[h] : Infinity;
    const nextOptionRow = o < rows.length ? rows[o] : Infinity;
    if (nextHeader === row && nextHeader <= nextOptionRow) {
      out.push({
        kind: 'group-header',
        rowKey: `gh:${nextHeader}`,
        optionKey: null,
        optionIndex: null,
        groupKey: p.groupKeys[h],
        disabled: false,
      });
      h += 1;
      row += 1;
    } else if (nextOptionRow === row) {
      const g = groupHeaderBefore(row);
      out.push({
        kind: 'option',
        rowKey: `opt:${p.keysByOrdinal[o]}`,
        optionKey: p.keysByOrdinal[o],
        optionIndex: o,
        groupKey: g.groupKey,
        disabled: p.eligibility[o] !== 1,
      });
      o += 1;
      row += 1;
    } else {
      // Should not happen for a valid projection; guard against gaps.
      break;
    }
  }
  return out;
}
