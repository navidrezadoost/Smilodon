/**
 * SyncCoordinator (P05-W01, ADR-013-SYNC-COORDINATOR).
 *
 * Owns synchronization for Data Hub. Framework-free, DOM-free, zero-`@smilodon/*` dependent.
 * It coordinates:
 *
 *   - a DETERMINISTIC state machine (checking -> downloading -> applying -> publishing -> idle)
 *     with explicit `backoff` and `access-blocked` states (see `state-machine.ts`);
 *   - SINGLE-FLIGHT execution: concurrent requests for the same sync identity share one in-flight
 *     attempt (no duplicate downloads, no concurrent incompatible publication);
 *   - a POLICY STRATEGY (the five P05-W02 policies) resolved per identity;
 *   - access-gating: no publication happens unless the `AccessGate` currently authorizes the scope
 *     AND the authorization epoch observed at start is still current at publish time;
 *   - cancellation via `AbortSignal` and supersede-on-dispose;
 *   - idempotent disposal.
 *
 * Key discipline (directive §1): a completed HTTP request is NOT a committed synchronization.
 * The coordinator only reports `kind: 'committed'` after the strategy's `run` has completed the
 * persistence transaction + publication and returned a commit outcome.
 *
 * Network state (checking/downloading) is tracked separately from committed dataset state: the
 * committed revision is only advanced on successful publication.
 */

import {
  AccessDeniedError,
  DataHubError,
  PublicationAbortedError,
  RevokedError,
  SyncAccessBlockedError,
  SyncBackoffExhaustedError,
  SyncCancelledError,
  SyncDisposedError,
} from '../errors';
import type { DatasetRef, DatasetRevision } from '../types';
import type { AccessGate } from '../access/access-gate';
import {
  captureAuthorization,
  type OperationAuthorization,
} from '../access/operation-authorization';
import { SyncStateMachine, type SyncState, type TransitionEvent } from './state-machine';
import {
  syncIdentityKey,
  type FreshnessState,
  type SyncIdentity,
  type SyncPolicyKind,
  type SyncRequestContext,
  type SyncResult,
} from './types';

/**
 * A policy strategy performs ONE synchronization attempt for an identity. It is responsible for
 * the actual protocol + persistence work (W02-W04) and MUST only resolve after the persistence
 * transaction + publication have committed (or after determining no change was needed).
 *
 * The coordinator owns state transitions; the strategy reports what it did via {@link StrategyOutcome}.
 * The strategy MUST call {@link StrategyRunContext.checkAccess} before staging and again before the
 * atomic publish so scope revocation mid-sync prevents publication.
 */
export interface SyncStrategy {
  /** Which policy kind this strategy implements (informational / audit). */
  readonly kind: SyncPolicyKind;
  /** Run one attempt. `ctx.signal` is aborted on cancellation/disposal. */
  run(ctx: StrategyRunContext): Promise<StrategyOutcome>;
}

/** The services a strategy may use during one run. */
export interface StrategyRunContext {
  readonly request: SyncRequestContext;
  readonly signal: AbortSignal;
  /** Move the machine to a sub-state within the attempt (e.g. 'downloading'). */
  enter(state: 'checking' | 'downloading' | 'applying' | 'publishing', reason?: string): void;
  /**
   * Assert authorization for the scope NOW. Throws {@link SyncAccessBlockedError} if revoked,
   * locked, or the authorization epoch changed since the attempt began. Call BEFORE any staged
   * writes and again BEFORE the atomic publish.
   */
  checkAccess(): void;
  /** The authorization epoch captured when this attempt began. */
  readonly epoch: number;
  /**
   * SEC-01: the authorization lifecycle captured when this attempt began. Pass this into the
   * installer (`install` / `applyDelta`) so that publication re-validates it *inside* the atomic
   * publish transaction — closing the TOCTOU window between `checkAccess()` (a pre-await check) and
   * the actual commit. A `revoke()` / lock / newer-epoch re-authorization that lands mid-install
   * therefore aborts the publish instead of being committed and only detected afterwards (at which
   * point an already-committed transaction cannot be rolled back).
   */
  readonly authorization: OperationAuthorization;
}

/** What a strategy did. */
export type StrategyOutcome =
  | {
      readonly kind: 'committed';
      readonly via: 'full-snapshot' | 'delta';
      readonly datasetRevision: DatasetRevision;
      readonly upserts?: number;
      readonly deletes?: number;
      readonly checkpoint?: unknown;
    }
  | { readonly kind: 'no-change'; readonly datasetRevision: DatasetRevision };

/**
 * (P06-S3) Context passed to a {@link SyncCoordinatorOptions.postPublishGc} hook. Only emitted after
 * a publication has durably committed (never for a failed/aborted publication, never before the
 * publish transaction commits).
 */
export interface PostPublishGcContext {
  readonly identity: SyncIdentity;
  readonly ref: DatasetRef;
  /** The revision the publish committed (now the active revision). */
  readonly committedRevision: DatasetRevision;
  /** When the commit was observed. */
  readonly at: number;
}

/**
 * (P06-S3) Lifecycle event for the post-publish GC hook, reported to
 * {@link SyncCoordinatorOptions.onPostPublishGc}. `failed`/`cancelled` NEVER change the sync result
 * (which is already settled as committed); they are surfaced so GC problems are observable, not
 * swallowed, and are not retried in a loop.
 */
export type PostPublishGcEvent =
  | { readonly type: 'failed'; readonly identity: SyncIdentity; readonly error: unknown }
  | { readonly type: 'cancelled'; readonly identity: SyncIdentity };

export interface SyncCoordinatorOptions {
  readonly gate: AccessGate;
  /** Resolve the strategy for an identity (the caller wires the five policies, W02). */
  readonly resolveStrategy: (identity: SyncIdentity) => SyncStrategy;
  /** Clock injection for deterministic tests. */
  readonly now?: () => number;
  /**
   * (P06-S3) Optional leader-gated GC hook, run after each *committed* publication (not on
   * `no-change`/failed/aborted publications, and never inside the publish transaction). The
   * coordinator schedules it post-commit, coalescing to at most one pending pass per identity; a
   * pass still running when a newer publication commits gets exactly one follow-up (never an
   * unbounded queue). `signal` aborts when the coordinator is disposed. A rejection is reported to
   * {@link onPostPublishGc} and never alters the already-settled sync result; there is no retry
   * loop. Use {@link createLeaderGatedGcHook} to build this from the P06-S2 leader coordinator.
   */
  readonly postPublishGc?: (ctx: PostPublishGcContext, signal: AbortSignal) => Promise<unknown>;
  /** (P06-S3) Observer for {@link PostPublishGcEvent}s (failed / cancelled). */
  readonly onPostPublishGc?: (event: PostPublishGcEvent) => void;
  /** Maximum retry attempts for a retryable (network) failure before giving up. Default 3. */
  readonly maxRetries?: number;
  /** Compute the backoff delay (ms) for attempt `n` (1-based). Default: 50 * 2^(n-1), capped 5s. */
  readonly backoff?: (attempt: number) => number;
  /** Timer scheduler between retries (injectable for deterministic tests). Default: setTimeout. */
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

interface InFlight {
  readonly key: string;
  readonly controller: AbortController;
  readonly promise: Promise<SyncResult>;
}

interface RegistryRec {
  identity: SyncIdentity;
  committedRevision: DatasetRevision | null;
  lastSynchronizedAt: number | null;
  lastValidatedAt: number | null;
  lastError: { code?: string; message: string } | null;
}

/** Error classes whose occurrences are considered retryable transport failures. */
function isRetryable(e: unknown): boolean {
  if (e instanceof SyncCancelledError || e instanceof SyncAccessBlockedError) return false;
  if (e instanceof DataHubError) return e.code === 'SYNC_NETWORK' || e.code === 'TRANSPORT_FAILED';
  return false;
}

/**
 * (DH-GA-SEC-01) True when `e` represents an obsolete authorization at a publication / read
 * boundary. The installer aborts the atomic publish transaction and wraps the underlying
 * authorization error (`RevokedError` / `AccessDeniedError`) as the `cause` of a
 * `PublicationAbortedError`; a read delivery-unit rejection throws the authorization error directly.
 * Either way the sync attempt must settle as `access-blocked` (NOT a generic strategy failure) so the
 * caller sees the "access changed" cause, consistent with the pre-publish `checkAccess` path.
 */
function isAccessObsolete(e: unknown): boolean {
  if (e instanceof RevokedError || e instanceof AccessDeniedError) return true;
  if (e instanceof PublicationAbortedError) {
    const cause = (e as { cause?: unknown }).cause;
    return cause instanceof RevokedError || cause instanceof AccessDeniedError;
  }
  return false;
}

const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new SyncCancelledError());
      return;
    }
    const onAbort = () => {
      clearTimeout(t);
      reject(new SyncCancelledError());
    };
    const t = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });

export class SyncCoordinator {
  private readonly gate: AccessGate;
  private readonly resolveStrategy: (identity: SyncIdentity) => SyncStrategy;
  private readonly now: () => number;
  private readonly maxRetries: number;
  private readonly backoff: (attempt: number) => number;
  private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  private readonly postPublishGc?: (ctx: PostPublishGcContext, signal: AbortSignal) => Promise<unknown>;
  private readonly onPostPublishGc?: (event: PostPublishGcEvent) => void;

  private readonly machine = new SyncStateMachine();
  private readonly inFlight = new Map<string, InFlight>();
  private readonly registry = new Map<string, RegistryRec>();
  private disposed = false;

  // (P06-S3) Post-publish GC scheduling. At most ONE pass runs per identity at a time; a commit
  // arriving while a pass runs sets a single "dirty" flag giving exactly one follow-up pass (bounded
  // coalescing — never an unbounded queue). Aborted on dispose.
  private readonly gcController = new AbortController();
  private readonly gcState = new Map<
    string,
    { running: boolean; dirty: boolean; latestCommittedRevision: DatasetRevision }
  >();
  private readonly gcDrainers = new Set<Promise<void>>();

  constructor(opts: SyncCoordinatorOptions) {
    this.gate = opts.gate;
    this.resolveStrategy = opts.resolveStrategy;
    this.now = opts.now ?? (() => Date.now());
    this.maxRetries = Math.max(0, opts.maxRetries ?? 3);
    this.backoff =
      opts.backoff ?? ((attempt: number) => Math.min(5000, 50 * Math.pow(2, Math.max(0, attempt - 1))));
    this.sleep = opts.sleep ?? defaultSleep;
    this.postPublishGc = opts.postPublishGc;
    this.onPostPublishGc = opts.onPostPublishGc;
  }

  get state(): SyncState {
    return this.machine.state;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Subscribe to state transitions. Returns an unsubscribe fn. */
  onTransition(fn: (e: TransitionEvent) => void): () => void {
    return this.machine.onChange(fn);
  }

  /** Seed the known committed revision (e.g. from a pre-existing P02 snapshot at bootstrap). */
  seedCommitted(identity: SyncIdentity, revision: DatasetRevision): void {
    const rec = this.ensureRegistry(identity);
    rec.committedRevision = revision;
  }

  /** The current freshness state for an identity. */
  freshness(identity: SyncIdentity, opts: { stale?: boolean } = {}): FreshnessState {
    const rec = this.registry.get(syncIdentityKey(identity));
    return {
      identity,
      state: this.machine.state,
      committedRevision: rec?.committedRevision ?? null,
      lastSynchronizedAt: rec?.lastSynchronizedAt ?? null,
      lastValidatedAt: rec?.lastValidatedAt ?? null,
      refreshInProgress: this.machine.isBusy,
      stale: opts.stale ?? false,
      lastError: rec?.lastError ?? null,
      authorized: this.gate.allows(identity.scopeIdentity),
    };
  }

  /**
   * Trigger one synchronization attempt for an identity. Single-flight: concurrent calls for the
   * same identity while one is in flight share the SAME promise.
   *
   * Resolves with a {@link SyncResult}; expected failures resolve as `kind: 'failed'` rather than
   * rejecting (so callers branch on the result). Rejects only when disposed.
   */
  sync(identity: SyncIdentity, opts: { signal?: AbortSignal } = {}): Promise<SyncResult> {
    if (this.disposed) return Promise.reject(new SyncDisposedError());
    const key = syncIdentityKey(identity);
    const existing = this.inFlight.get(key);
    if (existing) return existing.promise;

    const controller = new AbortController();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }
    const promise = this.runAttempt(identity, controller.signal).finally(() => {
      this.inFlight.delete(key);
    });
    // (P06-S3) The publish has committed iff the attempt resolves `kind: 'committed'`. Schedule the
    // leader-gated GC pass on exactly that boundary — after the result is settled, so a slow GC never
    // delays the sync result. The `.then` runs in a later microtask; nothing here blocks `promise`.
    promise.then(
      (result) => {
        if (result.kind === 'committed') {
          this.schedulePostPublishGc(identity, result.datasetRevision);
        }
      },
      () => {
        /* rejected only on disposal; nothing to schedule */
      },
    );
    this.inFlight.set(key, { key, controller, promise });
    return promise;
  }

  /** Cancel all in-flight attempts (does not dispose). */
  cancelAll(): void {
    for (const entry of this.inFlight.values()) entry.controller.abort();
  }

  /** Dispose the coordinator. Idempotent. Cancels in-flight attempts; terminal `disposed` state. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelAll();
    // (P06-S3) Abort any in-flight/pending post-publish GC so it stops touching storage promptly.
    this.gcController.abort();
    if (this.machine.state !== 'disposed') {
      try {
        this.machine.transition('disposed', 'dispose');
      } catch {
        this.machine.reset('dispose');
        this.machine.transition('disposed', 'dispose');
      }
    }
  }

  /**
   * (P06-S3) Await quiescence of post-publish GC: resolves once no GC pass is running and none is
   * pending for any identity. Intended for deterministic tests and orderly shutdown; not required
   * for correctness (the passes are independently safe). Does not start new passes.
   */
  async whenGcIdle(): Promise<void> {
    while (this.gcDrainers.size > 0) {
      await Promise.allSettled([...this.gcDrainers]);
    }
  }

  // ---------------------------------------------------------------------------
  // (P06-S3) Post-publish GC scheduling
  // ---------------------------------------------------------------------------

  /**
   * Schedule one coalesced leader-gated GC pass for `identity` after a committed publication.
   * At most one pass runs per identity; if one is already running a single follow-up is queued
   * (dirty flag), so a burst of N commits collapses to ≤ 2 passes — never an unbounded queue.
   */
  private schedulePostPublishGc(identity: SyncIdentity, committedRevision: DatasetRevision): void {
    if (!this.postPublishGc) return;
    if (this.disposed || this.gcController.signal.aborted) return;
    const key = syncIdentityKey(identity);
    const st = this.gcState.get(key) ?? {
      running: false,
      dirty: false,
      latestCommittedRevision: committedRevision,
    };
    this.gcState.set(key, st);
    // F04: always record the most recent committed revision so the running/follow-up pass reports a
    // real revision (never `undefined`) and the follow-up reflects the latest commit.
    st.latestCommittedRevision = committedRevision;
    if (st.running) {
      st.dirty = true; // coalesce: run exactly one more pass when the current one finishes
      return;
    }
    st.running = true;
    const drainer = this.drainPostPublishGc(identity, key).finally(() => {
      st.running = false;
      this.gcDrainers.delete(drainer);
    });
    this.gcDrainers.add(drainer);
  }

  private async drainPostPublishGc(identity: SyncIdentity, key: string): Promise<void> {
    const st = this.gcState.get(key)!;
    // Run at least once for the triggering commit, then once more only if a commit arrived while
    // running (dirty). After a pass we reset dirty; another commit during the next pass re-sets it.
    // Each pass reports the latest committed revision for THIS identity (F04 — no undefined/assert).
    for (;;) {
      st.dirty = false;
      const ctx: PostPublishGcContext = {
        identity,
        ref: { datasetKey: identity.datasetKey, scopeIdentity: identity.scopeIdentity },
        committedRevision: st.latestCommittedRevision,
        at: this.now(),
      };
      if (this.gcController.signal.aborted) {
        this.onPostPublishGc?.({ type: 'cancelled', identity });
        return;
      }
      try {
        await this.postPublishGc!(ctx, this.gcController.signal);
      } catch (error) {
        if (this.gcController.signal.aborted) {
          this.onPostPublishGc?.({ type: 'cancelled', identity });
        } else {
          // Observable, not swallowed; no retry loop (a later commit can trigger a fresh pass).
          this.onPostPublishGc?.({ type: 'failed', identity, error });
        }
      }
      if (!st.dirty) return;
    }
  }

  // ---------------------------------------------------------------------------

  private ensureRegistry(identity: SyncIdentity): RegistryRec {
    const key = syncIdentityKey(identity);
    let rec = this.registry.get(key);
    if (!rec) {
      rec = {
        identity,
        committedRevision: null,
        lastSynchronizedAt: null,
        lastValidatedAt: null,
        lastError: null,
      };
      this.registry.set(key, rec);
    }
    return rec;
  }

  private async runAttempt(identity: SyncIdentity, signal: AbortSignal): Promise<SyncResult> {
    const rec = this.ensureRegistry(identity);
    const ref: DatasetRef = { datasetKey: identity.datasetKey, scopeIdentity: identity.scopeIdentity };

    // Access gate up front.
    if (!this.gate.allows(identity.scopeIdentity)) {
      this.machine.transition('access-blocked', 'access-denied-at-start');
      const at = this.now();
      rec.lastError = { code: 'SYNC_ACCESS_BLOCKED', message: 'access denied at start' };
      this.machine.reset('access-blocked-settled');
      return { kind: 'access-blocked', reason: 'access-denied-at-start', at };
    }
    const startEpoch = this.gate.currentGrant()?.epoch ?? 0;

    this.machine.transition('checking', 'begin');

    let strategy: SyncStrategy;
    try {
      strategy = this.resolveStrategy(identity);
    } catch (e) {
      return this.fail(rec, e, 'no-strategy');
    }

    for (let attempt = 1; ; attempt += 1) {
      if (signal.aborted) return this.settleCancelled(rec);
      if (this.machine.state === 'idle') this.machine.transition('checking', 'retry');
      try {
        const ctx = this.makeRunContext(ref, identity, strategy.kind, startEpoch, signal, rec);
        const outcome = await strategy.run(ctx);
        if (signal.aborted) return this.settleCancelled(rec);

        // Access must still hold to honor a result.
        if (!this.gate.allows(identity.scopeIdentity) || this.epochChanged(startEpoch)) {
          this.machine.transition('access-blocked', 'access-denied-at-commit');
          const at = this.now();
          rec.lastError = { code: 'SYNC_ACCESS_BLOCKED', message: 'access changed before commit' };
          this.machine.reset('access-blocked-settled');
          return { kind: 'access-blocked', reason: 'access-changed-before-commit', at };
        }

        const at = this.now();
        if (outcome.kind === 'committed') {
          rec.committedRevision = outcome.datasetRevision;
          rec.lastSynchronizedAt = at;
          rec.lastValidatedAt = at;
          rec.lastError = null;
          this.machine.reset('committed');
          return {
            kind: 'committed',
            datasetRevision: outcome.datasetRevision,
            via: outcome.via,
            upserts: outcome.upserts,
            deletes: outcome.deletes,
            checkpoint: outcome.checkpoint,
            committedAt: at,
          };
        }
        rec.committedRevision = outcome.datasetRevision;
        rec.lastValidatedAt = at;
        rec.lastSynchronizedAt = at;
        rec.lastError = null;
        this.machine.reset('no-change');
        return { kind: 'no-change', datasetRevision: outcome.datasetRevision, validatedAt: at };
      } catch (e) {
        if (signal.aborted) return this.settleCancelled(rec);
        if (e instanceof SyncAccessBlockedError) {
          this.machine.transition('access-blocked', 'access-blocked-error');
          const at = this.now();
          rec.lastError = { code: e.code, message: e.message };
          this.machine.reset('access-blocked-settled');
          return { kind: 'access-blocked', reason: e.message, at };
        }
        if (isAccessObsolete(e)) {
          // (DH-GA-SEC-01) The atomic publish was aborted because the grant went obsolete (revoked /
          // locked / replaced / expired) between the pre-publish check and the commit — the durable
          // publication did NOT commit. Settle as access-blocked (consistent with the pre-publish
          // path), never a generic strategy failure and never a committed result.
          this.machine.transition('access-blocked', 'access-obsolete-at-publish');
          const at = this.now();
          const msg = e instanceof Error ? e.message : String(e);
          rec.lastError = { code: 'SYNC_ACCESS_BLOCKED', message: msg };
          this.machine.reset('access-blocked-settled');
          return { kind: 'access-blocked', reason: 'access-obsolete-at-publish', at };
        }
        if (isRetryable(e)) {
          if (attempt > this.maxRetries) {
            return this.fail(
              rec,
              new SyncBackoffExhaustedError('retry budget exhausted', {
                attempts: attempt - 1,
                lastCode: (e as DataHubError).code,
              }),
              'backoff-exhausted',
            );
          }
          this.machine.transition('backoff', 'retryable');
          try {
            await this.sleep(this.backoff(attempt), signal);
          } catch {
            return this.settleCancelled(rec);
          }
          if (signal.aborted) return this.settleCancelled(rec);
          this.machine.transition('checking', 'backoff-elapsed');
          continue;
        }
        return this.fail(rec, e, 'strategy-error');
      }
    }
  }

  private makeRunContext(
    ref: DatasetRef,
    identity: SyncIdentity,
    policy: SyncPolicyKind,
    epoch: number,
    signal: AbortSignal,
    rec: RegistryRec,
  ): StrategyRunContext {
    const machine = this.machine;
    // SEC-01: capture the authorization lifecycle for THIS attempt. The strategies thread this into
    // the installer so the atomic publish transaction re-validates it (not just `checkAccess()`,
    // which is a pre-await check). Captured here at attempt start, so a retry observes a fresh
    // lifecycle.
    const authorization = captureAuthorization(this.gate, identity.scopeIdentity);
    return {
      request: {
        ref,
        identity,
        policy,
        committedRevision: rec.committedRevision,
        checkpoint: undefined,
        etag: null,
      },
      signal,
      epoch,
      authorization,
      checkAccess: () => {
        if (signal.aborted) throw new SyncCancelledError();
        if (!this.gate.allows(identity.scopeIdentity) || this.epochChanged(epoch)) {
          throw new SyncAccessBlockedError('access blocked during sync');
        }
      },
      enter: (state: 'checking' | 'downloading' | 'applying' | 'publishing', reason?: string) => {
        if (this.disposed) throw new SyncDisposedError();
        machine.transition(state, reason);
      },
    };
  }

  private epochChanged(startEpoch: number): boolean {
    const cur = this.gate.currentGrant()?.epoch ?? 0;
    return cur !== startEpoch;
  }

  private settleCancelled(rec: RegistryRec): SyncResult {
    this.machine.reset('cancelled');
    if (this.disposed) {
      rec.lastError = { code: 'SYNC_DISPOSED', message: 'cancelled by disposal' };
      return {
        kind: 'failed',
        code: 'SYNC_DISPOSED',
        message: 'cancelled by disposal',
        activeRevision: rec.committedRevision,
        at: this.now(),
      };
    }
    rec.lastError = { code: 'SYNC_CANCELLED', message: 'cancelled' };
    return {
      kind: 'failed',
      code: 'SYNC_CANCELLED',
      message: 'cancelled',
      activeRevision: rec.committedRevision,
      at: this.now(),
    };
  }

  private fail(rec: RegistryRec, e: unknown, reason: string): SyncResult {
    const code = e instanceof DataHubError ? e.code : undefined;
    const message = e instanceof Error ? e.message : String(e);
    rec.lastError = { code, message };
    if (this.machine.state !== 'idle' && this.machine.state !== 'disposed') {
      try {
        this.machine.reset(reason);
      } catch {
        /* ignore */
      }
    }
    return { kind: 'failed', code, message, activeRevision: rec.committedRevision, at: this.now() };
  }
}

export type { SyncIdentity, SyncPolicyKind, SyncResult, FreshnessState } from './types';
