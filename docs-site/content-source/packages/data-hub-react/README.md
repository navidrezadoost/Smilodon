# @smilodon/data-hub-react

Optional React binding that backs a Smilodon React `<Select>` (from `@smilodon/react`) with
`@smilodon/data-hub`: gated, cursor-paged reads with normalized prefix search over an IndexedDB
dataset. All reads go through the gated `ScopedHub`; this package imports no Core internals and
never bypasses the access gate. Published (`1.0.1`; `1.0.0` GA, `1.0.1` coordinated 1.25.4 train alignment), opt-in.

## Install

```bash
npm install @smilodon/data-hub-react @smilodon/data-hub @smilodon/react react
```

Peer dependencies: `@smilodon/data-hub` (`^1.0.0`), `@smilodon/react` (`^1.16.0`), `react`
(`>=16.8.0`).

## Usage

```tsx
import { Select } from '@smilodon/react';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import type { ScopedHub } from '@smilodon/data-hub';

function Customers({ hub, revision }: { hub: ScopedHub; revision: number }) {
  const { items, onSearch, onLoadMore } = useDataHubSelect({
    hub,
    ref: { datasetKey: 'customers', scopeIdentity: 'tenant-a' },
    revision,
    pageSize: 50,
  });

  return (
    <Select
      items={items}
      searchable
      onSearch={onSearch}
      onLoadMore={onLoadMore}
    />
  );
}
```

## How it works

- **Two layers.** `createDataHubItemSource` is a framework-free, gate-enforcing, revision-pinned,
  cursor-paged + prefix-search reader. `useDataHubSelect` is the React hook that owns the `items`
  state and returns `onSearch` / `onLoadMore` handlers matching `<Select>`'s callback signatures.
- **Replacement model.** The React adapter renders whatever `items` you pass (no implicit
  append/dedup). The hook therefore buffers the pages loaded for the current query and re-emits
  the full accumulated list on every update, so `onLoadMore` never drops earlier pages.
- **Protocol.** The hook drives the adapter's default `legacy` `onSearch(query, results?, count?)`
  / `onLoadMore(page)` callbacks; it ignores any acknowledged `request` argument and relies on
  its own generation isolation.
- **Prefix search.** Queries are normalized with the D9 policy (default `fa`) before key-prefix
  matching, consistent with how Data Hub indexes keys. This is **key**-prefix search, not label
  search.
- **Lifecycle.** In-flight reads are generation-invalidated: a newer search supersedes a pending
  one (last wins); concurrent `onLoadMore` calls serialize (no double-append); unmounting the
  component discards all in-flight results (no state update after unmount). The shared `ScopedHub`
  graph is app-owned and is never torn down by the hook.
- **Errors.** A locked/revoked/cross-scope read rejects and is surfaced via `onError` and the
  `error` return field — never converted into an empty success.

## Tests

`tests/item-source.spec.tsx` (framework-free source) and `tests/use-data-hub-select.spec.tsx`
(hook via `@testing-library/react` + fake-indexeddb) — 14 tests. Run:
`npm test --workspace @smilodon/data-hub-react`.

## Out of scope (this slice)

Request-id/query-generation guarantees from the acknowledged protocol; label substring search
(see `@smilodon/data-hub` Search Runtime `worker-scan`); third-party search engines.
