# P04-S2 Report — Real Data-Hub Provider Navigation

**Directive:** `V2-P04-S2_AUTHORIZED`
**Review gate:** `V2-P04-S2 — REAL_PROVIDER_NAVIGATION_ACCEPTANCE`
**Status:** IMPLEMENTED · INTEGRATION_QUALIFIED (Chromium) · RELEASE_QUALIFIED pending TL ratification
**Date:** 2026-12-06

This report implements a real `@smilodon/data-hub` provider that satisfies the additive
`@smilodon/core/sparse` viewport contract (P04-S1, ratified V2-GATE-008) through
revision-consistent random-access queries with eligibility-aware navigation. Core legacy
behavior is **not** modified; the provider is **opt-in**.

---

## 1. Source / commit

- Branch: `v2/p00-baseline`
- Worktree: `/tmp/smilodon-p00`
- Parent: `76c82aa` (P04-S1 ratified)
- Baseline (untouched primary worktree): `9c43739` @ `fix/single-select-arrow-reopen` (clean, verified)
- This change is authored on top of `76c82aa` (commit hash appended to §12 on commit).

## 2. Changed / added files

**Modified (data-hub only):**
- `packages/data-hub/src/storage/schema.ts` — schema v1→v2 (additive); `nav` object store; `navKey`/`navKeyPrefix`; `installSchema` creates `nav` if missing.
- `packages/data-hub/src/storage/idb-store.ts` — added `streamOrdered(ref, revision, pageSize)` async generator (cursor paging via `readPage`).
- `packages/data-hub/src/access/scoped-hub.ts` — added gated `streamOrdered`, `readNavProjection`, `writeNavProjection`, `gcNavProjections` (all `guard(ref)` before access).
- `packages/data-hub/src/index.ts` — export `CURRENT_SCHEMA_VERSION`; `export * from './sparse'`.
- `packages/data-hub/tests/helpers.ts` — use `CURRENT_SCHEMA_VERSION` instead of literal `1`.

**Added — provider implementation (`packages/data-hub/src/sparse/`):**
- `spi.ts` — structural mirror of the Core sparse contract (no `@smilodon/*` import): types + `StaleSnapshotError`/`ViewportAbortedError`/`InvalidRangeError`/`WindowLengthError`; helpers `clampRowRange`, `throwIfAborted`, `MAX_WINDOW_LIMIT`.
- `nav-projection.ts` — `NavProjectionData` (typed-array ordinal ladder + keys + eligibility + visual-row + header map); `DataHubNavigationTarget`, `DataHubNavCounts`; helpers `isHeaderRow`, `eligibleRank`, `targetOf`, `seekEligibleFromRow`, `locateKeyInProjection`.
- `nav-build.ts` — `buildNavProjection(records, cfg)` (one pass: filter → selected-first → headers → eligibility → ladder); `fingerprintOf` (FNV-1a over sorted selected set), `fnv1a32Hex`.
- `nav-store.ts` — persisted-projection CRUD (`readNavProjection`, `writeNavProjection`, `gcNavProjections`, `projectionId`, `toRecord`).
- `data-hub-navigation-index.ts` — `DataHubNavigationIndex` (lazy `keyToOrdinal`, `getCounts`, `firstEligible`, `lastEligible`, `nextEligibleAfter`, `previousEligibleBefore`, `seekFromRow`, `locateKey`, …) + `toP04S1NavigationIndex` adapter → unchanged P04-S1 `NavigationIndex`.
- `data-hub-sparse-provider.ts` — `DataHubSparseProvider implements ViewportDataSource`.
- `index.ts` — sparse barrel (does **not** re-export `AccessDeniedError` to avoid clash; maps gate errors to the data-hub `errors.AccessDeniedError`).

**Added — tests (`packages/data-hub/tests/sparse/`):**
- `helpers.ts`, `nav-build.spec.ts` (14), `provider.spec.ts` (13), `core-contract-compat.spec.ts` (1), `controller-integration.spec.ts` (2).

**Added — evidence (`docs/v2/p04/`):**
- `P04-S2-OWNERSHIP-MAP.md`
- `evidence/datahub-provider/{entry.ts,run.mjs,result.txt}` (real-browser)
- `evidence/datahub-provider/bench/{bench.ts,run.mjs,bench-result.txt}` (Node benchmarks)

**Unchanged (frozen):** all `@smilodon/core/sparse` files and the P04-S1 `NavigationIndex` type.

## 3. Final `NavigationIndex` contract

**P04-S1 contract remains byte-for-byte unchanged** (Core-owned, frozen):

```ts
interface NavigationIndex {
  firstSelectable(signal?): Promise<number | null>;
  lastSelectable(signal?): Promise<number | null>;
  nextSelectable(optionIndex, signal?): Promise<number | null>;   // optionIndex = option ORDINAL
  previousSelectable(optionIndex, signal?): Promise<number | null>;
}
```

The provider exposes this via `navigationIndex(snapshot)` → `toP04S1NavigationIndex(...)`, which
returns **logical ROW indices** for eligible options (skipping headers and disabled options).

A richer, provider-specific index is also provided (`dataHubNavigationIndex(snapshot)` →
`DataHubNavigationIndex`) whose methods return `DataHubNavigationTarget { key, rowOffset,
optionOrdinal }` plus counts, enabling key-stable navigation across revision-consistent snapshots
without changing the frozen contract.

## 4. IndexedDB lookup architecture

- **Option→record.** Records are stored under `recordKey = scope┆dataset┆revision┆optionKey`.
  Window hydration is `resolveByKeys(ref, rev, keys)` → one range-scan per window (O(window)),
  never a full scan.
- **Option→ordinal / row.** A persisted `NavProjection` per `(dataset, scope, revision, fingerprint)`
  holds an ordinal ladder (`visualRowByOrdinal`, `groupHeaderRows`, `eligibleOrdinals`,
  `keysByOrdinal`, `eligibility`, `order`). `getRows(range)` binary-searches this ladder, then walks
  forward only the requested window.
- **Build path.** Lazily, on first window of a fingerprint: `readNavProjection` → (miss) →
  `streamOrdered` (cursor pages, pageSize 2000) → `buildNavProjection` → `writeNavProjection`
  (best-effort). Warm loads hit the persisted projection (`streamOrdered` never runs — measured 0
  pages).
- **Namespace.** `nav` store keyed by `navKey(dataset, scope, paddedRevision, fingerprint)`;
  `gcNavProjections` prunes non-active revisions.

## 5. Query / revision consistency

- `openQuery` pins the **active published revision** (gated `getActiveManifest`), computes the
  fingerprint (`query`, grouping, sortKey, presentation, sorted selected set), and mints a stable
  snapshot id `dh:<rev>:<fp>:<seq>`.
- Every read (`getRows`, navigation, hydration) calls `assertCurrent`; a revision change makes the
  open snapshot **loudly stale** (`StaleSnapshotError`) rather than silently mixing revisions
  (browser NI-08; provider stale-revision test).
- Non-active revisions are rejected at open (provider test).
- Selection is **key-based** (not index-based); identity persists across windows and revisions.

## 6. Deep-seek traces (browser, Chromium 147.0.7727.15)

- NI-02: deep seek to a far row → **one** `getRows`, exactly one hydrate batch; no predecessor paging.
- NI-12: deep seek = O(1) `getRows` + bounded hydrate; **no** projection rebuild.
- NI-03: seek to last row materializes the tail window only.
- Benchmarks (§8) confirm the same shape at 5k/50k/100k.

## 7. Navigation correctness

- NI-04 Home/End skip disabled edges (`first=3`, `last=4997`).
- NI-05 `next`/`previous` cross group boundaries correctly (e.g. 1→102→100 across headers).
- NI-06 group headers are structural rows (`optionKey = null`), never selectable.
- NI-07 two consumers with different selected-first ordering get **independent** projections.
- NI-09 release mid-use rejects further reads (`StaleSnapshotError`).
- NI-10 repeated mount/dispose releases IDB + snapshot cleanly.
- All covered by unit tests (`nav-build.spec.ts` 14, `provider.spec.ts` 13).

## 8. Benchmarks (measured, Node fake-indexeddb)

Environment: Node v24.13.1, fake-indexeddb 6.2.9 (deterministic in-memory IDB), single process,
wall-clock. Source: `evidence/datahub-provider/bench/bench-result.txt`.

| size | installMs | coldBuildMs | warmLoadMs | deepSeekMs | hydrateMs | streamOrders | resolveBatches | navReads | navWrites | projBytes | keyBytes | repeatSnapMs |
|------|-----------|-------------|------------|------------|-----------|--------------|----------------|----------|-----------|-----------|----------|--------------|
| 5000 | 134.555 | 1381.248 | 0.866 | 0.284 | 0.248 | 0 | 1 | 2 | 1 | 65000 | 180000 | 0.028 |
| 50000 | 4305.732 | 18746.675 | 5.174 | 0.321 | 0.267 | 0 | 1 | 2 | 1 | 650000 | 1800000 | 0.025 |
| 100000 | 16079.556 | 39936.347 | 18.3 | 0.451 | 0.579 | 0 | 1 | 2 | 1 | 1300000 | 3600000 | 0.038 |

Interpretation:
- **Cold build** is the one-time O(N) projection cost (fake-IDB is far slower than native IDB; the
  real-browser evidence shows the same asymptotics with much lower absolute times). Build is **lazy**
  and never triggered by `openQuery` alone (NI-11).
- **Warm load** reads the persisted projection in ~1–18 ms (no re-stream: `streamOrders = 0`).
- **Deep seek** is O(1) slice + **one** `resolveByKeys` batch (bounded), flat with size.
- **Repeated snapshot create/dispose** is ~0.03 ms (no rebuild).
- **Retained projection** ≈ 13 bytes/row typed arrays + ≈ 36 bytes/option key table.

## 9. Pass / fail / skip counts

- data-hub suite (`packages/data-hub`): **160 passed / 160** (14 files).
  - nav-build 14, provider 13, core-contract-compat 1, controller-integration 2 (new).
- Core suite (`packages/core/tests`): **1595 passed / 1 expected-fail** (`FenwickTree.resize`,
  ADR-010, unchanged) **/ 1 skipped** — Core legacy behavior unchanged.
- Browser (real Chromium 147.0.7727.15): **NI-01..NI-12 = 12/12 PASS, consoleErrors = 0**.
- Typecheck: `tsc -p packages/data-hub/tsconfig.build.json --noEmit` clean.
- Build: data-hub `npm run build` succeeds; `grep @smilodon/ dist` = **0** runtime references (D1
  zero-`@smilodon/*` runtime dependency holds).

## 10. Compatibility

- `DataHubSparseProvider` is structurally assignable to the **real** Core `ViewportDataSource`
  (`core-contract-compat.spec.ts` drives open/getRows/nav/release through the Core type).
- It drives the **real** `SparseViewportController` + `FixedHeightGeometry` (`controller-integration.spec.ts`,
  5000 rows: window at 0, deep seek ≈2500 → r002496…r004999, disconnect releases, selected-first
  identity persists).
- Core legacy path is opt-in only; default mode is **not** activated.

## 11. Memory / resource ownership

- **Selected values:** owned by the caller/controller; the provider receives `selectedFirst` as an
  ordering input only (ownership map decision).
- **Authorization:** owned solely by `AccessGate`; the provider calls `ScopedHub → assertAccess`
  (no duplicate authorization logic).
- **Snapshots:** each `openQuery` mints an id; `release` frees it; navigation indices are lazily
  cached per snapshot and released with it.
- **Projections:** persisted per fingerprint, GC-able per revision; build transient memory is O(N)
  during the one-time build only.

## 12. Unresolved risks & recommendation

Risks:
- Cold build is O(N) on first open of a new fingerprint (mitigated by persistence + laziness;
  acceptable for opt-in viewport virtualization). Very large datasets (≥100k) on the **main thread**
  under fake-IDB are slow (native IDB is much faster; consider offloading build to a worker in a
  future step — out of scope here).
- Firefox / WebKit **not qualified** (Chromium-only evidence).
- `FenwickGeometry` boundary quirk (`lowerBound` returns preceding row at exact boundaries) is a
  P04-S1 ADR-010 item — not addressed here.

Recommendation:
- **INTEGRATION_QUALIFIED (Chromium)** for `DataHubSparseProvider` as an opt-in provider satisfying
  the P04-S1 sparse contract.
- **RELEASE_QUALIFIED** left to TL ratification after Firefox/WebKit qualification and cold-build
  strategy review.

---

**Change class:** IMPLEMENTED · INTEGRATION_QUALIFIED (Chromium). No push/merge/publish/version-bump.
