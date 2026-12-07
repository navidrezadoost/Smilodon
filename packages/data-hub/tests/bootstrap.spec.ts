/**
 * P02-W07 — Bootstrap & cache reuse.
 *
 * Proves, with real IndexedDB semantics (fake-indexeddb) and hand-rolled transport counters:
 *  - manifest-first boot: a fresh, stateless tab reuses the persisted cache with NO network
 *    call and NO snapshot re-download (no repeat full download, no index build);
 *  - first boot (no cache) acquires exactly once and publishes;
 *  - strict-online never serves cache blindly; 304 avoids the full download;
 *  - bounded-offline serves within maxStalenessMs and refuses (never silent-stale) beyond;
 *  - an acquisition failure keeps the last good revision intact;
 *  - bootstrap is gated (locked/revoked/cross-scope denied before any storage/network work).
 */

import { describe, it, expect } from 'vitest';
import {
  bootstrap,
  decideReuse,
  getCachedManifest,
  manifestProbeUrl,
  type SnapshotProvider,
} from '../src/bootstrap';
import { AccessGate } from '../src/access/access-gate';
import { ScopedHub } from '../src/access/scoped-hub';
import { SnapshotInstaller } from '../src/storage/installer';
import { IdbStore } from '../src/storage/idb-store';
import { StreamDownloader } from '../src/transport/stream-downloader';
import type { ChunkSource, HostTransport, TransportResponse } from '../src/transport/transport';
import { AccessDeniedError, PublicationAbortedError } from '../src/errors';
import type { DataHubConfig } from '../src/config';
import type { DatasetRef, SnapshotChunk } from '../src/types';
import { makeStore, makeRecords, toChunks, REF } from './helpers';

const SCOPE = REF.scopeIdentity;
const CFG = (over: Partial<DataHubConfig> = {}) =>
  ({ offlinePolicy: 'bounded-offline', maxStalenessMs: 60_000, ...over }) as Pick<
    DataHubConfig,
    'offlinePolicy' | 'maxStalenessMs'
  >;

function hubOn(store: ReturnType<typeof makeStore>['store'], gate = new AccessGate()) {
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  return { gate, installer, hub: new ScopedHub(gate, store, installer) };
}

function chunkSource(chunks: SnapshotChunk[], counter?: { next: number }): ChunkSource {
  let i = 0;
  return {
    async next() {
      if (counter) counter.next += 1;
      return i < chunks.length ? chunks[i++] : null;
    },
  };
}

/** A provider whose downloader counts creation + per-chunk pulls, so we can assert "no repeat". */
function countingProvider(
  chunks: SnapshotChunk[],
  counts: { created: number; chunks: number },
): SnapshotProvider {
  const counter = { next: 0 };
  return {
    createDownloader(signal) {
      void signal;
      counts.created += 1;
      // A ChunkSource that records every pull directly (source of truth for "chunks pulled").
      let idx = 0;
      const src: ChunkSource = {
        async next() {
          counter.next += 1;
          return idx < chunks.length ? chunks[idx++] : null;
        },
      };
      const dl = new StreamDownloader(src, {
        maxQueuedChunks: 4,
        maxInFlightBytes: 1 << 20,
        sizeOf: () => 1,
      });
      const orig = dl.download.bind(dl);
      dl.download = (s?: AbortSignal) => {
        const it = orig(s);
        // Attribute the final pull count to this provider once consumed.
        const gen = it[Symbol.asyncIterator]();
        return (async function* () {
          for (;;) {
            const r = await gen.next();
            if (r.done) break;
            yield r.value;
          }
          counts.chunks = counter.next;
        })();
      };
      return dl;
    },
  };
}

const transportSpy = (resp: TransportResponse) => {
  const calls: unknown[] = [];
  const transport: HostTransport = {
    async request(req) {
      calls.push(req);
      return resp;
    },
  };
  return { transport, calls };
};

describe('W07 — decideReuse policy table', () => {
  it('bounded-offline: fresh cache is a hit; stale cache is refused (no silent stale)', () => {
    expect(decideReuse(10_000, CFG()).outcome).toBe('cache-hit');
    expect(decideReuse(90_000, CFG()).outcome).toBe('refused');
    expect(decideReuse(Number.POSITIVE_INFINITY, CFG()).outcome).toBe('downloaded');
  });

  it('strict-online: never serves cache blindly; uses 304 path when a validator exists', () => {
    const cfg = CFG({ offlinePolicy: 'strict-online' });
    expect(decideReuse(0, cfg).outcome).toBe('downloaded');
    expect(decideReuse(0, cfg, { hasValidator: true }).outcome).toBe('revalidate');
    expect(decideReuse(0, cfg, { hasValidator: true }).cacheServable).toBe(false);
  });

  it('explicit refresh revalidates a cached entry', () => {
    expect(decideReuse(10_000, CFG(), { refresh: true }).outcome).toBe('revalidate');
  });
});

describe('W07 — manifest-first bootstrap', () => {
  it('first boot (no cache) acquires exactly once and publishes', async () => {
    const { store } = makeStore();
    const { gate, hub } = hubOn(store);
    gate.unlock(SCOPE, 1);
    const counts = { created: 0, chunks: 0 };
    const chunks = toChunks(makeRecords(300), 100); // 3 chunks

    const res = await bootstrap(
      REF,
      {
        hub,
        config: CFG(),
        provider: countingProvider(chunks, counts),
        now: () => 1_000_000,
      },
    );

    expect(res.decision.outcome).toBe('downloaded');
    expect(counts.created).toBe(1);
    // 3 chunks delivered + 1 terminating null pull (end-of-stream sentinel).
    expect(counts.chunks).toBe(4);
    expect(res.manifest?.integrityMetadata.chunkCount).toBe(3);
    expect(res.manifest?.integrityMetadata.recordCount).toBe(300);
    expect(res.revision).toBe(res.install?.datasetRevision);
    await store.close();
  });

  it('a fresh tab opening the SAME persisted DB reuses cache with NO provider or transport work', async () => {
    // Shared factory = shared durable IDB across "tabs".
    const { factory } = makeStore();
    const name = 'boot-shared-tab-db';

    // Tab 1: install + publish.
    const tab1Store = new IdbStore({ databaseName: name, schemaVersion: 1, factory });
    const tab1 = hubOn(tab1Store);
    tab1.gate.unlock(SCOPE, 1);
    const chunks = toChunks(makeRecords(200), 100);
    const counts1 = { created: 0, chunks: 0 };
    await bootstrap(REF, {
      hub: tab1.hub,
      config: CFG(),
      provider: countingProvider(chunks, counts1),
      now: () => 5_000,
    });
    expect(counts1.created).toBe(1);

    // Tab 2: brand-new store/hub objects against the SAME db; no provider supplied at all.
    const tab2Store = new IdbStore({ databaseName: name, schemaVersion: 1, factory });
    const tab2 = hubOn(tab2Store);
    tab2.gate.unlock(SCOPE, 1);
    const res = await bootstrap(REF, { hub: tab2.hub, config: CFG(), now: () => 10_000 });

    expect(res.decision.outcome).toBe('cache-hit');
    expect(res.manifest?.integrityMetadata.recordCount).toBe(200);
    // No manifest re-download happened; nothing installed in tab 2.
    expect(res.install).toBeUndefined();
    expect(await tab2.hub.getActiveManifest(REF)).not.toBeNull();
    await tab1Store.close();
    await tab2Store.close();
  });

  it('strict-online with a 304 validator avoids the full download (validator = the ETag)', async () => {
    const { store } = makeStore();
    const { gate, installer, hub } = hubOn(store);
    gate.unlock(SCOPE, 1);
    // A real acquisition that carries the server-assigned ETag onto the published base.
    const ETAG = '"srv-etag-1"';
    await installer.install(REF, toChunks(makeRecords(150), 50), { etag: ETAG });
    const baseMeta = (await hub.getActiveManifest(REF))!.integrityMetadata;

    const spy = transportSpy({ ok: false, status: 304 });
    let providerCreated = 0;
    const res = await bootstrap(REF, {
      hub,
      config: CFG({ offlinePolicy: 'strict-online' }),
      transport: spy.transport,
      provider: {
        createDownloader() {
          providerCreated += 1;
          return new StreamDownloader(chunkSource([]), { maxQueuedChunks: 1, maxInFlightBytes: 1 });
        },
      },
      now: () => 2_000,
    });

    expect(res.decision.outcome).toBe('revalidated');
    expect(providerCreated).toBe(0); // 304 → no download
    expect(spy.calls.length).toBe(1);
    const call = spy.calls[0] as { url: string; headers?: Record<string, string> };
    expect(call.url).toBe(manifestProbeUrl(REF));
    // The conditional header MUST be the authoritative ETag — never the integrity aggregate digest.
    expect(call.headers?.['If-None-Match']).toBe(ETAG);
    expect(call.headers?.['If-None-Match']).not.toBe(baseMeta.aggregateDigest);
    await store.close();
  });

  it('a base with NO server ETag is not trusted via its digest: revalidation falls through to acquire', async () => {
    const { store } = makeStore();
    const { gate, installer, hub } = hubOn(store);
    gate.unlock(SCOPE, 1);
    // Installed WITHOUT an etag: only an integrity digest exists (must not be used as a validator).
    await installer.install(REF, toChunks(makeRecords(60), 30));
    const baseMeta = (await hub.getActiveManifest(REF))!.integrityMetadata;
    expect(baseMeta.aggregateDigest).toBeTruthy();

    const spy = transportSpy({ ok: false, status: 304 }); // would-be wrong 304 if a digest were sent
    let providerCreated = 0;
    const res = await bootstrap(REF, {
      hub,
      config: CFG({ offlinePolicy: 'strict-online' }),
      transport: spy.transport,
      provider: {
        createDownloader() {
          providerCreated += 1;
          return new StreamDownloader(
            chunkSource(toChunks(makeRecords(61), 30)),
            { maxQueuedChunks: 2, maxInFlightBytes: 1 << 20 },
          );
        },
      },
      now: () => 2_000,
    });

    // No authoritative validator → no conditional request; we acquire instead of risking a bogus 304.
    expect(spy.calls.length).toBe(0);
    expect(providerCreated).toBe(1);
    expect(res.decision.outcome).toBe('downloaded');
    await store.close();
  });

  it('a DELTA revision never sends a conditional request (its digest is a change-set digest)', async () => {
    const { store } = makeStore();
    const { gate, installer, hub } = hubOn(store);
    gate.unlock(SCOPE, 1);
    const base = await installer.install(REF, toChunks(makeRecords(20), 20));
    // Apply a delta → active revision is now an overlay (origin set, digest = delta change-set).
    await installer.applyDelta(REF, [{ op: 'upsert', key: 'r000000', value: { v: 'x' } }], {
      baseRevision: base.datasetRevision,
    });
    const active = (await hub.getActiveManifest(REF))!;
    expect(active.origin).toBeDefined();

    const spy = transportSpy({ ok: false, status: 304 });
    let providerCreated = 0;
    const res = await bootstrap(REF, {
      hub,
      config: CFG({ offlinePolicy: 'strict-online' }),
      transport: spy.transport,
      provider: {
        createDownloader() {
          providerCreated += 1;
          return new StreamDownloader(
            chunkSource(toChunks(makeRecords(25), 25)),
            { maxQueuedChunks: 2, maxInFlightBytes: 1 << 20 },
          );
        },
      },
      now: () => 2_000,
    });

    expect(spy.calls.length).toBe(0); // no If-None-Match with a delta digest
    expect(providerCreated).toBe(1);
    expect(res.decision.outcome).toBe('downloaded');
    await store.close();
  });

  it('bounded-offline serves within maxStalenessMs and refuses beyond it', async () => {
    const { store } = makeStore();
    const { gate, hub } = hubOn(store);
    gate.unlock(SCOPE, 1);
    // Install first (manifest.createdAt is real wall-clock).
    await bootstrap(REF, {
      hub,
      config: CFG({ maxStalenessMs: 10_000 }),
      provider: countingProvider(toChunks(makeRecords(100), 100), { created: 0, chunks: 0 }),
    });
    const created = (await hub.getActiveManifest(REF))!.createdAt;

    // Within window → cache-hit (10 s window, 5 s elapsed).
    const within = await bootstrap(REF, {
      hub,
      config: CFG({ maxStalenessMs: 10_000 }),
      now: () => created + 5_000,
    });
    expect(within.decision.outcome).toBe('cache-hit');

    // Beyond window → refused, and NOTHING is served (no silent stale), no provider invoked.
    const beyond = await bootstrap(REF, {
      hub,
      config: CFG({ maxStalenessMs: 10_000 }),
      now: () => created + 60_000,
    });
    expect(beyond.decision.outcome).toBe('refused');
    expect(beyond.manifest).toBeNull();
    expect(beyond.revision).toBeNull();
    await store.close();
  });

  it('an acquisition failure keeps the last good revision intact', async () => {
    const { store } = makeStore();
    const { gate, hub } = hubOn(store);
    gate.unlock(SCOPE, 1);
    const good = await bootstrap(REF, {
      hub,
      config: CFG(),
      provider: countingProvider(toChunks(makeRecords(80), 40), { created: 0, chunks: 0 }),
      now: () => 1_000,
    });
    const goodRev = good.revision;
    expect(goodRev).toBeTruthy();

    // Forced refresh whose acquisition fails mid-stream.
    const chunks = toChunks(makeRecords(120), 40);
    const failingSrc: ChunkSource = {
      async next() {
        throw new Error('network dropped');
      },
    };
    await expect(
      bootstrap(
        REF,
        {
          hub,
          config: CFG(),
          provider: {
            createDownloader: () =>
              new StreamDownloader(failingSrc, { maxQueuedChunks: 1, maxInFlightBytes: 1024 }),
          },
          now: () => 2_000,
        },
        { refresh: true },
      ),
    ).rejects.toBeInstanceOf(PublicationAbortedError);

    // Last good revision still active and readable.
    const active = await hub.getActiveManifest(REF);
    expect(active?.datasetRevision).toBe(goodRev);
    expect(await hub.countRecords(REF, goodRev as number)).toBe(80);
    void chunks;
    await store.close();
  });

  it('bootstrap is gated: locked/revoked/cross-scope are denied before any work', async () => {
    const { store } = makeStore();
    const { gate, hub } = hubOn(store);

    // Locked by default.
    await expect(
      bootstrap(REF, { hub, config: CFG(), now: () => 0 }),
    ).rejects.toBeInstanceOf(AccessDeniedError);

    // Cross-scope after unlocking tenant-a.
    gate.unlock(SCOPE, 1);
    const cross: DatasetRef = { datasetKey: REF.datasetKey, scopeIdentity: 'tenant-x' };
    await expect(bootstrap(cross, { hub, config: CFG(), now: () => 0 })).rejects.toBeTruthy();

    // Revoked fails closed.
    gate.revoke();
    await expect(bootstrap(REF, { hub, config: CFG(), now: () => 0 })).rejects.toBeTruthy();
    await store.close();
  });

  it('getCachedManifest reports null before any publish and an age after', async () => {
    const { store } = makeStore();
    const { gate, hub } = hubOn(store);
    gate.unlock(SCOPE, 1);
    expect(await getCachedManifest({ hub, now: () => 1 }, REF)).toBeNull();

    const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
    await installer.install(REF, toChunks(makeRecords(5), 5));
    const cached = await getCachedManifest({ hub, now: () => Date.now() + 50 }, REF);
    expect(cached).not.toBeNull();
    expect(cached!.ageMs).toBeGreaterThanOrEqual(50);
    await store.close();
  });
});
