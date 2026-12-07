import { describe, expect, it } from 'vitest';
import { DataHubSparseProvider } from '../../src/sparse/data-hub-sparse-provider';
// Import the REAL Core contract by relative source path (test-only; no runtime package dep).
import type { ViewportDataSource as CoreViewportDataSource } from '../../../core/src/sparse/viewport-data-source.js';
import { installN, makeStack } from './helpers';

/**
 * Type-level compatibility: a `DataHubSparseProvider` must be assignable to the REAL Core
 * `ViewportDataSource` interface so the Core `SparseViewportController`/`SparseNavigator` consume
 * it unchanged. The assignment below fails to compile if the shapes drift.
 */
function acceptsCoreContract(p: CoreViewportDataSource): CoreViewportDataSource {
  return p;
}

describe('DataHubSparseProvider ⇐ Core ViewportDataSource (structural compatibility)', () => {
  it('is assignable to the real Core contract and works through it', async () => {
    const stack = makeStack();
    try {
      await installN(stack, 30);
      const provider = new DataHubSparseProvider({ hub: stack.hub, ref: stack.ref });
      // Compile-time: assignable to Core's interface.
      const core: CoreViewportDataSource = acceptsCoreContract(provider);
      const snap = await core.openQuery();
      expect(snap.totalOptions).toBe(30);

      const win = await core.getRows(snap.id, { offset: 5, limit: 3 });
      expect(win.rows.map((r) => r.optionKey)).toEqual(['r000005', 'r000006', 'r000007']);

      const nav = core.navigationIndex!(snap.id);
      expect(await nav.firstSelectable()).toBe(0);
      expect(await nav.lastSelectable()).toBe(29);
      expect(await nav.nextSelectable(0)).toBe(1);
      expect(await nav.previousSelectable(29)).toBe(28);

      core.release(snap.id);
    } finally {
      await stack.dispose();
    }
  });
});
