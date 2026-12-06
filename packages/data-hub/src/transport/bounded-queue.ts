/**
 * Bounded async queue with explicit backpressure (P02-W05, ADR-006 §5).
 *
 * A producer `push`es items; when the queue is full, `push` awaits (backpressure) rather than
 * growing without bound. A consumer `shift`s items. `close()` ends the queue after draining.
 * `cancel(reason)` rejects pending + future operations (used for cancellation).
 */

import { BackpressureError, TransportAbortedError } from '../errors';

export class BoundedQueue<T> {
  private items: T[] = [];
  private pushWaiters: Array<() => void> = [];
  private shiftWaiters: Array<(value: T | null) => void> = [];
  private closed = false;
  private cancelled: Error | null = null;
  private rejectWaiters: Array<(reason: unknown) => void> = [];

  constructor(private readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new BackpressureError('BoundedQueue capacity must be a positive integer');
    }
  }

  get size(): number {
    return this.items.length;
  }

  get isFull(): boolean {
    return this.items.length >= this.capacity;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Push an item, awaiting backpressure when full. Rejects if cancelled. */
  async push(item: T): Promise<void> {
    this.throwIfCancelled();
    if (this.closed) throw new BackpressureError('cannot push to a closed queue');
    while (this.items.length >= this.capacity) {
      await this.waitForSpace();
      this.throwIfCancelled();
    }
    this.items.push(item);
    const w = this.shiftWaiters.shift();
    if (w) w(this.items.length ? (this.items.shift() as T) : null);
  }

  /** Shift the next item; resolves null after close when drained. Rejects if cancelled. */
  async shift(): Promise<T | null> {
    this.throwIfCancelled();
    if (this.items.length > 0) {
      const item = this.items.shift() as T;
      const w = this.pushWaiters.shift();
      if (w) w();
      return item;
    }
    if (this.closed) return null;
    return new Promise<T | null>((resolve, reject) => {
      this.shiftWaiters.push(resolve);
      this.rejectWaiters.push(reject);
    });
  }

  /** Close: no more pushes; consumers drain then get null. */
  close(): void {
    this.closed = true;
    for (const w of this.shiftWaiters.splice(0)) w(this.items.length ? (this.items.shift() as T) : null);
    for (const w of this.pushWaiters.splice(0)) w();
  }

  /** Cancel: reject all pending operations and future ones with an aborted error. */
  cancel(reason?: unknown): void {
    if (this.cancelled) return;
    this.cancelled = reason instanceof Error ? reason : new TransportAbortedError();
    for (const r of this.rejectWaiters.splice(0)) r(this.cancelled);
    for (const w of this.pushWaiters.splice(0)) w();
    // Drain shift waiters as defunct (they'll see cancelled on next check).
  }

  private throwIfCancelled(): void {
    if (this.cancelled) throw this.cancelled;
  }

  private waitForSpace(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.pushWaiters.push(resolve);
      this.rejectWaiters.push(reject);
    });
  }
}
