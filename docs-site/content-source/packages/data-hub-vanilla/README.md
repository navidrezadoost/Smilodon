# @smilodon/data-hub-vanilla

**Reference binding (P03)** — backs a Smilodon Select element with
[`@smilodon/data-hub`](../data-hub). Framework-free, opt-in, published (`1.0.1`; `1.0.0` GA, `1.0.1` coordinated 1.25.4 train alignment).

Install: `npm install @smilodon/data-hub-vanilla @smilodon/data-hub @smilodon/vanilla`.
Peer dependencies: `@smilodon/data-hub` (`^1.0.0`), `@smilodon/vanilla` (`^1.13.0`).

Every data read goes through the gated `ScopedHub`; this package imports **no** Core internals and
never bypasses the access gate. It imports `@smilodon/data-hub` only (kept external in both the
ESM and CJS bundles).

## What it does

- **Cursor pagination** (`loadMore`): pages records of a pinned revision in option-key order,
  reading only the page size (+1 lookahead) — never enumerating the dataset. Loaded pages are
  **accumulated** in the binding and re-sent through `setItems()` on each update, because the
  element's `setItems()` is replacement-only (the ratified contract requires callers that page
  data to provide the full accumulated set; Core performs no implicit append/dedup).
- **Prefix search**: on the element's `search` event, the query is normalized with the Data Hub
  **D9** policy (default `fa`, canonical kaf `ک` U+06A9) and applied as a **key-prefix** filter on
  the option key (not a label/relevance search). A new query resets the accumulated set.
- **Gate-before-fetch**: locked / revoked / cross-scope sources reject before any storage access;
  failures surface through `onError` and are never converted to an empty success.
- **Revision pinning**: `refresh(revision)` re-pins to a new revision (never mixes revisions).

## Integration protocol (P03-S2)

This reference binding deliberately targets Smilodon Select's **legacy** data-loading protocol
(`setItems()` + `search`/`loadMore` events). It does **not** use the acknowledged
request/completion coordinator (`completeDataRequest`, `protocol: 'acknowledged'`) and therefore
makes **no** acknowledged-protocol guarantees (no `requestId`/`queryGeneration` identity, no
stale-completion rejection). It does not silently fall back — this is the intended model for the
reference binding. Acknowledged-mode bindings, if needed, are a separate future effort.

## Lifecycle & resource ownership (P03-S2)

- **Subscriptions are owned by the binding.** `attachDataHubSelect` subscribes once each to the
  element's `search` and `loadMore` events; `detach()` removes exactly those subscriptions and is
  idempotent. Each call returns its own independent binding object, so attaching twice yields two
  bindings that each manage their own subscriptions (no self-duplication).
- **Pending work is generation-invalidated.** A monotonic operation generation guards every read:
  a newer `search()` (or `refresh()`) supersedes in-flight reads, a second concurrent `loadMore`
  supersedes the first (no double-append), and any read that resolves **after** `detach()` is
  discarded without touching the host. Only the most recently initiated operation may publish.
- **The binding never mutates shared state on detach.** `detach()` does **not** close the store,
  revoke access, or otherwise tear down the `ScopedHub`/`ScopedHub` graph — those are app-owned.
  Multiple Selects can share one dataset with independent paging buffers and independent selection
  (selection lives in the element, not the binding).
- **Errors are errors.** A gated failure rejects the `search()`/`refresh()` promise and fires
  `onError`; it is never presented to the host as an empty result the UI could render as "no items".

## Usage

```ts
import { createSelect } from '@smilodon/vanilla';
import { IdbStore, SnapshotInstaller, AccessGate, ScopedHub } from '@smilodon/data-hub';
import { createDataHubItemSource, attachDataHubSelect } from '@smilodon/data-hub-vanilla';

// 1. Data Hub graph (app-owned).
const store = new IdbStore({ databaseName: 'app', schemaVersion: 1 });
const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
const gate = new AccessGate();
const hub = new ScopedHub(gate, store, installer);

const ref = { datasetKey: 'customers', scopeIdentity: 'tenant-a' };

// 2. Publish a snapshot (gated), then unlock the scope.
const installed = await hub.installSnapshot(ref, chunks);
gate.unlock(ref.scopeIdentity, 1);

// 3. Wire a Select element to the Data Hub.
const el = createSelect({ searchable: true, infiniteScroll: true, pageSize: 50 });
document.body.appendChild(el);

const source = createDataHubItemSource({ hub, ref, pageSize: 50 });
source.refresh(installed.datasetRevision);

const binding = attachDataHubSelect({
  host: el as any,               // the enhanced-select element satisfies SelectHost
  source,
  onError: (e) => console.error('select load failed', e),
});
```

## Testing

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest (fake-indexeddb)
npm run build       # ESM + CJS + .d.ts
```

## Scope boundary (P03)

This is the **reference** binding proving the pattern end-to-end. React/Vue/Solid/Svelte/Angular
bindings are follow-on; `@smilodon/data-hub-react-native` is excluded (ADR-012 / OD-12).
