# P03-S3 — React Binding — Delivery Report

**Gate:** `V2-P03-S3` (authorized after `V2-GATE-005 — REFERENCE_INTEGRATION_ACCEPTED`).
**Status:** **COMPLETE — `V2-GATE-006` ratified 2026-12-06 (`INTEGRATION_QUALIFIED`, Chromium).**
See `P03-S4-REPORT.md` for browser qualification and `GATE-DECISION-RECORD.md` §G.
**Branch:** `v2/p00-baseline` (worktree `/tmp/smilodon-p00`). Baseline `9c43739`. Core runtime
untouched (no change to `packages/core`). Nothing pushed/merged/published; no version bump.

## 1. Deliverable

New private package **`@smilodon/data-hub-react`** (`0.0.0-v2-alpha.0`) — optional React binding
that backs a Smilodon React `<Select>` (from `@smilodon/react`) with `@smilodon/data-hub`.

| File | Role |
|------|------|
| `src/select-context.ts` | Framework-free, gate-enforcing, revision-pinned, cursor-paged + prefix-search reader (`createDataHubItemSource`) over `ScopedHub.readPage`; `DataHubSelectItem`/`DataHubPage`/`ToSelectItem`. |
| `src/use-data-hub-select.ts` | `useDataHubSelect` React hook: owns `items` state; returns `onSearch`/`onLoadMore` matching `<Select>`'s callback signatures; generation-invalidated lifecycle. |
| `src/index.ts` | Public entry (exports source + hook + types). |
| `README.md` | Usage, protocol, lifecycle, out-of-scope. |
| `package.json`, `tsconfig.build.json`, `vite.config.ts`, `vitest.config.ts` | Package scaffolding (mirrors `data-hub-vanilla`). |
| `tests/item-source.spec.tsx` (6), `tests/use-data-hub-select.spec.tsx` (8), `tests/setup.ts` | Tests. |

## 2. Integration protocol (deliberate, same model as the reference binding)

The React adapter exposes `onSearch(query, results?, count?, request?)` and
`onLoadMore(page, request?)`. The adapter uses the **replacement** item model (the app passes
`items`; the adapter re-renders on change). The hook therefore:
- drives the adapter's default **legacy** callbacks (`protocol: 'legacy'`),
- **ignores** any acknowledged `request` argument and relies on its own generation isolation,
- buffers pages for the current query and **re-emits the full accumulated list** into React state
  on every update (`onLoadMore` never drops earlier pages — Core does no implicit append/dedup).

## 3. Lifecycle / ownership (generation-invalidated)

- A newer `search` supersedes an in-flight one (last wins) — proven by a test that blocks the
  first `readPage` and asserts the superseded result is discarded.
- Concurrent `onLoadMore` calls serialize (each bumps the generation; only the latest publishes →
  no double-append).
- Unmount bumps the generation so any in-flight read is discarded; no state update after unmount
  (asserted via no React "update on unmounted" console error).
- Access errors reject and surface via `onError` + `error` state — never an empty success.
- The shared `ScopedHub` graph is app-owned and never torn down by the hook.
- `revision` prop change re-pins the source and reloads the first page.

## 4. Workspace wiring

- Root `tsconfig.json` `paths` adds `@smilodon/data-hub-react`.
- `package-lock.json`: +26 lines (pure additions) — the `node_modules/@smilodon/data-hub-react`
  link record and the `packages/data-hub-react` package record. `npm install` creates the symlink;
  `npm ci` on a clean checkout resolves it (same fix pattern as P03-S2 Step 1).
- `scripts/build-workspaces.mjs` derives the order from dependencies automatically; no change
  needed. Verified order: `… → @smilodon/data-hub → @smilodon/react → @smilodon/data-hub-react → …`.

## 5. Verification

| Check | Result |
|-------|--------|
| `data-hub-react` typecheck (`tsc -p tsconfig.build.json`) | exit 0 |
| `data-hub-react` tests | **14/14** (6 source + 8 hook) |
| `data-hub-react` build | exit 0 — `index.mjs` (5.00 kB), `index.cjs`, `dist/types/*.d.ts` |
| Full workspace build | exit 0, **12 workspaces**, data-hub-react after data-hub + react |
| Packed ESM import | 4 exports present (DEFAULT_TO_ITEM, createDataHubItemSource, labelFromValue, useDataHubSelect) |
| Packed CJS require | same 4 exports; `createDataHubItemSource` callable |
| Peer isolation | ESM imports `@smilodon/data-hub` + `react` only; CJS `require` `react` + `@smilodon/data-hub`; **0** inlined data-hub symbols; **0** `@smilodon/core` references |
| `data-hub` regression | **130/130** |
| `data-hub-vanilla` regression | **23/23** |
| Core untouched | no changes under `packages/core` |

Rejected `@smilodon/core` runtime import: the binding imports only `@smilodon/data-hub` public
exports + `react` (INV-01/11 preserved; no Core internals).

## 6. Test inventory

- **item-source.spec.tsx (6):** first-page + cursor paging; normalized key-prefix filter; gate
  before fetch (revoked → `RevokedError`); cross-scope rejection; custom `toItem`; revision
  re-pin without mixing revisions.
- **use-data-hub-select.spec.tsx (8):** auto-load on mount; `onSearch` resets to filtered page;
  `onLoadMore` accumulates (replacement-safe, full ordered set, no dupes); `loadMore` after
  exhaustion → null; newer search supersedes in-flight slow search (last wins, stale dropped);
  access error surfaced via `onError` + `error`, items stay empty; unmount invalidates in-flight
  reads (no post-unmount state update); revision-prop change re-pins and reloads.

## 7. Open items / follow-ups

1. **Acknowledged binding variant** not implemented; the hook is legacy-callbacks-based (consistent
   with the reference binding). A future variant could drive `completeDataRequest` for request-id /
   query-generation guarantees from the adapter itself — SPI already supports the semantics.
2. **Label substring search** remains out of scope for the binding's prefix reader; use Data Hub
   Search Runtime `worker-scan` for that.
3. **Real-browser qualification for the React binding** — **required before release qualification.**
   The hook is unit-tested via `@testing-library/react` + jsdom + fake-indexeddb, which does **not**
   prove behavior against the real `@smilodon/react` adapter in a real browser. P03-S4 adds the
   RB-01..RB-10 real-browser suite (real IndexedDB, persisted data, real input) as the gating
   evidence (`P03-S4-REPORT.md`).

## 8. Disposition (V2-GATE-006)

**`REACT_BINDING_IMPLEMENTATION_ACCEPTED — BROWSER_QUALIFICATION_PENDING`.** The implementation is
accepted as `IMPLEMENTED`; browser certification is P03-S4. **Not performed:** additional framework
bindings, third-party engines, merge, publish, version bump.
