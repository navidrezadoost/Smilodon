/**
 * P06-S3-LC-03 — Cancellation at the mutation-TRANSACTION entry boundary.
 *
 * R5 made cancellation truthful (a cancelled pass never reports `complete`) and checks `signal` at
 * several caller-level points — but every destructive helper awaits `getDb()` *before* opening its
 * `readwrite` transaction. A disposal observed *during* that await could still open a fresh
 * marker / final-manifest mutation transaction. LC-03 closes that window with
 * `getDbAfterAbortCheck`, which re-checks the signal **after** the `getDb()` await and **before**
 * opening the new `readwrite` transaction, without disturbing an already-started batch transaction's
 * completion semantics.
 *
 * Deterministic interleaving: `store.getDb()` is called ONLY by these two helpers'
 * `getDbAfterAbortCheck` (batch deletes use `store.open()` directly). We park the Nth `getDb()`
 * await, flip the signal to aborted, then release — so the abort is observed exactly inside the
 * helper's getDb boundary. We assert a fresh `[meta, manifests]` readwrite transaction is NOT
 * opened after that point, and the pass reports the correct non-`complete` cancellation stage.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import type { DatasetRef } from '../../src/types';
import { makeRecords } from '../helpers';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

function makeStore() {
  const store = new IdbStore({
    databaseName: `p06-lc03-${Date.now()}-${Math.random()}`,
    schemaVersion: 2,
    factory: new IDBFactory(),
  });
  return store;
}

function gate(): { wait: Promise<void>; open: () => void } {
  let open!: () => void;
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
}

/**
 * Wrap `store.getDb()` so that the `target`th call (1-based) returns a proxy whose every
 * `transaction(stores, mode)` is recorded, AND — for that target call — parks before resolving so
 * the test can flip the abort signal at the exact getDb boundary. `metaManifestWrites` counts
 * `readwrite` transactions that span `[meta, manifests]` (the marker / final-manifest mutations).
 */
function instrumentGetDb(store: IdbStore, target: number) {
  const orig = store.getDb.bind(store);
  let calls = 0;
  const park = gate();
  const reached = gate();
  let armedCall = false;
  let metaManifestWrites = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (store as any).getDb = async () => {
    calls += 1;
    const db = await orig();
    const isTarget = calls === target;
    if (isTarget) armedCall = true;
    const proxy = new Proxy(db, {
      get(t, prop, recv) {
        if (prop === 'transaction') {
          return (stores: string | string[], mode?: IDBTransactionMode, ...rest: unknown[]) => {
            const list = Array.isArray(stores) ? stores : [stores];
            if (
              mode === 'readwrite' &&
              list.includes('meta') &&
              list.includes('manifests') &&
              armedCall
            ) {
              metaManifestWrites += 1;
            }
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            return (t.transaction as any)(stores, mode, ...rest);
          };
        }
        const v = Reflect.get(t, prop, recv);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
    if (isTarget) {
      reached.open();
      await park.wait; // park INSIDE the helper's getDb await, before it opens its txn
    }
    return proxy as IDBDatabase;
  };
  return {
    reached: reached.wait,
    release: () => park.open(),
    writes: () => metaManifestWrites,
    restore: () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (store as any).getDb = orig;
    },
  };
}

/** Install two full revisions so the first is retired (reclaimable) and the second is active. */
async function seedTwoRevisions(store: IdbStore): Promise<SnapshotInstaller> {
  const installer = new SnapshotInstaller(store, { schemaVersion: 2 });
  await installer.install(REF, [{ index: 0, records: makeRecords(30) }]);
  // Advance wall-clock a touch so retiredAt (Date.now()) is clearly before `now()`.
  await new Promise<void>((r) => setTimeout(r, 5));
  await installer.install(REF, [{ index: 0, records: makeRecords(30) }]);
  return installer;
}

describe('P06-S3-LC-03 — cancellation at the mutation-transaction entry boundary', () => {
  it('LC-03-A: disposal observed at the marker-txn getDb boundary opens NO marker transaction (before-mutation)', async () => {
    const store = makeStore();
    const installer = await seedTwoRevisions(store);

    const controller = new AbortController();
    // store.getDb() call #1 belongs to markReclaiming (the marker transaction).
    const spy = instrumentGetDb(store, 1);

    const pass = installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      signal: controller.signal,
      now: () => Date.now() + 60_000, // past retention for the retired revision
    });

    await spy.reached; // parked inside markReclaiming's getDb await, before its txn opens
    controller.abort();
    spy.release();

    const result = await pass;
    expect(result.status).toBe('cancelled');
    expect(result.stage).toBe('before-mutation');
    // The marker transaction was NEVER opened after cancellation was observed.
    expect(spy.writes()).toBe(0);
    // The retired revision keeps its manifest and was NOT marked reclaiming.
    const listed = await installer.listRevisions(REF);
    const retired = listed.filter((r) => r.state === 'RETIRED');
    expect(retired.length).toBe(1);
    expect(retired[0].reclaiming).toBeFalsy();
    expect(result.interruptedRevisions).toHaveLength(0);

    spy.restore();
    await store.close();
  });

  it('LC-03-B: disposal observed at the final-manifest getDb boundary opens NO manifest-delete transaction (before-manifest-delete)', async () => {
    const store = makeStore();
    const installer = await seedTwoRevisions(store);

    const controller = new AbortController();
    // store.getDb() call #2 belongs to deleteRetiredManifest (after records+nav batches, which use
    // store.open() directly and do not call getDb()).
    const spy = instrumentGetDb(store, 2);

    const pass = installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      signal: controller.signal,
      now: () => Date.now() + 60_000,
    });

    await spy.reached; // parked inside deleteRetiredManifest's getDb await, before its txn opens
    controller.abort();
    spy.release();

    const result = await pass;
    expect(result.status).toBe('cancelled');
    expect(result.stage).toBe('before-manifest-delete');
    // The final-manifest-delete transaction was NEVER opened after cancellation was observed.
    expect(spy.writes()).toBe(0);
    // The revision was marked reclaiming and its rows deleted (committed), but the manifest is
    // preserved (recoverable) and flagged reclaiming — never exposed as a complete reclaimed view.
    const listed = await installer.listRevisions(REF);
    const retired = listed.filter((r) => r.state === 'RETIRED');
    expect(retired.length).toBe(1);
    expect(retired[0].reclaiming).toBe(true);
    expect(result.interruptedRevisions.length).toBe(1);
    expect(result.reclaimedRevisions).toHaveLength(0);

    spy.restore();
    await store.close();
  });

  it('LC-03-C (control): with no cancellation, the same pass completes normally and reclaims the retired revision', async () => {
    const store = makeStore();
    const installer = await seedTwoRevisions(store);

    // No getDb parking; the pass runs to completion (nothing aborts).
    const result = await installer.reclaimRetired(REF, {
      retentionMs: 0,
      isLeaseLive: () => 'unknown',
      now: () => Date.now() + 60_000,
    });
    expect(result.status).toBe('complete');
    expect(result.reclaimedRevisions.length).toBe(1);
    const listed = await installer.listRevisions(REF);
    expect(listed.filter((r) => r.state === 'RETIRED')).toHaveLength(0);
    // Active revision untouched.
    expect(listed.filter((r) => r.state === 'COMMITTED_ACTIVE')).toHaveLength(1);

    await store.close();
  });
});
