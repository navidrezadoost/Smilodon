// P06-S2 — cross-browser real-IndexedDB qualification of LEADER FAILOVER & FROZEN-TAB RECOVERY.
//
// Drives the REAL LeaderCoordinator against each browser's NATIVE IndexedDB, REAL navigator.locks
// (Web Locks) and REAL BroadcastChannel — across TWO real tabs sharing one origin. This is where a
// browser-specific Web Locks / BroadcastChannel / IDB quirk could break leadership: e.g. a lock
// released heuristically when a page freezes, or a BroadcastChannel message dropped.
//
// Cases:
//   leader-acquire        : one tab acquires leadership; the persisted epoch is >= 1 and validate().
//   leader-contended      : tab A holds leadership; tab B's non-blocking acquire returns null.
//   stale-leader-fenced   : A acquires → B takes over (bumps epoch) → A (still believes it leads)
//                           is fenced by authorizeLeadership (StaleLeadershipError). B's GC runs.
//   frozen-tab-recovery   : A acquires → suspend() (frozen) → B takes over → A resumeLeadership()
//                           returns false (fenced) and A can no longer authorize.
//
// Bundled from source by esbuild in run.mjs; driven by run.mjs through window.__SP6LD__.
// Import paths are relative to the repo root (run.mjs bundles from the repo root).
import { IdbStore, SnapshotInstaller } from './packages/data-hub/src/index';
import {
  LeaderCoordinator,
  StaleLeadershipError,
  NotLeaderError,
  runLeaderGc,
} from './packages/data-hub/src/sync/leader';
import { TabLocks, RevisionChannel } from './packages/data-hub/src/sync/cross-tab';
import { AccessGate } from './packages/data-hub/src/access/access-gate';
import { ScopedHub } from './packages/data-hub/src/access/scoped-hub';
import type { DatasetRef, SnapshotChunk, StoredRecord } from './packages/data-hub/src/types';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;
const SCHEMA_VERSION = 2;

function records(n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ key: `r${String(i).padStart(6, '0')}`, value: { label: `L${i}`, n: i } });
  }
  return out;
}
function chunks(recs: StoredRecord[], per = 100): SnapshotChunk[] {
  const out: SnapshotChunk[] = [];
  for (let i = 0, idx = 0; i < recs.length; i += per, idx++) {
    out.push({ index: idx, records: recs.slice(i, i + per) });
  }
  return out;
}

interface CaseResult {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: Record<string, unknown>;
  readonly error?: string;
}

function hasWebLocks(): boolean {
  const nav = (globalThis as unknown as { navigator?: { locks?: unknown } }).navigator;
  return !!(nav && nav.locks);
}

function makeDb(name: string): {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
} {
  const store = new IdbStore({ databaseName: name, schemaVersion: SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function makeCoordinator(
  tabId: string,
  getDb: () => Promise<IDBDatabase>,
  authEpoch: () => number,
): { coordinator: LeaderCoordinator } {
  const nav = (globalThis as unknown as { navigator: { locks: any } }).navigator;
  const locks = new TabLocks(nav?.locks ?? null, IDENTITY);
  const channel = new RevisionChannel(
    (name) => new (globalThis as unknown as { BroadcastChannel: any }).BroadcastChannel(name),
    REF.scopeIdentity,
    tabId,
  );
  const coordinator = new LeaderCoordinator({
    ref: REF,
    tabId,
    locks,
    channel,
    getDb,
    authEpoch,
  });
  return { coordinator };
}

// A shared DB name so both tabs hit the same origin storage.
function sharedDbName(seed: string): string {
  return `sp6ld-${seed}`;
}

// ---- cases runnable in a SINGLE page (seed + verify) ---------------------

async function seed(seed: string): Promise<CaseResult> {
  const name = sharedDbName(seed);
  const { store, installer } = makeDb(name);
  try {
    // Two publications so the first revision is retired and reclaimable.
    const r1 = await installer.install(REF, chunks(records(60)));
    const r2 = await installer.install(REF, chunks(records(70)));
    return { id: 'seed', ok: true, detail: { r1: r1.datasetRevision, r2: r2.datasetRevision, dbName: name } };
  } catch (e) {
    return { id: 'seed', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

// Tab A: acquire leadership, then become leader. Returns the grant's epoch. Leaves the DB open.
async function leaderAcquire(seed: string): Promise<CaseResult> {
  const name = sharedDbName(seed);
  const { store, gate } = makeDb(name);
  const { coordinator } = makeCoordinator('tab-A', () => store.getDb(), () => gate.currentGrant()?.epoch ?? 0);
  try {
    const grant = await coordinator.tryAcquireLeadership();
    const valid = await coordinator.validate();
    return {
      id: 'leader-acquire',
      ok: grant !== null && valid && coordinator.isLeader(),
      detail: { hasWebLocks: hasWebLocks(), epoch: grant?.leaderEpoch, valid, state: coordinator.state },
    };
  } catch (e) {
    return { id: 'leader-acquire', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

async function leaderContended(seed: string): Promise<CaseResult> {
  const name = sharedDbName(seed);
  const { store, gate } = makeDb(name);
  const { coordinator } = makeCoordinator('tab-B', () => store.getDb(), () => gate.currentGrant()?.epoch ?? 0);
  try {
    // While A holds the Web Lock, B's non-blocking probe must fail.
    const grant = await coordinator.tryAcquireLeadership();
    return {
      id: 'leader-contended',
      ok: grant === null && coordinator.state === 'follower',
      detail: { hasWebLocks: hasWebLocks(), gotGrant: grant !== null, state: coordinator.state },
    };
  } catch (e) {
    return { id: 'leader-contended', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

// Tab A (still holds its JS object, believes it leads) asks to act; must be fenced after B took over.
// This runs in a page that FIRST acquired, then we re-run the same page's evaluate after B acted.
let heldA: { coordinator: LeaderCoordinator; store: IdbStore; gate: AccessGate } | null = null;

async function acquireAndHold(seed: string): Promise<CaseResult> {
  const name = sharedDbName(seed);
  const { store, gate } = makeDb(name);
  const { coordinator } = makeCoordinator('tab-A', () => store.getDb(), () => gate.currentGrant()?.epoch ?? 0);
  const grant = await coordinator.tryAcquireLeadership();
  heldA = { coordinator, store, gate };
  return { id: 'acquire-and-hold', ok: grant !== null, detail: { epoch: grant?.leaderEpoch, hasWebLocks: hasWebLocks() } };
}

async function aAttemptsAction(): Promise<CaseResult> {
  if (!heldA) return { id: 'a-attempts-action', ok: false, detail: {}, error: 'no held A' };
  try {
    await heldA.coordinator.authorizeLeadership();
    return { id: 'a-attempts-action', ok: false, detail: { fenced: false }, error: 'expected StaleLeadershipError' };
  } catch (e) {
    const stale = e instanceof StaleLeadershipError;
    return {
      id: 'a-attempts-action',
      ok: stale,
      detail: {
        fenced: stale,
        grantedEpoch: stale ? (e as StaleLeadershipError).grantedEpoch : undefined,
        currentEpoch: stale ? (e as StaleLeadershipError).currentEpoch : undefined,
        errName: (e as Error)?.name,
      },
    };
  }
}

// Tab B: take over leadership (bumps epoch) and run GC; the retired rev should be reclaimed.
async function takeoverAndGc(seed: string): Promise<CaseResult> {
  const name = sharedDbName(seed);
  const { store, gate, hub } = makeDb(name);
  const { coordinator } = makeCoordinator('tab-B', () => store.getDb(), () => gate.currentGrant()?.epoch ?? 0);
  try {
    const grant = await coordinator.tryAcquireLeadership();
    if (!grant) return { id: 'takeover-and-gc', ok: false, detail: { gotLeadership: false } };
    const res = await runLeaderGc(coordinator, {
      reclaim: () => hub.reclaimRetired(REF, { retentionMs: 0 }),
    });
    const active = await hub.getActiveManifest(REF);
    const revs = await hub.listRevisions(REF);
    return {
      id: 'takeover-and-gc',
      ok: res.outcome === 'ran' && !!active && revs.some((r) => r.state === 'COMMITTED_ACTIVE'),
      detail: {
        hasWebLocks: hasWebLocks(),
        epoch: grant.leaderEpoch,
        gcOutcome: res.outcome,
        reclaimed: res.result?.reclaimedRevisions ?? [],
        activeRevision: active?.datasetRevision,
        activeIntact: !!active,
      },
    };
  } catch (e) {
    return { id: 'takeover-and-gc', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

// Frozen-tab recovery: A acquires, suspends; B takes over; A resumes → false (fenced).
async function frozenFlow(seed: string): Promise<CaseResult> {
  const name = sharedDbName(seed);
  const { store, gate } = makeDb(name);
  const { coordinator: a } = makeCoordinator('tab-A', () => store.getDb(), () => gate.currentGrant()?.epoch ?? 0);
  const { coordinator: b } = makeCoordinator('tab-B', () => store.getDb(), () => gate.currentGrant()?.epoch ?? 0);
  try {
    const grantA = await a.tryAcquireLeadership();
    if (!grantA) return { id: 'frozen-flow', ok: false, detail: {}, error: 'A failed to acquire' };
    a.suspend(); // A is "frozen"
    const grantB = await b.tryAcquireLeadership(); // B takes over while A frozen
    const revived = await a.resumeLeadership(); // A wakes → must be fenced
    let aFenced = false;
    try {
      await a.authorizeLeadership();
    } catch (e) {
      aFenced = e instanceof NotLeaderError || e instanceof StaleLeadershipError;
    }
    return {
      id: 'frozen-flow',
      ok:
        grantB !== null &&
        grantB.leaderEpoch > grantA.leaderEpoch &&
        revived === false &&
        a.state === 'follower' &&
        aFenced,
      detail: {
        hasWebLocks: hasWebLocks(),
        aEpoch: grantA.leaderEpoch,
        bEpoch: grantB?.leaderEpoch,
        aResumed: revived,
        aState: a.state,
        aFenced,
      },
    };
  } catch (e) {
    return { id: 'frozen-flow', ok: false, detail: {}, error: String((e as Error)?.message ?? e) };
  } finally {
    await store.close();
  }
}

(globalThis as any).__SP6LD__ = {
  ready: true,
  hasWebLocks,
  seed,
  leaderAcquire,
  leaderContended,
  acquireAndHold,
  aAttemptsAction,
  takeoverAndGc,
  frozenFlow,
};
