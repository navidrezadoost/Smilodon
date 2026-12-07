/**
 * P06-S2 — Leader Failover & Frozen-Tab Recovery.
 *
 * Builds **on** the P06-S1 cross-tab foundation (`TabLocks` / `RevisionChannel` / `LeaseRegistry`);
 * it does **not** introduce a second coordination subsystem. P06-S1 proved short, non-blocking
 * exclusivity (`withLeadership` is a one-shot probe). P06-S2 adds the *lifecycle* concerns that a
 * long-lived leadership role needs:
 *
 *  1. {@link LeaderStateMachine} — an explicit leader lifecycle so a tab is never ambiguously "the
 *     leader": `follower → candidate → leader → relinquishing → (suspended) → disposed`.
 *
 *  2. {@link LeaderEpoch} — a **persisted, monotonic fencing generation** in `meta`
 *     (`metaLeaderKey`) that a tab must hold to *act* as leader. It is independent of — and in
 *     addition to — the Web Locks serialization. A former leader that was frozen, suspended, or
 *     descheduled while another tab took over holds a **stale epoch**; any leader-only action is
 *     fenced (rejected) when it presents a stale epoch. This is what makes a *stale leader* unable
 *     to corrupt state even if its Web Lock was silently lost (browser heuristics may release a lock
 *     held by a frozen page).
 *
 *  3. {@link LeaderCoordinator} — ties the state machine, the Web Lock, the persisted epoch, the
 *     authorization epoch (from `AccessGate`), and the advisory channel into one lifecycle:
 *     `tryAcquireLeadership` (become leader), `validate` (still leader?), `authorizeLeadership`
 *     (guard a leader-only action), `relinquish` (clean handoff), `suspend`/`resumeLeadership`
 *     (frozen-tab recovery), and `dispose`.
 *
 * **Safety model (why a stale leader is harmless):** the Web Locks `sm:leader` marker is a
 * *hint* that reduces races; the **persisted epoch** is the load-bearing fence. A leader-only action
 * (e.g. a GC pass) must pass {@link LeaderCoordinator.authorizeLeadership} — which re-reads the
 * persisted epoch inside a short transaction and rejects if it differs from the epoch the tab was
 * granted. ADR-014's in-transaction active-pointer guard remains the ultimate backstop, so even a
 * fenced-out GC cannot delete the active revision.
 *
 * **No long-held lock across network I/O** (P06-S1 W02 rule 1, carried forward): leadership is a
 * *marker* + *epoch*, not a Web Lock held for the whole leader term. The Web Lock is acquired only to
 * *decide* leadership and is released immediately; the epoch makes that decision durable.
 */
import type { DatasetRevision, DatasetRef } from '../types';
import { STORE_META, metaLeaderKey } from '../storage/schema';
import type { RevisionChannel, TabLocks } from './cross-tab';

// ---------------------------------------------------------------------------
// Lifecycle state machine
// ---------------------------------------------------------------------------

/**
 * Explicit leader lifecycle state (P06-S2). Distinct states make the otherwise-ambiguous "is this
 * tab the leader?" question answerable at any instant, and make frozen-tab recovery expressible.
 */
export type LeaderState =
  | 'follower' // not leader; never has been (or fully relinquished)
  | 'candidate' // actively attempting to acquire leadership
  | 'leader' // holds a current, validated epoch
  | 'relinquishing' // voluntarily stepping down (handoff in progress)
  | 'suspended' // was leader, tab was frozen/backgrounded; must re-validate before acting again
  | 'disposed'; // terminal; no further transitions allowed

const ALLOWED_TRANSITIONS: Readonly<Record<LeaderState, readonly LeaderState[]>> = {
  follower: ['candidate', 'disposed'],
  candidate: ['leader', 'follower', 'disposed'],
  leader: ['relinquishing', 'suspended', 'follower', 'disposed'],
  relinquishing: ['follower', 'disposed'],
  // A suspended tab may resume to leader (if its epoch is still current) or drop to follower (if it
  // was fenced by a newer leader), or be disposed outright.
  suspended: ['leader', 'follower', 'relinquishing', 'disposed'],
  disposed: [],
};

export class LeaderStateError extends Error {
  constructor(
    readonly from: LeaderState,
    readonly to: LeaderState,
  ) {
    super(`illegal leader transition: ${from} → ${to}`);
    this.name = 'LeaderStateError';
  }
}

/**
 * A small, observable state machine. Every transition is validated against {@link ALLOWED_TRANSITIONS}
 * so an impossible sequence (e.g. `follower → leader` without a `candidate` phase, or any transition
 * out of `disposed`) throws rather than silently corrupting lifecycle bookkeeping.
 */
export class LeaderStateMachine {
  private current: LeaderState = 'follower';
  private readonly listeners = new Set<(next: LeaderState, prev: LeaderState) => void>();

  get state(): LeaderState {
    return this.current;
  }

  isLeader(): boolean {
    return this.current === 'leader';
  }

  /** Attempt `from → to`; throws {@link LeaderStateError} if illegal. Returns the new state. */
  transition(to: LeaderState): LeaderState {
    const from = this.current;
    if (from === to) return from; // idempotent no-op (legal)
    if (!ALLOWED_TRANSITIONS[from].includes(to)) {
      throw new LeaderStateError(from, to);
    }
    this.current = to;
    for (const l of this.listeners) l(to, from);
    return to;
  }

  /** True if `to` is reachable from the current state. */
  canTransition(to: LeaderState): boolean {
    return this.current === to || ALLOWED_TRANSITIONS[this.current].includes(to);
  }

  onTransition(listener: (next: LeaderState, prev: LeaderState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

// ---------------------------------------------------------------------------
// Persisted fencing epoch
// ---------------------------------------------------------------------------

/** A leadership grant: the tab's identity plus the fence+auth epochs it must present to act. */
export interface LeaderGrant {
  readonly tabId: string;
  /** Persisted monotonic leadership fencing generation (from `metaLeaderKey`). */
  readonly leaderEpoch: number;
  /** Authorization epoch observed when the grant was issued (from `AccessGate`). */
  readonly authEpoch: number;
}

/**
 * Persisted monotonic leadership fences, stored in the `meta` store (`metaLeaderKey`, additive; no
 * schema bump). Every new leader takes a strictly greater `leaderEpoch`; a former leader's older
 * epoch is thereby *stale* and rejected by {@link validate}.
 *
 * Implementation note: {@link bump} is a single read-modify-write transaction so two tabs racing to
 * bump cannot both read the same old value and write the same new value.
 */
export class LeaderEpoch {
  private readonly cache = new Map<string, number>();

  constructor(private readonly getDb: () => Promise<IDBDatabase>) {}

  private key(ref: DatasetRef): string {
    return metaLeaderKey(ref.datasetKey, ref.scopeIdentity);
  }

  /** Read the current persisted leader epoch for `ref` (0 if never set). */
  async read(ref: DatasetRef): Promise<number> {
    const db = await this.getDb();
    return new Promise<number>((resolve, reject) => {
      const tx = db.transaction([STORE_META], 'readonly');
      const req = tx.objectStore(STORE_META).get(this.key(ref));
      req.onsuccess = () => {
        const row = req.result as { id: string; value: number } | undefined;
        const v = row ? Number(row.value) || 0 : 0;
        this.cache.set(this.key(ref), v);
        resolve(v);
      };
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Bump the persisted epoch to `current + 1` and return the new value, in a single atomic
   * read-modify-write transaction. Two racing bumpers cannot both observe the same pre-image, so the
   * returned values are distinct and strictly increasing.
   */
  async bump(ref: DatasetRef): Promise<number> {
    const db = await this.getDb();
    const key = this.key(ref);
    return new Promise<number>((resolve, reject) => {
      const tx = db.transaction([STORE_META], 'readwrite');
      const store = tx.objectStore(STORE_META);
      const getReq = store.get(key);
      let next = 0;
      getReq.onsuccess = () => {
        const row = getReq.result as { id: string; value: number } | undefined;
        const cur = row ? Number(row.value) || 0 : 0;
        next = cur + 1;
        store.put({ id: key, value: next });
      };
      tx.oncomplete = () => {
        this.cache.set(key, next);
        resolve(next);
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('leader epoch bump aborted'));
    });
  }

  /**
   * Is `expected` still the current persisted epoch? Read inside a short transaction (the fence
   * check). Returns the current stored value and whether `expected` matches it (and `expected > 0`).
   */
  async validate(ref: DatasetRef, expected: number): Promise<{ current: number; valid: boolean }> {
    const db = await this.getDb();
    const key = this.key(ref);
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_META], 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => {
        const row = req.result as { id: string; value: number } | undefined;
        const current = row ? Number(row.value) || 0 : 0;
        this.cache.set(key, current);
        resolve({ current, valid: current === expected && expected > 0 });
      };
      req.onerror = () => reject(req.error);
    });
  }

  /** Last value read/bumped/validated locally (diagnostics; does not hit IDB). */
  lastKnown(ref: DatasetRef): number | undefined {
    return this.cache.get(this.key(ref));
  }
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/** A leader-only action presented a stale (or no longer current) leadership grant. */
export class StaleLeadershipError extends Error {
  constructor(
    readonly grantedEpoch: number,
    readonly currentEpoch: number,
  ) {
    super(`stale leadership: granted epoch ${grantedEpoch} != current ${currentEpoch}`);
    this.name = 'StaleLeadershipError';
  }
}

/** A leader-only action was attempted while the tab is not (and not resuming to) leader. */
export class NotLeaderError extends Error {
  constructor() {
    super('this tab is not the leader');
    this.name = 'NotLeaderError';
  }
}

// ---------------------------------------------------------------------------
// Coordinator
// ---------------------------------------------------------------------------

export interface LeaderCoordinatorOptions {
  readonly ref: DatasetRef;
  /** Stable per-tab id (for attribution and leadership identity). */
  readonly tabId: string;
  /** P06-S1 Web Locks wrapper (already namespaced to the identity). */
  readonly locks: TabLocks;
  /** P06-S1 advisory channel (carries `leader-changed`). */
  readonly channel: RevisionChannel;
  /** Access to the live IndexedDB handle (for the persisted epoch). */
  readonly getDb: () => Promise<IDBDatabase>;
  /** Current authorization epoch from the `AccessGate` (0 when locked). */
  readonly authEpoch: () => number;
  /** Clock (tests inject a controllable one). */
  readonly now?: () => number;
}

/**
 * Coordinates the full leader lifecycle for one `(scope, dataset)`:
 *
 *  - {@link tryAcquireLeadership}: non-blocking. Takes the `sm:leader` Web Lock **briefly** (the
 *    `ifAvailable` probe from P06-S1), and if it is free, bumps the persisted epoch and records a
 *    grant. Returns the grant, or `null` if another tab is leader.
 *  - {@link validate}: is this tab still leader *and* is its epoch current? Re-reads the persisted
 *    epoch (the fence). A frozen former leader that missed a takeover returns false here.
 *  - {@link authorizeLeadership}: guard a leader-only action; throws {@link StaleLeadershipError} /
 *    {@link NotLeaderError} if the grant is no longer valid. Also rejects if the authorization epoch
 *    changed (the app was re-locked) since the grant was issued.
 *  - {@link relinquish}: clean handoff — bumps the epoch one final time and announces
 *    `leader-changed`, so no successor is confused by this tab's stale epoch.
 *  - {@link suspend} / {@link resumeLeadership}: frozen-tab recovery. `suspend` moves to
 *    `suspended`; `resumeLeadership` re-validates the grant — if the epoch is still current it
 *    returns to `leader`, else it drops to `follower` (it was fenced while frozen).
 *
 * The Web Lock is **never** held across the leader term — only during {@link tryAcquireLeadership}'s
 * brief critical section. The persisted epoch, not the lock, is the load-bearing fence.
 */
export class LeaderCoordinator {
  readonly machine = new LeaderStateMachine();
  readonly epoch: LeaderEpoch;
  private grant: LeaderGrant | null = null;
  private readonly now: () => number;

  constructor(private readonly opts: LeaderCoordinatorOptions) {
    this.epoch = new LeaderEpoch(opts.getDb);
    this.now = opts.now ?? (() => Date.now());
  }

  get state(): LeaderState {
    return this.machine.state;
  }

  get currentGrant(): LeaderGrant | null {
    return this.grant;
  }

  isLeader(): boolean {
    return this.machine.isLeader();
  }

  /** Current persisted leader epoch (diagnostics). */
  async currentEpoch(): Promise<number> {
    return this.epoch.read(this.opts.ref);
  }

  /**
   * Attempt to become leader **without blocking**. Acquires the `sm:leader` Web Lock via the
   * non-blocking `ifAvailable` probe (P06-S1), and if granted: bumps the persisted epoch, records a
   * grant, transitions to `leader`, and announces `leader-changed`. If another tab holds the lock,
   * stays/returns `follower` and returns `null`. If already leader, re-validates and returns the
   * grant if still current.
   */
  async tryAcquireLeadership(): Promise<LeaderGrant | null> {
    if (this.machine.state === 'disposed') return null;
    if (this.machine.isLeader()) {
      const ok = await this.validate();
      return ok ? this.grant : null;
    }
    if (this.machine.canTransition('candidate')) this.machine.transition('candidate');

    const probe = await this.opts.locks.withLeadership(async () => {
      // Inside the (brief) `sm:leader` lock: bump the persisted epoch atomically. This is the fence.
      const leaderEpoch = await this.epoch.bump(this.opts.ref);
      const grant: LeaderGrant = {
        tabId: this.opts.tabId,
        leaderEpoch,
        authEpoch: this.opts.authEpoch(),
      };
      return grant;
    });

    if (!probe.leader || !probe.result) {
      // Another tab is leader. Drop back to follower.
      if (this.machine.state === 'candidate') this.machine.transition('follower');
      return null;
    }

    this.grant = probe.result;
    this.machine.transition('leader');
    this.opts.channel.emitLeaderChanged(this.opts.ref.datasetKey, this.opts.tabId);
    return this.grant;
  }

  /**
   * Is this tab still the leader? True iff the state machine says `leader` **and** both the
   * persisted fencing epoch and the authorization epoch still match the grant. Re-reads the
   * persisted epoch (cheap, single-key). A frozen tab that missed a takeover resolves false.
   */
  async validate(): Promise<boolean> {
    if (!this.machine.isLeader() || !this.grant) return false;
    const { valid } = await this.epoch.validate(this.opts.ref, this.grant.leaderEpoch);
    if (!valid) return false;
    if (this.opts.authEpoch() !== this.grant.authEpoch) return false;
    return true;
  }

  /**
   * Guard a leader-only action (e.g. "run one GC pass"). Re-validates inside a short transaction
   * (persisted epoch) plus the auth epoch. Throws {@link NotLeaderError} if not leader,
   * {@link StaleLeadershipError} if fenced. On success returns the validated grant. This is the
   * *load-bearing* stale-leader prevention: even if a frozen tab's Web Lock was silently released
   * and a newer leader took over, the newer leader bumped the persisted epoch, so this tab's action
   * is rejected here — before it touches any revision.
   */
  async authorizeLeadership(): Promise<LeaderGrant> {
    if (!this.machine.isLeader() || !this.grant) throw new NotLeaderError();
    const { current, valid } = await this.epoch.validate(this.opts.ref, this.grant.leaderEpoch);
    if (!valid) throw new StaleLeadershipError(this.grant.leaderEpoch, current);
    if (this.opts.authEpoch() !== this.grant.authEpoch) {
      throw new StaleLeadershipError(this.grant.leaderEpoch, current);
    }
    return this.grant;
  }

  /**
   * Clean handoff: bump the epoch once more (invalidating **this** tab's grant before anyone else can
   * act on it), announce `leader-changed` with an empty leader id (indicating "no current leader"),
   * drop to follower and forget the grant. Idempotent: relinquishing when not leader is a no-op.
   */
  async relinquish(): Promise<void> {
    if (this.machine.state === 'disposed') return;
    const wasLeaderish = this.machine.isLeader() || this.machine.state === 'suspended';
    if (this.machine.canTransition('relinquishing')) {
      this.machine.transition('relinquishing');
    } else if (!wasLeaderish) {
      return; // nothing to relinquish from a non-leader state
    }
    try {
      // Bump so our epoch is definitively stale even if relinquish races with a takeover.
      await this.epoch.bump(this.opts.ref);
    } finally {
      this.grant = null;
      if (this.machine.canTransition('follower')) this.machine.transition('follower');
      // Empty leader id ⇒ advisory "leadership is now vacant".
      this.opts.channel.emitLeaderChanged(this.opts.ref.datasetKey, '');
    }
  }

  /**
   * The tab was frozen / backgrounded / descheduled. Marks `suspended` and keeps the (now possibly
   * stale) grant so {@link resumeLeadership} can decide whether it is still valid. A suspended tab
   * must NOT act as leader; `authorizeLeadership` rejects it because the state machine is no longer
   * `leader`.
   */
  suspend(): void {
    if (this.machine.state === 'disposed') return;
    if (this.machine.isLeader() && this.machine.canTransition('suspended')) {
      this.machine.transition('suspended');
    }
  }

  /**
   * Resume after {@link suspend} (frozen-tab recovery). Re-validates the retained grant against the
   * persisted epoch:
   *  - epoch still current ⇒ transition `suspended → leader` (we were never displaced), return true;
   *  - epoch advanced (another tab took over while we were frozen) ⇒ drop the grant and transition
   *    `suspended → follower`, return false (we are fenced — safe to re-try acquiring later).
   */
  async resumeLeadership(): Promise<boolean> {
    if (this.machine.state === 'disposed') return false;
    if (this.machine.state !== 'suspended') {
      // Not suspended: resume is a re-validation of whatever we currently are.
      return this.validate();
    }
    if (!this.grant) {
      this.machine.transition('follower');
      return false;
    }
    const { valid } = await this.epoch.validate(this.opts.ref, this.grant.leaderEpoch);
    const authOk = this.opts.authEpoch() === this.grant.authEpoch;
    if (valid && authOk) {
      this.machine.transition('leader');
      return true;
    }
    // Fenced while frozen: a newer leader bumped the epoch (or the app was re-locked).
    this.grant = null;
    this.machine.transition('follower');
    return false;
  }

  /** Terminal disposal: drop leadership (without handoff bump) and stop being leader. */
  dispose(): void {
    if (this.machine.state === 'disposed') return;
    this.grant = null;
    this.machine.transition('disposed');
  }
}

/**
 * Build a {@link LeaderCoordinator} from an existing P06-S1 {@link CrossTabCoordinator}'s locks +
 * channel (so it shares the one coordination subsystem; it creates no new locks or channels).
 */
export function createLeaderCoordinator(
  crossTab: { locks: TabLocks; channel: RevisionChannel },
  opts: Omit<LeaderCoordinatorOptions, 'locks' | 'channel'>,
): LeaderCoordinator {
  return new LeaderCoordinator({
    ...opts,
    locks: crossTab.locks,
    channel: crossTab.channel,
  });
}

// ---------------------------------------------------------------------------
// Leader-gated GC (P06-S2 × ADR-014)
// ---------------------------------------------------------------------------

/** The result shape of one reclamation pass (mirrors `ReclaimResult`, kept structural). */
export interface LeaderGcResult<R> {
  /** Whether this tab ran the pass (it was — or became — the authorized leader). */
  readonly ran: boolean;
  /** `'ran'` when the pass executed; `'not-leader'` when another tab leads; `'fenced'` when this
   *  tab's grant went stale (a newer leader took over) before/during the pass. */
  readonly outcome: 'ran' | 'not-leader' | 'fenced';
  /** Reclamation result, present only when `outcome === 'ran'`. */
  readonly result?: R;
}

/** Options for {@link runLeaderGc}. */
export interface RunLeaderGcOptions<R> {
  /** Reclamation callback (e.g. `(o) => hub.reclaimRetired(ref, o)`). */
  readonly reclaim: () => Promise<R>;
  /**
   * When true, a tab that is already leader re-validates and proceeds; when false (default) the pass
   * only runs if this call *acquires* leadership. Either way the pass is gated by
   * {@link LeaderCoordinator.authorizeLeadership}.
   */
  readonly requireExistingLeadership?: boolean;
}

/**
 * Run one GC pass **only as the authorized leader** (P06-S2 × ADR-014 §6). This is the integration
 * point for the reclamation work: it (1) acquires leadership if the tab is not already leader, (2)
 * fences via {@link LeaderCoordinator.authorizeLeadership} — which re-reads the persisted epoch so a
 * frozen, silently-displaced former leader cannot reclaim anything — and (3) runs `reclaim()`.
 *
 * If another tab holds leadership the pass is skipped (`'not-leader'`). If this tab's grant is fenced
 * (a newer leader bumped the epoch) the pass is skipped (`'fenced'`) — the newer leader owns GC. The
 * ADR-014 in-transaction active-pointer guard remains the ultimate backstop even if a pass races.
 */
export async function runLeaderGc<R>(
  coordinator: LeaderCoordinator,
  opts: RunLeaderGcOptions<R>,
): Promise<LeaderGcResult<R>> {
  let leader = coordinator.isLeader();
  if (!leader || !opts.requireExistingLeadership) {
    const grant = await coordinator.tryAcquireLeadership();
    leader = grant !== null;
  }
  if (!leader) return { ran: false, outcome: 'not-leader' };
  try {
    await coordinator.authorizeLeadership();
  } catch (err) {
    if (err instanceof StaleLeadershipError) return { ran: false, outcome: 'fenced' };
    if (err instanceof NotLeaderError) return { ran: false, outcome: 'not-leader' };
    throw err;
  }
  const result = await opts.reclaim();
  return { ran: true, outcome: 'ran', result };
}

/** Re-export for callers that only need the revision type in signatures. */
export type { DatasetRevision };

// ---------------------------------------------------------------------------
// Post-publish lifecycle integration (P06-S3)
// ---------------------------------------------------------------------------

/** Outcome of one leader-gated post-publish GC pass (maps from {@link LeaderGcResult}). */
export interface PostPublishGcOutcome {
  /** Whether this tab actually ran reclamation. */
  readonly reclaimed: boolean;
  /** `'ran' | 'not-leader' | 'fenced'` — why it did or did not run. */
  readonly outcome: 'ran' | 'not-leader' | 'fenced';
}

/**
 * Build a post-publish GC hook (the `postPublishGc` option of `SyncCoordinator`) that runs ONE
 * leader-gated reclamation pass after each committed publication (P06-S3). It reuses the exact
 * P06-S2 primitives — {@link runLeaderGc} (acquire/validate leadership → authoritative fence →
 * reclaim) — so a frozen/descheduled former leader is fenced out, and the ADR-014 in-transaction
 * active-pointer guard remains the load-bearing backstop. No new coordination subsystem, lock, or
 * schema is introduced.
 *
 * The hook resolves once the pass is attempted (or skipped as `not-leader`/`fenced`); it does not
 * throw on skipping. A genuine reclamation failure propagates, and the coordinator surfaces it via
 * `onPostPublishGc` without changing the (already-settled) sync result.
 *
 * @param coordinator   The tab's {@link LeaderCoordinator}.
 * @param reclaim       The reclamation callback (e.g. `() => hub.reclaimRetired(ref, opts)`).
 * @param onOutcome     Optional observer for the per-pass outcome (`ran`/`not-leader`/`fenced`).
 */
export function createLeaderGatedGcHook<R>(
  coordinator: LeaderCoordinator,
  reclaim: () => Promise<R>,
  onOutcome?: (outcome: PostPublishGcOutcome) => void,
): () => Promise<PostPublishGcOutcome> {
  return async (): Promise<PostPublishGcOutcome> => {
    const res = await runLeaderGc<R>(coordinator, { reclaim, requireExistingLeadership: true });
    const outcome: PostPublishGcOutcome = { reclaimed: res.outcome === 'ran', outcome: res.outcome };
    onOutcome?.(outcome);
    return outcome;
  };
}
