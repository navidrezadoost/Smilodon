# @smilodon/data-hub

Optional, **framework-free** persistence, lazy search, streaming transport, sparse viewport and
access-gate layer for Smilodon Select (SMILODON-V2).

`@smilodon/data-hub` stores large option datasets in IndexedDB, serves them through a
**locked-by-default access gate**, streams new revisions in the background, and can drive a
**windowed (virtualized)** viewport. It has **zero `@smilodon/*` runtime dependencies** and never
imports or modifies Core — Core behavior is unchanged whether or not this package is present.

- Version: **1.0.1** (GA; coordinated 1.25.4 train alignment over `1.0.0`)
- Formats: ESM (`dist/index.mjs`) + CJS (`dist/index.cjs`) + bundled module worker (`dist/worker.mjs`) + TypeScript types
- Runtime: browsers with IndexedDB (Node ≥ 18 for tooling/tests via `fake-indexeddb`)
- Adapters: `@smilodon/data-hub-react` (`1.0.1`), `@smilodon/data-hub-vanilla` (`1.0.1`)

> **This README is the single authoritative consumer manual.** Everything you need to build against
> `@smilodon/data-hub` — configuration, the wire protocol, the five sync policies, lifecycle recipes,
> the public API, the error taxonomy, framework apps and troubleshooting — is here. Two companion
> documents exist but are **not required reading**: [`SUPPORT.md`](https://github.com/navidrezadoost/Smilodon/blob/main/packages/data-hub/SUPPORT.md) (capability inventory,
> stability tiers, host-responsibility boundaries) and the release record
> [`docs/releases/DATA-HUB-1.0.0-GA-RELEASE.md`](https://github.com/navidrezadoost/Smilodon/blob/main/docs/releases/DATA-HUB-1.0.0-GA-RELEASE.md).
> Where this README and `SUPPORT.md` overlap, they agree; where this README is more detailed (the API
> and error references in §9, the recipes in §10), this README is the operative guide.

---

## Contents

**Chapters**
- [Orientation — read this first](#orientation--read-this-first)
- [1 What it is](#1-what-it-is)
- [2 Install & minimum versions](#2-install--minimum-versions)
- [3 The three integration modes](#3-the-three-integration-modes)
- [4 Quick start](#4-quick-start)
- [5 Configuration reference](#5-configuration-reference)
- [6 Transport & backend guide](#6-transport--backend-guide)
- [7 The five sync policies](#7-the-five-sync-policies)
- [8 Lifecycle & advanced topics](#8-lifecycle--advanced-topics)
- [9 Public API & error reference](#9-public-api--error-reference)
- [10 Recipes, troubleshooting & FAQ](#10-recipes-troubleshooting--faq)
- [11 Coverage matrix](#11-coverage-matrix)

**Appendix**
- [12 License](#12-license)

## Orientation — read this first

| I want to… | Go to |
| --- | --- |
| Add Data Hub to an app and read one page | [§4 Quick start](#4-quick-start) |
| Understand every `DataHubConfig` field and default | [§5 Configuration reference](#5-configuration-reference) |
| Plug in my own HTTP/auth layer, or speak the wire protocol | [§6 Transport & backend guide](#6-transport--backend-guide) |
| Pick and configure a sync policy | [§7 The five sync policies](#7-the-five-sync-policies) |
| Handle logout, offline, tenants, background GC, upgrades | [§8 Lifecycle & advanced topics](#8-lifecycle--advanced-topics) |
| Look up an export's signature or an error's meaning | [§9 Public API & error reference](#9-public-api--error-reference) |
| Wire a Vanilla/React/Vue/Svelte/Solid app | [§10.2 Framework integration](#102-framework-integration-complete-apps) |
| Debug a failure | [§10.5 Troubleshooting](#105-troubleshooting) |

---

## 1 What it is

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
- **Host owns the network.** Data Hub never constructs auth headers and never sees credentials; you
  inject an authenticated `HostTransport` (§6).

### 1.1 Architecture at a glance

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
           │
     SyncCoordinator ── policies ── HostTransportBackend ── HostTransport (your HTTP + auth)
```

- **`AccessGate`** — locked by default; supplies scope identity + monotonic epoch.
- **`IdbStore`** — object stores: records, revision metadata, nav projections, manifests.
- **`SnapshotInstaller`** — installs snapshots/deltas and publishes atomically.
- **`ScopedHub`** — gate-enforced facade over all of the above (the only public data surface).
- **`SyncCoordinator` + policies** — drive background updates over a host `SyncBackend`.
- **`DataHubSparseProvider`** — implements the Core `ViewportDataSource` (structurally; zero
  `@smilodon/*` runtime edge).

## 2 Install & minimum versions

```sh
npm install @smilodon/data-hub
```

Optional adapters (published to npm):

```sh
npm install @smilodon/data-hub-react     # React item source + useDataHubSelect hook
npm install @smilodon/data-hub-vanilla   # framework-free item source + attachDataHubSelect
```

| You want… | Requires |
| --- | --- |
| `@smilodon/data-hub` core (paged/search/transport/sync) | `@smilodon/data-hub@^1.0.0` |
| React binding (`useDataHubSelect`) | `@smilodon/data-hub-react@^1.0.0` + `@smilodon/react@^1.16.0` + `react>=16.8.0` |
| Vanilla binding (`attachDataHubSelect`) | `@smilodon/data-hub-vanilla@^1.0.0` + `@smilodon/vanilla@^1.13.0` |
| **Sparse viewport** (windowed virtualization) | the above **plus** `@smilodon/core` with the additive **`./sparse`** subpath — see below |

> **Core `./sparse` caveat.** The `@smilodon/core/sparse` (and types-only `@smilodon/core/data-provider`)
> subpaths are **additive** to Core: the root `.` export is byte-for-byte unchanged, so upgrading is a
> safe SemVer-minor bump. The **`@smilodon/core@1.25.0`** release ships them, and
> **`@smilodon/core@1.24.1`** (the prior published release) does **not**. Consumers on `1.24.1` use
> Modes A/B (paged) only; consumers on `1.25.0+` (or a monorepo build) can also use the sparse
> viewport (Mode C). See the sparse provider section in §6.7.

## 3 The three integration modes

| Mode | How | Packages |
| --- | --- | --- |
| **A — Standalone** | App pages the gated hub itself and passes the accumulated array to Select (`items` / `setItems`). | `@smilodon/data-hub` + your Select package. **No adapter.** |
| **B — Legacy paged adapter** | `useDataHubSelect` / `attachDataHubSelect` drive Select's legacy `onSearch`/`onLoadMore` and re-emit the accumulated list. | `@smilodon/data-hub` + a data-hub adapter. |
| **C — True sparse viewport** | Inject `DataHubSparseProvider` as the Core `ViewportDataSource`; the viewport asks for **windows**, not pages. | `@smilodon/data-hub` + `@smilodon/core` (with `./sparse`). |

The sparse provider is **never** touched by the paged path; the paged adapters do not use the sparse
provider. Pick the one that matches how your Select obtains data.

### 3.1 Choosing a mode

- **On Core `1.24.1` (no `./sparse`)?** Use **Mode A** (any framework) or **Mode B**
  (React / Vanilla adapters). These need only `@smilodon/data-hub` (+ an adapter) and page through the
  gated hub, handing Select a full, replacement-ready array — correct up to the tens of thousands of rows.
- **On Core with `./sparse` (`1.25.0`+ / monorepo)?** Add **Mode C** for true windowed
  virtualization of very large datasets (hundreds of thousands+ rows). Mode C replaces paging with
  windowed reads answered from a nav projection.
- **Need Select to own the search/scroll protocol (`onSearch`/`onLoadMore`)?** Use **Mode B** (React
  or Vanilla adapter). Mode A instead calls `hub.readPage` yourself and passes `items`/`setItems`.

| You have… | Mode A | Mode B | Mode C |
| --- | --- | --- | --- |
| published `@smilodon/core@1.24.1` | ✓ | ✓ (React/Vanilla) | ✗ (no `./sparse`) |
| `@smilodon/core@1.25.0`+ / monorepo | ✓ | ✓ | ✓ |
| dataset of 10k–100k+ rows, needs deep scroll | — | — | ✓ |

## 4 Quick start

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

That is the whole shape: **unlock → install → read pinned to the returned revision**. The gate is
covered in §8.1; installing and reading in §4 and §9.3; the full constructor inventory in §9.

## 5 Configuration reference

`DataHubConfig` is the single typed configuration object. You rarely construct it whole — you pass a
**partial** to `resolveConfig`, which merges it with `DEFAULT_CONFIG`, validates every field eagerly
(throwing `ConfigError` on any invalid value), and returns a **deeply-frozen** complete object.

```ts
import { resolveConfig } from '@smilodon/data-hub';

const config = resolveConfig({ databaseName: 'my-app-hub', offlinePolicy: 'bounded-offline' });
// config is Readonly<DataHubConfig>; passing a bad value throws ConfigError synchronously.
```

### 5.1 Every `DataHubConfig` field

| Field | Type | Default | Meaning & validation |
| --- | --- | --- | --- |
| `databaseName` | `string` | `'smilodon-data-hub'` | IndexedDB database name. Must be a non-empty string. |
| `schemaVersion` | `number` | `CURRENT_SCHEMA_VERSION` (currently **2**) | Object-store layout version passed to `new IdbStore`. Positive integer. **Use the default** unless you are deliberately managing a migration. |
| `accessMode` | `'locked' \| 'unlocked'` | `'locked'` | Default gate posture. `locked` requires an explicit `gate.unlock(scope, epoch)` before any read. |
| `maxChunkBytes` | `number` | `8 * 1024 * 1024` (8 MiB) | Largest single chunk accepted by ingest. Positive integer. |
| `maxInFlightBytes` | `number` | `16 * 1024 * 1024` (16 MiB) | Byte budget enforced by `ByteBudget` on the transport. Positive integer. |
| `maxQueuedChunks` | `number` | `64` | Bounded count of buffered chunks awaiting persistence (`BoundedQueue`). Positive integer. |
| `downloadConcurrency` | `number` | `4` | Bounded parallel chunk downloads during bootstrap. Positive integer. |
| `eagerAcquire` | `boolean` | `false` | If `true`, first boot eagerly downloads the full dataset. Default is manifest-first only (no bulk download on boot). |
| `offlinePolicy` | `'strict-online' \| 'bounded-offline'` | `'strict-online'` | How cached data may be served without a network check. See §8.3. |
| `maxStalenessMs` | `number` | `5 * 60 * 1000` (5 min) | Max age a cached snapshot may be served under `bounded-offline`. Non-negative integer. |

### 5.2 `resolveConfig` behavior

- **Eager validation.** Every field is checked on call; the first invalid field throws
  `ConfigError` (`code: 'CONFIG_INVALID'`, `details.field` names the offender). It never silently
  coerces a bad value.
- **Frozen result.** The returned object is `Object.freeze`d; treat it as immutable and pass it
  around freely.
- **Defaults are safe.** Locked-by-default access, bounded queues, no eager full download.

```ts
import { resolveConfig, ConfigError } from '@smilodon/data-hub';

try {
  resolveConfig({ maxQueuedChunks: 0 }); // invalid: must be positive
} catch (e) {
  if (e instanceof ConfigError) console.error(e.code, e.details?.field); // 'CONFIG_INVALID', 'maxQueuedChunks'
}
```

### 5.3 Which components consume the resolved config

Each field flows to a specific subsystem. The table below is the authoritative wiring (see the
signatures in §9 for the exact option objects); it is what the coverage matrix (§11) checks.

| Config field | Consumed by | How |
| --- | --- | --- |
| `databaseName` | `IdbStore` | `new IdbStore({ databaseName, schemaVersion })` opens the DB. |
| `schemaVersion` | `IdbStore` | Object-store layout version (see §8.10 migration). |
| `accessMode` | `AccessGate` | Initial gate posture (`'locked'` default). |
| `maxChunkBytes` | `SnapshotInstaller` / ingest | Rejects any chunk larger than this before staging. |
| `maxInFlightBytes` | `ByteBudget`, `StreamDownloader` | Backpressure: acquisition waits when the budget is exhausted. |
| `maxQueuedChunks` | `BoundedQueue` | Buffered-chunk ceiling; overflow surfaces backpressure. |
| `downloadConcurrency` | bootstrap/stream download | Bound on parallel chunk fetch. |
| `eagerAcquire` | `bootstrap` | Whether `bootstrap` downloads up-front vs manifest-first. |
| `offlinePolicy` | `bootstrap` / `decideReuse` | Cache-servability decision (see §8.3). |
| `maxStalenessMs` | `bootstrap` / `decideReuse` | Staleness floor under `bounded-offline`. |

> `DataHubConfig` is intentionally **flat and small**. There is no "sync config" or "transport config"
> field: synchronization lives in the `SyncCoordinator` + policies (§7), and transport lives in the
> host-supplied `HostTransport` (§6). Both are **runtime collaborators**, not config fields.

## 6 Transport & backend guide

Everything network-shaped in Data Hub flows through **your** code. Data Hub defines two seams:

1. **`HostTransport`** — the *only* place HTTP happens. You implement `request(req)`; Data Hub calls
   it opaquely and **never builds auth headers or sees credentials**.
2. **`SyncBackend`** — a protocol-agnostic interface the five sync policies are written against.
   `HostTransportBackend` adapts a `HostTransport` into a `SyncBackend` and owns all HTTP status /
   wire-format handling, so the policy layer only ever sees typed domain results.

### 6.1 Implement `HostTransport`

**The application-owned credential provider.** Data Hub never sees credentials. Your app supplies a
credential provider — an ordinary function you own — that returns a bearer token (or `null` when the
user is signed out). This is the explicit seam between your auth system and the transport:

```ts
// APPLICATION-OWNED. You control storage, refresh, and expiry. Never expose tokens to Data Hub.
export type CredentialProvider = () => string | null | Promise<string | null>;

// A concrete example backed by an in-memory token your auth flow sets:
let currentToken: string | null = null;
export function setAccessToken(token: string | null): void { currentToken = token; }
export const credentials: CredentialProvider = () => currentToken;
```

```ts
import type { HostTransport, TransportRequest, TransportResponse } from '@smilodon/data-hub';

export function createTransport(credentials: CredentialProvider): HostTransport {
  return {
    async request(req: TransportRequest): Promise<TransportResponse> {
      const token = await credentials();          // ← YOUR credentials, resolved here
      const res = await fetch(req.url, {
        method: req.method,
        headers: {
          ...req.headers,                         // NON-AUTH headers from Data Hub
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: req.body,
        signal: req.signal,                       // honor cancellation
      });

      const etag = res.headers.get('etag') ?? undefined;
      const headers = { 'content-type': res.headers.get('content-type') ?? '' };

      // 304 Not Modified: there is NO body to read. Return it verbatim so the conditional
      // policy sees `not-modified`; do not attempt to parse a body.
      if (res.status === 304) {
        return { ok: res.ok, status: 304, etag, headers };
      }

      // Read the body EXACTLY ONCE. `res.text()` consumes the stream, so calling `.json()`
      // afterwards would throw on an already-used body. Read once, then parse defensively.
      const raw = await res.text();
      let body: unknown;
      if (raw.length > 0) {
        try { body = JSON.parse(raw); } catch { body = raw; }  // non-JSON body stays a string
      }
      // Empty body (e.g. 204 / empty 200) leaves `body` undefined — never `{}` and never a parse error.

      return { ok: res.ok, status: res.status, etag, body, headers };
    },
  };
}

export const transport = createTransport(credentials);
```

**Contract (`TransportRequest` → `TransportResponse`):**

| `TransportRequest` field | Meaning |
| --- | --- |
| `url` | Absolute URL (Data Hub prepends `baseUrl` when configured). |
| `method` | `'GET' \| 'POST'`. Sync uses `GET`. |
| `headers` | **Non-secret** headers only (e.g. `x-dataset-definition`, `if-none-match`). Add credentials yourself. |
| `body` | Optional JSON string. |
| `signal` | `AbortSignal`; abort the underlying request when it fires. |

`TransportResponse` must set `ok`, `status`, and may set `etag`, `body` (parsed JSON object **or** a
JSON string), and non-secret `headers`. On network failure or abort, **throw** — `HostTransportBackend`
maps a thrown rejection to `SyncNetworkError`.

### 6.2 Authentication, errors, and `AbortSignal`

- **Auth is the host's job.** A `401` from the server is surfaced (by `HostTransportBackend`) as
  `SyncAccessBlockedError`; Data Hub never bypasses it or refreshes tokens. Your transport authenticates
  (or re-authenticates) and the coordinator fails closed.
- **Errors are structured.** `HostTransportBackend.classifyStatus` maps HTTP status to typed outcomes:

  | HTTP status | Result |
  | --- | --- |
  | `200` | A body: `snapshot` / `changes` / `delta` / `no-change` (discriminated by `type`). |
  | `304` | `not-modified` — **only** for conditional GET (`fetchConditional`); never for incremental. |
  | `401` | throws `SyncAccessBlockedError` (host must authenticate). |
  | `403` | throws `SyncAccessBlockedError` (fail closed, no publication). |
  | `409` | `resync-required` (gap/conflict → fall back to a full snapshot). |
  | other non-2xx | throws `SyncProtocolError` (`SYNC_PROTOCOL`). |

- **`AbortSignal` is propagated** to every `transport.request`. Cancellation throws
  `SyncNetworkError('request aborted ...')`; the coordinator maps that up to a cancelled result.
- **Malformed responses fail explicitly.** The `validate*` functions reject anything that doesn't
  match the wire shape with `SyncProtocolError` — a malformed response is **never** interpreted as a
  successful sync.

### 6.3 Adapt to a `SyncBackend`

```ts
import { HostTransportBackend } from '@smilodon/data-hub';

const backend = new HostTransportBackend({
  transport,                 // your HostTransport above
  definitionVersion: 'v3',   // sent as x-dataset-definition on every request
  baseUrl: 'https://api.example.com', // optional prefix for the endpoint paths
});
```

`HostTransportBackend` implements `SyncBackend`:

| Method | Endpoint | Used by policy |
| --- | --- | --- |
| `fetchSnapshot(ref, signal)` | `GET {baseUrl}/datasets/{scope}/{dataset}/snapshot` | first run of every policy |
| `fetchConditional(ref, ifNoneMatch, signal)` | same snapshot path with `If-None-Match` | `conditional-snapshot` |
| `fetchIncremental(ref, since, signal, cursor?)` | `GET .../changes` with `x-sync-since` (+ `x-sync-cursor`) | `incremental-since` |
| `fetchVersionedDelta(ref, baseRevision, since, signal)` | `GET .../delta` with `x-dataset-revision` (+ `x-sync-since`) | `versioned-delta` |

You may implement `SyncBackend` yourself (e.g. gRPC, GraphQL, a worker) — the policies never see HTTP.

### 6.4 The wire protocol (real payloads)

The current wire version is `PROTOCOL_VERSION = 1`. Every body is JSON with a `protocolVersion`
(`=== 1`) and a `type` discriminator.

**Identity separation — these are DISTINCT and must not be assumed equal:**

- `protocolVersion` — wire schema version (always `1`).
- `datasetRevision` — authoritative monotonic dataset revision (the pinning unit).
- `snapshotGeneration` — server-side snapshot generation (diagnostic/fencing).
- `cursor` (checkpoint) — opaque incremental cursor, round-tripped verbatim.
- `etag` — an HTTP representation validator (may be **weak**). It is **not** integrity proof and
  **not** a substitute for `datasetRevision`.

**Headers (`HEADERS`)**

| Constant | Header | Direction |
| --- | --- | --- |
| `DEFINITION_VERSION` | `x-dataset-definition` | client → server |
| `SINCE_CURSOR` | `x-sync-since` | client → server |
| `PAGE_CURSOR` | `x-sync-cursor` | client → server |
| `DATASET_REVISION` | `x-dataset-revision` | client → server (delta) / server → client |
| `INTERVAL_ID` | `x-sync-interval` | server → client |
| `HAS_MORE` / `TO_CURSOR` / `FROM_CURSOR` | `x-sync-has-more` / `x-sync-to` / `x-sync-from` | server → client |
| `ETAG` / `IF_NONE_MATCH` | `etag` / `if-none-match` | standard |

**Endpoint paths**

```ts
snapshotPath(scope, dataset);     // /datasets/{scope}/{dataset}/snapshot
incrementalPath(scope, dataset);  // /datasets/{scope}/{dataset}/changes
deltaPath(scope, dataset);        // /datasets/{scope}/{dataset}/delta
```

**Full snapshot body** (`type: 'snapshot'`)

```jsonc
{
  "protocolVersion": 1,
  "type": "snapshot",
  "datasetRevision": 42,
  "chunks": [
    { "index": 0, "records": [ { "key": "a", "value": { "name": "Acme" } } ] },
    { "index": 1, "records": [ { "key": "b", "value": { "name": "Bolt" } } ] }
  ],
  "toCursor": "ck_42"            // optional: checkpoint to commit atomically
}
```

**Incremental changes page** (`type: 'changes'`)

```jsonc
{
  "protocolVersion": 1,
  "type": "changes",
  "intervalId": "iv_2026_12_08",
  "fromCursor": "ck_41",
  "targetRevision": 42,
  "ops": [
    { "op": "upsert", "key": "c", "value": { "name": "Cobalt" }, "opId": "u1" },
    { "op": "delete", "key": "a", "opId": "d1" }
  ],
  "hasMore": true,
  "nextCursor": "pg_2",          // required when hasMore:true
  "toCursor": "ck_42"            // required on the terminal page (hasMore:false)
}
```

Rules: a **delete must be explicit** (a tombstone op), never an absence. Every page of one interval
shares the same `intervalId` and `fromCursor`; `toCursor` advances the checkpoint **only** on the
terminal page, and the checkpoint is committed **only** after that page is applied and published.

**Versioned delta body** (`type: 'delta'`)

```jsonc
{
  "protocolVersion": 1,
  "type": "delta",
  "baseRevision": 41,           // MUST equal the client's committed revision
  "targetRevision": 42,
  "ops": [
    { "op": "upsert", "key": "d", "value": { "name": "Delta" } },
    { "op": "delete", "key": "b" }
  ],
  "toCursor": "ck_42"
}
```

**No-change body** (`type: 'no-change'`) — an application-level "nothing to do", distinct from HTTP
`304`:

```jsonc
{ "protocolVersion": 1, "type": "no-change", "toCursor": "ck_41" }
```

**Resync directive** (`type: 'resync-required'`):

```jsonc
{ "protocolVersion": 1, "type": "resync-required", "reason": "delta history expired" }
```

Validate with `validateSnapshotBody`, `validateChangesBody`, `validateDeltaBody`,
`validateNoChangeBody`, `validateResyncBody` (or `validateEnvelope` for the common envelope).
`chunksFromWire(body)` converts validated snapshot chunks to the typed `SnapshotChunk[]` the installer
expects.

### 6.5 Checkpoint, ETag, revision, integrity, and resync

- **Checkpoint** (`toCursor`/`fromCursor`) is a server-owned opaque cursor you must round-trip
  verbatim. It is committed **atomically** with the revision it produced.
- **ETag** is only trusted for conditional GET against a **full base** revision. A delta revision
  (one with an `origin`) has no server-side byte representation, so `authoritativeValidator()` returns
  `null` for it and bootstrap falls through to acquisition rather than sending a bogus `If-None-Match`.
- **Revision** (`datasetRevision`) is authoritative. A delta whose `baseRevision` ≠ the local
  committed revision is **never** applied — the policy recovers with a full snapshot.
- **Integrity** is checked locally: the installer computes per-chunk and aggregate digests
  (`digestChunk`, `digestChunks`, `fnv1a32`) and verifies the record count before publishing; a mismatch
  is `SnapshotIntegrityError`. The aggregate digest is **not** a server validator (see §6.5).
- **Resync** is how incremental continuity is restored: a `409`, a `resync-required` body, a base
  mismatch, an inconsistent page (`intervalId`/`fromCursor` drift, `hasMore` with no `nextCursor`, or a
  runaway `maxPages`), or a mid-interval switch all fall back to a **full snapshot install**.

### 6.6 Downloading a snapshot (streaming + backpressure)

For bootstrap, supply a `SnapshotProvider` whose `createDownloader(signal)` returns a
`StreamDownloader`. `createHttpChunkSource({ baseUrl, totalChunks, host })` builds a `ChunkSource`
driven by your `HostTransport`; the downloader enforces `ByteBudget`/`BoundedQueue` backpressure from
`DataHubConfig`.

```ts
import { createHttpChunkSource, StreamDownloader, type SnapshotProvider } from '@smilodon/data-hub';

const provider: SnapshotProvider = {
  createDownloader(signal) {
    const source = createHttpChunkSource({
      baseUrl: 'https://cdn.example.com/customers',
      totalChunks: 12,
      host: transport, // your HostTransport
    });
    return new StreamDownloader(source, {
      maxQueuedChunks: config.maxQueuedChunks,
      maxInFlightBytes: config.maxInFlightBytes,
    });
  },
};
```

### 6.7 Sparse viewport provider (Mode C)

`DataHubSparseProvider` implements the Core `ViewportDataSource` structurally, so Data Hub keeps
**zero** `@smilodon/*` runtime dependency. The Core `SparseViewportController` asks for **windows**;
the provider answers from a compact navigation projection built **once** per `(revision, fingerprint)`
(off-thread when a worker factory + serializable predicates are supplied). Deep ordinals resolve in
O(1)/O(log n) without paging through preceding records.

```ts
import { DataHubSparseProvider } from '@smilodon/data-hub';
import { SparseViewportController, FixedHeightGeometry } from '@smilodon/core/sparse';

const provider = new DataHubSparseProvider({
  hub,
  ref,
  config: { filter: (r) => String(r.value).includes(query), isDisabled: (r) => r.value?.disabled === true },
  buildPolicy: 'auto',          // 'auto' | 'eager' | 'on-demand'
});
const controller = new SparseViewportController({
  dataSource: provider,
  geometry: new FixedHeightGeometry(32),
  overscan: 4,
  estimatedRowHeight: 32,
  viewportHeight: () => 320,
  scrollTop: () => container.scrollTop,
  onWindowChange: (win) => render(win.rows), // your app renders only the materialized window
});

const snap = await provider.openQuery();          // pins the ACTIVE revision
controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
await controller.seekToRow(250_000);              // answered from the projection
```

- **Requirement:** `@smilodon/core` with the additive `./sparse` subpath (see §3.1 caveat).
- **App-owned rendering.** Data Hub supplies the *window* (`getRows`), not the DOM. You own the scroll
  container and call `onWindowChange` to render exactly `win.rows`.
- **Consistency:** `openQuery` pins the active revision. If it advances, reads against the old snapshot
  reject with `StaleSnapshotError` — re-`openQuery`. An explicit non-active `revision` is rejected (no
  time travel). `release(id)` / `controller.disconnect()` free the snapshot.
- **Tier:** `@provisional` — the provider constructor/options are stable; the mirrored structural
  surface tracks the evolving Core contract.

> **Fingerprint note (important).** The projection fingerprint (`fingerprintOf`) covers `query`,
> `grouping`, `selectedFirst`, `sortKey`, and `presentation`. It does **not** cover the `filter` or
> `isDisabled` *predicates* directly. Two providers that differ **only** in `isDisabled` (same query,
> same presentation) will share a cached projection, so the disabled state from the first build wins.
> If your disabled/filter semantics can vary, give each variant a distinct `presentation` label (e.g.
> `presentation: 'list-with-disabled'`) so the fingerprints differ. Filtering also differs: the
> `query`/`filter` only shape the projection, while live search routing should pass the predicate via
> `config.filter`.

## 7 The five sync policies

`SyncCoordinator` drives a `SyncStrategy` per **sync identity** (`{ scopeIdentity, datasetKey,
definitionVersion }`). A **policy** is a `SyncStrategy`. All five policies:

- persist through the **same** atomic `SnapshotInstaller.install` / `applyDelta` path, so a
  partially-applied sync never becomes active;
- re-check authorization **before staging** (`ctx.checkAccess()`) **and re-validate inside the atomic
  publish transaction** (`SEC-01`, by threading the captured authorization into the installer);
- commit their checkpoint/etag **atomically** with the revision;
- recover from any inconsistency (base mismatch, gap, malformed page) with a **full snapshot**.

They differ **only** in how they obtain a new revision.

### 7.1 Policy selection & wiring

```ts
import {
  SyncCoordinator, HostTransportBackend, makeStrategyResolver, makePolicy,
  type PolicyDeps, type PolicyConfig, type SyncIdentity,
} from '@smilodon/data-hub';

const backend = new HostTransportBackend({ transport, definitionVersion: 'v3', baseUrl: 'https://api.example.com' });
const deps = { installer, backend };                // PolicyDeps: { installer, backend, now? }
const resolveStrategy = makeStrategyResolver(deps, (identity: SyncIdentity): PolicyConfig => {
  switch (identity.datasetKey) {
    case 'countries':  return { kind: 'snapshot-once' };              // immutable reference
    case 'customers':  return { kind: 'conditional-snapshot' };       // cheap 304 revalidation
    case 'orders':     return { kind: 'incremental-since' };          // append-heavy
    case 'inventory':  return { kind: 'versioned-delta' };            // small frequent deltas
    default:           return { kind: 'snapshot-ttl', ttlMs: 5 * 60_000 };
  }
});

const coordinator = new SyncCoordinator({ gate, resolveStrategy });

// run one attempt for an identity:
const result = await coordinator.sync({ scopeIdentity: 'tenant-42', datasetKey: 'customers', definitionVersion: 'v3' });
if (result.kind === 'committed') { /* pin reads to result.datasetRevision */ }
```

`makePolicy({ kind, ttlMs? }, deps)` returns a single `SyncStrategy` when you don't need per-identity
resolution. `SyncCoordinator` also offers `state`, `isDisposed`, `onTransition(fn)`,
`seedCommitted(identity, revision)`, `freshness(identity, { stale? })`, `cancelAll()`, `dispose()`, and
`whenGcIdle()`.

`SyncResult` is always one of:

| `kind` | Meaning |
| --- | --- |
| `committed` | A new revision (full or delta) was published atomically. Carries `datasetRevision`, `via: 'full-snapshot' \| 'delta'`, and for deltas `upserts`/`deletes`. |
| `no-change` | Validation confirmed the local snapshot is current (e.g. `304`). |
| `access-blocked` | Authorization unavailable; nothing published. |
| `failed` | Attempt failed; the last committed revision (if any) remains active. Expected failures **resolve** as `failed` (they do not reject); `sync()` rejects only when disposed (`SyncDisposedError`). |

The coordinator is **single-flight**: concurrent `sync()` calls for the same identity share one
in-flight promise. Retryable network failures are retried with backoff (`maxRetries`, default 3;
`backoff`, default `50 * 2^(n-1)` capped at 5 s), surfacing `SyncBackoffExhaustedError` when exhausted.

### 7.2 `snapshot-once`

- **When to use:** immutable reference data (country lists, currency codes).
- **Backend capability:** a `snapshot` endpoint only.
- **Config:** `{ kind: 'snapshot-once' }`.
- **Init state:** none.
- **First run (no local data):** fetch + install a full snapshot.
- **Subsequent runs:** **no-op** (`no-change`); it never revalidates.
- **No-change:** local revision already exists.
- **Failure:** network/protocol error → `failed`; previous revision retained. No automatic recovery
  needed (the data never changes).

```ts
new SnapshotOncePolicy({ installer, backend }); // or makePolicy({ kind: 'snapshot-once' }, deps)
```

### 7.3 `snapshot-ttl`

- **When to use:** medium-sized data where a periodic full refresh is acceptable.
- **Backend capability:** `snapshot` endpoint.
- **Config:** `{ kind: 'snapshot-ttl', ttlMs: 5 * 60_000 }`.
- **Init state:** committed `createdAt`.
- **First run:** full snapshot.
- **Subsequent runs:** re-download a full snapshot **only if** `now() - createdAt >= ttlMs`; otherwise
  `no-change`.
- **No-change:** within TTL.
- **Failure:** → `failed`; previous revision retained.

### 7.4 `conditional-snapshot`

- **When to use:** full snapshots are large but the server can cheaply answer "unchanged?" with an ETag.
- **Backend capability:** `snapshot` endpoint that honors `If-None-Match` and returns `304`.
- **Config:** `{ kind: 'conditional-snapshot' }`.
- **Init state:** committed `etag`.
- **First run:** full snapshot.
- **Subsequent runs:** conditional GET with the committed ETag. `304` → `no-change` (cache kept); a new
  representation → install atomically. A `cannot-validate` response → full snapshot.
- **No-change:** `304 Not Modified`.
- **Failure:** → `failed`; previous revision retained. (A `304` when there is no local data never
  happens — that path takes the unconditional branch.)

```ts
new ConditionalSnapshotPolicy({ installer, backend });
```

### 7.5 `incremental-since`

- **When to use:** append/update-heavy datasets (activity feeds, catalogs with frequent edits).
- **Backend capability:** a `changes` endpoint that returns a paginated change interval since a cursor.
- **Config:** `{ kind: 'incremental-since', maxPages?: 10_000 }`.
- **Init state:** committed checkpoint (`cursor`).
- **First run:** full snapshot.
- **Subsequent runs:** fetch `changes` since the committed checkpoint. All pages of one interval are
  **accumulated and applied atomically** only after the terminal page; the checkpoint advances to
  `toCheckpoint` only on successful publication. A page is **never** a commit.
  - `no-change` body → nothing to do.
  - `snapshot` body (server chooses full replacement) → installed as a snapshot.
  - inconsistent page (`intervalId`/`fromCursor` drift, mid-interval type switch, `hasMore` without
    `nextCursor`, or exceeding `maxPages`) → full resync.
- **No-change:** `no-change` body, or a terminal interval with zero ops and no `toCheckpoint`.
- **Failure:** → `failed`; previous revision retained; checkpoint not advanced.

```ts
new IncrementalSincePolicy({ installer, backend, maxPages: 10_000 });
```

### 7.6 `versioned-delta`

- **When to use:** small, frequent, server-versioned deltas keyed by dataset revision (prices, stock).
- **Backend capability:** a `delta` endpoint that returns ops from a `baseRevision`.
- **Config:** `{ kind: 'versioned-delta' }`.
- **Init state:** committed revision.
- **First run:** full snapshot.
- **Subsequent runs:** apply a versioned delta **only if** its `baseRevision` equals the committed
  revision; otherwise (base mismatch) recover with a full snapshot. `no-change` → no-op;
  `resync-required` / `SyncRevisionConflictError` → full snapshot. Never applies onto a wrong base.
- **No-change:** `no-change` body.
- **Failure:** → `failed`; previous revision retained.

```ts
new VersionedDeltaPolicy({ installer, backend });
```

### 7.7 Choosing a policy (one-glance)

| Dataset shape | Policy |
| --- | --- |
| Never changes | `snapshot-once` |
| Changes rarely; full resize is cheap | `snapshot-ttl` |
| Large; server supports ETag | `conditional-snapshot` |
| Append/edit heavy; ordered changes | `incremental-since` |
| Small frequent deltas keyed by revision | `versioned-delta` |

> The same policy classes and config types are re-exported from the package root:
> `SnapshotOncePolicy`, `SnapshotTtlPolicy`, `ConditionalSnapshotPolicy`, `IncrementalSincePolicy`,
> `VersionedDeltaPolicy`, `makePolicy`, `makeStrategyResolver`, plus `PolicyConfig`,
> `PolicyResolver`, `PolicyDeps`, `SyncStrategy`.

## 8 Lifecycle & advanced topics

This section is the operational manual: sessions, offline, tenants, background work, storage
maintenance, upgrades, and the boundaries you must understand before shipping.

### 8.1 The access gate (sessions, lock, revoke, re-arm)

The gate is **locked by default** and supplies the scope identity + a **monotonic epoch**.

```ts
gate.unlock(ref.scopeIdentity, 1); // after backend authorization; epoch must strictly increase
gate.lock();                       // e.g. hide the view; epoch retained for replay protection
gate.revoke();                     // logout / scope change — all access fails closed
gate.rearm(ref.scopeIdentity, 2);  // re-arm; requires a strictly greater epoch
gate.currentState();               // 'locked' | 'unlocked' | 'revoked'
gate.currentGrant();               // AccessGrant | null
gate.allows(scopeIdentity);        // boolean (does NOT throw)
gate.assertAccess(scopeIdentity);  // AccessGrant, or throws
```

A locked, revoked, stale-epoch, or cross-scope request throws **before any storage is touched**:
`AccessDeniedError` (locked/missing scope), `RevokedError` (revoked until re-armed), `ScopeMismatchError`
(ref scope ≠ unlocked scope).

**Login:** `gate.unlock(scope, epoch)` then bootstrap/install.
**Logout:** `gate.revoke()` — every read fails closed; after logout the gate cannot be unlocked until
`gate.rearm(scope, greaterEpoch)`. After re-arm, reads recover; a snapshot whose pinned revision is
unchanged remains valid.

> **Gate ≠ server auth.** The gate is a **client-side** session-drop detector. It is **not** a
> server-side authorization system and does not protect against same-origin JavaScript. Your server
> must re-authorize every request (§6.2).

### 8.2 Cold-start & warm cache (`bootstrap`)

`bootstrap` decides whether to reuse a cached snapshot, revalidate (ETag), or download — honoring
`offlinePolicy` and `maxStalenessMs`. It is **manifest-first**: on open it reads the persisted active
manifest and decides **before** any network work.

```ts
import { bootstrap } from '@smilodon/data-hub';

const { decision, revision, manifest } = await bootstrap(
  ref,
  { hub, config, transport /* optional */, provider /* required only if a download may occur */ },
  { refresh: false },
);
switch (decision.outcome) {
  case 'cache-hit':   /* reuse revision */ break;
  case 'revalidated': /* 304 confirmed identity; cache kept */ break;
  case 'downloaded':  /* fresh snapshot published */ break;
  case 'refused':     /* cache unusable under policy; nothing served (never silent-stale) */ break;
  case 'revalidate':  /* conditional check decided to re-check (internal); do not park here */ break;
}
```

**Reuse decision (`decideReuse(ageMs, config, { refresh?, hasValidator? })):**

| Policy | Cache fresh (`age <= maxStalenessMs`) | Cache stale / absent |
| --- | --- | --- |
| `strict-online` | **never served** as authoritative; conditional check if a validator exists, else download | download |
| `bounded-offline` | `cache-hit` (served) | `refused` if a stale cache exists (never silent-stale); download if no cache |

**Warm cache on next boot:** the persisted manifest + records are the cache. `bootstrap` on the next
load produces `cache-hit` (bounded) or `revalidate`/`revalidated` (conditional). No repeat full
download when the server confirms identity via `304`.

### 8.3 Offline policies

- **`strict-online` (default).** Cached data is never trusted as authoritative without a network
  confirmation. If an ETag validator exists, a cheap conditional `304` still avoids a full download.
  A `SnapshotProvider` is required for acquisition.
- **`bounded-offline`.** Within `maxStalenessMs`, serve the cache directly (`cache-hit`). Past the
  window, **refuse** (`refused`) rather than serve silently-stale data. `refresh: true` forces a
  revalidation when a cache exists.

### 8.4 Multilingual / normalization

Search normalization (`normalize`, `normalizeString`, `policyFor`, `isPrefixMatch`,
`isExactMatch`, `isIndexStale`) maps text to a canonical form per script preset (`FA_POLICY`,
`AR_POLICY`, `EN_POLICY`). `createHubSearch(hub, { preset })` selects the identity policy; default is
`fa`. Pass an explicit `policy` to override the preset. Prefix filters given to `readPage` must already
be normalized — normalize query text with the same policy the index was built under.

### 8.5 Multiple datasets, one hub

A single `IdbStore`/`ScopedHub` serves many datasets; each `DatasetRef` (`{ datasetKey,
scopeIdentity }`) is an independent revision stream, cache, manifest, and nav projection. You build
`SnapshotInstaller` and `SyncCoordinator` **once** and route every dataset through them.

### 8.6 Tenant access & scope switching

Data is isolated by `scopeIdentity`: a ref for a different scope is rejected before any storage
access, and cached records/nav projections are keyed by scope.

```ts
// Tenant A → B: lock then unlock with a higher epoch.
gate.lock();                       // A refs now mismatch
gate.unlock('tenant-b', nextEpoch);
// any sparse provider/snapshot opened under A stales/fails → discard and re-openQuery.
```

**Multiple definition versions.** Two `definitionVersion`s of the same dataset/scope are **different
sync identities** (a schema change is a different sync problem) that **share** the same physical
storage namespace. Bump `definitionVersion` when the record/nav semantics change so prior checkpoints
are not reused.

### 8.7 Lease heartbeat, leader election & cross-tab coordination

- **Cross-tab (`createCrossTab`, `CrossTabCoordinator`).** Uses Web Locks (`TabLocks`), a
  `BroadcastChannel` advisory channel (`RevisionChannel`), and a `LeaseRegistry`. Each degrades
  independently and safely when unavailable.
- **Leader (`createLeaderCoordinator`, `LeaderCoordinator`).** For one `(scope, dataset)`: takes the
  `sm:leader` Web Lock **briefly** (`ifAvailable`) to acquire leadership, bumps a **persisted epoch**,
  and records a grant. The persisted epoch - not the lock - is the load-bearing fence. `validate()`
  re-reads it; a frozen former leader that missed a takeover is fenced. `tryAcquireLeadership`,
  `authorizeLeadership`, `relinquish`, `suspend`/`resumeLeadership` cover the full lifecycle.
- **Lease heartbeat.** `LeaseRegistry` tracks per-tab leases; GC consults a `LeaseProbe` so a live
  revision with an active lease is never reclaimed.
- **Post-publish GC.** `SyncCoordinator({ postPublishGc })` runs a leader-gated reclaim after each
  **committed** publication (never inside the publish transaction, never on `no-change`/failed). Use
  `createLeaderGatedGcHook` to build it from the leader coordinator.

### 8.8 Idle GC scheduling, retention & reclamation

- **Retention.** `hub.reclaimRetired(ref, { retentionMs?, batchSize?, isLeaseLive?, signal?, authorize? })`
  removes obsolete revisions in bounded batches. It never deletes the active revision; the retention
  floor (default 30 s after `retiredAt`) and an optional lease probe gate it. `ReclaimResult` reports
  `reclaimedRevisions`, `deletedRecordRows`, `deletedNavRows`, `deferred`, `status`
  (`complete`/interrupted), and `interruptedRevisions`.
- **Interrupted recovery.** A crash/interrupt mid-reclaim marks the revision `reclaiming`; a later
  resumable pass finishes it. A partially-reclaimed revision is never exposed as a complete pinned
  revision. Re-reading a reclaimed revision yields `RevisionUnavailableError` (a normal,
  non-corrupt outcome).
- **Idle GC (`createIdleGcScheduler`, `IdleGcScheduler`).** The time trigger the post-publish hook
  lacks: periodically run **one** leader-gated reclamation pass per identity. Options: `resolveLeader`,
  `targets`, `intervalMs`, `runOnStart`, `isAuthorized`, `schedule`/`cancel`, `onOutcome`. A target
  whose scope is not authorized is skipped (GC must not run for a locked/revoked tenant). `@provisional`.

```ts
import { createIdleGcScheduler } from '@smilodon/data-hub';

const idle = createIdleGcScheduler({
  resolveLeader: (identity) => makeLeaderAndReclaim(identity), // → { coordinator, reclaim, authorization? }
  targets: [{ identity: { scopeIdentity: 'tenant-42', datasetKey: 'orders', definitionVersion: 'v3' } }],
  intervalMs: 60_000,
  isAuthorized: (id) => gate.allows(id.scopeIdentity),
});
idle.start();   // .stop() on teardown
```

### 8.9 Worker startup & disposal

- **Scan worker** (`createModuleScanWorkerFactory(new URL('@smilodon/data-hub/worker', import.meta.url))`)
  runs index scans off the main thread. The worker is **CSP-safe** (loaded by URL; no dynamic code
  evaluation and no blob-URL construction). If the URL cannot be resolved (`dataHubWorkerUrl()`
  returns `null` under CJS), fall back to the main-thread `indexeddb-range` engine.
- **Nav-build worker** (`createModuleNavWorkerFactory`) runs the O(N) projection build off-thread when
  you also supply `serializablePredicates` (closures cannot cross `postMessage`; without them the build
  runs a cooperative, yielding main-thread path - never a single blocking Long Task).
- **Disposal.** `controller.disconnect()` releases the sparse snapshot and cancels work
  (idempotent). `coordinator.dispose()` stops sync and rejects further `sync()` with
  `SyncDisposedError`. Terminate worker URLs you created; dispose cross-tab/leader coordinators on
  unload.

### 8.10 Storage schema, migration & blocked upgrades

Two version numbers - **do not conflate**:

- **Storage schema version** (`CURRENT_SCHEMA_VERSION`, currently **2**) - the IndexedDB object-store
  layout `IdbStore` opens at. A newer-than-supported on-disk version is rejected
  (`StorageVersionError`). Opening an older DB adds the `nav` store via an **additive**
  `upgradeneeded` (no existing store or data altered).
- **Manifest `schemaVersion`** (per dataset) - the record-layout version on each manifest; it travels
  with the data, not the database.

Use `CURRENT_SCHEMA_VERSION` for `new IdbStore({ databaseName, schemaVersion })`. If another tab holds
an older connection during an upgrade, `IdbStore` waits up to `blockedTimeoutMs` (default 5000) before
rejecting with `StorageBlockedError`; handle `onVersionChange` by closing your connection so the
upgrade can proceed.

### 8.11 Security & authorization fencing (SEC-01)

- **Capture-at-start, re-check-at-commit.** Long-running publish/destructive operations capture the
  authorization they began under and **re-validate it inside the atomic transaction** at the
  durable-commit boundary (`captureAuthorization` -> `OperationAuthorization`). If the grant was
  replaced/revoked mid-run, the commit aborts and the active revision is unchanged (reported
  `access-obsolete`).
- **Gate-before-storage.** Every `ScopedHub` method asserts access first; a failure never reaches storage.
- **No empty-success masking.** A denied read rejects with a typed error; adapters surface it via
  `onError` and never render it as "no items".

### 8.12 Known limits & host boundaries

- **Gate != server authorization.** See §8.1 and §6.2. The server must re-authorize every request.
- **IndexedDB is not encrypted.** At-rest encryption, if required, is a host/browser responsibility;
  Data Hub stores records as given.
- **Checksum != encryption.** Digests (`fnv1a32`, `digestChunks`) detect corruption, not tampering, and
  are not a server ETag.
- **Background scheduling is best-effort.** Idle GC ticks and leader timers run only while a tab is
  alive; a backgrounded/terminated tab does not guarantee reclaim or sync. Treat them as
  optimizations, not SLOs (use `unref`'d timers where available).

## 9 Public API & error reference

This is the complete public surface. Every item below is reachable from the package root
(`@smilodon/data-hub`) unless noted as a subpath (`./worker`) or the testing entrypoint
(`src/sync/testing.ts`). Stability tiers: **`@stable`** (SemVer-guarded), **`@provisional`** (public;
shape may tune in a minor), **`@internal`** (not supported; deep imports unsupported).

> **Stability and versioning policy.** `@stable` APIs follow SemVer: a breaking change to any `@stable`
> export requires a major version bump. `@provisional` exports are public and safe to depend on, but
> their *shape* may be tuned in a **minor** release under a **separate, documented stability policy**
> (see [`SUPPORT.md`](https://github.com/navidrezadoost/Smilodon/blob/main/packages/data-hub/SUPPORT.md))
> — they are explicitly designated experimental contracts, not SemVer-guaranteed to a major boundary.
> Do not assume provisional types are frozen across minor releases.

### 9.1 Stability summary

| Area | Tier |
| --- | --- |
| errors, types, config, environment, normalize | `@stable` |
| IdbStore, SnapshotInstaller, CURRENT_SCHEMA_VERSION, integrity helpers | `@stable` |
| AccessGate, ScopedHub, captureAuthorization | `@stable` |
| transport wire (`HostTransport`, ByteBudget, BoundedQueue, StreamDownloader), worker URL helper | `@stable` |
| WorkerBridge + worker protocol types | `@provisional` |
| bootstrap + cache reuse | `@stable` |
| search runtime | `@stable` |
| sparse viewport provider (`DataHubSparseProvider`, nav build, projections) | `@provisional` |
| sync core (state machine, coordinator, backends, policies, wire, revision, freshness, cross-tab, leader/GC) | `@stable` |
| sync ergonomics (SSE, triggers, idle-GC) | `@provisional` |
| `src/sync/testing.ts` (`MockSyncBackend`, ...) | `@testing` |

### 9.2 Foundation (errors, types, config, environment, normalize) — `@stable`

**Config**
- `resolveConfig(partial?: Partial<DataHubConfig>): DataHubConfig` - validate+freeze (§3.2). Throws `ConfigError`.
- `DEFAULT_CONFIG: DataHubConfig`, `type DataHubConfig`, `type OfflinePolicy = 'strict-online' | 'bounded-offline'`.

**Environment**
- `environment` runtime probes (see the module; `@stable`).

**Types** (`DatasetRef`, `DatasetRevision`, `DatasetKey`, `ScopeIdentity`, `SnapshotGeneration`,
`OptionKey`, `PublicationStatus`, `IntegrityMetadata`, `DatasetManifest`, `StoredRecord`, `SnapshotChunk`).

**Normalization**
- `normalize`, `normalizeString`, `policyFor`, `isPrefixMatch`, `isExactMatch`, `isIndexStale`.
- `FA_POLICY`, `AR_POLICY`, `EN_POLICY`; types `ScriptPreset`, `KafCanonical`, `NormalizationPolicy`, `NormalizedText`.

### 9.3 Persistence — `@stable`

**`IdbStore`**
```ts
new IdbStore(options: IdbStoreOptions)
```
`IdbStoreOptions`: `{ databaseName: string; schemaVersion: number; factory?: IDBFactory;
onVersionChange?: () => void; blockedTimeoutMs?: number }`.
Methods: `readPage(...)`, `streamOrdered(...)`, `listManifests(...)`, `getManifest(...)`, `getDb()`,
`getActiveManifest(ref)`, `resolveByKeys(ref, revision, keys)`, `countRecords(ref, revision)`, lifecycle.
Types: `IdbStoreOptions`, `ManifestRecord`, `PageReadOptions`, `PageReadResult`, `PageScanStats`.

**`SnapshotInstaller`**
```ts
new SnapshotInstaller(store: IdbStore, options: InstallerOptions)
```
`InstallerOptions`: `{ schemaVersion: number; onChunk?: (chunk) => void; maxDeltasPerBase?: number }`.
Methods: `install(ref, chunks, opts?)`, `applyDelta(ref, ops: DeltaOp[], opts: ApplyDeltaOptions)`,
`reclaimRetired(ref, opts?)`, `recover(ref)`, `getActive(ref)`, `listRevisions(ref)`.
- `install` returns `InstallResult` (`datasetKey`, `scopeIdentity`, `datasetRevision`,
  `snapshotGeneration`, `integrityMetadata`).
- `applyDelta` requires `ApplyDeltaOptions.baseRevision` (must equal the active revision, else
  `SyncRevisionConflictError`), optional `baseGeneration`, `checkpoint`, `etag`, and the SEC-01
  `authorization`.
Types: `InstallResult`, `InstallerOptions`, `ApplyDeltaOptions`, `DeltaApplyResult`,
`DeltaOp = { op:'upsert'; key; value } | { op:'delete'; key }`, `ReclaimStatus`, `ReclaimOptions`,
`ReclaimResult`, `RevisionDescriptor`.

**Schema & integrity:** `CURRENT_SCHEMA_VERSION`; `fnv1a32`, `digestChunk`, `digestChunks`, `stableStringify`.

### 9.4 Access gate & authorization — `@stable`

**`AccessGate`**
```ts
new AccessGate(options?: AccessGateOptions)
```
Methods: `unlock(scopeIdentity, epoch)`, `rearm(scopeIdentity, epoch)`, `lock()`, `revoke()`,
`currentState(): AccessState`, `currentGrant(): AccessGrant | null`, `allows(scopeIdentity): boolean`,
`assertAccess(scopeIdentity): AccessGrant`.
Types: `AccessGrant`, `AccessState = 'locked' | 'unlocked' | 'revoked'`, `AccessGateOptions`.

**`ScopedHub`** — the gate-enforced data facade.
```ts
new ScopedHub(gate: AccessGate, store: IdbStore, installer: SnapshotInstaller)
```

| Method | Returns | Notes |
| --- | --- | --- |
| `getActiveManifest(ref)` | `ManifestRecord \| null` | gated |
| `resolveByKeys(ref, revision, keys)` | `Map<OptionKey, unknown>` | gated; hydrates specific keys |
| `countRecords(ref, revision)` | `number` | gated |
| `readPage(ref, revision, { limit, afterKey?, prefix? })` | `{ records, nextCursor }` | cursor-disjoint pages |
| `readPageWithStats(ref, revision, { limit, afterKey?, prefix?, scanBudget?, onStats? })` | same | per-call telemetry |
| `installSnapshot(ref, chunks)` | `InstallResult` | atomic publish; SEC-01 |
| `recover(ref)` | `number` | recover staged after crash |
| `reclaimRetired(ref, opts?)` | `ReclaimResult` | bounded GC; SEC-01 |
| `listRevisions(ref)` | `RevisionDescriptor[]` | diagnostic |
| `streamOrdered(ref, revision, pageSize?)` | `AsyncGenerator<{ optionKey, value }>` | key order |
| `readNavProjection(ref, revision, fingerprint)` | `NavProjectionRecord \| null` | gated |
| `writeNavProjection(ref, revision, fingerprint, data)` | `boolean` | live-guarded write |
| `writeNavProjectionUnchecked(...)` | `void` | internal/maintenance |
| `gcNavProjections(ref, keepRevision)` | `number` | GC stale projections |

**`captureAuthorization(gate, scopeIdentity)`** + types `OperationAuthorization`,
`OperationAuthorizationSnapshot` (SEC-01 async-op boundary).

### 9.5 Transport & worker — `@stable` (wire) / `@provisional` (worker bridge)

- `HostTransport` (interface: `request(req): Promise<TransportResponse>`), `ChunkSource`,
  `TransportRequest`, `TransportResponse`.
- `ByteBudget(capacity)` - `acquire(n, signal?)`, `release(n)`, `used`, `available`.
- `BoundedQueue`, `StreamDownloader(options)`, `createHttpChunkSource(options)` + option types.
- `WorkerBridge` + `WorkerBridgeOptions`, `WorkerLike` — **`@provisional`**.
- Worker protocol types `WorkerRequest`, `WorkerResponse`, `WorkerRequestType`, `WorkerSuccess`,
  `WorkerFailure`, `WorkerChunkMessage` — **`@provisional`**.
- `dataHubWorkerUrl(): URL | null` - ESM-only helper for the packaged `./worker`.
- Subpath `@smilodon/data-hub/worker` exports `dist/worker.mjs` (module worker).

### 9.6 Bootstrap & cache reuse — `@stable`

- `bootstrap(ref, options: BootstrapOptions, opts?: { refresh?; signal? }): Promise<BootstrapResult>`.
- `decideReuse(ageMs, config, { refresh?, hasValidator? }): BootstrapDecision`.
- `getCachedManifest(deps, ref)`, `lastGoodRevision(cached)`, `manifestProbeUrl(ref)`.
- `authoritativeValidator(manifest)` (internal helper for ETag trust - delta revisions return `null`).
- Types: `BootstrapOutcome`, `BootstrapDecision`, `BootstrapOptions`, `BootstrapResult`,
  `CachedManifest`, `SnapshotProvider`.

### 9.7 Search — `@stable`

- `createHubSearch(hub: ScopedHub, options?: HubSearchOptions): HubSearch`.
- `HubSearch`: `{ registry: IndexRegistry; policy: NormalizationPolicy; identityFor(ref, revision): IndexIdentity }`.
- Engines: `indexeddbRangeEngine`, `createWorkerScanEngine({ workerFactory })`,
  `createModuleScanWorkerFactory(node)`.
- `IndexRegistry`, `sameIdentity`, `rowKeys`, `policyId`; SPI types (`SearchEngineAdapter`,
  `SearchIndex`, `SearchCapabilities`, `SearchQueryOptions`, ...).
- `HubSearchOptions`: `{ engines?, defaultEngine?, maxIndexes?, preset?, policy? }`. `registry.query(identity, { query, limit, match })`.

### 9.8 Sparse viewport provider — `@provisional`

- `DataHubSparseProvider` implements `ViewportDataSource`:
  - `new DataHubSparseProvider({ hub, ref, config?, buildPolicy?, defaultQuery?, navWorkerFactory?, serializablePredicates? })`.
  - Methods: `openQuery(options?)`, `release(id)`, `getCounts(id, signal?)`, `getRows(id, { offset, limit }, signal?)`,
    `locateOption(id, key, signal?)`, `navigationIndex(id)`, `dataHubNavigationIndex(id)`, `lastBuildReport()`.
- `DataHubNavigationIndex`, `toP04S1NavigationIndex`.
- Projection/build: `buildNavProjection`, `createPhasedBuild`, `buildNavProjectionOffThread`,
  `createModuleNavWorkerFactory`, `fingerprintOf`, `readNavProjection`, `writeNavProjection`,
  `writeNavProjectionIfLive`, `classifyNavWrite`, `gcNavProjections`.
- Structural contract types: `ViewportRow`, `QuerySnapshot`, `RowWindow`, `RowRange`, `ViewportCounts`,
  `NavigationIndex`, `ViewportDataSource`, `SparseViewportDataSource`, `OptionLocation`, `OpenQueryOptions`.
- Errors: `StaleSnapshotError`, `ViewportAbortedError`, `InvalidRangeError`, `WindowLengthError`;
  helpers `clampRowRange`, `throwIfAborted`, `MAX_WINDOW_LIMIT`.

**Core counterpart** (`@smilodon/core/sparse`): `SparseViewportController` (options `dataSource`,
`geometry`, `overscan?`, `estimatedRowHeight?`, `viewportHeight?`, `scrollTop?`, `onWindowChange?`;
methods `attachSnapshot`, `seekToRow`, `seekToOffset`, `setSelectedKeys`, `isSelected`,
`selectedRowsInWindow`, `disconnect`, `isDisposed`, `logicalCount`, `totalHeight`, `rowAtOffset`,
`offsetOfRow`, `captureAnchor`, `getWindow`), `FixedHeightGeometry`, other geometries, `SparseNavigator`.

### 9.9 Synchronization — `@stable` (core) / `@provisional` (SSE, triggers, idle-GC)

**Coordinator & state machine**
- `new SyncCoordinator(options: SyncCoordinatorOptions)` - options: `gate`, `resolveStrategy`,
  `now?`, `postPublishGc?`, `onPostPublishGc?`, `maxRetries?`, `backoff?`, `sleep?`.
- Methods: `sync(identity, { signal? }): Promise<SyncResult>`, `state`, `isDisposed`,
  `onTransition(fn)`, `seedCommitted(identity, revision)`, `freshness(identity, { stale? })`,
  `cancelAll()`, `dispose()`, `whenGcIdle()`.
- `SyncStateMachine`; types `SyncState`, `TransitionEvent`, `SyncStateListener`.

**Identity & results**
- `syncIdentityKey(id)`, `refSyncIdentityKey(...)`.
- Types: `SyncIdentity`, `SyncIdentityInput`, `SyncPolicyKind`, `SyncOutcomeKind`, `SyncResult`,
  `SyncCommitResult`, `SyncNoChangeResult`, `SyncAccessBlockedResult`, `SyncFailedResult`,
  `FreshnessState`, `SyncRequestContext`, `DatasetDefinitionVersion`, `SyncStrategy`,
  `StrategyRunContext`, `StrategyOutcome`.

**Backends**
- `HostTransportBackend` (`new HostTransportBackend({ transport, definitionVersion, baseUrl? })`)
  implementing `SyncBackend`.
- Interfaces: `SyncBackend`, `SyncCheckpoint`, `SnapshotResponse`, `ConditionalResponse`,
  `IncrementalResponse`, `IncrementalChanges`, `IncrementalOp`, `VersionedDeltaResponse`, `VersionedDeltaOp`.

**Policies** (see §7)
- `SnapshotOncePolicy`, `SnapshotTtlPolicy`, `ConditionalSnapshotPolicy`, `IncrementalSincePolicy`,
  `VersionedDeltaPolicy`, `makePolicy(config, deps)`, `makeStrategyResolver(deps, resolveConfig)`.
- Types: `PolicyDeps`, `PolicyConfig`, `PolicyResolver`, `SnapshotOnceOptions`, `SnapshotTtlOptions`,
  `ConditionalSnapshotOptions`, `IncrementalSinceOptions`, `VersionedDeltaOptions`.

**Wire protocol** (see §6.4)
- `PROTOCOL_VERSION`, `HEADERS`, `snapshotPath`, `incrementalPath`, `deltaPath`.
- `validateEnvelope`, `validateSnapshotBody`, `validateChangesBody`, `validateDeltaBody`,
  `validateNoChangeBody`, `validateResyncBody`, `chunksFromWire`.
- Types: `WireRecord`, `WireChangeOp`, `WireSnapshotBody`, `WireChangesBody`, `WireDeltaBody`,
  `WireNoChangeBody`, `WireResyncBody`, `WireBody`.

**Revision consistency, freshness, cross-tab, leader/GC**
- `RevisionTracker`, `RevisionChangedSignal`, `IncompatibleRevisionError`, `assertRevisionMatches`,
  `assertConsistentRevisions`; `FreshnessMonitor`, `assessFreshness`, `accessStatus`.
- `TabLocks`, `RevisionChannel`, `LeaseRegistry`, `CrossTabCoordinator`, `createCrossTab`.
- `LeaderStateMachine`, `LeaderEpoch`, `LeaderCoordinator`, `StaleLeadershipError`, `NotLeaderError`,
  `createLeaderCoordinator`, `runLeaderGc`, `createLeaderGatedGcHook`.
- **`@provisional`:** `ServerSentNotifications`, `parseChangeNotification`, `CHANGE_EVENT_NAME`;
  `SyncTriggerScheduler`, `identityToRef`, `observeRevisionOnCommit`; `IdleGcScheduler`,
  `createIdleGcScheduler`.

### 9.10 Testing entrypoint — `@testing`

`src/sync/testing.ts` exports `MockSyncBackend`, `mockNetworkError`, `truncatedSnapshotOutcome` and
their types. **Not** re-exported from the package root; import from the testing sub-path only. Mock
code must never enter a production import graph.

### 9.11 Error reference

All errors extend `DataHubError` and carry a stable `code` (`DataHubErrorCode`). Branch on `code`, not
on message text. `DataHubError.isDataHubError(e)` is a type guard.

**Foundation & storage**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `CONFIG_INVALID` | `ConfigError` | Bad config value (`details.field`). | No | Fix the value passed to `resolveConfig`. |
| `ENVIRONMENT_UNSUPPORTED` | `EnvironmentError` | Runtime lacks a required capability (e.g. IndexedDB). | No | Provide a supported runtime / polyfill. |
| `STORAGE_VERSION_MISMATCH` | `StorageVersionError` | On-disk DB newer than supported. | No | Use matching `CURRENT_SCHEMA_VERSION` / migrate. |
| `STORAGE_QUOTA_EXCEEDED` | `StorageQuotaError` | IndexedDB quota hit. | Yes (after freeing) | Reclaim revisions; request persistence. |
| `STORAGE_BLOCKED` | `StorageBlockedError` | Upgrade blocked by another connection. | Yes | Close other tabs/connections; retry. |
| `STORAGE_CORRUPT` | `StorageCorruptError` | Stored data failed structural checks. | No | Discard DB / resync. |
| `SNAPSHOT_INVALID` | `SnapshotInvalidError` | Malformed snapshot input. | No | Fix the producer. |
| `SNAPSHOT_INTEGRITY` | `SnapshotIntegrityError` | Digest/record-count mismatch. | Yes (re-download) | Re-acquire the snapshot. |
| `SNAPSHOT_STALE_GENERATION` | `StaleGenerationError` | Obsolete in-flight publish. | No | Drop; a newer publish wins. |
| `PUBLICATION_ABORTED` | `PublicationAbortedError` | Publish aborted mid-run (e.g. re-armed). | Yes | Re-run under the current grant. |
| `RECORD_NOT_FOUND` | `RecordNotFoundError` | Missing key in a live revision. | No | Data inconsistency; resync. |
| `REVISION_UNAVAILABLE` | `RevisionUnavailableError` | Pinned revision was reclaimed (ADR-014). | No | Reconcile to active revision. |
| `SCAN_BUDGET_EXCEEDED` | `ScanBudgetExceededError` | Overlay page hit `scanBudget` before a full page. | Yes | Resume from `nextCursor` / raise budget. |

**Transport**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `TRANSPORT_FAILED` | `TransportError` | Transport returned an error response. | Maybe | Retry via policy backoff. |
| `TRANSPORT_ABORTED` | `TransportAbortedError` | Request aborted via `AbortSignal`. | No (expected) | Ignore on cancellation. |
| `BACKPRESSURE_EXCEEDED` | `BackpressureError` | In-flight/queue ceiling exceeded. | Yes | Wait; the budget frees as chunks flush. |
| `WORKER_FAILED` | `WorkerError` | Worker crashed/failed. | Yes | Fall back to main-thread path. |

**Access**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `ACCESS_DENIED` | `AccessDeniedError` | Gate locked / missing scope. | After unlock | `gate.unlock(scope, epoch)`. |
| `SCOPE_MISMATCH` | `ScopeMismatchError` | Ref scope != unlocked scope. | After re-scope | Re-scope the gate for the tenant. |
| `REVOCATION` | `RevokedError` | Gate revoked. | After re-arm | `gate.rearm(scope, greaterEpoch)`. |

**Synchronization**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `SYNC_PROTOCOL` | `SyncProtocolError` | Server response violates the wire protocol. | No | Fix server / fall back to full snapshot. |
| `SYNC_REVISION_CONFLICT` | `SyncRevisionConflictError` | Delta base incompatible with committed. | No | Full resync snapshot. |
| `SYNC_CHECKPOINT_INVALID` | `SyncCheckpointInvalidError` | Checkpoint missing/unparseable/foreign. | No | Full snapshot to reset checkpoint. |
| `SYNC_GAP` | `SyncGapError` | Gap in a delta stream. | No | Full resync snapshot. |
| `SYNC_CANCELLED` | `SyncCancelledError` | Cancelled (abort/supersede/dispose). | No (expected) | Ignore. |
| `SYNC_ACCESS_BLOCKED` | `SyncAccessBlockedError` | 401/403; auth unavailable. | After re-auth | Re-authenticate; retry. |
| `SYNC_NETWORK` | `SyncNetworkError` | Network/transport failure during sync. | Yes | Retried with backoff automatically. |
| `SYNC_BACKOFF_EXHAUSTED` | `SyncBackoffExhaustedError` | Retry budget exhausted. | Later | Retry after a longer delay. |
| `SYNC_DISPOSED` | `SyncDisposedError` | Coordinator disposed. | No | Recreate a coordinator. |

**Sparse (structural contract)**

| Error | Meaning | Recovery |
| --- | --- | --- |
| `StaleSnapshotError` | Snapshot's pinned revision is no longer active, or an explicit non-active revision was requested. | Re-`openQuery`. |
| `ViewportAbortedError` | A window read was aborted (newer generation superseded it). | None (expected). |
| `InvalidRangeError` | `getRows` range had a bad offset/limit. | Pass a non-negative integer offset and positive limit. |
| `WindowLengthError` | Requested window exceeds `MAX_WINDOW_LIMIT`. | Reduce `limit`. |

> **Sparse access errors unify with the gate.** A denied sparse read surfaces as the shared
> `AccessDeniedError` (`code: 'ACCESS_DENIED'`), so you branch on ONE access-denied type across paged
> and sparse paths.

## 10 Recipes, troubleshooting & FAQ

### 10.1 Recipes (10)

**R1 — Standalone paged read into any Select (Mode A).**
```ts
async function loadPage(hub: ScopedHub, ref: DatasetRef, revision: DatasetRevision) {
  const page = await hub.readPage(ref, revision, { limit: 50 });
  const items = page.records.map((r) => ({ value: r.optionKey, label: r.optionKey }));
  select.setItems(items); // replacement model: pass ALL items
}
```

**R2 — Worker-backed search.**
```ts
const scan = createWorkerScanEngine({
  workerFactory: createModuleScanWorkerFactory(new URL('@smilodon/data-hub/worker', import.meta.url)),
});
const search = createHubSearch(hub, { engines: [scan], defaultEngine: 'worker-scan' });
const hits = await search.registry.query(search.identityFor(ref, revision), { query: 'acme', limit: 20, match: 'prefix' });
```

**R3 — Conditional revalidation on boot.**
```ts
const { decision, revision } = await bootstrap(ref, { hub, config, transport, provider });
if (decision.outcome === 'refused') showOfflineBanner();
```

**R4 — Incremental sync loop.**
```ts
const result = await coordinator.sync({ scopeIdentity: 'tenant-42', datasetKey: 'orders', definitionVersion: 'v3' });
if (result.kind === 'committed') revision = result.datasetRevision;
```

**R5 — Sparse deep-scroll (Mode C).**
```ts
const snap = await provider.openQuery();
controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
await controller.seekToRow(250_000);
```

**R6 — Logout / tenant switch.**
```ts
async function switchTenant(next: string, epoch: number) { gate.lock(); gate.unlock(next, epoch); }
async function logout() { gate.revoke(); }
```

**R7 — Bound memory with a scan budget + resume.**
```ts
try {
  return await hub.readPageWithStats(ref, revision, { limit: 100, scanBudget: 5_000 });
} catch (e) {
  if (e instanceof ScanBudgetExceededError) return hub.readPage(ref, revision, { limit: 100, afterKey: e.details?.nextCursor });
  throw e;
}
```

**R8 — React adapter (Mode B).**
```tsx
const { items, onSearch, onLoadMore } = useDataHubSelect({ hub, ref, revision });
return <Select items={items} searchable onSearch={onSearch} onLoadMore={onLoadMore} />;
```

**R9 — Reclaim obsolete revisions.**
```ts
await hub.reclaimRetired(ref, { retentionMs: 60_000 });
```

**R10 — Guard a long install against revoke (SEC-01).**
```ts
try {
  await hub.installSnapshot(ref, chunks);
} catch (e) {
  if (e instanceof PublicationAbortedError) { /* grant changed mid-publish; previous revision intact */ }
}
```

### 10.2 Framework integration (complete apps)

This subsection shows **complete, runnable-shaped** applications for each supported framework. Every
app performs the same lifecycle against one dataset:

1. build the shared Data Hub objects (**init**),
2. read the pinned **dataset revision** (page 1),
3. **bind** items into `Select`,
4. handle **loading** and **error**,
5. handle **selection**,
6. **refresh** on a new revision,
7. **mount/unmount** and clean up (dispose workers/coordinator, cancel in-flight reads).

**Integration mode per framework.** Mode A/B use the existing Select packages directly:
`@smilodon/react` (+ `@smilodon/data-hub-react`), `@smilodon/vanilla` (+ `@smilodon/data-hub-vanilla`),
and `@smilodon/vue` / `@smilodon/svelte` / `@smilodon/solid` (Mode A, paged `items`). **Mode C is a
different contract**: it is an **application-owned rendering-host** — you own the scroll DOM and render
`SparseViewportController`'s materialized `window.rows` yourself (see §6.7). Mode C is **not** a drop-in
sparse binding for every existing Select adapter; it only applies where you build the scroll host and
the viewport around `DataHubSparseProvider`.

> **Scope.** `@smilodon/angular` is present and published (Angular 21 only; its historical discontinuation notice is superseded), but it has no Data Hub adapter. React Native is **outside the supported
> IndexedDB runtime scope** (it does not provide a browser IndexedDB + DOM worker environment). Both are
> intentionally omitted.

#### 10.2.1 Shared Data Hub initialization

All five apps reuse the same explicitly defined initialization. This is the **only** Data-Hub-specific
code; the framework examples below import `createDataHub` and the per-framework `Select` component.

```ts
import {
  AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION,
  resolveConfig,
} from '@smilodon/data-hub';
import type { DatasetRef, DatasetRevision } from '@smilodon/data-hub';

export interface DataHub {
  readonly hub: ScopedHub;
  readonly gate: AccessGate;
  readonly ref: DatasetRef;
  readonly config: ReturnType<typeof resolveConfig>;
  /** Read one page pinned to `revision`. */
  page(revision: DatasetRevision, afterKey?: string): Promise<{ items: { value: string; label: string }[]; nextCursor: string | null }>;
  dispose(): void;
}

export function createDataHub(scopeIdentity: string, datasetKey: string): DataHub {
  const config = resolveConfig({ databaseName: 'app-data', offlinePolicy: 'strict-online' });
  const store = new IdbStore({ databaseName: config.databaseName, schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  const ref: DatasetRef = { datasetKey, scopeIdentity };

  // Unlock after your backend authorizes (epoch must strictly increase).
  gate.unlock(scopeIdentity, 1);

  return {
    hub, gate, ref, config,
    async page(revision, afterKey) {
      const res = await hub.readPage(ref, revision, { limit: 50, afterKey });
      const items = res.records.map((r) => ({ value: String(r.optionKey), label: String(r.optionKey) }));
      return { items, nextCursor: res.nextCursor ?? null };
    },
    dispose() { gate.revoke(); },
  };
}
```

The apps below assume a `revision` known to the host (e.g. from `hub.installSnapshot(...)` or a prior
`bootstrap` — see §8.2). Each demonstrates loading/error/selection/refresh/cleanup explicitly.

#### 10.2.2 Vanilla / Web Components (Mode A + Mode B)

Exact install and compatible versions:

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/vanilla@^1.13.0
npm install @smilodon/data-hub-vanilla@^1.0.0   # optional Mode B (attachDataHubSelect)
```

Mode A — page the gated hub and call `setItems` (the `@smilodon/vanilla` element is replacement-model):

```ts
import { createSelect, setItems, setError } from '@smilodon/vanilla';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

export function mountVanilla(container: HTMLElement, revision: DatasetRevision) {
  const dh = createDataHub('tenant-42', 'customers');
  let selected: string | undefined;
  let disposed = false;

  const element = createSelect({
    items: [],
    searchable: true,
    placeholder: 'Search customers…',
    onChange: (value) => { selected = String(value); },       // selection handling
  });
  container.appendChild(element);

  const setBusy = (busy: boolean) => element.setAttribute('aria-busy', String(busy));

  async function load(rev: DatasetRevision) {
    setBusy(true);
    try {
      const { items } = await dh.page(rev);                    // dataset + revision access
      if (disposed) return;
      setItems(element, items);                                // Select binding (replacement model)
    } catch (err) {
      if (!disposed) setError(element, `Failed to load: ${(err as Error).message}`); // error handling
    } finally {
      if (!disposed) setBusy(false);                           // loading state
    }
  }

  void load(revision);

  return {
    get selected() { return selected; },
    refresh(next: DatasetRevision) { void load(next); },       // revision refresh
    unmount() {                                                // mount/unmount + cleanup
      disposed = true;
      dh.dispose();
      element.remove();
    },
  };
}
```

Mode B — let the adapter own paging via `attachDataHubSelect`:

```ts
import { createDataHubItemSource, attachDataHubSelect, type SelectHost } from '@smilodon/data-hub-vanilla';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createSelect, setItems, setError } from '@smilodon/vanilla';
import { createDataHub } from './shared-init';

export function mountVanillaModeB(container: HTMLElement, revision: DatasetRevision) {
  const dh = createDataHub('tenant-42', 'customers');
  const element = createSelect({ items: [], searchable: true, infiniteScroll: true });

  // Adapt the vanilla element to the `SelectHost` interface the adapter expects. `setItems` is
  // replacement-model, so the adapter re-sends the full accumulated list on every update.
  const host: SelectHost = {
    setItems: (items) => setItems(element, items),
    addEventListener: (type, listener) => element.addEventListener(type, listener as EventListener),
    removeEventListener: (type, listener) => element.removeEventListener(type, listener as EventListener),
  };

  const source = createDataHubItemSource({ hub: dh.hub, ref: dh.ref });
  source.refresh(revision); // pin the source to `revision`
  const binding = attachDataHubSelect({
    host,
    source,
    onPage: () => element.setAttribute('aria-busy', 'false'),
    onError: (err) => setError(element, `Load failed: ${(err as Error).message}`), // error handling
  });
  container.appendChild(element);
  return { binding, unmount() { binding.detach(); dh.dispose(); element.remove(); } };
}
```

#### 10.2.3 React (Mode A + Mode B)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/react@^1.16.0 @smilodon/data-hub-react@^1.0.0 react@>=18
```

Mode B with the `useDataHubSelect` hook (drives `onSearch`/`onLoadMore`):

```tsx
import { useEffect, useMemo, useState } from 'react';
import { Select } from '@smilodon/react';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

export function CustomersSelect({ revision }: { revision: DatasetRevision }) {
  const dh = useMemo(() => createDataHub('tenant-42', 'customers'), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => dh.dispose(), [dh]);                  // cleanup on unmount

  const { items, onSearch, onLoadMore, loading, error: loadError } = useDataHubSelect({
    hub: dh.hub, ref: dh.ref, revision,                         // dataset + revision access + refresh
    onError: (e) => setError((e as Error).message),             // error handling
  });

  useEffect(() => { if (loadError) setError((loadError as Error).message); }, [loadError]);

  return (
    <>
      <Select
        items={items}                                           // Select binding
        searchable
        loading={loading}                                       // loading state
        error={error ? true : undefined}
        value={selected ?? undefined}
        onChange={(v) => setSelected(String(v))}                 // selection handling
        onSearch={onSearch}
        onLoadMore={onLoadMore}
      />
      {error && <p role="alert">{error}</p>}
    </>
  );
}
```

#### 10.2.4 Vue 3 (Mode A, SFC)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/vue@^1.13.0 vue@>=3.3
```

`CustomersSelect.vue` — an actual Vue 3 Single-File Component:

```vue
<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { Select } from '@smilodon/vue';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

const props = defineProps<{ revision: DatasetRevision }>();

const dh = createDataHub('tenant-42', 'customers');
const items = ref<{ value: string; label: string }[]>([]);
const selected = ref<string | number>('');
const loading = ref(false);
const error = ref<string | null>(null);

async function load(rev: DatasetRevision) {
  loading.value = true;
  error.value = null;
  try {
    const res = await dh.page(rev);          // dataset + revision access
    items.value = res.items;                 // Select binding
  } catch (e) {
    error.value = (e as Error).message;      // error handling
  } finally {
    loading.value = false;                   // loading state
  }
}

watch(() => props.revision, (rev) => void load(rev), { immediate: true }); // revision refresh

onBeforeUnmount(() => dh.dispose());         // mount/unmount cleanup
</script>

<template>
  <!-- selection handling: v-model binds the selection back into `selected` -->
  <Select
    v-model="selected"
    :items="items"
    searchable
    :error="error !== null"
    placeholder="Search customers…"
  />
  <p v-if="loading">Loading…</p>
  <p v-else-if="error" role="alert">{{ error }}</p>
</template>
```

#### 10.2.5 Svelte 5 (Mode A, actual component)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/svelte@^2.3.0 svelte@>=5
```

`CustomersSelect.svelte` — an actual Svelte 5 component using runes:

```svelte
<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { Select } from '@smilodon/svelte';
  import type { DatasetRevision } from '@smilodon/data-hub';
  import { createDataHub } from './shared-init';

  let { revision }: { revision: DatasetRevision } = $props();

  const dh = createDataHub('tenant-42', 'customers');
  let items = $state<{ value: string; label: string }[]>([]);
  let selected = $state<string | number>('');
  let loading = $state(false);
  let error = $state<string | null>(null);

  async function load(rev: DatasetRevision) {
    loading = true;
    error = null;
    try {
      const res = await dh.page(rev);        // dataset + revision access
      items = res.items;                     // Select binding
    } catch (e) {
      error = (e as Error).message;          // error handling
    } finally {
      loading = false;                       // loading state
    }
  }

  $effect(() => { void load(revision); });   // revision refresh (re-runs when `revision` changes)

  onMount(() => {});
  onDestroy(() => dh.dispose());             // mount/unmount cleanup
</script>

<Select
  bind:value={selected}
  {items}
  searchable
  error={error !== null}
  placeholder="Search customers…"
/>
{#if loading}<p>Loading…</p>{:else if error}<p role="alert">{error}</p>{/if}
```

#### 10.2.6 SolidJS (Mode A, actual TSX)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/solid@^1.13.0 solid-js@>=1.8
```

`CustomersSelect.tsx` — an actual Solid component using signals:

```tsx
import { createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { Select } from '@smilodon/solid';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

export function CustomersSelect(props: { revision: DatasetRevision }) {
  const dh = createDataHub('tenant-42', 'customers');
  const [items, setItems] = createSignal<{ value: string; label: string }[]>([]);
  // `SelectValue` is `string | number | Array<string | number>`; mirror it so `value`/`onChange` typecheck.
  const [selected, setSelected] = createSignal<string | number | Array<string | number>>('');
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function load(rev: DatasetRevision) {
    setLoading(true);
    setError(null);
    try {
      const res = await dh.page(rev);        // dataset + revision access
      setItems(res.items);                   // Select binding
    } catch (e) {
      setError((e as Error).message);        // error handling
    } finally {
      setLoading(false);                     // loading state
    }
  }

  // revision refresh — tracks props.revision
  createEffect(() => { void load(props.revision); });

  onMount(() => {});
  onCleanup(() => dh.dispose());             // mount/unmount cleanup

  return (
    <>
      <Select
        items={items()}
        value={selected()}
        onChange={(v) => setSelected(v)}     // selection handling
        searchable
        placeholder="Search customers…"
      />
      {loading() ? <p>Loading…</p> : error() ? <p role="alert">{error()}</p> : null}
    </>
  );
}
```

> **Mode C note (all frameworks).** None of the examples above is a Mode C binding. For windowed
> virtualization you construct `new DataHubSparseProvider({ hub, ref, ... })` (§6.7) and render
> `SparseViewportController`'s windowed `onWindowChange` rows in **your own** scroll container. That is
> an application-owned rendering-host contract, available on `@smilodon/core@1.25.0+` with `./sparse`,
> not a prop on the Select adapters.

### 10.3 Upgrading

- **Core `1.24.1` -> `1.25.0`** is an **additive** bump; the root `.` export is byte-for-byte
  unchanged. It unlocks the sparse viewport (Mode C). No code changes needed to keep Modes A/B.
- **Data Hub `1.0.0`** is GA; the surface here is what ships. The worker bridge/protocol and the
  sparse provider are `@provisional` (shape may tune in a minor) but stable to depend on.
- **Storage schema** upgrades are additive (`nav` store); you do not migrate data by hand - reopen at
  `CURRENT_SCHEMA_VERSION`.

### 10.4 Performance notes

- Reads are revision-pinned and cursor-disjoint; `streamOrdered` never materializes the full set.
- Sparse navigation answers deep ordinals from a projection (O(1)/O(log n)); the projection build is
  O(N) once per `(revision, fingerprint)` and runs off-thread when you supply a worker factory.
- For very large data, keep `downloadConcurrency`/`maxInFlightBytes` modest; use `bounded-offline` with
  a realistic `maxStalenessMs` to avoid re-downloads.

### 10.5 Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `AccessDeniedError` | Gate locked. | `gate.unlock(scope, epoch)`. |
| `RevokedError` | Logged out. | `gate.rearm(scope, greaterEpoch)`. |
| `ScopeMismatchError` | Ref scope != unlocked scope. | Re-scope the gate for the active tenant. |
| `ConfigError` on start | Invalid `DataHubConfig` field. | Read `e.details.field`; fix the value. |
| `StorageVersionError` | DB opened at a newer schema. | Use the matching `CURRENT_SCHEMA_VERSION`/migration. |
| `StorageBlockedError` | Another tab holds the DB during upgrade. | Close other connections; retry. |
| `StaleSnapshotError` (sparse) | Active revision advanced / scope switched. | Re-`openQuery` under the new state. |
| Stale projection (disabled/filter ignored) | Fingerprint does not cover predicates. | Give each variant a distinct `presentation`. |
| `ScanBudgetExceededError` | Overlay page budget too small. | Resume from `nextCursor` or raise `scanBudget`. |
| Worker never runs | URL not resolved. | Use the `./worker` subpath or `dataHubWorkerUrl()`; else fall back to `indexeddb-range`. |
| `SyncAccessBlockedError` | Server returned 401/403. | Re-authenticate in your `HostTransport`. |
| `SyncBackoffExhaustedError` | Network kept failing. | Retry later; raise `maxRetries`. |
| `DataHubSparseProvider` "not exported" | Its package `@smilodon/data-hub` is not installed, or you imported it from `@smilodon/core`. `DataHubSparseProvider` is exported by **`@smilodon/data-hub`** (this package); it is *not* a Core export. | Import `DataHubSparseProvider` from `@smilodon/data-hub`. If `SparseViewportController` is also missing, the separate Core `./sparse` subpath is absent — use `@smilodon/core@1.25.0+` or Modes A/B. These are two independent package contracts. |

### 10.6 FAQ

**Do I need `@smilodon/core`?** Only for Mode C (sparse viewport). Modes A/B need only
`@smilodon/data-hub` (+ an adapter for Mode B).

**Does Data Hub make network requests itself?** No. It only calls your `HostTransport`; you own all
HTTP, credentials, and authorization decisions.

**Is my data encrypted?** No. IndexedDB stores records as given; at-rest encryption is a host/browser
responsibility.

**Is the gate a security boundary?** No. It is a client-side session-drop detector; your server must
re-authorize every request.

**Can two selects share one hub?** Yes. One `IdbStore`/`ScopedHub` serves many `DatasetRef`s; each has
its own revision stream, cache and nav projection.

**Which sync policy should I start with?** `conditional-snapshot` if your server supports ETags;
`snapshot-once` for immutable reference data; `incremental-since`/`versioned-delta` for change-heavy
data (see §7).

## 11 Coverage matrix

This matrix is **source-derived**: it enumerates every `DataHubConfig` field (`src/config.ts`), every
error code (`src/errors.ts`), every policy kind, every framework, and the lifecycle topics, and points
each to a **concrete anchor** in this README. The public-API inventory below derives from `src/index.ts`
(star exports of `errors`, `types`, `config`, `environment`, `search`, `sparse`, `sync` plus the named
exports) and `SUPPORT.md`. Any unexplained identifier should be resolvable by re-running:

```sh
grep -nE 'export (function|class|const|type|interface)' packages/data-hub/src/index.ts
node -e "console.log(Object.keys(require('./packages/data-hub/src/config.ts')))"
```

### 11.1 Config field -> section

| Config field | Section |
| --- | --- |
| `databaseName` | [§5 ](#5-configuration-reference) |
| `schemaVersion` | [§5 ](#5-configuration-reference), [§8.10 ](#810-storage-schema-migration--blocked-upgrades) |
| `accessMode` | [§5 ](#5-configuration-reference), [§8.1 ](#81-the-access-gate-sessions-lock-revoke-re-arm) |
| `maxChunkBytes` | [§5 ](#5-configuration-reference), [§6.6 ](#66-downloading-a-snapshot-streaming--backpressure) |
| `maxInFlightBytes` | [§5 ](#5-configuration-reference), [§6.6 ](#66-downloading-a-snapshot-streaming--backpressure) |
| `maxQueuedChunks` | [§5 ](#5-configuration-reference) |
| `downloadConcurrency` | [§5 ](#5-configuration-reference) |
| `eagerAcquire` | [§5 ](#5-configuration-reference), [§8.2 ](#82-cold-start--warm-cache-bootstrap) |
| `offlinePolicy` | [§5 ](#5-configuration-reference), [§8.3 ](#83-offline-policies) |
| `maxStalenessMs` | [§5 ](#5-configuration-reference), [§8.3 ](#83-offline-policies) |

### 11.2 Export group -> section

| Export group (`src/index.ts`) | Section |
| --- | --- |
| `errors`, `types`, `config`, `environment`, `normalize` | [§9.2 ](#92-foundation-errors-types-config-environment-normalize--stable) |
| `IdbStore`, `SnapshotInstaller`, `CURRENT_SCHEMA_VERSION`, integrity helpers | [§9.3 ](#93-persistence--stable) |
| `AccessGate`, `ScopedHub`, `captureAuthorization` | [§9.4 ](#94-access-gate--authorization--stable) |
| `HostTransport`, `ByteBudget`, `BoundedQueue`, `StreamDownloader`, `createHttpChunkSource`, `WorkerBridge`, `dataHubWorkerUrl` | [§9.5 ](#95-transport--worker--stable-wire--provisional-worker-bridge) |
| `bootstrap`, `decideReuse`, `getCachedManifest`, `lastGoodRevision`, `manifestProbeUrl` | [§9.6 ](#96-bootstrap--cache-reuse--stable) |
| `createHubSearch`, engines, registry | [§9.7 ](#97-search--stable) |
| `DataHubSparseProvider`, nav build/projection | [§9.8 ](#98-sparse-viewport-provider--provisional) |
| sync: `SyncCoordinator`, policies, `HostTransportBackend`, wire, leader/GC, cross-tab | [§9.9 ](#99-synchronization--stable-core--provisional-sse-triggers-idle-gc) |
| `src/sync/testing.ts` | [§9.10 ](#910-testing-entrypoint--testing) |

### 11.3 Error code -> section

Every `DataHubErrorCode` is documented in [§9.11 ](#911-error-reference). Mapping:

- Foundation/storage: `CONFIG_INVALID`, `ENVIRONMENT_UNSUPPORTED`, `STORAGE_VERSION_MISMATCH`,
  `STORAGE_QUOTA_EXCEEDED`, `STORAGE_BLOCKED`, `STORAGE_CORRUPT`, `SNAPSHOT_INVALID`,
  `SNAPSHOT_INTEGRITY`, `SNAPSHOT_STALE_GENERATION`, `PUBLICATION_ABORTED`, `RECORD_NOT_FOUND`,
  `REVISION_UNAVAILABLE`, `SCAN_BUDGET_EXCEEDED` -> [§9.11 ](#911-error-reference).
- Transport: `TRANSPORT_FAILED`, `TRANSPORT_ABORTED`, `BACKPRESSURE_EXCEEDED`, `WORKER_FAILED` -> [§9.11 ](#911-error-reference).
- Access: `ACCESS_DENIED`, `SCOPE_MISMATCH`, `REVOCATION` -> [§9.11 ](#911-error-reference), [§8.1 ](#81-the-access-gate-sessions-lock-revoke-re-arm).
- Sync: `SYNC_PROTOCOL`, `SYNC_REVISION_CONFLICT`, `SYNC_CHECKPOINT_INVALID`, `SYNC_GAP`,
  `SYNC_CANCELLED`, `SYNC_ACCESS_BLOCKED`, `SYNC_NETWORK`, `SYNC_BACKOFF_EXHAUSTED`, `SYNC_DISPOSED`
  -> [§9.11 ](#911-error-reference), [§7 ](#7-the-five-sync-policies).
- Sparse: `StaleSnapshotError`, `ViewportAbortedError`, `InvalidRangeError`, `WindowLengthError`
  -> [§9.11 ](#911-error-reference), [§6.7 ](#67-sparse-viewport-provider-mode-c).

### 11.4 Policy -> example

| Policy kind | Section + example |
| --- | --- |
| `snapshot-once` | [§7.2 ](#72-snapshot-once) |
| `snapshot-ttl` | [§7.3 ](#73-snapshot-ttl) |
| `conditional-snapshot` | [§7.4 ](#74-conditional-snapshot) |
| `incremental-since` | [§7.5 ](#75-incremental-since) |
| `versioned-delta` | [§7.6 ](#76-versioned-delta) |

### 11.5 Framework -> fixture

| Framework | Mode A | Mode B | Mode C |
| --- | --- | --- | --- |
| Vanilla / Web Components | [§10.2.2](#1022-vanilla--web-components-mode-a--mode-b) (`createSelect` + `setItems`) | [§10.2.2](#1022-vanilla--web-components-mode-a--mode-b) (`attachDataHubSelect`) | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| React | [§10.2.3](#1023-react-mode-a--mode-b) (`items` prop) | [§10.2.3](#1023-react-mode-a--mode-b) (`useDataHubSelect`) | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| Vue 3 (SFC) | [§10.2.4](#1024-vue-3-mode-a-sfc) | use Mode A | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| Svelte 5 (component) | [§10.2.5](#1025-svelte-5-mode-a-actual-component) | use Mode A | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| SolidJS (TSX) | [§10.2.6](#1026-solidjs-mode-a-actual-tsx) | use Mode A | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| Angular | no Data Hub adapter (see §Scope note above) | n/a | n/a |
| React Native | out of scope (no browser IndexedDB/DOM worker) | n/a | n/a |

The shared Data Hub initialization every app uses is
[§10.2.1](#1021-shared-data-hub-initialization). Typechecked fixtures for these snippets live in
[`examples/readme-examples.ts`](https://github.com/navidrezadoost/Smilodon/blob/main/examples/readme-examples.ts)
(compiled by root `tsc --noEmit`); the framework components are additionally compiled by the
doc-example verification described in [§11.7](#117-verification).

### 11.6 Lifecycle -> example

| Lifecycle topic | Section |
| --- | --- |
| Cold start / warm cache | [§8.2 ](#82-cold-start--warm-cache-bootstrap) |
| Offline policies | [§8.3 ](#83-offline-policies) |
| Multilingual | [§8.4 ](#84-multilingual--normalization) |
| Multiple datasets | [§8.5 ](#85-multiple-datasets-one-hub) |
| Tenant / scope switch | [§8.6 ](#86-tenant-access--scope-switching) |
| Lease/leader/cross-tab | [§8.7 ](#87-lease-heartbeat-leader-election--cross-tab-coordination) |
| Idle GC / retention / reclamation | [§8.8 ](#88-idle-gc-scheduling-retention--reclamation) |
| Worker startup / disposal | [§8.9 ](#89-worker-startup--disposal) |
| Storage schema / migration / blocked upgrade | [§8.10 ](#810-storage-schema-migration--blocked-upgrades) |
| Security fencing (SEC-01) | [§8.11 ](#811-security--authorization-fencing-sec-01) |
| Host boundaries / limits | [§8.12 ](#812-known-limits--host-boundaries) |

### 11.7 Verification

Everything in this manual that is presented as **executable-shaped code** is typechecked; the
framework components are additionally compiled by their real framework compilers. Only
**constructor-signature illustrations** (e.g. `new AccessGate(options?: AccessGateOptions)` in §9) are
non-executable reference material and are excluded from compilation.

- **Reproducible command:**
  ```sh
  npm run docs:verify-examples -w @smilodon/data-hub
  ```
  This:
  1. extracts every fenced `ts`/`tsx`/`vue`/`svelte` block from this README into
     `packages/data-hub/qualification/doc-examples/` (excluding the signature-illustration blocks that
     are explicitly marked non-executable),
  2. typechecks the TypeScript/TSX fixtures with `tsc -p` against the public API (`paths` mapping
     to each package's built `dist/types` where present, falling back to workspace source otherwise), and
  3. compiles the Vue SFC and Svelte component with their real compilers (`@vue/compiler-sfc`,
     `svelte/compiler`) to confirm they parse and their `<script>` blocks typecheck.

  It exits non-zero on any drift between an example and the public API. The fixtures are committed so
  the check runs reproducibly in CI without re-parsing prose heuristics by hand.
- **Typechecked vs executed (explicit).** The examples are **typechecked/compiled**, not executed
  against a live IndexedDB store in this step; do not read this as runtime execution. Runtime execution
  of high-risk paths (quick-start, bootstrap, sync policies, sparse provider) is covered separately by
  the packed-consumer and packed-sparse-browser qualifications against the real tarballs
  (`qualification/packed-consumer.mjs`, `qualification/packed-sparse-browser.mjs`).
- **Fixtures:** `packages/data-hub/qualification/doc-examples/` holds the extracted fixtures, a base
  `tsconfig.json`, and a per-fixture `tsconfig.<block>.json` derived from it (so each example compiles
  in isolation at the correct `jsxImportSource`); the Solid JSX fixture is compiled under
  `jsxImportSource: solid-js` so its compilation is a real framework check rather than a suppressed
  error. `@smilodon/*` resolves to each package's built `dist/types` when it exists (the real published
  type surface); for packages not built in the current checkout it falls back to the workspace source
  path — so the check runs both in a full local build and in the Data Hub CI job (which builds only
  `@smilodon/data-hub`).

---

## 12 License

MIT (c) Navid Rezadoost. See [`LICENSE`](https://github.com/navidrezadoost/Smilodon/blob/main/LICENSE).