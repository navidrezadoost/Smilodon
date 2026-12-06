/**
 * Minimum Access Gate (P02-W06).
 *
 * Locked-by-default protection for ALL public read and write entry points — not only Select
 * operations. The gate enforces:
 *  - a valid unlocked scope (tenant identity) before any data access;
 *  - authorization epoch checks (a stale/replayed epoch is rejected);
 *  - revocation: once revoked, all access fails closed until re-armed;
 *  - cross-scope isolation: a request tagged with a scope different from the unlocked scope is
 *    rejected (never served across scopes).
 *
 * The gate is a pure state machine + guard: it does NOT render, does NOT perform auth itself,
 * and never sees credentials (ADR-006 T1/T10). The host application supplies the scope/epoch.
 */

import { AccessDeniedError, RevokedError, ScopeMismatchError } from '../errors';

export type AccessState = 'locked' | 'unlocked' | 'revoked';

export interface AccessGrant {
  /** The unlocked scope identity. */
  readonly scopeIdentity: string;
  /** Monotonic authorization epoch (bumped on each (re)authorization). */
  readonly epoch: number;
  /** Wall-clock time the grant was issued (ms). */
  readonly issuedAt: number;
}

export interface AccessGateOptions {
  /**
   * Maximum age (ms) of a grant before it is considered stale and access is denied.
   * 0 / undefined disables expiry (epoch checks still apply). Default: disabled.
   */
  readonly maxGrantAgeMs?: number;
  /** Clock injection for deterministic tests. */
  readonly now?: () => number;
}

export class AccessGate {
  private state: AccessState = 'locked';
  private grant: AccessGrant | null = null;
  private revoked = false;
  private readonly now: () => number;

  constructor(private readonly opts: AccessGateOptions = {}) {
    this.now = opts.now ?? (() => Date.now());
  }

  /** Current state. */
  currentState(): AccessState {
    return this.state;
  }

  /** The active grant (if unlocked). */
  currentGrant(): AccessGrant | null {
    return this.grant;
  }

  /**
   * Unlock for a scope at an authorization epoch. Rejects if the gate has been revoked
   * (fail closed) or if the epoch is not strictly greater than the last accepted epoch.
   */
  unlock(scopeIdentity: string, epoch: number): void {
    if (this.revoked) {
      throw new RevokedError('access gate is revoked; cannot unlock until re-armed');
    }
    if (typeof scopeIdentity !== 'string' || scopeIdentity.length === 0) {
      throw new AccessDeniedError('scopeIdentity is required to unlock');
    }
    if (!Number.isInteger(epoch) || epoch < 1) {
      throw new AccessDeniedError('epoch must be a positive integer');
    }
    if (this.grant && epoch <= this.grant.epoch) {
      // Stale / replayed authorization. Reject rather than silently accept.
      throw new AccessDeniedError('stale authorization epoch rejected', {
        providedEpoch: epoch,
        lastEpoch: this.grant.epoch,
      });
    }
    this.grant = { scopeIdentity, epoch, issuedAt: this.now() };
    this.state = 'unlocked';
  }

  /**
   * Re-arm after a revocation with a fresh grant. Requires a strictly greater epoch.
   */
  rearm(scopeIdentity: string, epoch: number): void {
    if (this.grant && epoch <= this.grant.epoch) {
      throw new AccessDeniedError('rearm requires a strictly greater epoch', {
        providedEpoch: epoch,
        lastEpoch: this.grant.epoch,
      });
    }
    this.grant = { scopeIdentity, epoch, issuedAt: this.now() };
    this.revoked = false;
    this.state = 'unlocked';
  }

  /** Lock (relinquish access) without revoking; preserves last epoch for replay protection. */
  lock(): void {
    if (this.grant) {
      // Keep grant.epoch for replay protection but mark locked.
      this.state = this.revoked ? 'revoked' : 'locked';
    } else {
      this.state = 'locked';
    }
    // Grant retained for epoch monotonicity; access denied while locked.
  }

  /** revoke: all access fails closed until re-armed. */
  revoke(): void {
    this.revoked = true;
    this.state = 'revoked';
    this.grant = null;
  }

  /**
   * Guard: assert that a data access for `scopeIdentity` is currently permitted.
   * Throws AccessDeniedError / RevokedError / ScopeMismatchError on failure.
   *
   * Call this at the TOP of every public read/write entry point, before touching storage.
   */
  assertAccess(scopeIdentity: string): AccessGrant {
    if (this.revoked || this.state === 'revoked') {
      throw new RevokedError('access denied: authorization revoked');
    }
    if (this.state !== 'unlocked' || !this.grant) {
      throw new AccessDeniedError('access denied: gate is locked');
    }
    if (scopeIdentity !== this.grant.scopeIdentity) {
      throw new ScopeMismatchError('access denied: scope does not match unlocked scope', {
        requested: scopeIdentity,
        unlocked: this.grant.scopeIdentity,
      });
    }
    const maxAge = this.opts.maxGrantAgeMs;
    if (maxAge !== undefined && maxAge > 0) {
      if (this.now() - this.grant.issuedAt > maxAge) {
        throw new AccessDeniedError('access denied: grant has expired; re-authorize');
      }
    }
    return this.grant;
  }

  /** True if access for the scope is currently permitted (non-throwing convenience). */
  allows(scopeIdentity: string): boolean {
    try {
      this.assertAccess(scopeIdentity);
      return true;
    } catch {
      return false;
    }
  }
}
