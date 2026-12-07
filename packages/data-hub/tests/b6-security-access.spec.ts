/**
 * B6 — Security / access CONTRACT audit (consolidated).
 *
 * A single, readable guard over the security invariants the GA directive pins for the data hub.
 * It complements `access.spec.ts` (per-state gate mechanics) and the per-defect suites by asserting
 * the *contract* end to end:
 *
 *   1. LOCKED BY DEFAULT          — every ScopedHub entry point fails closed before unlock.
 *   2. UNLOCK / RE-LOCK           — a re-lock preserves replay protection; re-unlock requires a
 *                                   strictly greater epoch (a replayed epoch is rejected).
 *   3. IDENTITY / TENANT CHANGE   — switching the unlocked scope denies the previous scope and
 *                                   only serves the newly unlocked one; cross-scope is never served.
 *   4. AUTHORIZATION EXPIRY       — an expired grant is denied at the next access (no "sticky" access).
 *   5. ENTRY-LEVEL REVOCATION     — a `checkAccess()` / coordinator gate that observes a revoke
 *                                   BEFORE publication settles the attempt `access-blocked`. NOTE: this
 *                                   is the ENTRY guard, NOT proof that an in-flight publication is
 *                                   prevented — a coordinator check after `strategy.run` returns cannot
 *                                   undo an already-committed publish. That in-flight guarantee lives in
 *                                   `sec01-operation-authorization.spec.ts` (SEC-01), which re-validates
 *                                   the grant INSIDE the atomic publish/destructive transaction.
 *   6. ENTRY-GUARD GC / INSTALL    — the ScopedHub entry guard refuses a locked/revoked install or
 *                                   reclamation *before it begins*. NOTE: this proves fail-closed at
 *                                   entry; a revoke that lands DURING an in-flight install/GC pass is
 *                                   covered by SEC-01 (publish-boundary + `access-obsolete`), not here.
 *   7. INTEGRITY IS NOT CRYPTO    — the built-in digest is a deterministic FNV-1a trap detector, not a
 *                                   cryptographic authenticator (no SHA/MD5 dependency; equal input ⇒
 *                                   equal digest, and it distinguishes corruption).
 *   8. NO CREDENTIAL SURFACE      — the access API carries only scope/epoch (never a credential/token)
 *                                   and the library constructs no auth headers. NOTE: this does NOT
 *                                   prove that credentials never enter logs or persistence on the
 *                                   HOST side — credential/Cookie/Authorization-header transport is the
 *                                   host transport's responsibility, not the data hub's.
 */
import { describe, it, expect } from 'vitest';
import { AccessGate } from '../src/access/access-gate';
import { ScopedHub } from '../src/access/scoped-hub';
import { SnapshotInstaller } from '../src/storage/installer';
import { SyncCoordinator } from '../src/sync/coordinator';
import type { SyncStrategy, StrategyRunContext, StrategyOutcome } from '../src/sync/coordinator';
import type { SyncIdentity } from '../src/sync/types';
import {
  digestChunk,
  digestChunks,
  digestDelta,
  fnv1a32,
} from '../src/storage/integrity';
import {
  AccessDeniedError,
  RevokedError,
  ScopeMismatchError,
  SyncAccessBlockedError,
} from '../src/errors';
import { makeStore, toChunks, makeRecords, REF } from './helpers';

const OTHER: typeof REF = { ...REF, scopeIdentity: 'tenant-b' };

function hub(opts: { gate?: AccessGate } = {}): {
  gate: AccessGate;
  hub: ScopedHub;
  store: Awaited<ReturnType<typeof makeStore>>['store'];
} {
  const { store } = makeStore();
  const gate = opts.gate ?? new AccessGate();
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  return { gate, hub: new ScopedHub(gate, store, installer), store };
}

// ===========================================================================
// 1. Locked by default — every entry point fails closed
// ===========================================================================

describe('B6 — locked by default: ALL ScopedHub entry points fail closed', () => {
  it('every read/write/lifecycle entry point rejects while locked', async () => {
    const { hub: h, store } = hub();
    const chunkIter = () => toChunks(makeRecords(5), 5);
    await expect(h.getActiveManifest(REF)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.resolveByKeys(REF, 1, ['r0'])).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.countRecords(REF, 1)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.readPage(REF, 1, { limit: 5 })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.installSnapshot(REF, chunkIter())).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.recover(REF)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.reclaimRetired(REF)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.listRevisions(REF)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.readNavProjection(REF, 1, 'fp')).rejects.toBeInstanceOf(AccessDeniedError);
    await store.close();
  });
});

// ===========================================================================
// 2. Unlock / re-lock semantics
// ===========================================================================

describe('B6 — unlock / re-lock preserves replay protection', () => {
  it('lock() denies access but keeps the last epoch for replay protection', () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 3);
    expect(gate.allows(REF.scopeIdentity)).toBe(true);
    gate.lock();
    expect(gate.currentState()).toBe('locked');
    expect(gate.allows(REF.scopeIdentity)).toBe(false);
    // A replayed (equal or lower) epoch is still rejected after a re-lock.
    expect(() => gate.unlock(REF.scopeIdentity, 3)).toThrow(AccessDeniedError);
    expect(() => gate.unlock(REF.scopeIdentity, 2)).toThrow(AccessDeniedError);
    // A strictly greater epoch re-unlocks.
    gate.unlock(REF.scopeIdentity, 4);
    expect(gate.allows(REF.scopeIdentity)).toBe(true);
    expect(gate.currentGrant()?.epoch).toBe(4);
  });

  it('lock() is idempotent and lock-before-unlock leaves the gate locked', () => {
    const gate = new AccessGate();
    gate.lock();
    gate.lock();
    expect(gate.currentState()).toBe('locked');
    expect(gate.allows(REF.scopeIdentity)).toBe(false);
  });
});

// ===========================================================================
// 3. Identity / tenant change — cross-scope never served
// ===========================================================================

describe('B6 — identity/tenant change is isolated', () => {
  it('switching the unlocked scope denies the previous scope and serves only the new one', async () => {
    const { hub: h, store } = hub();
    const gate = (h as unknown as { gate: AccessGate }).gate;
    gate.unlock(REF.scopeIdentity, 1);
    await h.installSnapshot(REF, toChunks(makeRecords(5), 5));

    // A tenant switch re-authorizes at a greater epoch for a DIFFERENT scope.
    gate.unlock(OTHER.scopeIdentity, 2);
    // The previously-served scope is now a cross-scope request → rejected.
    await expect(h.getActiveManifest(REF)).rejects.toBeInstanceOf(ScopeMismatchError);
    // The new scope is served (fresh, empty dataset in the same store — isolated by scope key).
    const m = await h.getActiveManifest(OTHER);
    expect(m).toBeNull();
    await store.close();
  });

  it('a mismatched scope is rejected even while a valid different scope is unlocked', async () => {
    const { hub: h, store } = hub();
    const gate = (h as unknown as { gate: AccessGate }).gate;
    gate.unlock(REF.scopeIdentity, 1);
    await expect(h.countRecords({ ...REF, scopeIdentity: 'tenant-z' }, 1)).rejects.toBeInstanceOf(
      ScopeMismatchError,
    );
    await store.close();
  });
});

// ===========================================================================
// 4. Authorization expiry — no sticky access
// ===========================================================================

describe('B6 — authorization expiry denies the next access', () => {
  it('an expired grant stops access on the next entry point (ScopedHub)', async () => {
    let t = 1000;
    const gate = new AccessGate({ maxGrantAgeMs: 1000, now: () => t });
    const { hub: h, store } = hub({ gate });
    gate.unlock(REF.scopeIdentity, 1);
    await h.installSnapshot(REF, toChunks(makeRecords(3), 3));
    t += 5000; // grant expired
    await expect(h.getActiveManifest(REF)).rejects.toBeInstanceOf(AccessDeniedError);
    // Re-authorize with a greater epoch to regain access.
    gate.unlock(REF.scopeIdentity, 2);
    expect(await h.getActiveManifest(REF)).not.toBeNull();
    await store.close();
  });
});

// ===========================================================================
// 5. Entry-level revocation — the coordinator rejects an attempt whose strategy
//    observed a revoke BEFORE returning (NOT durable-publication proof; see SEC-01).
// ===========================================================================

describe('B6 — entry-level revocation settles the attempt access-blocked (coordinator gate)', () => {
  const SID: SyncIdentity = {
    scopeIdentity: REF.scopeIdentity,
    datasetKey: REF.datasetKey,
    definitionVersion: 'v1',
  };

  // NOTE: this strategy is SYNTHETIC — it returns a `committed` outcome without touching storage. It
  // proves the COORDINATOR's post-run gate settles the attempt `access-blocked` when the grant went
  // obsolete before `run` returned. It is NOT evidence that a real in-flight durable publication is
  // prevented (a coordinator check after `run` cannot undo a committed publish). The real durable
  // guarantee is proven in sec01-operation-authorization.spec.ts against the live SnapshotInstaller.
  it('a revoke observed before the strategy returns → coordinator settles access-blocked, no committed revision', async () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    const strat: SyncStrategy = {
      kind: 'snapshot-once',
      async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
        ctx.enter('downloading');
        ctx.checkAccess();
        gate.revoke(); // revocation lands mid-sync, after staging, before the coordinator's commit gate
        return { kind: 'committed', via: 'full-snapshot', datasetRevision: 9 };
      },
    };
    const coord = new SyncCoordinator({
      gate,
      resolveStrategy: () => strat,
      now: () => 1000,
      sleep: async () => {},
    });
    const res = await coord.sync(SID);
    expect(res.kind).toBe('access-blocked');
    expect(coord.freshness(SID).committedRevision).toBeNull();
  });

  it('a checkAccess() that observes revocation throws SyncAccessBlockedError before staging', async () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    let error: unknown = null;
    const strat: SyncStrategy = {
      kind: 'snapshot-once',
      async run(ctx: StrategyRunContext): Promise<StrategyOutcome> {
        ctx.enter('downloading');
        gate.revoke();
        try {
          ctx.checkAccess();
        } catch (e) {
          error = e;
        }
        return { kind: 'committed', via: 'full-snapshot', datasetRevision: 9 };
      },
    };
    const coord = new SyncCoordinator({ gate, resolveStrategy: () => strat, now: () => 1000, sleep: async () => {} });
    const res = await coord.sync(SID);
    expect(error).toBeInstanceOf(SyncAccessBlockedError);
    expect(res.kind).toBe('access-blocked');
  });
});

// ===========================================================================
// 6. Entry-guard refusal — a locked/revoked ScopedHub refuses to BEGIN an install/GC.
//    (A revoke DURING an in-flight pass is covered by SEC-01, not here.)
// ===========================================================================

describe('B6 — entry guard refuses a locked/revoked install or reclamation before it begins', () => {
  it('a lock before the second install attempt is refused at entry; the active revision is unchanged', async () => {
    const { hub: h, store, gate } = hub();
    gate.unlock(REF.scopeIdentity, 1);
    // Install a baseline.
    await h.installSnapshot(REF, toChunks(makeRecords(5), 5));
    const before = await h.getActiveManifest(REF);
    expect(before).not.toBeNull();

    // A fresh attempt: the guard passes up front, then the gate is locked before the next attempt
    // begins; the locked hub refuses to even start the second install (fail closed).
    gate.lock();
    await expect(h.installSnapshot(REF, toChunks(makeRecords(5, 'x'), 5))).rejects.toBeInstanceOf(
      AccessDeniedError,
    );
    // Re-authorize (greater epoch) purely to inspect: the active revision is unchanged.
    gate.unlock(REF.scopeIdentity, 2);
    const after = await h.getActiveManifest(REF);
    expect(after?.datasetRevision).toBe(before?.datasetRevision);
    await store.close();
  });

  it('the reclamation GC entry point fails closed once revoked (no destructive work on a revoked pass)', async () => {
    const { hub: h, store, gate } = hub();
    gate.unlock(REF.scopeIdentity, 1);
    await h.installSnapshot(REF, toChunks(makeRecords(5), 5));
    gate.revoke();
    await expect(h.reclaimRetired(REF)).rejects.toBeInstanceOf(RevokedError);
    await store.close();
  });
});

// ===========================================================================
// 7. Integrity is NOT cryptographic
// ===========================================================================

describe('B6 — built-in integrity digest is a deterministic non-crypto trap detector', () => {
  it('fnv1a32 is deterministic and fixed-width hex (no crypto dependency)', () => {
    expect(fnv1a32('abc')).toMatch(/^[0-9a-f]{8}$/);
    expect(fnv1a32('abc')).toBe(fnv1a32('abc')); // deterministic
    expect(fnv1a32('abc')).not.toBe(fnv1a32('abd')); // distinguishes corruption
    // Known FNV-1a 32-bit vector for "abc".
    expect(fnv1a32('abc')).toBe('1a47e90b');
  });

  it('digestChunk is order- and substitution-sensitive (detects key/value swaps and truncation)', () => {
    const a = digestChunk([
      { key: 'k1', value: 1 },
      { key: 'k2', value: 2 },
    ]);
    const swapped = digestChunk([
      { key: 'k2', value: 2 },
      { key: 'k1', value: 1 },
    ]);
    const substituted = digestChunk([
      { key: 'k1', value: 2 },
      { key: 'k2', value: 1 },
    ]);
    const truncated = digestChunk([{ key: 'k1', value: 1 }]);
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    expect(swapped).not.toBe(a); // order matters
    expect(substituted).not.toBe(a); // substitution detected
    expect(truncated).not.toBe(a); // truncation detected
  });

  it('aggregate + delta digests are stable and base-distinguishing', () => {
    const c1 = digestChunk([{ key: 'a', value: 1 }]);
    const c2 = digestChunk([{ key: 'b', value: 2 }]);
    expect(digestChunks([c1, c2])).toBe(digestChunks([c1, c2]));
    expect(digestChunks([c1, c2])).not.toBe(digestChunks([c2, c1]));
    // A no-op delta at base R differs from a no-op delta at base R+1.
    expect(digestDelta(1, [])).not.toBe(digestDelta(2, []));
    // Replaying the same change set over the same base is idempotent.
    const ops = [
      { key: 'z', deleted: false, value: 9 },
      { key: 'a', deleted: true },
    ];
    expect(digestDelta(5, ops)).toBe(digestDelta(5, [...ops].reverse()));
  });
});

// ===========================================================================
// 8. No credential/token on the access API. (Credential TRANSPORT — Cookie/Authorization headers —
//    is the HOST transport's responsibility; the data hub neither transports nor authenticates.)
//    These checks assert the SHAPE of the access API, not that credentials never reach host logs.
// ===========================================================================

describe('B6 — the access API carries only scope/epoch (no credential surface)', () => {
  it('AccessGate.unlock takes (scopeIdentity, epoch) only — never a credential/token', () => {
    // The arity itself is part of the contract: no third credential argument.
    expect(AccessGate.prototype.unlock.length).toBe(2);
    expect(AccessGate.prototype.rearm.length).toBe(2);
    // assertAccess takes only the scope identity.
    expect(AccessGate.prototype.assertAccess.length).toBe(1);
  });

  it('a grant carries only scope + epoch + issuedAt — no token/secret fields', () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    const grant = gate.currentGrant()!;
    expect(Object.keys(grant).sort()).toEqual(['epoch', 'issuedAt', 'scopeIdentity']);
  });
});
