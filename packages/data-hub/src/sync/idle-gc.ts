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
  readonly reason?: 'not-leader' | 'stale-leader' | 'disposed' | 'not-authoritative' | 'schedule-error';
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
   * Timer injection for deterministic tests. The scheduler is a self-rearming **one-shot** cadence:
   * it calls `schedule(intervalMs, fn)` exactly once per armed tick and expects it to deliver `fn`
   * **asynchronously, at most once, no earlier than `intervalMs` after `schedule` returns**. The
   * handle returned is an **opaque ownership token** — the scheduler never inspects it, only passes
   * it back to {@link cancel}.
   *
   * Supported contract (the one-shot asynchronous schedule/cancel contract):
   *  - `schedule` returns its opaque handle synchronously and delivers `fn` later (a one-shot
   *    `setTimeout`-style timer). **Synchronous delivery of `fn` before `schedule` returns is NOT
   *    supported** — it was never part of this scheduler's public contract and would require the
   *    scheduler to know its own handle before `schedule` returns, which the opaque-handle model does
   *    not provide;
   *  - the scheduler owns at most ONE handle at a time and calls `cancel(handle)` to release it
   *    (`stop`, `dispose`, superseded re-arm). `cancel` on an already-fired handle must be a no-op;
   *  - `fn` MUST NOT be invoked more than once per handle (a repeating timer is not a supported
   *    injection — the scheduler treats every tick as the end of its armed handle);
   *  - a `schedule` that throws propagates out of `start()` (arm-time). On a re-arm inside a tick the
   *    throw is contained: the scheduler records it (bounded, see {@link IdleGcScheduler.log}) and
   *    leaves itself owning no timer until the next lifecycle action.
   *
   * Not supported: delivering `fn` AFTER `cancel(handle)` (a canceled timer must not fire — see the
   * qualification instrumentation self-check), or delivering `fn` before `schedule` returns. Arbitrary
   * hostile timer implementations are out of scope; the scheduler's generation/ownership guards are a
   * defence-in-depth backstop, not a licence to depend on misbehaving timers.
   *
   * Default: `setTimeout` (one-shot), unref'd where available, canceled with `clearTimeout`.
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
  /**
   * The callback most recently handed to {@link schedule} and not yet consumed by a fire (SM-199).
   * A misbehaving host timer may deliver a captured callback reference more than once; the first
   * delivery consumes it (sets this to `null`), so a re-delivery of the SAME reference is recognised
   * as a duplicate and ignored instead of re-entering the lifecycle. Combined with the generation
   * check, this covers both "re-delivered consumed handle" and "callback from an obsolete generation".
   */
  private armedCallback: (() => void) | null = null;
  private started = false;
  private disposed = false;
  /**
   * Monotonic lifecycle generation (SM-199). **Advanced by every lifecycle transition** — {@link
   * start}, {@link stop} and {@link dispose} — so it identifies the current ownership epoch:
   *  - a timer callback captures the generation current when it was armed and acts only while that
   *    generation is still current ({@link arm}'s callback returns immediately otherwise — it does
   *    not run a pass, clear the current timer slot, or re-arm);
   *  - a coalesced dirty follow-up captures the generation current when it was requested and only
   *    runs if that generation is still current ({@link runTarget}'s settlement) — so a follow-up
   *    queued under an obsolete lifecycle can never start a pass under a newer one.
   * Because start/stop/dispose each bump it, the guard is live: a stale callback/follow-up can never
   * take ownership from a newer lifecycle.
   */
  private generation = 0;
  private readonly disposalController = new AbortController();
  /** Per-identity in-flight pass promise (coalescing + "no overlapping pass" guarantee). */
  private readonly running = new Map<string, Promise<IdleGcRecord>>();
  /**
   * Per-identity "a tick arrived while running" flag ⇒ exactly one follow-up. The value is the
   * generation current when the follow-up was requested (SM-199, Finding B): the follow-up only runs
   * if that generation is still current at settlement, so a follow-up queued before `stop()` (or
   * before a stop→start) can never start a pass under the newer lifecycle.
   */
  private readonly dirty = new Map<string, number>();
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

  /**
   * Start the idle cadence (optionally one immediate pass). Idempotent while already started.
   *
   * Starting a stopped scheduler begins a NEW lifecycle generation (SM-199): every timer, callback
   * and dirty follow-up from the previous generation is thereby obsolete and can no longer run a
   * pass or take timer ownership. A {@link runOnStart} pass is tagged with this new generation, so a
   * reentrant `stop()`/`dispose()` from inside it prevents it from re-arming.
   */
  start(): void {
    if (this.started || this.disposed) return;
    this.generation += 1;
    const startingGeneration = this.generation;
    this.started = true;
    if (this.runOnStart) this.tick(startingGeneration);
    // (SM-199, R2 §6) The runOnStart pass may synchronously stop+start (a NEWER start). If so this
    // outer start's ownership epoch is obsolete: it must not arm a timer over the newer lifecycle's
    // timer. Only the start that still owns the current generation arms.
    if (startingGeneration === this.generation && this.started && !this.disposed) this.arm();
  }

  /**
   * Stop ticking. An in-flight pass is allowed to settle (use {@link dispose} to cancel it); it can
   * neither re-arm nor start a coalesced follow-up once stopped, because `stop()` advances the
   * generation and invalidates any follow-up queued under the previous one.
   */
  stop(): void {
    this.generation += 1;
    this.started = false;
    this.clearTimer();
  }

  /**
   * Dispose: stop the cadence, release the timer, and cancel in-flight passes at their next
   * cooperative cancellation point via their forwarded `signal` (disposal sets it aborted). Idempotent.
   * A disposed scheduler never starts a new pass and never re-arms.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    // stop() advances the generation and clears the owned timer; invalidate ALL future work.
    this.stop();
    this.generation += 1;
    this.disposalController.abort();
  }

  /** Resolve once every in-flight idle pass has settled (deterministic shutdown / tests). */
  async whenIdle(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.allSettled([...this.running.values()]);
    }
  }

  /**
   * Run ONE bounded idle pass over every auto target for a given lifecycle generation. Called by
   * {@link arm}'s tick (with the generation captured at arm time) and by {@link start}'s
   * `runOnStart`. A tick whose generation is no longer current (the lifecycle stopped/restarted
   * while it was pending) does nothing at all: no pass, no follow-up, no timer interaction.
   *
   * SM-199 (R2): ownership is **re-validated before entering each target**. A synchronous host
   * callback reached while processing an earlier target — `isAuthorized`/`resolveLeader` in an earlier
   * target's pass, or a reentrant `start`/`stop`/`dispose` — may stop or restart the scheduler. The
   * loop therefore re-checks the generation/started/disposed ownership invariant before every target,
   * so an obsolete tick can never continue into subsequent targets. A pass that legitimately entered
   * its in-flight boundary before `stop()` is NOT retroactively aborted (that boundary is enforced in
   * {@link doPass}, not here).
   */
  private tick(generation: number): void {
    for (const t of this.targets) {
      if (t.auto === false) continue;
      // Re-validate BEFORE each target: a synchronous host callback during an earlier target may have
      // stopped/restarted the scheduler, making this (still-running) tick obsolete for later targets.
      if (generation !== this.generation || this.disposed || !this.started) return;
      this.runTarget(t.identity, generation);
    }
  }

  /**
   * Run (or coalesce onto) one pass for `identity` under `generation`.
   *
   * Coalescing (unchanged): if a pass is already in flight for the identity, it is marked dirty for
   * EXACTLY ONE follow-up once it settles (never a queue). SM-199: the dirty mark records the
   * generation under which it was requested, and the settlement only launches the follow-up if that
   * generation is still current — so `stop()` (which advances the generation) drops the pending
   * follow-up, and a stop→start never inherits the previous lifecycle's dirty intent.
   */
  private runTarget(identity: SyncIdentity, generation: number): Promise<IdleGcRecord> {
    const k = this.key(identity);
    const existing = this.running.get(k);
    if (existing) {
      // Coalesce: at most one follow-up pass once the current one settles (never a queue).
      this.dirty.set(k, generation);
      return existing;
    }
    const p = this.doPass(identity, generation)
      .catch((): IdleGcRecord => ({ identity, outcome: 'skipped', reason: 'not-authoritative' }))
      .finally(() => {
        this.running.delete(k);
        const dirtyGeneration = this.dirty.get(k);
        this.dirty.delete(k);
        // One coalesced follow-up if a tick arrived while we ran — only if that tick's generation is
        // still the current lifecycle and we have not been stopped/disposed since.
        if (
          dirtyGeneration !== undefined &&
          dirtyGeneration === this.generation &&
          this.started &&
          !this.disposed
        ) {
          void this.runTarget(identity, dirtyGeneration);
        }
      });
    this.running.set(k, p);
    return p;
  }

  private async doPass(identity: SyncIdentity, generation: number): Promise<IdleGcRecord> {
    // A disposed scheduler never starts a pass.
    if (this.disposed) return this.record({ identity, outcome: 'skipped', reason: 'disposed' });
    if (!this.isAuthorized(identity)) {
      return this.record({ identity, outcome: 'skipped', reason: 'not-authoritative' });
    }
    const hook = this.hookFor(identity);
    if (!hook) return this.record({ identity, outcome: 'skipped', reason: 'not-authoritative' });
    // (SM-199, R2 §2) Revalidate ownership at the external `resolveLeader` boundary before initiating
    // new work: `hookFor` invoked the host-supplied `resolveLeader`, which may synchronously have
    // stopped or restarted the scheduler. If the owning generation is no longer current (or the
    // scheduler was stopped/disposed) after that callback, do not enter the pass.
    if (generation !== this.generation || this.disposed || !this.started) {
      return this.record({ identity, outcome: 'skipped', reason: 'not-authoritative' });
    }

    // This awaiting hook is the "entered" pass. A stop()/dispose() that lands while it runs does NOT
    // cancel it (an in-flight pass is allowed to settle — dispose's abort signal is what shortens
    // the work between batches); the generation is used by the caller only to prevent a *follow-up*
    // from starting under a newer lifecycle. The pass's own outcome is always recorded truthfully.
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
   *  - at most one pending timer handle is owned at a time: any still-owned handle is released first
   *    ({@link clearTimer} invalidates ownership before it calls the external `cancel`);
   *  - the callback releases ownership (`this.timer = null`) *before* running, so a timer that has
   *    fired is never treated as live and is never double-canceled;
   *  - the callback never re-arms after `stop()`/`dispose()` (guarded by `started && !disposed`), so a
   *    stopped/disposed scheduler starts no new tick and no new pass — in-flight passes settle under
   *    the existing `disposalController` signal, which cannot resurrect scheduling;
   *  - **the re-arm is bound to the generation that owned the original tick** (SM-199, R2): if the
   *    host stops+restarts (arming a fresh timer for the new generation) while this tick is still
   *    processing, the obsolete callback's {@link rearm} sees its generation is no longer current and
   *    does not cancel or replace the newer lifecycle's valid timer.
   *
   * Synchronous delivery is NOT a supported contract (the `schedule` handle is an opaque token known
   * only after `schedule` returns). Defensively — not as a supported mode — ownership is published
   * only if the generation is unchanged when `schedule` returns: if a misbehaving host delivers the
   * callback synchronously and a reentrant stop+restart has already armed a newer timer, this arm
   * releases its own (superseded) handle rather than overwriting the newer lifecycle's timer.
   */
  private arm(): void {
    if (this.intervalMs <= 0 || !this.started || this.disposed) return;
    this.clearTimer();
    const armedGeneration = this.generation;
    const callback = (): void => {
      // Duplicate delivery: this exact callback already fired (consumed) — ignore the re-delivery.
      if (this.armedCallback !== callback) return;
      this.armedCallback = null;
      // A callback from an obsolete generation (a timer that fired across a stop()/start(), or a
      // re-delivered callback of an already-consumed handle) must neither run a pass, clear the
      // CURRENT timer slot, nor re-arm into the new generation — it simply returns.
      if (armedGeneration !== this.generation) return;
      this.timer = null; // this handle has fired → release ownership before doing any work
      if (!this.started || this.disposed) return; // a stale generation must not run or re-arm
      // Capture the OWNING generation before running passes: a synchronous host callback inside
      // tick() may stop+restart the scheduler (arming a fresh timer for a new generation). Bind the
      // re-arm to this owning generation so an obsolete tick never cancels/replaces the newer timer.
      this.tick(armedGeneration);
      this.rearm(armedGeneration);
    };
    this.armedCallback = callback;
    const handle = this.schedule(this.intervalMs, callback);
    // Publish the handle ONLY if no lifecycle transition happened while `schedule` ran. Under the
    // supported asynchronous contract this always holds (schedule only returns its opaque handle).
    // If a host misbehaved and synchronously delivered `callback` (unsupported), a reentrant
    // stop/restart may already have armed a newer lifecycle's timer; do not overwrite it — release
    // our now-superseded handle instead and leave ownership to the winner.
    if (armedGeneration === this.generation && this.started && !this.disposed) {
      this.timer = handle;
    } else if (handle !== null && handle !== undefined) {
      this.cancelFn(handle);
    }
  }
  /**
   * Re-arm after a tick, containing a scheduling failure (SM-199, Finding C). The fired handle was
   * already released, so the scheduler owns no timer here. A re-arm is only attempted while the
   * tick's OWNING generation is still the current lifecycle; an obsolete tick never re-arms into a
   * newer generation. If `schedule` throws we record a truthfully-`skipped` outcome in the existing
   * bounded {@link log} (no new public diagnostics API) and leave the scheduler owning no timer,
   * rather than letting the throw escape the timer callback (where it would surface as an uncaught
   * exception and leave ownership ambiguous). The initial arm in {@link start} intentionally
   * propagates a throw instead, so a misconfigured scheduler fails loudly at start.
   *
   * @param owningGeneration the generation that owned the timer whose callback is re-arming.
   */
  private rearm(owningGeneration: number): void {
    if (owningGeneration !== this.generation || this.disposed || !this.started) return;
    try {
      this.arm();
    } catch {
      // Contain the failure in the existing bounded diagnostics log by recording a truthful
      // (skipped) outcome — no ownership leaks and no uncaught throw escapes the timer callback.
      const errorIdentity = this.targets.find((t) => t.auto !== false)?.identity;
      if (errorIdentity) this.record({ identity: errorIdentity, outcome: 'skipped', reason: 'schedule-error' });
      this.timer = null;
    }
  }

  /**
   * Release the owned timer, if any. Ownership is invalidated **before** calling the external
   * {@link cancel} (SM-199, R2): a reentrant `stop`/`dispose`/`start` triggered synchronously from
   * inside `cancel` therefore cannot observe, clear, or replace a newer lifecycle's timer through
   * this slot — the slot is already `null`, and the armed-callback identity is already disarmed, so a
   * cancel that re-enters the lifecycle sees no owned handle to clobber.
   */
  private clearTimer(): void {
    // Invalidate ownership BEFORE external cancellation so a reentrant lifecycle cannot overwrite a
    // newer timer via this (already-released) slot.
    const handle = this.timer;
    this.timer = null;
    this.armedCallback = null;
    if (handle !== null) this.cancelFn(handle);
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
