import { describe, expect, it } from 'vitest';
import { DataHubSparseProvider } from '../../src/sparse/data-hub-sparse-provider';
// Use the REAL Core sparse controller + a real geometry strategy (test-only relative import).
import { SparseViewportController } from '../../../core/src/sparse/sparse-viewport-controller.js';
import { FixedHeightGeometry } from '../../../core/src/sparse/geometry.js';
import { installN, makeStack } from './helpers';

describe('P04-S2 Step 6 — real Core SparseViewportController over DataHubSparseProvider', () => {
  it('drives windows, deep seeks, and releases the snapshot on disconnect', async () => {
    const stack = makeStack();
    try {
      await installN(stack, 5000);
      const provider = new DataHubSparseProvider({ hub: stack.hub, ref: stack.ref });
      const geometry = new FixedHeightGeometry(32);
      const controller = new SparseViewportController({
        dataSource: provider,
        geometry,
        overscan: 4,
        estimatedRowHeight: 32,
        viewportHeight: () => 320, // ~10 visible rows
      });

      const snap = await provider.openQuery();
      controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
      expect(controller.logicalCount).toBe(5000);

      // Initial window at the top.
      const first = await controller.seekToRow(0);
      expect(first).not.toBeNull();
      expect(first!.rows[0].optionKey).toBe('r000000');
      expect(first!.rows.length).toBeLessThan(50); // bounded window, not full dataset

      // Deep seek near row 2500 (no predecessor enumeration; answered from projection).
      const deep = await controller.seekToRow(2500);
      expect(deep).not.toBeNull();
      // Overscan 4 → window starts at 2496.
      expect(deep!.rows[0].optionKey).toBe('r002496');

      // End of the list.
      const end = await controller.seekToRow(4999);
      expect(end).not.toBeNull();
      expect(end!.rows.some((r) => r.optionKey === 'r004999')).toBe(true);

      controller.disconnect();
      expect(controller.isDisposed).toBe(true);
      // Post-disconnect reads of the released snapshot are stale.
      await expect(provider.getRows(snap.id, { offset: 0, limit: 1 })).rejects.toBeTruthy();
    } finally {
      await stack.dispose();
    }
  });

  it('selection identity persists across windows (key-based, not index-based)', async () => {
    const stack = makeStack();
    try {
      await installN(stack, 2000);
      const provider = new DataHubSparseProvider({ hub: stack.hub, ref: stack.ref });
      const controller = new SparseViewportController({
        dataSource: provider,
        geometry: new FixedHeightGeometry(32),
        estimatedRowHeight: 32,
        viewportHeight: () => 320,
      });
      const snap = await provider.openQuery({ selectedFirst: new Set(['r000042']) });
      controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
      controller.setSelectedKeys(['r000042']);

      // Selected-first promotes r000042 to ordinal 0 (row 0).
      const top = await controller.seekToRow(0);
      expect(top!.rows[0].optionKey).toBe('r000042');
      expect(controller.selectedRowsInWindow().map((r) => r.optionKey)).toEqual(['r000042']);

      // Scroll far away: r000042 is not in the window, but identity is retained.
      const deep = await controller.seekToRow(1500);
      expect(deep!.rows.some((r) => r.optionKey === 'r000042')).toBe(false);
      expect(controller.isSelected('r000042')).toBe(true);
      controller.disconnect();
    } finally {
      await stack.dispose();
    }
  });
});
