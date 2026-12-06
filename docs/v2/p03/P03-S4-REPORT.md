# P03-S4 — React Binding Browser Qualification Report

**Date:** 2026-12-06
**Phase:** P03 (framework bindings) — Step S4 (browser qualification)
**Gate reference:** V2-GATE-006 (implementation checkpoint → browser certification request)
**Binding maturity:** `INTEGRATION_QUALIFIED` (Chromium 147.0.7727.15) — **ratified by Technical Lead, V2-GATE-006** (`GATE-DECISION-RECORD.md` §G, 2026-12-06). Not `RELEASE_QUALIFIED` (WebKit/Firefox unverified).

> Scope: certify the existing `@smilodon/data-hub-react` binding (built in P03-S3) by a
> real-browser integration pass and a legacy-callback contract audit. This is a
> qualification step, not a new feature. No Core runtime changes, no publishing, no merge,
> no version bump. P04 is **not** authorized by this report.

## 1. Test environment

| Item | Value |
|------|-------|
| Node | v24.13.1 |
| TypeScript | 5.9.3 |
| Vitest | 4.1.12 |
| Playwright | 1.59.1 |
| Browser under test | Chromium 147.0.7727.15 |
| React | 19 (react / react-dom) |
| Bundler (fixture) | esbuild (`node_modules/.bin/esbuild`) |
| Workspace | git worktree `/tmp/smilodon-p00`, branch `v2/p00-baseline` |

**WebKit / Firefox: NOT verified.** All browser results are Chromium-only.

## 2. Scenario coverage (RB-01..RB-10)

Real-browser driver: `docs/v2/p03/evidence/react-browser/run.mjs` (esbuild-bundles
`entry.tsx` into a React fixture served on an ephemeral `127.0.0.1` port, drives the real
`<Select>` in a Chromium page, real typing/click/scroll). Result: `result.txt`.

```
Result: 10/10 passed; consoleErrors=0

PASS RB-01 initial mount with persisted dataset
PASS RB-02 prefix search (key prefix, labels embed key)
PASS RB-03 infinite scroll across pages
PASS RB-04 select later-page item; reopen preserves (single + multiple)
PASS RB-05 rapid successive searches last-wins
PASS RB-06 revision change during pagination
PASS RB-07 revocation prevents newly delivered results
PASS RB-08 two selects share dataset independently
PASS RB-09 unmount/remount under StrictMode is clean
PASS RB-10 SSR import does not touch browser-only resources
```

### Test-to-contract matrix

| ID | Contract exercised | Binding mechanism | Verified by |
|----|--------------------|-------------------|-------------|
| RB-01 | Loads first page from persisted Dataset on mount | `useDataHubSelect` `autoLoad` → `source.first('')` over gated `ScopedHub.readPage` | run.mjs RB-01 |
| RB-02 | Prefix search maps query to key-prefix read | `createDataHubItemSource` + `normalizeString`/`policyFor` | run.mjs RB-02 |
| RB-03 | Cursor pagination accumulates pages | `onLoadMore` → `source.more(cursor)`, replacement of accumulated list | run.mjs RB-03 |
| RB-04 | Selection survives reopen w/ paged data (single + multiple) | Core `<Select>` selected-state preserved across remount | run.mjs RB-04 |
| RB-05 | Concurrent searches: last-wins | generation-invalidation (`generationRef`) | run.mjs RB-05 |
| RB-06 | Revision change mid-pagination re-pins source | revision effect + `source.refresh(revision)` | run.mjs RB-06 |
| RB-07 | Revoked access stops new delivery | `AccessGate.revoke()` → `RevokedError` dropped by `isStale` + surfaced `onError` | run.mjs RB-07 |
| RB-08 | Two selects share one Dataset independently | per-instance hook state over shared `ScopedHub` | run.mjs RB-08 |
| RB-09 | Unmount/remount under StrictMode is clean | `mountedRef` invalidation, no state write after unmount | run.mjs RB-09 |
| RB-10 | SSR-safe import (no window/indexedDB/document) | `ssr-eval.mjs` Node probe | results below |

RB-10 Node probe detail:

```
windowAbsent: true
indexedDbAbsent: true
documentAbsent: true
bindingImportOk: true
hasUseDataHubSelect: true
hasCreateDataHubItemSource: true
dataHubImportOk: true
hasScopedHub: true
```

## 3. Legacy callback contract audit (6 points)

The legacy protocol (`config.dataLoading.protocol = 'legacy'`) is an **intermediate
layer**: item delivery via `setItems` (replacement model) plus `onSearch`/`onLoadMore`.
It is **not** acknowledged-viewport, not virtualized, and **not** full-text — prefix is a
**key prefix on `optionKey`**, and the default item label is `value.label ?? key`.

| # | Contract point | Status | Encoded by |
|---|----------------|--------|------------|
| 1 | `onSearch(query, …)` fires on input (Core emits only on input, never on mount) | IMPLEMENTED | RB-02, hook `autoLoad` |
| 2 | `onLoadMore(page, …)` fires only when `infiniteScroll.enabled`; `page` arg ignored | IMPLEMENTED | RB-03, regression "loadMore is a no-op before page" |
| 3 | Replacement model: `setItems` receives the full accumulated list | IMPLEMENTED | RB-03, "loadMore accumulates" regression |
| 4 | Generation isolation: last search wins; loadMore serialized | IMPLEMENTED | RB-05, RB-06 |
| 5 | `onLoadMore` with no cursor is a safe no-op (no throw) | IMPLEMENTED | regression "onLoadMore before any page" |
| 6 | Exposed `onSearch`/`onLoadMore` identities are **stable across renders**; in-flight invalidated on unmount | IMPLEMENTED (fixed this step) | regression "stable across renders", "unmount invalidates" |

### Defect found and fixed (point 6)

The original hook threaded `onPage`/`onError` through `publish → search → onSearch` (and
`loadMore → onLoadMore`) `useCallback` deps. A caller passing a fresh `onPage`/`onError`
closure per render therefore **churned the public handler identities every render**,
violating point 6 (Core subscribes to these callbacks).

Fix in `packages/data-hub-react/src/use-data-hub-select.ts`: hold the latest caller
callbacks in `onPageRef`/`onErrorRef` (updated each render) and remove them from the
`publish`/`search`/`loadMore` dependency arrays so `onSearch`/`onLoadMore` are stable while
still invoking the current closures. Reads are not re-triggered by callback churn.

Repro-restraint note: a fresh `ref` (`{ ...REF }`) per render *does* rebuild the source and
re-read — this is the documented guardrail (callers must memoize `hub`/`ref`/`toItem`
identity). The regression encodes the correct usage (stable `ref`, churning callbacks only).

## 4. Reproducibility (from clean env)

- Workspace `npm run build` succeeds (12 workspaces); data-hub-react `dist/` emits
  `index.mjs`, `index.cjs`, and `dist/types/*.d.ts` (`index`, `select-context`, `use-data-hub-select`).
- `npm pack` → 9 files; **peers external** (ESM bundle imports only `react` and
  `@smilodon/data-hub`; CJS marks them external).
- Isolated consumer (stubbed peers, package symlinked into `node_modules`):
  - `import '@smilodon/data-hub-react'` → OK: `DEFAULT_TO_ITEM, createDataHubItemSource, labelFromValue, useDataHubSelect`
  - `require('@smilodon/data-hub-react')` → OK: same export set
  - SSR-safety import (no window/document/indexedDB): OK, does not touch `window`.
- `git diff --check` clean. `packages/react-native/src/generated/coreBundle.ts` reverted
  after build (non-deterministic, never committed).

## 5. Regression matrix

| Suite | Command | Result |
|-------|---------|--------|
| data-hub | `vitest run --config packages/data-hub/vitest.config.ts` | 10 files / **130 passed** |
| vanilla binding | `vitest run --config packages/data-hub-vanilla/vitest.config.ts` | 2 files / **23 passed** |
| react adapter contract | `vitest run --config packages/react/vitest.config.ts` | 5 files / **62 passed** |
| data-hub-react unit | `vitest run --config packages/data-hub-react/vitest.config.ts` | 2 files / **16 passed** |
| React real-browser | `node docs/v2/p03/evidence/react-browser/run.mjs` | **RB-01..10 = 10/10, 0 console errors** |
| typecheck | `tsc --noEmit -p tsconfig.build.json` (data-hub, data-hub-react) | clean |
| build | `npm run build` (workspace) | success |

**WebKit / Firefox: not run — explicitly unverified.**

## 6. Limitations

- Prefix search is a **key prefix on `optionKey`**, not label-substring; the RB fixture uses
  labels that embed the key so key-prefix and label filtering agree. Callers wanting
  label search need a Search Engine (P03 remaining work) — out of scope here.
- Legacy protocol is **not** acknowledged/viewport/full-text; it is a replacement-model
  intermediate layer.
- Browser coverage is Chromium 147.0.7727.15 only.

## 7. Changed-file inventory

| File | Change |
|------|--------|
| `packages/data-hub-react/src/use-data-hub-select.ts` | callback identities via refs; drop churning deps |
| `packages/data-hub-react/tests/use-data-hub-select.spec.tsx` | 2 legacy-contract regressions |
| `docs/v2/p03/ENTRY-BRIEF.md` | React maturity = IMPLEMENTED — BROWSER_QUALIFICATION_PENDING; vocabulary; legacy caveat |
| `docs/v2/p03/P03-S3-REPORT.md` | status → IMPLEMENTED/checkpoint; §7.3/§8 → V2-GATE-006 disposition |
| `docs/v2/p03/GATE-DECISION-RECORD.md` | §C note; §F V2-GATE-006 checkpoint table |
| `docs/v2/p03/evidence/react-browser/entry.tsx` | React fixture (mount/mountDual/instruments) |
| `docs/v2/p03/evidence/react-browser/run.mjs` | Chromium driver RB-01..10 |
| `docs/v2/p03/evidence/react-browser/ssr-eval.mjs` | Node SSR probe |
| `docs/v2/p03/evidence/react-browser/result.txt` | captured result |
| `docs/v2/p03/P03-S4-REPORT.md` | this report |

## 8. Disposition

**React binding: `INTEGRATION_QUALIFIED` (Chromium 147.0.7727.15).** Technical Lead ratified
V2-GATE-006 on 2026-12-06 (`GATE-DECISION-RECORD.md` §G, disposition
`REACT_BINDING_INTEGRATION_ACCEPTED`). This is **not** `RELEASE_QUALIFIED` — WebKit/Firefox
remain unverified. P04 is **not** authorized by this ratification.

> Changed-file inventory note (§7): this ratification addendum additionally updates
> `GATE-DECISION-RECORD.md` §G, `ENTRY-BRIEF.md` §3, and `P03-S3-REPORT.md` header to reflect
> the ratified disposition.
