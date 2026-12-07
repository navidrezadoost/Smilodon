/**
 * P03 Step 6 — IndexRegistry: lazy build, single-flight, identity/staleness, LRU eviction,
 * query cancellation / generation isolation, and end-to-end via createHubSearch over real
 * (fake-indexeddb) gated storage.
 */
import { describe, it, expect, vi } from 'vitest';
import { IndexRegistry, sameIdentity } from '../src/search/registry';
import { indexeddbRangeEngine } from '../src/search/indexeddb-range';
import { createWorkerScanEngine } from '../src/search/worker-scan';
import { createHubSearch } from '../src/search/runtime';
import { policyFor, FA_POLICY } from '../src/normalize';
import type { EngineRecordReader, IndexIdentity, SearchEngineAdapter } from '../src/search/spi';
import { IdbStore } from '../src/storage/idb-store';
import { SnapshotInstaller } from '../src/storage/installer';
import { AccessGate } from '../src/access/access-gate';
import { ScopedHub } from '../src/access/scoped-hub';
import { RevokedError } from '../src/errors';
import type { DatasetRef, StoredRecord } from '../src/types';

function freshFactory(): IDBFactory {
  return new (globalThis as unknown as { IDBFactory: new () => IDBFactory }).IDBFactory();
}

/** In-memory reader over a key-sorted map. */
function memoryReader(keys: string[]): EngineRecordReader {
  const sorted = [...keys].sort();
  const byKey = new Map(sorted.map((k) => [k, { label: `Label ${k}` }]));
  return {
    async readPage({ limit, afterKey, prefix }) {
      const lower = afterKey !== undefined ? `${afterKey}\u0000` : prefix ?? '';
      const upper = prefix !== undefined ? `${prefix}\uffff` : '\uffff';
      const out: Array<{ optionKey: string; value: unknown }> = [];
      for (const k of sorted) {
        if (k < lower) continue;
        if (k > upper) break;
        if (afterKey !== undefined && k <= afterKey) continue;
        out.push({ optionKey: k, value: byKey.get(k) });
        if (out.length >= limit + 1) break;
      }
      const hasMore = out.length > limit;
      const records = hasMore ? out.slice(0, limit) : out;
      return { records, nextCursor: hasMore ? records[records.length - 1].optionKey : null };
    },
  };
}

function identity(revision = 1, policyId = FA_POLICY.id): IndexIdentity {
  return { ref: { datasetKey: 'd', scopeIdentity: 's' }, revision, policyId };
}

describe('P03 Step 6 — IndexRegistry', () => {
  it('is lazy: no build happens until the first query', async () => {
    const builds = vi.fn();
    const countingEngine: SearchEngineAdapter = {
      kind: 'count',
      capabilities: indexeddbRangeEngine.capabilities,
      async build(ctx) {
        builds();
        return indexeddbRangeEngine.build(ctx);
      },
    };
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['a1', 'a2']), engines: [countingEngine], defaultEngine: 'count' });
    expect(builds).not.toHaveBeenCalled();
    const r = await reg.query(identity(), { query: 'a', limit: 10 });
    expect(builds).toHaveBeenCalledTimes(1);
    expect(r.rows.map((x) => x.optionKey)).toEqual(['a1', 'a2']);
    reg.dispose();
  });

  it('single-flight: concurrent queries for the SAME identity share one build', async () => {
    const builds = vi.fn();
    const slowEngine: SearchEngineAdapter = {
      kind: 'slow',
      capabilities: indexeddbRangeEngine.capabilities,
      async build(ctx) {
        builds();
        await new Promise((res) => setTimeout(res, 30));
        return indexeddbRangeEngine.build(ctx);
      },
    };
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['x1', 'x2', 'x3']), engines: [slowEngine], defaultEngine: 'slow' });
    const [a, b, c] = await Promise.all([
      reg.query(identity(), { query: 'x', limit: 10 }),
      reg.query(identity(), { query: 'x', limit: 10 }),
      reg.query(identity(), { query: 'x', limit: 10 }),
    ]);
    expect(builds).toHaveBeenCalledTimes(1);
    expect(reg.builds.started).toBe(1);
    // Note: because each query bumps the generation, earlier concurrent queries are superseded by
    // the LAST one; only the last should be non-cancelled.
    const live = [a, b, c].filter((r) => !r.cancelled);
    expect(live.length).toBe(1);
    expect(live[0].rows.length).toBe(3);
    reg.dispose();
  });

  it('different revisions and different policy ids are different identities', async () => {
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['k1']) });
    const i1 = identity(1);
    const i2 = identity(2);
    const i3 = identity(1, 'fa@1.alt');
    expect(sameIdentity(i1, i2)).toBe(false);
    expect(sameIdentity(i1, i3)).toBe(false);
    expect(sameIdentity(i1, identity(1))).toBe(true);
    await reg.query(i1, { query: 'k', limit: 5 });
    await reg.query(i2, { query: 'k', limit: 5 });
    // Two distinct indexes built.
    expect(reg.builds.started).toBe(2);
    reg.dispose();
  });

  it('refuses to build when the resolved policy is stale vs the identity policyId', async () => {
    const reg = new IndexRegistry({
      readerFor: () => memoryReader(['k1']),
      policyFor: () => FA_POLICY, // id fa@1
    });
    const stale = identity(1, 'fa@999');
    await expect(reg.query(stale, { query: 'k', limit: 5 })).rejects.toThrow(/stale/);
    reg.dispose();
  });

  it('LRU evicts the least-recently-used index when the budget is exceeded', async () => {
    const disposed: number[] = [];
    const trackingEngine: SearchEngineAdapter = {
      kind: 'track',
      capabilities: indexeddbRangeEngine.capabilities,
      async build(ctx) {
        const idx = await indexeddbRangeEngine.build(ctx);
        const orig = idx.dispose.bind(idx);
        let dis = false;
        idx.dispose = () => { if (!dis) { dis = true; disposed.push(ctx.identity.revision); orig(); } };
        return idx;
      },
    };
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['k1']), engines: [trackingEngine], defaultEngine: 'track', maxIndexes: 2 });
    await reg.query(identity(1), { query: 'k', limit: 5 });
    await reg.query(identity(2), { query: 'k', limit: 5 });
    // Touch rev 1 so rev 2 becomes LRU.
    await reg.query(identity(1), { query: 'k', limit: 5 });
    // Adding rev 3 evicts LRU (rev 2).
    await reg.query(identity(3), { query: 'k', limit: 5 });
    expect(disposed).toContain(2);
    reg.dispose();
  });

  it('an aborted signal yields a cancelled result with no rows', async () => {
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['k1', 'k2']) });
    const controller = new AbortController();
    controller.abort();
    const r = await reg.query(identity(), { query: 'k', limit: 5, signal: controller.signal });
    expect(r.cancelled).toBe(true);
    expect(r.rows).toEqual([]);
    reg.dispose();
  });

  it('a NEWER query supersedes an in-flight older query (generation isolation)', async () => {
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['aaa1', 'zzz1']) });
    // Engine that delays 'aaa' responses so an older aaa query resolves after a newer zzz query.
    const slowEngine: SearchEngineAdapter = {
      kind: 'slow',
      capabilities: indexeddbRangeEngine.capabilities,
      async build(ctx) {
        const idx = await indexeddbRangeEngine.build(ctx);
        return {
          identity: idx.identity,
          capabilities: idx.capabilities,
          async query(q) {
            const page = await idx.query(q);
            if (q.query === 'aaa') await new Promise((r) => setTimeout(r, 40));
            return page;
          },
          dispose: () => idx.dispose(),
        };
      },
    };
    const reg2 = new IndexRegistry({ readerFor: () => memoryReader(['aaa1', 'zzz1']), engines: [slowEngine], defaultEngine: 'slow' });
    const id = identity();
    const aaaP = reg2.query(id, { query: 'aaa', limit: 5 });
    await new Promise((r) => setTimeout(r, 5));
    const zzzP = reg2.query(id, { query: 'zzz', limit: 5 });
    const [aaa, zzz] = await Promise.all([aaaP, zzzP]);
    expect(zzz.cancelled).toBe(false);
    expect(zzz.rows.map((r) => r.optionKey)).toEqual(['zzz1']);
    // The stale aaa (resolved last) must be cancelled, never yielding rows.
    expect(aaa.cancelled).toBe(true);
    expect(aaa.rows).toEqual([]);
    reg.dispose();
    reg2.dispose();
  });

  it('query() tags results with a monotonic generation and the identity', async () => {
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['k1']) });
    const id = identity();
    const r1 = await reg.query(id, { query: 'k', limit: 5 });
    const r2 = await reg.query(id, { query: 'k', limit: 5 });
    expect(r1.generation).toBeGreaterThan(0);
    expect(r2.generation).toBeGreaterThan(r1.generation);
    expect(sameIdentity(r1.identity!, id)).toBe(true);
    reg.dispose();
  });

  it('dispose() makes subsequent queries cancelled', async () => {
    const reg = new IndexRegistry({ readerFor: () => memoryReader(['k1']) });
    reg.dispose();
    const r = await reg.query(identity(), { query: 'k', limit: 5 });
    expect(r.cancelled).toBe(true);
  });
});

describe('P03 Step 6 — createHubSearch end-to-end over gated Storage', () => {
  const REF: DatasetRef = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

  function records(prefix: string, n: number): StoredRecord[] {
    const out: StoredRecord[] = [];
    for (let i = 0; i < n; i++) out.push({ key: `${prefix}${String(i).padStart(3, '0')}`, value: { label: `${prefix} ${i}` } });
    return out;
  }

  async function setup(seed: StoredRecord[]) {
    const store = new IdbStore({ databaseName: `srch-${Date.now()}-${Math.random()}`, schemaVersion: 1, factory: freshFactory() });
    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    const gate = new AccessGate();
    const hub = new ScopedHub(gate, store, installer);
    gate.unlock(REF.scopeIdentity, 1);
    const res = await installer.install(REF, [{ index: 0, records: seed }]);
    return { store, gate, hub, revision: res.datasetRevision };
  }

  it('prefix search over gated storage returns matching keys, paged', async () => {
    const { store, hub, revision } = await setup([...records('cust-', 30), ...records('ord-', 5)]);
    const search = createHubSearch(hub);
    const id = search.identityFor(REF, revision);
    const p1 = await search.registry.query(id, { query: 'cust-', limit: 10 });
    expect(p1.cancelled).toBe(false);
    expect(p1.rows.length).toBe(10);
    expect(p1.rows.every((r) => r.optionKey.startsWith('cust-'))).toBe(true);
    const p2 = await search.registry.query(id, { query: 'cust-', limit: 10, afterKey: p1.nextCursor! });
    expect(p2.rows.length).toBe(10);
    const all = [...p1.rows, ...p2.rows].map((r) => r.optionKey);
    expect(new Set(all).size).toBe(20);
    search.registry.dispose();
    await store.close();
  });

  it('substring search via worker-scan finds mid-label matches the prefix engine cannot', async () => {
    const { store, hub, revision } = await setup([...records('cust-', 30)]);
    const search = createHubSearch(hub, { engines: [createWorkerScanEngine()] });
    const id = search.identityFor(REF, revision);
    // Labels are `cust- NN`; substring 'ust- 2' matches cust- 2, cust- 20..29.
    const sub = await search.registry.query(id, { query: 'ust- 2', match: 'substring', limit: 100, engine: 'worker-scan' });
    expect(sub.rows.length).toBeGreaterThan(0);
    expect(sub.rows.every((r) => /cust-2\d|cust- 2$/.test(r.optionKey) || r.optionKey.includes('2'))).toBe(true);
    search.registry.dispose();
    await store.close();
  });

  it('a revoked gate makes the next query reject (gate enforced before storage)', async () => {
    const { store, hub, revision, gate } = await setup(records('x', 5));
    const search = createHubSearch(hub);
    const id = search.identityFor(REF, revision);
    await search.registry.query(id, { query: 'x', limit: 5 }); // warm
    gate.revoke();
    await expect(search.registry.query(id, { query: 'x', limit: 5 })).rejects.toBeInstanceOf(RevokedError);
    search.registry.dispose();
    await store.close();
  });
});
