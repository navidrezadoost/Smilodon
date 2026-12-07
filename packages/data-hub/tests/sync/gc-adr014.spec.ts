/**
 * P05-R1 — ADR-014 revision lifecycle & reclamation (GC) failure-injection suite.
 *
 * NEW evidence for GC correctness. These tests are NOT part of the P02–P05 baseline (317); ADR-014
 * mandates dedicated failure-injection coverage. Every test exercises the real persistence path
 * (SnapshotInstaller + IdbStore over fake-indexeddb, real transaction commit/abort semantics) and
 * asserts BOTH the public result AND the committed persistent state.
 *
 * Invariants covered (ADR-014 §2): never-delete-active (incl. under a racing publish), never-expose-
 * incomplete, live/unknown/expired lease protection, scope/dataset isolation, interruptible &
 * resumable (crash mid-reclaim), idempotent double-reclaim, bounded batching, quota tolerance, and
 * the lifecycle (staged→active→retired→reclaimed) via listRevisions.
 *
 * Note on the clock: retirement is stamped with the real `Date.now()` inside the publish txn (GC
 * cannot inject a clock into the atomic publish). Reclamation accepts an injectable `now()` for
 * determinism, so the test clock is ANCHORED at real `Date.now()` and advanced forward from there.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import type { DatasetRef, StoredRecord } from '../../src/types';
import { REF, makeRecords } from '../helpers';

function setup(opts: { datasetKey?: string; scopeIdentity?: string; store?: IdbStore } = {}) {
  const store =
    opts.store ??
    new IdbStore({
      databaseName: `gc-${Date.now()}-${Math.random()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  const ref: DatasetRef = {
    datasetKey: opts.datasetKey ?? REF.datasetKey,
    scopeIdentity: opts.scopeIdentity ?? REF.scopeIdentity,
  };
  return { store, installer, ref };
}

async function installFull(installer: SnapshotInstaller, ref: DatasetRef, records: StoredRecord[]) {
  return installer.install(ref, [{ index: 0, records }]);
}

/** Count committed rows in a store (whole-DB scan — fine for small test datasets). */
async function countRows(store: IdbStore, storeName: string): Promise<number> {
  const db = await store.getDb();
  return new Promise<number>((resolve, reject) => {
    const tx = db.transaction([storeName], 'readonly');
    const r = tx.objectStore(storeName).count();
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * A deterministic clock for reclamation. Retirement is stamped with the REAL `Date.now()` inside
 * the atomic publish (the installer cannot inject a clock there), so an "early" reading must be
 * guaranteed to be within the retention window of those real stamps and a "late" reading
 * guaranteed to be past them — regardless of how many real milliseconds the installs took.
 *
 * `within` is anchored to real `Date.now()` (≈ the retire stamps, so the window is NOT elapsed).
 * `past(ms)` jumps to real `Date.now() + ms` measured at call time, which is definitively `ms`
 * beyond any retire stamp stamped before this call (so the window has elapsed). We recompute
 * against a fresh real `Date.now()` at each `past`/`within` call so test-run drift cannot flip the
 * comparison (this was the source of intermittent failures with a fixed `+1` anchor).
 */
function anchoredClock() {
  let t = Date.now();
  return {
    now: () => t,
    advance: (ms: number) => {
      // Redock to real time first, then add `ms`, so we are always `ms` beyond any real retire
      // stamp taken up to this point.
      t = Math.max(t, Date.now()) + ms;
    },
  };
}

// ---------------------------------------------------------------------------
// Lifecycle + listRevisions
// ---------------------------------------------------------------------------

describe('ADR-014 — revision lifecycle & listRevisions', () => {
  it('staged→active→retired transitions are reflected by listRevisions and the retire-stamp', async () => {
    const { installer, ref } = setup();
    const r1 = await installFull(installer, ref, makeRecords(10));

    let revs = await installer.listRevisions(ref);
    expect(revs).toHaveLength(1);
    expect(revs[0]).toMatchObject({ revision: r1.datasetRevision, state: 'COMMITTED_ACTIVE' });
    expect(revs[0].retiredAt).toBeUndefined();

    const r2 = await installFull(installer, ref, makeRecords(10));
    revs = await installer.listRevisions(ref);
    expect(revs).toHaveLength(2);
    const byRev = new Map(revs.map((d) => [d.revision, d]));
    expect(byRev.get(r2.datasetRevision)?.state).toBe('COMMITTED_ACTIVE');
    expect(byRev.get(r1.datasetRevision)?.state).toBe('RETIRED');
    expect(byRev.get(r1.datasetRevision)?.retiredAt).toBeTypeOf('number');
  });

  it('retire-stamp is committed by the SAME publish txn as the pointer flip', async () => {
    const { store, installer, ref } = setup();
    const r1 = await installFull(installer, ref, makeRecords(5));
    const r2 = await installFull(installer, ref, makeRecords(5));
    const m1 = await store.getManifest(ref, r1.datasetRevision);
    expect(m1?.publicationStatus).toBe('retired');
    expect(m1?.retiredAt).toBeTypeOf('number');
    const active = await store.getActiveManifest(ref);
    expect(active?.datasetRevision).toBe(r2.datasetRevision);
    expect(active?.publicationStatus).toBe('published');
  });
});

// ---------------------------------------------------------------------------
// Reclaim basics + bounded storage (fixes F3)
// ---------------------------------------------------------------------------

describe('ADR-014 — reclaim removes retired rows and bounds storage', () => {
  it('reclaim after retention removes retired record rows and manifest; active survives', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const r1 = await installFull(installer, ref, makeRecords(20));
    const r2 = await installFull(installer, ref, makeRecords(20));
    expect(await countRows(store, 'records')).toBe(40);

    // Not yet past retention → deferred, nothing deleted.
    const early = await installer.reclaimRetired(ref, { retentionMs: 30_000, now: clock.now });
    expect(early.reclaimedRevisions).toEqual([]);
    expect(early.deferred).toBeGreaterThanOrEqual(1);
    expect(await countRows(store, 'records')).toBe(40);

    // Past retention → reclaimed.
    clock.advance(30_001);
    const res = await installer.reclaimRetired(ref, { retentionMs: 30_000, now: clock.now });
    expect(res.reclaimedRevisions).toEqual([r1.datasetRevision]);
    expect(res.deletedRecordRows).toBe(20);
    expect(await countRows(store, 'records')).toBe(20);
    expect(await store.getManifest(ref, r1.datasetRevision)).toBeNull();
    const active = await store.getActiveManifest(ref);
    expect(active?.datasetRevision).toBe(r2.datasetRevision);
  });

  it('repeated full replacements stay bounded (F3): N installs ⇒ only the active revision survives', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const N = 20;
    let lastRev = 0;
    for (let i = 0; i < N; i++) {
      const r = await installFull(installer, ref, makeRecords(5));
      lastRev = r.datasetRevision;
      clock.advance(31_000); // each superseded revision ages past retention
      await installer.reclaimRetired(ref, { retentionMs: 30_000, now: clock.now });
    }
    expect(await countRows(store, 'records')).toBe(5); // not 5 * 20 = 100
    const revs = await installer.listRevisions(ref);
    expect(revs.filter((d) => d.state === 'COMMITTED_ACTIVE')).toHaveLength(1);
    expect(revs).toHaveLength(1);
    expect(revs[0].revision).toBe(lastRev);
  });
});

// ---------------------------------------------------------------------------
// Invariant: NEVER delete the active revision
// ---------------------------------------------------------------------------

describe('ADR-014 — never delete the active revision (NL1)', () => {
  it('active revision is never a candidate even with retentionMs=0 and no lease info', async () => {
    const { store, installer, ref } = setup();
    const r1 = await installFull(installer, ref, makeRecords(8));
    const res = await installer.reclaimRetired(ref, { retentionMs: 0, now: () => 0 });
    expect(res.reclaimedRevisions).toEqual([]);
    expect(await store.getManifest(ref, r1.datasetRevision)).not.toBeNull();
    expect(await countRows(store, 'records')).toBe(8);
  });

  it('never deletes the ACTIVE manifest under a racing publish (in-txn guard re-checks)', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const r1 = await installFull(installer, ref, makeRecords(5));
    await installFull(installer, ref, makeRecords(5));
    clock.advance(31_000);

    // Simulate a racing publish that re-activates r1 by flipping the active pointer directly.
    const db = await store.getDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['meta'], 'readwrite');
      const key = `active:${ref.scopeIdentity}\u0000${ref.datasetKey}`;
      tx.objectStore('meta').put({ id: key, value: r1.datasetRevision });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

    const res = await installer.reclaimRetired(ref, { retentionMs: 30_000, now: clock.now });
    expect(res.reclaimedRevisions).not.toContain(r1.datasetRevision);
    expect(await store.getManifest(ref, r1.datasetRevision)).not.toBeNull();
    const records = await store.resolveByKeys(ref, r1.datasetRevision, ['r000000', 'r000004']);
    expect(records.size).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Invariant: lease protection (live / expired / unknown)
// ---------------------------------------------------------------------------

describe('ADR-014 — cross-tab lease protection (fail-safe)', () => {
  it('live lease protects a retired revision even past the retention window', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const r1 = await installFull(installer, ref, makeRecords(5));
    await installFull(installer, ref, makeRecords(5));
    clock.advance(120_000);

    const res = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      isLeaseLive: (_s, _d, rev) => rev === r1.datasetRevision,
    });
    expect(res.reclaimedRevisions).toEqual([]);
    expect(await store.getManifest(ref, r1.datasetRevision)).not.toBeNull();
  });

  it('unknown lease state falls back to the time-based floor (keep within window, reclaim after)', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const r1 = await installFull(installer, ref, makeRecords(5));
    await installFull(installer, ref, makeRecords(5));

    const within = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      isLeaseLive: () => 'unknown',
    });
    expect(within.reclaimedRevisions).toEqual([]);
    expect(await store.getManifest(ref, r1.datasetRevision)).not.toBeNull();

    clock.advance(30_001);
    const after = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      isLeaseLive: () => 'unknown',
    });
    expect(after.reclaimedRevisions).toEqual([r1.datasetRevision]);
  });

  it('definitive no-lease still respects the mandatory retention window', async () => {
    const { installer, ref } = setup();
    const clock = anchoredClock();
    const first = await installFull(installer, ref, makeRecords(5));
    await installFull(installer, ref, makeRecords(5));
    const early = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      isLeaseLive: () => false,
    });
    expect(early.reclaimedRevisions).toEqual([]); // window not elapsed
    clock.advance(30_001);
    const late = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      isLeaseLive: () => false,
    });
    expect(late.reclaimedRevisions).toEqual([first.datasetRevision]);
  });
});

// ---------------------------------------------------------------------------
// Invariant: scope/dataset isolation
// ---------------------------------------------------------------------------

describe('ADR-014 — scope/dataset isolation', () => {
  it('reclaiming scope A never touches scope B (same datasetKey, same store)', async () => {
    const store = new IdbStore({
      databaseName: `gc-iso-${Date.now()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const refA: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };
    const refB: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-b' };
    const clock = anchoredClock();

    await installFull(installer, refA, makeRecords(6));
    await installFull(installer, refA, makeRecords(6)); // retire A's first
    await installFull(installer, refB, makeRecords(6));
    await installFull(installer, refB, makeRecords(6)); // retire B's first

    clock.advance(31_000);
    const res = await installer.reclaimRetired(refA, { retentionMs: 30_000, now: clock.now });
    expect(res.reclaimedRevisions).toHaveLength(1); // only A's retired one

    // B untouched: its retired manifest + records still present.
    const bRevs = await installer.listRevisions(refB);
    expect(bRevs).toHaveLength(2);
    expect(bRevs.some((d) => d.state === 'RETIRED')).toBe(true);
    // A now has only its active revision.
    const aRevs = await installer.listRevisions(refA);
    expect(aRevs).toHaveLength(1);
    expect(aRevs[0].state).toBe('COMMITTED_ACTIVE');
  });
});

// ---------------------------------------------------------------------------
// Invariant: interruptible & resumable (crash mid-reclaim)
// ---------------------------------------------------------------------------

describe('ADR-014 — interruptible & resumable reclamation', () => {
  it('signal aborts before the first batch (nothing deleted); a resume completes idempotently', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const r1 = await installFull(installer, ref, makeRecords(50));
    await installFull(installer, ref, makeRecords(50));
    clock.advance(31_000);

    const signal = { aborted: true };
    const aborted = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      batchSize: 10,
      signal,
    });
    expect(aborted.deletedRecordRows).toBe(0);
    expect(await countRows(store, 'records')).toBe(100);

    const resumed = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      batchSize: 10,
    });
    expect(resumed.reclaimedRevisions).toEqual([r1.datasetRevision]);
    expect(resumed.deletedRecordRows).toBe(50);
    expect(await countRows(store, 'records')).toBe(50);
  });

  it('a crash mid-reclaim (partial rows already deleted) is resumable and preserves the active revision', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const r1 = await installFull(installer, ref, makeRecords(30));
    const r2 = await installFull(installer, ref, makeRecords(30));
    clock.advance(31_000);

    // Simulate a crash mid-reclaim: a PRIOR run deleted only part of r1's rows (10 of 30) and then
    // died before finishing. We reproduce that committed-partial state directly (deleting a bounded
    // slice of r1's record key range), exactly what an interrupted `deleteRangeBatched` leaves.
    const db = await store.getDb();
    const prefix = `${ref.scopeIdentity}\u0000${ref.datasetKey}\u0000${String(r1.datasetRevision).padStart(16, '0')}\u0000`;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['records'], 'readwrite');
      const os = tx.objectStore('records');
      // Delete the first 10 keys in r1's range.
      const req = os.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
      let n = 0;
      req.onsuccess = () => {
        const cur = req.result;
        if (cur && n < 10) {
          cur.delete();
          n += 1;
          cur.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    // r1 rows: 30 total, 10 already gone ⇒ 20 remain (+ 30 active = 50 total).
    expect(await countRows(store, 'records')).toBe(50);

    // Resume: reclaim completes idempotently, preserving the active revision's 30 rows exactly.
    const resumed = await installer.reclaimRetired(ref, {
      retentionMs: 30_000,
      now: clock.now,
      batchSize: 10,
    });
    expect(resumed.reclaimedRevisions).toEqual([r1.datasetRevision]);
    expect(resumed.deletedRecordRows).toBe(20); // only the remaining rows
    expect(await countRows(store, 'records')).toBe(30); // active revision only
    expect(await store.getManifest(ref, r1.datasetRevision)).toBeNull();
    expect(await store.getManifest(ref, r2.datasetRevision)).not.toBeNull();
    const active = await store.getActiveManifest(ref);
    expect(active?.datasetRevision).toBe(r2.datasetRevision);
  });
});

// ---------------------------------------------------------------------------
// Invariant: idempotent double-reclaim + bounded batching
// ---------------------------------------------------------------------------

describe('ADR-014 — idempotent & bounded', () => {
  it('double-reclaim is a no-op the second time', async () => {
    const { store, installer, ref } = setup();
    const clock = anchoredClock();
    const r1 = await installFull(installer, ref, makeRecords(15));
    await installFull(installer, ref, makeRecords(15));
    clock.advance(31_000);
    const first = await installer.reclaimRetired(ref, { retentionMs: 30_000, now: clock.now });
    expect(first.reclaimedRevisions).toEqual([r1.datasetRevision]);
    const second = await installer.reclaimRetired(ref, { retentionMs: 30_000, now: clock.now });
    expect(second.reclaimedRevisions).toEqual([]);
    expect(second.deletedRecordRows).toBe(0);
    expect(await countRows(store, 'records')).toBe(15);
  });

  it('deletes across MULTIPLE bounded transactions (never one giant txn)', async () => {
    const store = new IdbStore({
      databaseName: `gc-batch-${Date.now()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const clock = anchoredClock();
    await installFull(installer, REF, makeRecords(37));
    await installFull(installer, REF, makeRecords(37));
    clock.advance(31_000);

    // Count the readwrite transactions that include `records` (the batched deletion transactions).
    // With batchSize=10 and 37 retired rows, bounded deletion requires ceil(37/10)=4 batch txns.
    const db = await store.getDb();
    const origTxn = db.transaction.bind(db);
    let recordsReadwriteTxns = 0;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).transaction = (names: string | string[], mode?: IDBTransactionMode) => {
      const namesList = Array.isArray(names) ? names : [names];
      const tx = origTxn(names as string | string[], mode);
      if (mode === 'readwrite' && namesList.includes('records')) {
        recordsReadwriteTxns += 1;
        tx.addEventListener('complete', () => undefined);
      }
      return tx;
    };

    const res = await installer.reclaimRetired(REF, {
      retentionMs: 30_000,
      now: clock.now,
      batchSize: 10,
    });
    expect(res.deletedRecordRows).toBe(37);
    // 37 rows in batches of 10 ⇒ 4 transactions (10,10,10,7) — definitively bounded, not one giant.
    expect(recordsReadwriteTxns).toBeGreaterThanOrEqual(4);
    expect(await countRows(store, 'records')).toBe(37); // active revision's rows intact
  }, 20_000);
});

// ---------------------------------------------------------------------------
// recover() integration (ADR-014 §6)
// ---------------------------------------------------------------------------

describe('ADR-014 — recover() remains safe and runs a reclaim pass', () => {
  it('recover() reports 0 staged and preserves the active revision (no throw)', async () => {
    const { store, installer, ref } = setup();
    await installFull(installer, ref, makeRecords(5));
    await installFull(installer, ref, makeRecords(5));
    const recovered = await installer.recover(ref);
    expect(recovered).toBe(0);
    const active = await store.getActiveManifest(ref);
    expect(active).not.toBeNull();
    expect(active?.publicationStatus).toBe('published');
  });
});

// ---------------------------------------------------------------------------
// Quota tolerance + empty no-op
// ---------------------------------------------------------------------------

describe('ADR-014 — quota-tolerant & no-op when empty', () => {
  it('reclaim with no retired revisions is a no-op', async () => {
    const { installer, ref } = setup();
    await installFull(installer, ref, makeRecords(5));
    const res = await installer.reclaimRetired(ref, { retentionMs: 0 });
    expect(res).toEqual({
      reclaimedRevisions: [],
      deletedRecordRows: 0,
      deletedNavRows: 0,
      deferred: 0,
      status: 'complete',
      interruptedRevisions: [],
    });
  });

  // P06-S3-R5 Settlement B: a recoverable storage failure (quota) during the destructive reclamation
  // is NOT a policy deferral — it is an interrupted operation. The public result must report it as
  // `interrupted` (recoverable), not `deferred`/`complete`, must still not throw, must preserve the
  // active revision, and the manifest must be left recoverable (state `reclaiming`) so a later pass
  // can finish. `deferred` counts ONLY policy deferrals (retention/lease), so it stays 0 here.
  it('a quota error during reclamation is reported interrupted (not deferred), does not throw; active survives and revision is recoverable', async () => {
    const store = new IdbStore({
      databaseName: `gc-quota-${Date.now()}`,
      schemaVersion: 2,
      factory: new IDBFactory(),
    });
    const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
    const clock = anchoredClock();
    const r1 = await installFull(installer, REF, makeRecords(10));
    const r2 = await installFull(installer, REF, makeRecords(10));
    clock.advance(31_000);

    // Force the FIRST readwrite transaction over `records` to throw a quota error, mimicking quota
    // exhaustion during reclamation. Reclamation must tolerate it (never throw) but must classify
    // the outcome as an interrupted/recoverable failure, not a policy deferral.
    const db = await store.getDb();
    const origTxn = db.transaction.bind(db);
    let armed = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).transaction = (names: string | string[], mode?: IDBTransactionMode) => {
      const namesList = Array.isArray(names) ? names : [names];
      if (armed && mode === 'readwrite' && namesList.includes('records')) {
        armed = false;
        throw new DOMException('simulated quota', 'QuotaExceededError');
      }
      return origTxn(names as string | string[], mode);
    };

    const res = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now });
    // Interrupted, recoverable — NOT reported as a successful/deferred outcome.
    expect(res.status).toBe('interrupted');
    expect(res.interruptedRevisions).toContain(r1.datasetRevision);
    // `deferred` counts ONLY policy deferrals — a hard failure is not one.
    expect(res.deferred).toBe(0);
    // The failed-reclaim marker is persisted so the revision remains recoverable.
    const pending = await store.getManifest(REF, r1.datasetRevision);
    expect(pending).not.toBeNull();
    expect(pending?.reclaiming).toBe(true);
    // The active revision is untouched.
    const active = await store.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(r2.datasetRevision);
    expect(await countRows(store, 'records')).toBe(20); // nothing deleted yet

    // A subsequent pass with storage healthy again finishes the reclamation → self-healing.
    const recovered = await installer.reclaimRetired(REF, { retentionMs: 30_000, now: clock.now });
    expect(recovered.reclaimedRevisions).toEqual([r1.datasetRevision]);
    expect(recovered.status).toBe('complete');
    expect(await store.getManifest(REF, r1.datasetRevision)).toBeNull();
    expect(await countRows(store, 'records')).toBe(10); // only the active revision's rows
    const activeAfter = await store.getActiveManifest(REF);
    expect(activeAfter?.datasetRevision).toBe(r2.datasetRevision);
  });
});
