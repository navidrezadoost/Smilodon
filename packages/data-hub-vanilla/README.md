# @smilodon/data-hub-vanilla

**Reference binding (P03)** — backs a Smilodon Select element with
[`@smilodon/data-hub`](../data-hub). Framework-free, opt-in, private (`0.0.0-v2-alpha.0`).

Every data read goes through the gated `ScopedHub`; this package imports **no** Core internals and
never bypasses the access gate. It imports `@smilodon/data-hub` only (kept external in both the
ESM and CJS bundles).

## What it does

- **Cursor pagination** (`loadMore`): pages records of a pinned revision in option-key order,
  reading only the page size (+1 lookahead) — never enumerating the dataset.
- **Prefix search**: on the element's `search` event, the query is normalized with the Data Hub
  **D9** policy (default `fa`, canonical kaf `ک` U+06A9) and applied as a key-prefix filter.
- **Gate-before-fetch**: locked / revoked / cross-scope sources reject before any storage access.
- **Revision pinning**: `refresh(revision)` re-pins to a new revision (never mixes revisions).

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
