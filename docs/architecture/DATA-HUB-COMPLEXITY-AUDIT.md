# Data Hub Complexity & Algorithm Audit

**Directive:** TL-SMILODON-PRODUCT-HARDENING-001.
**Scope:** `@smilodon/data-hub` (`packages/data-hub/src/`). This is an *audit* of the complexity
claims Data Hub makes, checked against the source. It complements `docs/ALGORITHMS.md`, which is
Core-only.

Method: read each hot path, locate the claimed bound in code, and mark it **Verified** (code matches
the claim), **Verified with caveat** (true on the hot path, with a documented slow path elsewhere),
or **Qualified** (the bound holds but must be stated with its precondition).

---

## 1. Summary of bounds

| Operation | Claimed bound | Verdict | Location |
|---|---|---|---|
| Navigate to first/last eligible option | O(1) | Verified | `NavProjection.firstEligible`/`lastEligible` |
| `eligibleRank(ordinal)` | O(log k), k = eligible count | Verified (binary search) | `nav-projection.ts` |
| Next/previous eligible option | O(log k) | Verified | `DataHubNavigationIndex.nextEligibleAfter`/`previousEligibleBefore` |
| Ordinal at visual row (deep ordinal → row) | O(log n) | Verified (binary search over `visualRowByOrdinal`) | `ordinalAtRow` |
| `seekFromRow` forward/backward | O(log n) + scan to nearest eligible | **Verified with caveat** (scan can be O(n) worst case, see §3) | `seekEligibleFromRow` / `ordinalNearestRow` |
| `locateKey` (key → ordinal) | O(1) after first call | Verified (lazy `Map`, first build O(n)) | `DataHubNavigationIndex.locateKey` |
| Locate key via pure projection helper | O(n) fallback | **Verified with caveat** (guarded fallback only; use `locateKey`) | `locateKeyInProjection` |
| Build navigation projection | O(n) once per `(revision, fingerprint)` | Verified; explicitly **not** O(1)/O(log n) construction | `nav-build.ts` `runBuild` |
| Prefix search page | O(limit) rows read per page, never full enumeration | Verified (cursor range scan) | `indexeddb-range.ts` |
| Substring/contains search | O(n) ordered scan, paged with cursor | Verified (inherent) | `worker-scan.ts` |
| Delta publish | O(change), never O(n) | Verified (point lookups) | `installer.ts` delta path |
| Snapshot install | O(n) one-time pass | Verified (documented not hot path) | `installer.ts`, `idb-store.ts:995` |
| Pointer/active-manifest checks | O(1) keyed reads | Verified | `schema.ts` keyed meta |

---

## 2. Navigation projection (`sparse/nav-build.ts`, `sparse/nav-projection.ts`)

**Build cost — O(n), claimed honestly.** `buildNavProjection` runs one pass over the ordered record
stream: filter → group/selected-first partition → assign ordinal ladder. The source states plainly
that construction is *O(n), not O(1)/O(log n)*, and is paid once per `(revision, fingerprint)`.
`schema.ts` / `data-hub-sparse-provider.ts` cache the projection keyed by
`(ref, revision, fingerprint)` so a repeat query does not rebuild. `fingerprintOf` hashes query,
grouping, sorted selected-first keys, sort key, and presentation into an FNV-1a hex string — a
**different fingerprint is a different projection**, so changing query/filter invalidates the cache
by design.

**Off-thread build.** `buildNavProjectionOffThread` runs the same phase machine either in a module
worker or cooperatively sliced on the main thread, so the O(n) build does not create one long task.
Output is identical by construction (shared `runBuild` phases) — verified in source comments and the
`offthread-build.ts` entry.

**Query cost — O(1)/O(log n).** With a built projection:

- `firstEligible` / `lastEligible` index `eligibleOrdinals[0]` / `[eligibleOptions-1]` → **O(1)**.
- `eligibleRank` and `insertionRank` binary-search the sorted `eligibleOrdinals` ladder → **O(log k)**.
- `nextEligibleAfter` / `previousEligibleBefore` use those ranks → **O(log k)**.
- `ordinalAtRow` binary-searches `visualRowByOrdinal` (monotonic across ordinals) → **O(log n)**.
- `locateKey` builds a `keyToOrdinal` `Map` lazily on first call (**O(n) once**), then **O(1)** per
  lookup.

**The one caveat — `seekEligibleFromRow`.** It binary-searches to a starting ordinal, then advances
linearly to the nearest eligible ordinal. If the nearest eligible option is far away (e.g. a long
run of disabled options), that scan is **O(n)** worst case, not O(log n). The production
option-level paths do **not** use this scan: `DataHubSparseProvider.locateOption` uses `locateKey`
(O(1) after one lazy O(n) map build), and the P04-S1 `NavigationIndex` adapter
(`firstSelectable`/`lastSelectable`/`nextSelectable`/`previousSelectable`) uses the O(1)/O(log k)
ladder (`firstEligible`/`lastEligible`/`nextEligibleAfter`/`previousEligibleBefore`). The row-space
helper `seekFromRow` (which calls `seekEligibleFromRow`) is exposed on the richer
`DataHubNavigationIndex` for callers that speak in logical rows; there a scan to the next eligible
row is inherent. Stated here so the O(log n) claim is not over-read.

**Pure-helper fallback.** `locateKeyInProjection` is a linear scan documented as a *guarded fallback*
("callers should use the persisted reverse index"). It is **O(n)** and is not the production
`locateKey` path. Keep it out of hot loops.

---

## 3. Search (`search/indexeddb-range.ts`, `search/worker-scan.ts`, `search/registry.ts`)

- **`indexeddb-range` (prefix)** — reads only `limit(+1)` rows from a keyed range per page via the
  gate-enforced reader; never enumerates the dataset. `maxPageSize` is 500. It reports
  `substring: false` and downgrades substring to prefix. Cost per page **O(limit)**.
- **`worker-scan` (substring/contains)** — explicitly **O(n)** over the pinned revision; pages with
  an `afterKey` cursor so a page never re-reads earlier keys, and can run in a module worker (same
  pure generator inline or off-thread, no eval). Cancellation is checked between pages and records.
- **`IndexRegistry`** — lazy per-identity index; single-flight for concurrent same-identity builds;
  identity equality is structural (ref + revision + versioned policy id) so a stale identity is
  never reused; LRU-evictable under a working-set budget (`maxIndexes`, default 4); queries carry a
  monotonic generation and superseded/aborted queries resolve `{ cancelled: true }` with no rows.

Verdict: bounds match the implementations; the O(n) character of substring search is documented,
not hidden.

---

## 4. Publish / install (`storage/installer.ts`, `storage/idb-store.ts`)

- **Delta publish is O(change).** The delta path performs point lookups keyed by
  `(datasetKey, scopeIdentity, revision, key)` and writes a new manifest at
  `manifestKey(datasetKey, scopeIdentity, revision)`; it does **not** materialize the full dataset,
  does **not** `streamOrdered`-scan, and does **not** do an O(n) copy. A linear parent chain
  (`origin`/`baseRevision`) is walked by `resolveChain`, bounded by chain length (one hop per
  published delta), not by dataset size.
- **Snapshot install is O(n) once**, and is documented as such (`idb-store.ts:995`: "O(n) pass per
  snapshot; NOT used on the per-navigation hot path").
- **Active pointer / manifest / generation reads** are single keyed `get`s (O(1)).
- **Authorization fencing at commit** adds a constant-cost gate check inside the transaction, not a
  data-proportional scan.

---

## 5. Sync and scheduling (`sync/coordinator.ts`, `sync/leader.ts`, `sync/idle-gc.ts`)

- Coordinator retry is bounded: default `maxAttempts = 3`, exponential backoff
  `min(5000, 50 * 2^(n-1))` ms; `access-blocked` fails closed with no retry loop.
- Leadership is a one-shot Web Lock probe plus a persisted epoch read — not a lock held across
  network I/O. Validate/authorize is a short keyed transaction.
- Idle GC and lease heartbeats are best-effort background work (documented as optimizations, not
  SLOs); GC retention uses a time-based floor with fail-safe `'unknown'` lease handling.

No unbounded per-item loops were found on these paths; costs are per-attempt/constant with explicit
budgets.

---

## 6. Resource bounds (`config.ts`, `transport/`)

`DEFAULT_CONFIG` bounds memory: `maxChunkBytes` 8 MiB, `maxInFlightBytes` 16 MiB,
`maxQueuedChunks` 64, `maxPageSize` 500, `maxStalenessMs` 5 min. `BoundedQueue` and
`StreamDownloader` enforce these and honor `AbortSignal`. These are the load-bearing limits that
keep a large-dataset operation from degenerating into unbounded memory growth.

---

## 7. Findings

1. **No complexity claim was found to be false.** The O(1)/O(log n) claims on the navigation hot
   path are backed by precomputed arrays and binary search; the O(n) costs (projection build,
   substring scan, snapshot install, first `locateKey`) are all documented as such.
2. **Two slow paths must stay documented so they are not over-claimed:**
   - `seekEligibleFromRow` can scan linearly to the nearest eligible option (worst case O(n)) — it
     is the row-space adapter, not the keyboard hot path.
   - `locateKeyInProjection` is an O(n) fallback; production uses `locateKey` (lazy O(n) once, then
     O(1)).
3. **Projection cost is per `(revision, fingerprint)`.** Changing query/filter/sort/presentation
   changes the fingerprint and forces an O(n) rebuild; this is by design and is the reason the
   build policy (`auto`/`eager`/`on-demand`) and off-thread build exist.
4. **Worker offload** keeps the O(n) build and O(n) substring scan off the main thread; both share
   the exact inline implementation (no divergence).

## 8. Source index

| Concern | File |
|---|---|
| Projection build (O(n)) | `packages/data-hub/src/sparse/nav-build.ts` |
| Projection queries (O(1)/O(log n)) | `packages/data-hub/src/sparse/nav-projection.ts` |
| Navigation index (locateKey, adapters) | `packages/data-hub/src/sparse/data-hub-navigation-index.ts` |
| Off-thread build | `packages/data-hub/src/sparse/offthread-build.ts` |
| Provider cache by fingerprint | `packages/data-hub/src/sparse/data-hub-sparse-provider.ts` |
| Prefix search engine | `packages/data-hub/src/search/indexeddb-range.ts` |
| Substring scan engine | `packages/data-hub/src/search/worker-scan.ts` |
| Index registry (lazy, single-flight, LRU) | `packages/data-hub/src/search/registry.ts` |
| Delta publish / install (O(change)/O(n)) | `packages/data-hub/src/storage/installer.ts` |
| Keyed schema / meta | `packages/data-hub/src/storage/schema.ts` |
| Config bounds | `packages/data-hub/src/config.ts` |
| Retry budget / backoff | `packages/data-hub/src/sync/coordinator.ts` |
