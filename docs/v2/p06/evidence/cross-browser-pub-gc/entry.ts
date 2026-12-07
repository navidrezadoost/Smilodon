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
import type { SyncStrategy, SyncCoordinatorOptions, PostPublishGcEvent } from './packages/data-hub/src/sync/coordinator';
import type { SyncIdentity } from './packages/data-hub/src/sync/types';
import {
  LeaderCoordinator,
  StaleLeadershipError,
  createLeaderGatedGcHook,
  runLeaderGc,
  type PostPublishGcOutcome,
} from './packages/data-hub/src/sync/leader';
import { TabLocks, RevisionChannel } from './packages/data-hub/src/sync/cross-tab';
import { AccessGate } from './packages/data-hub/src/access/access-gate';
import { ScopedHub } from './packages/data-hub/src/access/scoped-hub';
import { recordKeyPrefix, withTransaction } from './packages/data-hub/src/storage/schema';
import type { DatasetRef, DatasetRevision, SnapshotChunk, StoredRecord } from './packages/data-hub/src/types';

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
function makeCoord(
  tab: Tab,
  strategy: SyncStrategy,
  postPublishGc?: SyncCoordinatorOptions['postPublishGc'],
  onPostPublishGc?: (e: PostPublishGcEvent) => void,
): SyncCoordinator {
  return new SyncCoordinator({ gate: tab.gate, resolveStrategy: () => strategy, postPublishGc, onPostPublishGc });
}
function gcHook(tab: Tab, leader: LeaderCoordinator, out: PostPublishGcOutcome[]): SyncCoordinatorOptions['postPublishGc'] {
  const hook = createLeaderGatedGcHook(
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
  // Adapt the leader-gated hook (returns PostPublishGcOutcome) to the coordinator's postPublishGc
  // contract (`=> Promise<void>`), discarding the outcome (already recorded via `out`).
  return async (ctx, signal) => {
    await hook(ctx, signal);
  };
}

/**
 * (R3) Park reclamation at an EXACT between-batch boundary in the REAL browser. Replaces
 * `store.deleteRevisionRecords` with a faithful re-implementation of `IdbStore.deleteRangeBatched`
 * that, after `pauseAfter` committed batches, awaits a case-controlled barrier BETWEEN batches
 * (outside any open IndexedDB transaction) before issuing the next batch. This reproduces the
 * production batching contract (one bounded guarded `readwrite` txn per batch, then a yield) but
 * with a deterministic barrier in place of the scheduler yield — so a mid-pass takeover can be
 * injected at a real destructive boundary (a genuine mid-mutation fence, not a preflight check).
 */
function parkAtBatch(store: IdbStore, pauseAfter: number) {
  const origRecords = store.deleteRevisionRecords.bind(store);
  let reachedResolve!: () => void;
  let resumeResolve!: () => void;
  const reached = new Promise<void>((r) => (reachedResolve = r));
  const resume = new Promise<void>((r) => (resumeResolve = r));
  let committed = 0;
  let committedRowsAtPause = 0;
  let paused = false;
  (store as any).deleteRevisionRecords = async (ref: DatasetRef, revision: DatasetRevision, opts: any) => {
    const prefix = recordKeyPrefix(ref.datasetKey, ref.scopeIdentity, revision);
    const batchSize = Math.max(1, Math.floor(opts?.batchSize ?? 512));
    const db = await store.getDb();
    let deleted = 0;
    for (;;) {
      if (opts?.signal?.aborted) return deleted;
      const n = await withTransaction(db, ['records', 'meta'], 'readwrite', async (s: any) => {
        if (opts?.signal?.aborted) return 0;
        if (opts?.guard) await opts.guard(s);
        const entries = await s.page('records', IDBKeyRange.bound(prefix, prefix + '\uffff'), batchSize);
        if (entries.length === 0) return 0;
        await Promise.all(entries.map((e: { key: IDBValidKey }) => s.del('records', e.key)));
        return entries.length;
      });
      if (n === 0) return deleted;
      deleted += n;
      committed += 1;
      if (committed >= pauseAfter && !paused) {
        paused = true;
        committedRowsAtPause = deleted; // rows actually committed to storage BEFORE the fence
        reachedResolve();
        await resume;
      } else {
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
  };
  return {
    reached,
    resume: () => resumeResolve(),
    // Rows committed to storage before the between-batch pause (the real mid-mutation deletion).
    deletedBeforePause: () => committedRowsAtPause,
    restore: () => {
      (store as any).deleteRevisionRecords = origRecords;
    },
  };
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
    // gcHook adapts to the optional `postPublishGc` type; it is always defined here.
    const call = hook as NonNullable<typeof hook>;
    await call({} as unknown as Parameters<typeof call>[0], new AbortController().signal);
    const lastGc = outcomes.at(-1)?.outcome;
    const epochAfterB = await leaderB.currentEpoch();
    const isLeaderB = leaderB.isLeader();
    const revs = await tab.hub.listRevisions(REF);
    const retiredPresent = revs.filter((x) => x.state === 'RETIRED').length;
    return {
      id: 'follower-released-lock-no-acquire',
      ok:
        grantA !== null &&
        lastGc === 'not-leader' &&
        epochAfterB === epochAfterA && // B never acquired (no epoch bump)
        isLeaderB === false &&
        retiredPresent > 0, // nothing reclaimed by the follower
      detail: {
        hasWebLocks: hasWebLocks(),
        lastGc,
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

// F03 (corrected / R3 — TRUE end-to-end disposal): a leader whose coordinator is DISPOSED while a
// post-publish GC pass is in flight. Unlike the R2 version (which hand-built an AbortController and
// invoked reclaimRetired directly), this drives disposal THROUGH the real coordinator: a committed
// publication schedules the GC drainer, which passes the coordinator's OWN `gcController.signal` to
// the leader-gated hook → reclaimRetired. We park the pass at the hook's reclaim entry (a genuine
// await point inside the drainer), call coord.dispose() (which aborts the real gcController), then
// release. reclaimRetired observes the real aborted signal at entry and cancels with zero deletions.
async function disposalCancellation(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-A');
  await leader.tryAcquireLeadership();
  // Retire a revision directly (r1 becomes RETIRED once r2 is published).
  const r1 = await tab.installer.install(REF, chunks(records(40)));
  await tab.installer.install(REF, chunks(records(40)));
  let n = 50;

  // One-shot barrier: the wrapped reclaim callback signals "I am parked at reclaim entry" and waits
  // until the test releases it (after disposing the coordinator).
  let reachedResolve!: () => void;
  const reached = new Promise<void>((r) => (reachedResolve = r));
  let releaseResolve!: () => void;
  const release = new Promise<void>((r) => (releaseResolve = r));

  // A reclaim callback that parks BEFORE calling the real reclaim, while still receiving the REAL
  // coordinator signal (forwarded by createLeaderGatedGcHook). This is the end-to-end disposal path.
  let hasRealSignal = false;
  let realSignalAbortedAtEntry: boolean | null = null;
  let reclaimOutcome: string | null = null;
  const parkedHook = createLeaderGatedGcHook(
    leader,
    async (call) => {
      hasRealSignal = !!call?.signal;
      reachedResolve(); // signal the test: we are inside the drainer, before mutating
      await release; // park until the test has disposed the coordinator
      realSignalAbortedAtEntry = !!call?.signal?.aborted;
      const res = await tab.hub.reclaimRetired(REF, {
        retentionMs: 0,
        authorize: call?.authorize,
        signal: call?.signal, // the coordinator's REAL gcController signal (now aborted)
      });
      reclaimOutcome = res.status;
      return res;
    },
  );

  const coord = makeCoord(tab, revStrategy(tab, () => (n += 5)), async (ctx, signal) => {
    await parkedHook(ctx, signal);
  });
  try {
    const retiredBefore = (await tab.hub.listRevisions(REF)).filter((x) => x.state === 'RETIRED').length;
    // Trigger a committed publication; its post-publish GC drainer will park inside the reclaim hook.
    const r = await coord.sync(ID);
    if (r.kind !== 'committed') return { id: 'disposal-cancellation', ok: false, detail: {}, error: `sync ${r.kind}` };
    await reached; // the GC pass is now parked inside the drainer, before any mutation
    // Dispose the coordinator while the pass is in flight: aborts the REAL gcController signal.
    coord.dispose();
    releaseResolve(); // let the pass proceed into reclaimRetired with the (now-aborted) real signal
    await coord.whenGcIdle();

    const retiredAfter = (await tab.hub.listRevisions(REF)).filter((x) => x.state === 'RETIRED').length;
    // The retired revision r1 must survive (nothing deleted by the aborted pass).
    const r1StillPresent = (await tab.store.getManifest(REF, r1.datasetRevision)) !== null;
    // r1's rows must be intact — the aborted pass deleted nothing of the retiree.
    const r1RowsAfter = r1StillPresent ? await tab.store.countRecords(REF, r1.datasetRevision) : -1;
    return {
      id: 'disposal-cancellation',
      ok:
        coord.isDisposed &&
        hasRealSignal &&
        realSignalAbortedAtEntry === true && // the coordinator's OWN signal was already aborted
        reclaimOutcome === 'cancelled' &&
        // The cancelled pass deleted nothing: r1 survives with ALL its rows, and the retired set
        // never SHRANK (the coordinator's own publication may legitimately retire one more revision,
        // so retiredAfter >= retiredBefore; the abort itself deleted nothing).
        retiredAfter >= retiredBefore &&
        retiredBefore > 0 &&
        r1StillPresent &&
        r1RowsAfter === 40,
      detail: {
        hasWebLocks: hasWebLocks(),
        disposed: coord.isDisposed,
        usedCoordinatorSignal: hasRealSignal,
        realSignalAbortedAtEntry,
        reclaimOutcome,
        retiredBefore,
        retiredAfter,
        r1StillPresent,
        r1RowsAfter,
      },
    };
  } catch (e) {
    return err('disposal-cancellation', e);
  } finally {
    await tab.store.close();
  }
}

// F01 (corrected / R3 — GENUINE mid-mutation fence): prove the leader-epoch fence fires at a REAL
// destructive transaction boundary, not merely at preflight. A leader (tab B at epoch E) starts a
// reclaim pass; we park it after ONE committed destructive batch (between batches, outside any open
// transaction via parkAtBatch); a second coordinator (tab B2) then takes over (bumps E → E+1); we
// resume — the very next batch's in-transaction guard re-reads the persisted epoch, sees E+1 ≠ E and
// throws StaleLeadershipError. The pass reports `stale-leader`, the retiree keeps its `reclaiming`
// marker (partial, never exposed as complete), and the current leader (B2) then reclaims it fully.
async function boundaryAuthorization(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leaderB = makeLeader(tab, 'tab-B');
  const gB = await leaderB.tryAcquireLeadership();
  if (gB === null) return { id: 'boundary-authorization', ok: false, detail: { hasWebLocks: hasWebLocks() }, error: 'B failed to acquire' };
  const authB = await leaderB.grantForReclaim(); // authorized at epoch E

  const r1 = await tab.installer.install(REF, chunks(records(60)));
  await tab.installer.install(REF, chunks(records(60)));

  const park = parkAtBatch(tab.store, 1);
  let passResult: any;
  let passError: string | null = null;
  try {
    // Run the reclaim with B's auth; it will park after the first committed batch.
    const passP = tab.hub
      .reclaimRetired(REF, { retentionMs: 0, batchSize: 10, authorize: authB })
      .then((res) => (passResult = res))
      .catch((e) => (passError = String((e as Error)?.message ?? e)));
    await park.reached; // mid-pass: ≥1 destructive batch committed, parked between batches
    // Rows already committed to storage BEFORE the fence — the genuine mid-mutation deletion.
    const rowsCommittedBeforeFence = park.deletedBeforePause();
    // GENUINE takeover at the mutation boundary: a second coordinator on the same DB bumps the epoch.
    const leaderB2 = makeLeader(tab, 'tab-B2');
    const gB2 = await leaderB2.tryAcquireLeadership();
    if (gB2 === null) {
      park.restore();
      return { id: 'boundary-authorization', ok: false, detail: { hasWebLocks: hasWebLocks() }, error: 'B2 failed to take over' };
    }
    park.resume(); // resume: the next batch's guard must reject the now-stale epoch
    await passP;
    park.restore();

    const fencedMidPass = !!passResult && passResult.status === 'stale-leader';
    const interrupted = !!passResult && passResult.interruptedRevisions.includes(r1.datasetRevision);
    // The failing pass reports deletedRecordRows only for a completed pass; for a fenced partial pass
    // the real pre-fence deletion is what parkAtBatch committed before the barrier.
    const deletedBeforeFence = rowsCommittedBeforeFence;
    // The retiree is preserved (marked reclaiming) — a partial pass is never reported complete.
    const mid = await tab.store.getManifest(REF, r1.datasetRevision);
    const markerPresent = mid !== null && (mid as { reclaiming?: boolean }).reclaiming === true;
    // The partial revision is NOT exposed as a valid pinned read.
    let midReadRejected = false;
    try {
      await tab.store.countRecords(REF, r1.datasetRevision);
    } catch (e) {
      midReadRejected = (e as { code?: string })?.code === 'REVISION_UNAVAILABLE';
    }
    // The CURRENT leader (B2 at the newer epoch) reclaims it fully.
    const authB2 = await leaderB2.grantForReclaim();
    const done = await tab.hub.reclaimRetired(REF, { retentionMs: 0, authorize: authB2 });
    const reclaimedByCurrent = done.reclaimedRevisions.includes(r1.datasetRevision);
    const goneAfter = (await tab.store.getManifest(REF, r1.datasetRevision)) === null;

    return {
      id: 'boundary-authorization',
      ok:
        fencedMidPass &&
        deletedBeforeFence > 0 && // a real batch committed BEFORE the fence (genuine mid-mutation)
        interrupted &&
        markerPresent &&
        midReadRejected &&
        reclaimedByCurrent &&
        goneAfter,
      detail: {
        hasWebLocks: hasWebLocks(),
        fencedMidPass,
        passError,
        deletedBeforeFence,
        interrupted,
        markerPresent,
        midReadRejected,
        reclaimedByCurrent,
        goneAfter,
      },
    };
  } catch (e) {
    park.restore();
    return err('boundary-authorization', e);
  } finally {
    await tab.store.close();
  }
}

// (P06-S3-R4) Pinned-read read-to-GC race, in a real browser's NATIVE IndexedDB. Park a `readPage`
// of a RETIRED revision AFTER it has passed its initial readability validation and fetched its first
// page of rows (interpose `readRawLayer`), commit a REAL reclamation of that revision (delete every
// row + its manifest in one committed transaction — exactly what a GC pass does), then RESUME. The
// R4-A result-boundary re-check (`assertChainStillReadable`) must detect that the pinned revision is
// now gone and REJECT the page with REVISION_UNAVAILABLE — the read never returns a successful
// partial built across a reclamation. This exercises the SAME code path validated by the fake-IDB
// unit test `r4a-pinned-read-race.spec.ts`, on a real engine.
async function pinnedReadRace(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const r1 = await tab.installer.install(REF, chunks(records(60)));
  await tab.installer.install(REF, chunks(records(60))); // retire r1
  // Park the page read after its FIRST resolved raw-layer fetch (post-validation, rows in hand).
  let reachedResolve!: () => void;
  let resumeResolve!: () => void;
  const reached = new Promise<void>((r) => (reachedResolve = r));
  const resume = new Promise<void>((r) => (resumeResolve = r));
  const origRaw = (tab.store as any).readRawLayer.bind(tab.store);
  let calls = 0;
  (tab.store as any).readRawLayer = async (...args: unknown[]) => {
    const rows = await origRaw(...args);
    calls += 1;
    if (calls === 1) {
      reachedResolve();
      await resume;
    }
    return rows;
  };
  try {
    const readP = tab.store.readPage(REF, r1.datasetRevision, { limit: 40 }).then(
      (v) => ({ threw: false as const, v }),
      (e) => ({ threw: true as const, e }),
    );
    await reached; // the read has passed validation and read its first page, parked before returning
    // Commit a REAL reclamation: delete every row of r1 + its manifest, in ONE committed transaction.
    const prefix = recordKeyPrefix(REF.datasetKey, REF.scopeIdentity, r1.datasetRevision);
    const db = await tab.store.getDb();
    await withTransaction(db, ['records', 'manifests'], 'readwrite', async (s: any) => {
      const entries = await s.page('records', IDBKeyRange.bound(prefix, prefix + '\uffff'), 100000);
      await Promise.all(entries.map((e: { key: IDBValidKey }) => s.del('records', e.key)));
      const mid = `${REF.scopeIdentity}\u0000${REF.datasetKey}\u0000${String(r1.datasetRevision).padStart(16, '0')}`;
      await s.del('manifests', mid);
    });
    const manifestGone = (await tab.store.getManifest(REF, r1.datasetRevision)) === null;
    resumeResolve(); // let the parked read finish assembling — the boundary check must reject it
    const settled = await readP;
    (tab.store as any).readRawLayer = origRaw;
    const rejectedUnavailable = settled.threw && (settled.e as { code?: string })?.code === 'REVISION_UNAVAILABLE';
    return {
      id: 'pinned-read-race',
      ok: manifestGone && rejectedUnavailable, // never a successful partial across a reclamation
      detail: {
        hasWebLocks: hasWebLocks(),
        manifestGone,
        readThrew: settled.threw,
        readRejectedUnavailable: rejectedUnavailable,
        readCode: settled.threw ? (settled.e as { code?: string })?.code : null,
      },
    };
  } catch (e) {
    (tab.store as any).readRawLayer = origRaw;
    return err('pinned-read-race', e);
  } finally {
    await tab.store.close();
  }
}

// (P06-S3-R4) Observer-visible GC outcome, end-to-end through the REAL coordinator. A leader publishes
// twice; the second publication's post-publish GC reclaims the retiree and reports an outcome whose
// (R4-B) `status` is a truthful lifecycle value ('complete'), distinct from a no-op. Then a second
// publication cycle whose GC finds nothing to reclaim reports reclaimed:false with status 'complete'
// (a genuine no-op is NOT reported as rows reclaimed). Delivered via `createLeaderGatedGcHook`'s
// per-pass observer, i.e. exactly the object a production caller records.
async function gcOutcomeVisible(seedV: string): Promise<CaseResult> {
  const tab = makeTab(seedV);
  const leader = makeLeader(tab, 'tab-A');
  await leader.tryAcquireLeadership();
  const outcomes: PostPublishGcOutcome[] = [];
  let n = 30;
  const coord = makeCoord(tab, revStrategy(tab, () => (n += 5)), gcHook(tab, leader, outcomes));
  try {
    const r1 = await coord.sync(ID);
    await coord.whenGcIdle(); // first publication: nothing to reclaim yet (no retiree)
    const r2 = await coord.sync(ID);
    await coord.whenGcIdle(); // second publication: retires r1; GC reclaims it → status 'complete'
    const last = outcomes.at(-1);
    const active = await tab.hub.getActiveManifest(REF);
    const revs = await tab.hub.listRevisions(REF);

    // (P06-S3-R5 / A) A genuine NO-OP pass delivered THROUGH THE HOOK: publish once more so the only
    // retiree (r2's predecessor was already reclaimed) is none — actually we run the hook directly on
    // an already-clean store. The observer must report completed:true, reclaimed:false, since nothing
    // was reclaimed. This exercises the observer-visible outcome (not the raw storage result).
    const noopThroughHook = await createLeaderGatedGcHook(leader, (call) =>
      tab.hub.reclaimRetired(REF, { retentionMs: 0, authorize: call?.authorize, signal: call?.signal }),
    )();
    const noopOutcomeReclaimed = noopThroughHook.reclaimed;
    const noopOutcomeCompleted = noopThroughHook.completed;

    // A genuine NO-OP pass via runLeaderGc directly (so we can see the storage result): with every
    // retiree already reclaimed there is no eligible revision, yet the pass still runs. Using
    // runLeaderGc directly (so we can see the storage result) with the SAME leader: it must report
    // status 'complete' (a full successful pass) AND reclaimedRevisions EMPTY — a valid no-op is
    // never claimed as a real reclamation of rows.
    const noop = await runLeaderGc(leader, {
      requireExistingLeadership: true,
      reclaim: (call) => tab.hub.reclaimRetired(REF, { retentionMs: 0, authorize: call?.authorize, signal: call?.signal }),
    });
    const noopReclaimedRevisions = noop.result?.reclaimedRevisions?.length ?? -1;
    const noopDeletedRows = noop.result?.deletedRecordRows ?? -1;

    return {
      id: 'gc-outcome-visible',
      ok:
        r1.kind === 'committed' &&
        r2.kind === 'committed' &&
        !!last &&
        last.outcome === 'ran' &&
        last.attempted === true && // (R5/A) the pass was entered
        last.completed === true && // (R5/A) it completed
        last.reclaimed === true && // (R5/A) and actually reclaimed
        (last as { status?: string }).status === 'complete' &&
        last.stats.reclaimedRevisions >= 1 && // (R5/A) real work reported separately
        // (R5/A) A completed no-op delivered through the hook is completed:true but reclaimed:false.
        noopOutcomeCompleted === true &&
        noopOutcomeReclaimed === false &&
        noop.outcome === 'ran' &&
        noop.status === 'complete' &&
        noopReclaimedRevisions === 0 && // genuine no-op: no revision reclaimed
        noopDeletedRows === 0 && // no rows deleted
        !!active &&
        revs.filter((x) => x.state === 'RETIRED').length === 0,
      detail: {
        hasWebLocks: hasWebLocks(),
        reclaimPass: last
          ? {
              outcome: last.outcome,
              attempted: last.attempted,
              completed: last.completed,
              reclaimed: last.reclaimed,
              status: (last as { status?: string }).status,
              stats: last.stats,
            }
          : null,
        noopHook: { completed: noopOutcomeCompleted, reclaimed: noopOutcomeReclaimed },
        noopPass: { outcome: noop.outcome, status: noop.status, reclaimedRevisions: noopReclaimedRevisions, deletedRows: noopDeletedRows },
        activeRevision: active?.datasetRevision,
        retiredAfterGc: revs.filter((x) => x.state === 'RETIRED').length,
      },
    };
  } catch (e) {
    return err('gc-outcome-visible', e);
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
  pinnedReadRace,
  gcOutcomeVisible,
};
