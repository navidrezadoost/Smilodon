/**
 * P02-W06 — Minimum Access Gate: locked-by-default, epoch, revocation, scope isolation,
 * and enforcement on ALL read/write/publication entry points via ScopedHub.
 */
import { describe, it, expect } from 'vitest';
import { AccessGate } from '../src/access/access-gate';
import { ScopedHub } from '../src/access/scoped-hub';
import { SnapshotInstaller } from '../src/storage/installer';
import {
  AccessDeniedError,
  RevokedError,
  ScopeMismatchError,
} from '../src/errors';
import { makeStore, toChunks, makeRecords, REF } from './helpers';

describe('W06 — AccessGate state machine', () => {
  it('is locked by default and denies access', () => {
    const gate = new AccessGate();
    expect(gate.currentState()).toBe('locked');
    expect(() => gate.assertAccess(REF.scopeIdentity)).toThrow(AccessDeniedError);
    expect(gate.allows(REF.scopeIdentity)).toBe(false);
  });

  it('unlocks for a scope and permits matching access', () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    expect(gate.currentState()).toBe('unlocked');
    expect(gate.allows(REF.scopeIdentity)).toBe(true);
  });

  it('rejects a stale / replayed epoch', () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 5);
    expect(() => gate.unlock(REF.scopeIdentity, 5)).toThrow(AccessDeniedError);
    expect(() => gate.unlock(REF.scopeIdentity, 4)).toThrow(AccessDeniedError);
    // Higher epoch is accepted.
    gate.unlock(REF.scopeIdentity, 6);
    expect(gate.currentGrant()?.epoch).toBe(6);
  });

  it('enforces cross-scope isolation', () => {
    const gate = new AccessGate();
    gate.unlock('tenant-a', 1);
    expect(() => gate.assertAccess('tenant-b')).toThrow(ScopeMismatchError);
  });

  it('revocation fails closed until re-armed', () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    gate.revoke();
    expect(gate.currentState()).toBe('revoked');
    expect(() => gate.assertAccess(REF.scopeIdentity)).toThrow(RevokedError);
    expect(() => gate.unlock(REF.scopeIdentity, 2)).toThrow(RevokedError);
    // Re-arm with a strictly greater epoch.
    gate.rearm(REF.scopeIdentity, 2);
    expect(gate.allows(REF.scopeIdentity)).toBe(true);
  });

  it('expires a stale grant when maxGrantAgeMs is set', () => {
    let t = 1000;
    const gate = new AccessGate({ maxGrantAgeMs: 1000, now: () => t });
    gate.unlock(REF.scopeIdentity, 1);
    expect(gate.allows(REF.scopeIdentity)).toBe(true);
    t += 1500; // beyond max age
    expect(gate.allows(REF.scopeIdentity)).toBe(false);
  });
});

describe('W06 — ScopedHub gates ALL entry points', () => {
  it('denies manifest read while locked', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const gate = new AccessGate();
    const hub = new ScopedHub(gate, store, installer);
    await expect(hub.getActiveManifest(REF)).rejects.toBeInstanceOf(AccessDeniedError);
    await store.close();
  });

  it('denies publication while locked; permits when unlocked for the scope', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const gate = new AccessGate();
    const hub = new ScopedHub(gate, store, installer);

    await expect(hub.installSnapshot(REF, toChunks(makeRecords(10), 5))).rejects.toBeInstanceOf(
      AccessDeniedError,
    );

    gate.unlock(REF.scopeIdentity, 1);
    const res = await hub.installSnapshot(REF, toChunks(makeRecords(10), 5));
    expect(res.integrityMetadata.recordCount).toBe(10);
    await store.close();
  });

  it('denies cross-scope read even when unlocked', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const gate = new AccessGate();
    const hub = new ScopedHub(gate, store, installer);
    gate.unlock('tenant-a', 1);
    const otherScope = { ...REF, scopeIdentity: 'tenant-b' };
    await expect(hub.getActiveManifest(otherScope)).rejects.toBeInstanceOf(ScopeMismatchError);
    await store.close();
  });

  it('revocation immediately blocks subsequent reads', async () => {
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const gate = new AccessGate();
    const hub = new ScopedHub(gate, store, installer);
    gate.unlock(REF.scopeIdentity, 1);
    await hub.installSnapshot(REF, toChunks(makeRecords(5), 5));
    gate.revoke();
    await expect(hub.getActiveManifest(REF)).rejects.toBeInstanceOf(RevokedError);
    await store.close();
  });
});
