# SMILODON-V2 / V2-P03 — Reference Binding Evidence (vanilla)

**Scope:** reference binding `@smilodon/data-hub-vanilla` (proves the binding pattern end-to-end).
**Authorized by:** `V2-GATE-003` (`PERSISTENCE_ACCEPTANCE` → P03 authorized).

---

## 1. Deliverable

`packages/data-hub-vanilla/` — private `0.0.0-v2-alpha.0`, framework-free, opt-in.

- `src/item-source.ts` — `createDataHubItemSource`: gated, revision-pinned, cursor-paged +
  prefix-search reader over `ScopedHub.readPage`.
- `src/attach.ts` — `attachDataHubSelect`: maps a source onto a select "host" via `search` /
  `loadMore` events and `setItems`; surfaces access errors via `onError` (never swallowed).
- `src/index.ts` — public entry.

## 2. Additive Data Hub capability (P03 enabler)

To page records without enumerating the dataset, an **additive** paged read was added to Data Hub
(no P02 behavior changed):

- `IdbStore.readPage(ref, revision, { limit, afterKey?, prefix? })` — cursor over the
  `scope┆dataset┆revision┆optionKey` key range; reads `limit+1` for a has-more check.
- `ScopedHub.readPage(...)` — **gated** wrapper (asserts access first).
- `StoreScope.page(store, range, limit)` — cursor helper in `schema.ts`.

P02 suite still passes unchanged (**72/72**); Data Hub now **78/78** (72 + 6 new `readPage` tests).

## 3. Test results

| Command | Result |
|---|---|
| `packages/data-hub`: typecheck / test / build | exit 0 · **78 passed** · OK |
| `packages/data-hub-vanilla`: typecheck | exit 0 |
| `packages/data-hub-vanilla`: test | **10 passed** |
| `packages/data-hub-vanilla`: build | OK — `index.mjs` (~3 kB), `index.cjs`, `dist/types/index.d.ts` |
| P02 real-browser smoke (regression) | `idb/resolve/worker` all true, exit 0 |

**Binding tests (10):** first-page load, exhaustive cursor pagination, normalized-prefix search,
gate-before-fetch (revoked), cross-scope rejection, custom `toItem`, attach initial load,
`search`-event filtered page, `loadMore` sequence + end, `onError` on access error, detach inert.

## 4. Bundle isolation

- ESM `index.mjs`: `import { policyFor, normalizeString } from "@smilodon/data-hub"` — peer external.
- CJS `index.cjs`: `require("@smilodon/data-hub")` (esbuild `--external:@smilodon/*`); **0** inlined
  Data Hub symbols (`class ScopedHub` / `function policyFor` absent).
- No runtime import of `@smilodon/vanilla` or Core internals (host is a structural `SelectHost`).

## 5. Workspace wiring

- Root `tsconfig.json` `paths` adds `@smilodon/data-hub` and `@smilodon/data-hub-vanilla`.
- Binding build tsconfig uses `rootDir:./src` + `paths:{}` so declarations emit at
  `dist/types/index.d.ts` and the package resolves peers via the (workspace-linked) node_modules,
  as a real install would.

## 6. Limitations / follow-on

- Only the **reference** binding is delivered in this slice (per direction). React/Vue/Solid/
  Svelte/Angular follow-on; react-native excluded. **(V2-GATE-005: react + follow-ons remain open.)**
- Text **relevance search** (engine SPI) is a later phase; the reference binding does **prefix**
  search via normalized keys.
- Real DOM smoke for the binding (attach to a live `enhanced-select` in a browser) is a follow-on
  item; the binding is unit-tested against a fake host.

## 7. Updates from P03-S2 (V2-GATE-005)

Qualified under `V2-GATE-005` (`REFERENCE_INTEGRATION_ACCEPTED`); see `P03-S2-REPORT.md`.

- **Integration protocol identified:** the binding uses the **legacy** `setItems()` + `search`/
  `loadMore` protocol (not the acknowledged coordinator). `setItems()` is replacement-only, so
  `loadMore` now buffers and re-sends the **full accumulated** list (regression-tested).
- **Lifecycle:** generation-invalidated pending work; `detach()` removes subscriptions and is
  idempotent; the shared `ScopedHub` graph is app-owned and not torn down (`tests/lifecycle.spec.ts`).
- **Real DOM smoke delivered:** `evidence/browser-integration/` drives the real `<enhanced-select>`
  (shadow DOM) + real IndexedDB + real built binding — **10/10 scenarios, 0 console errors**.
- **Search Runtime delivered:** SPI + `indexeddb-range` + explicit `worker-scan` (inline/worker) +
  lazy `IndexRegistry` + Shared Conformance Suite (see `SEARCH-RUNTIME.md`).
- **Test totals:** data-hub **130/130**; binding **23/23**; real-browser **10/10**.
