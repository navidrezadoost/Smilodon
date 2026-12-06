/**
 * Main-thread bridge to the module worker (P02-W05).
 *
 * - Loads a real ES-module Worker by URL (`new Worker(url, { type: 'module' })`) — never Blob
 *   code, never eval (CSP-safe, T3).
 * - Correlates requests/responses by id; propagates worker errors as {@link WorkerError}.
 * - Supports cancellation: `cancel(id)` rejects the pending promise (the worker op may continue
 *   but the caller is unblocked); `terminate()` tears the worker down deterministically.
 *
 * The worker runs the persistence + (permitted) fetch work off the main thread.
 */

import { TransportAbortedError, WorkerError } from '../errors';
import type { DatasetRef, SnapshotChunk } from '../types';
import type { WorkerRequest, WorkerResponse } from './protocol';

export interface WorkerBridgeOptions {
  /** URL of the built module worker script. */
  readonly workerUrl: string | URL;
  /** DB init passed to the worker on each request (idempotent). */
  readonly databaseName: string;
  readonly schemaVersion: number;
  /** Injectable Worker constructor (tests pass a fake). Defaults to global `Worker`. */
  readonly WorkerCtor?: new (url: string | URL, opts: { type: 'module' }) => WorkerLike;
}

/** Minimal Worker surface used by the bridge (so tests can inject a fake). */
export interface WorkerLike {
  onmessage: ((ev: MessageEvent) => void) | null;
  onerror: ((ev: ErrorEvent) => void) | null;
  postMessage(msg: unknown): void;
  terminate(): void;
}

export class WorkerBridge {
  private worker: WorkerLike;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: unknown) => void }
  >();
  private disposed = false;

  constructor(private readonly opts: WorkerBridgeOptions) {
    const Ctor = opts.WorkerCtor ?? (globalThis as { Worker?: WorkerBridgeOptions['WorkerCtor'] }).Worker;
    if (!Ctor) {
      throw new WorkerError('Worker is not available in this environment');
    }
    this.worker = new Ctor(opts.workerUrl, { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent) => this.onMessage(ev);
    this.worker.onerror = (ev: ErrorEvent) => this.onError(ev);
  }

  private onMessage(ev: MessageEvent): void {
    const msg = ev.data as WorkerResponse;
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (msg.ok) {
      p.resolve(msg.result);
    } else {
      p.reject(new WorkerError(msg.error.message));
    }
  }

  private onError(ev: ErrorEvent): void {
    // Fatal worker error: reject everything pending.
    const err = new WorkerError(ev.message ?? 'worker error');
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  private call(type: WorkerRequest['type'], payload: unknown): Promise<unknown> {
    if (this.disposed) return Promise.reject(new WorkerError('bridge disposed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const req: WorkerRequest & { init: { databaseName: string; schemaVersion: number } } = {
        id,
        type,
        payload,
        init: { databaseName: this.opts.databaseName, schemaVersion: this.opts.schemaVersion },
      };
      try {
        this.worker.postMessage(req);
      } catch (e) {
        this.pending.delete(id);
        reject(new WorkerError('postMessage failed', e));
      }
    });
  }

  ping(): Promise<string> {
    return this.call('ping', null) as Promise<string>;
  }

  getActiveManifest(ref: DatasetRef): Promise<unknown> {
    return this.call('getActiveManifest', ref);
  }

  async resolveByKeys(
    ref: DatasetRef,
    revision: number,
    keys: string[],
  ): Promise<Map<string, unknown>> {
    const pairs = (await this.call('resolveByKeys', { ref, revision, keys })) as [
      string,
      unknown,
    ][];
    return new Map(pairs);
  }

  recover(ref: DatasetRef): Promise<number> {
    return this.call('recover', ref) as Promise<number>;
  }

  installSnapshot(ref: DatasetRef, chunks: SnapshotChunk[]): Promise<unknown> {
    return this.call('installSnapshot', { ref, chunks });
  }

  /** Cancel a pending request by id (rejects the caller's promise). */
  cancel(): void {
    // Bulk-cancel: reject all pending with an aborted error.
    for (const p of this.pending.values()) p.reject(new TransportAbortedError());
    this.pending.clear();
  }

  /** Deterministic teardown: reject pending, terminate the worker. */
  terminate(): void {
    this.disposed = true;
    this.cancel();
    try {
      this.worker.terminate();
    } catch {
      /* ignore */
    }
  }
}
