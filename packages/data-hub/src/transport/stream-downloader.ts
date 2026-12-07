/**
 * Streaming snapshot downloader (P02-W05).
 *
 * Pulls chunks from a {@link ChunkSource} with:
 *  - bounded in-flight bytes ({@link ByteBudget}) — backpressure, never unbounded memory;
 *  - bounded concurrency ({@link BoundedQueue}) between fetch and consumption;
 *  - cancellation via an AbortSignal (in-flight + queued chunks are aborted);
 *  - error propagation to the consumer.
 *
 * The result is an `AsyncIterable<SnapshotChunk>` that plugs directly into
 * `SnapshotInstaller.install`. Request cancellation is honored per-chunk (each `next` receives
 * the same signal).
 */

import { TransportAbortedError, TransportError } from '../errors';
import type { SnapshotChunk } from '../types';
import { BoundedQueue } from './bounded-queue';
import { ByteBudget, type ChunkSource } from './transport';

export interface StreamDownloaderOptions {
  /** Max buffered chunks between produce and consume. */
  readonly maxQueuedChunks: number;
  /** Max in-flight bytes. */
  readonly maxInFlightBytes: number;
  /** Optional byte-size estimator for a chunk (defaults to JSON length). */
  readonly sizeOf?: (chunk: SnapshotChunk) => number;
}

function defaultSizeOf(chunk: SnapshotChunk): number {
  try {
    return JSON.stringify(chunk).length;
  } catch {
    return 1;
  }
}

export class StreamDownloader {
  constructor(
    private readonly source: ChunkSource,
    private readonly opts: StreamDownloaderOptions,
  ) {}

  /**
   * Stream chunks as an async iterable. Cancellation via `signal` aborts in-flight + queued
   * chunks and rejects the consumer with {@link TransportAbortedError}.
   */
  async *download(signal?: AbortSignal): AsyncGenerator<SnapshotChunk> {
    const queue = new BoundedQueue<SnapshotChunk>(this.opts.maxQueuedChunks);
    const budget = new ByteBudget(this.opts.maxInFlightBytes);
    const sizeOf = this.opts.sizeOf ?? defaultSizeOf;
    let producerError: unknown = null;

    const onAbort = () => queue.cancel(new TransportAbortedError());
    signal?.addEventListener('abort', onAbort, { once: true });

    const producer = (async () => {
      try {
        // Sequential pull keeps ordering deterministic (chunk.index order is required by the
        // installer). Backpressure comes from the queue + byte budget, not parallel reordering.
        for (;;) {
          if (signal?.aborted) throw new TransportAbortedError();
          const chunk = await this.source.next(signal);
          if (chunk === null) break;
          const bytes = sizeOf(chunk);
          await budget.acquire(bytes, signal);
          // The consumer releases the bytes when it has consumed the chunk (in the loop below).
          (chunk as { __bytes?: number }).__bytes = bytes;
          await queue.push(chunk);
        }
        queue.close();
      } catch (e) {
        producerError = e;
        queue.cancel(e);
      }
    })();

    try {
      for (;;) {
        const chunk = await queue.shift();
        if (chunk === null) break;
        const bytes = (chunk as { __bytes?: number }).__bytes ?? sizeOf(chunk);
        // Release bytes as soon as the consumer receives the chunk (ingest happens downstream).
        budget.release(bytes);
        yield chunk;
      }
      // Await producer completion to surface any late error.
      await producer;
      if (producerError) throw producerError;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      // Ensure the producer settles before we return/throw (never leak a pending promise).
      // The producer error itself is surfaced above, outside `finally` (throwing in `finally`
      // would mask the in-flight consumer error / abort).
      await producer.catch(() => undefined);
    }
  }
}

/**
 * A {@link ChunkSource} pulled from an HTTP endpoint via a host transport. Each `next` issues a
 * bounded request for the next chunk (the host supplies a chunked endpoint or range semantics).
 */
export interface HttpChunkSourceOptions {
  readonly baseUrl: string;
  readonly totalChunks: number;
  readonly host: { request: (req: import('./transport').TransportRequest) => Promise<import('./transport').TransportResponse> };
}

export function createHttpChunkSource(opts: HttpChunkSourceOptions): ChunkSource {
  let index = 0;
  return {
    async next(signal?: AbortSignal): Promise<SnapshotChunk | null> {
      if (index >= opts.totalChunks) return null;
      const url = `${opts.baseUrl}?chunk=${index}`;
      const res = await opts.host.request({ url, method: 'GET', signal });
      if (!res.ok) {
        throw new TransportError(`chunk ${index} fetch failed with status ${res.status}`, {
          details: { status: res.status, index },
        });
      }
      const body = res.body as { index?: number; records?: unknown };
      if (!body || typeof body !== 'object' || !Array.isArray(body['records'])) {
        throw new TransportError(`chunk ${index} response malformed`, { details: { index } });
      }
      index += 1;
      return { index: body.index ?? index - 1, records: body.records as SnapshotChunk['records'] };
    },
  };
}
