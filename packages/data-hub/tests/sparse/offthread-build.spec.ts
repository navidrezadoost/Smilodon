import { describe, expect, it } from 'vitest';
import { buildNavProjection, createPhasedBuild, type NavBuildConfig, type SourceRecord } from '../../src/sparse/nav-build';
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

/** Deterministic record fixture. */
function makeRecords(n: number, opts: { groupSize?: number } = {}): SourceRecord[] {
  const out: SourceRecord[] = [];
  for (let i = 0; i < n; i += 1) {
    const value: Record<string, unknown> = { label: `Label ${i}`, n: i };
    if (opts.groupSize) value.region = `grp-${Math.floor(i / opts.groupSize)}`;
    out.push({ key: `opt-${String(i).padStart(6, '0')}`, value });
  }
  return out;
}

function flatCfg(): NavBuildConfig {
  return {
    query: '',
    fingerprint: 'fp-flat',
    revision: 1,
    selectedFirst: new Set(['opt-000007']),
    isDisabled: (r) => (r.value as { n: number }).n % 11 === 0,
  };
}

function groupedCfg(): NavBuildConfig {
  return {
    query: '',
    fingerprint: 'fp-grouped',
    revision: 2,
    selectedFirst: new Set(['opt-000105']),
    groupOf: (r) => String((r.value as { region: string }).region),
    isDisabled: (r) => (r.value as { n: number }).n % 13 === 0,
  };
}

/** Structural equality for a projection (typed arrays compared element-wise). */
function sameProjection(a: NavProjectionData, b: NavProjectionData): boolean {
  return JSON.stringify({
    v: a.v,
    revision: a.revision,
    fingerprint: a.fingerprint,
    totalOptions: a.totalOptions,
    totalRows: a.totalRows,
    eligibleOptions: a.eligibleOptions,
    groupCount: a.groupCount,
    order: [...a.order],
    keysByOrdinal: a.keysByOrdinal,
    eligibility: [...a.eligibility],
    eligibleOrdinals: [...a.eligibleOrdinals],
    visualRowByOrdinal: [...a.visualRowByOrdinal],
    groupHeaderRows: [...a.groupHeaderRows],
    groupKeys: a.groupKeys,
  }) === JSON.stringify({
    v: b.v,
    revision: b.revision,
    fingerprint: b.fingerprint,
    totalOptions: b.totalOptions,
    totalRows: b.totalRows,
    eligibleOptions: b.eligibleOptions,
    groupCount: b.groupCount,
    order: [...b.order],
    keysByOrdinal: b.keysByOrdinal,
    eligibility: [...b.eligibility],
    eligibleOrdinals: [...b.eligibleOrdinals],
    visualRowByOrdinal: [...b.visualRowByOrdinal],
    groupHeaderRows: [...b.groupHeaderRows],
    groupKeys: b.groupKeys,
  });
}

describe('P04-S3 W00 — off-thread navigation build parity', () => {
  it('phased build (many small slices) equals the synchronous single-pass build — flat', () => {
    const records = makeRecords(5000);
    const cfg = flatCfg();
    const sync = buildNavProjection(records, cfg);
    const phases = createPhasedBuild(records, cfg);
    let steps = 0;
    while (!phases.step(97)) { steps += 1; expect(steps).toBeLessThan(1_000_000); }
    expect(sameProjection(phases.result(), sync)).toBe(true);
  });

  it('phased build equals the synchronous build — grouped (headers) with 200 groups', () => {
    const records = makeRecords(5000, { groupSize: 25 }); // 200 groups
    const cfg = groupedCfg();
    const sync = buildNavProjection(records, cfg);
    const phases = createPhasedBuild(records, cfg);
    while (!phases.step(128)) { /* slice */ }
    const built = phases.result();
    expect(sameProjection(built, sync)).toBe(true);
    expect(built.groupCount).toBe(200);
    expect(built.totalRows).toBe(built.totalOptions + 200);
  });

  it('worker request deserializes to an identical projection (same phase machine remotely)', () => {
    const records = makeRecords(2000, { groupSize: 40 });
    const predicates = {
      group: { kind: 'field' as const, path: 'region' },
      disabled: { kind: 'fieldEquals' as const, path: 'disabled', value: true },
      filter: { kind: 'contains' as const, path: 'label', needle: 'label 1' },
    };
    const cfg = deserializeConfig({
      query: '', fingerprint: 'fp-remote', revision: 5, selectedFirst: ['opt-000040'], predicates,
    });
    const local = buildNavProjection(records, cfg);
    const request: SerializableNavBuildRequest = {
      records,
      config: { query: '', fingerprint: 'fp-remote', revision: 5, selectedFirst: ['opt-000040'], predicates },
    };
    const remote = runBuildNavProjectionRequest(request);
    expect(sameProjection(remote, local)).toBe(true);
  });

  it('cooperative main-thread build yields between slices (never one O(N) task)', async () => {
    const records = makeRecords(20_000);
    const cfg = flatCfg();
    const sync = buildNavProjection(records, cfg);
    let yields = 0;
    const out = await buildNavProjectionOffThread(records, cfg, {
      sliceSize: 2000,
      yieldTo: async () => { yields += 1; },
    });
    expect(sameProjection(out, sync)).toBe(true);
    const report = lastBuildReport();
    expect(report.execution).toBe('main-thread-cooperative');
    expect(yields).toBeGreaterThan(1); // more than one slice ⇒ it yielded
    expect(report.mainThreadSlices).toBeGreaterThan(1);
  });

  it('routes to the worker when a factory + serializable predicates are supplied', async () => {
    const records = makeRecords(3000, { groupSize: 30 });
    const predicates = { group: { kind: 'field' as const, path: 'region' }, disabled: { kind: 'none' as const }, filter: { kind: 'none' as const } };
    const cfg = deserializeConfig({ query: '', fingerprint: 'fp-w', revision: 3, selectedFirst: [], predicates });
    const sync = buildNavProjection(records, cfg);

    // Fake worker that runs the real worker request handler off the "main thread".
    const factory: NavBuildWorkerFactory = {
      create(): NavBuildWorker {
        const w: NavBuildWorker = {
          onmessage: null,
          postMessage(msg: unknown) {
            const req = msg as { id: number; type: string; payload: SerializableNavBuildRequest };
            const result = runBuildNavProjectionRequest(req.payload);
            // Async to mimic a worker round-trip.
            queueMicrotask(() => w.onmessage?.({ data: { id: req.id, ok: true, result } } as MessageEvent));
          },
          terminate() { /* no-op */ },
        };
        return w;
      },
    };
    const out = await buildNavProjectionOffThread(records, cfg, { workerFactory: factory, predicates });
    expect(sameProjection(out, sync)).toBe(true);
    expect(lastBuildReport().execution).toBe('worker');
  });

  it('falls back to cooperative build when the worker throws', async () => {
    const records = makeRecords(1000);
    const cfg = flatCfg();
    const sync = buildNavProjection(records, cfg);
    const predicates = { group: { kind: 'none' as const }, disabled: { kind: 'none' as const }, filter: { kind: 'none' as const } };
    const factory: NavBuildWorkerFactory = {
      create(): NavBuildWorker {
        return {
          onmessage: null,
          postMessage() { throw new Error('worker boom'); },
          terminate() { /* no-op */ },
        };
      },
    };
    const out = await buildNavProjectionOffThread(records, cfg, { workerFactory: factory, predicates, yieldTo: async () => {} });
    expect(sameProjection(out, sync)).toBe(true);
    expect(lastBuildReport().execution).toBe('main-thread-cooperative');
  });
});
