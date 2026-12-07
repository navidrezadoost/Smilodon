/**
 * P05-W07 — Freshness, offline and access handling.
 *
 * Proves the P05 invariants at the freshness/offline/access seam:
 *  - The consumer-facing `FreshnessView` never serves silent-stale data: `strict-online` refuses
 *    cache as authoritative and `bounded-offline` refuses past its window (invariant #2, ADR-006).
 *  - Locked/revoked scopes are never servable and never syncable (invariant #4).
 *  - Offline devices do not attempt network syncs (except on the reconnect that flips them online),
 *    while still serving within policy.
 *
 * Uses the REAL coordinator + ConditionalSnapshotPolicy + MockSyncBackend to produce authentic
 * freshness states, plus pure `assessFreshness` unit tests for the decision matrix.
 */
import { describe, it, expect } from 'vitest';
import { AccessGate } from '../../src/access/access-gate';
import { SnapshotInstaller } from '../../src/storage/installer';
import { SyncCoordinator, type SyncStrategy } from '../../src/sync/coordinator';
import { makePolicy, type PolicyConfig } from '../../src/sync/policies';
import { MockSyncBackend } from '../../src/sync/testing';
import {
  assessFreshness,
  accessStatus,
  FreshnessMonitor,
  type FreshnessOptions,
} from '../../src/sync/freshness';
import { SyncTriggerScheduler } from '../../src/sync/triggers';
import type { FreshnessState, SyncIdentity } from '../../src/sync/types';
import { makeStore, makeRecords, toChunks, REF } from '../helpers';

const IDENTITY: SyncIdentity = {
  scopeIdentity: REF.scopeIdentity,
  datasetKey: REF.datasetKey,
  definitionVersion: 'v1',
};

/** A hand-built FreshnessState for pure-matrix tests (avoids storage). */
function state(over: Partial<FreshnessState> = {}): FreshnessState {
  return {
    identity: IDENTITY,
    state: 'idle',
    committedRevision: 1,
    lastSynchronizedAt: 1000,
    lastValidatedAt: 1000,
    refreshInProgress: false,
    stale: false,
    lastError: null,
    authorized: true,
    ...over,
  };
}

const bounded = (maxStalenessMs: number, ttlMs?: number): FreshnessOptions => ({
  offlinePolicy: 'bounded-offline',
  maxStalenessMs,
  ttlMs,
});
const strict = (maxStalenessMs: number): FreshnessOptions => ({ offlinePolicy: 'strict-online', maxStalenessMs });

// ---------------------------------------------------------------------------
// Pure decision matrix (assessFreshness)
// ---------------------------------------------------------------------------

describe('P05-W07 — assessFreshness decision matrix', () => {
  it('serves fresh data within the TTL', () => {
    const v = assessFreshness({ state: state(), now: 1500, access: 'authorized', connectivity: 'online', options: bounded(5000, 1000) });
    expect(v.servability).toBe('fresh');
    expect(v.stale).toBe(false);
    expect(v.ageMs).toBe(500);
    expect(v.canSync).toBe(true);
  });

  it('bounded-offline serves stale-but-within-window, refuses past it; never silent-stale', () => {
    // TTL 1000, window 5000: age 3000 → stale but served.
    const within = assessFreshness({ state: state(), now: 4000, access: 'authorized', connectivity: 'offline', options: bounded(5000, 1000) });
    expect(within.stale).toBe(true);
    expect(within.servability).toBe('stale-served');
    // Physically offline → canSync false even though authorized.
    expect(within.canSync).toBe(false);

    // age 6000 > window 5000 → refused (never silent-stale).
    const past = assessFreshness({ state: state(), now: 7000, access: 'authorized', connectivity: 'offline', options: bounded(5000, 1000) });
    expect(past.servability).toBe('stale-refused');
  });

  it('strict-online never serves cache as authoritative when stale', () => {
    // age 6000 > 5000 window → stale; strict-online refuses it as authoritative.
    const v = assessFreshness({ state: state(), now: 7000, access: 'authorized', connectivity: 'online', options: strict(5000) });
    expect(v.stale).toBe(true);
    expect(v.servability).toBe('stale-refused');
    // ...but it may sync (online) to refresh.
    expect(v.canSync).toBe(true);
  });

  it('nothing committed → empty and stale', () => {
    const v = assessFreshness({
      state: state({ committedRevision: null, lastSynchronizedAt: null, lastValidatedAt: null }),
      now: 1000,
      access: 'authorized',
      connectivity: 'online',
      options: bounded(5000),
    });
    expect(v.servability).toBe('empty');
    expect(v.ageMs).toBe(Infinity);
    expect(v.stale).toBe(true);
  });

  it('locked/revoked is never servable and never syncable (invariant #4)', () => {
    const locked = assessFreshness({ state: state(), now: 1200, access: 'locked', connectivity: 'online', options: bounded(5000) });
    expect(locked.servability).toBe('access-blocked');
    expect(locked.canSync).toBe(false);
    const revoked = assessFreshness({ state: state(), now: 1200, access: 'revoked', connectivity: 'online', options: bounded(5000) });
    expect(revoked.servability).toBe('access-blocked');
    expect(revoked.canSync).toBe(false);
  });

  it('a failed sync leaves lastError visible and does not advance timestamps', () => {
    const v = assessFreshness({
      state: state({ lastError: { code: 'SYNC_NETWORK', message: 'boom' } }),
      now: 1200,
      access: 'authorized',
      connectivity: 'offline',
      options: bounded(5000),
    });
    expect(v.lastError).toEqual({ code: 'SYNC_NETWORK', message: 'boom' });
    expect(v.servability).toBe('fresh');
  });
});

// ---------------------------------------------------------------------------
// accessStatus derives from the gate
// ---------------------------------------------------------------------------

describe('P05-W07 — accessStatus', () => {
  it('reflects locked / revoked / authorized', () => {
    const gate = new AccessGate();
    expect(accessStatus(gate, REF.scopeIdentity)).toBe('locked');
    gate.unlock(REF.scopeIdentity, 1);
    expect(accessStatus(gate, REF.scopeIdentity)).toBe('authorized');
    // A different scope is not authorized even while unlocked for ours.
    expect(accessStatus(gate, 'other')).toBe('locked');
    gate.lock();
    expect(accessStatus(gate, REF.scopeIdentity)).toBe('locked');
    gate.revoke();
    expect(accessStatus(gate, REF.scopeIdentity)).toBe('revoked');
  });
});

// ---------------------------------------------------------------------------
// FreshnessMonitor over a REAL coordinator
// ---------------------------------------------------------------------------

function makeHarness(now: () => number) {
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  const backend = new MockSyncBackend();
  const { store } = makeStore();
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const strategy = makePolicy({ kind: 'conditional-snapshot' } as PolicyConfig, { installer, backend, now });
  const coordinator = new SyncCoordinator({ gate, resolveStrategy: () => strategy, now, sleep: async () => {} });
  return { gate, backend, store, installer, coordinator };
}

describe('P05-W07 — FreshnessMonitor over real coordinator', () => {
  it('reports empty before first sync, fresh after, stale after the TTL window', async () => {
    let clock = 10_000;
    const h = makeHarness(() => clock);
    h.backend.snapshot = { value: { kind: 'snapshot', chunks: toChunks(makeRecords(3)) } };

    const monitor = new FreshnessMonitor({
      gate: h.gate,
      options: bounded(60_000, 30_000),
      now: () => clock,
    });

    const before = monitor.view(h.coordinator.freshness(IDENTITY));
    expect(before.servability).toBe('empty');

    await h.coordinator.sync(IDENTITY);
    const after = monitor.view(h.coordinator.freshness(IDENTITY));
    expect(after.servability).toBe('fresh');
    expect(after.committedRevision).toBe(1);

    // Advance past the 30s TTL but within the 60s window → stale-served.
    clock += 40_000;
    const stale = monitor.view(h.coordinator.freshness(IDENTITY));
    expect(stale.stale).toBe(true);
    expect(stale.servability).toBe('stale-served');

    // Past the 60s window → refused.
    clock += 30_000;
    const refused = monitor.view(h.coordinator.freshness(IDENTITY));
    expect(refused.servability).toBe('stale-refused');

    await h.store.close();
    h.coordinator.dispose();
  });

  it('goes access-blocked when the scope is revoked, then re-authorized on rearm', async () => {
    let clock = 1000;
    const h = makeHarness(() => clock);
    h.backend.snapshot = { value: { kind: 'snapshot', chunks: toChunks(makeRecords(3)) } };
    await h.coordinator.sync(IDENTITY);

    const monitor = new FreshnessMonitor({ gate: h.gate, options: bounded(60_000), now: () => clock });
    expect(monitor.view(h.coordinator.freshness(IDENTITY)).servability).toBe('fresh');

    h.gate.revoke();
    const revoked = monitor.view(h.coordinator.freshness(IDENTITY));
    expect(revoked.servability).toBe('access-blocked');
    expect(revoked.access).toBe('revoked');

    h.gate.rearm(REF.scopeIdentity, 2);
    expect(monitor.view(h.coordinator.freshness(IDENTITY)).servability).toBe('fresh');

    await h.store.close();
    h.coordinator.dispose();
  });

  it('reflects connectivity and fires onReconnect only on offline → online', () => {
    let clock = 1000;
    const h = makeHarness(() => clock);
    const reconnects: number[] = [];
    const monitor = new FreshnessMonitor({
      gate: h.gate,
      options: bounded(60_000),
      now: () => clock,
      onReconnect: () => reconnects.push(clock),
    });
    monitor.setConnectivity('offline');
    expect(monitor.connectivity).toBe('offline');
    monitor.setConnectivity('online');
    expect(reconnects).toEqual([1000]);
    // online → offline → no reconnect fire.
    monitor.setConnectivity('offline');
    expect(reconnects).toEqual([1000]);
    h.coordinator.dispose();
  });
});

// ---------------------------------------------------------------------------
// Offline trigger gating
// ---------------------------------------------------------------------------

function gatedStrategy(): { strategy: SyncStrategy; started: () => number; release: () => void } {
  const gates: Array<() => void> = [];
  let runs = 0;
  const strategy: SyncStrategy = {
    kind: 'conditional-snapshot',
    async run(ctx) {
      runs += 1;
      ctx.enter('downloading');
      await new Promise<void>((res) => gates.push(res));
      ctx.enter('applying');
      ctx.enter('publishing');
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: runs };
    },
  };
  return { strategy, started: () => runs, release: () => gates.shift()?.() };
}

describe('P05-W07 — offline trigger gating', () => {
  it('drops interval/sse/manual triggers while offline but lets the reconnect through', async () => {
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    const g = gatedStrategy();
    const coordinator = new SyncCoordinator({ gate, resolveStrategy: () => g.strategy, now: () => 1000, sleep: async () => {} });

    let online = false;
    const skipped: string[] = [];
    const scheduler = new SyncTriggerScheduler({
      coordinator,
      gate,
      targets: [{ identity: IDENTITY }],
      isOnline: () => online,
      onSkipped: (_id, _c, reason) => skipped.push(reason),
    });

    // Offline: interval/manual/sse are dropped, no sync attempted.
    expect(await scheduler.trigger(IDENTITY, 'interval')).toEqual([]);
    expect(await scheduler.refresh(IDENTITY)).toEqual([]);
    expect(
      await scheduler.onNotify({ event: 'revision-changed', scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, revision: 2 }),
    ).toEqual([]);
    expect(g.started()).toBe(0);
    expect(skipped.every((r) => r === 'offline')).toBe(true);

    // Reconnect: connectivity flips and the `online` cause is allowed to attempt a sync.
    online = true;
    const p = scheduler.onOnline();
    await tick();
    expect(g.started()).toBe(1);
    g.release();
    const out = await p;
    expect(out[0]?.kind).toBe('committed');

    scheduler.dispose();
    coordinator.dispose();
  });
});

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
