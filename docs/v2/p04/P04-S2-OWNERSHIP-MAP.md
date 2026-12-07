# P04-S2 — Ownership Map (persistence × sparse contracts audit)

**Directive:** `V2-P04-S2` (Step 1) · **Baseline:** P04-S1 `5702198` (+ ratification `76c82aa`)
**Date:** 2026-12-06 · **Branch:** `v2/p00-baseline` (worktree `/tmp/smilodon-p00`)

This document audits the committed `@smilodon/data-hub` persistence layer and the committed
`@smilodon/core/sparse` contract, and assigns **one owner** (one source of truth) to each concept
that a real provider must serve. The governing constraint is:

> **Do not create a second source of truth for selected values or authorization state.**

---

## 1. Layers audited

| Layer | File(s) | Role |
| ----- | ------- | ---- |
| Persistence schema | `data-hub/src/storage/schema.ts` | Object stores, key builders, `StoreScope` (cursor `page`, synchronous-issue transactions) |
| Persistence adapter | `data-hub/src/storage/idb-store.ts` | `open`, `getActiveManifest`, `getManifest`, `resolveByKeys`, `readPage`, generation counters |
| Atomic publication | `data-hub/src/storage/installer.ts` | staged→published, generation CAS, single-transaction publish, recovery |
| Access gate | `data-hub/src/access/access-gate.ts` | lock/unlock/revoke state machine; `assertAccess(scopeIdentity)` |
| Gated facade | `data-hub/src/access/scoped-hub.ts` | every read/write guarded by `assertAccess` before storage |
| Domain types | `data-hub/src/types.ts` | `DatasetRef`, `DatasetRevision`, `OptionKey`, `DatasetManifest` (integrity/snapshot metadata) |
| Search SPI | `data-hub/src/search/spi.ts`, `indexeddb-range.ts`, `worker-scan.ts` | revision-pinned, capability-declared query engines |
| Worker entry | `data-hub/src/worker/worker-entry.ts` | off-thread storage owner; `resolveByKeys`, `scanQuery`, install |
| Sparse contract | `core/src/sparse/viewport-data-source.ts` | `QuerySnapshotId`, `ViewportRow`, `ViewportDataSource`, `NavigationIndex` |
| Sparse controller | `core/src/sparse/sparse-viewport-controller.ts` | window materialization, generation validation, geometry delegation |
| Sparse navigation | `core/src/sparse/sparse-navigation.ts` | `SparseNavigator` over `NavigationIndex` |
| Core legacy nav/selection | `core/src/components/enhanced-select.ts`, engine contracts | `_getSelectableOptionIndices` (O(N)), disabled handling, `SelectKey` |

---

## 2. Concept ownership (one owner each)

| Concept | Owner (source of truth) | Notes / where it lives |
| ------- | ----------------------- | ---------------------- |
| **Dataset primary keys** | `data-hub` persistence (`recordKey`) | `records` store keyed `scope┆dataset┆revision┆optionKey`. `OptionKey` is the persistent identity. Core only sees `SelectKey` at the sparse boundary. |
| **Stable source ordering** | `data-hub` (ingest order = chunk/record index) | Full-snapshot ingest assigns revision = generation; `readPage` yields `optionKey` order (lexicographic). The **source order** for this provider is the key order unless a manifest-declared order is added (see §4 gap). |
| **Query-specific ordering** | `data-hub` provider (query snapshot) | Determined by `openQuery({query,selectedFirst})`; owned by the provider's `QuerySnapshot`, **never** by the controller. |
| **Visual row offsets** | `core/sparse` controller (via injected `GeometryIndex`) | Offset↔row mapping is the controller's concern; the provider only returns logical rows for a range. |
| **Selectability / disabled eligibility** | `data-hub` provider (per-snapshot) **and** structurally by row `kind` | `ViewportRow.disabled` + `kind:'option' \| 'group-header'`. Group headers are never selectable by construction. Eligibility (disabled/filtered) is computed by the provider's `NavigationIndex`. |
| **Query snapshot identity** | `data-hub` provider | `QuerySnapshotId` is minted by the provider per `(ref, revision, query, selectedFirst, grouping, open-time presentation)`; bound to all of them. |
| **Navigation state** | Consumer (controller) + provider `NavigationIndex` (stateless queries) | Navigation *results* are pure functions of the snapshot; `NavigationIndex` holds no cross-snapshot state. The controller keeps the current window/anchor. |
| **Scroll geometry** | `core/sparse` `GeometryIndex` | Never the provider. |

### Explicit non-owners (avoiding duplicate truth)

- **Selected *values*** — owned by the **caller/controller selection engine** (`SelectKey` identity).
  The provider receives `selectedFirst` as an *input set* for ordering only; it does **not** persist or
  own a selection set. Selecting in one consumer never mutates another's set.
- **Authorization state** — owned **solely** by `AccessGate`. The provider/adapter must call
  `ScopedHub` (which calls `assertAccess`) before delivering any protected result; it must **not**
  keep a parallel "authorized?" flag.

---

## 3. Reconciliation: directive `NavigationIndex` vs accepted P04-S1 contract

The P04-S1 public contract (`core/src/sparse/viewport-data-source.ts`) defines:

```ts
interface NavigationIndex {
  firstSelectable(signal?): Promise<number | null>;   // -> logical ROW index
  lastSelectable(signal?): Promise<number | null>;
  nextSelectable(optionIndex, signal?): Promise<number | null>;
  previousSelectable(optionIndex, signal?): Promise<number | null>;
}
```

The P04-S2 directive proposes a richer candidate:

```ts
interface NavigationIndex {
  getCounts(): { totalRows; totalOptions; eligibleOptions };
  seekEligible({ fromRow, direction, includeCurrent?, signal }): Promise<NavigationTarget | null>;
  firstEligible(signal): Promise<NavigationTarget | null>;
  lastEligible(signal): Promise<NavigationTarget | null>;
  locateKey(key, signal): Promise<NavigationTarget | null>;
  dispose(): void;
}
interface NavigationTarget { key; rowOffset; optionOrdinal }
```

**Decision: reconcile additively, do not break P04-S1.**

- The **P04-S1 `NavigationIndex`** is the *contract the sparse controller already consumes* via
  `SparseNavigator`. It returns logical **row indices**. It is **retained unchanged** (no Core legacy
  change; the ratified P04-S1 interface stays valid).
- The **P04-S2 richer interface** is introduced as a **data-hub-level** capability
  (`DataHubNavigationIndex`) exposing `NavigationTarget` (key + rowOffset + optionOrdinal) and
  `getCounts`/`locateKey`/`dispose`. The real provider's `ViewportDataSource.navigationIndex()`
  returns an **adapter** that implements the P04-S1 `NavigationIndex` by delegating to the richer
  one (row-index results), so:
  - P04-S1 `SparseNavigator` works unchanged against the real provider;
  - richer `NavigationTarget` data is available to a future binding without a Core change.
- The richer index is **bound to** authorization scope, dataset revision, query snapshot, effective
  filter/sort/group config, and the selected-first open-time presentation snapshot (§2). No operation
  crosses those boundaries; a superseded binding throws `StaleSnapshotError`/`AccessDeniedError`.

This satisfies both "reconcile with the accepted P04-S1 contract" and "framework-independent."

---

## 4. Gaps the provider must fill (identified by the audit)

1. **No ordinal→record index.** `records` is keyed by `optionKey`; there is no store that maps a
   logical **ordinal** (position in the query's visual order) to a key. Deep seek by offset needs
   such a mapping. → Introduce an **additive, revision-scoped lookup** (§5) — a compact ordinal
   list — without a destructive migration (new object store, schema version bump only).
2. **No grouping/order metadata in the manifest.** Persistence stores flat records; grouping,
   selected-first, and explicit sort are query-time inputs. The provider computes them per snapshot.
   For a stable *source* order beyond key order, the provider uses the record's stored order
   implicitly via key ordering (documented limitation) unless a manifest-declared order is added.
3. **No eligible-index.** There is no disabled/filtered projection. → The `NavigationIndex` build
   step computes an eligibility bitvector + ordinal list in the worker, on first use.
4. **Schema version is 1** and additive stores are safe: `IDBFactory.open` with a higher version runs
   `installSchema` on `onupgradeneeded`, creating only missing stores. Additive stores do not touch
   existing data (non-destructive).

---

## 5. Additive lookup architecture (preview, detailed in P04-S2-REPORT)

- New object store **`nav`** (schema v2, additive): keyed
  `scope┆dataset┆revision┆queryFingerprint`. Value is a **compact, Worker-owned** record:
  - `order`: `Uint32Array` of **internal ordinals** → parsed from compact storage; the provider maps
    internal ordinal ↔ `optionKey` via a **key table** (chunked strings) so `Uint32Array` never stores
    arbitrary app keys directly.
  - `eligibility`: `Uint8Array`/bitset of non-disabled, non-filtered options.
  - `groupBounds`: `Uint32Array` of group-header row offsets.
  - `counts`: totals.
- Built **lazily on first navigation use** (or per an explicit build policy); a new tab performs **no**
  eager build. Publication/GC follow the existing manifest `byActive` + revision keys, so cleanup is
  scope/revision-bounded and authorization-gated (built only through `ScopedHub`).

---

## 6. Invariants this map establishes for P04-S2

- One owner per concept (§2); no second selection or authorization source of truth.
- Selection values pass through only as an ordering input; never persisted by the provider.
- Authorization is checked only via `ScopedHub → AccessGate`.
- Query snapshots are the pinning unit; a stale id never resolves to a reordered dataset.
- Additive storage only; no destructive migration.
- Core legacy path untouched; sparse stays opt-in.
