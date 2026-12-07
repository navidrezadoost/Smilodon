/**
 * P05-R1 — overlay read amplification (post incremental-merge).
 *
 * The CI fixture asserts a *bounded* amplification: producing a page of `limit` live records from a
 * tombstone-heavy head must examine raw rows **once** (no restart-and-double re-scan), so the number
 * of raw rows examined stays close to the number of rows actually suppressed + emitted, not a
 * multiple of `limit` per retry.
 *
 * The large workloads (2k/20k/50k/100k) are an opt-in benchmark (`BENCH=1`) — they are NOT part of
 * the routine unit suite. Run with:
 *   BENCH=1 npx vitest run --config vitest.config.ts tests/sync/merge-amplification.spec.ts
 */
import { describe, it, expect } from 'vitest';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import type { PageScanStats } from '../../src/storage/idb-store';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';

const key = (i: number) => `r${String(i).padStart(6, '0')}`;

async function seedTombstoneHeavy(n: number, survivors: number) {
  const bag = makeStore();
  const installer = new SnapshotInstaller(bag.store, { schemaVersion: 1, maxDeltasPerBase: 8 });
  const res = await installer.install(REF, toChunks(makeRecords(n), 200));
  const del: DeltaOp[] = Array.from({ length: n - survivors }, (_, i) => ({
    op: 'delete',
    key: key(i),
  }));
  const d = await installer.applyDelta(REF, del, { baseRevision: res.datasetRevision });
  return { ...bag, revision: d.datasetRevision };
}

describe('P05-R1 — read amplification (CI fixture)', () => {
  it('examines each raw row at most once per page (no restart-and-double)', async () => {
    // 2000 records, head tombstoned down to 50 survivors. A first page of 100 returns all 50 live
    // records; to prove they are the survivors, the merge must examine ~1950 tombstones + 50 live.
    const N = 2000;
    const survivors = 50;
    const { store, revision } = await seedTombstoneHeavy(N, survivors);

    let stats: PageScanStats | undefined;
    const page = await store.readPage(REF, revision, {
      limit: 100,
      onStats: (s) => {
        stats = s;
      },
    });

    expect(page.records.length).toBe(survivors);
    expect(page.records[0].optionKey).toBe(key(N - survivors));
    expect(page.nextCursor).toBeNull(); // only 50 live records total

    // Invariant: every physical row (base N + overlay tombstones N-survivors) is examined AT MOST
    // once per page. Correctness forces examining the tombstones in this window; what must NOT
    // happen is re-reading them (the old restart-and-double read 5.2× the dataset). Each layer is
    // read in `refill`-sized chunks, so allow a small per-layer tail (< 2 * refill).
    expect(stats).toBeDefined();
    const physicalRows = N + (N - survivors); // base rows + overlay tombstone rows
    const slack = 2 * (100 + 1); // two layers * refill chunk
    expect(stats!.rawRowsExamined).toBeLessThanOrEqual(physicalRows + slack);
    expect(stats!.rawRowsExamined).toBeGreaterThanOrEqual(physicalRows - slack);
    // rowsRead / physicalRows ≈ 1.0 (each row once). The old implementation was ≈ 2.6 of this metric.
    const perPhysicalRow = stats!.rawRowsExamined / physicalRows;
    expect(perPhysicalRow).toBeLessThan(1.1);

    await store.close();
  });

  it('respects a scanBudget and fails explicitly instead of truncating', async () => {
    const { store, revision } = await seedTombstoneHeavy(2000, 50);
    await expect(
      store.readPage(REF, revision, { limit: 100, scanBudget: 100 }),
    ).rejects.toMatchObject({ code: 'SCAN_BUDGET_EXCEEDED' });
    await store.close();
  });
});

const BENCH = process.env.BENCH === '1';
describe.skipIf(!BENCH)('P05-R1 — read amplification benchmark (BENCH=1)', () => {
  for (const N of [2000, 20000, 50000, 100000]) {
    it(`N=${N}: first page of 100 from a ~99% tombstoned head`, async () => {
      const survivors = Math.max(50, Math.floor(N * 0.01));
      const { store, revision } = await seedTombstoneHeavy(N, survivors);
      let stats: PageScanStats | undefined;
      const t0 = performance.now();
      const page = await store.readPage(REF, revision, {
        limit: 100,
        onStats: (s) => {
          stats = s;
        },
      });
      const elapsed = performance.now() - t0;
      // eslint-disable-next-line no-console
      console.log(
        `[BENCH] N=${N} survivors=${survivors} emitted=${page.records.length} ` +
          `rawRowsExamined=${stats!.rawRowsExamined} (${(stats!.rawRowsExamined / N).toFixed(2)}×) ` +
          `readOps=${stats!.readOps} bufferedMax=${stats!.bufferedMax} elapsed=${elapsed.toFixed(0)}ms`,
      );
      expect(page.records.length).toBe(Math.min(100, survivors));
      // Each physical row (base + tombstones) examined at most once this page.
      const physicalRows = N + (N - survivors);
      expect(stats!.rawRowsExamined).toBeLessThanOrEqual(physicalRows + 2 * 101);
      await store.close();
    }, 600000);
  }
});
