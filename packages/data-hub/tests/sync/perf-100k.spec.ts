/**
 * P05-R1 Task 4 — end-to-end 100k workload latency profile.
 *
 * Reports **p50 / p95 / max** latency per realistic operation (NOT the single-shot ~5.4s cold
 * "first-page stress" number, which measures one cold IndexedDB query and is reported separately).
 * Each operation is exercised over many repetitions so the percentiles are meaningful; a single
 * warm-up iteration precedes measurement so the first-touch cost does not skew the distribution.
 *
 * Workloads at N = 100,000 records (reads + delta):
 *   - firstPage      : first 100 records of the active revision (cold-ish, once warmed);
 *   - pageDeep       : a 100-record page deep in the dataset (cursor pagination / virtualized list);
 *   - fullScan       : iterate every record via `streamOrdered` (nav projection / export);
 *   - pointLookup    : resolve a 50-key selection by primary key (selection hydration);
 *   - prefixSearch   : a 100-record prefix-filtered page (search first page);
 *   - deltaApply     : apply a small overlay delta (O(change)); heavy tail = amortized flatten.
 *
 * Compaction + GC are measured at TAIL_N = 20,000 (a standalone 100k flatten/reclaim through
 * fake-indexeddb is minutes each); the 100k compaction path is still exercised inline by the
 * deltaApply auto-flatten tail.
 *   - flatten        : compact an overlay into a fresh base;
 *   - reclaim        : reclaim a retired revision in bounded batches (GC).
 *
 * Opt-in benchmark (BENCH=1), like merge-amplification.spec.ts — NOT part of the routine suite.
 *   BENCH=1 npx vitest run --config vitest.config.ts tests/sync/perf-100k.spec.ts
 *
 * Output is a machine-parseable `[PERF100K] {json}` line per operation plus a summary table.
 */
import { describe, it } from 'vitest';
import { SnapshotInstaller, type DeltaOp } from '../../src/storage/installer';
import { makeStore, toChunks, makeRecords, REF } from '../helpers';

const BENCH = process.env.BENCH === '1';
const N = 100_000;
const key = (i: number) => `r${String(i).padStart(6, '0')}`;

interface Timing {
  readonly op: string;
  readonly samples: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  readonly mean: number;
  readonly extra?: Record<string, number>;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

async function timeOp(
  op: string,
  rep: number,
  warmup: number,
  fn: (i: number) => Promise<Record<string, number> | void>,
): Promise<Timing> {
  for (let i = 0; i < warmup; i++) await fn(i);
  const samples: number[] = [];
  let lastExtra: Record<string, number> | undefined;
  for (let i = 0; i < rep; i++) {
    const t0 = performance.now();
    const r = await fn(i);
    samples.push(performance.now() - t0);
    if (r) lastExtra = r;
  }
  samples.sort((a, b) => a - b);
  const sum = samples.reduce((a, b) => a + b, 0);
  const timing: Timing = {
    op,
    samples: samples.length,
    p50: +percentile(samples, 50).toFixed(2),
    p95: +percentile(samples, 95).toFixed(2),
    max: +samples[samples.length - 1].toFixed(2),
    mean: +(sum / samples.length).toFixed(2),
    ...(lastExtra ? { extra: lastExtra } : {}),
  };
  // eslint-disable-next-line no-console
  console.log(`[PERF100K] ${JSON.stringify(timing)}`);
  return timing;
}

async function seedFull(installer: SnapshotInstaller, n: number) {
  return installer.install(REF, toChunks(makeRecords(n), 5000));
}

describe.skipIf(!BENCH)(`P05-R1 Task 4 — 100k end-to-end workload latency (N=${N})`, () => {
  it('profiles p50/p95/max for the realistic workloads', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1, maxDeltasPerBase: 8 });

    const tInstall = performance.now();
    const base = await seedFull(installer, N);
    const installMs = performance.now() - tInstall;
    // eslint-disable-next-line no-console
    console.log(`[PERF100K] install N=${N} cold once: ${installMs.toFixed(0)}ms`);

    const timings: Timing[] = [];

    // Apply a modest overlay so reads exercise the merge path (not just a full base).
    const overlayOps: DeltaOp[] = Array.from({ length: 5000 }, (_, i) =>
      i % 2 === 0
        ? { op: 'delete' as const, key: key(i) }
        : { op: 'upsert' as const, key: key(i), value: { label: `edited ${i}`, n: i } },
    );
    const d1 = await installer.applyDelta(REF, overlayOps, { baseRevision: base.datasetRevision });
    const rev = d1.datasetRevision;

    // firstPage: first 100 records of the active (overlay) revision.
    timings.push(
      await timeOp('firstPage', 30, 3, async () => {
        const page = await store.readPage(REF, rev, { limit: 100 });
        return { emitted: page.records.length };
      }),
    );

    // pageDeep: a page far into the dataset via cursor.
    const deepAfter = key(Math.floor(N * 0.75));
    timings.push(
      await timeOp('pageDeep', 30, 3, async () => {
        await store.readPage(REF, rev, { limit: 100, afterKey: deepAfter });
      }),
    );

    // fullScan: iterate every record (report records visited in extra). 2 reps suffice for a
    // stable p50/p95 on a 100k scan (each rep is O(N) through the merge — dominated by fake-IDB).
    timings.push(
      await timeOp('fullScan', 2, 1, async () => {
        let n = 0;
        for await (const _r of store.streamOrdered(REF, rev, 5000)) {
          n += 1;
          void _r;
        }
        return { records: n };
      }),
    );

    // pointLookup: resolve a 50-key random-ish selection.
    const sel = Array.from({ length: 50 }, (_, i) => key((i * 1777 + 13) % N));
    timings.push(
      await timeOp('pointLookup50', 50, 5, async () => {
        await store.resolveByKeys(REF, rev, sel);
      }),
    );

    // prefixSearch: a 100-record prefix-filtered first page ("r0001" prefix).
    timings.push(
      await timeOp('prefixSearch', 30, 3, async () => {
        await store.readPage(REF, rev, { limit: 100, prefix: 'r0001' });
      }),
    );

    // deltaApply: small overlay on top of the current active revision. NOTE: once every 8 deltas
    // the ADR-015 auto-flatten fires inside applyDelta, so the distribution has a heavy tail
    // (p50 = cheap O(change) apply; p95/max = an amortized full-base flatten). This is captured
    // honestly by p50/p95/max rather than averaged away. 10 reps ≈ crosses the flatten boundary.
    let cursor = rev;
    timings.push(
      await timeOp('deltaApply1k', 10, 2, async () => {
        const ops: DeltaOp[] = Array.from({ length: 1000 }, (_, i) =>
          i % 3 === 0
            ? { op: 'delete' as const, key: key((i * 7) % N) }
            : { op: 'upsert' as const, key: key((i * 7 + 1) % N), value: { label: `d ${i}`, n: i } },
        );
        const r = await installer.applyDelta(REF, ops, { baseRevision: cursor });
        cursor = r.datasetRevision;
      }),
    );

    // ---- Compaction + GC tail (measured at a representative but wall-clock-bounded TAIL_N) ----
    // A standalone 100k flatten/reclaim through fake-indexeddb takes minutes each (batch scans over
    // 100k rows); the same work is exercised at 100k *inline* by the deltaApply auto-flatten (the
    // p95 spike below) and conceptually identical at smaller N. We measure the *per-row/per-batch*
    // latency shape at TAIL_N = 20k so the distribution is honest and the run is bounded.
    const TAIL_N = 20_000;
    {
      const { store: tailStore } = makeStore();
      const tail = new SnapshotInstaller(tailStore, { schemaVersion: 1, maxDeltasPerBase: 8 });
      const tailKey = (i: number) => key(i);
      // A full base + a delete/upsert overlay so flatten has a chain to compact.
      const tb = await seedFull(tail, TAIL_N);
      const overlay: DeltaOp[] = Array.from({ length: Math.floor(TAIL_N / 4) }, (_, i) =>
        i % 2 === 0
          ? { op: 'delete' as const, key: tailKey(i) }
          : { op: 'upsert' as const, key: tailKey(i), value: { label: `t ${i}`, n: i } },
      );
      const tOverlay = await tail.applyDelta(REF, overlay, { baseRevision: tb.datasetRevision });

      // flatten an overlay chain into a fresh base.
      let flatRev = tOverlay.datasetRevision;
      timings.push(
        await timeOp('flatten20k', 3, 0, async () => {
          const f = await tail.flatten(REF, flatRev, { pageSize: 5000 });
          flatRev = f.datasetRevision;
        }),
      );

      // reclaim: retire a full base then reclaim it in bounded batches.
      const before = await tail.install(REF, toChunks(makeRecords(TAIL_N), 5000));
      await tail.install(REF, toChunks(makeRecords(TAIL_N), 5000)); // retires `before`
      await new Promise((res) => setTimeout(res, 2));
      timings.push(
        await timeOp('reclaim20k', 1, 0, async () => {
          const res = await tail.reclaimRetired(REF, { retentionMs: 0, batchSize: 1024 });
          void before;
          return { reclaimed: res.reclaimedRevisions.length, deletedRows: res.deletedRecordRows };
        }),
      );
      await tailStore.close();
    }

    // Summary table.
    // eslint-disable-next-line no-console
    console.log('\n[PERF100K SUMMARY] op | n | p50ms | p95ms | maxms | meanms');
    for (const t of timings) {
      // eslint-disable-next-line no-console
      console.log(
        `[PERF100K SUMMARY] ${t.op} | ${t.samples} | ${t.p50} | ${t.p95} | ${t.max} | ${t.mean}` +
          (t.extra ? ` | ${JSON.stringify(t.extra)}` : ''),
      );
    }
    await store.close();
  }, 1_800_000);
});
