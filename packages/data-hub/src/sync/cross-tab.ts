/**
 * P06-S1 — Cross-Tab Coordination Foundation.
 *
 * Multiple browser tabs (and workers) share one IndexedDB origin. This module adds the
 * *coordination* layer so tabs behave as one logical client, **without ever owning persisted data**
 * (contract CO-1): IndexedDB stays the single source of truth, and every durable decision is
 * re-validated against it inside the persistence transaction (ADR-013 generation CAS, ADR-014
 * active-pointer guard). Coordination only *reduces* wasted work and races.
 *
 * Three cooperating primitives, each independently optional and safely degradable:
 *
 *  1. {@link TabLocks} — a thin wrapper over `navigator.locks` (Web Locks) for short, per-identity
 *     exclusive sections (`sm:publish`, `sm:gc`) and leadership markers (`sm:leader`). If Web Locks
 *     is unavailable, it degrades to a pass-through that runs the callback directly: still **correct**
 *     (the in-transaction CAS is the load-bearing guarantee), merely less serialized.
 *
 *  2. {@link RevisionChannel} — a `BroadcastChannel` wrapper emitting **advisory** hints
 *     (`revision-committed`, `revisions-reclaimed`, `leader-changed`, `access-invalidated`). A
 *     receiver MUST verify against IDB before acting; a message never proves a commit. If
 *     `BroadcastChannel` is unavailable, it is a no-op (resume-time reconciliation is the safety net).
 *
 *  3. {@link LeaseRegistry} — the `isLeaseLive(scope, dataset, revision)` contract consumed by GC
 *     (ADR-014 §3). A lease is best-effort and **shortens** the safety margin but never lengthens it;
 *     `'unknown'` lease state always falls back to the time-based retention floor (fail-safe).
 *
 * Everything takes injectable dependencies (`locks`, `channelFactory`, `now`) so it is exercised in
 * Node tests with fakes and in the browser with the real APIs.
 */
import type { DatasetRevision } from '../types';

// ---------------------------------------------------------------------------
// Web Locks wrapper
// ---------------------------------------------------------------------------

/** The subset of `LockManager` this module uses. `null` ⇒ degrade to pass-through. */
export interface LockManagerLike {
  request<T>(
    name: string,
    options: {
      readonly mode?: 'exclusive' | 'shared';
      readonly ifAvailable?: boolean;
      readonly signal?: AbortSignal;
    },
    callback: (lock: unknown) => Promise<T>,
  ): Promise<T>;
}

export type CoordinationMode = 'web-locks' | 'degraded';

/**
 * Namespaced Web Locks helper. Lock names are derived from the sync identity so unrelated datasets
 * never contend. All acquisitions release on completion (and abort via `signal`), so a disposed tab
 * never leaks a lock.
 */
export class TabLocks {
  constructor(
    private readonly locks: LockManagerLike | null,
    private readonly identity: string,
  ) {}

  get mode(): CoordinationMode {
    return this.locks ? 'web-locks' : 'degraded';
  }

  private lockName(kind: 'leader' | 'publish' | 'gc'): string {
    return `sm:${kind}:${this.identity}`;
  }

  /**
   * Run `fn` while holding an **exclusive** lock named `kind` for this identity. With Web Locks this
   * serializes across tabs; without it, `fn` runs directly (correct, just unserialized). The lock is
   * released when `fn` settles or `signal` aborts.
   */
  async exclusive<T>(
    kind: 'publish' | 'gc',
    fn: () => Promise<T>,
    opts: { readonly signal?: AbortSignal } = {},
  ): Promise<T> {
    if (!this.locks) return fn();
    return this.locks.request(this.lockName(kind), { mode: 'exclusive', signal: opts.signal }, () =>
      fn(),
    );
  }

  /**
   * Run `fn` while holding a **shared** lock (`sm:read`) — advisory: lets GC observe an in-progress
   * pinned read. Degrades to running `fn` directly.
   */
  async shared<T>(fn: () => Promise<T>, opts: { readonly signal?: AbortSignal } = {}): Promise<T> {
    if (!this.locks) return fn();
    return this.locks.request(
      `sm:read:${this.identity}`,
      { mode: 'shared', signal: opts.signal },
      () => fn(),
    );
  }

  /**
   * Attempt to become the (single) leader for this identity **without blocking**: resolves
   * `{ leader: true, result }` if the exclusive `sm:leader` lock was free and `fn` ran, else
   * `{ leader: false }`. Never waits on another tab — leadership is a *marker*, never a lock held
   * across network I/O (P06-S1 W02 rule 1). Without Web Locks, every caller is trusted as leader
   * (single-tab semantics: correct, just unserialized).
   */
  async withLeadership<T>(
    fn: () => Promise<T>,
    opts: { readonly signal?: AbortSignal } = {},
  ): Promise<{ readonly leader: boolean; readonly result?: T }> {
    if (!this.locks) {
      const result = await fn();
      return { leader: true, result };
    }
    let acquired = false;
    let result: T | undefined;
    await this.locks.request(
      this.lockName('leader'),
      { mode: 'exclusive', ifAvailable: true, signal: opts.signal },
      async (lock) => {
        if (lock === null) return; // ifAvailable: another tab holds leadership
        acquired = true;
        result = await fn();
      },
    );
    return acquired ? { leader: true, result } : { leader: false };
  }
}

// ---------------------------------------------------------------------------
// BroadcastChannel (advisory) wrapper
// ---------------------------------------------------------------------------

export type CoordinationMessage =
  | {
      readonly type: 'revision-committed';
      readonly datasetKey: string;
      readonly revision: DatasetRevision;
      readonly generation: number;
      readonly originTabId: string;
      readonly at: number;
    }
  | {
      readonly type: 'revisions-reclaimed';
      readonly datasetKey: string;
      readonly revisions: DatasetRevision[];
      readonly at: number;
    }
  | {
      readonly type: 'leader-changed';
      readonly datasetKey: string;
      readonly leaderTabId: string;
      readonly at: number;
    }
  | {
      readonly type: 'access-invalidated';
      readonly epoch: number;
      readonly at: number;
    };

/** Minimal `BroadcastChannel` shape (matches the platform API). */
export interface BroadcastChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((ev: { data: unknown }) => void) | null;
}

export type ChannelFactory = (name: string) => BroadcastChannelLike;

/**
 * Advisory notification channel (P06-S1 W03). Messages are **hints**, never authority: a receiver
 * must re-read IDB before acting. The channel is one-per-origin-scope (`sm:revisions:<scope>`);
 * messages carry `datasetKey` so one channel serves the whole scope.
 */
export class RevisionChannel {
  private readonly bc: BroadcastChannelLike | null;

  constructor(
    channelFactory: ChannelFactory | null,
    private readonly scopeIdentity: string,
    private readonly tabId: string,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.bc = channelFactory ? channelFactory(`sm:revisions:${scopeIdentity}`) : null;
  }

  get available(): boolean {
    return this.bc !== null;
  }

  /** Subscribe to advisory messages. Returns an unsubscribe function. */
  subscribe(handler: (msg: CoordinationMessage) => void): () => void {
    if (!this.bc) return () => undefined;
    const onmessage = (ev: { data: unknown }) => {
      const msg = ev.data as CoordinationMessage | undefined;
      if (msg && typeof msg === 'object' && typeof (msg as { type?: unknown }).type === 'string') {
        handler(msg);
      }
    };
    this.bc.onmessage = onmessage;
    return () => {
      if (this.bc) this.bc.onmessage = null;
    };
  }

  // ---- emit helpers (advisory) --------------------------------------------

  emitRevisionCommitted(datasetKey: string, revision: DatasetRevision, generation: number): void {
    this.post({
      type: 'revision-committed',
      datasetKey,
      revision,
      generation,
      originTabId: this.tabId,
      at: this.now(),
    });
  }

  emitRevisionsReclaimed(datasetKey: string, revisions: DatasetRevision[]): void {
    this.post({ type: 'revisions-reclaimed', datasetKey, revisions, at: this.now() });
  }

  emitLeaderChanged(datasetKey: string, leaderTabId: string): void {
    this.post({ type: 'leader-changed', datasetKey, leaderTabId, at: this.now() });
  }

  emitAccessInvalidated(epoch: number): void {
    this.post({ type: 'access-invalidated', epoch, at: this.now() });
  }

  close(): void {
    this.bc?.close();
  }

  private post(msg: CoordinationMessage): void {
    this.bc?.postMessage(msg);
  }
}

// ---------------------------------------------------------------------------
// Lease registry (ADR-014 §3)
// ---------------------------------------------------------------------------

export interface LeaseEntry {
  readonly scopeIdentity: string;
  readonly datasetKey: string;
  readonly revision: DatasetRevision;
  /** Absolute expiry (ms). A lease is live only while `now < expiresAt`. */
  readonly expiresAt: number;
  readonly tabId: string;
}

/**
 * Best-effort, in-memory lease registry (per tab). A tab that pins a revision registers a short
 * lease and renews it while the pin is held; {@link isLeaseLive} answers GC's
 * `isLeaseLive(scope, dataset, revision): boolean | 'unknown'` probe.
 *
 * **Fail-safe by construction:** a lease is only ever *local* knowledge. GC in another tab cannot
 * read this registry, so its probe always resolves `'unknown'` and falls back to the time-based
 * retention floor. This registry exists so a *co-located* GC pass (same tab) can honor a live lease,
 * and so P06 can later mirror leases to a shared channel. It never weakens the retention floor.
 */
export class LeaseRegistry {
  private readonly leases = new Map<string, LeaseEntry>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  private key(scope: string, dataset: string, revision: DatasetRevision): string {
    return `${scope}\u0000${dataset}\u0000${String(revision)}`;
  }

  /** Register (or renew) a lease for `revision`, live for `ttlMs`. Returns a release function. */
  acquire(
    scopeIdentity: string,
    datasetKey: string,
    revision: DatasetRevision,
    ttlMs: number,
    tabId: string,
  ): () => void {
    const k = this.key(scopeIdentity, datasetKey, revision);
    this.leases.set(k, {
      scopeIdentity,
      datasetKey,
      revision,
      expiresAt: this.now() + Math.max(0, ttlMs),
      tabId,
    });
    return () => {
      this.leases.delete(k);
    };
  }

  /**
   * GC probe. Returns `true` while a live (unexpired) lease exists for the revision, else `false`
   * (a definitive "no live lease" answer). Expired leases are pruned. This is the *co-located* view;
   * a cross-tab GC treats absence here as `'unknown'` (see {@link probeOrUnknown}).
   */
  isLeaseLive(scopeIdentity: string, datasetKey: string, revision: DatasetRevision): boolean {
    const k = this.key(scopeIdentity, datasetKey, revision);
    const e = this.leases.get(k);
    if (!e) return false;
    if (this.now() >= e.expiresAt) {
      this.leases.delete(k);
      return false;
    }
    return true;
  }

  /** All currently live leases (diagnostics/tests). */
  snapshot(): LeaseEntry[] {
    const out: LeaseEntry[] = [];
    for (const [k, e] of this.leases) {
      if (this.now() >= e.expiresAt) this.leases.delete(k);
      else out.push(e);
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Facade
// ---------------------------------------------------------------------------

export interface CrossTabOptions {
  readonly scopeIdentity: string;
  /** Sync identity (scope┆dataset┆definitionVersion) — namespaces the Web Locks. */
  readonly identity: string;
  /** A stable per-tab id (for message attribution / diagnostics). */
  readonly tabId: string;
  /** Web Locks manager (navigator.locks), or `null` to degrade. */
  readonly locks?: LockManagerLike | null;
  /** BroadcastChannel factory, or `null` to degrade. */
  readonly channelFactory?: ChannelFactory | null;
  readonly now?: () => number;
}

/**
 * Bundled cross-tab coordinator for one sync identity. Build once per (tab, identity); dispose on
 * unload. All three primitives degrade independently and safely.
 */
export class CrossTabCoordinator {
  readonly locks: TabLocks;
  readonly channel: RevisionChannel;
  readonly leases: LeaseRegistry;

  constructor(private readonly opts: CrossTabOptions) {
    const now = opts.now ?? (() => Date.now());
    this.locks = new TabLocks(opts.locks ?? null, opts.identity);
    this.channel = new RevisionChannel(
      opts.channelFactory ?? null,
      opts.scopeIdentity,
      opts.tabId,
      now,
    );
    this.leases = new LeaseRegistry(now);
  }

  get tabId(): string {
    return this.opts.tabId;
  }

  get scopeIdentity(): string {
    return this.opts.scopeIdentity;
  }

  /** Coordination capability summary for hosts to surface. */
  capabilities(): { readonly locks: CoordinationMode; readonly channel: boolean } {
    return { locks: this.locks.mode, channel: this.channel.available };
  }

  dispose(): void {
    this.channel.close();
  }
}

/**
 * Detect the platform's Web Locks + BroadcastChannel from a global scope and build a coordinator.
 * Never throws: a missing capability degrades to the correct (less serialized / no-notification)
 * path.
 */
export function createCrossTab(
  opts: Omit<CrossTabOptions, 'locks' | 'channelFactory'> & {
    readonly scope?: unknown;
  },
): CrossTabCoordinator {
  const g = (opts.scope ?? globalThis) as Record<string, unknown>;
  const nav = g['navigator'] as { locks?: LockManagerLike } | undefined;
  const locks = nav && nav.locks ? nav.locks : null;
  const BC = g['BroadcastChannel'] as (new (name: string) => BroadcastChannelLike) | undefined;
  const channelFactory: ChannelFactory | null =
    typeof BC === 'function' ? (name: string) => new BC(name) : null;
  const { scope: _scope, ...rest } = opts;
  void _scope;
  return new CrossTabCoordinator({ ...rest, locks, channelFactory });
}
