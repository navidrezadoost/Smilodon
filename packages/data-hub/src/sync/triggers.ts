/**
 * P05-W06 — Synchronization triggers.
 *
 * A {@link SyncTriggerScheduler} decides *when* to ask the {@link SyncCoordinator} to synchronize
 * a set of identities. It is a thin, framework-free scheduler — it does NOT download, apply, or
 * publish anything itself. Every trigger funnels into `coordinator.sync(...)`, which already
 * provides single-flight execution, access gating, retry/backoff and epoch fencing (ADR-013). The
 * scheduler's job is therefore narrow and safe:
 *
 *  - **Deduplicated cadence:** interval ticks, manual "refresh", regain-online, and SSE pushes for
 *    the same identity all collapse into one in-flight sync (the coordinator's single-flight map),
 *    so a burst of pushes never causes a burst of downloads.
 *  - **Access pre-filter (invariant #4):** before requesting a sync the scheduler checks the
 *    {@link AccessGate}; a trigger for a revoked/locked scope is dropped and reported, never sent.
 *  - **Offline guard (P05-W07):** when the host reports offline (via `isOnline`), non-reconnect
 *    triggers are dropped rather than attempted; the `online` cause is always allowed (reconnect).
 *  - **No eager work:** receiving a trigger never rebuilds search/nav; it only asks the coordinator
 *    to reconcile. Consumers learn about the resulting revision via {@link RevisionChangedSignal}
 *    (see {@link SyncTriggerSchedulerOptions.onCommitted}) and invalidate lazily.
 *  - **Deterministic:** the timer is injected (`schedule`/`cancel`, default `setTimeout`), so tests
 *    drive the clock explicitly and nothing runs on real wall-clock time.
 *
 * Framework-free, DOM-free, zero-`@smilodon/*`.
 */

import type { AccessGate } from '../access/access-gate';
import type { DatasetRef, DatasetRevision } from '../types';
import type { SyncCoordinator } from './coordinator';
import type { RevisionChangedSignal } from './revision-consistency';
import type { ChangeNotification } from './sse-notifications';
import type { SyncIdentity, SyncResult } from './types';

/** Where a trigger originated (diagnostics + policy decisions). */
export type TriggerCause = 'manual' | 'interval' | 'online' | 'sse' | 'initial';

/** A scheduled identity to keep fresh. */
export interface TriggerTarget {
  readonly identity: SyncIdentity;
  /** When true (default), the scheduler polls this identity on the interval. */
  readonly auto?: boolean;
}

export interface SyncTriggerSchedulerOptions {
  readonly coordinator: SyncCoordinator;
  readonly gate: AccessGate;
  /** The identities to keep fresh. Identities are unique by {@link syncIdentityKey}. */
  readonly targets: readonly TriggerTarget[];
  /** Interval between automatic polls (ms). `0` / undefined disables interval polling. */
  readonly intervalMs?: number;
  /** Whether to run one sync for every target immediately on {@link start}. Default: false. */
  readonly syncOnStart?: boolean;
  /**
   * Timer injection for deterministic tests. Default: setTimeout (returns a handle cancelable by
   * {@link cancel}). `schedule(delayMs, fn)` returns an opaque handle.
   */
  readonly schedule?: (delayMs: number, fn: () => void) => unknown;
  readonly cancel?: (handle: unknown) => void;
  /**
   * Called when a sync triggered by the scheduler commits OR validates (no-change). Use this to
   * forward the observed revision into a {@link RevisionChangedSignal} for lazy invalidation.
   */
  readonly onCommitted?: (identity: SyncIdentity, result: SyncResult) => void;
  /** Called whenever a trigger is dropped (scope not authorized, etc.). */
  readonly onSkipped?: (identity: SyncIdentity, cause: TriggerCause, reason: string) => void;
  /**
   * Connectivity predicate (P05-W07). When it returns `false` the scheduler treats the device as
   * offline: interval / sse / manual / initial triggers are dropped (recorded as `offline`) rather
   * than attempted, so an offline device does not hammer a dead network. The `online` cause is
   * ALWAYS allowed through (that is precisely the reconnect that flips us back). Default: online.
   */
  readonly isOnline?: () => boolean;
}

/** A concise record of one trigger decision (for diagnostics / tests). */
export interface TriggerRecord {
  readonly identity: SyncIdentity;
  readonly cause: TriggerCause;
  readonly outcome: 'requested' | 'skipped';
  readonly reason?: string;
}

const defaultSchedule = (delayMs: number, fn: () => void): unknown => setTimeout(fn, delayMs);
const defaultCancel = (handle: unknown): void => clearTimeout(handle as ReturnType<typeof setTimeout>);

export class SyncTriggerScheduler {
  private readonly coordinator: SyncCoordinator;
  private readonly gate: AccessGate;
  private readonly targets: readonly TriggerTarget[];
  private readonly intervalMs: number;
  private readonly syncOnStart: boolean;
  private readonly schedule: (delayMs: number, fn: () => void) => unknown;
  private readonly cancelFn: (handle: unknown) => void;
  private readonly onCommitted?: (identity: SyncIdentity, result: SyncResult) => void;
  private readonly onSkipped?: (identity: SyncIdentity, cause: TriggerCause, reason: string) => void;
  private readonly isOnline: () => boolean;

  private timer: unknown = null;
  private started = false;
  private disposed = false;
  /** Triggered-but-unsettled work started by the scheduler itself (interval/syncOnStart). */
  private readonly inFlight = new Set<Promise<unknown>>();

  /** Bounded diagnostics log of trigger decisions. */
  readonly log: TriggerRecord[] = [];
  /** Per-cause counts of requested triggers. */
  readonly stats: Record<TriggerCause, number> = { manual: 0, interval: 0, online: 0, sse: 0, initial: 0 };

  constructor(opts: SyncTriggerSchedulerOptions) {
    this.coordinator = opts.coordinator;
    this.gate = opts.gate;
    this.targets = opts.targets;
    this.intervalMs = Math.max(0, opts.intervalMs ?? 0);
    this.syncOnStart = opts.syncOnStart ?? false;
    this.schedule = opts.schedule ?? defaultSchedule;
    this.cancelFn = opts.cancel ?? defaultCancel;
    this.onCommitted = opts.onCommitted;
    this.onSkipped = opts.onSkipped;
    this.isOnline = opts.isOnline ?? (() => true);
  }

  get isStarted(): boolean {
    return this.started && !this.disposed;
  }

  /** Resolve once all scheduler-initiated work (interval / sync-on-start) has settled. */
  async settled(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.allSettled([...this.inFlight]);
    }
  }

  /** Start the scheduler: optionally sync-once, then begin interval polling. Idempotent. */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    if (this.syncOnStart) {
      for (const t of this.targets) this.track(this.trigger(t.identity, 'initial'));
    }
    this.armInterval();
  }

  /** Stop polling (in-flight attempts are NOT cancelled; use coordinator.cancelAll for that). */
  stop(): void {
    this.started = false;
    this.clearTimer();
  }

  /** Dispose: stop polling and release. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
  }

  /** A connectivity-regained event: sync every target once. */
  onOnline(): Promise<readonly SyncResult[]> {
    return this.runAll(this.targets.map((t) => () => this.trigger(t.identity, 'online')));
  }

  /** A manual refresh of one identity (by key) or all targets. */
  refresh(identity?: SyncIdentity): Promise<readonly SyncResult[]> {
    if (identity) return this.runAll([() => this.trigger(identity, 'manual')]);
    return this.runAll(this.targets.map((t) => () => this.trigger(t.identity, 'manual')));
  }

  /**
   * Handle an SSE change notification: trigger a sync for the matching target. The pushed
   * `revision` is a HINT only — we reconcile through the coordinator and let it decide. If no
   * target matches the notification's scope+dataset, it is a no-op (recorded as skipped).
   */
  onNotify(n: ChangeNotification): Promise<readonly SyncResult[]> {
    const match = this.targets.find(
      (t) => t.identity.scopeIdentity === n.scopeIdentity && t.identity.datasetKey === n.datasetKey,
    );
    if (!match) {
      this.record({
        identity: { scopeIdentity: n.scopeIdentity, datasetKey: n.datasetKey, definitionVersion: '?' },
        cause: 'sse',
        outcome: 'skipped',
        reason: 'no-matching-target',
      });
      return Promise.resolve([]);
    }
    return this.runAll([() => this.trigger(match.identity, 'sse')]);
  }

  private async runAll(runs: ReadonlyArray<() => Promise<SyncResult[]>>): Promise<readonly SyncResult[]> {
    const batches = await Promise.all(runs.map((run) => run()));
    const out: SyncResult[] = [];
    for (const batch of batches) out.push(...batch);
    return out;
  }

  /**
   * Run one trigger for an identity: access pre-filter, then single-flight sync via the
   * coordinator. Never rejects for expected failures (they resolve as `SyncResult`), and never
   * throws when the scheduler is stopped/disposed (returns an empty list).
   */
  async trigger(identity: SyncIdentity, cause: TriggerCause): Promise<SyncResult[]> {
    if (this.disposed) {
      this.record({ identity, cause, outcome: 'skipped', reason: 'disposed' });
      return [];
    }
    // Offline guard (P05-W07): do not attempt a network sync while offline, except on the explicit
    // reconnect (`online`) cause which is what flips us back to online in the first place.
    if (cause !== 'online' && !this.isOnline()) {
      this.record({ identity, cause, outcome: 'skipped', reason: 'offline' });
      this.onSkipped?.(identity, cause, 'offline');
      return [];
    }
    if (!this.gate.allows(identity.scopeIdentity)) {
      this.record({ identity, cause, outcome: 'skipped', reason: 'access-blocked' });
      this.onSkipped?.(identity, cause, 'access-blocked');
      return [];
    }
    this.record({ identity, cause, outcome: 'requested' });
    this.stats[cause] += 1;
    let result: SyncResult;
    try {
      result = await this.coordinator.sync(identity);
    } catch {
      // Coordinator only rejects when disposed; treat as a skip.
      this.onSkipped?.(identity, cause, 'coordinator-disposed');
      return [];
    }
    if (result.kind === 'committed' || result.kind === 'no-change') {
      this.onCommitted?.(identity, result);
    }
    return [result];
  }

  // ---------------------------------------------------------------------------

  private armInterval(): void {
    if (this.intervalMs <= 0 || !this.started || this.disposed) return;
    this.timer = this.schedule(this.intervalMs, () => {
      this.timer = null;
      if (!this.started || this.disposed) return;
      for (const t of this.targets) {
        if (t.auto === false) continue;
        this.track(this.trigger(t.identity, 'interval'));
      }
      this.armInterval();
    });
  }

  /** Track a fire-and-forget promise so {@link settled} can await it. */
  private track(p: Promise<unknown>): void {
    this.inFlight.add(p);
    void p.finally(() => this.inFlight.delete(p));
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      this.cancelFn(this.timer);
      this.timer = null;
    }
  }

  private record(rec: TriggerRecord): void {
    this.log.push(rec);
    // Bound memory: keep the most recent 256 decisions.
    if (this.log.length > 256) this.log.shift();
  }
}

// ---------------------------------------------------------------------------
// Wiring helper — connect a coordinator's commits to a RevisionChangedSignal.
// ---------------------------------------------------------------------------

/** Derive the dataset {@link DatasetRef} a sync identity refers to (drops the definition version). */
export function identityToRef(identity: SyncIdentity): DatasetRef {
  return { scopeIdentity: identity.scopeIdentity, datasetKey: identity.datasetKey };
}

/**
 * Build an `onCommitted` callback that observes the committed/validated revision for an identity
 * into a {@link RevisionChangedSignal}. Only ADVANCING revisions fire subscribers, so this never
 * causes repeated invalidation for identical (no-change) polls.
 */
export function observeRevisionOnCommit(
  signal: RevisionChangedSignal,
): (identity: SyncIdentity, result: SyncResult) => void {
  return (identity, result) => {
    const revision: DatasetRevision | null =
      result.kind === 'committed' || result.kind === 'no-change' ? result.datasetRevision : null;
    if (revision === null) return;
    signal.observe(identityToRef(identity), revision);
  };
}
