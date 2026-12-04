# Acknowledged pagination & presentation refresh

This guide covers the acknowledged data-loading model and, in particular, how to
keep a reference list coherent when the **app locale** (or any presentation
layer) changes while acknowledged pagination has accumulated multiple pages.

It introduces two core methods, `refreshItemPresentation` and `replaceDataSet`,
and the React `SelectHandle` forwarding for both. See
[Issue #144](https://github.com/navidrezadoost/smilodon/issues/144).

---

## Background: why `setItems` is wrong for a locale switch

Under acknowledged data loading, **Core is the sole authority over the accepted
dataset**. When a consumer acknowledges pages (`completeDataRequest`), the
coordinator accumulates them; the accepted set can be several pages deep.

`setItems(items)` rebuilds the item registry from **its argument only**. So a
consumer that reacts to a locale change by passing its *currently mounted* list
back through `setItems` will:

1. **Discard** the coordinator's cumulative accepted pages (registry shrinks to
   the argument's length), and/or
2. leave the coordinator holding the **old** locale's labels while the registry
   shows the new ones — the coordinator and registry **diverge**.

A selected item that is not in the passed list (for example a page‑3 selection)
can therefore keep its stale label, and infinite scroll can stall because the
registry and coordinator no longer agree on membership.

`refreshItemPresentation` fixes this: it remaps presentation **through the
coordinator**, so identity, order, pagination, and selection are preserved.

---

## `refreshItemPresentation(resolve, { revision })`

```ts
select.refreshItemPresentation(
  (record) => {
    // record: { key, value, item, label, disabled, groupKey }
    const nextLabel = dictionary[currentLocale][String(record.value)];
    if (nextLabel === undefined) return { error: 'missing translation' };
    if (nextLabel === record.label) return { unchanged: true };
    return { item: { ...record.item, label: nextLabel } };
  },
  { revision: ++myRevision },
);
```

### Resolver contract

The resolver is **synchronous and side-effect free**. It receives an
`ItemPresentationRecord` and returns exactly one of:

| Return | Meaning |
| --- | --- |
| `{ item }` | Replacement item record. `label`/`value`/`group`/`disabled` are re-derived from it. |
| `{ unchanged: true }` | Leave the record as-is. (Permitted, but not evidence that a translation refreshed.) |
| `{ error: string }` | Reject the **whole** refresh. No authoritative mutation occurs. |

Returning anything else, or throwing, is treated as `{ error }`.

### Revision

`revision` is **required** and **monotonic** for the lifetime of the Core
instance. A refresh whose revision is not strictly greater than the last
applied revision is reported `stale` and performs no mutation. Do **not** reset
the revision counter when your locale subscription rebinds.

### Result

`refreshItemPresentation` returns a `Promise<PresentationRefreshResult>` that
settles **after** the projection has settled:

| `status` | Shape | Meaning |
| --- | --- | --- |
| `applied` | `{ status: 'applied', revision }` | All accepted records re-presented; projection settled. |
| `stale` | `{ status: 'stale' }` | Superseded (older/duplicate revision, or a newer refresh/projection started). No mutation. |
| `invalid` | `{ status: 'invalid', errors }` | Resolver reported errors (or threw). No mutation. |
| `unsupported` | `{ status: 'unsupported', reason }` | Acknowledged data loading is not active/ready. |
| `failed` | `{ status: 'failed', phase, committed, reason }` | `phase: 'commit'` (before state mutation; `committed: false`) or `'projection'` (after commit; `committed: true`). |

It is **asynchronous by design** — a synchronous "result" cannot truthfully
report whether the DOM projection committed.

### Validated per record (whole-refresh atomicity)

Staging is **per-identity** and all-or-nothing: the refresh is rejected as
`invalid` (no mutation) if any resolver result changes a record's **identity**
(`value`/`key`), produces a **duplicate identity**, strips a required field, or
if the resolver throws. Crucially, records that are **not** in the accepted set
(for example a selected item from a page no longer accepted) are **not** dropped:
detached selected records are re-presented through the **same** resolver against
their own item, so their labels refresh in place without changing selection
identity. This is what makes a later-page selection keep a fresh label after a
locale switch.

---

## `replaceDataSet({ items, initialPage, hasMore })`

Use this for a **wholesale query/dataset change** (new filter, new source,
reset), not for locale. It atomically resets the accepted dataset:

```ts
await select.replaceDataSet({ items: freshPage, initialPage: 1, hasMore: true });
```

- `initialPage` is **explicit and required**. It is never inferred from
  `items.length`.
- Advances the query generation, so any in-flight request/projection completes as
  `stale` and its cancellation action is dispatched.
- Retains selection **by identity**.
- Local-page mode only; `remote`/`hybrid` search modes and non-`page` pagination
  return `unsupported`.
- Rejected as `invalid` (no mutation) on missing/`< 1` `initialPage`, malformed
  items, or duplicate identities.

### Result

`Promise<DatasetReplacementResult>` with the same status vocabulary
(`applied` / `stale` / `unsupported` / `invalid` / `failed`).

---

## React usage

The React `SelectHandle` ref forwards both methods with full types:

```tsx
import { useRef } from 'react';
import { Select } from '@smilodon/react';
import type { SelectHandle, SelectItem } from '@smilodon/react';

function ReferenceList() {
  const ref = useRef<SelectHandle>(null);
  const revision = useRef(0);

  async function onLocaleChange(locale: string) {
    await ref.current?.refreshItemPresentation(
      (record) => {
        const label = dictionary[locale][String(record.value)];
        if (label === undefined) return { error: `missing ${locale}` };
        return label === record.label ? { unchanged: true } : { item: { ...record.item, label } };
      },
      { revision: ++revision.current },
    );
  }

  return (
    <Select
      ref={ref}
      items={initialPage}
      multiple
      infiniteScroll
      pageSize={20}
      config={{ dataLoading: { protocol: 'acknowledged', searchMode: 'local' } }}
    />
  );
}
```

A complete, runnable mock is in
[`packages/react/examples/LocalePresentationExample.tsx`](../packages/react/examples/LocalePresentationExample.tsx).
It is a **mock** localization runtime (not a production translation runtime such
as Rooyan RLE); it demonstrates the integration contract: stable item identity,
an app-owned resolver, a monotonic revision, an explicit `replaceDataSet` seed,
and a disposable locale subscription.

> Note: `Select` reconciles `items`/`groupedItems` props through `setItems`. Do
> not drive a locale switch through a changing `items` prop under acknowledged
> pagination — use the ref's `refreshItemPresentation`.

---

## Identity rule

The **only** stable contract is item identity (`value`/`key`). Locale switching
must not change it. `refreshItemPresentation` refreshes presentation for a fixed
identity set; it cannot add or remove records. For a different **set**, use
`replaceDataSet` (or a new query), not a refresh.

---

## Related

- [API Reference — EnhancedSelect methods](./API-REFERENCE.md#core-element-methods)
- [Framework integration](./FRAMEWORK-INTEGRATION.md)
