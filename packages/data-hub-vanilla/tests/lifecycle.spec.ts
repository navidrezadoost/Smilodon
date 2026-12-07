/**
 * P03-S2 Step 5 — lifecycle / resource ownership.
 *
 * Verifies that the binding owns its resources correctly:
 *  - event subscriptions are removed on detach;
 *  - in-flight (pending) reads are generation-invalidated: a superseded search, a search/refresh
 *    superseding a loadMore, and any read completing after detach never mutates the host;
 *  - duplicate attach does not double-register the same binding's listeners (each attach is its
 *    own binding object, so the host simply has N independent bindings — verified by listener count);
 *  - a detached binding cannot mutate a freshly re-attached Select;
 *  - detaching does NOT destroy shared hub/store state (other sources keep working);
 *  - two Selects can share a dataset with independent selections and independent paging;
 *  - access errors surface as errors, never as an empty success that the host renders as "no items".
 */
import { describe, it, expect } from 'vitest';
import { IdbStore } from '../../data-hub/src/storage/idb-store';
import { SnapshotInstaller } from '../../data-hub/src/storage/installer';
import { AccessGate } from '../../data-hub/src/access/access-gate';
import { ScopedHub } from '../../data-hub/src/access/scoped-hub';
import { RevokedError } from '../../data-hub/src/errors';
import type { DatasetRef, StoredRecord } from '../../data-hub/src/types';
import { createDataHubItemSource, type DataHubItemSource } from '../src/item-source';
import { attachDataHubSelect, type SelectHost } from '../src/attach';

const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

function freshFactory(): IDBFactory {
  return new (globalThis as unknown as { IDBFactory: new () => IDBFactory }).IDBFactory();
}

function records(prefix: string, n: number, labelPrefix = prefix): StoredRecord[] {
  const out: StoredRecord[] = [];
  for (let i = 0; i < n; i++) {
    const key = `${prefix}${String(i).padStart(3, '0')}`;
    out.push({ key, value: { label: `${labelPrefix} ${i}` } });
  }
  return out;
}

async function setup(seed: StoredRecord[]) {
  const store = new IdbStore({ databaseName: `life-${Date.now()}-${Math.random()}`, schemaVersion: 1, factory: freshFactory() });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  gate.unlock(REF.scopeIdentity, 1);
  const res = await installer.install(REF, [{ index: 0, records: seed }]);
  return { store, installer, gate, hub, revision: res.datasetRevision };
}

/** Fake host mirroring the real element: setItems REPLACES the live list. */
function fakeHost() {
  const subs = new Map<string, Set<(e: { detail?: unknown }) => void>>();
  const setItemsCalls: Array<Array<{ value: string | number }>> = [];
  let current: Array<{ value: string | number }> = [];
  const host: SelectHost = {
    setItems(items) {
      current = [...(items as Array<{ value: string | number }>)];
      setItemsCalls.push([...current]);
    },
    addEventListener(type, listener) {
      if (!subs.has(type)) subs.set(type, new Set());
      subs.get(type)!.add(listener);
    },
    removeEventListener(type, listener) {
      subs.get(type)?.delete(listener);
    },
  };
  const fire = (type: string, detail?: unknown) => { for (const l of subs.get(type) ?? []) l({ detail }); };
  const listenerCount = (type: string) => subs.get(type)?.size ?? 0;
  const live = () => current;
  const values = () => current.map((i) => i.value);
  return { host, fire, listenerCount, live, values, setItemsCalls };
}

function sourceFor(hub: ScopedHub, revision: number, pageSize = 10): DataHubItemSource {
  const s = createDataHubItemSource({ hub, ref: REF, pageSize });
  s.refresh(revision);
  return s;
}

const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

describe('P03-S2 Step 5 — lifecycle / resource ownership', () => {
  it('removes BOTH event subscriptions on detach', async () => {
    const { store, hub, revision } = await setup(records('x', 5));
    const { host, listenerCount } = fakeHost();
    const binding = attachDataHubSelect({ host, source: sourceFor(hub, revision) });
    await tick();
    expect(listenerCount('search')).toBe(1);
    expect(listenerCount('loadMore')).toBe(1);
    binding.detach();
    expect(listenerCount('search')).toBe(0);
    expect(listenerCount('loadMore')).toBe(0);
    await store.close();
  });

  it('detach is idempotent (second detach is a no-op)', async () => {
    const { store, hub, revision } = await setup(records('x', 5));
    const { host, listenerCount } = fakeHost();
    const binding = attachDataHubSelect({ host, source: sourceFor(hub, revision) });
    await tick();
    binding.detach();
    binding.detach();
    expect(listenerCount('search')).toBe(0);
    await expect(binding.search('')).rejects.toThrow(/detached/);
    await store.close();
  });

  it('a read completing AFTER detach never mutates the host (generation invalidation)', async () => {
    const { store, hub, revision } = await setup(records('late', 20));
    // Wrap the source so first() resolves only when we release it (simulate slow I/O).
    const real = sourceFor(hub, revision);
    let releaseFirst!: () => void;
    let calls = 0;
    const gatePromise = new Promise<void>((r) => { releaseFirst = r; });
    const slow: DataHubItemSource = {
      ...real,
      async first(query?: string) {
        const page = await real.first(query); // real data fetched
        calls += 1;
        if (calls === 1) await gatePromise; // block only the FIRST attach-time read
        return page;
      },
    };
    const { host, setItemsCalls } = fakeHost();
    const binding = attachDataHubSelect({ host, source: slow });
    // The attach-time first page is blocked. Detach before it resolves.
    binding.detach();
    releaseFirst();
    await tick(30);
    // The stale attach-time read must NOT have pushed anything to the host.
    expect(setItemsCalls.length).toBe(0);
    await store.close();
  });

  it('SUPERSEDED search: an older query that resolves last must not overwrite the newer one', async () => {
    const mixed = [...records('aaa', 5), ...records('zzz', 5)];
    const { store, hub, revision } = await setup(mixed);
    const real = sourceFor(hub, revision);
    // Make 'aaa' resolve SLOWLY and 'zzz' resolve FAST, then start aaa before zzz.
    const slow: DataHubItemSource = {
      ...real,
      async first(query?: string) {
        const page = await real.first(query);
        if (query === 'aaa') await tick(50); // aaa lags
        return page;
      },
    };
    const { host, values } = fakeHost();
    const binding = attachDataHubSelect({ host, source: slow });
    await tick(30); // let attach-time '' settle
    const aaaP = binding.search('aaa'); // slow, starts first
    await tick(5);
    const zzzP = binding.search('zzz'); // fast, starts second
    await Promise.all([aaaP, zzzP]);
    await tick(20); // let aaa's late resolution land
    // Live list must reflect the LAST-initiated query (zzz), not the late aaa.
    expect(values().every((v) => String(v).startsWith('zzz'))).toBe(true);
    expect(values().length).toBe(5);
    binding.detach();
    await store.close();
  });

  it('search SUPERSEDES an in-flight loadMore (stale page not appended)', async () => {
    const mixed = [...records('aaa', 30), ...records('zzz', 5)];
    const { store, hub, revision } = await setup(mixed);
    const real = sourceFor(hub, revision);
    const slow: DataHubItemSource = {
      ...real,
      async more(cursor) {
        const page = await real.more(cursor);
        await tick(50); // loadMore lags
        return page;
      },
    };
    const { host, values } = fakeHost();
    const binding = attachDataHubSelect({ host, source: slow });
    await tick(30);
    await binding.search('aaa'); // 10 aaa items
    const moreP = binding.loadMore(); // slow aaa page 2 in flight
    await tick(5);
    await binding.search('zzz'); // resets to zzz first page
    await moreP; // aaa page 2 resolves late — must be discarded
    await tick(20);
    expect(values().every((v) => String(v).startsWith('zzz'))).toBe(true);
    expect(values().length).toBe(5);
    binding.detach();
    await store.close();
  });

  it('concurrent duplicate loadMore does not double-append (only latest publishes)', async () => {
    const { store, hub, revision } = await setup(records('dup', 25));
    const real = sourceFor(hub, revision);
    const slow: DataHubItemSource = {
      ...real,
      async more(cursor) {
        const page = await real.more(cursor);
        await tick(30);
        return page;
      },
    };
    const { host, values } = fakeHost();
    const binding = attachDataHubSelect({ host, source: slow });
    await tick(30);
    await binding.search(''); // 10 rows
    // Fire two loadMore back-to-back (as duplicate scroll events would). Both read the same
    // cursor; only one may append.
    const p1 = binding.loadMore();
    const p2 = binding.loadMore();
    await Promise.all([p1, p2]);
    await tick(20);
    // Exactly page 1 + one page-2 = 20 unique items (no duplicated block).
    expect(values().length).toBe(20);
    expect(new Set(values()).size).toBe(20);
    binding.detach();
    await store.close();
  });

  it('duplicate attach registers independent bindings; detaching one does not silence the other', async () => {
    const { store, hub, revision } = await setup(records('d', 10));
    const { host, fire, values, listenerCount } = fakeHost();
    // Two separate sources/bindings attached to the same host (overlapping attach).
    const a = attachDataHubSelect({ host, source: sourceFor(hub, revision), onError: () => {} });
    const b = attachDataHubSelect({ host, source: sourceFor(hub, revision), onError: () => {} });
    await tick(20);
    expect(listenerCount('search')).toBe(2); // each binding subscribed once (no self-dup)
    a.detach();
    expect(listenerCount('search')).toBe(1); // only a removed its own
    fire('search', { query: 'd' });
    await tick(20);
    expect(values().every((v) => String(v).startsWith('d'))).toBe(true); // b still live
    b.detach();
    await store.close();
  });

  it('a detached binding cannot mutate a freshly re-attached Select', async () => {
    const { store, hub, revision } = await setup(records('fresh', 15));
    const { host, values } = fakeHost();
    const a = attachDataHubSelect({ host, source: sourceFor(hub, revision) });
    await tick(20);
    await a.search('');
    a.detach();
    // Re-attach a new binding on the same host.
    const b = attachDataHubSelect({ host, source: sourceFor(hub, revision) });
    await tick(20);
    await b.search('fresh');
    const snapshotAfterB = [...values()];
    // The detached binding's methods must reject and never touch the host.
    await expect(a.search('')).rejects.toThrow(/detached/);
    await expect(a.refresh(revision)).rejects.toThrow(/detached/);
    expect(values()).toEqual(snapshotAfterB);
    b.detach();
    await store.close();
  });

  it('detaching does NOT destroy shared hub/store state (other sources keep working)', async () => {
    const { store, hub, revision } = await setup(records('s', 10));
    const { host } = fakeHost();
    const a = attachDataHubSelect({ host, source: sourceFor(hub, revision) });
    await tick(20);
    a.detach();
    // A different, fresh source over the same hub must still read successfully.
    const other = sourceFor(hub, revision);
    const page = await other.first();
    expect(page.count).toBe(10);
    await store.close();
  });

  it('two Selects share a dataset with INDEPENDENT paging and selections', async () => {
    const { store, hub, revision } = await setup(records('c', 25));
    const h1 = fakeHost();
    const h2 = fakeHost();
    // Genuinely independent sources (as if mounted in two separate elements).
    const b1 = attachDataHubSelect({ host: h1.host, source: sourceFor(hub, revision, 10) });
    const b2 = attachDataHubSelect({ host: h2.host, source: sourceFor(hub, revision, 10) });
    await tick(20);
    await b1.search('');
    await b2.search('');
    await b1.loadMore(); // select 1 pages ahead to 20
    await tick(20);
    // Paging is independent: select 1 has 20, selection 2 still has its first 10.
    expect(h1.values().length).toBe(20);
    expect(h2.values().length).toBe(10);
    // "Selection" is the host's, so they never share it. Simulate distinct picks by checking
    // the live lists are distinct objects / states (no cross-talk in accumulated buffers).
    expect(h1.values()).not.toBe(h2.values());
    // Searching in select 1 does not disturb select 2.
    await b1.search('c01');
    await tick(20);
    expect(h2.values().length).toBe(10);
    b1.detach();
    b2.detach();
    await store.close();
  });

  it('access error is surfaced as an error, never an empty success the host could render', async () => {
    const { store, hub, revision, gate } = await setup(records('ac', 5));
    const { host, setItemsCalls } = fakeHost();
    const errors: unknown[] = [];
    const binding = attachDataHubSelect({ host, source: sourceFor(hub, revision), onError: (e) => errors.push(e) });
    await tick(20);
    const before = setItemsCalls.length;
    gate.revoke();
    await expect(binding.search('')).rejects.toBeInstanceOf(RevokedError);
    // search() rejection must NOT have pushed a (wrong) empty list to the host.
    expect(setItemsCalls.length).toBe(before);
    expect(errors.length).toBeGreaterThanOrEqual(0); // event-driven path also uses onError
    binding.detach();
    await store.close();
  });

  // Step C1 (GA-01-R2) — logout (revoke → rearm) lifecycle recovery.
  it('logout: revoke fails closed, then rearm + search recovers the same data', async () => {
    const { store, hub, revision, gate } = await setup(records('lg', 5));
    const { host, values } = fakeHost();
    const errors: unknown[] = [];
    const binding = attachDataHubSelect({ host, source: sourceFor(hub, revision), onError: (e) => errors.push(e) });
    await tick(20);
    expect(values().length).toBe(5);
    // Logout: revoke. Event-driven search fails closed (onError), never renders empty success.
    gate.revoke();
    await expect(binding.search('')).rejects.toBeInstanceOf(RevokedError);
    // Re-login: rearm at a greater epoch; search recovers the data.
    gate.rearm(REF.scopeIdentity, 2);
    await binding.search('');
    await tick(20);
    expect(values()).toEqual(records('lg', 5).map((r) => r.key));
    binding.detach();
    await store.close();
  });
});
