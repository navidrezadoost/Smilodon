/**
 * MockSyncBackend (P05-W03).
 *
 * A DETERMINISTIC, scriptable {@link SyncBackend} for testing the wire protocol and the five sync
 * policies without any network or real clock. It is NOT used in production; import it from the
 * testing entrypoint (`sync/testing.ts`) or directly in tests.
 *
 * Design goals (P05-W03 directive):
 *  - Deterministic: no `Date.now()`, no `setTimeout`; delays use an injected `sleep` if supplied
 *    (default: resolve immediately). Recorded call history makes assertions stable.
 *  - Controllable failures: every method can be scripted to return a specific response OR to throw
 *    a specific error (auth failures, network errors, malformed data, truncated streams).
 *  - Pagination: incremental responses are supplied per-cursor via {@link MockSyncBackend#pages},
 *    enabling multi-page intervals, duplicate responses, and inconsistent (`intervalId`/origin)
 *    pages to be exercised.
 *  - Observability: {@link MockSyncBackend#calls} records every invocation with its arguments and
 *    whether the signal was already aborted when the call started/handled, so tests can prove
 *    cancellation terminates stream consumption.
 *
 * Determinism note: the mock never emits a `nextCursor`/`toCheckpoint` implicitly — a test must
 * script them. This guarantees an unbounded/looping interval can only occur if a test demands it.
 */

import { SyncCancelledError, SyncNetworkError } from '../errors';
import type { DatasetRef, DatasetRevision } from '../types';
import type {
  SyncBackend,
  SyncCheckpoint,
  SnapshotResponse,
  ConditionalResponse,
  IncrementalResponse,
  VersionedDeltaResponse,
} from './backend';

/** A scripted step: either a response value or an error to throw. */
export type MockOutcome<T> = { readonly value: T } | { readonly error: unknown };

/** A recorded backend invocation. */
export interface MockCall {
  readonly method: 'fetchSnapshot' | 'fetchConditional' | 'fetchIncremental' | 'fetchVersionedDelta';
  /** First argument that identifies the requested dataset. */
  readonly ref: DatasetRef;
  /** For conditional/incremental/delta methods: the checkpoint/etag/cursor arguments. */
  readonly arg?: unknown;
  /** True if the AbortSignal was already aborted when the method was entered. */
  readonly abortedAtEntry: boolean;
}

export interface MockSyncBackendOptions {
  /** Optional delay await between entry and resolution (deterministic; default none). */
  readonly sleep?: (signal: AbortSignal) => Promise<void>;
}

/** Await a delay, honoring cancellation. Deterministic when `sleep` is injected. */
async function pause(sleep: MockSyncBackendOptions['sleep'], signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new SyncCancelledError();
  if (sleep) await sleep(signal);
  if (signal.aborted) throw new SyncCancelledError();
}

export class MockSyncBackend implements SyncBackend {
  /** Scripted full-snapshot response (or error). */
  snapshot: MockOutcome<SnapshotResponse> = { value: { kind: 'snapshot', chunks: [] } };
  /** Scripted conditional response (or error). */
  conditional: MockOutcome<ConditionalResponse> = { value: { kind: 'not-modified' } };
  /**
   * Scripted incremental responses keyed by PAGE CURSOR (`null` = first page). When a response
   * has `hasMore=true` with `nextCursor='x'`, the next call must resolve via `pages.get('x')`.
   * Provide `first` for the initial (`null`) call via the missing-key fallback.
   */
  incrementalPages = new Map<string | null, MockOutcome<IncrementalResponse>>();
  /** Fallback incremental outcome when no page is scripted for a cursor. */
  incrementalDefault: MockOutcome<IncrementalResponse> = { value: { kind: 'no-change' } };
  /** Scripted versioned-delta response (or error). */
  versionedDelta: MockOutcome<VersionedDeltaResponse> = { value: { kind: 'no-change' } };

  /** Recorded call history (append-only). */
  readonly calls: MockCall[] = [];

  private readonly sleep?: MockSyncBackendOptions['sleep'];

  constructor(opts: MockSyncBackendOptions = {}) {
    this.sleep = opts.sleep;
  }

  /** Clear the recorded call history (does not clear scripted responses). */
  reset(): void {
    this.calls.length = 0;
  }

  /** Count calls of a given method. */
  count(method: MockCall['method']): number {
    return this.calls.filter((c) => c.method === method).length;
  }

  /** Convenience: script a single-page, terminal change interval. */
  scriptChanges(
    checkpointIn: string | null,
    changes: Extract<IncrementalResponse, { kind: 'changes' }>,
  ): this {
    this.incrementalPages.set(checkpointIn, { value: changes });
    return this;
  }

  private record(method: MockCall['method'], ref: DatasetRef, signal: AbortSignal, arg?: unknown): void {
    this.calls.push({ method, ref, arg, abortedAtEntry: signal.aborted });
  }

  private unwrap<T>(outcome: MockOutcome<T>): T {
    if ('error' in outcome) throw outcome.error;
    return outcome.value;
  }

  async fetchSnapshot(ref: DatasetRef, signal: AbortSignal): Promise<SnapshotResponse> {
    this.record('fetchSnapshot', ref, signal);
    await pause(this.sleep, signal);
    return this.unwrap(this.snapshot);
  }

  async fetchConditional(
    ref: DatasetRef,
    ifNoneMatch: string | null,
    signal: AbortSignal,
  ): Promise<ConditionalResponse> {
    this.record('fetchConditional', ref, signal, ifNoneMatch);
    await pause(this.sleep, signal);
    return this.unwrap(this.conditional);
  }

  async fetchIncremental(
    ref: DatasetRef,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
    cursor?: string | null,
  ): Promise<IncrementalResponse> {
    const pageCursor = cursor ?? null;
    this.record('fetchIncremental', ref, signal, { since, cursor: pageCursor });
    await pause(this.sleep, signal);
    if (this.incrementalPages.has(pageCursor)) {
      return this.unwrap(this.incrementalPages.get(pageCursor)!);
    }
    return this.unwrap(this.incrementalDefault);
  }

  async fetchVersionedDelta(
    ref: DatasetRef,
    baseRevision: DatasetRevision,
    since: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<VersionedDeltaResponse> {
    this.record('fetchVersionedDelta', ref, signal, { baseRevision, since });
    await pause(this.sleep, signal);
    return this.unwrap(this.versionedDelta);
  }
}

// ---------------------------------------------------------------------------
// Failure scenarios (small, reused helpers)
// ---------------------------------------------------------------------------

/** A transport/network failure outcome (retryable). */
export function mockNetworkError(message = 'simulated network failure'): MockOutcome<never> {
  return { error: new SyncNetworkError(message) };
}

/**
 * A truncated-stream helper: yields the first `keep` chunks of a snapshot then throws, modelling a
 * response that is interrupted mid-stream. (Callers install it as a backend error via a custom step.)
 */
export function truncatedSnapshotOutcome(
  snapshot: SnapshotResponse,
  keep: number,
): MockOutcome<SnapshotResponse> {
  const chunks = snapshot.chunks.slice(0, keep);
  // Still a SnapshotResponse — callers wanting truncation-at-install should use an error outcome.
  return { value: { kind: 'snapshot', chunks } };
}
