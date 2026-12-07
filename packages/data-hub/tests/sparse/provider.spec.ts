import { describe, expect, it } from 'vitest';
import { DataHubSparseProvider } from '../../src/sparse/data-hub-sparse-provider';
import type { QuerySnapshotId } from '../../src/sparse/spi';
import { StaleSnapshotError } from '../../src/sparse/spi';
import { AccessDeniedError } from '../../src/errors';
import { install, installN, makeStack, type Stack } from './helpers';

async function withStack<T>(fn: (stack: Stack) => Promise<T>): Promise<T> {
  const stack = makeStack();
  try {
    return await fn(stack);
  } finally {
    await stack.dispose();
  }
}

function provider(stack: Stack, cfg = {}): DataHubSparseProvider {
  return new DataHubSparseProvider({ hub: stack.hub, ref: stack.ref, config: cfg });
}

describe('DataHubSparseProvider — counts + windows (flat)', () => {
  it('openQuery returns exact counts; getRows returns the requested window', async () => {
    await withStack(async (stack) => {
      const rev = await installN(stack, 100);
      const p = provider(stack);
      const snap = await p.openQuery();
      expect(snap.revision).toBe(rev);
      expect(snap.totalOptions).toBe(100);
      expect(snap.totalRows).toBe(100);

      const win = await p.getRows(snap.id, { offset: 10, limit: 5 });
      expect(win.rows.map((r) => r.optionKey)).toEqual([
        'r000010',
        'r000011',
        'r000012',
        'r000013',
        'r000014',
      ]);
      expect(win.rows.map((r) => r.optionIndex)).toEqual([10, 11, 12, 13, 14]);
      expect(win.rows.every((r) => r.kind === 'option')).toBe(true);
    });
  });

  it('clamps an over-the-end window to an empty tail', async () => {
    await withStack(async (stack) => {
      await installN(stack, 10);
      const p = provider(stack);
      const snap = await p.openQuery();
      const win = await p.getRows(snap.id, { offset: 8, limit: 100 });
      expect(win.range.offset).toBe(8);
      expect(win.range.limit).toBe(2);
      expect(win.rows.length).toBe(2);
    });
  });

  it('rejects an invalid range', async () => {
    await withStack(async (stack) => {
      await installN(stack, 10);
      const p = provider(stack);
      const snap = await p.openQuery();
      await expect(p.getRows(snap.id, { offset: -1, limit: 5 })).rejects.toBeInstanceOf(
        Error,
      );
      await expect(p.getRows(snap.id, { offset: 0, limit: 0 })).rejects.toBeInstanceOf(Error);
    });
  });

  it('locateOption resolves key → ordinal + row', async () => {
    await withStack(async (stack) => {
      await installN(stack, 50);
      const p = provider(stack);
      const snap = await p.openQuery();
      const loc = await p.locateOption(snap.id, 'r000042');
      expect(loc).toEqual({ optionIndex: 42, rowIndex: 42 });
      const missing = await p.locateOption(snap.id, 'nope');
      expect(missing).toEqual({ optionIndex: null, rowIndex: null });
    });
  });
});

describe('DataHubSparseProvider — grouped + disabled', () => {
  function groupedConfig() {
    return {
      groupOf: (r: { key: string }) => (Number(r.key.slice(1)) < 50 ? 'g0' : 'g1'),
      grouping: 'bucket',
      isDisabled: (r: { key: string; value: unknown }) => (r.value as { n: number }).n === 50,
    };
  }

  it('getRows interleaves group headers and marks disabled options', async () => {
    await withStack(async (stack) => {
      await installN(stack, 100);
      const p = provider(stack, groupedConfig());
      const snap = await p.openQuery();
      // 100 options + 2 headers.
      expect(snap.totalOptions).toBe(100);
      expect(snap.totalRows).toBe(102);

      // Layout: row0=H(g0); rows1..50=ordinals0..49; row51=H(g1); rows52..101=ordinals50..99.
      // Window offset 49 → rows 49,50,51,52 = r000048, r000049, H(g1), r000050(disabled).
      const win = await p.getRows(snap.id, { offset: 49, limit: 4 });
      expect(win.rows.map((r) => r.kind)).toEqual([
        'option',
        'option',
        'group-header',
        'option',
      ]);
      expect(win.rows[0].optionKey).toBe('r000048');
      expect(win.rows[1].optionKey).toBe('r000049');
      expect(win.rows[2].groupKey).toBe('g1');
      expect(win.rows[2].optionKey).toBeNull();
      expect(win.rows[3].optionKey).toBe('r000050');
      expect(win.rows[3].disabled).toBe(true);
    });
  });

  it('navigationIndex skips disabled + headers via the P04-S1 adapter', async () => {
    await withStack(async (stack) => {
      await installN(stack, 100);
      const p = provider(stack, groupedConfig());
      const snap = await p.openQuery();
      const nav = p.navigationIndex(snap.id)!;
      // First eligible is r000000 at row 1 (header g0 at row 0).
      expect(await nav.firstSelectable()).toBe(1);
      // Last eligible is r000099 at row 101.
      expect(await nav.lastSelectable()).toBe(101);
      // Next after ordinal 49 (r000049) skips disabled r000050 (ordinal50,row52) → r000051 @row53.
      expect(await nav.nextSelectable(49)).toBe(53);
      // Previous before ordinal 51 (r000051) skips disabled r000050 → r000049 @row50.
      expect(await nav.previousSelectable(51)).toBe(50);
    });
  });
});

describe('DataHubSparseProvider — revision consistency (stale)', () => {
  it('reads against a superseded snapshot reject with StaleSnapshotError', async () => {
    await withStack(async (stack) => {
      await installN(stack, 20);
      const p = provider(stack);
      const snap = await p.openQuery();
      expect((await p.getRows(snap.id, { offset: 0, limit: 3 })).rows.length).toBe(3);
      // Publish a new revision.
      await installN(stack, 25);
      await expect(p.getRows(snap.id, { offset: 0, limit: 3 })).rejects.toBeInstanceOf(
        StaleSnapshotError,
      );
      await expect(p.getCounts(snap.id)).rejects.toBeInstanceOf(StaleSnapshotError);
      // A fresh snapshot observes the new revision.
      const snap2 = await p.openQuery();
      expect(snap2.totalOptions).toBe(25);
    });
  });
});

describe('DataHubSparseProvider — access gate', () => {
  it('revocation fails closed with AccessDeniedError', async () => {
    await withStack(async (stack) => {
      await installN(stack, 10);
      const p = provider(stack);
      const snap = await p.openQuery();
      stack.gate.revoke();
      await expect(p.getRows(snap.id, { offset: 0, limit: 3 })).rejects.toBeInstanceOf(
        AccessDeniedError,
      );
      await expect(p.openQuery()).rejects.toBeInstanceOf(AccessDeniedError);
    });
  });
});

describe('DataHubSparseProvider — release + navigate', () => {
  it('release makes subsequent reads stale', async () => {
    await withStack(async (stack) => {
      await installN(stack, 10);
      const p = provider(stack);
      const snap = await p.openQuery();
      p.release(snap.id);
      await expect(p.getRows(snap.id, { offset: 0, limit: 3 })).rejects.toBeInstanceOf(
        StaleSnapshotError,
      );
    });
  });

  it('navigates the full eligible ladder without enumerating unmounted rows', async () => {
    await withStack(async (stack) => {
      await installN(stack, 1000);
      const p = provider(stack);
      const snap = await p.openQuery();
      const nav = p.navigationIndex(snap.id)!;
      let row = (await nav.firstSelectable()) as number;
      expect(row).toBe(0);
      let count = 1;
      for (;;) {
        const next = await nav.nextSelectable(count - 1);
        if (next === null) break;
        row = next;
        count += 1;
      }
      expect(count).toBe(1000);
      expect(row).toBe(999);
    });
  });
});

describe('DataHubSparseProvider — projection persistence + reuse', () => {
  it('a second open with the same fingerprint reuses the persisted projection', async () => {
    await withStack(async (stack) => {
      await installN(stack, 100);
      const p1 = provider(stack);
      const snap1 = await p1.openQuery();
      // Trigger a build (persists the projection).
      await p1.getRows(snap1.id, { offset: 0, limit: 1 });

      // A fresh provider (new "tab") loads the persisted projection rather than rebuilding.
      const p2 = provider(stack);
      const snap2 = await p2.openQuery();
      const win = await p2.getRows(snap2.id, { offset: 90, limit: 2 });
      expect(win.rows.map((r) => r.optionKey)).toEqual(['r000090', 'r000091']);
    });
  });

  it('explicit non-active revision is rejected', async () => {
    await withStack(async (stack) => {
      const rev = await installN(stack, 5);
      const p = provider(stack);
      await expect(p.openQuery({ revision: rev + 999 })).rejects.toBeInstanceOf(
        StaleSnapshotError,
      );
    });
  });
});

describe('DataHubSparseProvider — structural compatibility with Core contract', () => {
  it('is assignable to a ViewportDataSource-shaped value', async () => {
    await withStack(async (stack) => {
      await installN(stack, 5);
      // Type-level: the provider satisfies the mirrored ViewportDataSource interface. This is a
      // compile-time assertion (assignment) plus a runtime smoke check.
      const p: import('../../src/sparse/spi').ViewportDataSource = provider(stack);
      const snap = await p.openQuery();
      expect(snap.totalOptions).toBe(5);
      p.release(snap.id as QuerySnapshotId);
    });
  });
});
