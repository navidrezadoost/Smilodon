/**
 * Deterministic synchronization state machine (P05-W01, ADR-013).
 *
 * States:
 *
 *   idle ──check──▶ checking ──(non-empty)──▶ downloading ──▶ applying ──▶ publishing ──▶ idle
 *     │                │                          │               │             │
 *     │                └──(no-change 304)──▶ idle  │               │             │
 *     │                                           └── network ──▶ backoff ──▶ checking
 *     │                                                          │
 *     └── access denied / revoked at any point ──▶ access-blocked ──(re-arm)──▶ idle
 *     (any) ──dispose──▶ disposed  (terminal)
 *
 * Every transition is validated against an explicit allow-list so an illegal transition throws
 * rather than silently corrupting the coordinator's observable state. The state is exposed via
 * {@link SyncStateMachine.current} and {@link SyncStateMachine.onChange} for observability.
 *
 * The machine deliberately keeps *network* state (checking/downloading) separate from *committed*
 * dataset state: reaching `publishing` and then `idle` is the ONLY way a sync is considered
 * committed — a completed HTTP request is never equivalent to a committed synchronization.
 */

export type SyncState =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'applying'
  | 'publishing'
  | 'backoff'
  | 'access-blocked'
  | 'disposed';

/** Valid direct successors for each state. `disposed` is terminal. */
const TRANSITIONS: Readonly<Record<SyncState, readonly SyncState[]>> = {
  idle: ['checking', 'access-blocked', 'disposed'],
  checking: ['downloading', 'idle', 'backoff', 'access-blocked', 'disposed'],
  // `downloading` and `applying` may settle DIRECTLY back to `idle`: an attempt can be cancelled
  // (AbortSignal) or fail mid-transfer / mid-install BEFORE reaching `publishing`. `idle` from a
  // mid-flight state is a terminal SETTLE (cancel/fail), never a "committed" publish — that is only
  // reached via `publishing -> idle`. Without these edges `reset()` (used by `settleCancelled`/`fail`
  // and the coordinator's success paths) would throw from a legitimately mid-flight attempt.
  downloading: ['applying', 'checking', 'idle', 'backoff', 'access-blocked', 'disposed'],
  applying: ['publishing', 'idle', 'backoff', 'access-blocked', 'disposed'],
  publishing: ['idle', 'backoff', 'access-blocked', 'disposed'],
  backoff: ['checking', 'idle', 'access-blocked', 'disposed'],
  'access-blocked': ['idle', 'disposed'],
  disposed: [],
};

export interface TransitionEvent {
  readonly from: SyncState;
  readonly to: SyncState;
  /** Monotonic sequence number of the transition (starts at 1). */
  readonly seq: number;
  /** Optional reason tag for auditability (e.g. 'no-change', 'network', 'revoked'). */
  readonly reason?: string;
}

export type SyncStateListener = (event: TransitionEvent) => void;

export class SyncStateMachine {
  private _state: SyncState = 'idle';
  private _seq = 0;
  private readonly listeners = new Set<SyncStateListener>();

  get state(): SyncState {
    return this._state;
  }

  get isTerminal(): boolean {
    return this._state === 'disposed';
  }

  /** True while a synchronization attempt is actively in flight. */
  get isBusy(): boolean {
    return (
      this._state === 'checking' ||
      this._state === 'downloading' ||
      this._state === 'applying' ||
      this._state === 'publishing' ||
      this._state === 'backoff'
    );
  }

  /** Static predicate: is `to` a legal direct successor of `from`? */
  static canTransition(from: SyncState, to: SyncState): boolean {
    return TRANSITIONS[from].includes(to);
  }

  /**
   * Move to `to`. Throws if the transition is not allowed from the current state (this catches
   * logic errors in the coordinator early rather than allowing an inconsistent observable state).
   * A transition to the current state is a no-op and returns false.
   */
  transition(to: SyncState, reason?: string): boolean {
    if (to === this._state) return false;
    if (!SyncStateMachine.canTransition(this._state, to)) {
      throw new Error(`illegal sync state transition: ${this._state} -> ${to}`);
    }
    const from = this._state;
    this._state = to;
    this._seq += 1;
    const event: TransitionEvent = { from, to, seq: this._seq, reason };
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch {
        /* listener errors must never break the machine */
      }
    }
    return true;
  }

  /** Register a transition listener. Returns an unsubscribe function. */
  onChange(fn: SyncStateListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Reset a non-terminal machine back to idle (used after a completed/failed attempt). */
  reset(reason?: string): void {
    if (this._state === 'disposed') return;
    if (this._state !== 'idle') this.transition('idle', reason);
  }
}
