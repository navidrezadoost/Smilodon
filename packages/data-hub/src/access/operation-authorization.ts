/**
 * Operation authorization (SM-DH-GA-01-S1 / DH-GA-SEC-01).
 *
 * A small, explicit CAPTURE of the authorization lifecycle that a long-running asynchronous
 * operation (snapshot install, delta apply, reclamation, a bounded read / stream) began under.
 *
 * The problem this solves: `ScopedHub` guards at the ENTRY of an async operation, but the operation
 * then performs many `await`s (chunk downloads, staging transactions, several publish-phase
 * transactions). A `revoke()`, `lock()`, tenant switch, or a newer-epoch re-authorization can land
 * *between* the entry guard and the actual publication / destructive-mutation transaction. Checking
 * only at entry (or only "before publish" as a separate, pre-await step) leaves a TOCTOU window in
 * which a superseded operation can still commit a protected mutation.
 *
 * This type captures, at operation start, `(scopeIdentity, epoch)` and answers a single question:
 * *is this authorization lifecycle still the current one?* It is deliberately built ONLY on the
 * existing {@link AccessGate} — there is no second authorization subsystem, and IndexedDB is never
 * consulted as an authentication authority (the persisted DB stores no credentials and cannot
 * authenticate). The check is a client-side guard against the operation outliving its grant; it is
 * not, and must not be described as, server-side authorization or protection against arbitrary
 * same-origin JavaScript.
 *
 * The load-bearing use is re-validating {@link OperationAuthorization.isCurrent} INSIDE the atomic
 * publication / destructive-mutation transaction. An already-committed IndexedDB transaction cannot
 * be retroactively rolled back; the guarantee is only that a transaction is *not started* (or is
 * aborted before it commits its pointer flip) once the owning grant is obsolete.
 */

import { AccessDeniedError, RevokedError } from '../errors';
import type { AccessGate, AccessState } from './access-gate';

/** The captured authorization tuple for an operation. */
export interface OperationAuthorizationSnapshot {
  readonly scopeIdentity: string;
  /** The authorization epoch observed when the operation began. */
  readonly epoch: number;
}

/**
 * A check that answers whether a captured authorization lifecycle is still current, and throws a
 * structured error describing WHY it is obsolete (revoked / locked / replaced / scope-changed).
 *
 * Both functions are *pure reads* of the caller's {@link AccessGate} — they never mutate it.
 */
export interface OperationAuthorization {
  /** The captured `(scopeIdentity, epoch)` snapshot at operation start. */
  readonly snapshot: OperationAuthorizationSnapshot;
  /**
   * True iff the gate still authorizes `snapshot.scopeIdentity` at exactly `snapshot.epoch`
   * (not revoked, not locked, not expired, scope unchanged, epoch not replaced).
   */
  isCurrent(): boolean;
  /**
   * Assert {@link isCurrent}; throw a structured {@link AccessDeniedError} / {@link RevokedError}
   * describing why the authorization is obsolete. Use inside a transaction whose abort-on-throw
   * semantics you rely on to prevent an unauthorized commit.
   */
  assertCurrent(phase: string): void;
  /**
   * The gate's CURRENT lifecycle state at the moment of the call (`locked` / `unlocked` /
   * `revoked`). A read-only diagnostic used to classify why an operation became obsolete (e.g. a
   * hard revocation vs a lock / newer-epoch replacement). Never an authentication authority.
   */
  currentState(): AccessState;
}

/**
 * Build an {@link OperationAuthorization} from a live {@link AccessGate} for a scope.
 *
 * Captures the gate's current epoch (0 when the gate is locked/revoked — an operation started under
 * no grant is never current until a fresh grant exists, which a new capture would observe).
 *
 * The gate is captured by reference, so this object reflects the *live* gate state at check time
 * (a subsequent `revoke()`/`lock()`/`unlock(newEpoch)` is observed by {@link isCurrent}). That is
 * the whole point: the operation carries the *identity of the grant it started under* and can be
 * rejected once that grant is no longer the current one.
 */
export function captureAuthorization(gate: AccessGate, scopeIdentity: string): OperationAuthorization {
  const grant = gate.currentGrant();
  const snapshot: OperationAuthorizationSnapshot = {
    scopeIdentity,
    epoch: grant && grant.scopeIdentity === scopeIdentity ? grant.epoch : 0,
  };
  const isCurrent = (): boolean => {
    const current = gate.currentGrant();
    return (
      current !== null &&
      current.scopeIdentity === snapshot.scopeIdentity &&
      current.epoch === snapshot.epoch &&
      gate.allows(snapshot.scopeIdentity)
    );
  };
  return {
    snapshot,
    isCurrent,
    currentState(): AccessState {
      return gate.currentState();
    },
    assertCurrent(phase: string): void {
      if (isCurrent()) return;
      // Distinguish revocation for a clearer error than a generic denial.
      if (gate.currentState() === 'revoked') {
        throw new RevokedError(`authorization revoked: ${phase} rejected`);
      }
      throw new AccessDeniedError(`authorization is no longer current: ${phase} rejected`, {
        phase,
        capturedScope: snapshot.scopeIdentity,
        capturedEpoch: snapshot.epoch,
        currentState: gate.currentState(),
        currentEpoch: gate.currentGrant()?.epoch ?? null,
      });
    },
  };
}
