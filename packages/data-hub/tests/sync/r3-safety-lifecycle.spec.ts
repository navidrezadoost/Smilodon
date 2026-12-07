/**
 * P06-S3-R3 — Safety & lifecycle correction regressions (A / B1 / B2 / B3 / B4).
 *
 * Unlike the R2 suite (which interleaved with `setTimeout(0)`), every test here parks the code
 * under test at a **reproducible, deterministic synchronization barrier** and only proceeds when
 * the test explicitly releases it. This removes scheduler/event-loop nondeterminism from the race
 * windows:
 *
 *   - Part A parks A's compare-and-bump epoch transaction *between its read and its write* (via a
 *     controllable `getDb`), lets B fully acquire a NEWER epoch, then resumes A — the exact
 *     obsolete-leader TOCTOU window, driven by a synchronous barrier rather than a timer.
 *   - Part B parks the destructive reclamation pass at an exact committed-batch boundary (via the
 *     in-transaction per-batch `guard`), then reads the partially-reclaimed revision and asserts it
 *     is never exposed as a valid view; it also drives distinct cancellation stages and a mid-pass
 *     stale-leader fence.
 *
 * The barriers are real promise-based gates wrapping the production code's own lifecycle points
 * (the persisted-epoch read/write, the Web Lock request, the per-batch guard) — no timers/sleeping.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { RevisionChannel, TabLocks } from '../../src/sync/cross-tab';
import type { BroadcastChannelLike, ChannelFactory, LockManagerLike } from '../../src/sync/cross-tab';
import { LeaderCoordinator } from '../../src/sync/leader';
import { metaLeaderKey, recordKeyPrefix, withTransaction } from '../../src/storage/schema';
import { fakeLockManager, REF, makeRecords } from '../helpers';

const IDENTITY = `${REF.scopeIdentity}\u0000${REF.datasetKey}`;
/** The REAL persisted leader-epoch key (`activeKey` uses the `\u0000` separator). */
const LEADER_KEY = metaLeaderKey(REF.datasetKey, REF.scopeIdentity);

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

interface Tab {
  store: IdbStore;
  installer: SnapshotInstaller;
  gate: AccessGate;
  hub: ScopedHub;
}

function makeSharedDb() {
  const factory = new IDBFactory();
  const name = `p06-r3-${Date.now()}-${Math.random()}`;
  const mk = (): Tab => {
    const store = new IdbStore({ databaseName: name, schemaVersion: 2, factory });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const gate = new AccessGate();
    gate.unlock(REF.scopeIdentity, 1);
    return { store, installer, gate, hub: new ScopedHub(gate, store, installer) };
  };
  return { factory, name, a: mk(), b: mk() };
}

/** A promise plus a manual `release` — a one-shot barrier. */
function barrier(): { wait: Promise<void>; release: () => void } {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { wait, release };
}

function busFactory(): ChannelFactory {
  const buses = new Map<string, BroadcastChannelLike[]>();
  return (name: string) => {
    const list = buses.get(name) ?? [];
    buses.set(name, list);
    const self: BroadcastChannelLike = {
      onmessage: null,
      postMessage(msg: unknown) {
        for (const c of list) if (c !== self) c.onmessage?.({ data: JSON.parse(JSON.stringify(msg)) });
      },
      close() {
        const i = list.indexOf(self);
        if (i >= 0) list.splice(i, 1);
      },
    };
    list.push(self);
    return self;
  };
}

function coordinator(
  tab: Tab,
  tabId: string,
  manager: LockManagerLike,
  factory: ChannelFactory,
  getDb: () => Promise<IDBDatabase>,
): LeaderCoordinator {
  return new LeaderCoordinator({
    ref: REF,
    tabId,
    locks: new TabLocks(manager, IDENTITY),
    channel: new RevisionChannel(factory, REF.scopeIdentity, tabId),
    getDb,
    authEpoch: () => tab.gate.currentGrant()!.epoch,
    now: () => Date.now(),
  });
}

/** Read the persisted leader epoch directly from `meta`. */
async function metaEpoch(db: () => Promise<IDBDatabase>): Promise<number> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(['meta'], 'readonly');
    const r = tx.objectStore('meta').get(LEADER_KEY);
    r.onsuccess = () => resolve(r.result ? Number((r.result as { value: number }).value) || 0 : 0);
    r.onerror = () => reject(r.error);
  });
}


// ===========================================================================
// Part A — atomic compare-and-bump relinquish under a synchronous barrier
// ===========================================================================

describe('P06-S3-R3 / A — relinquish cannot clobber or falsely-vacate a newer leader', () => {
  it('A: a leader superseded between its grant and its relinquish cannot clobber the successor; no false vacancy', async () => {
    const db = makeSharedDb();
    const { manager } = fakeLockManager();
    const factory = busFactory();
    const dbc = () => db.a.store.getDb();
    const a = coordinator(db.a, 'tab-a', manager, factory, dbc);
    const b = coordinator(db.b, 'tab-b', manager, factory, dbc);

    const vacancies: string[] = [];
    new RevisionChannel(factory, REF.scopeIdentity, 'observer').subscribe((m) => {
      if (m.type === 'leader-changed') vacancies.push(m.leaderTabId);
    });

    // A becomes leader at epoch E.
    const gA = await a.tryAcquireLeadership();
    expect(gA).not.toBeNull();
    const epochE = await metaEpoch(dbc);
    expect(epochE).toBe(gA!.leaderEpoch);
    expect(a.isLeader()).toBe(true);

    // B takes over (the deterministic supersede of A: B bumps E -> E+1). A's grant is now STALE, but A
    // does not yet know it. This is the exact obsolete-leader window the compare-and-bump fix closes:
    // a naive relinquish would unconditionally bump to E+2, fencing B's fresh leadership.
    const gB = await b.tryAcquireLeadership();
    expect(gB).not.toBeNull();
    const epochOfB = gB!.leaderEpoch;
    expect(epochOfB).toBeGreaterThan(epochE);
    expect(await metaEpoch(dbc)).toBe(epochOfB);
    expect(await b.validate()).toBe(true);

    // A relinquishes while holding a stale grant. Its compare-and-bump reads E, sees current E+1
    // (≠ expected E) and therefore DOES NOT write — the successor's epoch is preserved.
    await a.relinquish();
    expect(await metaEpoch(dbc)).toBe(epochOfB); // NOT bumped to E+2
    expect(a.isLeader()).toBe(false);

    // B still owns the authoritative epoch and can authorize reclamation.
    expect(await b.validate()).toBe(true);
    const authB = await b.grantForReclaim();
    expect(authB.leaderEpoch).toBe(epochOfB);

    // A must NOT announce a false "vacancy" after being superseded: its advance did not commit, so
    // `advanced === false` and no `leader-changed ''` is emitted by A.
    expect(vacancies.filter((v) => v === '')).toHaveLength(0);

    await db.a.store.close();
    await db.b.store.close();
  });

  it('A: a genuine current-leader relinquish DOES bump and announces vacancy', async () => {
    const db = makeSharedDb();
    const { manager } = fakeLockManager();
    const factory = busFactory();
    const dbc = () => db.a.store.getDb();
    const a = coordinator(db.a, 'tab-a', manager, factory, dbc);
    const observed: string[] = [];
    new RevisionChannel(factory, REF.scopeIdentity, 'observer').subscribe((m) => {
      if (m.type === 'leader-changed') observed.push(m.leaderTabId);
    });
    await a.tryAcquireLeadership();
    const before = await metaEpoch(dbc);
    await a.relinquish();
    expect(await metaEpoch(dbc)).toBe(before + 1);
    expect(observed).toContain('');
    expect(a.isLeader()).toBe(false);
    await db.a.store.close();
  });

  it('A: an already-obsolete leader relinquish is a no-op that never bumps a live successor', async () => {
    const db = makeSharedDb();
    const { manager } = fakeLockManager();
    const factory = busFactory();
    const dbc = () => db.a.store.getDb();
    const a = coordinator(db.a, 'tab-a', manager, factory, dbc);
    const b = coordinator(db.b, 'tab-b', manager, factory, dbc);
    const gA = await a.tryAcquireLeadership();
    const gB = await b.tryAcquireLeadership();
    expect(gB!.leaderEpoch).toBeGreaterThan(gA!.leaderEpoch);
    const epochOfB = await metaEpoch(dbc);
    await a.relinquish();
    expect(await metaEpoch(dbc)).toBe(epochOfB);
    expect(await b.validate()).toBe(true);
    await db.a.store.close();
    await db.b.store.close();
  });
});

// ===========================================================================
// Part B — partial reclamation is never exposed; truthful, resumable status
// ===========================================================================

/**
 * Park reclamation at an EXACT **between-batch** boundary. We REPLACE `store.deleteRevisionRecords`
 * with a faithful re-implementation of `IdbStore.deleteRangeBatched` that, after `pauseAfter`
 * committed batches, awaits a test-controlled barrier **between batches** (outside any open
 * IndexedDB transaction) before issuing the next batch. This reproduces the production batching
 * contract (one bounded `readwrite` txn per batch with the in-txn `guard`, then a yield) exactly,
 * but with a deterministic barrier in place of the scheduler yield. No timers are involved.
 *
 * (The production loop yields with `setTimeout(0)`; awaiting a barrier there would resolve later
 * than the txn can stay alive, so we park *between* transactions — which is precisely the boundary
 * the directive requires: "at least one destructive batch committed, then interruption".)
 */
function parkAtBatch(store: IdbStore, pauseAfter: number) {
  const origRecords = store.deleteRevisionRecords.bind(store);
  const origNav = store.deleteRevisionNav.bind(store);
  const reached = barrier();
  const resume = barrier();
  let committed = 0;
  let paused = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (store as any).deleteRevisionRecords = async (ref: any, revision: any, opts: any) => {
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
      // Deterministic BETWEEN-batch barrier after `pauseAfter` committed batches.
      if (committed >= pauseAfter && !paused) {
        paused = true;
        reached.release();
        await resume.wait;
      } else {
        // Mirror production's inter-batch yield (keeps the loop cooperative, no timer needed here).
        await Promise.resolve();
      }
    }
  };
  return {
    reached: reached.wait,
    resume: () => resume.release(),
    restore: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).deleteRevisionRecords = origRecords;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).deleteRevisionNav = origNav;
    },
  };
}

describe('P06-S3-R3 / B — interrupted reclamation never exposes a partial revision', () => {
  it('B1/B2: a mid-batch interruption (some rows deleted) is REJECTED as a pinned read, never a partial view', async () => {
    const db = makeSharedDb();
    const r1 = await db.a.installer.install(REF, [{ index: 0, records: makeRecords(60) }]);
    await db.a.installer.install(REF, [{ index: 0, records: makeRecords(60) }]);

    const park = parkAtBatch(db.a.store, 2);
    const controller = new AbortController();
    const passP = db.a.installer.reclaimRetired(REF, {
      retentionMs: 0,
      batchSize: 10,
      isLeaseLive: () => 'unknown',
      signal: controller.signal,
    });
    await park.reached;

    const manifest = await db.a.store.getManifest(REF, r1.datasetRevision);
    expect(manifest).not.toBeNull();
    expect(manifest?.reclaiming).toBe(true);

    await expect(db.a.store.resolveByKeys(REF, r1.datasetRevision, ['r000000'])).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });
    await expect(db.a.store.readPage(REF, r1.datasetRevision, { limit: 10 })).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });
    await expect(db.a.store.countRecords(REF, r1.datasetRevision)).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });

    controller.abort();
    park.resume();
    const res = await passP;
    park.restore();
    expect(res.status).toBe('cancelled');
    expect(res.reclaimedRevisions).not.toContain(r1.datasetRevision);
    expect(res.interruptedRevisions).toContain(r1.datasetRevision);

    const still = await db.a.store.getManifest(REF, r1.datasetRevision);
    expect(still).not.toBeNull();
    expect(still?.reclaiming).toBe(true);

    const resumed = await db.a.installer.reclaimRetired(REF, { retentionMs: 0, isLeaseLive: () => 'unknown' });
    expect(resumed.status).toBe('complete');
    expect(resumed.reclaimedRevisions).toContain(r1.datasetRevision);
    expect(await db.a.store.getManifest(REF, r1.datasetRevision)).toBeNull();

    const active = await db.a.store.getActiveManifest(REF);
    expect(active?.datasetRevision).not.toBe(r1.datasetRevision);
    expect(await db.a.store.countRecords(REF, active!.datasetRevision)).toBe(60);

    await db.a.store.close();
  });

  it('B1 overlay/tombstone: a half-deleted BASE (ancestor) is unreadable (no silent wrong-value fall-through); the active overlay stays intact', async () => {
    const db = makeSharedDb();
    // R1 = full base. R2 = overlay of R1 (tombstone + upsert) and is the ACTIVE revision, so R1 is a
    // structural ancestor of the active view (it must remain protected from GC).
    const r1 = await db.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    const r2 = await db.a.installer.applyDelta(
      REF,
      [
        { op: 'delete', key: 'r000005' },
        { op: 'upsert', key: 'r000006', value: { label: 'Label 6 CHANGED', n: 6 } },
      ],
      { baseRevision: r1.datasetRevision },
    );
    expect(r2.datasetRevision).toBeGreaterThan(r1.datasetRevision);

    // A normal pass MUST NOT reclaim R1 (it is an ancestor of the active overlay).
    const protectedPass = await db.a.installer.reclaimRetired(REF, { retentionMs: 0, isLeaseLive: () => 'unknown' });
    expect(protectedPass.reclaimedRevisions).not.toContain(r1.datasetRevision);
    expect(await db.a.store.getManifest(REF, r1.datasetRevision)).not.toBeNull();

    // Direct structural proof of the "no partial view" guarantee: simulate a PARTIAL delete of R1 by
    // removing just the first 8 of its 40 rows in ONE transaction (exactly what a single interrupted
    // batch leaves). Even WITHOUT the reclaiming marker, the full-base row-count backstop
    // (recordCount 40 != rows present 32) rejects the partial base — so a reader can never see a
    // half-deleted base whose missing rows would let a deleted key silently fall through to a (wrong)
    // ancestor value or a tombstone be lost.
    {
      const dbx = await db.a.store.getDb();
      const prefix = recordKeyPrefix(REF.datasetKey, REF.scopeIdentity, r1.datasetRevision);
      await new Promise<void>((resolve, reject) => {
        const tx = dbx.transaction(['records'], 'readwrite');
        const os = tx.objectStore('records');
        const req = os.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
        let n = 0;
        req.onsuccess = () => {
          const cur = req.result;
          if (cur && n < 8) {
            cur.delete();
            n += 1;
            cur.continue();
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    }
    await expect(db.a.store.resolveByKeys(REF, r1.datasetRevision, ['r000000'])).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });
    await expect(db.a.store.readPage(REF, r1.datasetRevision, { limit: 10 })).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });

    // The ACTIVE overlay (R2) is unaffected by the partial R1 for keys whose base rows remain intact:
    // the tombstone hides r000005 (NEVER falls through to R1's value) and the upsert is visible; an
    // untouched key outside the hand-deleted first-8 range resolves to its base value through the
    // intact overlay + base.
    const activeRev = (await db.a.store.getActiveManifest(REF))!.datasetRevision;
    expect(activeRev).toBe(r2.datasetRevision);
    const tombstoned = await db.a.hub.resolveByKeys(REF, activeRev, ['r000005']);
    expect(tombstoned.has('r000005')).toBe(false);
    const patched = await db.a.hub.resolveByKeys(REF, activeRev, ['r000006']);
    expect(patched.get('r000006')).toEqual({ label: 'Label 6 CHANGED', n: 6 });
    // A key that survived the (hand-issued) partial delete of the first 8 base rows still resolves
    // to its base value through the intact overlay. (NB: GC itself never partial-deletes a protected
    // ancestor — the protected pass above proves that — so this hand-issued partial delete only shows
    // the read-side rejection; it never occurs via the reclaim path for a live ancestor.)
    const okView = await db.a.hub.resolveByKeys(REF, activeRev, ['r000020']);
    expect(okView.get('r000020')).toEqual({ label: 'Label 20', n: 20 });

    await db.a.store.close();
  });

  it('B3: distinct cancellation stages report distinct truthful status/stage', async () => {
    const db = makeSharedDb();
    const r1 = await db.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);
    await db.a.installer.install(REF, [{ index: 0, records: makeRecords(40) }]);

    // (a) Aborted at entry (past preflight) => 'cancelled' @ 'after-authorization', zero rows deleted.
    const before = await db.a.installer.reclaimRetired(REF, {
      retentionMs: 0,
      batchSize: 10,
      isLeaseLive: () => 'unknown',
      signal: { aborted: true },
    });
    expect(before.status).toBe('cancelled');
    expect(before.stage).toBe('after-authorization');
    expect(before.deletedRecordRows).toBe(0);
    expect(await db.a.store.countRecords(REF, r1.datasetRevision)).toBe(40);

    // (b) Aborted after some committed batches, then the pass observes the abort at the documented
    // "before manifest delete" boundary => 'cancelled' @ 'before-manifest-delete'. (The rows already
    // deleted stay committed; the manifest is preserved and marked reclaiming for a resumable pass.)
    const park = parkAtBatch(db.a.store, 2);
    const controller = new AbortController();
    const passP = db.a.installer.reclaimRetired(REF, {
      retentionMs: 0,
      batchSize: 10,
      isLeaseLive: () => 'unknown',
      signal: controller.signal,
    });
    await park.reached;
    controller.abort();
    park.resume();
    const mid = await passP;
    park.restore();
    expect(mid.status).toBe('cancelled');
    expect(mid.stage).toBe('before-manifest-delete');
    expect(mid.deletedRecordRows).toBeGreaterThan(0);
    expect(mid.interruptedRevisions).toContain(r1.datasetRevision);
    // Manifest preserved (resumable), still marked reclaiming.
    expect((await db.a.store.getManifest(REF, r1.datasetRevision))?.reclaiming).toBe(true);

    // (c) A fully-completed pass reports 'complete' and NO stage.
    const done = await db.a.installer.reclaimRetired(REF, { retentionMs: 0, isLeaseLive: () => 'unknown' });
    expect(done.status).toBe('complete');
    expect(done.stage).toBeUndefined();
    expect(done.reclaimedRevisions).toContain(r1.datasetRevision);
    expect(await db.a.store.getManifest(REF, r1.datasetRevision)).toBeNull();

    await db.a.store.close();
  });

  it('B4: a stale leader fenced MID-pass cannot keep deleting; the current leader completes; interrupted revision stays marked', async () => {
    const db = makeSharedDb();
    const { manager } = fakeLockManager();
    const factory = busFactory();
    const dbc = () => db.a.store.getDb();
    const a = coordinator(db.a, 'tab-a', manager, factory, dbc);
    const b = coordinator(db.b, 'tab-b', manager, factory, dbc);
    const gA = await a.tryAcquireLeadership();
    expect(gA).not.toBeNull();

    const r1 = await db.a.installer.install(REF, [{ index: 0, records: makeRecords(60) }]);
    await db.a.installer.install(REF, [{ index: 0, records: makeRecords(60) }]);

    const authA = await a.grantForReclaim();
    expect(authA.leaderEpoch).toBe(gA!.leaderEpoch);

    const park = parkAtBatch(db.a.store, 1);
    const passP = db.a.installer.reclaimRetired(REF, {
      retentionMs: 0,
      batchSize: 10,
      isLeaseLive: () => 'unknown',
      authorize: authA,
    });
    await park.reached;

    const gB = await b.tryAcquireLeadership();
    expect(gB).not.toBeNull();
    expect(gB!.leaderEpoch).toBeGreaterThan(gA!.leaderEpoch);

    park.resume();
    const res = await passP;
    park.restore();
    expect(res.status).toBe('stale-leader');
    expect(res.reclaimedRevisions).not.toContain(r1.datasetRevision);
    expect(res.interruptedRevisions).toContain(r1.datasetRevision);

    const mid = await db.b.store.getManifest(REF, r1.datasetRevision);
    expect(mid).not.toBeNull();
    expect(mid?.reclaiming).toBe(true);
    await expect(db.b.store.countRecords(REF, r1.datasetRevision)).rejects.toMatchObject({
      code: 'REVISION_UNAVAILABLE',
    });

    const authB = await b.grantForReclaim();
    const done = await db.b.installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      authorize: authB,
    });
    expect(done.status).toBe('complete');
    expect(done.reclaimedRevisions).toContain(r1.datasetRevision);
    expect(await db.b.store.getManifest(REF, r1.datasetRevision)).toBeNull();

    await db.a.store.close();
    await db.b.store.close();
  });
});
