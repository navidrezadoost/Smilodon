# P04-S2 Performance Addendum — Navigation-Index Construction & Seek Costs

Program: Smilodon 2.0
Workstream: **P04-S3 / W00**
Directive: `V2-P04-S3_IMPLEMENTATION_AUTHORIZED` (review gate `V2-GATE-010`, `CONDITIONAL_GO`)
Subject of measurement: the sparse viewport stack shipped in **P04-S2** (`feat(p04): P04-S2 real
data-hub sparse viewport provider`, commit `3db1765`).
Baseline for this addendum: `8801249` (P04-S2 docs SHA record).

This addendum measures the gaps the P04-S3 directive listed as the motivation for the variable-height
/ scroll-anchor work. It is **measurement and execution-placement only** — the navigation algorithm
is unchanged (per the W00 hard rule). The only code change shipped under W00 is a *placement*
correction: the cold projection build can now run in a Worker (or cooperatively yielding on the main
thread) instead of a single synchronous main-thread task. See §7.

---

## 1. What was measured

| Category | Metric | Source |
|---|---|---|
| Cold NavigationIndex construction | projection build wall time, by execution placement (`sync` / `cooperative` / `worker`) | `result.json` → `trials[].buildMs` |
| Warm deep-seek latency | `getRows` p50 / p95 / max over 30 sampled deep offsets | `result.json` → `warmSeek` |
| Memory | `performance.memory.usedJSHeapSize` before/after each build; projection byte size | `trials[].usedHeapBefore/After`, `projectionBytes` |
| Worker↔main transferred bytes | structured-clone size proxy (records in + projection out) | `trials[].transferredBytes` |
| IDB records inspected | `records` materialized; per-seek `resolveByKeys` batches | `trials[].recordsInspected`, `warmSeek.resolveBatches` |
| IDB ops executed | `streamOrdered` pages / nav read / nav write (instrumented on `ScopedHub`) | `trials[].streamOrderedPages/navReads/navWrites` |
| Main-thread Long Tasks | `PerformanceObserver('longtask')` durations during each build | `trials[].longTasks`, `maxLongTask` |
| Materialized record count | records streamed into memory for the build | `trials[].recordsInspected` |
| Mounted DOM count | `document.querySelectorAll('*').length` at rest | `results[].mountedDom` |
| Ran in Worker? | whether the build executed in the module Worker | `trials[].ranInWorker` |

## 2. Benchmark method (reproducible)

**Hardware / runtime**

- CPU: AMD Ryzen 9 7845HX (24 logical), Linux x86_64
- Node: v24.13.1; TypeScript 5.9.3; esbuild (workspace
  `node_modules/.bin/esbuild`); Playwright 1.59.1
- Browser: **Chromium 147.0.7727.15** (headless, `--enable-precise-memory-info --no-sandbox`)
- Storage: Chromium's **native IndexedDB** (not fake-indexeddb)

**Command**

```sh
NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
  node docs/v2/p04/evidence/w00-performance/run.mjs
```

The runner (`docs/v2/p04/evidence/w00-performance/run.mjs`) bundles `entry.ts` to a browser ESM
fixture with esbuild and bundles `packages/data-hub/src/worker/worker-entry.ts` **in place** (so its
relative imports resolve) into a module Worker. It serves both over a loopback HTTP server, drives
`window.__SP3W00__.runAll(workerUrl)` with Playwright Chromium, and writes
`docs/v2/p04/evidence/w00-performance/result.json` + `result.txt`.

**Seed / dataset shape**

Deterministic synthetic dataset: `opt-<6-digit>` keys, `{ label, n }` values, sizes
**5,000 / 50,000 / 100,000**. Query `''` (no filter), single selected key at the middle index
(selected-first enabled). Each size: install once, stream records once, then run all three build
placements against the **same** in-memory `records` array (IDB install is the fixed cost, not the
build), then a warm-seek provider trial on the same hub.

**Artifacts**

- `docs/v2/p04/evidence/w00-performance/result.json` (machine-readable)
- `docs/v2/p04/evidence/w00-performance/result.txt` (human summary)
- `docs/v2/p04/evidence/w00-performance/entry.ts` (measurement source)
- `docs/v2/p04/evidence/w00-performance/run.mjs` (harness)

## 3. Cold NavigationIndex construction — results

Build of the `NavProjectionData` over the materialized records. `sync` = P04-S2 behavior; `cooperative`
= `buildNavProjectionOffThread` phased/yielding on the main thread; `worker` = inside the real module
Worker.

| size | placement | buildMs | maxLongTask(ms) | ranInWorker | transferred (B) | projection (B) |
|---:|---|---:|---:|:--:|---:|---:|
| 5,000 | sync (P04-S2) | 1.8 | 0 | no | 0 | 65,000 |
| 5,000 | cooperative | 66.7 | 0 | no | 0 | 65,000 |
| 5,000 | worker | 11.6 | 0 | **yes** | 585,000 | 65,000 |
| 50,000 | sync (P04-S2) | 11.6 | 0 | no | 0 | 650,000 |
| 50,000 | cooperative | 433.5 | 0 | no | 0 | 650,000 |
| 50,000 | worker | 49.7 | 0 | **yes** | 5,850,000 | 650,000 |
| 100,000 | sync (P04-S2) | 21.3 | 0 | no | 0 | 1,300,000 |
| 100,000 | cooperative | 833.6 | 0 | no | 0 | 1,300,000 |
| 100,000 | worker | 266.1 | 0 | **yes** | 11,700,000 | 1,300,000 |

**Honest finding — the synchronous P04-S2 build is *not* a Long Task at these sizes on this machine.**
At 100k the flat-query projection build completes in ~21 ms — below Chromium's 50 ms Long Task
threshold — so `PerformanceObserver('longtask')` reports **no** Long Tasks for any placement, including
`sync`. The O(N) build over plain records is cheap in absolute terms. The "substantial synchronous O(N)"
risk the directive flagged is therefore **not reproduced at ≤100k for the flat, no-grouping,
no-filtering case**. It *would* appear with heavier per-record predicates, grouping into many buckets,
or larger N; the placement fix (`worker`/`cooperative`) is the forward-looking safeguard, not a
correction for a currently-observed stall.

**Cost of each placement**

- `cooperative`: correct and yields between bounded slices (main-thread wall time is much longer —
  66/433/833 ms — because it deliberately surrenders the frame between slices; individual slices stay
  small). Good for SSR / no-Worker fallbacks when input responsiveness matters more than total time.
- `worker`: runs truly off-thread (`ranInWorker=true`), main thread freed during the build, but pays a
  **structured-clone round-trip**: ~0.585 MB / 5.85 MB / 11.7 MB transferred; at 100k the clone
  dominates (266 ms end-to-end vs 21 ms compute). So for ≤100k flat builds the sync path is both faster
  *and* below the Long Task threshold — the worker is a safety valve for heavy configs / larger N, not
  the default.

## 4. Warm deep-seek latency — results

`DataHubSparseProvider.getRows(snap, { offset, limit:40 })` at 30 pseudo-random deep offsets after the
projection is built and persisted, via real native IDB.

| size | p50 ms | p95 ms | max ms | per-seek `resolveByKeys` batches |
|---:|---:|---:|---:|---:|
| 5,000 | 0.6 | 1.2 | 1.3 | 30 |
| 50,000 | 0.6 | 0.8 | 0.9 | 30 |
| 100,000 | 0.6 | 0.7 | 0.7 | 30 |

Warm deep seeks are **sub-millisecond at p50 and ≤1.3 ms at p95/max across all sizes** — depth does
not degrade seek latency (binary search over the projection + one chunked `resolveByKeys` page read per
seek). This confirms the P04-S1/S2 sparse design goal: scrolling to an arbitrary deep offset is cheap
and O(log N) in practice.

> Note on instrumentation: `projectionReads` reports 0 because the provider reuses the projection built
> for the same `snap` in-memory for these seeks rather than re-reading the `nav` store; `resolveBatches`
> = 30 (one per seek) confirms the per-seek IDB read path is exercised. `streamOrderedPages` likewise
> reads 0 in the trial rows because the projection build was fed the already-materialized stream; the
> IDB read cost is captured on the warm-seek path instead.

## 5. Memory — results

`performance.memory.usedJSHeapSize` sampled immediately before and after each build (Chromium
`--enable-precise-memory-info`). Heap deltas are **GC-noisy** (negative deltas indicate a GC cycle landed
between the two samples), so they bound order of magnitude, not exact retention.

| size | sync heapΔ (B) | cooperative heapΔ (B) | worker heapΔ (B) | projection (B) |
|---:|---:|---:|---:|---:|
| 5,000 | +716,432 | +574,936 | +219,798 | 65,000 |
| 50,000 | −7,139,548 | +5,162,308 | +2,060,270 | 650,000 |
| 100,000 | −2,775,016 | +8,820,508 | +8,834,674 | 1,300,000 |

Peak observed `usedJSHeapSize` at 100k was ~43.8 MB. The projection itself is **compact typed arrays**:
`65 KB / 650 KB / 1.3 MB` at 5k/50k/100k — ~13 bytes/row, independent of record value size. There is
**no second dense array of row objects**: the projection is exactly the `order`/`eligibility`/
`eligibleOrdinals`/`visualRowByOrdinal`/`groupHeaderRows` typed arrays (+ `keysByOrdinal` string table).
The larger heap deltas are dominated by the materialized source `records` array held for the benchmark,
not the projection — production holds records only transiently during the stream→build step.

## 6. Placement / execution verification

- **Sync** (`ranInWorker=false`): the P04-S2 single-task build. Measured for baseline.
- **Cooperative** (`ranInWorker=false`, phased): `createPhasedBuild` runs FILTER→ORDER→ASSIGN in bounded
  slices (slice=4096) yielding to `requestAnimationFrame`; output byte-identical to sync (unit-verified,
  `packages/data-hub/tests/sparse/offthread-build.spec.ts`).
- **Worker** (`ranInWorker=true`): `createModuleNavWorkerFactory` drives the real `data-hub` module
  worker (`worker-entry.ts` case `'buildNavProjection'`), which rebuilds predicates from serializable
  descriptors and runs the identical phase machine; projection is structured-cloned back.

Fallback is total: if no worker factory or predicates are non-serializable, or the worker throws, the
cooperative main-thread path is used (a projection open never fails on a worker error).

## 7. W00 code change (placement only)

The W00 hard rule — *cold NavigationIndex construction must not do substantial synchronous O(N) on the
main thread; fix execution placement, not the algorithm* — is honored as follows:

- `packages/data-hub/src/sparse/nav-build.ts` — the sync `buildNavProjection` now delegates to a shared
  resumable phase machine (`createPhasedBuild`/`BuildPhases.step`). **Output unchanged.**
- `packages/data-hub/src/sparse/offthread-build.ts` (new) — `buildNavProjectionOffThread` routes to the
  Worker when serializable, else cooperative main-thread scheduling; exposes `lastBuildReport()`.
- `packages/data-hub/src/worker/worker-entry.ts` — new `'buildNavProjection'` request handler.
- `packages/data-hub/src/transport/protocol.ts` — `WorkerRequestType` += `'buildNavProjection'`.
- `packages/data-hub/src/sparse/data-hub-sparse-provider.ts` — `loadOrBuildProjection` calls
  `buildNavProjectionOffThread`; accepts `navWorkerFactory` / `serializablePredicates`; exposes
  `lastBuildReport()`. **Default behavior (no worker) is the cooperative path — same output.**
- `packages/data-hub/src/sparse/index.ts` — exports the new surface.
- `packages/data-hub/tests/sparse/offthread-build.spec.ts` (new) — 6 tests: phased == sync (flat and
  grouped/200 groups), worker-request deserialize identical, cooperative yields between slices, routes
  to worker, falls back on worker throw. **All pass.**

No navigation algorithm change. `FenwickTree.resize()` untouched (ADR-010).

## 8. Storage-policy conformance (`nav` store)

The projection store is **revision-scoped, transactionally published, and Access-Gate-protected**
(verified in code):

- **Revision-scoped**: primary key = `navKey(datasetKey, scopeIdentity, revision, fingerprint)`
  (`sparse/nav-store.ts` `projectionId`). A projection only reads back for the *exact* revision + query
  fingerprint; any revision change is a different key (no stale read).
- **Transactionally published**: `readNavProjection`/`writeNavProjection`/GC all run inside
  `withTransaction(db, [STORE_NAV], 'readonly'|'readwrite', …)` (`sparse/nav-store.ts`) — IndexedDB
  commits are durable and atomic; `withTransaction` resolves only on commit.
- **Access-Gate-protected**: every `ScopedHub.readNavProjection`/`writeNavProjection`/`gcNavProjections`
  calls `this.guard(ref)` first (`access/scoped-hub.ts`), so an unlocked/expired scope cannot read or
  write projections.

## 9. Gaps carried forward to W01–W09

These are the *substantive* P04-S3 workstreams that W00 does **not** address (this addendum only
closes the measurement + placement gap):

- **Geometry ownership / measurement contract** (W01–W02): who owns measured height, snapshot identity,
  layout generation, scroll-position authority.
- **Variable-height height index** (W03): separate header/option baselines, sparse prefix-sum corrections,
  inverse (offset→row) under real measurements.
- **Scroll-anchor preservation** (W04): stable-key anchor + fallback when key disappears.
- **Real DOM `ResizeObserver` adapter** (W05) and **GM-01..GM-16 browser tests** (W06).
- **Geometry benchmarks 5k/50k/100k** (W07) and **full regression gate** (W08).

## 10. Summary

- **P04-S2's sync projection build is fast** (≤21 ms at 100k flat) and, on this hardware/browser, **does
  not produce Long Tasks** up to 100k — the placement fix is a safeguard for heavier configs / larger N,
  not a correction for an observed stall here.
- **Worker placement works** and is available as a fallback, at a structured-clone cost (~0.585–11.7 MB).
- **Warm deep seeks are sub-millisecond** (p50 0.6 ms) and depth-independent.
- **The projection is compact** (~13 B/row typed arrays, no dense row-object array).
- **`nav` store is revision-scoped, transactional, and gate-protected.**
- The remaining P04-S3 risk is **variable-height geometry and scroll-anchor consistency** — deferred to
  W01–W09 as required.
