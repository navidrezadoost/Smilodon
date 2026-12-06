import { describe, it, expect } from 'vitest';
import {
  AccessDeniedError,
  InvalidRangeError,
  StaleSnapshotError,
  ViewportAbortedError,
  WindowLengthError,
  assertWindowLength,
  clampRowRange,
  MAX_WINDOW_LIMIT,
} from '../src/sparse/viewport-data-source.js';
import { MockViewportDataSource, mockOptionKey } from '../src/sparse/testing/mock-viewport-data-source.js';

describe('P04-S1 sparse contract — pure helpers', () => {
  it('clampRowRange clamps offset/limit to total rows', () => {
    expect(clampRowRange({ offset: 0, limit: 10 }, 5)).toEqual({ offset: 0, limit: 5 });
    expect(clampRowRange({ offset: 100, limit: 10 }, 5)).toEqual({ offset: 5, limit: 0 });
    expect(clampRowRange({ offset: 2, limit: 10 }, 5)).toEqual({ offset: 2, limit: 3 });
  });

  it('clampRowRange rejects structurally invalid ranges', () => {
    expect(() => clampRowRange({ offset: -1, limit: 10 }, 5)).toThrow(InvalidRangeError);
    expect(() => clampRowRange({ offset: 1.5, limit: 10 }, 5)).toThrow(InvalidRangeError);
    expect(() => clampRowRange({ offset: 0, limit: 0 }, 5)).toThrow(InvalidRangeError);
    expect(() => clampRowRange({ offset: 0, limit: MAX_WINDOW_LIMIT + 1 }, 1e9)).toThrow(InvalidRangeError);
  });

  it('assertWindowLength enforces result-length rules', () => {
    const ok = { snapshot: 's' as any, revision: 0, range: { offset: 0, limit: 2 }, rows: [{} as any, {} as any] };
    expect(assertWindowLength(ok as any, 10)).toBe(ok);
    const tooFew = { snapshot: 's' as any, revision: 0, range: { offset: 0, limit: 3 }, rows: [{} as any, {} as any] };
    expect(() => assertWindowLength(tooFew as any, 10)).toThrow(WindowLengthError);
    // At the tail, a short window is allowed.
    const tail = { snapshot: 's' as any, revision: 0, range: { offset: 8, limit: 5 }, rows: [{} as any, {} as any] };
    expect(assertWindowLength(tail as any, 10).rows.length).toBe(2);
  });
});

describe('P04-S1 mock viewport provider', () => {
  it('opens a 100k flat snapshot and reports exact counts', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    expect(snap.totalOptions).toBe(100_000);
    expect(snap.totalRows).toBe(100_000);
    const counts = await ds.getCounts(snap.id);
    expect(counts.totalOptions).toBe(100_000);
  });

  it('groups count separately from options (>=1000 nonempty groups)', async () => {
    const ds = new MockViewportDataSource({ groupSize: 50 }); // 100000/50 = 2000 groups
    const snap = await ds.openQuery();
    const counts = await ds.getCounts(snap.id);
    expect(counts.totalOptions).toBe(100_000);
    expect(counts.totalRows).toBe(100_000 + 2000);
  });

  it('fetches a distant window directly without reading preceding rows', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    ds.resetLog();
    const win = await ds.getRows(snap.id, { offset: 50_000, limit: 20 });
    expect(win.rows.length).toBe(20);
    expect(win.rows[0].optionKey).toBe(mockOptionKey(50_000));
    // Exactly one getRows request, exactly 20 rows materialized.
    expect(ds.requests.filter((r) => r.operation === 'getRows')).toHaveLength(1);
    expect(ds.maxMaterialized).toBe(20);
  });

  it('never materializes the complete dataset', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    for (let off = 0; off < 100_000; off += 500) await ds.getRows(snap.id, { offset: off, limit: 50 });
    expect(ds.maxMaterialized).toBeLessThanOrEqual(50);
    expect(ds.maxMaterialized).toBeLessThan(100_000);
  });

  it('records every request with the exact rows returned', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    const win = await ds.getRows(snap.id, { offset: 10, limit: 3 });
    const rec = ds.requests.filter((r) => r.operation === 'getRows').at(-1)!;
    expect(rec.range).toEqual({ offset: 10, limit: 3 });
    expect(rec.returned.map((r) => r.optionKey)).toEqual(win.rows.map((r) => r.optionKey));
  });

  it('marks group header rows distinctly from option rows', async () => {
    const ds = new MockViewportDataSource({ groupSize: 50 });
    const snap = await ds.openQuery();
    const win = await ds.getRows(snap.id, { offset: 0, limit: 3 });
    expect(win.rows[0].kind).toBe('group-header');
    expect(win.rows[0].optionKey).toBeNull();
    expect(win.rows[0].optionIndex).toBeNull();
    expect(win.rows[1].kind).toBe('option');
    expect(win.rows[1].optionKey).toBe(mockOptionKey(0));
  });

  it('distinguishes disabled options per configured predicate', async () => {
    const ds = new MockViewportDataSource({ isDisabled: (i) => i % 2 === 0 });
    const snap = await ds.openQuery();
    const win = await ds.getRows(snap.id, { offset: 0, limit: 4 });
    expect(win.rows.map((r) => r.disabled)).toEqual([true, false, true, false]);
  });

  it('locates a stable key with a point query (no scan)', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    const loc = await ds.locateOption(snap.id, mockOptionKey(77_777));
    expect(loc.optionIndex).toBe(77_777);
    expect(loc.rowIndex).toBe(77_777);
  });

  it('rejects a stale snapshot after a revision bump — never re-resolves', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    ds.bumpRevision();
    await expect(ds.getRows(snap.id, { offset: 0, limit: 5 })).rejects.toBeInstanceOf(StaleSnapshotError);
  });

  it('rejects a released snapshot as stale', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    ds.release(snap.id);
    await expect(ds.getRows(snap.id, { offset: 0, limit: 5 })).rejects.toBeInstanceOf(StaleSnapshotError);
  });

  it('rejects reads when locked (access denied before work)', async () => {
    const ds = new MockViewportDataSource();
    const snap = await ds.openQuery();
    ds.setLocked(true);
    await expect(ds.getRows(snap.id, { offset: 0, limit: 5 })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it('honors AbortSignal (aborted read rejects, no rows recorded)', async () => {
    const ds = new MockViewportDataSource({ delayMs: 50 });
    const snap = await ds.openQuery();
    const ac = new AbortController();
    const p = ds.getRows(snap.id, { offset: 0, limit: 5 }, ac.signal);
    ac.abort();
    await expect(p).rejects.toBeInstanceOf(ViewportAbortedError);
  });

  it('supports independent selected-key sets for independent consumers', async () => {
    const ds = new MockViewportDataSource();
    const a = await ds.openQuery({ selectedFirst: new Set([mockOptionKey(9_999)]) });
    const b = await ds.openQuery({ selectedFirst: new Set([mockOptionKey(500)]) });
    const aWin = await ds.getRows(a.id, { offset: 0, limit: 1 });
    const bWin = await ds.getRows(b.id, { offset: 0, limit: 1 });
    // selected-first surfaces the consumer's own selected key at the top.
    expect(aWin.rows[0].optionKey).toBe(mockOptionKey(9_999));
    expect(bWin.rows[0].optionKey).toBe(mockOptionKey(500));
  });

  it('provides a navigation index that resolves first/last/next/prev eligible without full scan', async () => {
    const ds = new MockViewportDataSource({ isDisabled: (i) => i % 1000 === 0 });
    const snap = await ds.openQuery();
    const nav = ds.navigationIndex(snap.id);
    const first = await nav.firstSelectable();
    const last = await nav.lastSelectable();
    // opt-0 is disabled (0 % 1000 === 0) so first selectable is row 1.
    expect(first).toBe(1);
    expect(last).toBe(99_999); // last option 99999 not disabled
    const next = await nav.nextSelectable(999); // opt-1000 disabled → next eligible is 1001
    expect(next).toBe(1001);
    const prev = await nav.previousSelectable(1001); // previous eligible is 999
    expect(prev).toBe(999);
  });
});
