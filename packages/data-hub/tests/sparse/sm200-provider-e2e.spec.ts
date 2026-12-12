/**
 * SM-200-SPARSE-PROJECTION-01 §3/§7/§10 — Provider end-to-end at scale (moderate).
 *
 * The published defect surfaced as the FIRST `getRows()` throwing from the projection ordering
 * phase. The overflow size (130k+/250k) is proven structurally (sm200-large-projection.spec.ts) and
 * via both off-thread paths (sm200-offthread-scale.spec.ts) without paying a multi-minute
 * IndexedDB install. This spec exercises the REAL `DataHubSparseProvider` end-to-end over a
 * moderate dataset so the provider's own `loadOrBuildProjection → cooperative build → getRows`
 * path materializes correct first/middle/final windows, while preserving the lifecycle contracts
 * (revision invalidation, cancellation) that must not regress.
 *
 * Size note: the projection build dominates (~ms/record under fake-indexeddb). We use 12,000 and
 * SHARE one installed stack across the window/navigation assertions so the ordinary suite stays
 * tractable (§13). The 130k/250k acceptance size lives in the qualification harness, not here.
 */
import { describe, expect, it } from 'vitest';
import { DataHubSparseProvider } from '../../src/sparse/data-hub-sparse-provider';
import { StaleSnapshotError } from '../../src/sparse/spi';
import { installN, makeStack, type Stack } from './helpers';

const N = 12_000;
const W = 24;

function key(i: number): string {
  return 'r' + String(i).padStart(6, '0');
}

describe('SM-200 — provider windows + navigation at scale (shared build)', () => {
  it('first/middle/final windows and navigation are exact after one large build', async () => {
    const stack: Stack = makeStack();
    try {
      const rev = await installN(stack, N);
      const p = new DataHubSparseProvider({ hub: stack.hub, ref: stack.ref });
      // A non-empty query forces a real projection build (not the cheap ungrouped count path).
      const snap = await p.openQuery({ query: 'all' });
      expect(snap.revision).toBe(rev);
      expect(snap.totalRows).toBe(N);

      // FIRST getRows() — the reported failure point on 1.0.0 for large datasets.
      const first = await p.getRows(snap.id, { offset: 0, limit: W });
      expect(first.rows.map((r) => r.optionKey)).toEqual(Array.from({ length: W }, (_, i) => key(i)));
      expect(first.rows.every((r) => r.kind === 'option')).toBe(true);

      // Middle window.
      const mid = 8_000;
      const midWin = await p.getRows(snap.id, { offset: mid, limit: W });
      expect(midWin.rows.map((r) => r.optionKey)).toEqual(
        Array.from({ length: W }, (_, i) => key(mid + i)),
      );

      // Final window: exact business keys, valid length (N is a multiple of W here).
      const finalStart = N - W;
      const finalWin = await p.getRows(snap.id, { offset: finalStart, limit: W });
      expect(finalWin.rows.length).toBe(W);
      expect(finalWin.rows[0].optionKey).toBe(key(finalStart));
      expect(finalWin.rows[W - 1].optionKey).toBe(key(N - 1));

      // Navigation index resolved from the same projection.
      const nav = p.navigationIndex(snap.id)!;
      expect(await nav.firstSelectable()).toBe(0);
      expect(await nav.lastSelectable()).toBe(N - 1);
      const located = await p.locateOption(snap.id, key(9_000));
      expect(located.optionIndex).toBe(9_000);
      expect(located.rowIndex).toBe(9_000);
    } finally {
      await stack.dispose();
    }
  }, 120_000);
});

describe('SM-200 — lifecycle contracts preserved (revision + cancellation)', () => {
  it('superseded snapshot rejects, and an aborted read rejects before materializing', async () => {
    const stack: Stack = makeStack();
    try {
      await installN(stack, N);
      const p = new DataHubSparseProvider({ hub: stack.hub, ref: stack.ref });

      // Cancellation: an already-aborted signal rejects before any build/hydration.
      const abortedSnap = await p.openQuery({ query: 'abc' });
      const ac = new AbortController();
      ac.abort();
      await expect(p.getRows(abortedSnap.id, { offset: 0, limit: W }, ac.signal)).rejects.toMatchObject({
        name: 'ViewportAbortedError',
      });

      // Revision invalidation after a build.
      const snap = await p.openQuery({ query: 'q1' });
      await p.getRows(snap.id, { offset: 0, limit: 1 }); // build + cache
      await installN(stack, N + 1); // advance revision
      await expect(p.getRows(snap.id, { offset: 0, limit: W })).rejects.toBeInstanceOf(StaleSnapshotError);

      const snap2 = await p.openQuery({ query: 'q1' });
      expect(snap2.totalRows).toBe(N + 1);
    } finally {
      await stack.dispose();
    }
  }, 120_000);
});
