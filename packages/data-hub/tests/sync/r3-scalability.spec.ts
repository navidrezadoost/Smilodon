/**
 * P06-S3-R3 — corrected retained-storage accounting (Part C) + integrated scalability (C4).
 *
 * This REPLACES the measurement logic of the R2 integrated benchmark and fixes its three defects,
 * while PRESERVING the prior benchmark files (`perf-100k-gate014.spec.ts`, `r2-scalability.spec.ts`):
 *
 *   C1  Report RAW retained storage — TOTAL retained record rows (all revisions, not just the active
 *       one), rows PER retained revision, navigation rows, manifest count, and logical byte size —
 *       before/after each GC pass, plus reclaimed vs deferred counts.
 *   C2  Exercise the REAL 30s retention window via a controlled clock that is ANCHORED at real
 *       `Date.now()` and advanced forward. (Retirement is stamped with real `Date.now()` inside the
 *       atomic publish; R2 started its clock at 1_000_000 — ~50 years in the past relative to the
 *       real retire stamps — so `now - retiredAt` was always negative and NOTHING was ever reclaimed.
 *       R3 redocks to real time so the window elapses deterministically and reclamation truly runs.)
 *   C3  Include a NO-GC NEGATIVE CONTROL: with GC disabled, total retained rows grow proportionally
 *       to the number of publications; with GC enabled they stay bounded.
 *   C4  Repeat 20x10k and 4x20k (a second, larger row-width configuration) with SEPARATED timings
 *       (publication vs reclamation vs end-to-end), a main-thread blocking probe, and the retained
 *       revision identities. (The 100k width of the prior R2 benchmark is impractical against
 *       fake-indexeddb — a single 100k install is ~20s and reclaiming 100k rows is ~2min due to the
 *       real per-batch guarded-transaction + event-loop-yield cost — so R3 uses 20k as the "larger"
 *       width. Any genuine browser runs reclaim orders of magnitude faster; see the cross-browser
 *       evidence for real-engine behaviour.)
 *
 * Logging-only (no invented thresholds), opt-in like the other benchmarks (BENCH=1). Runs against
 * fake-indexeddb; absolute times are fake-IDB-bound (documented) — the accounting correctness and
 * the GC-vs-no-GC contrast are the point.
 *
 *   BENCH=1 npx vitest run --config vitest.config.ts tests/sync/r3-scalability.spec.ts --testTimeout=1800000
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import { LeaderCoordinator, createLeaderGatedGcHook } from '../../src/sync/leader';
import { SyncCoordinator } from '../../src/sync/coordinator';
import type { SyncStrategy } from '../../src/sync/coordinator';
import type { SyncIdentity } from '../../src/sync/types';
import type { DatasetRef, DatasetRevision } from '../../src/types';
import { fakeLockManager, fakeChannelBus, REF, makeRecords } from '../helpers';

const BENCH = process.env.BENCH === '1';
const IDENTITY = `${REF.scopeIdentity}\u0000${REF.datasetKey}`;
const ID: SyncIdentity = { scopeIdentity: REF.scopeIdentity, datasetKey: REF.datasetKey, definitionVersion: 'v1' };
const RETENTION_MS = 30_000;

function makeTab() {
  const factory = new IDBFactory();
  const name = `p06-r3-scale-${Date.now()}-${Math.random()}`;
  const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
}

function log(op: string, extra: Record<string, unknown>): void {
  // eslint-disable-next-line no-console
  console.log(`[R3-SCALE] ${JSON.stringify({ op, ...extra })}`);
}

/** Main-thread blocking detector (max synchronous heartbeat gap). */
function blockingProbe() {
  let last = performance.now();
  let maxGap = 0;
  const id = setInterval(() => {
    const now = performance.now();
    const gap = now - last;
    last = now;
    if (gap > maxGap) maxGap = gap;
  }, 5);
  return {
    reset: () => {
      maxGap = 0;
      last = performance.now();
    },
    read: () => +maxGap.toFixed(1),
    stop: () => clearInterval(id),
  };
}

interface RawStats {
  /** TOTAL retained record rows across ALL revisions of this dataset (value + tombstone rows). */
  totalRows: number;
  /** Rows owned by each retained revision. */
  byRev: Record<string, number>;
  /** Retained nav (projection) rows for this dataset. */
  navRows: number;
  /** Number of manifest records present for this dataset (any status). */
  manifests: number;
  /** Logical byte size proxy = sum of UTF-16 len(id + JSON(value)) over retained record rows. */
  approxBytes: number;
}

/**
 * Raw retained-storage accounting over the WHOLE dataset (all revisions), using a single `getAll()`
 * per store (fake-idb 6.2.9 aborts long cursors on mixed retired stores). Tombstones persist
 * `value === undefined`; serialise conservatively and reject on error so a swallowed onsuccess throw
 * can never hang the promise.
 */
async function rawStats(getDb: () => Promise<IDBDatabase>, ref: DatasetRef): Promise<RawStats> {
  const db = await getDb();
  const tx = db.transaction(['records', 'nav', 'manifests'], 'readonly');
  const [recs, navs, ms] = await Promise.all([
    new Promise<Array<{ id: string; datasetRevision: DatasetRevision; scopeIdentity: string; datasetKey: string; value: unknown }>>(
      (resolve, reject) => {
        const r = tx.objectStore('records').getAll();
        r.onsuccess = () => resolve(r.result as never);
        r.onerror = () => reject(r.error);
      },
    ),
    new Promise<Array<{ datasetRevision: DatasetRevision; scopeIdentity: string; datasetKey: string }>>((resolve, reject) => {
      const r = tx.objectStore('nav').getAll();
      r.onsuccess = () => resolve(r.result as never);
      r.onerror = () => reject(r.error);
    }),
    new Promise<Array<{ datasetKey: string; scopeIdentity: string; publicationStatus: string }>>((resolve, reject) => {
      const r = tx.objectStore('manifests').getAll();
      r.onsuccess = () => resolve(r.result as never);
      r.onerror = () => reject(r.error);
    }),
  ]);
  let totalRows = 0;
  let approxBytes = 0;
  const byRev: Record<string, number> = {};
  for (const row of recs) {
    if (row.scopeIdentity !== ref.scopeIdentity || row.datasetKey !== ref.datasetKey) continue;
    totalRows += 1;
    const payload = row.value === undefined ? '' : JSON.stringify(row.value) ?? '';
    approxBytes += (row.id.length + payload.length) * 2;
    const k = String(row.datasetRevision);
    byRev[k] = (byRev[k] ?? 0) + 1;
  }
  const navRows = navs.filter((n) => n.scopeIdentity === ref.scopeIdentity && n.datasetKey === ref.datasetKey).length;
  const manifests = ms.filter((m) => m.scopeIdentity === ref.scopeIdentity && m.datasetKey === ref.datasetKey).length;
  return { totalRows, byRev, navRows, manifests, approxBytes };
}

/** A monotonic clock anchored at real `Date.now()`, advanced forward by the workload. */
function anchoredClock() {
  let t = Date.now();
  return {
    now: () => t,
    advance: (ms: number) => {
      t = Math.max(t, Date.now()) + ms;
    },
  };
}

interface RunOptions {
  publications: number;
  recordsPer: number;
  label: string;
  /** When false, GC is disabled (negative control: retained storage should grow). */
  gc: boolean;
}

interface RunResult {
  label: string;
  gc: boolean;
  publications: number;
  recordsPer: number;
  preGcPeakRows: number;
  postGcPeakRows: number;
  finalTotalRows: number;
  finalManifests: number;
  finalActiveRows: number;
  finalRetainedRevisions: number;
  totalReclaimedRows: number;
  totalDeferred: number;
  pubP50Ms: number;
  gcP50Ms: number;
  e2eP50Ms: number;
  e2eMaxMs: number;
  blockingMaxMs: number;
}

/**
 * One integrated run: each publication goes through the real SyncCoordinator (stub strategy that
 * performs a real local install), then the leader-gated post-publish GC runs with the F01
 * authorization and F03 signal. Timings are SEPARATED (publication vs reclamation vs end-to-end).
 */
async function runIntegrated(o: RunOptions): Promise<RunResult> {
  const tab = makeTab();
  const { manager } = fakeLockManager();
  const bus = fakeChannelBus();
  const clock = anchoredClock();
  const now = clock.now;
  const leader = new LeaderCoordinator({
    ref: REF,
    tabId: 'tab-a',
    locks: new TabLocks(manager, IDENTITY),
    channel: new RevisionChannel(bus.factory, REF.scopeIdentity, 'tab-a'),
    getDb: () => tab.store.getDb(),
    authEpoch: () => tab.gate.currentGrant()!.epoch,
    now,
  });
  await leader.tryAcquireLeadership();

  const probe = blockingProbe();

  const gcTimes: number[] = [];
  const pubTimes: number[] = [];
  const e2eTimes: number[] = [];
  let reclaimedRows = 0;
  let deferred = 0;
  let preGcPeakRows = 0;
  let postGcPeakRows = 0;
  // Max observed synchronous main-thread block (ms) during a GC pass, sampled live via the probe.
  let gcBlockMax = 0;

  const hook = createLeaderGatedGcHook(leader, async (call) => {
    const t0 = performance.now();
    const res = await tab.hub.reclaimRetired(REF, {
      retentionMs: RETENTION_MS,
      batchSize: 512,
      isLeaseLive: () => 'unknown',
      authorize: call?.authorize,
      signal: call?.signal,
      now,
    });
    reclaimedRows += res.deletedRecordRows;
    deferred += res.deferred;
    gcTimes.push(performance.now() - t0);
    return res;
  });

  const strategy: SyncStrategy = {
    kind: 'snapshot-once',
    async run(ctx) {
      ctx.checkAccess();
      ctx.enter('downloading', 'stub-fetch');
      ctx.enter('applying', 'stub-install');
      const t0 = performance.now();
      const res = await tab.installer.install(REF, [{ index: 0, records: makeRecords(o.recordsPer) }]);
      pubTimes.push(performance.now() - t0);
      ctx.checkAccess();
      ctx.enter('publishing', 'stub-publish');
      return { kind: 'committed', via: 'full-snapshot', datasetRevision: res.datasetRevision };
    },
  };

  const coord = new SyncCoordinator({
    gate: tab.gate,
    resolveStrategy: () => strategy,
    now,
    postPublishGc: async (ctx, signal) => {
      // Advance a full retention window so the revision retired by this publication is ELIGIBLE for
      // the NEXT pass (real 30s window elapsed deterministically via the anchored clock).
      clock.advance(RETENTION_MS + 1);
      probe.reset();
      await hook(ctx, signal);
      // Sample the live probe while it is still running, keeping the running max across passes.
      const block = probe.read();
      if (block > gcBlockMax) gcBlockMax = block;
    },
  });

  for (let i = 0; i < o.publications; i++) {
    const t0 = performance.now();
    const pre = await rawStats(() => tab.store.getDb(), REF);
    preGcPeakRows = Math.max(preGcPeakRows, pre.totalRows);
    const r = await coord.sync(ID);
    expect(r.kind).toBe('committed');
    await coord.whenGcIdle();
    e2eTimes.push(performance.now() - t0);
    const post = await rawStats(() => tab.store.getDb(), REF);
    postGcPeakRows = Math.max(postGcPeakRows, post.totalRows);
  }
  probe.stop();

  const active = await tab.hub.getActiveManifest(REF);
  expect(active).not.toBeNull();
  const activeRows = await tab.hub.countRecords(REF, active!.datasetRevision);
  expect(activeRows).toBe(o.recordsPer);
  const finalStats = await rawStats(() => tab.store.getDb(), REF);

  const p50 = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? +s[Math.floor(s.length / 2)].toFixed(2) : 0;
  };
  const result: RunResult = {
    label: o.label,
    gc: o.gc,
    publications: o.publications,
    recordsPer: o.recordsPer,
    preGcPeakRows,
    postGcPeakRows,
    finalTotalRows: finalStats.totalRows,
    finalManifests: finalStats.manifests,
    finalActiveRows: activeRows,
    finalRetainedRevisions: Object.keys(finalStats.byRev).length,
    totalReclaimedRows: reclaimedRows,
    totalDeferred: deferred,
    pubP50Ms: p50(pubTimes),
    gcP50Ms: p50(gcTimes),
    e2eP50Ms: p50(e2eTimes),
    e2eMaxMs: +(e2eTimes.length ? Math.max(...e2eTimes) : 0).toFixed(2),
    blockingMaxMs: gcBlockMax,
  };
  log(o.label, {
    gc: o.gc,
    publications: o.publications,
    recordsPer: o.recordsPer,
    preGcPeakRows: result.preGcPeakRows,
    postGcPeakRows: result.postGcPeakRows,
    finalTotalRows: result.finalTotalRows,
    finalManifests: result.finalManifests,
    finalActiveRows: result.finalActiveRows,
    finalRetainedRevisions: result.finalRetainedRevisions,
    totalReclaimedRows: result.totalReclaimedRows,
    totalDeferred: result.totalDeferred,
    pubP50Ms: result.pubP50Ms,
    gcP50Ms: result.gcP50Ms,
    e2eP50Ms: result.e2eP50Ms,
    e2eMaxMs: result.e2eMaxMs,
    blockingMaxMs: result.blockingMaxMs,
  });

  await tab.store.close();
  return result;
}

/**
 * Negative control: install `publications` successive full revisions and DO NOT run GC. Total
 * retained rows must grow ~linearly with the number of publications (nothing reclaimed).
 */
async function runNoGc(o: { publications: number; recordsPer: number; label: string }): Promise<RunResult> {
  const tab = makeTab();
  const clock = anchoredClock();
  const probe = blockingProbe();
  const pubTimes: number[] = [];
  for (let i = 0; i < o.publications; i++) {
    const t0 = performance.now();
    await tab.installer.install(REF, [{ index: 0, records: makeRecords(o.recordsPer) }]);
    pubTimes.push(performance.now() - t0);
    clock.advance(RETENTION_MS + 1); // advance time; nothing reclaims it (GC disabled)
  }
  probe.stop();
  const active = await tab.hub.getActiveManifest(REF);
  const finalStats = await rawStats(() => tab.store.getDb(), REF);
  const p50 = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? +s[Math.floor(s.length / 2)].toFixed(2) : 0;
  };
  const result: RunResult = {
    label: o.label,
    gc: false,
    publications: o.publications,
    recordsPer: o.recordsPer,
    preGcPeakRows: finalStats.totalRows,
    postGcPeakRows: finalStats.totalRows,
    finalTotalRows: finalStats.totalRows,
    finalManifests: finalStats.manifests,
    finalActiveRows: active ? await tab.hub.countRecords(REF, active.datasetRevision) : 0,
    finalRetainedRevisions: Object.keys(finalStats.byRev).length,
    totalReclaimedRows: 0,
    totalDeferred: 0,
    pubP50Ms: p50(pubTimes),
    gcP50Ms: 0,
    e2eP50Ms: p50(pubTimes),
    e2eMaxMs: 0,
    blockingMaxMs: 0,
  };
  log(o.label, { gc: false, publications: o.publications, recordsPer: o.recordsPer, finalTotalRows: result.finalTotalRows, finalManifests: result.finalManifests, finalRetainedRevisions: result.finalRetainedRevisions });
  await tab.store.close();
  return result;
}

describe.skipIf(!BENCH)('P06-S3-R3 — corrected retained-storage accounting + scalability', () => {
  it('20x10k: GC enabled keeps retained rows bounded; no-GC control grows ~linearly', async () => {
    const gc = await runIntegrated({ publications: 20, recordsPer: 10_000, label: 'gg-20x10k-gc', gc: true });
    const noGc = await runNoGc({ publications: 20, recordsPer: 10_000, label: 'gg-20x10k-nogc' });

    // With GC: retained rows are bounded (≈ active + at most one still-in-window retired revision).
    // Without GC: retained rows grow ~linearly (≈ publications * recordsPer).
    expect(gc.finalTotalRows).toBeLessThanOrEqual(2 * 10_000 + 64);
    expect(noGc.finalTotalRows).toBeGreaterThanOrEqual(19 * 10_000);
    expect(noGc.finalTotalRows).toBeGreaterThan(gc.finalTotalRows);
    log('gg-20x10k-compare', { gcFinalRows: gc.finalTotalRows, noGcFinalRows: noGc.finalTotalRows });
  }, 1_800_000);

  it('4x20k: GC enabled bounded; no-GC control grows ~linearly at a larger row width', async () => {
    const gc = await runIntegrated({ publications: 4, recordsPer: 20_000, label: 'gg-4x20k-gc', gc: true });
    const noGc = await runNoGc({ publications: 4, recordsPer: 20_000, label: 'gg-4x20k-nogc' });

    // Larger row width than the 10k case; the same bounded-vs-linear contrast must hold.
    expect(gc.finalTotalRows).toBeLessThanOrEqual(2 * 20_000 + 64);
    expect(noGc.finalTotalRows).toBeGreaterThanOrEqual(3 * 20_000);
    expect(noGc.finalTotalRows).toBeGreaterThan(gc.finalTotalRows);
    log('gg-4x20k-compare', { gcFinalRows: gc.finalTotalRows, noGcFinalRows: noGc.finalTotalRows });
  }, 1_800_000);
});
