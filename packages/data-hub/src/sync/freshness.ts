/**
 * P05-W07 — Freshness, offline and access handling.
 *
 * Builds a **consumer-facing freshness view** on top of the coordinator's raw
 * {@link FreshnessState}. The coordinator reports what synchronization *did*; this module turns
 * that into the decisions a UI/query layer needs:
 *
 *  - **Is the cached data servable right now?** Under `strict-online` a cached snapshot is never
 *    served as authoritative; under `bounded-offline` it is served only within a staleness window.
 *    Past the window we *refuse* — we never silently serve stale data (ADR-006 §3, invariant #2).
 *  - **Is it stale (needs a refresh)?** Computed from the policy TTL and/or the offline
 *    staleness window against `lastSynchronizedAt`. A refresh only *invalidates* (see
 *    `RevisionChangedSignal`); it never eagerly rebuilds.
 *  - **Are we offline?** Connectivity is tracked separately from committed data. While offline we
 *    do not attempt network syncs; we serve within policy or refuse. Regaining connectivity fires
 *    the trigger scheduler (`onOnline`).
 *  - **Is the scope still authorized?** `locked`/`revoked` scopes are NOT servable and NOT
 *    syncable (invariant #4). The gate is the single source of truth.
 *
 * Everything here is **pure** (no I/O, no timers, no DOM) and framework-free; the host injects the
 * clock and connectivity transitions.
 */

import type { AccessGate } from '../access/access-gate';
import type { OfflinePolicy } from '../config';
import type { DatasetRevision } from '../types';
import type { FreshnessState } from './types';

/** Connectivity is independent of committed data; it only decides whether we *try* the network. */
export type Connectivity = 'online' | 'offline';

/** The access state a scope is in, derived from the gate (never inferred from cache). */
export type AccessStatus = 'authorized' | 'locked' | 'revoked';

/** The freshness verdict for consumer reads. */
export type Servability =
  /** Data is current (within TTL / staleness window) and may be served. */
  | 'fresh'
  /** Data is stale but the offline policy still permits serving it (bounded-offline window). */
  | 'stale-served'
  /** Data exists but MUST NOT be served (past the window, or strict-online with no validation). */
  | 'stale-refused'
  /** Nothing has been committed yet — nothing to serve. */
  | 'empty'
  /** The scope is locked/revoked — no data may be read regardless of freshness. */
  | 'access-blocked';

/** A fully-resolved freshness view for one identity (what a consumer branches on). */
export interface FreshnessView {
  readonly identity: FreshnessState['identity'];
  readonly access: AccessStatus;
  readonly connectivity: Connectivity;
  /** Whether a sync attempt is currently in flight. */
  readonly refreshInProgress: boolean;
  /** Whether the committed data is stale and warrants a refresh. */
  readonly stale: boolean;
  /** Age of the committed data in ms (`Infinity` when nothing is committed). */
  readonly ageMs: number;
  readonly committedRevision: DatasetRevision | null;
  readonly servability: Servability;
  /** Whether a fresh sync may be attempted now (online AND authorized). */
  readonly canSync: boolean;
  /** The last structured sync error, verbatim from the coordinator. */
  readonly lastError: { code?: string; message: string } | null;
}

export interface FreshnessOptions {
  /** Offline policy. `strict-online` never serves cache as authoritative. */
  readonly offlinePolicy: OfflinePolicy;
  /** Staleness window for `bounded-offline` (ms). */
  readonly maxStalenessMs: number;
  /** Optional per-identity refresh TTL (ms) overriding {@link maxStalenessMs} for staleness. */
  readonly ttlMs?: number;
}

/** Resolve the access state of a scope from the gate (single source of truth). */
export function accessStatus(gate: AccessGate, scopeIdentity: string): AccessStatus {
  const state = gate.currentState();
  if (state === 'revoked') return 'revoked';
  if (state === 'locked') return 'locked';
  // Unlocked globally, but the grant may be for a different scope → treat as not-authorized for it.
  return gate.allows(scopeIdentity) ? 'authorized' : 'locked';
}

/**
 * Compute the freshness verdict from an orthogonal set of inputs. Pure so it can be unit-tested
 * exhaustively and used by any layer (UI, query controller, trigger scheduler).
 */
export function assessFreshness(input: {
  readonly state: FreshnessState;
  readonly now: number;
  readonly access: AccessStatus;
  readonly connectivity: Connectivity;
  readonly options: FreshnessOptions;
}): FreshnessView {
  const { state, now, access, connectivity, options } = input;

  // Access always wins: locked/revoked is never servable and never syncable (invariant #4).
  const canSync = access === 'authorized' && connectivity === 'online';

  const committedAt = state.lastSynchronizedAt ?? state.lastValidatedAt ?? null;
  const ageMs = committedAt === null ? Infinity : Math.max(0, now - committedAt);

  const ttl = options.ttlMs ?? options.maxStalenessMs;
  const stale = committedAt === null ? true : ageMs > ttl;

  let servability: Servability;
  if (access !== 'authorized') {
    servability = 'access-blocked';
  } else if (state.committedRevision === null) {
    servability = 'empty';
  } else if (!stale) {
    servability = 'fresh';
  } else if (options.offlinePolicy === 'bounded-offline' && ageMs <= options.maxStalenessMs) {
    // Stale past the refresh TTL but still within the (possibly larger) offline window.
    servability = 'stale-served';
  } else {
    // strict-online, or past the bounded window → never serve silent-stale data.
    servability = 'stale-refused';
  }

  return {
    identity: state.identity,
    access,
    connectivity,
    refreshInProgress: state.refreshInProgress,
    stale,
    ageMs,
    committedRevision: state.committedRevision,
    servability,
    canSync,
    lastError: state.lastError,
  };
}

/**
 * A stateful monitor that combines the coordinator's raw freshness with connectivity + access and
 * produces a {@link FreshnessView} on demand. It never performs I/O itself — the caller supplies a
 * `readFreshness` function (typically `() => coordinator.freshness(identity)`).
 *
 * Connectivity transitions are host-driven (`setConnectivity`); on `offline → online` any
 * `onReconnect` handler fires so the host can kick the trigger scheduler (`onOnline`).
 */
export class FreshnessMonitor {
  private connectivityState: Connectivity = 'online';
  private readonly gate: AccessGate;
  private readonly options: FreshnessOptions;
  private readonly now: () => number;
  private readonly onReconnect?: () => void;

  constructor(opts: {
    readonly gate: AccessGate;
    readonly options: FreshnessOptions;
    readonly now?: () => number;
    /** Fired when connectivity returns (offline → online). */
    readonly onReconnect?: () => void;
  }) {
    this.gate = opts.gate;
    this.options = opts.options;
    this.now = opts.now ?? (() => Date.now());
    this.onReconnect = opts.onReconnect;
  }

  get connectivity(): Connectivity {
    return this.connectivityState;
  }

  /** Host reports a connectivity transition. Fires `onReconnect` only on offline → online. */
  setConnectivity(next: Connectivity): void {
    const prev = this.connectivityState;
    this.connectivityState = next;
    if (prev === 'offline' && next === 'online') this.onReconnect?.();
  }

  /** Resolve the full view for a raw freshness state (pure; see {@link assessFreshness}). */
  view(state: FreshnessState): FreshnessView {
    const access = accessStatus(this.gate, state.identity.scopeIdentity);
    return assessFreshness({
      state,
      now: this.now(),
      access,
      connectivity: this.connectivityState,
      options: this.options,
    });
  }
}
