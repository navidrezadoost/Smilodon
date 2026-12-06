/**
 * P03 Step 6 — Shared Search Engine Conformance Suite (both built-in engines).
 *
 * The SAME battery runs against `indexeddb-range` and `worker-scan` (inline). A fake worker factory
 * exercises the worker-backed path of `worker-scan` to prove the worker round-trip is exercised too.
 */
import { describe, it, expect } from 'vitest';
import { indexeddbRangeEngine } from '../src/search/indexeddb-range';
import {
  createWorkerScanEngine,
  createModuleScanWorkerFactory,
  runScanQuery,
  type ScanWorkerFactory,
  type WorkerScanRequest,
} from '../src/search/worker-scan';
import { FA_POLICY } from '../src/normalize';
import { runEngineConformance, makeFixture } from './conformance/engine-conformance';

// 1) indexeddb-range (inline, index-backed prefix)
runEngineConformance('indexeddb-range', indexeddbRangeEngine);

// 2) worker-scan inline (no worker) — scans on the "main thread"
runEngineConformance('worker-scan (inline)', createWorkerScanEngine());

// 3) worker-scan with a fake worker — same engine, worker round-trip path.
const fakeWorkerFactory: ScanWorkerFactory = {
  create() {
    const api = {
      postMessage(msg: unknown) {
        const req = msg as WorkerScanRequest;
        // Simulate async worker: answer on a microtask using the SAME pure scan implementation.
        queueMicrotask(() => {
          const result = runScanQuery(req.payload);
          api.onmessage?.({ data: { id: req.id, ok: true, result } } as MessageEvent);
        });
      },
      onmessage: null as ((ev: MessageEvent) => void) | null,
      terminate() {
        api.onmessage = null;
      },
    };
    return api;
  },
};
runEngineConformance('worker-scan (worker)', createWorkerScanEngine({ workerFactory: fakeWorkerFactory }));

describe('worker-scan capabilities', () => {
  it('advertises worker:false inline and worker:true with a worker factory', () => {
    expect(createWorkerScanEngine().capabilities.worker).toBe(false);
    expect(createWorkerScanEngine({ workerFactory: fakeWorkerFactory }).capabilities.worker).toBe(true);
    expect(createWorkerScanEngine().capabilities.substring).toBe(true);
    expect(indexeddbRangeEngine.capabilities.substring).toBe(false);
  });

  it('worker path produces identical results to the inline scan', async () => {
    const fx = makeFixture(indexeddbRangeEngine);
    const ctx = { identity: fx.identity, reader: fx.reader, policy: FA_POLICY, signal: new AbortController().signal };
    const inline = await createWorkerScanEngine().build(ctx);
    const worker = await createWorkerScanEngine({ workerFactory: fakeWorkerFactory }).build(ctx);
    const a = await inline.query({ query: 'abel c01', match: 'substring', limit: 1000 });
    const b = await worker.query({ query: 'abel c01', match: 'substring', limit: 1000 });
    expect(b.rows.map((r) => r.optionKey)).toEqual(a.rows.map((r) => r.optionKey));
    inline.dispose();
    worker.dispose();
  });

  it('dispose terminates the worker and makes further queries cancelled', async () => {
    let terminated = false;
    const factory: ScanWorkerFactory = {
      create() {
        const api = {
          postMessage() { /* never answers */ },
          onmessage: null as ((ev: MessageEvent) => void) | null,
          terminate() { terminated = true; api.onmessage = null; },
        };
        return api;
      },
    };
    const fx = makeFixture(indexeddbRangeEngine);
    const index = await createWorkerScanEngine({ workerFactory: factory }).build({
      identity: fx.identity, reader: fx.reader, policy: FA_POLICY, signal: new AbortController().signal,
    });
    index.dispose();
    expect(terminated).toBe(true);
    const page = await index.query({ query: 'c', limit: 5 });
    expect(page.cancelled).toBe(true);
    expect(page.rows.length).toBe(0);
  });

  it('createModuleScanWorkerFactory speaks the module-worker `scanQuery` protocol', async () => {
    // A fake Worker that implements the Data Hub worker protocol (type:'scanQuery') by delegating
    // to the SAME pure scan the real worker entry uses — proving the wire adapter round-trips.
    class FakeModuleWorker {
      onmessage: ((ev: MessageEvent) => void) | null = null;
      terminated = false;
      postMessage(msg: unknown) {
        const req = msg as { id: number; type: string; payload: WorkerScanRequest };
        queueMicrotask(() => {
          if (req.type === 'scanQuery') {
            const result = runScanQuery(req.payload.payload);
            this.onmessage?.({ data: { id: req.id, ok: true, result } } as MessageEvent);
          }
        });
      }
      terminate() { this.terminated = true; this.onmessage = null; }
    }

    const factory = createModuleScanWorkerFactory('fake://worker.mjs', FakeModuleWorker as never);
    const fx = makeFixture(indexeddbRangeEngine);
    const ctx = { identity: fx.identity, reader: fx.reader, policy: FA_POLICY, signal: new AbortController().signal };
    const inline = await createWorkerScanEngine().build(ctx);
    const remote = await createWorkerScanEngine({ workerFactory: factory }).build(ctx);
    expect(remote.capabilities.worker).toBe(true);
    const a = await inline.query({ query: 'abel c02', match: 'substring', limit: 1000 });
    const b = await remote.query({ query: 'abel c02', match: 'substring', limit: 1000 });
    expect(b.rows.map((r) => r.optionKey)).toEqual(a.rows.map((r) => r.optionKey));
    inline.dispose();
    remote.dispose();
  });
});
