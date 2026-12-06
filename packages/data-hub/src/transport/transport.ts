/**
 * Host-authenticated transport interface (P02-W05, ADR-006 §2).
 *
 * Data Hub NEVER constructs auth headers and never sees credentials (T1). The host injects an
 * authenticated `request` function; Data Hub calls it opaquely. Worker Fetch executes this via a
 * structured-clone bridge; where the host forbids worker fetch, the host may drive a
 * `main-thread-stream` instead (so Data Hub never fetches on the main thread itself).
 */

import { TransportAbortedError, TransportError } from '../errors';
import type { SnapshotChunk } from '../types';

export interface TransportRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  /** NON-AUTH headers only. The host adds credentials itself. */
  readonly headers?: Record<string, string>;
  readonly body?: string;
  /** Cancellation signal: the host should abort the underlying request when fired. */
  readonly signal?: AbortSignal;
}

export interface TransportResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly etag?: string;
  /** Opaque body (JSON data or a byte chunk). */
  readonly body?: unknown;
  /** Optional headers (non-secret), e.g. total-size, content-range. */
  readonly headers?: Record<string, string>;
}

/** The host-provided authenticated transport. */
export interface HostTransport {
  request(req: TransportRequest): Promise<TransportResponse>;
}

/** A source of snapshot chunks (pull-based). `next()` returns null to end the stream. */
export interface ChunkSource {
  next(signal?: AbortSignal): Promise<SnapshotChunk | null>;
}

/**
 * A bounded in-flight byte budget. Used by the streaming transport to enforce
 * `maxInFlightBytes` backpressure: acquisition waits when the budget is exhausted.
 */
export class ByteBudget {
  private inUse = 0;
  private waiters: Array<() => void> = [];

  constructor(private readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new TransportError('ByteBudget capacity must be a positive integer');
    }
  }

  get used(): number {
    return this.inUse;
  }

  get available(): number {
    return Math.max(0, this.capacity - this.inUse);
  }

  /** Acquire `n` bytes, waiting (backpressure) until available, or throwing if it can never fit. */
  async acquire(n: number, signal?: AbortSignal): Promise<void> {
    if (n > this.capacity) {
      throw new TransportError(`chunk of ${n} bytes exceeds in-flight capacity ${this.capacity}`);
    }
    while (this.inUse + n > this.capacity) {
      await this.waitForSpace(signal);
    }
    this.inUse += n;
  }

  /** Release `n` bytes and wake waiters. */
  release(n: number): void {
    this.inUse = Math.max(0, this.inUse - n);
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w();
  }

  private waitForSpace(signal?: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new TransportAbortedError());
        return;
      }
      const onAbort = () => {
        reject(new TransportAbortedError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.push(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }
}
