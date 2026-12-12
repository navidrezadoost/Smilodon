/**
 * SM-200-SPARSE-PROJECTION-01 §9/§8 — Build-path ROUTING compatibility at large scale.
 *
 * IMPORTANT (do not over-claim): the "worker" in the worker-backed test below is a FAKE worker. It
 * runs {@link runBuildNavProjectionRequest} ON THE MAIN THREAD and replies via `queueMicrotask`.
 * These tests therefore prove routing / request-handler compatibility and that a large dataset does
 * not collapse into a single O(N) step — they do NOT prove off-thread execution. REAL off-thread
 * execution at 250k is proven separately in `sm200-native-worker.spec.ts` (a genuine
 * `node:worker_threads` worker on a different OS thread).
 *
 * Both worker-routing and cooperative-slicing share `BuildPhases`, so the same bounded-ordering fix
 * applies; this spec confirms the routing does not silently collapse a worker request into a
 * synchronous build and that cooperative slicing yields without changing output.
 *
 * These are FAST: no IndexedDB is installed; only the in-memory projection pipeline runs.
 */
import { describe, expect, it } from 'vitest';
import { buildNavProjection, type NavBuildConfig, type SourceRecord } from '../../src/sparse/nav-build';
import {
  buildNavProjectionOffThread,
  deserializeConfig,
  lastBuildReport,
  runBuildNavProjectionRequest,
  type NavBuildWorker,
  type NavBuildWorkerFactory,
  type SerializableNavBuildRequest,
} from '../../src/sparse/offthread-build';
import type { NavProjectionData } from '../../src/sparse/nav-projection';

const BIG = 130_000;

function recs(n: number): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    const pad = String(i).padStart(7, '0');
    out.push({ key: `k${pad}`, value: { label: `Label ${i}`, n: i, region: `g${i % 5}` } });
  }
  return out;
}

function sameKeys(a: NavProjectionData, b: NavProjectionData): boolean {
  return (
    a.totalOptions === b.totalOptions &&
    a.totalRows === b.totalRows &&
    a.eligibleOptions === b.eligibleOptions &&
    a.groupCount === b.groupCount &&
    a.keysByOrdinal.length === b.keysByOrdinal.length &&
    a.keysByOrdinal.every((k, i) => k === b.keysByOrdinal[i])
  );
}

const predicates = {
  group: { kind: 'field' as const, path: 'region' },
  disabled: { kind: 'fieldEquals' as const, path: 'n', value: -1 },
  filter: { kind: 'none' as const },
};

/** A fake worker that runs the REAL worker request handler and replies asynchronously. */
function liveWorkerFactory(onPost: () => void): NavBuildWorkerFactory {
  return {
    create(): NavBuildWorker {
      const w: NavBuildWorker = {
        onmessage: null,
        postMessage(msg: unknown) {
          onPost();
          const req = msg as { id: number; type: string; payload: SerializableNavBuildRequest };
          const result = runBuildNavProjectionRequest(req.payload);
          queueMicrotask(() => w.onmessage?.({ data: { id: req.id, ok: true, result } } as MessageEvent));
        },
        terminate() {
          /* no-op */
        },
      };
      return w;
    },
  };
}

describe('SM-200 — worker-backed build at 130k', () => {
  const records = recs(BIG);
  const cfg = deserializeConfig({
    query: '',
    fingerprint: 'fp-worker',
    revision: 4,
    selectedFirst: ['k0000003', 'k0129999'],
    predicates,
  });

  it('routes the full build through the worker request handler (no silent synchronous fallback) and matches sync', async () => {
    let posted = 0;
    const factory = liveWorkerFactory(() => { posted += 1; });
    const sync = buildNavProjection(records, cfg);

    const out = await buildNavProjectionOffThread(records, cfg, { workerFactory: factory, predicates });

    expect(posted).toBe(1); // exactly one worker request — it really ran in the worker
    expect(lastBuildReport().execution).toBe('worker'); // NOT main-thread
    expect(lastBuildReport().mainThreadSlices).toBe(0);
    expect(sameKeys(out, sync)).toBe(true);
    expect(out.totalOptions).toBe(BIG);
    // Grouping is by `region` in arrival (key) order, so headers count = number of region runs.
    expect(out.groupCount).toBe(sync.groupCount);
    expect(out.totalRows).toBe(BIG + out.groupCount);
  });
});

describe('SM-200 — cooperative main-thread build at 130k', () => {
  const records = recs(BIG);
  const cfg: NavBuildConfig = { query: '', fingerprint: 'fp-coop', revision: 4, groupOf: (r) => String((r.value as { region: string }).region) };

  it('yields across many bounded slices and matches the synchronous build', async () => {
    const sync = buildNavProjection(records, cfg);
    let yields = 0;
    const out = await buildNavProjectionOffThread(records, cfg, {
      sliceSize: 8192,
      yieldTo: async () => {
        yields += 1;
      },
    });
    expect(lastBuildReport().execution).toBe('main-thread-cooperative');
    expect(yields).toBeGreaterThan(10); // bounded slices => multiple yields, never one O(N) task
    expect(lastBuildReport().mainThreadSlices).toBeGreaterThan(10);
    expect(sameKeys(out, sync)).toBe(true);
  });
});
