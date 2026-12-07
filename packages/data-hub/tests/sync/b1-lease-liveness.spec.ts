/**
 * SM-DH-GA-01 · WP B1 — Cross-tab lease liveness.
 *
 * A naive per-tab LeaseRegistry leaves cross-tab GC blind (a frozen holder could pin a revision for
 * the whole retention window; a healthy holder got no credit at all). B1 mirrors live leases onto
 * the shared advisory channel via bounded, coalesced heartbeats so a peer's GC can distinguish:
 *
 *   - a HEALTHY holder (recent heartbeat)  ⇒ probe `true`      (protects the revision),
 *   - a FROZEN/closed holder (silent)      ⇒ probe `false`     (may be reclaimed),
 *   - NO knowledge at all                  ⇒ probe `'unknown'` (falls back to the retention floor).
 *
 * Hard invariants verified here:
 *   - The heartbeat is ADVISORY, never authoritative (absence ⇒ `'unknown'`, never `false`).
 *   - A frozen tab can NEVER pin forever: a lapsed heartbeat expires on the OBSERVER's clock after a
 *     bounded `maxSilenceMs`, even if the holder's last claimed expiry was far in the future.
 *   - Protection is only ever lengthened up to a bounded TTL; it never shortens the retention floor.
 *   - The heartbeat timer is cancelled on dispose (no leaked timer / no continued broadcasts).
 *
 * All timing is driven by a manual clock; the heartbeat timer uses vitest fake timers, so the suite
 * is deterministic (no wall-clock sleeps).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  RevisionChannel,
  LeaseRegistry,
  CrossTabCoordinator,
  type BroadcastChannelLike,
  type ChannelFactory,
  type CoordinationMessage,
} from '../../src/sync/cross-tab';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { REF, makeRecords } from '../helpers';
import type { DatasetRef } from '../../src/types';

// A shared in-memory BroadcastChannel bus (same model as cross-tab.spec.ts).
function fakeChannelBus() {
  const buses = new Map<string, BroadcastChannelLike[]>();
  const factory: ChannelFactory = (name: string) => {
    let listeners = buses.get(name);
    if (!listeners) {
      listeners = [];
      buses.set(name, listeners);
    }
    const self: BroadcastChannelLike = {
      onmessage: null,
      postMessage(message: unknown) {
        for (const c of listeners!) {
          if (c === self) continue;
          c.onmessage?.({ data: JSON.parse(JSON.stringify(message)) });
        }
      },
      close() {
        const i = listeners!.indexOf(self);
        if (i >= 0) listeners!.splice(i, 1);
      },
    };
    listeners.push(self);
    return self;
  };
  return { factory };
}

describe('SM-DH-GA-01 · B1 — lease probe (co-located + cross-tab mirror)', () => {
  it('local lease: live ⇒ true, expired ⇒ false; probe returns true while local lease lives', () => {
    let t = 1_000;
    const reg = new LeaseRegistry(() => t);
    const release = reg.acquire('scope', 'ds', 5, 100, 'tabA');
    expect(reg.probe('scope', 'ds', 5)).toBe(true);
    t = 1_100;
    expect(reg.isLeaseLive('scope', 'ds', 5)).toBe(false);
    // After local expiry with no peer knowledge, probe is 'unknown' (fail-safe), never false.
    expect(reg.probe('scope', 'ds', 5)).toBe('unknown');
    release();
  });

  it('optimistic renew extends a live lease but never resurrects an expired/released one', () => {
    let t = 0;
    const reg = new LeaseRegistry(() => t);
    const release = reg.acquire('scope', 'ds', 7, 100, 'tabA');
    t = 90;
    expect(reg.renew('scope', 'ds', 7, 100)).toBe(true); // still live → renewed to 190
    t = 189;
    expect(reg.isLeaseLive('scope', 'ds', 7)).toBe(true);
    t = 190;
    expect(reg.isLeaseLive('scope', 'ds', 7)).toBe(false);
    // Renewal of a lapsed lease fails and does not bring it back.
    expect(reg.renew('scope', 'ds', 7, 100)).toBe(false);
    expect(reg.isLeaseLive('scope', 'ds', 7)).toBe(false);
    release(); // no-op after lapse
  });
});

describe('SM-DH-GA-01 · B1 — cross-tab heartbeat liveness', () => {
  it('peer heartbeat is observed as live (true); silence beyond maxSilence expires it to false', () => {
    let t = 0;
    // Observer clock is independent; we set it explicitly per step.
    const observer = new LeaseRegistry(() => t);
    // Peer (tab A) holds revision 5, claims expiry far in the future (its own clock).
    observer.observeHeartbeat({
      scopeIdentity: 'scope',
      leases: [{ datasetKey: 'ds', revision: 5, expiresAt: 1_000_000 }],
    });
    expect(observer.probe('scope', 'ds', 5)).toBe(true);
    // Still within maxSilence of the last heartbeat ⇒ still live.
    t = 9_999; // default maxSilenceMs = 10_000
    expect(observer.probe('scope', 'ds', 5)).toBe(true);
    // Heartbeat has been silent for >= maxSilenceMs ⇒ holder considered frozen ⇒ not live.
    t = 10_000;
    expect(observer.probe('scope', 'ds', 5)).toBe(false);
    // Once lapsed and dropped, further probes are 'unknown' (no knowledge — never a sticky false).
    expect(observer.probe('scope', 'ds', 5)).toBe('unknown');
  });

  it('a FRESH heartbeat keeps a holder live even though its claimed expiry is far away', () => {
    let t = 0;
    const observer = new LeaseRegistry(() => t);
    observer.observeHeartbeat({
      scopeIdentity: 'scope',
      leases: [{ datasetKey: 'ds', revision: 5, expiresAt: 50 }], // claims near expiry
    });
    // Even past the claimed expiry, a RECENT heartbeat means the holder is alive and renewing.
    // (The claimed expiry is the holder's clock; the observer bounds it by silence, not the claim.)
    t = 100;
    observer.observeHeartbeat({
      scopeIdentity: 'scope',
      leases: [{ datasetKey: 'ds', revision: 5, expiresAt: 200 }],
    });
    expect(observer.probe('scope', 'ds', 5)).toBe(true);
  });

  it('a frozen tab cannot pin a revision forever: claimed-expiry alone does not protect across silence', () => {
    let t = 0;
    const observer = new LeaseRegistry(() => t);
    // Holder claims a one-year lease then freezes (no more heartbeats).
    observer.observeHeartbeat({
      scopeIdentity: 'scope',
      leases: [{ datasetKey: 'ds', revision: 5, expiresAt: 365 * 24 * 3600_000 }],
    });
    expect(observer.probe('scope', 'ds', 5)).toBe(true);
    // After maxSilence the frozen holder no longer protects, even though its claim was a year out.
    t = 60_000;
    expect(observer.probe('scope', 'ds', 5)).toBe(false);
  });

  it('per-revision isolation: a live lease on one revision does not protect another', () => {
    let t = 0;
    const observer = new LeaseRegistry(() => t);
    observer.observeHeartbeat({
      scopeIdentity: 'scope',
      leases: [{ datasetKey: 'ds', revision: 5, expiresAt: 1_000_000 }],
    });
    expect(observer.probe('scope', 'ds', 5)).toBe(true);
    expect(observer.probe('scope', 'ds', 6)).toBe('unknown');
  });

  it('scope isolation: a lease in one scope never protects the same revision in another', () => {
    let t = 0;
    const observer = new LeaseRegistry(() => t);
    observer.observeHeartbeat({
      scopeIdentity: 'tenant-a',
      leases: [{ datasetKey: 'ds', revision: 5, expiresAt: 1_000_000 }],
    });
    expect(observer.probe('tenant-a', 'ds', 5)).toBe(true);
    expect(observer.probe('tenant-b', 'ds', 5)).toBe('unknown');
  });
});

describe('SM-DH-GA-01 · B1 — heartbeat over the channel (bounded, coalesced, cancellable)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('mirrors live leases onto peers and coalesces all leases into one message per interval', () => {
    const bus = fakeChannelBus();
    const tabA = new RevisionChannel(bus.factory, 'scope', 'A');
    const tabB = new RevisionChannel(bus.factory, 'scope', 'B');
    const received: CoordinationMessage[] = [];
    tabB.subscribe((m) => received.push(m));

    let t = 0;
    const leasesA = new LeaseRegistry(() => t);
    leasesA.acquire('scope', 'ds', 5, 10_000, 'A');
    leasesA.acquire('scope', 'ds', 6, 10_000, 'A');
    leasesA.startHeartbeat(tabA, 'scope', { intervalMs: 1_000, maxSilenceMs: 2_000 });

    vi.advanceTimersByTime(1_000);
    const hb = received.filter((m) => m.type === 'lease-heartbeat');
    expect(hb).toHaveLength(1); // coalesced: ONE message carrying both leases
    if (hb[0].type === 'lease-heartbeat') {
      expect(hb[0].tabId).toBe('A');
      expect(hb[0].leases.map((l) => l.revision).sort()).toEqual([5, 6]);
    }
    leasesA.stopHeartbeat();
    void t;
  });

  it('heartbeats are cancelled on stop/dispose: no broadcasts continue afterwards', () => {
    const bus = fakeChannelBus();
    const tabA = new RevisionChannel(bus.factory, 'scope', 'A');
    const tabB = new RevisionChannel(bus.factory, 'scope', 'B');
    const received: CoordinationMessage[] = [];
    tabB.subscribe((m) => received.push(m));

    const leasesA = new LeaseRegistry(() => 0);
    leasesA.acquire('scope', 'ds', 5, 10_000, 'A');
    leasesA.startHeartbeat(tabA, 'scope', { intervalMs: 1_000, maxSilenceMs: 2_000 });
    vi.advanceTimersByTime(1_000);
    const afterFirst = received.filter((m) => m.type === 'lease-heartbeat').length;
    expect(afterFirst).toBe(1);

    leasesA.stopHeartbeat();
    vi.advanceTimersByTime(10_000);
    const afterStop = received.filter((m) => m.type === 'lease-heartbeat').length;
    expect(afterStop).toBe(afterFirst); // no further messages
  });

  it('no shared channel degrades cleanly: startHeartbeat is a no-op, no timer leaked', () => {
    const ch = new RevisionChannel(null, 'scope', 'A');
    const reg = new LeaseRegistry(() => 0);
    reg.acquire('scope', 'ds', 5, 10_000, 'A');
    expect(() => reg.startHeartbeat(ch, 'scope', { intervalMs: 1_000 })).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('CrossTabCoordinator enables heartbeats end-to-end and a peer GC probe sees the holder as live', () => {
    const bus = fakeChannelBus();
    let tA = 0;
    let tB = 0;
    const coordA = new CrossTabCoordinator({
      scopeIdentity: 'scope',
      identity: 'id',
      tabId: 'A',
      channelFactory: bus.factory,
      now: () => tA,
    });
    const coordB = new CrossTabCoordinator({
      scopeIdentity: 'scope',
      identity: 'id',
      tabId: 'B',
      channelFactory: bus.factory,
      now: () => tB,
    });

    coordA.leases.acquire('scope', 'ds', 5, 100_000, 'A');
    coordA.enableLeaseHeartbeats({ intervalMs: 1_000, maxSilenceMs: 2_000 });
    coordB.enableLeaseHeartbeats({ intervalMs: 1_000, maxSilenceMs: 2_000 });

    vi.advanceTimersByTime(1_000); // A broadcasts; B ingests
    const probeB = coordB.gcLeaseProbe();
    expect(probeB('scope', 'ds', 5)).toBe(true); // B's GC honors A's live lease

    // A freezes (stop advancing its heartbeat / dispose). B's probe goes definitively false.
    coordA.disableLeaseHeartbeats();
    tB = 3_000; // > maxSilence since last observed
    expect(probeB('scope', 'ds', 5)).toBe(false);

    coordA.dispose();
    coordB.dispose();
  });

  it('dispose stops the heartbeat timer (no leaked interval)', () => {
    const bus = fakeChannelBus();
    const coord = new CrossTabCoordinator({
      scopeIdentity: 'scope',
      identity: 'id',
      tabId: 'A',
      channelFactory: bus.factory,
      now: () => 0,
    });
    coord.leases.acquire('scope', 'ds', 5, 100_000, 'A');
    coord.enableLeaseHeartbeats({ intervalMs: 1_000, maxSilenceMs: 2_000 });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    coord.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('SM-DH-GA-01 · B1 — GC integration: a lapsed lease releases the retention deferral', () => {
  it('a retired revision held only by a LAPSED peer lease is reclaimed after the retention floor', async () => {
    const ref: DatasetRef = { datasetKey: REF.datasetKey, scopeIdentity: REF.scopeIdentity };
    const store = new IdbStore({
      databaseName: `x-b1-${Date.now()}-${Math.random()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    // Two publications ⇒ the first is retired.
    const first = await installer.install(ref, [{ index: 0, records: makeRecords(10) }]);
    await installer.install(ref, [{ index: 0, records: makeRecords(12) }]);

    // GC clock well past the retention floor (retiredAt is real wall time, so use a far-future now).
    const farFuture = Date.now() + 10 * 60_000;

    // Observer sees a LIVE peer lease ⇒ protected (deferred), revision not reclaimed.
    let t = 0;
    const observer = new LeaseRegistry(() => t);
    observer.observeHeartbeat({
      scopeIdentity: ref.scopeIdentity,
      leases: [{ datasetKey: ref.datasetKey, revision: first.datasetRevision, expiresAt: 1_000_000 }],
    });
    const liveProbe = observer.probe.bind(observer);
    const kept = await installer.reclaimRetired(ref, {
      retentionMs: 0,
      now: () => farFuture,
      isLeaseLive: liveProbe,
    });
    expect(kept.reclaimedRevisions).not.toContain(first.datasetRevision);

    // Same observer, now PAST maxSilence since the heartbeat ⇒ the holder is frozen ⇒ reclaim.
    t = 60_000;
    const lapsedProbe = observer.probe.bind(observer);
    const reclaimed = await installer.reclaimRetired(ref, {
      retentionMs: 0,
      now: () => farFuture,
      isLeaseLive: lapsedProbe,
    });
    expect(reclaimed.reclaimedRevisions).toContain(first.datasetRevision);
    await store.close();
  });
});
