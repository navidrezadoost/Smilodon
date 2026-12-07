# @smilodon/data-hub

Optional, **framework-free** persistence, lazy search, streaming transport and access-gate layer for
Smilodon Select (SMILODON-V2).

`@smilodon/data-hub` stores large option datasets in IndexedDB, serves them through a lock-by-default
access gate, and streams new revisions in the background. It has **zero `@smilodon/*` runtime
dependencies** and never imports or modifies Core — Core behavior is unchanged whether or not this
package is present.

- Version: **1.0.0**
- Formats: ESM + CJS + bundled module worker + TypeScript types
- Runtime: browsers with IndexedDB (Node ≥ 18 for tooling / tests via `fake-indexeddb`)

> Stability: the public API is tagged `@stable` (SemVer-guarded) or `@provisional` (public, shape may
> tune in a minor). The authoritative capability inventory, tiers, and **host-responsibility
> boundaries** live in [`SUPPORT.md`](./SUPPORT.md). Read it before shipping.

---

## Install

```sh
npm install @smilodon/data-hub
```

Optional React / vanilla adapters:

```sh
npm install @smilodon/data-hub-react     # React item source + hook
npm install @smilodon/data-hub-vanilla   # framework-free item source
```

---

## Quick start

A dataset is identified by a `DatasetRef` (`{ datasetKey, scopeIdentity }`) and read at a pinned
`revision` (a number). All access flows through **one `AccessGate`** handed to a `ScopedHub`.

```ts
import {
  AccessGate,
  IdbStore,
  SnapshotInstaller,
  ScopedHub,
  CURRENT_SCHEMA_VERSION,
} from '@smilodon/data-hub';

// 1. Storage: one IdbStore per database.
const store = new IdbStore({
  databaseName: 'app-data',
  schemaVersion: CURRENT_SCHEMA_VERSION,
});

// 2. Installer: records the manifest version and applies snapshots/deltas.
const installer = new SnapshotInstaller(store, { schemaVersion: 1 });

// 3. Access gate: locked by default. The HOST supplies scope identity + epoch.
const gate = new AccessGate();

// 4. Scoped hub: the only surface that reads/writes data. Every method is gated.
const hub = new ScopedHub(gate, store, installer);

const ref = { datasetKey: 'customers', scopeIdentity: 'tenant-42' };
```

### Unlock before reading

```ts
// Call after the host has received a fresh authorization from its own backend.
gate.unlock(ref.scopeIdentity, 1 /* monotonic epoch, strictly increasing */);

// Lock (e.g. the UI hides the view) — access denied while locked; epoch retained for replay protection.
gate.lock();

// Revoke on logout / scope change — all access fails closed until re-armed.
gate.revoke();

// Re-arm with a fresh authorization; requires a strictly greater epoch than the last grant.
gate.rearm(ref.scopeIdentity, 2);
```

A locked, revoked, stale-epoch, or cross-scope request throws before any storage is touched
(`AccessDeniedError`, `RevokedError`, `ScopeMismatchError`).

### Install a snapshot

```ts
// Chunks are ordered (index 0..n-1); each chunk is { index, records: { key, value }[] }.
const chunks: SnapshotChunk[] = [
  { index: 0, records: [{ key: 'a', value: { name: 'A' } }] },
  { index: 1, records: [{ key: 'b', value: { name: 'B' } }] },
];

const result = await hub.installSnapshot(ref, chunks); // gated + atomic publish
console.log(result.datasetRevision); // pin reads to this revision
```

If the authorization is revoked, re-armed, or the epoch changes **while the install runs**, the
publish is aborted inside the transaction (the previous revision stays active) — long-running
operations never publish data for a superseded authorization.

### Read pages

```ts
const revision = await hub.getActiveManifest(ref).then((m) => m?.datasetRevision ?? 0);

const page = await hub.readPage(ref, revision, {
  limit: 50,
  afterKey: undefined, // cursor for pagination; pass page.nextCursor
  prefix: 'ac',        // optional normalized prefix filter
});

for (const row of page.records) {
  console.log(row.optionKey, row.value);
}

// Ordered streaming (for large exports / virtualization).
for await (const record of hub.streamOrdered(ref, revision, 500)) {
  // ...
}
```

---

## Search

`createHubSearch` binds a search registry to a gated `ScopedHub`, so every query is gate-enforced
exactly like a direct read. Two built-in engines:

| Engine            | Kind              | Notes                                                    |
| ----------------- | ----------------- | -------------------------------------------------------- |
| `indexeddb-range` | `@stable`         | Default. Ordered IndexedDB range scans; great for prefix.|
| `worker-scan`     | `@stable`         | Runs scans in a module Web Worker (off the main thread). |

```ts
import { createHubSearch } from '@smilodon/data-hub';

const search = createHubSearch(hub); // defaults: fa preset, indexeddb-range engine

const identity = search.identityFor(ref, revision);
const hits = await search.registry.query(identity, { query: 'acme', limit: 20, match: 'prefix' });
```

### Worker-backed substring scan

```ts
import { createHubSearch } from '@smilodon/data-hub';
import { createWorkerScanEngine, createModuleScanWorkerFactory } from '@smilodon/data-hub';

const workerScan = createWorkerScanEngine({
  workerFactory: createModuleScanWorkerFactory(
    new URL('@smilodon/data-hub/worker', import.meta.url), // packaged module worker
  ),
});

const search = createHubSearch(hub, { engines: [workerScan], defaultEngine: 'worker-scan' });
```

The `./worker` export subpath resolves to the packaged `dist/worker.mjs`. In ESM you may also use
`dataHubWorkerUrl()` to get a `URL` for the bundled worker (CJS environments must resolve the
subpath another way). If the worker URL cannot be resolved, fall back to `indexeddb-range`.

---

## Bootstrap (load / reuse / offline)

`bootstrap` decides whether to reuse a cached snapshot, revalidate (ETag/TTL), or download — honoring
the offline policy (`strict-online` | `bounded-offline`) and `maxStalenessMs`.

```ts
import { bootstrap, resolveConfig } from '@smilodon/data-hub';

const config = resolveConfig({ offlinePolicy: 'bounded-offline', maxStalenessMs: 5 * 60_000 });

const { decision, revision } = await bootstrap(
  ref,
  {
    hub,
    config,
    transport,          // optional HostTransport for conditional (ETag) revalidation
    provider,           // optional SnapshotProvider: createDownloader(signal) => StreamDownloader
  },
  { refresh: false },   // refresh:true forces a network check
);
```

`decision.outcome` reports what happened — one of `cache-hit`, `revalidate`, `revalidated`,
`downloaded`, or `refused` — with a human-readable `reason`. The returned `revision` (or `null` when
nothing is servable) is what you should pin subsequent reads to.

---

## Synchronization (revision consistency & recovery)

`SyncCoordinator` compares a local revision with a server side via a pluggable `SyncBackend`, applies
deltas or full snapshots, and manages recovery, cross-tab coordination, leader election, and idle-GC.
Five sync policies are provided; the host wires strategy resolution.

```ts
import { SyncCoordinator, HostTransportBackend } from '@smilodon/data-hub';

const backend = new HostTransportBackend({
  transport,                 // HostTransport: the HOST owns HTTP + auth headers
  definitionVersion: 'v3',
  baseUrl: 'https://api.example.com',
});

const sync = new SyncCoordinator({
  gate,                                    // same gate as the hub
  resolveStrategy: (identity) => strategy,  // host-supplied policy
  // optional: postPublishGc for leader-gated garbage collection
});
```

**Host responsibilities (not implemented by this package):** HTTP transport, credentials, retry at
the network edge, and the authorization decision behind `gate.unlock`. The client gate is **not** a
server-side authorization system. See [`SUPPORT.md`](./SUPPORT.md) §5 for the full boundary list.

---

## React & vanilla adapters

Both adapters expose a `DataHubItemSource` that pins a revision and pages through `ScopedHub` (so
access is enforced on every call). They optionally route prefix/substring search through a `HubSearch`
runtime.

```ts
import { createDataHubItemSource } from '@smilodon/data-hub-vanilla';

const source = createDataHubItemSource({
  hub,
  ref,
  revision,
  pageSize: 50,
  search,              // optional HubSearch; omit for direct gate-enforced reads
  match: 'prefix',
});

const page = await source.first('ac');
const next = await source.more(page.nextCursor!);
source.refresh(newRevision); // re-pin after a sync update
```

React's `@smilodon/data-hub-react` exposes the same `createDataHubItemSource` plus a
`useDataHubSelect` hook that wraps it. Without `search`, behavior is identical to a plain
gate-enforced read loop.

---

## Stability & support

- The public API is tagged `@stable` / `@provisional` in source. See [`SUPPORT.md`](./SUPPORT.md) for
  the full inventory and tier definitions.
- **Testing helpers** (`src/sync/testing.ts`: `MockSyncBackend`, `mockNetworkError`, …) are `@testing`
  and intentionally not re-exported from the main entry; they never enter a production import graph.
- The worker bridge and worker protocol are `@provisional`; wire shapes are stable.
- This package is **optional**: removing it restores the original Select behavior with no data loss
  beyond its own cache database.

## License

MIT © Navid Rezadoost
