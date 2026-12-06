/**
 * P05-W06 — Synchronization triggers + Server-Sent-Events notifications.
 *
 * Proves:
 *  - SSE payloads are validated fail-closed (malformed → SyncProtocolError, never a silent sync).
 *  - Push delivery is filtered against the AccessGate (invariant #4: no protected work after the
 *    authorization scope is invalidated).
 *  - The trigger scheduler drives the REAL SyncCoordinator single-flight (a burst of pushes/
 *    interval/online events collapses into ONE in-flight sync; no burst download).
 *  - An SSE push leads to a real reconciliation (incremental/delta) via the coordinator, and the
 *    committed revision flows into a RevisionChangedSignal for lazy invalidation — never an eager
 *    rebuild.
 *
 * Uses REAL components: AccessGate, SyncCoordinator, ConditionalSnapshotPolicy/IncrementalSince,
 * SnapshotInstaller (fake-indexeddb). Timers are injected (no real wall-clock).
 */
import { describe, it, expect } from 'vitest';
import { AccessGate } from '../../src/access/access-gate';
import { SnapshotInstaller } from '../../src/storage/installer';
import { SyncCoordinator, type SyncStrategy } from '../../src/sync/coordinator';
import { makePolicy, type PolicyConfig } from '../../src/sync/policies';
import { MockSyncBackend } from '../../src/sync/testing';
import { SyncProtocolError } from '../../src/errors';
import {
  parseChangeNotification,
  ServerSentNotifications,
  CHANGE_EVENT_NAME,
  type EventSourceLike,
  type ChangeNotification,
} from '../../src/sync/sse-notifications';
import {
  SyncTriggerScheduler,
  observeRevisionOnCommit,
  identityToRef,
} from '../../src/sync/triggers';
import { RevisionChangedSignal } from '../../src/sync/revision-consistency';
import type { SyncIdentity } from '../../src/sync/types';
import { makeStore, makeRecords, REF } from '../helpers';

const IDENTITY: SyncIdentity = {
  scopeIdentity: REF.scopeIdentity,
  datasetKey: REF.datasetKey,
  definitionVersion: 'v1',
};

function unlockedGate(): AccessGate {
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return gate;
}

// ---------------------------------------------------------------------------
// SSE: payload parsing (fail-closed)
// ---------------------------------------------------------------------------

describe('P05-W06 — SSE notification parsing (fail-closed)', () => {
  it('parses a well-formed revision-changed notification', () => {
    const n = parseChangeNotification(
      JSON.stringify({ event: 'revision-changed', scopeIdentity: 'tenant-a', datasetKey: 'customers', revision: 7 }),
    );
    expect(n).toEqual({ event: 'revision-changed', scopeIdentity: 'tenant-a', datasetKey: 'customers', revision: 7 });
  });

  it('rejects malformed JSON, unknown event, missing fields, and bad revisions', () => {
    expect(() => parseChangeNotification('not json')).toThrow(SyncProtocolError);
    expect(() => parseChangeNotification('[]')).toThrow(SyncProtocolError);
    expect(() => parseChangeNotification(JSON.stringify({ event: 'bogus', scopeIdentity: 'a', datasetKey: 'd', revision: 1 }))).toThrow(SyncProtocolError);
    expect(() => parseChangeNotification(JSON.stringify({ event: 'revision-changed', datasetKey: 'd', revision: 1 }))).toThrow(SyncProtocolError);
    expect(() => parseChangeNotification(JSON.stringify({ event: 'revision-changed', scopeIdentity: 'a', datasetKey: 'd' }))).toThrow(SyncProtocolError);
    expect(() => parseChangeNotification(JSON.stringify({ event: 'revision-changed', scopeIdentity: 'a', datasetKey: 'd', revision: -1 }))).toThrow(SyncProtocolError);
    expect(() => parseChangeNotification(JSON.stringify({ event: 'revision-changed', scopeIdentity: 'a', datasetKey: 'd', revision: 1.5 }))).toThrow(SyncProtocolError);
  });
});

// ---------------------------------------------------------------------------
// A minimal EventSource-like double (no DOM types).
// ---------------------------------------------------------------------------

class FakeEventSource implements EventSourceLike {
  readonly readyState = 1;
  private readonly listeners = new Map<string, Set<(ev: unknown) => void>>();
  addEventListener(type: string, l: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(l);
  }
  removeEventListener(type: string, l: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(l);
  }
  close(): void {
    this.listeners.clear();
  }
  /** Test helper: synthesize a `dataset-change` message. */
  emit(payload: unknown): void {
    for (const l of this.listeners.get(CHANGE_EVENT_NAME) ?? []) l({ data: payload });
  }
  emitRaw(data: unknown): void {
    for (const l of this.listeners.get(CHANGE_EVENT_NAME) ?? []) l({ data });
  }
  get listenerCount(): number {
    let n = 0;
    for (const s of this.listeners.values()) n += s.size;
    return n;
  }
}

// ---------------------------------------------------------------------------
// SSE: delivery + access filtering (invariant #4)
// ---------------------------------------------------------------------------

describe('P05-W06 — SSE delivery honours the access gate (invariant #4)', () => {
  it('delivers authorized pushes and drops pushes for a revoked scope', () => {
    const gate = unlockedGate();
    const source = new FakeEventSource();
    const delivered: ChangeNotification[] = [];
    const filtered: ChangeNotification[] = [];
    const sub = new ServerSentNotifications({
      source,
      gate,
      onNotify: (n) => delivered.push(n),
      onFiltered: (n) => filtered.push(n),
    });

    source.emit(JSON.stringify({ event: 'revision-changed', scopeIdentity: 'tenant-a', datasetKey: 'customers', revision: 2 }));
    expect(delivered).toHaveLength(1);

    // Revoke the scope: a subsequent push must be dropped, never delivered.
    gate.revoke();
    source.emit(JSON.stringify({ event: 'revision-changed', scopeIdentity: 'tenant-a', datasetKey: 'customers', revision: 3 }));
    expect(delivered).toHaveLength(1);
    expect(filtered).toHaveLength(1);
    expect(sub.stats).toEqual({ delivered: 1, filtered: 1, malformed: 0 });

    sub.close();
    expect(source.listenerCount).toBe(0);
  });

  it('reports malformed pushes without delivering them', () => {
    const gate = unlockedGate();
    const source = new FakeEventSource();
    const delivered: ChangeNotification[] = [];
    const malformed: unknown[] = [];
    const sub = new ServerSentNotifications({
      source,
      gate,
      onNotify: (n) => delivered.push(n),
      onMalformed: (_raw, e) => malformed.push(e),
    });
    source.emit('{bad json');
    source.emitRaw({ data: undefined }); // non-string data
    expect(delivered).toHaveLength(0);
    expect(malformed).toHaveLength(2);
    expect(sub.stats.malformed).toBe(2);
    sub.close();
  });

  it('close() is idempotent and detaches listeners', () => {
    const gate = unlockedGate();
    const source = new FakeEventSource();
    const sub = new ServerSentNotifications({ source, gate, onNotify: () => {} });
    sub.close();
    sub.close();
    expect(source.listenerCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Trigger scheduler: single-flight + access pre-filter
// ---------------------------------------------------------------------------

function makeCoordinator(gate: AccessGate, strategy: SyncStrategy): SyncCoordinator {
  return new SyncCoordinator({
    gate,
    resolveStrategy: () => strategy,
    now: () => 1000,
    sleep: async () => {},
    backoff: () => 0,
  });
}

/** A strategy whose runs are controllable: each run resolves when the test releases it. */
function gatedStrategy(): {
  strategy: SyncStrategy;
  release: () => void;
  started: () => number;
} {
  const gates: Array<() => void> = [];
  let runs = 0;
  const strategy: SyncStrategy = {
    kind: 'conditional-snapshot',
    async run(ctx) {
      runs += 1;
      ctx.enter('downloading');
      const p = new Promise<void>((res) => gates.push(res));
      await p;
      ctx.enter('applying');
      ctx.enter('publishing');
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: runs };
    },
  };
  return {
    strategy,
    started: () => runs,
    release: () => {
      const g = gates.shift();
      if (g) g();
    },
  };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('P05-W06 — trigger scheduler single-flight', () => {
  it('collapses a burst of SSE/online/manual/interval triggers into ONE in-flight sync', async () => {
    const gate = unlockedGate();
    const g = gatedStrategy();
    const coord = makeCoordinator(gate, g.strategy);
    const scheduler = new SyncTriggerScheduler({
      coordinator: coord,
      gate,
      targets: [{ identity: IDENTITY }],
      intervalMs: 0,
    });

    const a = scheduler.onNotify({ event: 'revision-changed', scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, revision: 5 });
    const b = scheduler.onOnline();
    const c = scheduler.refresh(IDENTITY);
    const d = scheduler.trigger(IDENTITY, 'manual');
    await tick();

    // Only one attempt was actually started despite four triggers.
    expect(g.started()).toBe(1);

    g.release();
    const [ra, rb, rc, rd] = await Promise.all([a, b, c, d]);
    // All callers observe the same single commit result.
    expect(ra[0]?.kind).toBe('committed');
    expect(rb[0]?.kind).toBe('committed');
    expect(rc[0]?.kind).toBe('committed');
    expect(rd[0]?.kind).toBe('committed');
    expect(g.started()).toBe(1);

    scheduler.dispose();
    coord.dispose();
  });

  it('drops triggers (no sync started) when the scope is not authorized', async () => {
    const gate = unlockedGate();
    const g = gatedStrategy();
    const coord = makeCoordinator(gate, g.strategy);
    const skipped: string[] = [];
    const scheduler = new SyncTriggerScheduler({
      coordinator: coord,
      gate,
      targets: [{ identity: IDENTITY }],
      onSkipped: (_id, _c, reason) => skipped.push(reason),
    });

    gate.revoke();
    const out = await scheduler.refresh(IDENTITY);
    expect(out).toEqual([]);
    expect(g.started()).toBe(0);
    expect(skipped).toContain('access-blocked');
    expect(scheduler.log.at(-1)?.reason).toBe('access-blocked');

    scheduler.dispose();
    coord.dispose();
  });

  it('drops a stale-after-revoke SSE push without starting a sync (invariant #4)', async () => {
    const gate = unlockedGate();
    const g = gatedStrategy();
    const coord = makeCoordinator(gate, g.strategy);
    const scheduler = new SyncTriggerScheduler({
      coordinator: coord,
      gate,
      targets: [{ identity: IDENTITY }],
    });
    gate.lock(); // no longer authorized
    const out = await scheduler.onNotify({
      event: 'revision-changed',
      scopeIdentity: REF.scopeIdentity,
      datasetKey: REF.datasetKey,
      revision: 9,
    });
    expect(out).toEqual([]);
    expect(g.started()).toBe(0);
    scheduler.dispose();
    coord.dispose();
  });

  it('a push for an unknown dataset is a recorded no-op', async () => {
    const gate = unlockedGate();
    const g = gatedStrategy();
    const coord = makeCoordinator(gate, g.strategy);
    const scheduler = new SyncTriggerScheduler({ coordinator: coord, gate, targets: [{ identity: IDENTITY }] });
    const out = await scheduler.onNotify({ event: 'deleted', scopeIdentity: 'other', datasetKey: 'x', revision: 1 });
    expect(out).toEqual([]);
    expect(g.started()).toBe(0);
    expect(scheduler.log.at(-1)?.reason).toBe('no-matching-target');
    scheduler.dispose();
    coord.dispose();
  });
});

// ---------------------------------------------------------------------------
// Trigger scheduler: interval polling via injected timer
// ---------------------------------------------------------------------------

describe('P05-W06 — interval polling (injected timer)', () => {
  it('fires on the injected clock and syncs each auto target, respecting auto=false', async () => {
    const gate = unlockedGate();
    const backend = new MockSyncBackend();
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const strategy = makePolicy({ kind: 'conditional-snapshot' } as PolicyConfig, { installer, backend });
    const coord = makeCoordinator(gate, strategy);

    const other: SyncIdentity = { ...IDENTITY, datasetKey: 'orders' };
    const pending: Array<() => void> = [];
    const scheduler = new SyncTriggerScheduler({
      coordinator: coord,
      gate,
      targets: [
        { identity: IDENTITY },
        { identity: other, auto: false },
      ],
      intervalMs: 1000,
      schedule: (_ms, fn) => {
        pending.push(fn);
        return pending.length;
      },
      cancel: () => {},
    });

    backend.snapshot = { value: { kind: 'snapshot', chunks: [] } };
    scheduler.start();
    expect(pending).toHaveLength(1);

    // Fire the interval once.
    pending.shift()!();
    await scheduler.settled();
    expect(scheduler.stats.interval).toBe(1); // only the auto target
    // The auto target was reconciled (first sync downloads a snapshot; no committed revision yet).
    expect(backend.calls.filter((c) => c.ref.datasetKey === 'customers')).toHaveLength(1);
    // The distinct dataset ('orders') was auto=false and must not have been polled.
    expect(backend.calls.some((c) => c.ref.datasetKey === 'orders')).toBe(false);
    // A new interval is armed for the next period.
    expect(pending).toHaveLength(1);

    scheduler.dispose();
    coord.dispose();
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// End-to-end: SSE push → real committed sync → RevisionChangedSignal (lazy)
// ---------------------------------------------------------------------------

/** A strategy that commits via the installer using MockSyncBackend's versioned-delta. */
function deltaStrategy(installer: SnapshotInstaller, backend: MockSyncBackend): SyncStrategy {
  return {
    kind: 'versioned-delta',
    async run(ctx) {
      ctx.enter('downloading');
      const res = await backend.fetchVersionedDelta(
        ctx.request.ref,
        ctx.request.committedRevision ?? 0,
        null,
        ctx.signal,
      );
      if (res.kind === 'no-change') return { kind: 'no-change', datasetRevision: ctx.request.committedRevision ?? 0 };
      if (res.kind === 'resync-required') throw new Error('unexpected resync');
      ctx.checkAccess();
      ctx.enter('applying');
      const applied = await installer.applyDelta(ctx.request.ref, res.ops, {
        baseRevision: res.baseRevision,
        checkpoint: res.checkpoint,
      });
      ctx.checkAccess();
      ctx.enter('publishing');
      return { kind: 'committed', via: 'delta', datasetRevision: applied.datasetRevision, upserts: res.ops.length };
    },
  };
}

describe('P05-W06 — end-to-end push → commit → lazy invalidation', () => {
  it('an SSE push drives a real delta sync whose new revision fires RevisionChangedSignal once', async () => {
    const gate = unlockedGate();
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const backend = new MockSyncBackend();
    const coord = makeCoordinator(gate, deltaStrategy(installer, backend));

    // Seed revision 1.
    const seeded = await installer.install(REF, [{ index: 0, records: makeRecords(3) }]);
    expect(seeded.datasetRevision).toBe(1);
    coord.seedCommitted(IDENTITY, 1);

    const signal = new RevisionChangedSignal();
    const changes: number[] = [];
    signal.subscribe((ref, obs) => {
      expect(ref).toEqual(identityToRef(IDENTITY));
      changes.push(obs.active);
    });

    const scheduler = new SyncTriggerScheduler({
      coordinator: coord,
      gate,
      targets: [{ identity: IDENTITY }],
      onCommitted: observeRevisionOnCommit(signal),
    });

    // Server pushes: dataset advanced. Backend will answer with a delta onto revision 1.
    backend.versionedDelta = {
      value: {
        kind: 'delta',
        baseRevision: 1,
        ops: [{ op: 'upsert', key: 'r000000', value: { label: 'pushed' } }],
      },
    };

    const results = await scheduler.onNotify({
      event: 'revision-changed',
      scopeIdentity: REF.scopeIdentity,
      datasetKey: REF.datasetKey,
      revision: 2,
    });

    expect(results).toHaveLength(1);
    expect(results[0]?.kind).toBe('committed');
    // The pushed hint was advisory — the committed truth is what applyDelta produced (rev 2).
    expect((await store.getActiveManifest(REF))?.datasetRevision).toBe(2);
    expect(changes).toEqual([2]);

    // A further no-op push (no-change) must NOT fire the signal again (no repeated invalidation).
    backend.versionedDelta = { value: { kind: 'no-change' } };
    await scheduler.onNotify({ event: 'revision-changed', scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, revision: 2 });
    expect(changes).toEqual([2]);

    scheduler.dispose();
    coord.dispose();
    await store.close();
  });

  it('a push whose scope is revoked mid-flight does not publish (invariant #4)', async () => {
    const gate = unlockedGate();
    const { store } = makeStore();
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const backend = new MockSyncBackend();
    await installer.install(REF, [{ index: 0, records: makeRecords(3) }]);

    // Strategy revokes access right before applying, simulating revocation mid-sync.
    const strategy: SyncStrategy = {
      kind: 'versioned-delta',
      async run(ctx) {
        ctx.enter('downloading');
        const res = await backend.fetchVersionedDelta(
          ctx.request.ref,
          ctx.request.committedRevision ?? 1,
          null,
          ctx.signal,
        );
        if (res.kind !== 'delta') return { kind: 'no-change', datasetRevision: ctx.request.committedRevision ?? 1 };
        gate.revoke();
        ctx.checkAccess(); // must throw SyncAccessBlockedError
        ctx.enter('applying');
        return { kind: 'committed', via: 'delta', datasetRevision: (ctx.request.committedRevision ?? 1) + 1 };
      },
    };
    const coord = makeCoordinator(gate, strategy);
    coord.seedCommitted(IDENTITY, 1);

    const scheduler = new SyncTriggerScheduler({ coordinator: coord, gate, targets: [{ identity: IDENTITY }] });
    backend.versionedDelta = { value: { kind: 'delta', baseRevision: 1, ops: [{ op: 'upsert', key: 'r000000', value: {} }] } };

    const out = await scheduler.trigger(IDENTITY, 'sse');
    expect(out[0]?.kind).toBe('access-blocked');
    // Revision must remain 1 — nothing published after authorization invalidated.
    expect((await store.getActiveManifest(REF))?.datasetRevision).toBe(1);

    scheduler.dispose();
    coord.dispose();
    await store.close();
  });
});
