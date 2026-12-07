/**
 * P02-W05 — transport primitives + module worker bridge.
 *
 * Exercises, with deterministic hand-rolled controls (no timers, no real network/Worker):
 *  - BoundedQueue: capacity, push backpressure, close-drain, cancel;
 *  - ByteBudget: acquire/release, backpressure at capacity, abort, oversize rejection;
 *  - StreamDownloader: bounded in-flight bytes, ordering, cancellation, error propagation,
 *    and end-to-end integration into SnapshotInstaller.install();
 *  - WorkerBridge: request/response id correlation, error -> WorkerError, cancel, terminate,
 *    and absence of a Worker constructor.
 */

import { describe, it, expect } from 'vitest';
import { BoundedQueue } from '../src/transport/bounded-queue';
import { ByteBudget } from '../src/transport/transport';
import { StreamDownloader, createHttpChunkSource } from '../src/transport/stream-downloader';
import { WorkerBridge, type WorkerLike } from '../src/transport/worker-bridge';
import type { ChunkSource, HostTransport, TransportResponse } from '../src/transport/transport';
import type { WorkerRequest, WorkerResponse } from '../src/transport/protocol';
import {
  BackpressureError,
  TransportAbortedError,
  TransportError,
  WorkerError,
} from '../src/errors';
import type { SnapshotChunk } from '../src/types';
import { SnapshotInstaller } from '../src/storage/installer';
import { makeStore, makeRecords, toChunks, REF } from './helpers';

// -- helpers ------------------------------------------------------------------

/** Resolve on the next macrotask so pending microtasks (waiter registrations) settle. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

/** A pull-based ChunkSource over a fixed set of chunks with an optional failure index. */
function sourceFrom(
  chunks: SnapshotChunk[],
  opts: { failAt?: number; onNext?: (i: number) => void } = {},
): ChunkSource {
  let i = 0;
  return {
    async next(signal?: AbortSignal): Promise<SnapshotChunk | null> {
      if (signal?.aborted) throw new TransportAbortedError();
      opts.onNext?.(i);
      if (opts.failAt !== undefined && i === opts.failAt) {
        throw new TransportError(`injected transport failure at ${i}`);
      }
      if (i >= chunks.length) return null;
      return chunks[i++];
    },
  };
}

function chunkRecs(n: number, per = 50): SnapshotChunk[] {
  return toChunks(makeRecords(n), per);
}

// -- BoundedQueue -------------------------------------------------------------

describe('W05 — BoundedQueue backpressure', () => {
  it('exposes capacity and drains after close', async () => {
    const q = new BoundedQueue<number>(2);
    await q.push(1);
    await q.push(2);
    expect(q.size).toBe(2);
    expect(q.isFull).toBe(true);
    q.close();
    expect(q.isClosed).toBe(true);
    expect(await q.shift()).toBe(1);
    expect(await q.shift()).toBe(2);
    expect(await q.shift()).toBeNull();
  });

  it('push blocks (backpressure) when full and resumes when a consumer shifts', async () => {
    const q = new BoundedQueue<number>(1);
    await q.push(1);
    let pushed = false;
    const pending = q.push(2).then(() => {
      pushed = true;
    });
    await settle();
    expect(pushed).toBe(false); // blocked at capacity
    expect(await q.shift()).toBe(1); // frees a slot
    await pending;
    expect(pushed).toBe(true);
    expect(q.size).toBe(1);
    expect(await q.shift()).toBe(2);
  });

  it('rejects a push to a closed queue', async () => {
    const q = new BoundedQueue<number>(1);
    q.close();
    await expect(q.push(1)).rejects.toBeInstanceOf(BackpressureError);
  });

  it('cancel rejects a blocked push and pending shifts with the abort error', async () => {
    const q = new BoundedQueue<number>(1);
    await q.push(1);
    const blockedPush = q.push(2);
    const blockedShiftQ = new BoundedQueue<number>(1);
    const blockedShift = blockedShiftQ.shift();

    q.cancel();
    await expect(blockedPush).rejects.toBeInstanceOf(TransportAbortedError);
    blockedShiftQ.cancel();
    await expect(blockedShift).rejects.toBeInstanceOf(TransportAbortedError);
    // Future operations also fail.
    await expect(q.push(3)).rejects.toBeInstanceOf(TransportAbortedError);
  });

  it('rejects a non-positive capacity', () => {
    expect(() => new BoundedQueue(0)).toThrow();
  });
});

// -- ByteBudget ---------------------------------------------------------------

describe('W05 — ByteBudget in-flight bound', () => {
  it('acquire/release tracks usage and available', async () => {
    const b = new ByteBudget(100);
    await b.acquire(40);
    expect(b.used).toBe(40);
    expect(b.available).toBe(60);
    b.release(40);
    expect(b.used).toBe(0);
  });

  it('rejects a chunk larger than the whole budget', async () => {
    const b = new ByteBudget(10);
    await expect(b.acquire(11)).rejects.toBeInstanceOf(TransportError);
  });

  it('blocks acquisition at capacity until a release (backpressure)', async () => {
    const b = new ByteBudget(100);
    await b.acquire(80);
    let acquired = false;
    const pending = b.acquire(50).then(() => {
      acquired = true;
    });
    await settle();
    expect(acquired).toBe(false); // 80 + 50 > 100
    b.release(80);
    await pending;
    expect(acquired).toBe(true);
    expect(b.used).toBe(50);
  });

  it('an abort signal rejects a blocked acquisition', async () => {
    const b = new ByteBudget(10);
    await b.acquire(10);
    const ac = new AbortController();
    const pending = b.acquire(5, ac.signal);
    await settle();
    ac.abort();
    await expect(pending).rejects.toBeInstanceOf(TransportAbortedError);
  });
});

// -- StreamDownloader ---------------------------------------------------------

describe('W05 — StreamDownloader', () => {
  it('yields all chunks in order with bounded in-flight bytes', async () => {
    const chunks = chunkRecs(500, 50); // 10 chunks
    const sizeOf = () => 10; // fixed 10 bytes per chunk
    const dl = new StreamDownloader(sourceFrom(chunks), {
      maxQueuedChunks: 3,
      maxInFlightBytes: 25, // at most 2 chunks in flight
      sizeOf,
    });
    // Instrument the byte budget by observing available never going unbounded: we can only
    // assert correctness of ordering + count here; the budget bound is enforced internally.
    const seen: number[] = [];
    for await (const c of dl.download()) seen.push(c.index);
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('never buffers more than the byte budget concurrently', async () => {
    // Track in-flight by counting next() calls vs consumption using a slow consumer.
    const chunks = chunkRecs(1000, 10); // 100 chunks
    const per = 10;
    let produced = 0;
    const src: ChunkSource = {
      async next() {
        if (produced >= chunks.length) return null;
        produced += 1;
        return chunks[produced - 1];
      },
    };
    // Budget 50 bytes, 10 bytes/chunk => at most 5 chunks in flight (queued + unconsumed).
    const dl = new StreamDownloader(src, {
      maxQueuedChunks: 1000,
      maxInFlightBytes: per * 5,
      sizeOf: () => per,
    });
    let maxLead = 0;
    let consumed = 0;
    for await (const _c of dl.download()) {
      consumed += 1;
      maxLead = Math.max(maxLead, produced - consumed);
      await Promise.resolve(); // let producer run
    }
    expect(consumed).toBe(chunks.length);
    // The byte budget bounds chunks-in-flight to 5; queue is intentionally oversized.
    expect(maxLead).toBeLessThanOrEqual(5);
  });

  it('propagates a transport error to the consumer', async () => {
    const chunks = chunkRecs(300, 50); // 6 chunks
    const dl = new StreamDownloader(sourceFrom(chunks, { failAt: 3 }), {
      maxQueuedChunks: 4,
      maxInFlightBytes: 10_000,
      sizeOf: () => 1,
    });
    const seen: number[] = [];
    await expect(
      (async () => {
        for await (const c of dl.download()) seen.push(c.index);
      })(),
    ).rejects.toBeInstanceOf(TransportError);
    expect(seen).toEqual([0, 1, 2]); // stops at the failure
  });

  it('cancellation aborts an in-progress download', async () => {
    const chunks = chunkRecs(1000, 10);
    const ac = new AbortController();
    const dl = new StreamDownloader(sourceFrom(chunks), {
      maxQueuedChunks: 2,
      maxInFlightBytes: 100,
      sizeOf: () => 1,
    });
    const seen: number[] = [];
    await expect(
      (async () => {
        for await (const c of dl.download(ac.signal)) {
          seen.push(c.index);
          if (seen.length === 3) ac.abort();
        }
      })(),
    ).rejects.toBeInstanceOf(TransportAbortedError);
    expect(seen.length).toBe(3);
  });

  it('integrates end-to-end into SnapshotInstaller.install (streamed install commits)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const chunks = chunkRecs(275, 50); // 6 chunks
    const dl = new StreamDownloader(sourceFrom(chunks), {
      maxQueuedChunks: 2,
      maxInFlightBytes: 64,
      sizeOf: () => 16,
    });
    const res = await installer.install(REF, dl.download());
    expect(res.integrityMetadata.recordCount).toBe(275);
    expect(res.integrityMetadata.chunkCount).toBe(6);
    expect(await installer.getActive(REF)).not.toBeNull();
    expect(await store.countRecords(REF, res.datasetRevision)).toBe(275);
    await store.close();
  });

  it('a mid-stream transport failure aborts publication (nothing visible)', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const chunks = chunkRecs(300, 50);
    const dl = new StreamDownloader(sourceFrom(chunks, { failAt: 2 }), {
      maxQueuedChunks: 2,
      maxInFlightBytes: 128,
      sizeOf: () => 8,
    });
    await expect(installer.install(REF, dl.download())).rejects.toBeTruthy();
    expect(await installer.getActive(REF)).toBeNull();
    await store.close();
  });
});

// -- createHttpChunkSource ----------------------------------------------------

describe('W05 — HTTP chunk source via host transport', () => {
  function hostReturning(
    gen: (i: number) => TransportResponse,
  ): HostTransport & { calls: number[] } {
    const calls: number[] = [];
    return {
      calls,
      async request(req) {
        const i = Number(new URL(req.url).searchParams.get('chunk'));
        calls.push(i);
        return gen(i);
      },
    };
  }

  it('pulls chunks until totalChunks, then returns null', async () => {
    const host = hostReturning((i) => ({
      ok: true,
      status: 200,
      body: { index: i, records: [{ key: `k${i}`, value: i }] },
    }));
    const src = createHttpChunkSource({ baseUrl: 'https://h/snap', totalChunks: 3, host });
    const got: SnapshotChunk[] = [];
    for (let c = await src.next(); c; c = await src.next()) got.push(c);
    expect(got.map((c) => c.index)).toEqual([0, 1, 2]);
    expect(host.calls).toEqual([0, 1, 2]);
  });

  it('throws TransportError on a non-ok response and on a malformed body', async () => {
    const bad = createHttpChunkSource({
      baseUrl: 'https://h/snap',
      totalChunks: 1,
      host: hostReturning(() => ({ ok: false, status: 503 })),
    });
    await expect(bad.next()).rejects.toBeInstanceOf(TransportError);

    const malformed = createHttpChunkSource({
      baseUrl: 'https://h/snap',
      totalChunks: 1,
      host: hostReturning(() => ({ ok: true, status: 200, body: { nope: true } })),
    });
    await expect(malformed.next()).rejects.toBeInstanceOf(TransportError);
  });
});

// -- WorkerBridge (fake Worker) ----------------------------------------------

/**
 * The exact message shape the bridge posts: a {@link WorkerRequest} plus the idempotent DB
 * `init` block (see `WorkerBridge.call`). Typing the fake's received log this way keeps the
 * `init` assertion below type-correct without changing any runtime behavior.
 */
type PostedRequest = WorkerRequest & {
  readonly init: { databaseName: string; schemaVersion: number };
};

/**
 * A fake Worker that routes posted messages to a handler and posts responses back
 * asynchronously, mimicking structured-clone round-trips.
 */
class FakeWorker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  readonly received: PostedRequest[] = [];
  terminated = false;

  constructor(private readonly handler: (req: WorkerRequest) => WorkerResponse | null | Promise<WorkerResponse | null>) {}

  postMessage(msg: unknown): void {
    const req = msg as PostedRequest;
    this.received.push(req);
    void Promise.resolve(this.handler(req)).then((res) => {
      if (res) this.onmessage?.({ data: res } as MessageEvent);
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  emitFatal(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

function bridgeWith(worker: FakeWorker): WorkerBridge {
  return new WorkerBridge({
    workerUrl: 'https://app.test/worker.js',
    databaseName: 'db',
    schemaVersion: 1,
    WorkerCtor: function Ctor() {
      return worker;
    } as unknown as new (url: string | URL, opts: { type: 'module' }) => WorkerLike,
  });
}

describe('W05 — WorkerBridge protocol', () => {
  it('correlates request/response by id and returns results', async () => {
    const worker = new FakeWorker((req) => {
      if (req.type === 'ping') return { id: req.id, ok: true, result: 'pong' };
      if (req.type === 'resolveByKeys') {
        return { id: req.id, ok: true, result: [['a', { v: 1 }], ['b', { v: 2 }]] };
      }
      if (req.type === 'recover') return { id: req.id, ok: true, result: 4 };
      return { id: req.id, ok: true, result: null };
    });
    const bridge = bridgeWith(worker);

    expect(await bridge.ping()).toBe('pong');
    const map = await bridge.resolveByKeys(REF, 1, ['a', 'b']);
    expect(map.get('a')).toEqual({ v: 1 });
    expect(map.get('b')).toEqual({ v: 2 });
    expect(await bridge.recover(REF)).toBe(4);
    // Worker received the init block + increasing ids.
    expect(worker.received[0]?.init).toEqual({ databaseName: 'db', schemaVersion: 1 });
    expect(worker.received.map((r) => r.id)).toEqual([1, 2, 3]);
    bridge.terminate();
  });

  it('maps a worker failure response to a WorkerError', async () => {
    const worker = new FakeWorker((req) => ({
      id: req.id,
      ok: false,
      error: { code: 'STORAGE_CORRUPT', message: 'boom' },
    }));
    const bridge = bridgeWith(worker);
    await expect(bridge.ping()).rejects.toBeInstanceOf(WorkerError);
    bridge.terminate();
  });

  it('a fatal worker onerror rejects all pending requests', async () => {
    // Handler that never resolves, so the request stays pending; onerror must reject it.
    const worker = new FakeWorker(() => new Promise<WorkerResponse | null>(() => {}));
    const bridge = bridgeWith(worker);
    const p = bridge.ping();
    await settle();
    worker.emitFatal('worker crashed');
    await expect(p).rejects.toBeInstanceOf(WorkerError);
    bridge.terminate();
  });

  it('cancel() rejects pending requests with an aborted error', async () => {
    const worker = new FakeWorker(() => new Promise<WorkerResponse | null>(() => {}));
    const bridge = bridgeWith(worker);
    const p = bridge.getActiveManifest(REF);
    await settle();
    bridge.cancel();
    await expect(p).rejects.toBeInstanceOf(TransportAbortedError);
    bridge.terminate();
  });

  it('terminate() rejects pending and refuses new calls; terminates the worker', async () => {
    const worker = new FakeWorker(() => new Promise<WorkerResponse | null>(() => {}));
    const bridge = bridgeWith(worker);
    const p = bridge.ping();
    await settle();
    bridge.terminate();
    await expect(p).rejects.toBeInstanceOf(TransportAbortedError);
    expect(worker.terminated).toBe(true);
    await expect(bridge.ping()).rejects.toBeInstanceOf(WorkerError);
  });

  it('throws WorkerError when no Worker constructor is available', () => {
    const saved = (globalThis as { Worker?: unknown }).Worker;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (globalThis as any).Worker;
    try {
      expect(
        () =>
          new WorkerBridge({ workerUrl: 'https://x/w.js', databaseName: 'db', schemaVersion: 1 }),
      ).toThrow(WorkerError);
    } finally {
      if (saved !== undefined) (globalThis as { Worker?: unknown }).Worker = saved;
    }
  });
});
