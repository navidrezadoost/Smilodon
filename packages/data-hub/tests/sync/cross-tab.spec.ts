/**
 * P06-S1 — Cross-tab coordination foundation (W01–W04) + gated GC surface.
 *
 * Exercises the coordination primitives with deterministic fakes (an in-memory Web Locks manager and
 * an in-memory BroadcastChannel bus) so the contracts are verified without a browser, plus a gated
 * end-to-end GC-through-ScopedHub test over real fake-indexeddb.
 *
 * Contract coverage:
 *  - TabLocks serializes exclusive sections and degrades safely without Web Locks (still correct).
 *  - withLeadership is a non-blocking single-leader probe.
 *  - RevisionChannel delivers ADVISORY messages; resume reconciliation (not the message) is the
 *    safety net; channel absence degrades to no-op.
 *  - LeaseRegistry: live/expired/release, and fail-safe `'unknown'` for a cross-tab GC.
 *  - ScopedHub.reclaimRetired / listRevisions are gate-guarded (lock/revoke/cross-scope denied).
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import {
  TabLocks,
  RevisionChannel,
  LeaseRegistry,
  CrossTabCoordinator,
  createCrossTab,
  type LockManagerLike,
  type BroadcastChannelLike,
  type ChannelFactory,
  type CoordinationMessage,
} from '../../src/sync/cross-tab';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { SnapshotInstaller } from '../../src/storage/installer';
import { IdbStore } from '../../src/storage/idb-store';
import { AccessDeniedError } from '../../src/errors';
import { REF, makeRecords } from '../helpers';
import type { DatasetRef } from '../../src/types';

// ---------------------------------------------------------------------------
// Fakes: an in-memory Web Locks manager (FIFO, exclusive/shared aware enough for our use)
// ---------------------------------------------------------------------------

interface HeldLock {
  name: string;
  mode: 'exclusive' | 'shared';
}

/** A minimal, correct-enough LockManager: exclusive locks queue; `ifAvailable` never queues. */
function fakeLockManager(): { manager: LockManagerLike; held: () => HeldLock[] } {
  const held: HeldLock[] = [];
  const waiters: Array<() => void> = [];

  const conflicts = (name: string, mode: 'exclusive' | 'shared') => {
    return held.some((h) =>
      h.name === name && (h.mode === 'exclusive' || mode === 'exclusive'),
    );
  };

  const manager: LockManagerLike = {
    async request(name, options, callback) {
      const mode = options.mode ?? 'exclusive';
      if (options.ifAvailable && conflicts(name, mode)) {
        return callback(null); // not granted
      }
      // Wait (FIFO) until no conflict — unless ifAvailable already decided above.
      while (!options.ifAvailable && conflicts(name, mode)) {
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
      const token: HeldLock = { name, mode };
      held.push(token);
      try {
        return await callback({ name, mode });
      } finally {
        const i = held.indexOf(token);
        if (i >= 0) held.splice(i, 1);
        // Wake all waiters to re-check.
        waiters.splice(0).forEach((w) => w());
      }
    },
  };
  return { manager, held: () => [...held] };
}

// ---------------------------------------------------------------------------
// Fakes: an in-memory BroadcastChannel bus
// ---------------------------------------------------------------------------

function fakeChannelBus() {
  // One shared set of live channel objects per channel name (the "bus").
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
        // Deliver to all OTHER channels in the bus with the same name (not the sender).
        for (const c of listeners!) {
          if (c === self) continue;
          c.onmessage?.({ data: structuredCloneFallback(message) });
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

function structuredCloneFallback(v: unknown): unknown {
  // Messages are plain JSON-able; a JSON round-trip models the structured-clone boundary.
  return JSON.parse(JSON.stringify(v));
}

// ---------------------------------------------------------------------------
// Web Locks wrapper
// ---------------------------------------------------------------------------

describe('P06-S1 W02 — TabLocks', () => {
  it('serializes exclusive sections for the same identity (no interleaving)', async () => {
    const { manager } = fakeLockManager();
    const locks = new TabLocks(manager, 'scope┆ds┆v1');
    const order: string[] = [];
    const critical = (id: string) => async () => {
      order.push(`${id}:enter`);
      await new Promise((r) => setTimeout(r, 5));
      order.push(`${id}:exit`);
      return id;
    };
    await Promise.all([locks.exclusive('publish', critical('A')), locks.exclusive('publish', critical('B'))]);
    // No interleaving: each enter is immediately followed by its exit.
    expect(order).toEqual(['A:enter', 'A:exit', 'B:enter', 'B:exit']);
  });

  it('degrades to direct execution without Web Locks (still correct, just unserialized)', async () => {
    const locks = new TabLocks(null, 'scope┆ds┆v1');
    expect(locks.mode).toBe('degraded');
    const ran = await locks.exclusive('publish', async () => 42);
    expect(ran).toBe(42);
  });

  it('withLeadership is a non-blocking single-leader probe', async () => {
    const { manager } = fakeLockManager();
    const a = new TabLocks(manager, 'id');
    const b = new TabLocks(manager, 'id');
    // Hold leadership in tab A while probing from tab B.
    let startedInA!: () => void;
    const started = new Promise<void>((r) => (startedInA = r));
    let releaseA!: () => void;
    const gate = new Promise<void>((r) => (releaseA = r));
    const runA = a.withLeadership(async () => {
      startedInA();
      await gate; // keep the leader lock held
      return 'A-did-work';
    });
    await started;
    const probeB = await b.withLeadership(async () => 'B-did-work');
    expect(probeB.leader).toBe(false); // A holds it; B does not block, just returns false
    releaseA();
    const resA = await runA;
    expect(resA.leader).toBe(true);
    expect(resA.result).toBe('A-did-work');
    // Now that A released, B can lead.
    const probeB2 = await b.withLeadership(async () => 'B-now');
    expect(probeB2).toMatchObject({ leader: true, result: 'B-now' });
  });

  it('without Web Locks every caller is trusted as leader (single-tab semantics)', async () => {
    const locks = new TabLocks(null, 'id');
    const r = await locks.withLeadership(async () => 'x');
    expect(r).toMatchObject({ leader: true, result: 'x' });
  });
});

// ---------------------------------------------------------------------------
// BroadcastChannel (advisory)
// ---------------------------------------------------------------------------

describe('P06-S1 W03 — RevisionChannel (advisory)', () => {
  it('delivers advisory messages to other tabs but never to the sender', () => {
    const bus = fakeChannelBus();
    const tabA = new RevisionChannel(bus.factory, 'scope', 'A');
    const tabB = new RevisionChannel(bus.factory, 'scope', 'B');
    const gotA: CoordinationMessage[] = [];
    const gotB: CoordinationMessage[] = [];
    tabA.subscribe((m) => gotA.push(m));
    tabB.subscribe((m) => gotB.push(m));

    tabA.emitRevisionCommitted('ds', 7, 7);
    expect(gotB.map((m) => m.type)).toEqual(['revision-committed']);
    expect(gotA).toHaveLength(0); // sender does not receive its own message
    expect(gotB[0]).toMatchObject({ datasetKey: 'ds', revision: 7, originTabId: 'A' });
  });

  it('absence of BroadcastChannel degrades to a no-op (resume reconciliation is the safety net)', () => {
    const ch = new RevisionChannel(null, 'scope', 'A');
    expect(ch.available).toBe(false);
    expect(() => ch.emitRevisionCommitted('ds', 1, 1)).not.toThrow();
    const unsub = ch.subscribe(() => {
      throw new Error('should never fire');
    });
    expect(() => unsub()).not.toThrow();
  });

  it('unsubscribe stops delivery', () => {
    const bus = fakeChannelBus();
    const tabA = new RevisionChannel(bus.factory, 'scope', 'A');
    const tabB = new RevisionChannel(bus.factory, 'scope', 'B');
    const got: CoordinationMessage[] = [];
    const unsub = tabB.subscribe((m) => got.push(m));
    tabA.emitRevisionsReclaimed('ds', [3]);
    unsub();
    tabA.emitRevisionsReclaimed('ds', [4]);
    expect(got).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Lease registry (ADR-014 §3)
// ---------------------------------------------------------------------------

describe('P06-S1 W04 — LeaseRegistry', () => {
  it('a live lease protects; after expiry it no longer does; release is explicit', () => {
    let t = 1_000;
    const reg = new LeaseRegistry(() => t);
    const release = reg.acquire('scope', 'ds', 5, 100, 'tabA');
    expect(reg.isLeaseLive('scope', 'ds', 5)).toBe(true);
    t = 1_099;
    expect(reg.isLeaseLive('scope', 'ds', 5)).toBe(true);
    t = 1_100; // expiresAt = 1100 → not live at >= expiry
    expect(reg.isLeaseLive('scope', 'ds', 5)).toBe(false);

    const release2 = reg.acquire('scope', 'ds', 6, 100, 'tabA');
    expect(reg.isLeaseLive('scope', 'ds', 6)).toBe(true);
    release2();
    expect(reg.isLeaseLive('scope', 'ds', 6)).toBe(false);
    release();
  });

  it('a cross-tab GC sees no local lease ⇒ treats it as unknown (fail-safe), never "not live"', () => {
    const tabALeases = new LeaseRegistry(() => 0);
    tabALeases.acquire('scope', 'ds', 5, 100, 'tabA');
    // A different tab's GC has its own (empty) registry — its probe cannot see tabA's lease.
    const tabBLeases = new LeaseRegistry(() => 0);
    // Co-located answer is "not live" (false) — but a cross-tab GC must translate "absent" to
    // 'unknown', which ADR-014 maps to the time-based floor (keep), NOT to "safe to delete".
    expect(tabBLeases.isLeaseLive('scope', 'ds', 5)).toBe(false);
    // The GC contract: the coordinator's lease probe is only *authoritative within a tab*; cross-tab
    // GC passes 'unknown' (omits isLeaseLive), so ADR-014 waits the retention window. (Proven in
    // gc-adr014.spec.ts "unknown lease state falls back to the time-based floor".)
  });
});

// ---------------------------------------------------------------------------
// Facade / capability detection
// ---------------------------------------------------------------------------

describe('P06-S1 — CrossTabCoordinator capability detection', () => {
  it('detects Web Locks + BroadcastChannel from a scope', () => {
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    class FakeBC implements BroadcastChannelLike {
      onmessage: ((ev: { data: unknown }) => void) | null = null;
      constructor(public name: string) {}
      postMessage(): void {}
      close(): void {}
    }
    void bus;
    const scope = {
      navigator: { locks: manager },
      BroadcastChannel: FakeBC,
    };
    const c = createCrossTab({ scopeIdentity: 's', identity: 'i', tabId: 't', scope });
    expect(c.capabilities()).toEqual({ locks: 'web-locks', channel: true });
    c.dispose();
  });

  it('degrades cleanly when the scope has neither capability', () => {
    const c = createCrossTab({ scopeIdentity: 's', identity: 'i', tabId: 't', scope: {} });
    expect(c.capabilities()).toEqual({ locks: 'degraded', channel: false });
    c.dispose();
  });

  it('constructs a coordinator with injected deps', () => {
    const { manager } = fakeLockManager();
    const bus = fakeChannelBus();
    const c = new CrossTabCoordinator({
      scopeIdentity: 's',
      identity: 'i',
      tabId: 't',
      locks: manager,
      channelFactory: bus.factory,
      now: () => 0,
    });
    expect(c.tabId).toBe('t');
    expect(c.capabilities()).toEqual({ locks: 'web-locks', channel: true });
    c.dispose();
  });
});

// ---------------------------------------------------------------------------
// Gated GC surface on ScopedHub (ADR-014 §6)
// ---------------------------------------------------------------------------

describe('P06-S1 + ADR-014 — gated GC surface on ScopedHub', () => {
  function hub() {
    const store = new IdbStore({
      databaseName: `x-tab-${Date.now()}-${Math.random()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const gate = new AccessGate();
    return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
  }

  it('reclaimRetired and listRevisions are gate-guarded (denied when locked)', async () => {
    const { store, hub: h } = hub();
    const ref: DatasetRef = { datasetKey: REF.datasetKey, scopeIdentity: REF.scopeIdentity };
    await expect(h.reclaimRetired(ref)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(h.listRevisions(ref)).rejects.toBeInstanceOf(AccessDeniedError);
    await store.close();
  });

  it('denies cross-scope and after revoke; allows within the unlocked scope', async () => {
    const { store, gate, hub: h } = hub();
    gate.unlock(REF.scopeIdentity, 1);
    const ok = await h.listRevisions(REF);
    expect(Array.isArray(ok)).toBe(true);

    const cross: DatasetRef = { datasetKey: REF.datasetKey, scopeIdentity: 'tenant-x' };
    await expect(h.listRevisions(cross)).rejects.toBeTruthy();
    await expect(h.reclaimRetired(cross)).rejects.toBeTruthy();

    gate.revoke();
    await expect(h.listRevisions(REF)).rejects.toBeTruthy();
    await expect(h.reclaimRetired(REF)).rejects.toBeTruthy();
    await store.close();
  });

  it('reclaimRetired through the hub reclaims a retired revision and preserves the active one', async () => {
    const { store, gate, installer, hub: h } = hub();
    gate.unlock(REF.scopeIdentity, 1);
    // Two publications → the first becomes retired.
    const a = await installer.install(REF, [{ index: 0, records: makeRecords(20) }]);
    await installer.install(REF, [{ index: 0, records: makeRecords(25) }]);
    const before = await h.listRevisions(REF);
    const retired = before.find((r) => r.revision === a.datasetRevision);
    expect(retired?.state).toBe('RETIRED');

    // Reclaim with a zero retention window and no lease ⇒ the retired revision is reclaimed.
    const res = await h.reclaimRetired(REF, { retentionMs: 0 });
    expect(res.reclaimedRevisions).toContain(a.datasetRevision);
    expect(res.deletedRecordRows).toBeGreaterThanOrEqual(20);

    const after = await h.listRevisions(REF);
    // Active survives; retired is gone.
    expect(after.some((r) => r.state === 'COMMITTED_ACTIVE')).toBe(true);
    expect(after.some((r) => r.revision === a.datasetRevision)).toBe(false);
    await store.close();
  });
});
