# P03-S2 — Reference Integration Qualification — Delivery Report

**Gate:** `V2-P03-S2` (authorized after `V2-P03-S1 — REFERENCE_BINDING_ACCEPTED_WITH_FOLLOWUPS`).
**Status:** **COMPLETE — requesting `V2-GATE-005` (P03-S2 acceptance).**
**Branch:** `v2/p00-baseline` (worktree `/tmp/smilodon-p00`). Baseline `9c43739`. Core runtime
untouched (`git diff 3e90127~1..HEAD -- packages/core src` is empty). Nothing pushed/merged/published;
no version bump.

## 1. Commits & changed-file inventory (this phase)

| # | Commit | Scope |
|---|--------|-------|
| 1 | `3e90127` | build(p03-s2): deterministic dependency-aware workspace builds |
| 2 | `a983b86` | test(p03-s2): audit readPage semantics (scope, pagination, prefix) |
| 3 | `c92e993` | fix(data-hub-vanilla): accumulate pages for replacement-only setItems |
| 4 | `0182e69` | test(p03-s2): real-browser vanilla integration (10/10, real IDB + DOM) |
| 5 | `08d6e38` | fix(data-hub-vanilla): generation-invalidated lifecycle + ownership tests |
| 6 | `2207ce8` | feat(data-hub): P03 search runtime — SPI, engines, registry, module worker, conformance |

Changed files (24, +2870/−25): `package-lock.json`, `scripts/build-workspaces.mjs`;
`packages/data-hub-vanilla/{src/attach.ts, src/item-source.ts, README.md, tests/*}`;
`packages/data-hub/src/{index.ts, transport/protocol.ts, worker/worker-entry.ts, search/*}`;
`packages/data-hub/tests/{read-page-audit.spec.ts, search-conformance.spec.ts, search-registry.spec.ts, conformance/engine-conformance.ts}`;
`docs/v2/p03/{SEARCH-RUNTIME.md, evidence/browser-integration/*}`.

## 2. Actual integration protocol identified

The vanilla reference binding uses Smilodon Select's **LEGACY** protocol: `setItems()` +
`search`/`loadMore` events. It does **not** use the acknowledged request/completion coordinator
(`completeDataRequest`, `protocol:'acknowledged'`). The ratified contract
(`docs/architecture/PUBLIC-API-COMPATIBILITY.md`) makes `setItems()` **replacement-only**: callers
that page must pass the full accumulated set; Core does no implicit append/dedup. This is documented
explicitly in `attach.ts` and the binding README; no silent fallback to acknowledged mode.

**Correction delivered:** `loadMore` previously re-sent only the new page (dropping earlier pages under
the real element's replacement semantics). It now buffers `accumulated` (reset per `search`, appended on
`loadMore`) and re-sends the full list every `setItems`. Two regression tests (cumulative live list;
new-search reset) added.

## 3. Clean-install + packed-consumer results (Step 1)

- Root cause of the prior "can't resolve data-hub" concern: committed `package-lock.json` lacked the
  workspace link entries for the two new packages, so `npm ci` on a clean checkout created no symlinks.
  Added the link + package records (pure additions, +38 lines).
- `build-workspaces.mjs` rewritten to a **Kahn topological sort** over local `dependencies`/
  `peerDependencies` (devDeps/tsconfig paths excluded), leaf apps forced last; cycles throw. Order:
  `core → angular → data-hub → react → react-native → solid → svelte → vanilla → data-hub-vanilla → vue → playground`.
- Proof: fresh worktree + `npm ci` (no manual symlinks) + `npm run build` → exit 0, 11 workspaces, zero
  TS errors; packed consumer (`npm pack`) installs and imports data-hub + binding (ESM+CJS), `readPage`
  runtime-present, `IdbStore.readPage` exercised under fake-indexeddb.

## 4. Real-browser test results (Step 4)

`docs/v2/p03/evidence/browser-integration/` — Chromium/Playwright driving the REAL `<enhanced-select>`
(shadow DOM), REAL IndexedDB, and the REAL built binding. **10/10 pass, 0 console errors**
(`result.txt`): S1 initial render; S2 normalized key-prefix search; S3 genuine `loadMore` accumulation
10→20→30→35; S4 select from a later page; S5 close+reopen retains selection; S6 rapid searches —
last wins; S7 revision change re-pins; S8 revoke surfaces an error; S9 detach+remount; S10 cached
dataset reused on reopen without re-download/reinstall. Selection is driven by a bubbling composed
`click` (the element's delegated options-container listener selects on click, not pointerdown).

## 5. Cursor + normalization correctness evidence (Step 2)

`tests/read-page-audit.spec.ts` (10 tests): exact-multiple page sizes terminate with no empty trailing
page; exhaustive 137-row paging gap-free/no-dup; empty dataset → `[]` + null cursor; cross-dataset/scope/
revision isolation (stale cursor at R+1 returns only R+1 rows); **prefix is a KEY prefix — `prefix:'Acme'`
(label-only) matches nothing**, proving it is not label search; prefix+afterKey compose across pages;
bounded reads (only limit(+1) rows over a 500-row store); limit clamps. Normalization: D9 `fa` preset,
canonical kaf U+06A9, applied to the query before key matching.

## 6. Resource lifecycle tests (Step 5)

`tests/lifecycle.spec.ts` (11 tests). Ownership policy: **the binding owns its two event subscriptions
(`search`,`loadMore`); `detach()` removes them and is idempotent; each `attach` is an independent
binding (no self-dup).** Pending work is **generation-invalidated**: a newer search/refresh supersedes
in-flight reads; a second concurrent `loadMore` supersedes the first (no double-append); any read
resolving after `detach()` is discarded and never mutates the host. `detach()` does **not** close the
store or tear down the shared `ScopedHub` graph (app-owned) — other sources keep working. Two Selects
share a dataset with independent paging; selection lives in the element, not the binding. Access errors
reject the promise and fire `onError` — never an empty success.

## 7. P03 Search Runtime status (Step 6) — IMPLEMENTED

See `docs/v2/p03/SEARCH-RUNTIME.md`. Delivered: `SearchEngineAdapter` SPI (capability-declared:
prefix/substring/worker/searchField; cancellable build); `indexeddb-range` engine (key-prefix range via
`ScopedHub.readPage`, O(page)); `worker-scan` engine (explicit label scan, inline **or** in the module
worker via the new `scanQuery` request type + `createModuleScanWorkerFactory`); `IndexIdentity` +
versioned policy id (stale policy refuses to build); lazy **`IndexRegistry`** with single-flight builds
and LRU eviction; query **generation isolation + AbortSignal** cancellation; `createHubSearch(hub)`
wiring that gate-enforces every read; and the **Shared Search Engine Conformance Suite** run against
`indexeddb-range`, `worker-scan` inline, and `worker-scan` worker-round-trip (30 conformance tests).

**Not bundled:** third-party MiniSearch/FlexSearch adapters. The SPI + conformance suite are ready for
them (`IndexRegistry.register`, same battery); bundling is deferred pending sign-off.

## 8. Test totals

| Suite | Before S2 | After S2 |
|-------|-----------|----------|
| `@smilodon/data-hub` | 78 | **130** (+10 readPage audit, +30 engine conformance, +12 registry) |
| `@smilodon/data-hub-vanilla` | 10 | **23** (+2 accumulation regression, +11 lifecycle) |
| real-browser integration | — | **10/10**, 0 console errors |

Typecheck (`tsc -p …tsconfig.build.json`) exit 0 for data-hub + binding; `npm run build` exit 0 (11
workspaces, data-hub + worker bundles + d.ts).

## 9. P03 Definition-of-Done checklist

- [x] **Deterministic workspace builds** — dependency-derived order; clean `npm ci` + `npm run build` green; packed-consumer import proven.
- [x] **readPage semantics audited** — key-prefix (not label), cursor pagination gap-free, scope/rev isolation, bounded reads.
- [x] **Core integration protocol identified** — legacy `setItems` replacement-only; accumulation fixed + regression-tested.
- [x] **Real-browser Vanilla integration** — 10/10 over real IDB + real DOM, 0 console errors.
- [x] **Lifecycle/resource ownership** — subscriptions removed on detach; generation-invalidated pending work; no state teardown; independent Selects; errors not empty.
- [x] **P03 Search Runtime** — SPI; `indexeddb-range`; explicit `worker-scan`; versioned policy identity; lazy `IndexRegistry` (single-flight, budgets/LRU); query cancellation/generation; Shared Conformance Suite. (Third-party adapters deferred.)
- [x] **Core untouched** — no runtime change; D2 Core `./data-provider` remains types-only.

## 10. Open architectural risks / follow-ups

1. **Acknowledged protocol not used by the binding.** The reference binding is legacy-only; if apps need
   request-id/query-generation guarantees from the element itself, an acknowledged-mode binding is a
   separate effort (SPI supports the semantics via `IndexRegistry` generations).
2. **`worker-scan` materializes normalized labels in memory** (O(N) build, `memoryTier:'large'`). Fine for
   the qualified datasets; large datasets should use `indexeddb-range` or a future disk-backed/third-party
   index. Explicitly surfaced via capabilities.
3. **`worker-scan` label-vs-key semantics are distinct** from `indexeddb-range` key-prefix; the SPI now
   declares `searchField` so callers choose correctly rather than assuming equivalence.
4. **Third-party search adapters (MiniSearch/FlexSearch)** not yet bundled; migration path is ready.
5. **Primary worktree remains clean/untouched**; all evidence on `v2/p00-baseline`.

## 11. Request

Approve **`V2-GATE-005` (P03-S2 accepted)** → authorization to proceed to `V2-P04` per the program
sequencer. **Not requested/not performed:** multi-framework bindings, merge, publish, version bump.

> **Disposition — RATIFIED:** **`V2-GATE-005` `REFERENCE_INTEGRATION_ACCEPTED`** (2026-12-06).
> Steps 1–6 accepted; reference binding + Search Runtime qualified; `@smilodon/data-hub-react` and
> third-party search adapters remain open in P03. See `GATE-DECISION-RECORD.md`.
