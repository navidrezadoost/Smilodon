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
 *     `'unknown'` lease state always falls back to the time-based retention floor (fail-safe). Since
 *     SM-DH-GA-01 (B1) a tab may mirror its leases to peers via advisory heartbeats so a peer's GC can
 *     distinguish a live holder from a frozen one — still bounded, still never authoritative.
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
    }
  /**
   * (SM-DH-GA-01 · B1) Advisory lease heartbeat. A tab mirrors its live pin leases onto the shared
   * channel so a *peer* tab's GC can tell an actively-held revision (recent heartbeat) from one
   * whose holder has frozen/vanished (heartbeat stopped ⇒ the mirrored lease expires). This is a
   * HINT only: GC still re-validates against IDB and the mandatory retention floor; it can only ever
   * *lengthen* protection up to a bounded TTL, never shorten it.
   */
  | {
      readonly type: 'lease-heartbeat';
      readonly scopeIdentity: string;
      readonly tabId: string;
      readonly leases: ReadonlyArray<{
        readonly datasetKey: string;
        readonly revision: DatasetRevision;
        /** The holder's intended absolute expiry for this lease (the sender's clock). */
        readonly expiresAt: number;
      }>;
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

  /** (SM-DH-GA-01 · B1) Mirror this tab's currently-live pin leases onto the shared channel. */
  emitLeaseHeartbeat(
    scopeIdentity: string,
    leases: ReadonlyArray<{
      readonly datasetKey: string;
      readonly revision: DatasetRevision;
      readonly expiresAt: number;
    }>,
  ): void {
    this.post({ type: 'lease-heartbeat', scopeIdentity, tabId: this.tabId, leases, at: this.now() });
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
 * A peer tab's lease as observed through the advisory heartbeat channel. Tracks BOTH the holder's
 * intended expiry (the sender's clock) AND when WE last heard from that holder (our own clock), so
 * a *frozen* holder (heartbeats stop) expires on OUR clock even if its last claim was far out.
 */
interface PeerLease {
  readonly expiresAt: number;
  /** Our clock at the moment we last received a heartbeat claiming this lease. */
  readonly observedAt: number;
}

/**
 * Best-effort lease registry (per tab). A tab that pins a revision registers a short lease and
 * (optimistically) renews it while the pin is held; {@link isLeaseLive} answers GC's co-located
 * `isLeaseLive(scope, dataset, revision)` probe.
 *
 * **Cross-tab liveness (SM-DH-GA-01 · B1).** A naive per-tab registry leaves cross-tab GC blind:
 * another tab cannot see this one's leases, so it falls back to the retention floor and a *frozen*
 * holder could pin a revision until the window elapses, while a *healthy* holder gets no credit at
 * all. To distinguish the two, the registry can mirror its live leases onto the shared
 * {@link RevisionChannel} as periodic heartbeats ({@link startHeartbeat}). A peer's GC then sees a
 * recent heartbeat as `true` (live) and a *lapsed* heartbeat as a definitive `false`.
 *
 * **Bounded, never authoritative, never pins forever.** A mirrored lease is honored only while
 * BOTH the holder's claimed expiry AND a bounded silence (`maxSilenceMs`, our clock) have not
 * passed — so a frozen/vanished tab can never pin a revision indefinitely: once its heartbeat
 * stops, the mirrored lease lapses after at most `maxSilenceMs`. Protection can therefore only be
 * *lengthened up to a bounded TTL*, never shortened below the mandatory retention floor. The
 * heartbeat is a timer-only, coalesced broadcast (no busy-poll) that is cancelled on
 * {@link stopHeartbeat}/{@link CrossTabCoordinator.dispose}. Cross-tab knowledge is still only a
 * hint — GC re-validates against IDB and the retention floor before deleting.
 */
export class LeaseRegistry {
  private readonly leases = new Map<string, LeaseEntry>();
  /** Leases heard from OTHER tabs (keyed identically), honored only while unconsumed + fresh. */
  private readonly peer = new Map<string, PeerLease>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private maxSilenceMs = 10_000;

  constructor(private readonly now: () => number = () => Date.now()) {}

  private key(scope: string, dataset: string, revision: DatasetRevision): string {
    return `${scope}\u0000${dataset}\u0000${String(revision)}`;
  }

  /**
   * Register a lease for `revision`, live for `ttlMs` from now. Returns a release function.
   * A pin that wants to stay protected across a long hold should periodically call
   * {@link renew} (bounded optimistic renewal) so a GC pass sees it as live.
   */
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
   * (B1) Optimistically renew a lease held by this tab — bump its expiry to `now + ttlMs`. Returns
   * `true` if a lease existed and was renewed, `false` if it already lapsed/was released (so the
   * holder knows the pin's protection window reopened and it must re-acquire). Renewal can only
   * extend up to `ttlMs` beyond *now*; it never resurrects a lease for a revision the caller no
   * longer owns (absent ⇒ false).
   */
  renew(
    scopeIdentity: string,
    datasetKey: string,
    revision: DatasetRevision,
    ttlMs: number,
  ): boolean {
    const k = this.key(scopeIdentity, datasetKey, revision);
    const e = this.leases.get(k);
    if (!e) return false;
    if (this.now() >= e.expiresAt) {
      this.leases.delete(k);
      return false;
    }
    this.leases.set(k, { ...e, expiresAt: this.now() + Math.max(0, ttlMs) });
    return true;
  }

  /**
   * GC probe (co-located). Returns `true` while a live (unexpired) local lease exists for the
   * revision, else `false`. Expired leases are pruned. This is the *same-tab* view; for a cross-tab
   * GC use {@link probe}.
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

  /**
   * (B1) Mirror this tab's currently-live leases onto the shared channel as one heartbeat message.
   * No-op-safe when the channel is absent. Coalesced to a single message carrying every live lease.
   */
  broadcast(channel: RevisionChannel, scopeIdentity: string): void {
    this.pruneExpired();
    const leases = [...this.leases.values()].map((e) => ({
      datasetKey: e.datasetKey,
      revision: e.revision,
      expiresAt: e.expiresAt,
    }));
    if (leases.length === 0) return;
    channel.emitLeaseHeartbeat(scopeIdentity, leases);
  }

  /**
   * (B1) Start a bounded, coalesced heartbeat: every `intervalMs` this tab broadcasts its live
   * leases. `maxSilenceMs` is how long a *peer* may go without a heartbeat before its mirrored
   * leases are treated as lapsed (must be ≥ `intervalMs`; it bounds how long a frozen tab can pin).
   * Idempotent: a second call replaces the timer. A timer-only cadence (no busy-poll); the caller
   * MUST {@link stopHeartbeat} (or dispose the {@link CrossTabCoordinator}) to release it.
   */
  startHeartbeat(
    channel: RevisionChannel,
    scopeIdentity: string,
    opts: { readonly intervalMs?: number; readonly maxSilenceMs?: number } = {},
  ): void {
    this.stopHeartbeat();
    const intervalMs = Math.max(1, Math.floor(opts.intervalMs ?? 5_000));
    this.maxSilenceMs = Math.max(intervalMs, Math.floor(opts.maxSilenceMs ?? intervalMs * 2));
    if (!channel.available) return; // degrade: no shared channel ⇒ nothing to mirror
    this.heartbeatTimer = setInterval(() => this.broadcast(channel, scopeIdentity), intervalMs);
    const t = this.heartbeatTimer as unknown as { unref?: () => void };
    t.unref?.(); // don't keep a Node process alive on account of a heartbeat timer
  }

  /** (B1) Stop the heartbeat timer (if running). Safe to call repeatedly. */
  stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /** (B1) Ingest a peer's heartbeat: replace that peer's claimed leases with the latest snapshot. */
  observeHeartbeat(msg: {
    readonly scopeIdentity: string;
    readonly leases: ReadonlyArray<{ datasetKey: string; revision: DatasetRevision; expiresAt: number }>;
  }): void {
    const observedAt = this.now();
    for (const l of msg.leases) {
      this.peer.set(this.key(msg.scopeIdentity, l.datasetKey, l.revision), {
        expiresAt: l.expiresAt,
        observedAt,
      });
    }
  }

  /**
   * (B1) Cross-tab GC probe: `true` if a *peer* holds a live (fresh, unexpired) mirrored lease,
   * `false` if the peer's heartbeat has lapsed, else `'unknown'` (no knowledge ⇒ fall back to the
   * retention floor). Never returns `false` on mere absence — absence is `'unknown'` (fail-safe:
   * ADR-014 then waits the mandatory window, so it can never shorten protection).
   */
  probe(
    scopeIdentity: string,
    datasetKey: string,
    revision: DatasetRevision,
  ): boolean | 'unknown' {
    // A local lease is authoritative for our own tab.
    if (this.isLeaseLive(scopeIdentity, datasetKey, revision)) return true;
    const k = this.key(scopeIdentity, datasetKey, revision);
    const p = this.peer.get(k);
    if (!p) return 'unknown';
    const t = this.now();
    const holderAlive = t < p.expiresAt && t - p.observedAt < this.maxSilenceMs;
    if (holderAlive) return true;
    // The holder's claim has lapsed (expired or silent): the mirrored lease no longer protects.
    this.peer.delete(k);
    return false;
  }

  private pruneExpired(): void {
    for (const [k, e] of this.leases) {
      if (this.now() >= e.expiresAt) this.leases.delete(k);
    }
  }

  /** All currently live local leases (diagnostics/tests). */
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
  private heartbeatUnsub: (() => void) | null = null;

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

  /**
   * (SM-DH-GA-01 · B1) Start mirroring this tab's live leases to peers and ingest peers' heartbeats.
   * A peer's lapsed heartbeat (frozen/closed tab) is treated as a definitive "not live" by
   * {@link gcLeaseProbe}, but only after a bounded `maxSilenceMs`, so a frozen tab can never pin a
   * revision forever. The heartbeat is cancelled by {@link dispose}.
   */
  enableLeaseHeartbeats(opts: { readonly intervalMs?: number; readonly maxSilenceMs?: number } = {}): void {
    const unsub = this.channel.subscribe((msg) => {
      if (msg.type === 'lease-heartbeat' && msg.scopeIdentity === this.scopeIdentity) {
        this.leases.observeHeartbeat(msg);
      }
    });
    this.heartbeatUnsub = unsub;
    this.leases.startHeartbeat(this.channel, this.scopeIdentity, opts);
  }

  /** (SM-DH-GA-01 · B1) Stop mirroring leases and release the heartbeat timer. */
  disableLeaseHeartbeats(): void {
    this.leases.stopHeartbeat();
    if (this.heartbeatUnsub) {
      this.heartbeatUnsub();
      this.heartbeatUnsub = null;
    }
  }

  /**
   * (SM-DH-GA-01 · B1) The cross-tab lease probe to hand to GC (`ReclaimOptions.isLeaseLive`): a live
   * local or peer lease ⇒ `true`; a lapsed peer lease ⇒ `false`; no knowledge ⇒ `'unknown'` (ADR-014
   * then waits the mandatory retention floor). Never shortens protection below the floor.
   */
  gcLeaseProbe(): (scopeIdentity: string, datasetKey: string, revision: DatasetRevision) => boolean | 'unknown' {
    return (scopeIdentity, datasetKey, revision) =>
      this.leases.probe(scopeIdentity, datasetKey, revision);
  }

  dispose(): void {
    this.disableLeaseHeartbeats();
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
