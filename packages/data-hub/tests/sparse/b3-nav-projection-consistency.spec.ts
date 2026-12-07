/**
 * B3 — Navigation-projection consistency at WRITE time.
 *
 * Defect addressed: the projection builder runs OFF the hot path (worker / cooperative), so a
 * build started for revision R can complete AFTER R has been superseded AND reclaimed. The legacy
 * `writeNavProjection` performed an UNCONDITIONAL `put`, so a late/obsolete result persisted a
 * projection for DEAD revision data, and could race `gcNavProjections(keepRevision)` which had
 * already swept R's key range (re-materializing a stale row that would then linger/pin storage).
 *
 * Fix (B3): `ScopedHub.writeNavProjection` now writes the projection ONLY while its pinned revision
 * is still LIVE (active, or a readable retired revision). The liveness check
 * (`classifyNavWrite` → `IdbStore.assertRevisionReadableInTx`) and the `put` run in the SAME
 * `readwrite` transaction, so:
 *   - a projection for an ACTIVE revision is always written;
 *   - a projection for a still-readable RETIRED revision (within the retention floor) is written;
 *   - a projection for a RECLAIMED / reclaiming / missing revision is SKIPPED (returns false);
 * and a stale write can no longer race a GC sweep.
 *
 * The tests prove no mixed-revision view is ever produced: the active revision's projection is the
 * only one that survives GC, and writing a dead-revision projection neither resurrects it nor
 * disturbs the active one.
 */
import { describe, it, expect } from 'vitest';
import { navKeyPrefix, STORE_NAV, withTransaction } from '../../src/storage/schema';
import { buildNavProjection } from '../../src/sparse/nav-build';
import type { NavProjectionData } from '../../src/sparse/nav-projection';
import { makeStack, installN } from './helpers';

function projectionFor(revision: number, fingerprint: string, n: number): NavProjectionData {
  const records = Array.from({ length: n }, (_, i) => ({
    key: `r${String(i).padStart(6, '0')}`,
    value: { n: i },
  }));
  return buildNavProjection(records, { query: '', fingerprint, revision });
}

/** Count persisted nav rows for a (dataset, scope). */
async function countNavRows(stack: ReturnType<typeof makeStack>): Promise<number> {
  const db = await stack.store.getDb();
  const prefix = navKeyPrefix(stack.ref.datasetKey, stack.ref.scopeIdentity);
  return withTransaction(db, [STORE_NAV], 'readonly', async (s) => {
    const rows = await s.page(STORE_NAV, IDBKeyRange.bound(prefix, prefix + '\uffff'), Number.MAX_SAFE_INTEGER);
    return rows.length;
  });
}

describe('B3 — guarded projection write against the ACTIVE revision', () => {
  it('writes a projection for the active revision (returns true) and reads it back', async () => {
    const stack = makeStack();
    try {
      const rev = await installN(stack, 5);
      const proj = projectionFor(rev, 'f', 5);
      const wrote = await stack.hub.writeNavProjection(stack.ref, rev, 'f', proj);
      expect(wrote).toBe(true);
      const back = await stack.hub.readNavProjection(stack.ref, rev, 'f');
      expect(back).not.toBeNull();
      expect(back!.revision).toBe(rev);
      expect(back!.fingerprint).toBe('f');
      expect(back!.totalOptions).toBe(5);
    } finally {
      await stack.dispose();
    }
  });

  it('is idempotent: rewriting the same (revision, fingerprint) upserts, does not duplicate', async () => {
    const stack = makeStack();
    try {
      const rev = await installN(stack, 4);
      await stack.hub.writeNavProjection(stack.ref, rev, 'f', projectionFor(rev, 'f', 4));
      await stack.hub.writeNavProjection(stack.ref, rev, 'f', projectionFor(rev, 'f', 4));
      expect(await countNavRows(stack)).toBe(1);
    } finally {
      await stack.dispose();
    }
  });
});

describe('B3 — a still-readable RETIRED revision may still be persisted', () => {
  it('writes a projection for a retired-but-within-retention revision (returns true)', async () => {
    const stack = makeStack();
    try {
      const r1 = await installN(stack, 3);
      // Publish r2 → r1 is retired but still present/readable (retention floor not elapsed).
      const r2 = await installN(stack, 3);
      expect(r2).not.toBe(r1);
      const wrote = await stack.hub.writeNavProjection(stack.ref, r1, 'f', projectionFor(r1, 'f', 3));
      expect(wrote).toBe(true);
      expect(await stack.hub.readNavProjection(stack.ref, r1, 'f')).not.toBeNull();
    } finally {
      await stack.dispose();
    }
  });
});

describe('B3 — a projection for DEAD (reclaimed) data is never written', () => {
  it('skips (returns false) and does not resurrect rows for a reclaimed revision', async () => {
    const stack = makeStack();
    try {
      const r1 = await installN(stack, 4);
      // Persist r1's projection, then supersede r1 with r2 and reclaim r1 past the retention floor.
      await stack.hub.writeNavProjection(stack.ref, r1, 'f', projectionFor(r1, 'f', 4));
      const r2 = await installN(stack, 4);

      // Reclaim r1 (its retiredAt is stamped at publish time; jump the clock past the floor).
      const reclaim = await stack.installer.reclaimRetired(stack.ref, {
        retentionMs: 30_000,
        now: () => Date.now() + 10 * 60_000,
      });
      expect(reclaim.reclaimedRevisions).toContain(r1);
      // r1's projection must be gone (GC swept it together with the revision).
      expect(await stack.hub.readNavProjection(stack.ref, r1, 'f')).toBeNull();
      const navBefore = await countNavRows(stack);

      // A LATE / OBSOLETE build for r1 now completes and tries to persist — must be rejected.
      const wroteDead = await stack.hub.writeNavProjection(stack.ref, r1, 'f', projectionFor(r1, 'f', 4));
      expect(wroteDead).toBe(false);
      // No row was resurrected for dead data.
      expect(await stack.hub.readNavProjection(stack.ref, r1, 'f')).toBeNull();
      expect(await countNavRows(stack)).toBe(navBefore);

      // The ACTIVE revision r2 is entirely unaffected (no mixed-revision view).
      const wroteActive = await stack.hub.writeNavProjection(stack.ref, r2, 'f', projectionFor(r2, 'f', 4));
      expect(wroteActive).toBe(true);
      const activeBack = await stack.hub.readNavProjection(stack.ref, r2, 'f');
      expect(activeBack).not.toBeNull();
      expect(activeBack!.revision).toBe(r2);
    } finally {
      await stack.dispose();
    }
  });

  it('skips a write for a revision that was never published (no manifest)', async () => {
    const stack = makeStack();
    try {
      await installN(stack, 2);
      const wrote = await stack.hub.writeNavProjection(stack.ref, 999, 'f', projectionFor(999, 'f', 2));
      expect(wrote).toBe(false);
      expect(await countNavRows(stack)).toBe(0);
    } finally {
      await stack.dispose();
    }
  });

  it('skips a write while a revision is RECLAIMING (partial reclamation marker)', async () => {
    const stack = makeStack();
    try {
      const r1 = await installN(stack, 3);
      await installN(stack, 3); // retire r1
      // Manually stamp the reclaiming marker on r1 (simulates a partial reclamation in progress).
      const db = await stack.store.getDb();
      const { STORE_MANIFESTS, manifestKey } = await import('../../src/storage/schema');
      await withTransaction(db, [STORE_MANIFESTS], 'readwrite', async (s) => {
        const rec = await s.get<Record<string, unknown>>(
          STORE_MANIFESTS,
          manifestKey(stack.ref.datasetKey, stack.ref.scopeIdentity, r1),
        );
        await s.put(STORE_MANIFESTS, { ...rec, reclaiming: true });
      });
      const wrote = await stack.hub.writeNavProjection(stack.ref, r1, 'f', projectionFor(r1, 'f', 3));
      expect(wrote).toBe(false);
      expect(await stack.hub.readNavProjection(stack.ref, r1, 'f')).toBeNull();
    } finally {
      await stack.dispose();
    }
  });
});

describe('B3 — no mixed-revision view after GC', () => {
  it('after GC keeps only the active revision, only the active projection reads back', async () => {
    const stack = makeStack();
    try {
      const r1 = await installN(stack, 4);
      await stack.hub.writeNavProjection(stack.ref, r1, 'f', projectionFor(r1, 'f', 4));
      const r2 = await installN(stack, 4);
      await stack.hub.writeNavProjection(stack.ref, r2, 'f', projectionFor(r2, 'f', 4));

      // GC projections to keep only r2 (active).
      await stack.hub.gcNavProjections(stack.ref, r2);
      expect(await stack.hub.readNavProjection(stack.ref, r1, 'f')).toBeNull();
      expect(await stack.hub.readNavProjection(stack.ref, r2, 'f')).not.toBeNull();
    } finally {
      await stack.dispose();
    }
  });

  it('classifyNavWrite reports the write-time liveness verdict directly', async () => {
    const { classifyNavWrite } = await import('../../src/sparse/nav-store');
    const { STORE_META, STORE_MANIFESTS, STORE_RECORDS } = await import(
      '../../src/storage/schema'
    );
    const stack = makeStack();
    try {
      const r1 = await installN(stack, 2);
      const db = await stack.store.getDb();
      const active = await withTransaction(
        db,
        [STORE_META, STORE_MANIFESTS, STORE_RECORDS],
        'readonly',
        (s) => classifyNavWrite(stack.store, s, stack.ref, r1),
      );
      expect(active).toBe('active');
      const missing = await withTransaction(
        db,
        [STORE_META, STORE_MANIFESTS, STORE_RECORDS],
        'readonly',
        (s) => classifyNavWrite(stack.store, s, stack.ref, 424242),
      );
      expect(missing).toBe('unavailable');
    } finally {
      await stack.dispose();
    }
  });
});
