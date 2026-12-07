/**
 * P01 / WS6 — transport / sync-adjacent primitives (ADR-006/007 candidates).
 *
 * Testable, deterministic primitives:
 *   - BoundedQueue     : bounded queue with explicit backpressure (no unbounded growth)
 *   - CoalescedValidator: coalesces concurrent session validations into one flight,
 *                         with a bounded cache TTL window
 *   - isStrictlyOnline : policy mode resolution (strict-online vs bounded-offline)
 *
 * The network transport itself is a host-authenticated interface (see ADR-006);
 * this spike proves the queue/backpressure + coalescing semantics that surround it.
 */

// ---------------- Bounded queue with backpressure ----------------

export type EnqueueResult = 'accepted' | 'backpressured' | 'dropped';

export class BoundedQueue<T> {
  private readonly items: T[] = [];
  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) throw new RangeError('capacity must be > 0');
  }

  get size(): number {
    return this.items.length;
  }
  get isFull(): boolean {
    return this.items.length >= this.capacity;
  }

  /**
   * Enqueue. When full:
   *  - policy 'backpressure' => returns 'backpressured' (caller must wait).
   *  - policy 'drop-oldest'  => drops the oldest and accepts (for transient telemetry).
   */
  enqueue(item: T, policy: 'backpressure' | 'drop-oldest' = 'backpressure'): EnqueueResult {
    if (this.isFull) {
      if (policy === 'drop-oldest') {
        this.items.shift();
        this.items.push(item);
        return 'dropped';
      }
      return 'backpressured';
    }
    this.items.push(item);
    return 'accepted';
  }

  dequeue(): T | undefined {
    return this.items.shift();
  }

  drain(): T[] {
    const out = this.items.splice(0, this.items.length);
    return out;
  }
}

// ---------------- Coalesced session validation ----------------

export interface SessionValidator {
  /** Validate a token; returns true if still authorized. */
  validate(token: string): Promise<boolean>;
}

/**
 * Coalesces concurrent validations for the SAME token into one flight, and
 * caches the result for `ttlMs`. Different tokens get independent flights.
 * This prevents a burst of queued requests from each re-validating the session.
 */
export class CoalescedValidator {
  private inflight = new Map<string, Promise<boolean>>();
  private cache = new Map<string, { ok: boolean; at: number }>();
  constructor(
    private readonly inner: SessionValidator,
    private readonly ttlMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async validate(token: string): Promise<boolean> {
    const cached = this.cache.get(token);
    if (cached && this.now() - cached.at <= this.ttlMs) return cached.ok;

    const existing = this.inflight.get(token);
    if (existing) return existing;

    const flight = this.inner
      .validate(token)
      .then((ok) => {
        this.cache.set(token, { ok, at: this.now() });
        return ok;
      })
      .finally(() => {
        this.inflight.delete(token);
      });
    this.inflight.set(token, flight);
    return flight;
  }
}

// ---------------- Policy mode ----------------

export type OfflinePolicy = 'strict-online' | 'bounded-offline';

export interface OfflineModeConfig {
  readonly policy: OfflinePolicy;
  /** For bounded-offline: max staleness (ms) before reads are refused. */
  readonly maxStalenessMs?: number;
}

/**
 * Decide whether a read may be served from cache given last-sync time.
 * strict-online  => never serve stale cache (must be online & fresh).
 * bounded-offline => serve cache within maxStalenessMs; otherwise refuse.
 */
export function mayServeFromCache(
  cfg: OfflineModeConfig,
  lastSyncAt: number,
  now: number,
): { allowed: boolean; reason: string } {
  if (cfg.policy === 'strict-online') {
    return { allowed: false, reason: 'strict-online requires live data' };
  }
  const max = cfg.maxStalenessMs ?? 0;
  const age = now - lastSyncAt;
  if (age <= max) return { allowed: true, reason: `cache age ${age}ms <= ${max}ms` };
  return { allowed: false, reason: `cache stale (${age}ms > ${max}ms)` };
}
