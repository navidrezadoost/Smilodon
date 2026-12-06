/**
 * P05-W05 — Revision consistency for Search / Navigation / Query integration.
 *
 * Proves the P05 invariant "no active query silently combines records/nav/search from incompatible
 * revisions", and that a new revision INVALIDATES stale Search/NavigationIndexes WITHOUT an eager
 * rebuild (fresh indexes/projections are built lazily on the next demand).
 *
 * Uses REAL components: SnapshotInstaller (fake-indexeddb), ScopedHub/AccessGate, IndexRegistry,
 * DataHubSparseProvider. A revision is advanced via the atomic `applyDelta` path (same mechanism a
 * sync commits through), so the tests exercise the true transition.
 */
import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IdbStore } from '../../src/storage/idb-store';
import { SnapshotInstaller } from '../../src/storage/installer';
import { AccessGate } from '../../src/access/access-gate';
import { ScopedHub } from '../../src/access/scoped-hub';
import { createHubSearch } from '../../src/search/runtime';
import { DataHubSparseProvider } from '../../src/sparse/data-hub-sparse-provider';
import { StaleSnapshotError } from '../../src/sparse/spi';
import {
  RevisionTracker,
  RevisionChangedSignal,
  IncompatibleRevisionError,
  assertRevisionMatches,
  assertConsistentRevisions,
} from '../../src/sync/revision-consistency';
import type { StoredRecord } from '../../src/types';
import { REF, makeRecords } from '../helpers';

function setup() {
  const store = new IdbStore({
    databaseName: `rev-${Date.now()}-${Math.random()}`,
    schemaVersion: 1,
    factory: new IDBFactory(),
  });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  gate.unlock(REF.scopeIdentity, 1);
  const hub = new ScopedHub(gate, store, installer);
  return { store, installer, gate, hub };
}

async function seed(installer: SnapshotInstaller, records: StoredRecord[]) {
  return installer.install(REF, [{ index: 0, records }]);
}

async function advance(installer: SnapshotInstaller, baseRevision: number) {
  return installer.applyDelta(
    REF,
    [
      { op: 'upsert', key: 'r000000', value: { label: 'changed' } },
      { op: 'delete', key: 'r000001' },
    ],
    { baseRevision },
  );
}

// ---------------------------------------------------------------------------
// Pure revision-consistency guards
// ---------------------------------------------------------------------------

describe('P05-W05 — revision guards (typed, fail-closed)', () => {
  it('assertRevisionMatches accepts equal revisions and rejects a mismatch', () => {
    expect(() => assertRevisionMatches('query', 3, 3)).not.toThrow();
    expect(() => assertRevisionMatches('search', 3, 4)).toThrow(IncompatibleRevisionError);
    expect(() => assertRevisionMatches('navigation', null, 4)).toThrow(IncompatibleRevisionError);
  });

  it('assertConsistentRevisions rejects mixing a query rev with a search rev from an older revision', () => {
    expect(() =>
      assertConsistentRevisions([
        { kind: 'query', revision: 3 },
        { kind: 'search', revision: 2 },
        { kind: 'navigation', revision: 3 },
      ]),
    ).toThrow(/inconsistent revisions across query\/search/);
    expect(() =>
      assertConsistentRevisions([
        { kind: 'query', revision: 3 },
        { kind: 'search', revision: 3 },
        { kind: 'navigation', revision: 3 },
      ]),
    ).not.toThrow();
  });

  it('RevisionTracker: reports advancement, staleness, and fires onChange only on advance', () => {
    const events: number[] = [];
    const tracker = new RevisionTracker({ onChange: (_ref, obs) => events.push(obs.active) });
    expect(tracker.current(REF)).toBeNull();
    expect(tracker.observe(REF, 1).advanced).toBe(true);
    expect(tracker.observe(REF, 1).advanced).toBe(false);
    expect(tracker.observe(REF, 2).advanced).toBe(true);
    expect(events).toEqual([1, 2]);
    expect(tracker.isStale(REF, 1)).toBe(true);
    expect(tracker.isStale(REF, 2)).toBe(false);
    expect(tracker.stats.advanced).toBe(2);
    expect(tracker.stats.held).toBe(1);
  });

  it('RevisionChangedSignal notifies subscribers once per advance and supports unsubscribe', () => {
    const sig = new RevisionChangedSignal();
    const seen: number[] = [];
    const unsub = sig.subscribe((_r, obs) => seen.push(obs.active));
    sig.observe(REF, 1);
    sig.observe(REF, 1);
    sig.observe(REF, 2);
    expect(seen).toEqual([1, 2]);
    unsub();
    sig.observe(REF, 3);
    expect(seen).toEqual([1, 2]);
  });
});

// ---------------------------------------------------------------------------
// Query integration — advancing revision invalidates an open query snapshot
// ---------------------------------------------------------------------------

describe('P05-W05 — query snapshot invalidation on revision advance', () => {
  it('an open query snapshot rejects reads after the active revision advances (no silent mixing)', async () => {
    const { store, installer, hub } = setup();
    const res = await seed(installer, makeRecords(5));
    const provider = new DataHubSparseProvider({ hub, ref: REF });
    const snap = await provider.openQuery();
    expect(snap.revision).toBe(res.datasetRevision);

    const before = await provider.getRows(snap.id, { offset: 0, limit: 3 });
    expect(before.rows.length).toBe(3);

    await advance(installer, res.datasetRevision);

    await expect(provider.getRows(snap.id, { offset: 0, limit: 3 })).rejects.toBeInstanceOf(
      StaleSnapshotError,
    );

    const snap2 = await provider.openQuery();
    expect(snap2.revision).toBe(res.datasetRevision + 1);
    await store.close();
  });

  it('a nav projection pinned to the old revision is never served once the active revision advances', async () => {
    const { store, installer, hub } = setup();
    const res = await seed(installer, makeRecords(6));
    const provider = new DataHubSparseProvider({ hub, ref: REF });
    const snap1 = await provider.openQuery();
    expect(await provider.navigationIndex(snap1.id).firstSelectable()).not.toBeNull();

    await advance(installer, res.datasetRevision);

    const snap2 = await provider.openQuery();
    const proj2 = (await provider.dataHubNavigationIndex(snap2.id)).projection();
    expect(proj2.revision).toBe(res.datasetRevision + 1);
    const stale = provider.navigationIndex(snap1.id);
    await expect(stale.lastSelectable()).rejects.toBeInstanceOf(StaleSnapshotError);
    await store.close();
  });
});

// ---------------------------------------------------------------------------
// Search integration — new revision invalidates the old index WITHOUT eager rebuild
// ---------------------------------------------------------------------------

describe('P05-W05 — search index invalidation without eager rebuild', () => {
  it('advancing the revision does not rebuild the old index; a fresh identity builds lazily', async () => {
    const { store, installer, hub } = setup();
    const res = await seed(installer, makeRecords(8));
    const search = createHubSearch(hub);

    const id1 = search.identityFor(REF, res.datasetRevision);
    const q1 = await search.registry.query(id1, { query: 'r', limit: 100 });
    expect(q1.cancelled).toBe(false);
    expect(search.registry.builds.started).toBe(1);

    await advance(installer, res.datasetRevision);

    // No eager rebuild occurred: still exactly one build.
    expect(search.registry.builds.started).toBe(1);

    const tracker = new RevisionTracker();
    tracker.observe(REF, res.datasetRevision);
    tracker.observe(REF, res.datasetRevision + 1);
    expect(tracker.isStale(REF, id1.revision)).toBe(true);

    const id2 = search.identityFor(REF, res.datasetRevision + 1);
    const q2 = await search.registry.query(id2, { query: 'r', limit: 100 });
    expect(q2.cancelled).toBe(false);
    expect(search.registry.builds.started).toBe(2);
    const keys2 = q2.rows.map((r) => r.optionKey);
    expect(keys2).toContain('r000000');
    expect(keys2).not.toContain('r000001');

    search.registry.dispose();
    await store.close();
  });

  it('mixing a search result from the old revision with the new query window fails closed', async () => {
    const { store, installer, hub } = setup();
    const res = await seed(installer, makeRecords(4));
    const search = createHubSearch(hub);
    const provider = new DataHubSparseProvider({ hub, ref: REF });

    const id1 = search.identityFor(REF, res.datasetRevision);
    const oldRows = await search.registry.query(id1, { query: 'r', limit: 100 });

    await advance(installer, res.datasetRevision);
    const snap2 = await provider.openQuery();

    expect(oldRows.identity!.revision).toBe(res.datasetRevision);
    expect(() =>
      assertConsistentRevisions([
        { kind: 'query', revision: snap2.revision },
        { kind: 'search', revision: oldRows.identity!.revision },
      ]),
    ).toThrow(IncompatibleRevisionError);

    search.registry.dispose();
    await store.close();
  });
});
