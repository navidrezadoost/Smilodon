# Data-loading decision guide (canonical)

**Status:** canonical decision guide for choosing a data-loading strategy with
Smilodon. This page replaces scattered advice in older guides; where another
document disagrees, this page describes the supported contract.

---

## 1. Choose one owner and one protocol

Pick **one** data owner and **one** protocol per list. Do not mix models.

| Strategy | Data owner | Result application | Use when |
| --- | --- | --- | --- |
| **Local** | Application array | `setItems` / adapter `items` prop | All records are readily available in memory |
| **Legacy host-owned (paged)** | Host adapter / app | Explicit updated/accumulated item array (replacement) | Simple server search or paging; frameworks other than React for acknowledged mode |
| **Acknowledged** | Core coordinator + host transport | `completeDataRequest` with the exact request identity | Request sequencing and accepted-page consistency matter (out-of-order responses, retries, cancellation) |
| **Data Hub A / B (paged)** | Gated local persistence (`@smilodon/data-hub`) + host | Paged / replacement-ready array | Dataset reuse, revision-aware access, local persistence |
| **Sparse viewport (Data Hub C / `./sparse`)** | Provider + viewport controller | Materialized **window** of rows | Deep logical navigation without materializing the full list or a complete DOM list |

### Quick decision tree

```
Do you already have all the rows in memory?
├─ Yes → Local (items prop / setItems)
└─ No, rows come from a server or IndexedDB
   ├─ Do you just need search + load-more where the app can own sequencing?
   │   ├─ Yes, and you use React/Vue/Svelte/Solid/Vanilla → Legacy host-owned
   │   └─ Out-of-order responses, retries, cancellation, accepted-page
   │      consistency matter, and you are on Core or React → Acknowledged
   └─ Do you need reusable, revision-aware local persistence?
       ├─ You are happy to accumulate pages in the app/adapter → Data Hub A or B
       └─ You need to seek to deep ordinals without paging through
          everything → Data Hub C (sparse viewport, `@smilodon/core/sparse`)
```

---

## 2. Local

All items are available synchronously or the app owns fetching.

```tsx
<Select items={items} />
// or, core: element.setItems(items)
```

- `setItems` is **replacement-only**: passing a slice replaces the registry. There
  is no implicit append or dedup.
- This is the right model for static lists, client-side filters, and small-to-medium
  datasets.

---

## 3. Legacy host-owned (paged)

The simplest remote pattern. The element emits `search` / `loadMore`; the app (or a
Data Hub adapter) loads a page and sends back the **full accumulated array** via
`setItems` (React: `onSearch` / `onLoadMore`).

```tsx
<Select
  items={items}
  searchable
  onSearch={(query) => fetchPage({ query })}
  onLoadMore={() => fetchNextPage()}
/>
```

- `protocol: 'legacy'` is the default. Works across all adapters.
- The host owns ordering, accumulation, debouncing, and error UI.
- `setItems` replaces — you must resend the full accumulated list.
- Data Hub adapters (`@smilodon/data-hub-react`, `@smilodon/data-hub-vanilla`)
  intentionally use this legacy protocol and their own generation isolation. They
  do **not** implement acknowledged loading.

---

## 4. Acknowledged loading

Opt in per instance:

```ts
dataLoading: {
  protocol: 'acknowledged',
  searchMode: 'remote',      // 'local' | 'remote' | 'hybrid'
  paginationMode: 'page',    // 'page' | 'cursor'
  fetchLimit: 50,
  minSearchCharacters: 2,    // optional
}
```

- Core's request coordinator assigns each request an **identity**
  (`DataRequestId`, `QueryGeneration`). The host must echo the exact identity back
  to `completeDataRequest`.
- Completion results distinguish acceptance from projection:

  | Result | Host response |
  | --- | --- |
  | `accepted` | Wait for projection when DOM settlement is required. |
  | `stale` | Ignore the superseded response; never retry the old identity. |
  | `unknown-request` | Inspect callback lifecycle and request IDs. |
  | `invalid` | Correct the payload shape; do not report success. |
  | `resource-limit` | Reduce payload/window sizes and inspect the state. |

- Presentation refresh (`refreshItemPresentation`) and dataset replacement
  (`replaceDataSet`) are limited to acknowledged **local-page** mode. See
  [ACKNOWLEDGED-PAGINATION.md](./ACKNOWLEDGED-PAGINATION.md).
- **Documented scope:** Core and React. Other adapters are not documented as
  acknowledged-protocol parity; qualify explicitly before claiming support.

### Data Hub modes are not acknowledged

Wiring a Data Hub adapter to acknowledged loading mixes two protocols. The Data Hub
paged bindings (Modes A/B) use legacy callbacks and their own generation
isolation. Pick one.

---

## 5. Data Hub (paged: A and B)

`@smilodon/data-hub` is a gated, revision-aware local dataset with host-injected
transport. It is independent of selection state.

- **Mode A — standalone:** the app reads gated pages through `ScopedHub`
  (`getActiveManifest`, `resolveByKeys`, …) and feeds the Select itself. No
  adapter package.
- **Mode B — adapter binding:** `useDataHubSelect` (React) or
  `attachDataHubSelect` / `createDataHubItemSource` (vanilla) drive the legacy
  callbacks and accumulate pages.
- Both modes use the **replacement** `setItems` model and the legacy protocol.

See [DATA-HUB-CONSUMER-MODES.md](./architecture/DATA-HUB-CONSUMER-MODES.md) for the
full mode contracts and lifecycle guarantees.

---

## 6. Sparse viewport (Data Hub Mode C)

For very large logical lists where paging through preceding records is not
acceptable, use the independent sparse subpath (`@smilodon/core/sparse`).

```ts
const provider = new DataHubSparseProvider({ hub, ref /*, config, navWorkerFactory */ });
const controller = new SparseViewportController({ dataSource: provider, geometry });
const snap = await provider.openQuery();            // pins the ACTIVE revision
controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
await controller.seekToRow(250_000);                // answered from the projection
```

- The controller asks for **windows** of rows, not pages.
- `openQuery` pins the active revision; reads against a superseded snapshot reject
  with `StaleSnapshotError` — re-`openQuery` to observe new data.
- The sparse provider is never touched by the legacy paged path and vice versa.
- The sparse subpath is an independent entry point (`@smilodon/core/sparse`), not a
  replacement for the Select's dropdown windowing. See
  [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md) for viewport-virtualization status.

---

## 7. Rules that apply everywhere

1. **One owner, one protocol.** Do not combine acknowledged loading with Data Hub
   paged bindings.
2. **`setItems` replaces.** It does not append or dedup. Send the full list.
3. **Accepted ≠ projected.** An accepted completion is not proof the DOM has
   settled; wait for the projection when DOM settlement matters.
4. **Timestamps/revisions are monotonic.** For presentation refresh, the `revision`
   must strictly increase; never reset it on rebinding.
5. **Transport is host-owned.** Smilodon does not perform HTTP requests,
   authentication, or authorization. Data Hub's gate is a local policy boundary,
   not a server-side security boundary — enforce authorization on your backend.
6. **Measure, don't assume.** Choose based on your dataset size and host
   constraints; see [PERFORMANCE.md](./PERFORMANCE.md) and
   [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md).

---

## 8. Where to look next

- [ACKNOWLEDGED-PAGINATION.md](./ACKNOWLEDGED-PAGINATION.md) — acknowledged details
- [DATA-HUB-CONSUMER-MODES.md](./architecture/DATA-HUB-CONSUMER-MODES.md) — Data Hub modes
- [API-REFERENCE.md](./API-REFERENCE.md) — exact types and methods
- [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md) — supported scope boundaries
