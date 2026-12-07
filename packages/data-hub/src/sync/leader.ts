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
import type { ReclaimAuthorization } from '../storage/installer';
import type { OperationAuthorization } from '../access/operation-authorization';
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
   * (P06-S3-R3 / A) **Compare-and-bump** in ONE atomic `readwrite` transaction over `STORE_META`:
   * read the persisted epoch, compare it with `expected`, and advance to `expected + 1` **only if**
   * `expected` is still current. Closes the split-validation TOCTOU where a successor acquires a
   * newer epoch (bumping between a separate validate and an unconditional bump) and is then needlessly
   * fenced by the obsolete leader's bump.
   *
   * Returns `{ advanced, expected, observed }`:
   *  - `observed` is the epoch value actually seen inside this transaction;
   *  - `advanced` is `true` iff the transaction committed an increment (i.e. `observed === expected`).
   * If the compare fails, the transaction makes no write and `advanced` is `false`.
   */
  async compareAndBump(
    ref: DatasetRef,
    expected: number,
  ): Promise<{ advanced: boolean; expected: number; observed: number }> {
    const db = await this.getDb();
    const key = this.key(ref);
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_META], 'readwrite');
      const store = tx.objectStore(STORE_META);
      const getReq = store.get(key);
      let observed = 0;
      let advanced = false;
      getReq.onsuccess = () => {
        const row = getReq.result as { id: string; value: number } | undefined;
        observed = row ? Number(row.value) || 0 : 0;
        // Advance ONLY when the expected epoch is still current. Otherwise no write is issued and
        // the transaction commits as a read-only no-op.
        if (observed === expected) {
          advanced = true;
          store.put({ id: key, value: observed + 1 });
        }
      };
      tx.oncomplete = () => {
        this.cache.set(key, advanced ? observed + 1 : observed);
        resolve({ advanced, expected, observed });
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('leader epoch compare-and-bump aborted'));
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

  /**
   * (P06-S3-R5 / C) Re-read the lifecycle state after an `await`. TS narrows a `this.machine.state`
   * getter to a non-`disposed` type across an await (it cannot know a concurrent `dispose()` changed
   * it), so subsequent `=== 'disposed'` checks would be flagged unreachable. Reading it through this
   * method yields the full {@link LeaderState} union and reflects the post-await reality.
   */
  private stateNow(): LeaderState {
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
      // (P06-S3-R5 / C) Capture the current grant before the async re-validation; if the grant is
      // replaced/cleared (relinquish/dispose) while we await, do not return a superseded grant.
      const grantAtStart = this.grant;
      const ok = await this.validate();
      if (!ok || this.grant !== grantAtStart) return null;
      return this.grant;
    }
    if (this.machine.canTransition('candidate')) this.machine.transition('candidate');

    const probe = await this.opts.locks.withLeadership(async () => {
      // Inside the (brief) `sm:leader` lock: bump the persisted epoch atomically. This is the fence.
      const leaderEpoch = await this.epoch.bump(this.opts.ref);
      // (P06-S3-LC-01) Each acquisition allocates a FRESH grant object, so a replacement is never
      // `===` its superseded predecessor even when it reuses the freed lock slot / same tab id — the
      // lifecycle-ownership checks below compare grant IDENTITY (`this.grant === <captured grant>`),
      // which this fresh allocation keeps distinct across superseded lifecycles.
      const grant: LeaderGrant = {
        tabId: this.opts.tabId,
        leaderEpoch,
        authEpoch: this.opts.authEpoch(),
      };
      return grant;
    });

    // (P06-S3-R5 / C) Lifecycle ownership after the (asynchronous) lock+bump: if this tab was
    // DISPOSED while acquiring, never install a grant, perform an illegal state transition, or
    // announce leadership. The bumped epoch is harmless (a later acquire bumps again); we simply
    // stop and report that we are not the leader. We do NOT roll back the committed bump.
    if (this.stateNow() === 'disposed') return null;
    // If a concurrent lifecycle moved us out of `candidate` (e.g. a relinquish/resume raced), do not
    // clobber whatever it established — only a still-`candidate` tab may become leader.
    if (this.machine.state !== 'candidate') {
      return probe.leader && probe.result ? this.grant : null;
    }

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
    // (P06-S3-LC-02) Capture-before-await: sample the grant identity ONCE before the async epoch
    // read. A concurrent dispose()/relinquish() may clear `this.grant` (→ null) or a re-acquisition
    // may REPLACE it while we await; reading `this.grant` again after the await would either throw a
    // TypeError on null or validate a DIFFERENT (replacement) grant than the one we observed at
    // entry. We validate only the captured grant and report false if it is no longer installed.
    const grantAtStart = this.grant;
    const { valid } = await this.epoch.validate(this.opts.ref, grantAtStart.leaderEpoch);
    if (!valid) return false;
    if (this.opts.authEpoch() !== grantAtStart.authEpoch) return false;
    if (this.grant !== grantAtStart || !this.machine.isLeader()) return false;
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
    // (P06-S3-R4 / R4-C) Capture the immutable grant identity BEFORE the async validation. A
    // concurrent `dispose`/`relinquish` may clear `this.grant` (→ null) or a concurrent re-acquisition
    // may REPLACE it while we await. Validating/returning whichever grant is installed afterwards
    // would either throw a TypeError on `null` or authorize a *different* (replacement) grant than
    // the one we observed at entry. We validate only the captured grant and reject if it is no longer
    // the installed, current one — preventing a late async result from acting on a superseded grant.
    const grantAtStart = this.grant;
    const { current, valid } = await this.epoch.validate(this.opts.ref, grantAtStart.leaderEpoch);
    // Reject a superseded/disposed lifecycle result: the grant we validated must still be installed
    // and the tab must still be leader.
    if (!valid) throw new StaleLeadershipError(grantAtStart.leaderEpoch, current);
    if (this.opts.authEpoch() !== grantAtStart.authEpoch) {
      throw new StaleLeadershipError(grantAtStart.leaderEpoch, current);
    }
    if (this.grant !== grantAtStart || !this.machine.isLeader()) {
      // Superseded (replaced / cleared / disposed) during validation — never act on the stale grant.
      throw new NotLeaderError();
    }
    return grantAtStart;
  }

  /**
   * (P06-S3-R2 / F01) Obtain the current authoritative leadership grant as a value suitable for
   * carrying into the **destructive mutation boundary** of a reclamation pass. Re-validates first
   * (throwing {@link NotLeaderError}/{@link StaleLeadershipError} exactly like
   * {@link authorizeLeadership}) so a pass only ever starts under a grant that is current *now*;
   * the returned object then lets each deletion transaction re-assert that same epoch.
   *
   * The `onStale` factory produces a {@link StaleLeadershipError}, so the storage layer can reject a
   * mid-pass takeover without importing the sync layer. `metaKey` is the persisted-leader fence key
   * (`metaLeaderKey`) the storage layer reads inside each destructive transaction. `now` uses the
   * coordinator clock so retention stays consistent with the leader's view of time.
   */
  async grantForReclaim(): Promise<ReclaimAuthorization> {
    const grant = await this.authorizeLeadership();
    // (P06-S3-R4 / R4-C) Bind the authorization to the authoritative dataset/scope this coordinator
    // leads. The storage layer rejects a pass whose `ref` differs from these fields, so a grant
    // obtained for one dataset can never authorize reclamation of another.
    const datasetKey = this.opts.ref.datasetKey;
    const scopeIdentity = this.opts.ref.scopeIdentity;
    return {
      leaderEpoch: grant.leaderEpoch,
      metaKey: metaLeaderKey(datasetKey, scopeIdentity),
      onStale: (granted: number, current: number) => new StaleLeadershipError(granted, current),
      now: this.now,
      datasetKey,
      scopeIdentity,
    };
  }

  /**
   * Clean handoff: advance the epoch once more (invalidating **this** tab's grant before anyone else
   * can act on it), announce `leader-changed` with an empty leader id (indicating "no current
   * leader"), drop to follower and forget the grant. Idempotent: relinquishing when not leader is a
   * no-op.
   *
   * (P06-S3-R3 / A) **Atomic compare-and-bump.** The step-down advances the persisted epoch in ONE
   * `STORE_META` readwrite transaction that reads the epoch, compares it with the immutable grant
   * epoch captured at the top of this method (before any async work), and writes `expected + 1` only
   * if the expected epoch is still current. This removes the prior split validate→unconditional-bump
   * TOCTOU: a successor that acquired a newer epoch (E → E+1) between our (now removed) up-front
   * validation and the bump can no longer be fenced by an obsolete leader. The vacancy notification
   * is emitted ONLY when the conditional advancement actually committed.
   *
   * Lifecycle ownership: if this tab has already been disposed (or is no longer the owner of the
   * grant) by the time the (asynchronous) compare-and-bump resolves, we still drop our grant to
   * follower but never resurrect leader-ish state.
   */
  async relinquish(): Promise<void> {
    if (this.machine.state === 'disposed') return;
    const wasLeaderish = this.machine.isLeader() || this.machine.state === 'suspended';
    if (!this.machine.canTransition('relinquishing') && !wasLeaderish) {
      return; // nothing to relinquish from a non-leader state
    }
    // Capture the immutable grant identity BEFORE any asynchronous work — the epoch we expect and
    // the tab that owns it. `this.grant` may be replaced/cleared by concurrent lifecycle events.
    const ownedGrant = this.grant;
    const expectedEpoch = ownedGrant?.leaderEpoch;
    // (P06-S3-LC-01) Any currently-installed grant on THIS coordinator is ours to vacate; a
    // concurrent replacement is still gated by the `this.grant !== ownedGrant` identity check below.
    const ownedByUs = ownedGrant !== null;
    if (this.machine.canTransition('relinquishing')) this.machine.transition('relinquishing');
    let advanced = false;
    if (ownedByUs && expectedEpoch !== undefined) {
      // One short transaction: read + compare + (conditional) write. `advanced` is true iff the
      // increment committed, i.e. our grant was still current when the write happened.
      const res = await this.epoch.compareAndBump(this.opts.ref, expectedEpoch);
      advanced = res.advanced;
    }
    // (P06-S3-LC-01) Lifecycle ownership check before applying the (possibly later-resolved)
    // result: if we were DISPOSED while the compare-and-bump ran, do not resurrect state or announce
    // vacancy.
    if (this.stateNow() === 'disposed') return;
    // The grant identity we started relinquishing must STILL be the installed grant when the async
    // compare-and-bump resolves. If a concurrent lifecycle (relinquish + a fresh acquisition, or a
    // replacement) installed a DIFFERENT grant while we awaited, this operation is SUPERSEDED: it no
    // longer owns its original grant/lifecycle, so it must not touch the replacement grant, the
    // replacement state, or notifications. In particular a valid replacement leader may legally sit
    // in `relinquishing` (it can transition to `follower`), but THIS superseded operation has no
    // authority to request that transition — so checking `canTransition` alone is insufficient; we
    // gate on grant identity.
    if (this.grant !== ownedGrant) return;
    // We still own the term: forget our grant and step down to follower.
    this.grant = null;
    if (this.machine.canTransition('follower')) this.machine.transition('follower');
    // Empty leader id ⇒ advisory "leadership is now vacant" — ONLY when the conditional advancement
    // actually committed (we truly vacated the current epoch); an obsolete leader never announces a
    // vacancy over a live successor.
    if (advanced) this.opts.channel.emitLeaderChanged(this.opts.ref.datasetKey, '');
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
    // (A) Capture the grant identity before the async validation; a concurrent relinquish/dispose
    // may clear or replace `this.grant` while we await, and we must not resurrect an obsolete grant.
    const grantAtStart = this.grant;
    const { valid } = await this.epoch.validate(this.opts.ref, grantAtStart.leaderEpoch);
    const authOk = this.opts.authEpoch() === grantAtStart.authEpoch;
    // (P06-S3-R5 / C) Lifecycle ownership after the (asynchronous) validation: if this tab was
    // DISPOSED while we awaited, do NOT perform an illegal transition out of `disposed`, resurrect a
    // grant, or announce leadership — just report that we are not leader.
    if (this.stateNow() === 'disposed') return false;
    // (P06-S3-LC-01) Grant/lifecycle ownership. This resume operation owned `grantAtStart`. If the
    // installed grant is no longer `grantAtStart` while we awaited, a concurrent lifecycle (a
    // relinquish that cleared it, or a relinquish + fresh acquisition that REPLACED it) has
    // SUPERSEDED us. A superseded operation must not modify the replacement grant, the replacement
    // state, or notifications — so it returns immediately. In particular, a valid replacement leader
    // may be in `relinquishing`/`suspended`/`follower`, and `canTransition('follower')` would be
    // `true` for a replacement leader in `relinquishing`; checking `canTransition` alone would let
    // this obsolete resume steal the replacement's `→ follower` transition. We therefore gate on
    // grant identity, not on transition legality.
    if (this.grant !== grantAtStart) return false;
    if (valid && authOk) {
      // Still current AND we still own the grant: resume to leader.
      this.machine.transition('leader');
      return true;
    }
    // Fenced while frozen: a newer leader bumped the epoch (or the app was re-locked). We still own
    // our (now stale) grant and the lifecycle, so drop it and step down to follower; a newer leader
    // elsewhere is authoritative.
    this.grant = null;
    if (this.machine.canTransition('follower')) this.machine.transition('follower');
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

/**
 * (P06-S3-R4 / R4-B) Truthful reclamation result status, surfaced to the lifecycle layer.
 *
 * The generic `LeaderGcResult<R>`/`PostPublishGcOutcome` previously collapsed every normally-returned
 * storage result to `outcome: 'ran'` (and therefore `reclaimed: true`), losing whether the pass
 * actually *completed*. This type is derived structurally from the storage {@link ReclaimResult} so
 * the leader-gated GC integration can report the real observer-visible outcome:
 *
 *  - `complete`     — full, successful pass (may reclaim zero eligible revisions: a valid no-op).
 *  - `cancelled`    — cooperative cancellation was observed; NOT a successful pass.
 *  - `interrupted`  — a storage error (quota/etc.) left a revision mid-reclamation; recoverable.
 *  - `stale-leader` — a mid-pass takeover fenced the remaining mutations.
 *  - `access-obsolete` — (DH-GA-SEC-01) the access grant the pass began under went obsolete
 *                     (revoked/locked/replaced/expired) before a destructive transaction; the
 *                     remaining destructive work was aborted. NOT a successful pass.
 *  - `not-leader`   — this tab was not the (existing) leader; the pass did not run.
 *  - `unknown`      — the pass ran but the callback returned a result without a recognizable status
 *                     (e.g. a structural stub in a test); treated as *not* a proven completion.
 */
export type ReclaimOutcomeStatus =
  | 'complete'
  | 'cancelled'
  | 'interrupted'
  | 'stale-leader'
  | 'access-obsolete'
  | 'not-leader'
  | 'unknown';

/**
 * (P06-S3-R4 / R4-B) Structurally extract the truthful reclamation status from a reclaim callback's
 * result. Kept structural so `leader.ts` does not import the storage layer. A result that carries a
 * `status` of one of the {@link ReclaimStatus} values is trusted; otherwise the outcome is `unknown`
 * (never assumed to be `complete`).
 */
function readReclaimStatus(result: unknown): ReclaimOutcomeStatus {
  if (result && typeof result === 'object') {
    const status = (result as { status?: unknown }).status;
    if (
      status === 'complete' ||
      status === 'cancelled' ||
      status === 'interrupted' ||
      status === 'stale-leader' ||
      status === 'access-obsolete'
    ) {
      return status;
    }
  }
  return 'unknown';
}

/**
 * (P06-S3-R5 / A) Typed, observer-visible reclamation statistics, extracted structurally from a
 * reclaim callback's result so the lifecycle layer reports *actual* reclamation work separately from
 * pass completion. All counts default to `0` when absent (e.g. a non-closed generic result, or a pass
 * that did not run), so a pass that performed no deletion is never conflated with one that did.
 */
export interface ReclaimStats {
  /** Revisions whose manifest was actually removed (a completed reclamation of that revision). */
  readonly reclaimedRevisions: number;
  /** Record rows actually deleted (committed batches; may be non-zero even on an incomplete pass). */
  readonly deletedRecordRows: number;
  /** Navigation rows actually deleted. */
  readonly deletedNavRows: number;
  /** Revisions kept for policy reasons (retention window / live or unknown lease / not eligible). */
  readonly deferred: number;
  /** Revisions left mid-reclamation (recoverable; the manifest stays `reclaiming`). */
  readonly interruptedRevisions: number;
}

function asCount(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function asLen(v: unknown): number {
  return Array.isArray(v) ? v.length : 0;
}

/**
 * (P06-S3-R5 / A) Structurally extract {@link ReclaimStats} from a reclaim result. Kept structural so
 * `leader.ts` does not import the storage layer. A generic/opaque result (e.g. a test stub) yields all
 * zeros — i.e. no proven reclamation — rather than assuming deletions that never happened.
 */
function readReclaimStats(result: unknown): ReclaimStats {
  if (result && typeof result === 'object') {
    const r = result as Record<string, unknown>;
    return {
      reclaimedRevisions: asLen(r.reclaimedRevisions),
      deletedRecordRows: asCount(r.deletedRecordRows),
      deletedNavRows: asCount(r.deletedNavRows),
      deferred: asCount(r.deferred),
      interruptedRevisions: asLen(r.interruptedRevisions),
    };
  }
  return {
    reclaimedRevisions: 0,
    deletedRecordRows: 0,
    deletedNavRows: 0,
    deferred: 0,
    interruptedRevisions: 0,
  };
}

function statsPerformed(stats: ReclaimStats): boolean {
  return (
    stats.reclaimedRevisions > 0 || stats.deletedRecordRows > 0 || stats.deletedNavRows > 0
  );
}

/** The result shape of one reclamation pass (mirrors `ReclaimResult`, kept structural). */
export interface LeaderGcResult<R> {
  /** Whether this tab ran the pass (it was — or became — the authorized leader). */
  readonly ran: boolean;
  /** `'ran'` when the pass executed; `'not-leader'` when another tab leads; `'fenced'` when this
   *  tab's grant went stale (a newer leader took over) before/during the pass. */
  readonly outcome: 'ran' | 'not-leader' | 'fenced';
  /** Reclamation result, present only when `outcome === 'ran'`. */
  readonly result?: R;
  /**
   * (P06-S3-R4 / R4-B) Truthful status of the pass. `'not-leader'`/`'fenced'` mirror `outcome`;
   * when `outcome === 'ran'` this is derived from the storage result (`complete`/`cancelled`/
   * `interrupted`/`stale-leader`/`unknown`) — it is NEVER blindly `complete`. Absent only for passes
   * that did not run (where `outcome` already says why).
   */
  readonly status?: ReclaimOutcomeStatus;
}

/** Value passed to a reclamation callback by {@link runLeaderGc}. */
export interface ReclaimCallContext {
  /**
   * (P06-S3-R2 / F01) Authoritative leadership grant to re-assert inside each destructive
   * transaction (forward to `hub.reclaimRetired(ref, { ...opts, authorize })`). Present for every
   * pass that actually ran (which is always leader-gated here).
   */
  readonly authorize: ReclaimAuthorization;
  /**
   * (P06-S3-R2 / F03) Cooperative cancellation signal. The coordinator passes the signal it was
   * given to the hook; forward it to `hub.reclaimRetired(ref, { ...opts, signal })` so disposal
   * between batches stops the pass and a partially-reclaimed revision is never reported complete.
   */
  readonly signal?: { readonly aborted: boolean };
  /**
   * (DH-GA-SEC-01 / background ownership) The access-authorization lifecycle this pass began under.
   * Forward it to `hub.reclaimRetired(ref, { ...opts, authorization })` so every destructive
   * transaction RE-VALIDATES it: a revoke / lock / newer-epoch re-auth / tenant switch that lands
   * during a background pass aborts the remaining destructive work (`status: 'access-obsolete'`)
   * instead of continuing to delete data under an obsolete grant. Absent when the caller did not
   * supply one (then the pass relies on `authorize` + the entry guard in `reclaimRetired`).
   */
  readonly authorization?: OperationAuthorization;
}

/** Options for {@link runLeaderGc}. */
export interface RunLeaderGcOptions<R> {
  /**
   * Reclamation callback. It receives the authoritative {@link ReclaimAuthorization} (and the
   * caller's cancellation {@link ReclaimCallContext.signal}) for this pass, so it can forward both to
   * `hub.reclaimRetired(ref, { ...opts, authorize, signal })`. Callers that don't need them (or
   * older callbacks) may ignore the argument.
   */
  readonly reclaim: (call?: ReclaimCallContext) => Promise<R>;
  /**
   * (P06-S3-R2 / F02) How leadership is obtained before the pass:
   *  - `true`  — **require an existing leadership grant**: a follower returns `not-leader` WITHOUT
   *              attempting acquisition; a current leader validates and proceeds; an obsolete/stale
   *              leader is `fenced`. Post-publish hooks use this so a mere follower never seizes
   *              leadership just to GC.
   *  - `false` (default) — **acquisition-enabled**: if not already leader, attempt non-blocking
   *              acquisition (P06-S2 behaviour); if another tab leads the result is still
   *              `not-leader` without seizing it.
   * Either mode still fences via {@link LeaderCoordinator.authorizeLeadership}.
   */
  readonly requireExistingLeadership?: boolean;
  /**
   * (P06-S3-R2 / F03) Cooperative cancellation signal forwarded to the reclaim callback so the
   * storage layer can stop between batches when the coordinator is disposed. If already aborted when
   * the callback runs, the pass starts no destructive mutation and throws a cancellation error. The
   * coordinator passes its disposal signal here.
   */
  readonly signal?: { readonly aborted: boolean };
  /**
   * (DH-GA-SEC-01) Optional access-authorization lifecycle for this pass. Forwarded to the reclaim
   * callback as {@link ReclaimCallContext.authorization} so its destructive transactions re-validate
   * the grant (revoke/lock/re-auth mid-pass ⇒ `access-obsolete`, never continued destructive work).
   */
  readonly authorization?: OperationAuthorization;
}

/**
 * Run one GC pass **only as the authorized leader** (P06-S2 × ADR-014 §6; semantics corrected in
 * P06-S3-R2 / F02). The pass is gated end-to-end by {@link LeaderCoordinator.authorizeLeadership} —
 * which re-reads the persisted epoch inside a transaction so a frozen, silently-displaced former
 * leader cannot reclaim anything — and by {@link LeaderCoordinator.grantForReclaim}, which carries
 * the authorized epoch into the destructive mutation boundary.
 *
 * Leader acquisition follows {@link RunLeaderGcOptions.requireExistingLeadership}:
 *  - `requireExistingLeadership: true` and the tab is a **follower** ⇒ `'not-leader'` WITHOUT
 *    acquisition (the corrected F02 semantics — a follower must not seize leadership).
 *  - `requireExistingLeadership: true` and the tab is **leader** ⇒ validate; stale ⇒ `'fenced'`.
 *  - acquisition-enabled (default) ⇒ non-blocking acquire when not already leader; if another tab
 *    holds it ⇒ `'not-leader'`.
 *
 * The ADR-014 in-transaction active-pointer guard remains the ultimate backstop even if a pass races.
 */
export async function runLeaderGc<R>(
  coordinator: LeaderCoordinator,
  opts: RunLeaderGcOptions<R>,
): Promise<LeaderGcResult<R>> {
  const requireExisting = opts.requireExistingLeadership === true;
  let leader = coordinator.isLeader();
  if (!leader) {
    // (F02) In require-existing mode a follower must NOT acquire — return not-leader immediately.
    if (requireExisting) return { ran: false, outcome: 'not-leader', status: 'not-leader' };
    const grant = await coordinator.tryAcquireLeadership();
    leader = grant !== null;
  }
  if (!leader) return { ran: false, outcome: 'not-leader', status: 'not-leader' };
  let authorize: ReclaimAuthorization;
  try {
    await coordinator.authorizeLeadership();
    // (F01) Carry the authorized epoch into the destructive mutation boundary of the pass.
    authorize = await coordinator.grantForReclaim();
  } catch (err) {
    if (err instanceof StaleLeadershipError) return { ran: false, outcome: 'fenced', status: 'stale-leader' };
    if (err instanceof NotLeaderError) return { ran: false, outcome: 'not-leader', status: 'not-leader' };
    throw err;
  }
  // (F03) Forward the cancellation signal; the storage layer stops before any destructive mutation
  // if the signal is already aborted, so no partial reclamation is reported complete.
  let result: R;
  try {
    result = await opts.reclaim({
      authorize,
      signal: opts.signal,
      ...(opts.authorization ? { authorization: opts.authorization } : {}),
    });
  } catch (err) {
    // (R4-B) A reclaim callback that THROWS (rather than returning a non-complete status) is an
    // incomplete/recoverable pass, never a proven completion. Re-throw so the coordinator surfaces it
    // via `onPostPublishGc` (observable), but a thrown stale-leadership is reported as fenced.
    if (err instanceof StaleLeadershipError) return { ran: true, outcome: 'ran', status: 'stale-leader' };
    throw err;
  }
  // (R4-B) Derive the TRUTHFUL status from the storage result — never assume `complete` just
  // because the pass ran and returned normally.
  return { ran: true, outcome: 'ran', result, status: readReclaimStatus(result) };
}

/** Re-export for callers that only need the revision type in signatures. */
export type { DatasetRevision };

// ---------------------------------------------------------------------------
// Post-publish lifecycle integration (P06-S3)
// ---------------------------------------------------------------------------

/**
 * Outcome of one leader-gated post-publish GC pass (maps from {@link LeaderGcResult}).
 *
 * (P06-S3-R5 / A) Separates the *lifecycle of the pass* from *actual reclamation work*:
 *  - {@link attempted}  — the leader-gated pass was entered (we were the authorized leader).
 *  - {@link completed}  — the pass ran to a `complete` status (a full, successful pass).
 *  - {@link reclaimed}  — a PASS COMPLETED **and** actually removed eligible revisions/rows.
 *  - {@link status}     — the truthful lifecycle status (complete / cancelled / interrupted /
 *                          stale-leader / not-leader / unknown).
 *  - {@link stats}      — typed counts of the real work (revisions/rows deleted, deferred, interrupted).
 *
 * A completed no-op reports `completed: true, reclaimed: false` (it reclaimed nothing). A cancelled,
 * interrupted or stale-leader pass reports `completed: false` and (even if some committed batches
 * deleted rows) `reclaimed: false` — successful reclamation is never inferred from a normally resolved
 * Promise. A non-leader/fenced pass reports `attempted: false, reclaimed: false`.
 */
export interface PostPublishGcOutcome {
  /** (P06-S3-R5 / A) The leader-gated pass was entered (we were the authorized leader). */
  readonly attempted: boolean;
  /** (P06-S3-R5 / A) The pass ran to a full, successful (`complete`) status. */
  readonly completed: boolean;
  /**
   * (P06-S3-R5 / A) A completed pass that ACTUALLY reclaimed eligible revisions/rows. `false` for a
   * completed no-op, and for any cancelled/interrupted/stale-leader/not-leader pass — regardless of
   * partial deletions that may have committed.
   */
  readonly reclaimed: boolean;
  /** `'ran' | 'not-leader' | 'fenced'` — why the pass did or did not run. */
  readonly outcome: 'ran' | 'not-leader' | 'fenced';
  /**
   * Truthful observer-visible status of the pass (`complete`/`cancelled`/`interrupted`/
   * `stale-leader`/`not-leader`/`unknown`). Derived from the storage result; NEVER blindly `complete`.
   */
  readonly status: ReclaimOutcomeStatus;
  /**
   * (P06-S3-R5 / A) Typed reclamation statistics. All zeros when the pass did not run or returned an
   * opaque (non-closed) generic result — actual work is reported independently of completion.
   */
  readonly stats: ReclaimStats;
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
 * @param reclaim       The reclamation callback (e.g. `(call) => hub.reclaimRetired(ref, { ...opts,
 *                       authorize: call?.authorize, signal: call?.signal })`).
 * @param onOutcome     Optional observer for the per-pass outcome (`ran`/`not-leader`/`fenced`).
 */
export function createLeaderGatedGcHook<R>(
  coordinator: LeaderCoordinator,
  reclaim: (call?: ReclaimCallContext) => Promise<R>,
  onOutcome?: (outcome: PostPublishGcOutcome) => void,
  /**
   * (DH-GA-SEC-01) Optional provider of the access-authorization lifecycle for a pass. Forwarded to
   * the reclaim callback so each destructive transaction re-validates the grant. A background pass
   * that outlives its grant (revoke/lock/re-auth) aborts remaining destructive work (`access-obsolete`)
   * rather than continuing under an obsolete grant.
   */
  authorizationProvider?: () => OperationAuthorization | undefined,
): (ctx?: unknown, signal?: AbortSignal) => Promise<PostPublishGcOutcome> {
  return async (_ctx?: unknown, signal?: AbortSignal): Promise<PostPublishGcOutcome> => {
    // (F03) Forward the coordinator's disposal signal into the leader-gated pass so disposal can stop
    // reclamation between batches — the signal is no longer discarded here.
    // (SEC-01) Capture the authorization for THIS pass at pass start, so the in-txn guard observes
    // the lifecycle the pass began under (a later revoke/lock/re-auth aborts destructive work).
    const authorization = authorizationProvider?.();
    const res = await runLeaderGc<R>(coordinator, {
      reclaim,
      requireExistingLeadership: true,
      signal,
      ...(authorization ? { authorization } : {}),
    });
    // (R5/A) Derive the truthful status AND the actual reclamation work from the storage result. A
    // normally-resolved Promise is NOT proof of reclamation: `reclaimed` requires a `complete` status
    // AND real deletions; a completed no-op is `reclaimed:false`.
    const status: ReclaimOutcomeStatus =
      res.outcome === 'ran'
        ? res.status ?? readReclaimStatus(res.result)
        : res.outcome === 'fenced'
          ? 'stale-leader'
          : 'not-leader';
    const attempted = res.outcome === 'ran';
    const completed = status === 'complete';
    const stats = readReclaimStats(res.result);
    const reclaimed = completed && statsPerformed(stats);
    const outcome: PostPublishGcOutcome = {
      attempted,
      completed,
      reclaimed,
      outcome: res.outcome,
      status,
      stats,
    };
    onOutcome?.(outcome);
    return outcome;
  };
}
