// P06-S3 — cross-browser real-IndexedDB qualification of the POST-PUBLICATION → LEADER-GATED GC
// lifecycle (the S4 integration, end-to-end in a real browser).
//
// Drives the REAL SyncCoordinator post-publish hook (`createLeaderGatedGcHook` → `runLeaderGc` →
// `reclaimRetired`) against each browser's NATIVE IndexedDB, REAL navigator.locks (Web Locks) and
// REAL BroadcastChannel — across TWO real tabs sharing one origin. Only the *network strategy* is a
// stub: it performs a REAL local `SnapshotInstaller.install` (a real full-snapshot publish) and
// reports `committed`, so GC is proven through the genuine publication boundary.
//
// Cases:
//   pub-then-gc      : leader tab publishes twice (sync → post-publish GC); the retired revision is
//                      reclaimed and the active is intact.
//   follower-no-gc   : while tab A holds leadership (sm:leader Web Lock), tab B's committed
//                      publication runs post-publish GC → not-leader → B reaps nothing.
//   handoff-pub-gc   : B takes over (epoch bump) and its publication's GC reclaims; A is fenced.
//   burst-coalesce   : many committed syncs on one coordinator coalesce to ≤2 GC passes.
//
// Bundled from source by esbuild in run.mjs; driven by run.mjs through window.__SP6S3__.
import { IdbStore, SnapshotInstaller } from './packages/data-hub/src/index';
import { SyncCoordinator } from './packages/data-hub/src/sync/coordinator';
import type { SyncStrategy } from './packages/data-hub/src/sync/coordinator';
import type { SyncIdentity } from './packages/data-hub/src/sync/types';
import {
  LeaderCoordinator,
  StaleLeadershipError,
  createLeaderGatedGcHook,
  type PostPublishGcOutcome,
} from './packages/data-hub/src/sync/leader';
import { TabLocks, RevisionChannel } from './packages/data-hub/src/sync/cross-tab';
import { AccessGate } from './packages/data-hub/src/access/access-gate';
import { ScopedHub } from './packages/data-hub/src/access/scoped-hub';
import type { DatasetRef, SnapshotChunk, StoredRecord } from './packages/data-hub/src/types';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
const ID: SyncIdentity = { scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, definitionVersion: 'v1' };
const IDENTITY = `${REF.scopeIdentity}\u2506${REF.datasetKey}`;
const SCHEMA_VERSION = 2;

function records(n: number): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) out.push({ key: `r${String(i).padStart(6, '0')}`, value: { label: `L${i}`, n: i } });
  return out;
}
function chunks(recs: StoredRecord[], per = 100): SnapshotChunk[] {
  const out: SnapshotChunk[] = [];
  for (let i = 0, idx = 0; i < recs.length; i += per, idx++) out.push({ index: idx, records: recs.slice(i, i + per) });
  return out;
}
function hasWebLocks(): boolean {
  const nav = (globalThis as unknown as { navigator?: { locks?: unknown } }).navigator;
  return !!(nav && nav.locks);
}
function sharedDbName(seed: string): string {
  return `sp6s3-${seed}`;
}

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}
function makeTab(seed: string): Tab {
  const store = new IdbStore({ databaseName: sharedDbName(seed), schemaVersion: SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: SCHEMA_VERSION });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}
function makeLeader(tab: Tab, tabId: string): LeaderCoordinator {
  const nav = (globalThis as unknown as { navigator: { locks: any } }).navigator;
  const locks = new TabLocks(nav?.locks ?? null, IDENTITY);
  const channel = new RevisionChannel(
    (name) => new (globalThis as unknown as { BroadcastChannel: any }).BroadcastChannel(name),
    REF.scopeIdentity,
    tabId,
  );
  return new LeaderCoordinator({
    ref: REF,
    tabId,
    locks,
    channel,
    getDb: () => tab.store.getDb(),
    authEpoch: () => tab.gate.currentGrant()?.epoch ?? 0,
  });
}
/** A strategy that performs a REAL local install and reports it as committed. */
function revStrategy(tab: Tab, size: () => number): SyncStrategy {
  return {
    kind: 'snapshot-once',
    async run(ctx) {
      ctx.checkAccess();
      ctx.enter('downloading', 'stub');
      ctx.enter('applying', 'stub');
      const res = await tab.installer.install(REF, chunks(records(size())));
      ctx.checkAccess();
      ctx.enter('publishing', 'stub');
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
    },
  };
}
function makeCoord(tab: Tab, strategy: SyncStrategy, postPublishGc?: () => Promise<unknown>, onPostPublishGc?: (e: unknown) => void): SyncCoordinator {
  return new SyncCoordinator({ gate: tab.gate, resolveStrategy: () => strategy, postPublishGc, onPostPublishGc });
}
function gcHook(tab: Tab, leader: LeaderCoordinator, out: PostPublishGcOutcome[]) {
  return createLeaderGatedGcHook(
    leader,
    // F01/F03: forward the authoritative authorization and the coordinator disposal signal.
    (call) =>
      tab.hub.reclaimRetired(REF, {
        retentionMs: 0,
        authorize: call?.authorize,
        signal: call?.signal,
      }),
    (o) => out.push(o),
  );
}

interface CaseResult {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: Record<string, unknown>;
  readonly error?: string;
}
const err = (id: string, e: unknown): CaseResult => ({ id, ok: false, detail: {}, error: String((e as Error)?.message ?? e) });

// Held leader for the two-tab handoff case (same page keeps its coordinator object).
let held: { tab: Tab; leader: LeaderCoordinator } | null = null;

// Seed: one active revision (no GC needed).
async function seed(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  try {
    const r = await tab.installer.install(REF, chunks(records(40)));
    return { id: 'seed', ok: true, detail: { r1: r.datasetRevision } };
  } catch (e) {
    return err('seed', e);
  } finally {
    await tab.store.close();
  }
}

// pageA.acquireHeld: become leader and keep the coordinator alive in this page.
async function acquireHeld(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-A');
  const grant = await leader.tryAcquireLeadership();
  held = { tab, leader };
  return { id: 'acquire-held', ok: grant !== null, detail: { epoch: grant?.leaderEpoch, hasWebLocks: hasWebLocks() } };
}

// pageA.publishAndGcAsLeader: the leader's committed publish triggers post-publish GC (should run).
async function publishAndGcAsLeader(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-A');
  await leader.tryAcquireLeadership();
  const outcomes: PostPublishGcOutcome[] = [];
  let n = 30;
  const coord = makeCoord(tab, revStrategy(tab, () => (n += 5)), gcHook(tab, leader, outcomes));
  try {
    // First publication (no retiree) then a second (retires the first) — second GC reclaims it.
    const r1 = await coord.sync(ID);
    await coord.whenGcIdle();
    const r2 = await coord.sync(ID);
    await coord.whenGcIdle();
    const active = await tab.hub.getActiveManifest(REF);
    const revs = await tab.hub.listRevisions(REF);
    const published = revs.filter((r) => r.state === 'COMMITTED_ACTIVE' || r.state === 'RETIRED');
    return {
      id: 'pub-then-gc',
      ok:
        r1.kind === 'committed' &&
        r2.kind === 'committed' &&
        outcomes.at(-1)?.outcome === 'ran' &&
        !!active &&
        revs.filter((r) => r.state === 'RETIRED').length === 0 &&
        (await tab.store.countRecords(REF, active!.datasetRevision)) === n,
      detail: {
        hasWebLocks: hasWebLocks(),
        r1: r1.datasetRevision,
        r2: r2.datasetRevision,
        lastGc: outcomes.at(-1)?.outcome,
        activeRevision: active?.datasetRevision,
        retiredAfterGc: revs.filter((r) => r.state === 'RETIRED').length,
        liveRecords: active ? await tab.store.countRecords(REF, active.datasetRevision) : null,
        published: published.length,
      },
    };
  } catch (e) {
    return err('pub-then-gc', e);
  } finally {
    await tab.store.close();
  }
}

// pageB.publishAsFollower: while A holds leadership, B commits + runs post-publish GC → not-leader.
async function publishAsFollower(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-B');
  const outcomes: PostPublishGcOutcome[] = [];
  // Pre-retire a revision by installing directly (a prior revision that GC could reclaim if B led).
  const r1 = await tab.installer.install(REF, chunks(records(40)));
  void r1;
  let n = 45;
  const coord = makeCoord(tab, revStrategy(tab, () => (n += 5)), gcHook(tab, leader, outcomes));
  try {
    const r = await coord.sync(ID);
    await coord.whenGcIdle();
    // B must NOT have reclaimed anything (not-leader); the retired revision persists.
    const revs = await tab.hub.listRevisions(REF);
    return {
      id: 'follower-no-gc',
      ok: r.kind === 'committed' && outcomes.at(-1)?.outcome === 'not-leader' && revs.some((x) => x.state === 'RETIRED'),
      detail: { hasWebLocks: hasWebLocks(), lastGc: outcomes.at(-1)?.outcome, retiredPresent: revs.filter((x) => x.state === 'RETIRED').length },
    };
  } catch (e) {
    return err('follower-no-gc', e);
  } finally {
    await tab.store.close();
  }
}

// pageB.takeoverPublishGc: B takes over (epoch bump) and its publication's GC reclaims the retiree.
async function takeoverPublishGc(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-B');
  const outcomes: PostPublishGcOutcome[] = [];
  let n = 50;
  const coord = makeCoord(tab, revStrategy(tab, () => (n += 5)), gcHook(tab, leader, outcomes));
  try {
    // P06-S3-R2 / F02: a follower does NOT acquire leadership merely to GC. A genuine handoff means
    // B deliberately TAKES OVER (becomes leader, bumping the persisted epoch so A is fenced) before
    // it publishes; only then does its post-publish GC run as the authorized leader.
    const grantB = await leader.tryAcquireLeadership();
    if (grantB === null) {
      return { id: 'handoff-pub-gc', ok: false, detail: { hasWebLocks: hasWebLocks() }, error: 'B failed to take over leadership' };
    }
    const r = await coord.sync(ID);
    await coord.whenGcIdle();
    const active = await tab.hub.getActiveManifest(REF);
    const revs = await tab.hub.listRevisions(REF);
    return {
      id: 'handoff-pub-gc',
      ok: r.kind === 'committed' && outcomes.at(-1)?.outcome === 'ran' && revs.filter((x) => x.state === 'RETIRED').length === 0 && !!active,
      detail: { hasWebLocks: hasWebLocks(), lastGc: outcomes.at(-1)?.outcome, activeRevision: active?.datasetRevision, retired: revs.filter((x) => x.state === 'RETIRED').length },
    };
  } catch (e) {
    return err('handoff-pub-gc', e);
  } finally {
    await tab.store.close();
  }
}

// pageA.confirmFenced: A (still believes it leads) is fenced after B took over.
async function confirmFenced(): Promise<CaseResult> {
  if (!held) return { id: 'fenced', ok: false, detail: {}, error: 'no held A' };
  try {
    await held.leader.authorizeLeadership();
    return { id: 'fenced', ok: false, detail: { fenced: false }, error: 'expected StaleLeadershipError' };
  } catch (e) {
    const stale = e instanceof StaleLeadershipError;
    return {
      id: 'fenced',
      ok: stale,
      detail: { fenced: stale, grantedEpoch: stale ? (e as StaleLeadershipError).grantedEpoch : undefined, currentEpoch: stale ? (e as StaleLeadershipError).currentEpoch : undefined },
    };
  }
}

// burst-coalesce: many committed syncs on one coordinator → ≤2 GC passes.
async function burstCoalesce(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-A');
  await leader.tryAcquireLeadership();
  let passes = 0;
  let release!: () => void;
  const gateP = new Promise<void>((res) => (release = res));
  const hook = async () => {
    passes += 1;
    await gateP;
  };
  let k = 0;
  const burstStrategy: SyncStrategy = {
    kind: 'snapshot-once',
    async run(ctx) {
      ctx.enter('downloading', 'b');
      ctx.enter('applying', 'b');
      k += 1;
      const res = await tab.installer.install(REF, chunks(records(60 + k)));
      ctx.enter('publishing', 'b');
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
    },
  };
  const coord = makeCoord(tab, burstStrategy, hook);
  try {
    const r1 = await coord.sync(ID);
    await Promise.resolve();
    for (let i = 0; i < 5; i += 1) await coord.sync(ID); // coalesced while first pass blocked
    await Promise.resolve();
    await Promise.resolve();
    const passesWhileBlocked = passes;
    release();
    await coord.whenGcIdle();
    return {
      id: 'burst-coalesce',
      ok: r1.kind === 'committed' && passesWhileBlocked === 1 && passes <= 2,
      detail: { hasWebLocks: hasWebLocks(), passesWhileBlocked, passesTotal: passes },
    };
  } catch (e) {
    return err('burst-coalesce', e);
  } finally {
    await tab.store.close();
  }
}

// F02 (corrected): A becomes leader then RELEASES its sm:leader Web Lock (leadership persists via the
// persisted epoch, not a held lock). B is a follower with NO acquisition lock held; B's post-publish
// GC must be not-leader WITHOUT acquiring and must NOT bump the epoch or reclaim anything.
async function followerReleasedLockNoAcquire(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  // A leads (real Web Lock acquired then released by tryAcquireLeadership's brief section).
  const leaderA = makeLeader(tab, 'tab-A');
  const grantA = await leaderA.tryAcquireLeadership();
  const epochAfterA = await leaderA.currentEpoch();
  // Pre-retire a revision so GC *would* reclaim if B wrongly seized leadership.
  await tab.installer.install(REF, chunks(records(40)));
  await tab.installer.install(REF, chunks(records(40)));
  // B — a follower (its own coordinator) runs the post-publish hook.
  const leaderB = makeLeader(tab, 'tab-B');
  const outcomes: PostPublishGcOutcome[] = [];
  const hook = gcHook(tab, leaderB, outcomes);
  try {
    const out = await hook({}, new AbortController().signal);
    const epochAfterB = await leaderB.currentEpoch();
    const isLeaderB = leaderB.isLeader();
    const revs = await tab.hub.listRevisions(REF);
    const retiredPresent = revs.filter((x) => x.state === 'RETIRED').length;
    return {
      id: 'follower-released-lock-no-acquire',
      ok:
        grantA !== null &&
        out.outcome === 'not-leader' &&
        epochAfterB === epochAfterA && // B never acquired (no epoch bump)
        isLeaderB === false &&
        retiredPresent > 0, // nothing reclaimed by the follower
      detail: {
        hasWebLocks: hasWebLocks(),
        lastGc: out.outcome,
        epochAfterA,
        epochAfterB,
        leaderBIsLeader: isLeaderB,
        retiredPresent,
      },
    };
  } catch (e) {
    return err('follower-released-lock-no-acquire', e);
  } finally {
    await tab.store.close();
  }
}

// F03 (corrected): a leader whose coordinator is DISPOSED (before any publication drains) must not
// reclaim; the disposed coordinator's GC signal is aborted and the retired revision survives.
async function disposalCancellation(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-A');
  await leader.tryAcquireLeadership();
  // Retire a revision directly.
  await tab.installer.install(REF, chunks(records(40)));
  await tab.installer.install(REF, chunks(records(40)));
  let n = 50;
  const outcomes: PostPublishGcOutcome[] = [];
  const coord = makeCoord(tab, revStrategy(tab, () => (n += 5)), gcHook(tab, leader, outcomes));
  try {
    // Dispose before running a GC-triggering publication.
    coord.dispose();
    const retiredBefore = (await tab.hub.listRevisions(REF)).filter((x) => x.state === 'RETIRED').length;
    // Directly invoke the leader-gated pass with an aborted signal (what a disposed coordinator
    // would hand to its GC signal). Nothing may be deleted.
    const controller = new AbortController();
    controller.abort();
    const auth = await leader.grantForReclaim();
    let cancelled = false;
    try {
      await tab.hub.reclaimRetired(REF, { retentionMs: 0, authorize: auth, signal: controller.signal });
    } catch (e) {
      cancelled = (e as Error)?.name === 'ReclaimCancelledError';
    }
    const retiredAfter = (await tab.hub.listRevisions(REF)).filter((x) => x.state === 'RETIRED').length;
    return {
      id: 'disposal-cancellation',
      ok: coord.isDisposed && retiredAfter === retiredBefore && retiredBefore > 0,
      detail: { hasWebLocks: hasWebLocks(), disposed: coord.isDisposed, cancelledOrNoop: cancelled, retiredBefore, retiredAfter },
    };
  } catch (e) {
    return err('disposal-cancellation', e);
  } finally {
    await tab.store.close();
  }
}

// F01 (corrected): after B takes over (epoch bump), a STALE authorization captured before the
// takeover is rejected at the destructive boundary and the retiree survives; B's current
// authorization succeeds.
async function boundaryAuthorization(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leaderB = makeLeader(tab, 'tab-B');
  await leaderB.tryAcquireLeadership();
  const staleAuth = await leaderB.grantForReclaim(); // captured at epoch E
  // Take over: bump the epoch (B re-acquires after a gap models authority loss; here we force a
  // fresh acquisition by a second coordinator on the same DB to bump the persisted epoch).
  const leaderB2 = makeLeader(tab, 'tab-B2');
  const grantB2 = await leaderB2.tryAcquireLeadership();
  await tab.installer.install(REF, chunks(records(40)));
  await tab.installer.install(REF, chunks(records(40)));
  try {
    let staleRejected = false;
    try {
      await tab.hub.reclaimRetired(REF, { retentionMs: 0, authorize: staleAuth });
    } catch (e) {
      staleRejected = e instanceof StaleLeadershipError;
    }
    const retiredAfterStale = (await tab.hub.listRevisions(REF)).filter((x) => x.state === 'RETIRED').length;
    // B2 (current leader) reclaims with its own authorization.
    const b2Auth = await leaderB2.grantForReclaim();
    const res = await tab.hub.reclaimRetired(REF, { retentionMs: 0, authorize: b2Auth });
    const retiredAfterCurrent = (await tab.hub.listRevisions(REF)).filter((x) => x.state === 'RETIRED').length;
    return {
      id: 'boundary-authorization',
      ok:
        grantB2 !== null &&
        staleRejected &&
        retiredAfterStale > 0 && // stale authorization did NOT delete
        res.reclaimedRevisions.length > 0 &&
        retiredAfterCurrent === 0, // current leader reclaimed successfully
      detail: {
        hasWebLocks: hasWebLocks(),
        staleRejected,
        retiredAfterStale,
        reclaimedByCurrent: res.reclaimedRevisions.length,
        retiredAfterCurrent,
      },
    };
  } catch (e) {
    return err('boundary-authorization', e);
  } finally {
    await tab.store.close();
  }
}

(void StaleLeadershipError);
(globalThis as any).__SP6S3__ = {
  ready: true,
  hasWebLocks,
  seed,
  acquireHeld,
  publishAndGcAsLeader,
  publishAsFollower,
  takeoverPublishGc,
  confirmFenced,
  burstCoalesce,
  followerReleasedLockNoAcquire,
  disposalCancellation,
  boundaryAuthorization,
};
