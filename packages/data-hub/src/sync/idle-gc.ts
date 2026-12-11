/**
 * SM-DH-GA-01 · WP B2 — Idle-period GC scheduling.
 *
 * The post-publish GC hook (P06-S3) only runs after a *committed publication*. A dataset that stops
 * receiving publishes therefore never gets its retired revisions reclaimed once the retention floor
 * has elapsed — the very moment reclamation becomes safe and quiet (idle traffic). This module adds
 * the *time* trigger, without a second GC subsystem:
 *
 *  - It **composes** {@link createLeaderGatedGcHook} (one leader-gated pass via `runLeaderGc`) — the
 *    same path CP publishes use. No new lock, no new channel, no new schema, no new "reclaimer".
 *  - It runs **only on an idle cadence** (a periodic tick), and each tick is a **bounded, coalesced**
 *    single pass per identity: at most one pass runs per identity at a time; extra ticks that arrive
 *    while a pass is in flight are *coalesced* into one follow-up (never a queue), so a slow pass can
 *    never cause a busy-poll storm of overlapping work.
 *  - It is **leader-gated**: only the current leader actually reclaims; a follower's tick is a cheap
 *    `not-leader` no-op (it does not seize leadership just to GC). This means across N tabs there is
 *    at most one idle pass per cadence — bounded by design.
 *  - It **never mutates from a disposed or stale lifecycle**: a tick observed after {@link dispose}
 *    starts no pass; the leader fence ({@link LeaderCoordinator.authorizeLeadership} + the in-txn
 *    epoch/active-pointer guards) rejects a stale leader mid-pass; the coordinator's disposal signal
 *    is forwarded so a pass stops between batches.
 *  - The default timer is a **one-shot, self-rearming `setTimeout`** (not `setInterval`): the scheduler
 *    owns exactly one pending timer handle at a time, which the next arm replaces only after the
 *    previous one has fired (and thereby released ownership). This matches the recursive one-shot
 *    scheduling contract and is the same default {@link SyncTriggerScheduler} uses. (SM-199: an earlier
 *    build used a repeating `setInterval` while `arm()` re-armed inside its callback, so every tick
 *    orphaned the previous handle — handles accumulated and scheduled callbacks kept firing after
 *    `stop()`/`dispose()`.)
 *  - The timer is **injectable** (`schedule`/`cancel`) so the whole cadence is deterministic in tests.
 *
 * **Relationship to the retention floor.** A pass reclaims a revision only once its retention window
 * has elapsed AND no live lease protects it (ADR-014). The idle cadence is the *scheduler*; the
 * retention floor is the *policy* the pass already enforces. Scheduling sooner than the floor simply
 * defers (the pass keeps the revision); scheduling at/after the floor reclaims. So an idle tick can
 * never shorten the mandatory floor — it can only provide the trigger that would otherwise be missing.
 *
 * Framework-free, DOM-free, zero-`@smilodon/*` (composes the existing P06 primitives only).
 */

import type { DatasetRef } from '../types';
import type { LeaderCoordinator } from './leader';
import {
  createLeaderGatedGcHook,
  type PostPublishGcOutcome,
  type ReclaimCallContext,
} from './leader';
import type { SyncIdentity } from './types';
import type { OperationAuthorization } from '../access/operation-authorization';

/** One identity the idle scheduler may reclaim for. */
export interface IdleGcTarget {
  readonly identity: SyncIdentity;
  /**
   * When true (default) this target is included in idle passes. A dataset that is actively published
   * may set this `false` to avoid duplicate work overlapping its post-publish GC.
   */
  readonly auto?: boolean;
}

/** Per-identity outcome record from one idle tick (diagnostics / tests). */
export interface IdleGcRecord {
  readonly identity: SyncIdentity;
  /** `'ran'` when the leader-gated pass executed; `'skipped'` for not-leader/fenced/disposed/coalesced. */
  readonly outcome: 'ran' | 'skipped';
  /** Why it was skipped (only set when `outcome: 'skipped'`). */
  readonly reason?: 'not-leader' | 'stale-leader' | 'disposed' | 'not-authoritative';
  /** The pass outcome, when it ran. */
  readonly result?: PostPublishGcOutcome;
}

export interface IdleGcSchedulerOptions {
  /**
   * Resolve the {@link LeaderCoordinator} + reclaim callback for an identity. Each target identity
   * gets its own coordinator (leader epochs are per (scope,dataset)); the reclaim callback is the
   * same `hub.reclaimRetired(ref, { ...opts, authorize, signal })` a post-publish hook uses.
   */
  readonly resolveLeader: (identity: SyncIdentity) => {
    readonly coordinator: LeaderCoordinator;
    readonly reclaim: (call?: ReclaimCallContext) => Promise<unknown>;
    /**
     * (DH-GA-SEC-01 / background ownership) Optional provider of the access-authorization lifecycle
     * for an idle pass. When supplied, each idle pass captures it at start and threads it into the
     * reclaim's destructive transactions: a revoke/lock/re-auth while the background pass runs aborts
     * the remaining destructive work (`status: 'access-obsolete'`) instead of deleting data under an
     * obsolete grant. Omit when the host already threads `call.authorization` inside `reclaim`.
     */
    readonly authorization?: () => OperationAuthorization | undefined;
  };
  /** The identities to reclaim on the idle cadence. */
  readonly targets: readonly IdleGcTarget[];
  /**
   * Idle tick interval (ms). `0`/undefined disables automatic ticking (manual {@link runOnce} still
   * works). A larger value produces quieter idle traffic; a value ≥ the retention floor is typical.
   */
  readonly intervalMs?: number;
  /**
   * Run one pass immediately on {@link start} (in addition to the interval). Default: `false` so
   * startup never competes with bootstrap I/O.
   */
  readonly runOnStart?: boolean;
  /**
   * The access gate predicate. When supplied, a target whose scope is not authorized is skipped
   * (never attempted) — GC must not run for a locked/revoked tenant. Omit ⇒ every target allowed.
   */
  readonly isAuthorized?: (identity: SyncIdentity) => boolean;
  /**
   * Timer injection for deterministic tests. `schedule(intervalMs, fn)` returns an opaque handle
   * cancelable by {@link cancel}. Default: `setInterval` / `clearInterval` (unref'd where available).
   */
  readonly schedule?: (intervalMs: number, fn: () => void) => unknown;
  readonly cancel?: (handle: unknown) => void;
  /** Observer for each per-identity idle outcome (diagnostics / test assertions). */
  readonly onOutcome?: (record: IdleGcRecord) => void;
}

// One-shot tick timer (SM-199). The scheduler re-arms itself after each fire, so a repeating timer
// double-schedules: the old handle would be orphaned on every re-arm (never cleared, keeps firing).
const defaultSchedule = (intervalMs: number, fn: () => void): unknown => {
  const h = setTimeout(fn, intervalMs);
  (h as unknown as { unref?: () => void }).unref?.();
  return h;
};
const defaultCancel = (handle: unknown): void =>
  clearTimeout(handle as ReturnType<typeof setTimeout>);

/**
 * Idle-period GC scheduler (SM-DH-GA-01 · B2). A thin, framework-free scheduler that periodically runs
 * ONE leader-gated reclamation pass per identity — the time trigger the post-publish hook lacks.
 * It composes {@link createLeaderGatedGcHook}; it introduces no new coordination primitive.
 */
export class IdleGcScheduler {
  private readonly resolveLeader: IdleGcSchedulerOptions['resolveLeader'];
  private readonly targets: readonly IdleGcTarget[];
  private readonly intervalMs: number;
  private readonly runOnStart: boolean;
  private readonly isAuthorized: (identity: SyncIdentity) => boolean;
  private readonly schedule: (intervalMs: number, fn: () => void) => unknown;
  private readonly cancelFn: (handle: unknown) => void;
  private readonly onOutcome?: (record: IdleGcRecord) => void;

  private timer: unknown = null;
  private started = false;
  private disposed = false;
  /**
   * Monotonic lifecycle generation (SM-199). Bumped by every {@link start} and {@link stop}. A timer
   * callback captures the generation current when it was armed and acts only while that generation is
   * still current — so a callback that fired just before `stop()`/`start()` (an obsolete generation)
   * can neither run a pass nor re-arm into the next generation. This keeps "at most one owned timer"
   * true even across a rapid stop→start where a fired tick settles after the new start.
   */
  private generation = 0;
  private readonly disposalController = new AbortController();
  /** Per-identity in-flight pass promise (coalescing + "no overlapping pass" guarantee). */
  private readonly running = new Map<string, Promise<IdleGcRecord>>();
  /** Per-identity "a tick arrived while running" flag ⇒ exactly one follow-up. */
  private readonly dirty = new Set<string>();
  /** Cached leader-gated hooks per identity key (built once; they capture the coordinator). */
  private readonly hooks = new Map<
    string,
    (ctx?: unknown, signal?: AbortSignal) => Promise<PostPublishGcOutcome>
  >();

  /** Bounded diagnostics log of idle decisions (most recent 256). */
  readonly log: IdleGcRecord[] = [];

  constructor(opts: IdleGcSchedulerOptions) {
    this.resolveLeader = opts.resolveLeader;
    this.targets = opts.targets;
    this.intervalMs = Math.max(0, opts.intervalMs ?? 0);
    this.runOnStart = opts.runOnStart ?? false;
    this.isAuthorized = opts.isAuthorized ?? (() => true);
    this.schedule = opts.schedule ?? defaultSchedule;
    this.cancelFn = opts.cancel ?? defaultCancel;
    this.onOutcome = opts.onOutcome;
  }

  get isStarted(): boolean {
    return this.started && !this.disposed;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Stable key for an identity (scope + dataset; the definition version is irrelevant to GC). */
  private key(identity: SyncIdentity): string {
    return `${identity.scopeIdentity}\u0000${identity.datasetKey}`;
  }

  /** Start the idle cadence (optionally one immediate pass). Idempotent. */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    if (this.runOnStart) this.tick();
    this.arm();
  }

  /** Stop ticking (an in-flight pass is allowed to settle; use {@link dispose} to cancel it). */
  stop(): void {
    this.started = false;
    this.clearTimer();
  }

  /**
   * Dispose: stop the cadence and release the timer. Idempotent. In-flight passes are halted at their
   * next cooperative cancellation point via their forwarded `signal` (disposal sets it aborted); a
   * disposed scheduler never starts a new pass.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.disposalController.abort();
  }

  /** Resolve once every in-flight idle pass has settled (deterministic shutdown / tests). */
  async whenIdle(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.allSettled([...this.running.values()]);
    }
  }

  /**
   * Run ONE bounded idle pass, respecting coalescing: if a pass is already in flight for the same
   * identity, mark it dirty (one follow-up when it settles) and return the in-flight promise. Returns
   * the outcome of this pass (or of the target that just settled).
   */
  private tick(): void {
    if (this.disposed) return;
    for (const t of this.targets) {
      if (t.auto === false) continue;
      this.runTarget(t.identity);
    }
  }

  private runTarget(identity: SyncIdentity): Promise<IdleGcRecord> {
    const k = this.key(identity);
    const existing = this.running.get(k);
    if (existing) {
      // Coalesce: at most one follow-up pass once the current one settles (never a queue).
      this.dirty.add(k);
      return existing;
    }
    const p = this.doPass(identity)
      .catch((): IdleGcRecord => ({ identity, outcome: 'skipped', reason: 'not-authoritative' }))
      .finally(() => {
        this.running.delete(k);
        // One coalesced follow-up if a tick arrived while we ran — but never after disposal.
        if (this.dirty.delete(k) && !this.disposed) {
          void this.runTarget(identity);
        }
      });
    this.running.set(k, p);
    return p;
  }

  private async doPass(identity: SyncIdentity): Promise<IdleGcRecord> {
    if (this.disposed) return this.record({ identity, outcome: 'skipped', reason: 'disposed' });
    if (!this.isAuthorized(identity)) {
      return this.record({ identity, outcome: 'skipped', reason: 'not-authoritative' });
    }
    const hook = this.hookFor(identity);
    if (!hook) return this.record({ identity, outcome: 'skipped', reason: 'not-authoritative' });

    const outcome = await hook(undefined, this.disposalController.signal);
    // The pass ran only if the leader-gated hook actually executed a reclamation.
    if (outcome.attempted) {
      return this.record({ identity, outcome: 'ran', result: outcome });
    }
    const reason = outcome.status === 'stale-leader' ? 'stale-leader' : 'not-leader';
    return this.record({ identity, outcome: 'skipped', reason, result: outcome });
  }

  private hookFor(
    identity: SyncIdentity,
  ): ((ctx?: unknown, signal?: AbortSignal) => Promise<PostPublishGcOutcome>) | null {
    const k = this.key(identity);
    const cached = this.hooks.get(k);
    if (cached) return cached;
    let resolved: ReturnType<IdleGcSchedulerOptions['resolveLeader']>;
    try {
      resolved = this.resolveLeader(identity);
    } catch {
      return null;
    }
    // (SEC-01 / background ownership) Forward the per-pass authorization provider (when the host
    // supplies one) so an idle pass that outlives its grant aborts destructive work instead of
    // deleting data under an obsolete grant.
    const hook = createLeaderGatedGcHook(
      resolved.coordinator,
      resolved.reclaim,
      undefined,
      resolved.authorization,
    );
    this.hooks.set(k, hook);
    return hook;
  }

  /** Derive a dataset ref for an identity (GC is per (scope, dataset)). */
  static refOf(identity: SyncIdentity): DatasetRef {
    return { scopeIdentity: identity.scopeIdentity, datasetKey: identity.datasetKey };
  }

  /**
   * Arm the single next one-shot idle tick (SM-199). Ownership invariants:
   *  - at most one pending timer handle is owned at a time: any still-owned handle is canceled first;
   *  - the callback releases ownership (`this.timer = null`) *before* running, so a timer that has
   *    fired is never treated as live and is never double-canceled;
   *  - the callback never re-arms after `stop()`/`dispose()` (guarded by `started && !disposed`), so a
   *    stopped/disposed scheduler starts no new tick and no new pass — in-flight passes settle under
   *    the existing `disposalController` signal, which cannot resurrect scheduling.
   */
  private arm(): void {
    if (this.intervalMs <= 0 || !this.started || this.disposed) return;
    this.clearTimer();
    const armedGeneration = this.generation;
    this.timer = this.schedule(this.intervalMs, () => {
      // A callback from an obsolete generation (fired across a stop()/start()) must neither run a
      // pass nor re-arm into the new generation — it only releases the (already-replaced) slot.
      if (armedGeneration !== this.generation) return;
      this.timer = null; // this handle has fired → release ownership before doing any work
      if (!this.started || this.disposed) return; // a stale generation must not run or re-arm
      this.tick();
      this.arm();
    });
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.cancelFn(this.timer);
      this.timer = null;
    }
  }

  private record(rec: IdleGcRecord): IdleGcRecord {
    this.log.push(rec);
    if (this.log.length > 256) this.log.shift();
    this.onOutcome?.(rec);
    return rec;
  }
}

/**
 * Build an {@link IdleGcScheduler} whose targets are derived from a set of sync identities, using one
 * leader coordinator + reclaim callback per identity. A convenience for wiring alongside a
 * {@link SyncTriggerScheduler} (both keep their own cadence and both funnel through `runLeaderGc`).
 */
export function createIdleGcScheduler(opts: IdleGcSchedulerOptions): IdleGcScheduler {
  return new IdleGcScheduler(opts);
}
