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
  STORE_NAV,
  navKey,
  navKeyPrefix,
  withTransaction,
} from '../storage/schema';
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

/** Persist (upsert) a projection record. */
export async function writeNavProjection(db: IDBDatabase, rec: NavProjectionRecord): Promise<void> {
  await withTransaction(db, [STORE_NAV], 'readwrite', async (s) => {
    await s.put(STORE_NAV, rec);
  });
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
