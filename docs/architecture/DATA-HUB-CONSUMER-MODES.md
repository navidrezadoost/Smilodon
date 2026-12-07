# Data Hub — Consumer Integration Modes (GA-01-R2 / C1)

Status: **documented + executable evidence** (this revision adds `tests/consumer-modes.spec.ts`
plus adapter-level StrictMode and logout/scope-switch regressions).

This record describes the **three supported ways** an application can put a published
`@smilodon/data-hub` revision in front of a Smilodon `Select`, the **minimum versions** each mode
requires, the **framework support status**, and the **lifecycle & protocol guarantees** shared by
all modes. It backs the "three modes" story in `packages/data-hub/README.md`.

The mode contracts are asserted at the hub boundary in `packages/data-hub/tests/consumer-modes.spec.ts`
(so this file adds no cross-package test dependency); the adapter internals are covered by the
`data-hub-react` / `data-hub-vanilla` suites and the sparse provider by `tests/sparse/*`.

---

## Mode summary

| Mode | What the app does | Packages needed | Data shape Select sees |
| --- | --- | --- | --- |
| **A — Standalone** | Reads pages from the gated hub itself; owns paging state. | `@smilodon/data-hub` + a Select (Core/React/Vanilla). **No adapter package.** | An app-built array (`items` / `setItems`). |
| **B — Legacy (paged) adapter** | Mounts `useDataHubSelect` (React) or `attachDataHubSelect` (vanilla). | `@smilodon/data-hub` + `@smilodon/data-hub-react` **or** `@smilodon/data-hub-vanilla`. | The adapter accumulates pages and re-emits the full list via legacy `onSearch`/`onLoadMore`. |
| **C — True sparse viewport** | Injects `DataHubSparseProvider` as the Core `ViewportDataSource`. | `@smilodon/data-hub` + `@smilodon/core` (**with the additive `./sparse` subpath**) + the viewport host. | **Windows** of rows, not pages; virtualization by `SparseViewportController`. |

Each mode is opt-in and independent. The sparse provider (Mode C) is **never touched** by the
legacy path (Mode B), and vice-versa.

---

## Mode A — Standalone (no adapter)

The app reads the active manifest, counts, and key-resolved pages directly through the gated
`ScopedHub` and hands the accumulated array to the Select component itself. The app owns cursor /
offset state, accumulation, debouncing, and error rendering.

```ts
// App code — no @smilodon/data-hub-* adapter import.
import type { ScopedHub, DatasetRef, OptionKey } from '@smilodon/data-hub';

async function loadPage(hub: ScopedHub, ref: DatasetRef, keys: OptionKey[]) {
  const manifest = await hub.getActiveManifest(ref);            // gated
  if (!manifest) return [];
  const rows = await hub.resolveByKeys(ref, manifest.datasetRevision, keys); // gated
  return [...rows.values()];
}
```

- Behind React `Select`: pass `items={rows}` + `searchable` and wire `onSearch`/`onLoadMore`
  yourself (the adapter's default `protocol: 'legacy'` applies).
- Behind vanilla `enhanced-select`: call `setItems(element, rows)` (`setItems` is
  **replacement-only** — pass the full accumulated list).
- **Why choose it:** zero extra dependency; full control over paging/search policy; the app already
  owns its data layer.

**Requires:** only `@smilodon/data-hub` (1.0.0) for the hub, plus whichever Select package the app
already uses. No adapter minimum applies.

---

## Mode B — Legacy (paged) adapter binding

A Data Hub adapter drives Select's **legacy** data protocol (`protocol: 'legacy'`): the element
emits `search` / `loadMore` (React: `onSearch` / `onLoadMore` callbacks); the adapter loads a page,
**accumulates** it, and pushes the full list back through the replacement `setItems` model. The
adapter also enforces generation isolation (a superseded read never publishes) and surfaces gate
violations through `onError` (never an empty success).

```tsx
// React
const { items, onSearch, onLoadMore } = useDataHubSelect({ hub, ref, revision });
return <Select items={items} searchable onSearch={onSearch} onLoadMore={onLoadMore} />;
```

```ts
// Vanilla
const source = createDataHubItemSource({ hub, ref, pageSize: 50 });
source.refresh(revision);
const binding = attachDataHubSelect({ host: selectElement, source });
// later: binding.detach();
```

- **Protocol:** legacy by design. The adapters do **not** implement the acknowledged protocol
  (`config.dataLoading.protocol: 'acknowledged'`, `completeDataRequest`, request/queryGeneration
  identity). That acknowledged protocol is owned by Core/Select and is **not** a data-hub feature —
  see "Callback protocol" below.
- **Replacement model:** because `setItems` is replacement-only, the adapter re-sends the full
  accumulated list on every update; Core performs no implicit append/dedup.

**Requires:**
- `@smilodon/data-hub-react` 1.0.0 → peers `@smilodon/data-hub ^1.0.0`, `@smilodon/react ^1.16.0`,
  `react >=16.8.0` (React 18 StrictMode-safe; see below).
- `@smilodon/data-hub-vanilla` 1.0.0 → peers `@smilodon/data-hub ^1.0.0`, `@smilodon/vanilla ^1.13.0`.

---

## Mode C — True sparse viewport (virtualized)

`DataHubSparseProvider` implements the Core `ViewportDataSource` contract (structurally, via
`sparse/spi.ts`, keeping the hub's zero-`@smilodon/*` runtime dependency). The Core
`SparseViewportController` / `SparseNavigator` ask for **windows** and the provider answers from a
compact navigation projection built **once** per `(revision, fingerprint)` (off-thread when a worker
factory is supplied) — deep ordinals are resolved in O(1)/O(log n) without paging through preceding
records.

```ts
const provider = new DataHubSparseProvider({ hub, ref /*, config, navWorkerFactory */ });
const controller = new SparseViewportController({ dataSource: provider, geometry, /* ... */ });
const snap = await provider.openQuery();           // pins the ACTIVE revision
controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
await controller.seekToRow(250_000);               // answered from the projection, not a scan
```

- **Consistency:** `openQuery` pins the active revision. If the active revision advances, reads
  against the old snapshot reject with `StaleSnapshotError`; re-`openQuery` to observe new data.
  An explicit `revision` that is not the active one is rejected (no time travel).

**Requires — IMPORTANT:**
- `@smilodon/data-hub` 1.0.0, **and**
- `@smilodon/core` with the **additive `./sparse` subpath** (`@smilodon/core/sparse`).
  - In this repository (source, `packages/core`) the `./sparse` export exists.
  - **No published `@smilodon/core` version on npm currently exports `./sparse`** (verified against
    1.19.0–1.24.1: only `.`, `./native-types`, `./package.json`). The `./sparse` and
    `./data-provider` subpaths were introduced by the P04-S1 commit (`5702198`) and are **source-only**
    until a new Core release ships them.
  - **Consequence:** Mode C is available to consumers built against the in-repo Core (monorepo) or a
    future Core release that includes `./sparse`. A published-app consumer on Core 1.24.1 **cannot**
    use Mode C yet — they get Modes A/B. This is called out in the README "Minimum versions" table and
    the release record; it is the reason a new `@smilodon/core` release may be a prerequisite for
    Mode C GA.

---

## Framework status (fixtures)

| Framework | Mode A (standalone) | Mode B (paged adapter) | Mode C (sparse) |
| --- | --- | --- | --- |
| **Vanilla** | ✓ `setItems` | ✓ `@smilodon/data-hub-vanilla` (`attachDataHubSelect`) | ✓ inject provider |
| **React** | ✓ `items` prop | ✓ `@smilodon/data-hub-react` (`useDataHubSelect`) | ✓ inject provider |
| **Vue** | ✓ (bind `setItems`/props) | not shipped — use Mode A | ✓ inject provider (framework-free) |
| **Svelte** | ✓ (bind `setItems`/props) | not shipped — use Mode A | ✓ inject provider (framework-free) |
| **Solid** | ✓ (bind `setItems`/props) | not shipped — use Mode A | ✓ inject provider (framework-free) |
| **Angular** | ✓ (bind `setItems`/props) | not shipped — use Mode A | ✓ inject provider (framework-free) |
| **React Native** | see note | not shipped | see note |

- **Framework-free hub:** the hub, both adapters' `ItemSource`, and the sparse provider are
  framework-agnostic. Vue/Svelte/Solid/Angular can all use **Mode A** (drive any Select binding that
  accepts an accumulated array) and **Mode C** (the sparse provider is a plain object implementing the
  Core contract; inject it into whichever viewport host the app uses).
- **No dedicated Vue/Svelte/Solid/Angular adapter package is published.** Those are consumers of
  the same `DataHubItemSource`/hub surface; only React and Vanilla have first-class adapter packages.
  This is a **deliberate scope decision**, not a gap in the data layer.
- **Angular:** use Mode A or C directly; do not expect an `@smilodon/data-hub-angular` package.
- **React Native:** the hub is IndexedDB-backed, so it targets **browser/web runtimes**. React Native
  does not provide IndexedDB by default; RN apps would need a WebView or a compatible IDB polyfill,
  and there is **no RN-qualified storage backend** in this GA. Treat RN as **out of scope** for the
  data-hub GA; the Core RN package does not change this.

---

## Callback protocol (legacy vs acknowledged)

- **Data-hub adapters target the legacy protocol** (`protocol: 'legacy'`). Data-hub owns *data
  retrieval and accumulation*; it does not own the acknowledged request/completion coordinator.
- The **acknowledged protocol** (`config.dataLoading.protocol: 'acknowledged'`,
  `completeDataRequest()`, requestId / queryGeneration identity, stale-completion rejection) is a
  **Core/Select** feature documented in the Core/React release records (Core 1.24.x, React 1.16.x).
  Data-hub does not claim acknowledged-protocol guarantees, and does not silently fall back to it.
- If an app needs acknowledged semantics, it uses the Core/Select acknowledged path directly
  (Mode A wiring) rather than the data-hub legacy adapters. Mixing the two is unsupported.

---

## Lifecycle guarantees (all modes)

Verified in `tests/consumer-modes.spec.ts` (hub boundary) and the adapter suites.

### Revocation (logout)

- `gate.revoke()` makes **every** read fail closed on **every** path — `getActiveManifest`,
  `resolveByKeys`, sparse snapshot reads, and adapter `search`/`loadMore` — with `RevokedError`.
  Adapters surface it via `onError` and **never** push a wrong empty list to the Select.
- After logout the gate cannot be unlocked until **re-armed**: `gate.rearm(scope, epoch)` with a
  strictly greater epoch. After re-arm, reads succeed again, and a sparse snapshot whose pinned
  revision is unchanged remains valid.

### Scope switch (tenant A → tenant B)

- While unlocked for tenant A, a tenant-B `DatasetRef` is a `ScopeMismatchError`.
- Switching = `gate.lock()` then `gate.unlock('tenant-b', newEpoch)`.
- A sparse provider/snapshot opened under tenant A **stales/fails** after the switch — the app must
  discard it and re-`openQuery` under tenant B. There is no implicit cross-tenant cache reuse.

### StrictMode (React 18+)

- The `useDataHubSelect` hook survives StrictMode's mount → cleanup → mount double-invoke: it
  converges on a single first page (no duplicated block), keeps `loadMore` correct afterward, and
  emits **no** "update after unmount" warning (regression: `StrictMode` test in the React suite).

### Superseded reads

- Adapters isolate reads by a monotonic generation; a superseded (staler) read never publishes over a
  newer one. The hub-boundary test models the same "last-applied write wins" guard.

---

## Minimum versions (per mode)

| Mode | `@smilodon/data-hub` | Adapter | Other peers |
| --- | --- | --- | --- |
| A — Standalone | `^1.0.0` | — | the app's Select package (`@smilodon/core`/`react`/`vanilla`) |
| B — Legacy React | `^1.0.0` | `@smilodon/data-hub-react ^1.0.0` | `@smilodon/react ^1.16.0`, `react >=16.8.0` |
| B — Legacy Vanilla | `^1.0.0` | `@smilodon/data-hub-vanilla ^1.0.0` | `@smilodon/vanilla ^1.13.0` |
| C — Sparse | `^1.0.0` | — | `@smilodon/core` **with `./sparse`** (in-repo source, or a future Core release that ships it) |
