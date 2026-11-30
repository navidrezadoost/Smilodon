/**
 * W1-R5B — Render scheduling ownership.
 *
 * Owns the render-cycle generation lifecycle for a single EnhancedSelect host:
 *
 *   - monotonic render-cycle generations,
 *   - pending waiter promises (resolved when a cycle completes or is superseded),
 *   - per-waiter timeout resources (auto-fail after a bound),
 *   - supersession (advancing the current generation fails older waiters),
 *   - completion recording,
 *   - deterministic cleanup of timers and waiters.
 *
 * It does NOT own DOM realization, plan derivation, virtualization, or ARIA —
 * only the scheduling bookkeeping. DOM-mounting chunk schedules remain driven by
 * the host's lifecycle-frame helper (`_requestLifecycleFrame`); this class is the
 * single authority for *whether a cycle is still current* and *when/if its
 * waiters settle*.
 *
 * Invariants:
 *   - A superseded cycle resolves `false` and can never later resolve `true`.
 *   - Completion is monotonic: `_completedRenderCycleId` never decreases.
 *   - Once a waiter settles (or times out), its timeout resource is released.
 *   - `reset()` fails every outstanding waiter and clears all timers (used on
 *     disconnect so a disconnected host retains no scheduled work).
 */

export interface RenderSchedulerOptions {
  /** Max lifetime (ms) a waiter may wait before auto-failing. Default 120_000. */
  waiterTimeoutMs?: number;
}

const DEFAULT_WAITER_TIMEOUT_MS = 120_000;

export interface BeginCycleResult {
  id: number;
  /** The id of the generation that was current immediately before this call. */
  previousId: number;
}

export class RenderScheduler {
  private currentId = 0;
  private completedId = 0;
  /**
   * Multiple consumers may wait on the same render-cycle id (e.g. the snapshot
   * projector plus another settlement listener). Each id therefore maps to a
   * *set* of resolvers, not a single resolver, so concurrent waiters cannot
   * overwrite or strand one another (W1-R14C / R14B-F01).
   */
  private readonly waiters = new Map<number, Set<(completed: boolean) => void>>();
  /**
   * One timeout handle per waiter (not per id), keyed together with a stable
   * per-id slot so each waiter's timer is released independently.
   */
  private readonly waiterTimeouts = new Map<number, Set<number>>();
  private readonly waiterTimeoutMs: number;

  constructor(options: RenderSchedulerOptions = {}) {
    this.waiterTimeoutMs = options.waiterTimeoutMs ?? DEFAULT_WAITER_TIMEOUT_MS;
  }

  /** Current active render-cycle generation id. */
  get current(): number {
    return this.currentId;
  }

  /** Highest generation that has completed successfully. */
  get completed(): number {
    return this.completedId;
  }

  /** True if `id` is still the active generation. */
  isCurrent(id: number): boolean {
    return id === this.currentId;
  }

  /**
   * Advance to a new generation. Any waiter registered for an older generation
   * is failed (resolved `false`), because that work is now superseded.
   */
  begin(): BeginCycleResult {
    const previousId = this.currentId;
    this.currentId += 1;
    this.resolvePending(false, this.currentId);
    return { id: this.currentId, previousId };
  }

  /**
   * Resolve when `id` completes, is superseded, or times out.
   * - already superseded → resolves `false` immediately,
   * - already completed → resolves `true` immediately,
   * - otherwise queues a waiter with a bounded timeout.
   */
  waitFor(id: number): Promise<boolean> {
    if (id < this.currentId) return Promise.resolve(false);
    if (id <= this.completedId) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      let slot = this.waiters.get(id);
      if (!slot) {
        slot = new Set();
        this.waiters.set(id, slot);
      }
      slot.add(resolve);
      let timers = this.waiterTimeouts.get(id);
      if (!timers) {
        timers = new Set();
        this.waiterTimeouts.set(id, timers);
      }
      const timeout = window.setTimeout(() => this.complete(id, false), this.waiterTimeoutMs);
      timers.add(timeout);
    });
  }

  /**
   * Record a completion state for `id` and settle its waiter (if any).
   * `completed=true` advances the completed watermark (monotonic).
   */
  complete(id: number, completed: boolean): void {
    if (completed) this.completedId = Math.max(this.completedId, id);
    const slot = this.waiters.get(id);
    const timers = this.waiterTimeouts.get(id);
    if (timers) {
      for (const timeout of timers) window.clearTimeout(timeout);
      this.waiterTimeouts.delete(id);
    }
    if (!slot) return;
    this.waiters.delete(id);
    for (const resolve of slot) resolve(completed);
  }

  /**
   * Settle every waiter older than `beforeId` with `completed`. By default all
   * outstanding waiters (used to fail everything on supersession/disconnect).
   */
  resolvePending(completed: boolean, beforeId = Number.POSITIVE_INFINITY): void {
    for (const [id, slot] of this.waiters) {
      if (id >= beforeId) continue;
      const timers = this.waiterTimeouts.get(id);
      if (timers) {
        for (const timeout of timers) window.clearTimeout(timeout);
        this.waiterTimeouts.delete(id);
      }
      this.waiters.delete(id);
      for (const resolve of slot) resolve(completed);
    }
  }

  /**
   * Full reset used on disconnect: advance the generation so any in-flight work
   * is superseded, and fail every outstanding waiter. Releases every timer.
   */
  reset(): void {
    this.currentId += 1;
    this.resolvePending(false);
  }

  /** Number of outstanding waiters (tests / diagnostics). */
  get pendingCount(): number {
    let count = 0;
    for (const slot of this.waiters.values()) count += slot.size;
    return count;
  }
}
