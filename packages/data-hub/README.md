# @smilodon/data-hub

Optional, **framework-free** persistence, lazy search, streaming transport, sparse viewport and
access-gate layer for Smilodon Select (SMILODON-V2).

`@smilodon/data-hub` stores large option datasets in IndexedDB, serves them through a
**locked-by-default access gate**, streams new revisions in the background, and can drive a
**windowed (virtualized)** viewport. It has **zero `@smilodon/*` runtime dependencies** and never
imports or modifies Core — Core behavior is unchanged whether or not this package is present.

- Version: **1.0.0** (GA)
- Formats: ESM (`dist/index.mjs`) + CJS (`dist/index.cjs`) + bundled module worker (`dist/worker.mjs`) + TypeScript types
- Runtime: browsers with IndexedDB (Node ≥ 18 for tooling/tests via `fake-indexeddb`)
- Adapters: `@smilodon/data-hub-react` (`1.0.0`), `@smilodon/data-hub-vanilla` (`1.0.0`)

> **This README is the single authoritative manual.** The capability inventory, stability tiers and
> **host-responsibility boundaries** live in [`SUPPORT.md`](./SUPPORT.md)
> ([source](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub/SUPPORT.md)) — read
> it before shipping. The release record is
> [`docs/releases/DATA-HUB-1.0.0-GA-RELEASE.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/DATA-HUB-1.0.0-GA-RELEASE.md).

---

## Contents

1. [What it is](#1-what-it-is)
2. [Install](#2-install)
3. [Minimum versions](#3-minimum-versions)
4. [The three integration modes](#4-the-three-integration-modes)
5. [Architecture at a glance](#5-architecture-at-a-glance)
6. [Quick start](#6-quick-start)
7. [The access gate](#7-the-access-gate)
8. [Installing a snapshot](#8-installing-a-snapshot)
9. [Reading pages](#9-reading-pages)
10. [Search](#10-search)
11. [Sparse viewport provider](#11-sparse-viewport-provider)
12. [Worker URL strategies](#12-worker-url-strategies)
13. [Bootstrap (load / reuse / offline)](#13-bootstrap-load--reuse--offline)
14. [Synchronization](#14-synchronization)
15. [Security & authorization fencing](#15-security--authorization-fencing)
16. [React & vanilla adapters](#16-react--vanilla-adapters)
17. [Framework status](#17-framework-status)
18. [Lifecycle: logout, scope switch, StrictMode](#18-lifecycle-logout-scope-switch-strictmode)
19. [Storage schema vs. manifest schema](#19-storage-schema-vs-manifest-schema)
20. [Multi-tenant example](#20-multi-tenant-example)
21. [Testing helpers](#21-testing-helpers)
22. [Packaged-consumer verification](#22-packaged-consumer-verification)
23. [Stability tiers & support](#23-stability-tiers--support)
24. [Known limitations](#24-known-limitations)
25. [Troubleshooting](#25-troubleshooting)
26. [Browser & accessibility qualification](#26-browser--accessibility-qualification)
27. [License](#27-license)

---

## 1. What it is

Data Hub is an **opt-in** data layer between your application and Smilodon `Select`. You give it a
published snapshot of records; it persists them in IndexedDB under a monotonic revision, locks reads
behind an access gate, and serves paged reads, prefix search, off-thread scanning, and windowed
virtualization. Removing the package restores the original Select behavior with no data loss beyond
its own cache database.

- **Framework-free core.** One gated surface (`ScopedHub`) for all reads/writes/publication.
- **Revision-pinned.** Every read names the revision it was computed against; stale reads reject.
- **Gate-first.** Locked/revoked/cross-scope requests throw **before** touching storage.
- **Off-thread friendly.** A bundled module worker (`./worker`) does scans and nav builds without a
  main-thread Long Task.

## 2. Install

```sh
npm install @smilodon/data-hub
```

Optional adapters (published to npm):

```sh
npm install @smilodon/data-hub-react     # React item source + useDataHubSelect hook
npm install @smilodon/data-hub-vanilla   # framework-free item source + attachDataHubSelect
```

## 3. Minimum versions

| You want… | Requires |
| --- | --- |
| `@smilodon/data-hub` core (paged/search/transport/sync) | `@smilodon/data-hub@^1.0.0` |
| React binding (`useDataHubSelect`) | `@smilodon/data-hub-react@^1.0.0` + `@smilodon/react@^1.16.0` + `react>=16.8.0` |
| Vanilla binding (`attachDataHubSelect`) | `@smilodon/data-hub-vanilla@^1.0.0` + `@smilodon/vanilla@^1.13.0` |
| **Sparse viewport** (windowed virtualization) | the above **plus** `@smilodon/core` with the additive **`./sparse`** subpath — see §11 |

> **Core `./sparse` caveat.** The `@smilodon/core/sparse` (and types-only `@smilodon/core/data-provider`)
> subpaths exist in the repository source and ship in a Core build that includes P04-S1. No published
> `@smilodon/core` release on npm (through `1.24.1`) exports `./sparse` yet. Consumers using a
> monorepo build or a future Core release can use the sparse viewport; a published-app consumer on
> Core `1.24.1` uses Modes A/B (paged) only.

## 4. The three integration modes

Full detail, lifecycle guarantees and framework matrix: [`docs/architecture/DATA-HUB-CONSUMER-MODES.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/DATA-HUB-CONSUMER-MODES.md).

| Mode | How | Packages |
| --- | --- | --- |
| **A — Standalone** | App pages the gated hub itself and passes the accumulated array to Select (`items` / `setItems`). | `@smilodon/data-hub` + your Select package. **No adapter.** |
| **B — Legacy paged adapter** | `useDataHubSelect` / `attachDataHubSelect` drive Select's legacy `onSearch`/`onLoadMore` and re-emit the accumulated list. | `@smilodon/data-hub` + a data-hub adapter. |
| **C — True sparse viewport** | Inject `DataHubSparseProvider` as the Core `ViewportDataSource`; the viewport asks for **windows**, not pages. | `@smilodon/data-hub` + `@smilodon/core` (with `./sparse`). |

The sparse provider is **never** touched by the paged path; the paged adapters do not use the sparse
provider. Pick the one that matches how your Select obtains data.

## 5. Architecture at a glance

```
                 your app / Select
                        │
        ┌───────────────┼────────────────┬───────────────────────┐
        │ (Mode A)      │ (Mode B)        │ (Mode C)               │
        │ direct reads  │ data-hub-react /│ DataHubSparseProvider  │
        │               │ data-hub-vanilla│  → Core SparseViewport │
        ▼               ▼                 ▼                        │
   ┌──────────────────────────────────────────────┐               │
   │ ScopedHub  (the ONLY data surface)            │◀──────────────┘
   │   every method calls AccessGate.assertAccess  │
   └───────┬───────────────────┬──────────────────┘
           │                   │
     SnapshotInstaller      IdbStore (IndexedDB)
     (atomic publish)       records · revisions · nav · manifests
```

- **`AccessGate`** — locked by default; supplies scope identity + monotonic epoch.
- **`IdbStore`** — object stores: records, revision metadata, nav projections, manifests.
- **`SnapshotInstaller`** — installs snapshots/deltas and publishes atomically.
- **`ScopedHub`** — gate-enforced facade over all of the above.
- **`DataHubSparseProvider`** — implements the Core `ViewportDataSource` (structurally; zero `@smilodon/*` runtime edge).

## 6. Quick start

A dataset is identified by a `DatasetRef` (`{ datasetKey, scopeIdentity }`) and read at a pinned
`revision` (a number). All access flows through **one `AccessGate`** handed to a `ScopedHub`.

```ts
import {
  AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION,
} from '@smilodon/data-hub';

const store = new IdbStore({ databaseName: 'app-data', schemaVersion: CURRENT_SCHEMA_VERSION });
const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
const gate = new AccessGate();                       // locked by default
const hub = new ScopedHub(gate, store, installer);

const ref = { datasetKey: 'customers', scopeIdentity: 'tenant-42' };

// 1) Unlock after your backend authorizes; epoch must strictly increase.
gate.unlock(ref.scopeIdentity, 1);

// 2) Publish a snapshot (atomic, gated).
const chunks = [
  { index: 0, records: [{ key: 'a', value: { name: 'A' } }] },
  { index: 1, records: [{ key: 'b', value: { name: 'B' } }] },
];
const { datasetRevision } = await hub.installSnapshot(ref, chunks);

// 3) Read pages pinned to that revision.
const page = await hub.readPage(ref, datasetRevision, { limit: 50, prefix: 'a' });
console.log(page.records, page.nextCursor);
```

## 7. The access gate

The gate is **locked by default**. The host supplies scope identity and a **monotonic epoch**.

```ts
gate.unlock(ref.scopeIdentity, 1); // after backend authorization
gate.lock();                       // e.g. hide the view; epoch retained for replay protection
gate.revoke();                     // logout / scope change — all access fails closed
gate.rearm(ref.scopeIdentity, 2);  // re-arm; requires a strictly greater epoch
```

A locked, revoked, stale-epoch, or cross-scope request throws **before any storage is touched**:

- `AccessDeniedError` — gate locked (or missing scope).
- `RevokedError` — gate revoked until re-armed.
- `ScopeMismatchError` — `ref.scopeIdentity` ≠ the unlocked scope.

> The gate is a **client-side** control. It is **not** a server-side authorization system — it
> enforces "the app has not dropped its authorization yet". Real authorization happens on your
> backend. See [`SUPPORT.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub/SUPPORT.md) §5.

## 8. Installing a snapshot

`SnapshotInstaller` accepts ordered chunks (`{ index, records: { key, value }[] }`) and publishes a
new revision **atomically**. If the authorization is revoked/re-armed/epoch-changed **while the
install runs**, the publish is aborted inside the transaction and the previous revision stays active
(see §15). Deltas are applied as overlays over a base revision.

```ts
const result = await hub.installSnapshot(ref, chunks);
console.log(result.datasetRevision); // pin subsequent reads here
```

## 9. Reading pages

```ts
const revision = (await hub.getActiveManifest(ref))?.datasetRevision ?? 0;

const page = await hub.readPage(ref, revision, {
  limit: 50,
  afterKey: undefined, // cursor; pass page.nextCursor for the next page
  prefix: 'ac',        // optional normalized prefix filter
});
for (const row of page.records) console.log(row.optionKey, row.value);

// Ordered streaming for large exports / custom virtualization.
for await (const record of hub.streamOrdered(ref, revision, 500)) { /* ... */ }
```

Pages are **cursor-disjoint** and complete: concatenating page results yields the full ordered set
with no duplicates. This is what the legacy adapters rely on (§16).

## 10. Search

`createHubSearch` binds a registry to a gated `ScopedHub`, so every query is gate-enforced exactly
like a direct read.

| Engine | Tier | Notes |
| --- | --- | --- |
| `indexeddb-range` | `@stable` | Default. Ordered IndexedDB range scans; ideal for prefix. |
| `worker-scan` | `@stable` | Runs scans in the module worker (off the main thread). |

```ts
import { createHubSearch } from '@smilodon/data-hub';

const search = createHubSearch(hub); // fa preset, indexeddb-range default
const identity = search.identityFor(ref, revision);
const hits = await search.registry.query(identity, { query: 'acme', limit: 20, match: 'prefix' });
```

Worker-backed substring scan:

```ts
import { createHubSearch, createWorkerScanEngine, createModuleScanWorkerFactory } from '@smilodon/data-hub';

const workerScan = createWorkerScanEngine({
  workerFactory: createModuleScanWorkerFactory(
    new URL('@smilodon/data-hub/worker', import.meta.url), // packaged module worker
  ),
});
const search = createHubSearch(hub, { engines: [workerScan], defaultEngine: 'worker-scan' });
```

## 11. Sparse viewport provider

`DataHubSparseProvider` implements the Core `ViewportDataSource` contract (structurally mirrored in
`src/sparse/spi.ts`, so Data Hub keeps **zero** `@smilodon/*` runtime dependency). The Core
`SparseViewportController` / `SparseNavigator` consume it and ask for **windows**; the provider
answers from a compact navigation projection built **once** per `(revision, fingerprint)` (off-thread
when a worker factory is supplied). Deep ordinals resolve in O(1)/O(log n) without paging through
preceding records.

```ts
import { DataHubSparseProvider } from '@smilodon/data-hub';
import { SparseViewportController, FixedHeightGeometry } from '@smilodon/core/sparse';

const provider = new DataHubSparseProvider({ hub, ref /*, config, buildPolicy, navWorkerFactory */ });
const controller = new SparseViewportController({
  dataSource: provider,
  geometry: new FixedHeightGeometry(32),
  overscan: 4,
  estimatedRowHeight: 32,
  viewportHeight: () => 320,
});

const snap = await provider.openQuery();               // pins the ACTIVE revision
controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
await controller.seekToRow(250_000);                   // answered from the projection
```

- **Consistency:** `openQuery` pins the active revision. If the active revision advances, reads against
  the old snapshot reject with `StaleSnapshotError` — re-`openQuery` to observe new data. An explicit
  `revision` that is not the active one is rejected (no time travel).
- **Requirement:** `@smilodon/core` with the additive `./sparse` subpath (see §3 caveat).
- Tier: `@provisional` — the constructor/options are stable; the mirrored structural surface tracks
  the evolving Core contract (see [`SUPPORT.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub/SUPPORT.md) §2.7).

## 12. Worker URL strategies

The module worker ships as `dist/worker.mjs` behind the `./worker` export subpath. Obtain its URL one
of three ways:

1. **Bundler (recommended, Vite/Webpack/Next):**

   ```ts
   new URL('@smilodon/data-hub/worker', import.meta.url)
   ```

   The bundler emits the worker asset and rewrites the URL. Verified with Vite (Rollup) and Webpack 5.

2. **Static / ESM host:** use the helper, which returns a `URL` beside the packaged worker.

   ```ts
   import { dataHubWorkerUrl } from '@smilodon/data-hub';
   const url = dataHubWorkerUrl(); // URL to …/dist/worker.mjs, or null when import.meta.url is unavailable
   ```

3. **CJS / no `import.meta`:** `dataHubWorkerUrl()` returns `null`; resolve the `./worker` subpath via
   your build system instead. `require('@smilodon/data-hub')` works for the main entry; the worker is
   ESM.

> **Webpack 5 note:** Webpack warns that `import.meta` is accessed directly and rewrites it; the
> worker is still bundled as an asset/module. If worker URL resolution is critical under Webpack,
> prefer the explicit `new URL('@smilodon/data-hub/worker', import.meta.url)` form and verify the
> emitted asset URL at runtime. See `docs/releases/DATA-HUB-1.0.0-ARTIFACTS/README.md`.

The worker is **CSP-safe** (loaded by URL; no `eval` / `new Function` / `new Blob`). If the URL cannot
be resolved, fall back to the main-thread `indexeddb-range` engine.

## 13. Bootstrap (load / reuse / offline)

`bootstrap` decides whether to reuse a cached snapshot, revalidate (ETag/TTL), or download — honoring
the offline policy (`strict-online` | `bounded-offline`) and `maxStalenessMs`.

```ts
import { bootstrap, resolveConfig } from '@smilodon/data-hub';

const config = resolveConfig({ offlinePolicy: 'bounded-offline', maxStalenessMs: 5 * 60_000 });
const { decision, revision } = await bootstrap(ref, {
  hub, config,
  transport,   // optional HostTransport for conditional (ETag) revalidation
  provider,    // optional SnapshotProvider: createDownloader(signal) => StreamDownloader
}, { refresh: false });
```

`decision.outcome` is one of `cache-hit`, `revalidate`, `revalidated`, `downloaded`, `refused`, with a
human-readable `reason`. `revision` (or `null`) is what you pin subsequent reads to.

## 14. Synchronization

`SyncCoordinator` compares a local revision with the server (pluggable `SyncBackend`), applies deltas or
full snapshots, and manages recovery, cross-tab coordination, leader election, and idle-GC.

```ts
import { SyncCoordinator, HostTransportBackend } from '@smilodon/data-hub';

const backend = new HostTransportBackend({
  transport,                 // HostTransport: the HOST owns HTTP + auth headers
  definitionVersion: 'v3',
  baseUrl: 'https://api.example.com',
});
const sync = new SyncCoordinator({
  gate,                                     // same gate as the hub
  resolveStrategy: (identity) => strategy,  // host-supplied policy
  // optional: postPublishGc for leader-gated garbage collection
});
```

- **Leader-gated GC.** Post-publish reclaim runs only under a leadership epoch; a former leader is
  fenced after a takeover.
- **Host responsibilities:** HTTP transport, credentials, network retry, and the authorization
  decision behind `gate.unlock`. See [`SUPPORT.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub/SUPPORT.md) §5.

## 15. Security & authorization fencing

- **Capture-at-start, re-check-at-commit (SEC-01).** Long-running publish/destructive operations
  capture the authorization they began under and **re-validate it inside the atomic transaction** at
  the durable-commit boundary. If the grant was replaced/revoked mid-run, the commit aborts and the
  active revision is unchanged (the operation is reported `access-obsolete`).
- **Gate-before-storage.** Every `ScopedHub` method asserts access first; a failure never reaches
  storage.
- **No empty-success masking.** A denied read rejects with a typed error; adapters surface it via
  `onError` and never render it as "no items".
- **Not server authorization.** The client gate is a UI/session drop-detector, not an authorization
  service.

## 16. React & vanilla adapters

Both adapters expose a `DataHubItemSource` that pins a revision and pages through `ScopedHub` (access
enforced on every call). They target Select's **legacy** data protocol (`onSearch`/`onLoadMore`) and
re-emit the full **accumulated** list (replacement model — Core performs no implicit append/dedup).

```ts
import { createDataHubItemSource } from '@smilodon/data-hub-vanilla';

const source = createDataHubItemSource({
  hub, ref, pageSize: 50,
  search,           // optional HubSearch; omit for direct gate-enforced reads
  match: 'prefix',
});
source.refresh(activeRevision);          // pin the revision you page over (defaults to 0)
const page = await source.first('ac');
if (page.nextCursor !== null) await source.more(page.nextCursor);
```

```tsx
// React
import { useDataHubSelect } from '@smilodon/data-hub-react';
const { items, onSearch, onLoadMore } = useDataHubSelect({ hub, ref, revision });
return <Select items={items} searchable onSearch={onSearch} onLoadMore={onLoadMore} />;
```

**Callback protocol:** data-hub adapters use the **legacy** protocol. The **acknowledged** protocol
(`config.dataLoading.protocol: 'acknowledged'`, `completeDataRequest`, requestId/queryGeneration
identity) is a Core/Select feature and is **not** a data-hub feature; mixing them is unsupported.

## 17. Framework status

| Framework | Mode A (standalone) | Mode B (paged adapter) | Mode C (sparse) |
| --- | --- | --- | --- |
| Vanilla | ✓ | ✓ `data-hub-vanilla` | ✓ inject provider |
| React | ✓ | ✓ `data-hub-react` | ✓ inject provider |
| Vue / Svelte / Solid / Angular | ✓ | not shipped — use Mode A | ✓ inject provider (framework-free) |
| React Native | out of scope | — | — |

Only React and Vanilla have first-class adapter packages; the hub and sparse provider are
framework-agnostic, so other frameworks use Modes A/C directly. React Native is **out of scope** for
the 1.0.0 GA (IndexedDB-backed; no RN-qualified storage backend). See
[`DATA-HUB-CONSUMER-MODES.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/DATA-HUB-CONSUMER-MODES.md).

## 18. Lifecycle: logout, scope switch, StrictMode

- **Logout (revoke → rearm).** `gate.revoke()` fails every read closed (`RevokedError`). After logout
  the gate cannot be unlocked until `gate.rearm(scope, greaterEpoch)`. After re-arm, reads recover; a
  snapshot whose pinned revision is unchanged remains valid.
- **Scope switch (tenant A → B).** While unlocked for A, a B `DatasetRef` is a `ScopeMismatchError`.
  Switch = `gate.lock()` then `gate.unlock('tenant-b', newEpoch)`. A sparse provider/snapshot opened
  under A stales/fails after the switch — discard and re-`openQuery`.
- **Superseded reads.** Adapters isolate reads by a monotonic generation; a staler read never
  publishes over a newer one.
- **React StrictMode.** `useDataHubSelect` survives StrictMode's double-invoke (no double-load, no
  post-unmount state update).

## 19. Storage schema vs. manifest schema

Two different version numbers are involved — do not conflate them:

- **Storage schema version** (`CURRENT_SCHEMA_VERSION`, currently **2**) — the IndexedDB object-store
  layout the `IdbStore` opens at. Stored in the database; a newer-than-supported on-disk version is
  rejected (`StorageVersionError`).
- **Manifest `schemaVersion`** (per dataset) — the record-layout version recorded on each
  `DatasetRef`'s manifest (`{ schemaVersion, definitionVersion, … }`); it travels with the data, not
  the database.

Use `CURRENT_SCHEMA_VERSION` for `new IdbStore({ databaseName, schemaVersion })`; treat the manifest
`schemaVersion` as dataset metadata.

## 20. Multi-tenant example

```ts
// One IdbStore/hub per app; the SAME gate is re-scoped per tenant session.
async function onLogin(tenant: string, epoch: number) {
  gate.lock();
  gate.unlock(tenant, epoch);                 // strictly increasing epoch
  const ref = { datasetKey: 'customers', scopeIdentity: tenant };
  return bootstrap(ref, { hub, config });     // cached/downloaded per tenant
}

async function onLogout() {
  gate.revoke();                              // every read now fails closed
}

async function onSwitchTenant(nextTenant: string, epoch: number) {
  gate.lock();                                // old tenant refs now mismatch
  gate.unlock(nextTenant, epoch);
  // any sparse provider/snapshot from the previous tenant must be discarded and re-opened.
}
```

Tenant data is isolated by `scopeIdentity`: a ref for a different scope is rejected before any
storage access, and cached nav projections/records are keyed by scope.

## 21. Testing helpers

`src/sync/testing.ts` (`MockSyncBackend`, `mockNetworkError`, …) is `@testing` — **not** re-exported
from the main entry and never part of a production import graph. Tests use `fake-indexeddb` for real
IDB semantics in Node.

## 22. Packaged-consumer verification

Beyond building the repo `dist/`, the GA qualification installs **real `npm pack` tarballs** into a
throwaway consumer that cannot see monorepo sources and verifies typecheck (Bundler), Vite/Webpack
bundling, and ESM/CJS runtime + worker strategies:

```sh
npm run build
npm run verify:packed   # uses qualification/packed-consumer.mjs; writes docs/releases/DATA-HUB-1.0.0-ARTIFACTS/
```

The code samples in this README are kept honest by two typechecked copies of the same snippets:
`examples/readme-examples.ts` (checked against the workspace source by the root `tsc --noEmit`) and a
non-sparse subset compiled into the packed-consumer fixture (checked against the packed `.d.ts` under
`moduleResolution: Bundler`). If an example drifts from the API, one of those checks fails.

Native 100k browser qualification (Chromium/Firefox/WebKit):

```sh
npm run qualify:100k
```

## 23. Stability tiers & support

Public API is tagged `@stable` (SemVer-guarded) or `@provisional` (public; shape may tune in a minor).
The full inventory, tiers, and host-responsibility boundaries are the source of truth in
[`SUPPORT.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub/SUPPORT.md). The
worker bridge and worker protocol wire shapes are `@provisional` but stable. The package is optional.

## 24. Known limitations

- **Core `./sparse`:** shipped only in the source/future Core build — Mode C is unavailable to apps on
  published Core `1.24.1` (§3).
- **TypeScript `moduleResolution: nodenext`:** the shipped `dist/types/*.d.ts` use extensionless
  relative imports, so members re-exported via `export *` (the `search`, `sync`, and `sparse`
  sub-exports — e.g. `SyncCoordinator`, `createModuleScanWorkerFactory`, `DataHubSparseProvider`) are
  not visible under NodeNext. Use `moduleResolution: Bundler` (or `Node10`) — the supported consumer
  contract for Vite/Webpack/Next apps. The Bundler resolution is the qualification gate.
- **Webpack 5:** warns on direct `import.meta` access while still bundling the worker (§12).
- **Acknowledged protocol:** not implemented by data-hub adapters (legacy only, §16).
- **React Native:** out of scope for 1.0.0 (§17).

## 25. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `AccessDeniedError` | Gate locked. | `gate.unlock(scope, epoch)`. |
| `RevokedError` | Logged out. | `gate.rearm(scope, greaterEpoch)`. |
| `ScopeMismatchError` | Ref scope ≠ unlocked scope. | Re-scope the gate for the active tenant. |
| `StaleSnapshotError` (sparse) | Active revision advanced / scope switched. | Re-`openQuery` under the new state. |
| `StorageVersionError` | DB opened at a newer schema. | Use the matching `CURRENT_SCHEMA_VERSION`/migration. |
| Worker never runs | URL not resolved. | Use the `./worker` subpath or `dataHubWorkerUrl()`; else fall back to `indexeddb-range`. |
| `DataHubSparseProvider` "not exported" | `moduleResolution: nodenext`. | Use `Bundler`/`Node10` (§24). |

## 26. Browser & accessibility qualification

The native 100k lifecycle qualification runs on **Chromium, Firefox and WebKit** and asserts
correctness at every stage (install, paged access, nav build, successive publications, lease
heartbeat, idle GC, transactional auth boundary, nav consistency, leader handoff). See
`qualification/`. Select's own viewport virtualization and WCAG conformance remain as documented in
the Core/React release records; this package does not certify per-integration browser floors or
accessibility conformance beyond the qualification above.

## 27. License

MIT © Navid Rezadoost. See [`LICENSE`](https://github.com/navidrezadoost/smilodon/blob/main/LICENSE).
