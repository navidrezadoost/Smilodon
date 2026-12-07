/**
 * P04-S2 — Navigation projection persistence (additive `nav` object store).
 *
 * A {@link NavProjectionData} is persisted keyed `scope┆dataset┆revision┆fingerprint`
 * (see {@link navKey}) so a projection only ever reads back for the EXACT revision + query
 * configuration that produced it. Nothing here is read by legacy readers.
 *
 * Storage form vs. in-memory form:
 *  - Stored form (`NavProjectionRecord`) keeps typed arrays as-is (IndexedDB structured-clone
 *    preserves `Uint32Array`/`Uint8Array`, so they round-trip without a copy-to-array step).
 *  - The `id` field is the `navKey` primary key.
 *
 * All access goes through the {@link StoreScope} transaction helpers from `schema.ts`, obeying
 * the synchronous-issue rule. Callers MUST gate access before calling (ScopedHub does this).
 */

import {
  STORE_MANIFESTS,
  STORE_META,
  STORE_NAV,
  STORE_RECORDS,
  metaActiveKey,
  navKey,
  navKeyPrefix,
  withTransaction,
} from '../storage/schema';
import type { StoreScope } from '../storage/schema';
import type { IdbStore } from '../storage/idb-store';
import { RevisionUnavailableError } from '../errors';
import type { DatasetRef, DatasetRevision } from '../types';
import type { NavProjectionData } from './nav-projection';

/** Persisted form of a projection (projection fields + composite primary key). */
export interface NavProjectionRecord extends NavProjectionData {
  /** Primary key: `scope┆dataset┆revision┆fingerprint`. */
  readonly id: string;
}

/** Compute the primary key of a projection for (ref, revision, fingerprint). */
export function projectionId(
  ref: DatasetRef,
  revision: DatasetRevision,
  fingerprint: string,
): string {
  return navKey(ref.datasetKey, ref.scopeIdentity, revision, fingerprint);
}

/** Wrap a projection as a stored record. */
export function toRecord(
  id: string,
  p: NavProjectionData,
): NavProjectionRecord {
  return { ...p, id };
}

/**
 * Read a stored projection by (ref, revision, fingerprint). Returns null when absent.
 * `db` is a live IndexedDB connection (obtained via `IdbStore.getDb()`).
 */
export async function readNavProjection(
  db: IDBDatabase,
  ref: DatasetRef,
  revision: DatasetRevision,
  fingerprint: string,
): Promise<NavProjectionRecord | null> {
  const id = projectionId(ref, revision, fingerprint);
  return withTransaction(db, [STORE_NAV], 'readonly', async (s) => {
    const rec = await s.get<NavProjectionRecord>(STORE_NAV, id);
    return rec ?? null;
  });
}

/** Persist (upsert) a projection record, WITHOUT any liveness guard. */
export async function writeNavProjection(db: IDBDatabase, rec: NavProjectionRecord): Promise<void> {
  await withTransaction(db, [STORE_NAV], 'readwrite', async (s) => {
    await s.put(STORE_NAV, rec);
  });
}

/**
 * (B3) Persist a projection ONLY IF its pinned revision is still live (active, or a readable
 * retired revision). The liveness check and the `put` happen in the SAME `readwrite` transaction
 * (over `manifests`, `records`, `meta`, `nav`), so an obsolete projection produced by a late/stale
 * worker build for a revision that has since been superseded AND reclaimed is never written — and
 * cannot race a `gcNavProjections(keepRevision)` sweep that already removed that revision's range.
 *
 * Returns `true` when the record was written, `false` when it was skipped because the revision is
 * no longer live (dead data). Reclamation here is best-effort cleanup, so a stale result is a
 * benign skip, not an error — callers keep the in-memory projection.
 */
export async function writeNavProjectionIfLive(
  store: IdbStore,
  ref: DatasetRef,
  revision: DatasetRevision,
  rec: NavProjectionRecord,
): Promise<boolean> {
  const db = await store.getDb();
  return withTransaction(
    db,
    [STORE_MANIFESTS, STORE_RECORDS, STORE_META, STORE_NAV],
    'readwrite',
    async (s) => {
      const verdict = await classifyNavWrite(store, s, ref, revision);
      if (verdict === 'unavailable') return false;
      await s.put(STORE_NAV, rec);
      return true;
    },
  );
}

/**
 * (B3) Classification of the WRITE-TIME liveness of a projection's pinned revision. Used to decide
 * whether a (possibly late / obsolete) projection result may be persisted.
 *  - `'active'`      — the revision is the current active published revision ⇒ persist.
 *  - `'live'`        — not active, but still present & readable as a pinned revision (retired but
 *                      within the retention floor) ⇒ persist: a snapshot pinned to it may still be
 *                      served, and the row is reclaimed together with the revision.
 *  - `'unavailable'` — the revision was reclaimed / is being reclaimed / has no manifest ⇒ the
 *                      projection is for DEAD data; it must not be written (a concurrent
 *                      `gcNavProjections` may already have swept the range).
 */
export type NavWriteVerdict = 'active' | 'live' | 'unavailable';

/**
 * (B3) Decide, INSIDE the caller's `readwrite` transaction `s`, whether a projection built for
 * `revision` may be persisted. The active pointer and the revision's readability are read in the
 * SAME transaction that will write the projection, so the decision cannot be invalidated by a
 * concurrent publish/reclaim between the check and the write.
 *
 * Reuses {@link IdbStore.assertRevisionReadableInTx} for the readability half (manifest present,
 * no reclaiming marker, full-base row-count backstop). A {@link RevisionUnavailableError} from it
 * is translated to the `'unavailable'` verdict rather than thrown: the caller decides.
 */
export async function classifyNavWrite(
  store: IdbStore,
  s: StoreScope,
  ref: DatasetRef,
  revision: DatasetRevision,
): Promise<NavWriteVerdict> {
  // 1) Readability (manifest present, not reclaiming, full-base row-count backstop) in this tx.
  try {
    await store.assertRevisionReadableInTx(s, ref, revision);
  } catch (e) {
    if (e instanceof RevisionUnavailableError) return 'unavailable';
    throw e;
  }
  // 2) Active pointer (same tx). If it equals `revision` the revision is active.
  const meta = await s.get<{ id: string; value: unknown }>(
    STORE_META,
    metaActiveKey(ref.datasetKey, ref.scopeIdentity),
  );
  if (meta && (meta.value as DatasetRevision) === revision) return 'active';
  return 'live';
}

/**
 * Delete every projection for (dataset, scope) whose stored revision is NOT `keepRevision`.
 * Used to GC stale revisions after a new one becomes active. Returns count deleted.
 */
export async function gcNavProjections(
  db: IDBDatabase,
  ref: DatasetRef,
  keepRevision: DatasetRevision,
): Promise<number> {
  const prefix = navKeyPrefix(ref.datasetKey, ref.scopeIdentity);
  return withTransaction(db, [STORE_NAV], 'readwrite', async (s) => {
    const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
    const entries = await s.page<NavProjectionRecord>(STORE_NAV, range, Number.MAX_SAFE_INTEGER);
    const doomed = entries.filter((e) => e.value.revision !== keepRevision);
    if (doomed.length === 0) return 0;
    await Promise.all(doomed.map((e) => s.del(STORE_NAV, e.key)));
    return doomed.length;
  });
}
