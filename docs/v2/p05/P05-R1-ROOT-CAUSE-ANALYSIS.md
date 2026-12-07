# P05-R1-W01 — Root-Cause Analysis of the Sync Persistence Pipeline

**Track:** P05-R1 (storage/sync scalability remediation), work item W01.
**Authorization:** `V2-GATE-013` → `SYNCHRONIZATION_ACCEPTED_WITH_MANDATORY_SCALABILITY_REMEDIATION`.
**Status:** Investigation complete. **No redesign applied.** This report establishes the *measured*
cause of the 100k slowdown/stall and the two mandated remediations, **before** any design choice in
ADR-014 / ADR-015.

> Prior P05 reports and raw evidence are preserved unchanged. This document does **not** re-mark the
> 100k benchmarks as passing; it explains *why* they are slow and unaccepted.

---

## 1. Method (what was measured, how)

Harness: `docs/v2/p05/evidence/r1-w01/{entry.ts, run.mjs}`.

- Runs the **real** `SnapshotInstaller` + `IdbStore` from source (esbuild bundle) against **Chromium
  147's native IndexedDB** in a real browser context.
- **Prototype-level IDB probe:** `IDBDatabase.prototype.transaction` is patched once (gated by an
  `enabled` flag and a tracked-DB-name set) so *every* transaction the real code opens is counted and
  timed. Each transaction/request is attributed to its object store; `getAll` rows materialized and
  `openCursor` steps are counted (the O(N) cost markers). Store/tx proxies set properties on the real
  target (native IDB accessors reject Proxy receivers — see §6).
- **Per-stage timing:** the installer's private `stageRows` / `publish` / `publishDelta` and the
  store's `streamOrdered` are wrapped to time each pipeline stage independently. The in-memory delta
  application is derived as `applyDelta − materialize − staging − publish`.
- **Isolation:** **one fresh browser context (fresh DB) per (size, workload)** so each sample reports
  only its *own* retired-revision footprint and memory is bounded to a single operation.
- **Physical storage:** row counts per store are read on a *separate* connection after the sample, so
  "retired" rows (records belonging to superseded revisions) are measured, not inferred.

Reproduce:
```
NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
  SP5R1W01_SIZES=5000,50000,100000 \
  SP5R1W01_WORKLOADS=cold,warm,small-delta,medium-delta,large-delta,successive \
  node docs/v2/p05/evidence/r1-w01/run.mjs
```
Workloads: `cold` = first full install on an empty DB; `warm` = second full re-install over an
existing revision; `{small,medium,large}-delta` = 1% / 10% / 20% upserts applied via `applyDelta`
onto the active revision (seed install excluded from the reported stages); `successive` = 20
consecutive full installs.

Raw outputs (unchanged): `evidence/r1-w01/{5k,50k,100k-cold,100k-warm,100k-small-delta}.{json,txt}`.

---

## 2. The pipeline as implemented (O(N) at every stage)

A full install (`install`) and a delta (`applyDelta`) **share a single persistence path**:

1. **`stageRows`** — per 500-record chunk, a `readwrite` tx writing 500 rows to `staging`. For N
   records: `ceil(N/500)` transactions, N puts.
2. **`publish` / `publishDelta`** — **ONE** `readwrite` tx over `[meta, manifests, records, staging]`
   that:
   - `getAll(STAGING)` — materializes **all** staged rows into memory, filters to this staging id;
   - issues **N `put`s** into `records` (one per record);
   - issues **N `delete`s** from `staging`;
   - writes the manifest, flips the active pointer, updates the generation counter.
   → **~2N requests inside a single transaction.**
3. **No old-revision GC:** nothing ever deletes the superseded revision's `records` rows. Each
   successful publish adds a full extra copy of the dataset to storage.

`applyDelta` additionally, **before** the shared publish path:
- `streamOrdered(baseRevision)` — a bounded-cursor **full scan** of the base revision;
- materializes the **entire** revision into a `Map`;
- applies the ops to the map;
- **re-stages ALL N rows** (not just the changed ones) in deterministic key order.

So a delta of *any* size rewrites the whole revision: scan N → re-stage N → getAll N → put N → delete
N, plus leaves the previous N rows retired.

---

## 3. Measured results

All times are wall-clock ms from the sample. `txMax` is the duration of the single slowest
transaction. `getAllRows` = rows materialized by `getAll(STAGING)`. `retiredRows` = physical
`records` rows belonging to non-active revisions.

| size | workload | total | staging | materialize | delta* | **publish** | tx | requests | getAllRows | txMax | retiredRows | usageΔ |
|-----:|----------|------:|--------:|------------:|-------:|------------:|---:|---------:|-----------:|------:|------------:|-------:|
| 5k   | cold     |   702 |     118 |           0 |      0 |     **567** | 14 |    15,010 |       5,000 |  567 |       0 |  2.1 MB |
| 5k   | warm     |  1306 |     232 |           0 |      0 |     **468** | 14 |    15,011 |       5,000 |  468 |   5,000 |  2.5 MB |
| 5k   | small-δ  |  1238 |     117 |          46 |      6 |     **454** | 13 |    15,016 |       5,000 |  454 |   5,000 |  2.5 MB |
| 5k   | medium-δ |  1221 |     114 |          46 |      6 |     **456** | 13 |    15,016 |       5,000 |  455 |   5,000 |  2.5 MB |
| 5k   | large-δ  |  1211 |     120 |          45 |      8 |     **461** | 13 |    15,016 |       5,000 |  461 |   5,000 |  2.5 MB |
| 5k   | 20× full | 16712 |    5327 |           0 |      0 |    **11161**| 280 |  300,219 |     100,000 |  648 |  95,000 |  8.7 MB |
| 50k  | cold     | 31970 |    8351 |           0 |      0 |   **23544** | 104 |   150,010 |      50,000 |23,544 |       0 | 15.2 MB |
| 50k  | warm     | 78984 |   18534 |           0 |      0 |   **26249** | 104 |   150,011 |      50,000 |26,249 |  50,000 | 27.7 MB |
| 50k  | small-δ  | 62880 |    8957 |         707 |     63 |   **28183** | 80 |   150,038 |      50,000 |28,182 |  50,000 | 24.9 MB |
| 50k  | medium-δ | 76764 |   15324 |         474 |     60 |   **27859** | 80 |   150,038 |      50,000 |27,859 |  50,000 | 24.5 MB |
| 50k  | large-δ  | 79469 |    8440 |         478 |    102 |   **37031** | 80 |   150,038 |      50,000 |37,030 |  50,000 | 29.3 MB |
| 100k | cold     | 85845 |   32161 |           0 |      0 |   **53540** | 204 |   300,010 |     100,000 |53,539 |       0 | 37.0 MB |
| 100k | warm     |238044 |   83254 |           0 |      0 |   **71038** | 204 |   300,011 |     100,000 |71,038 | 100,000 | 55.7 MB |
| 100k | small-δ  |231330 |   73595 |         921 |    125 |   **70586** | 155 |   300,063 |     100,000 |70,586 | 100,000 | 52.8 MB |

\* `delta` = in-memory op application (the *only* work proportional to the change set). For the 100k
small-delta it is **125 ms** out of a **~145 s** apply (231 s total − ~86 s cold seed). For delta
workloads the reported `total` includes the seed cold install; the seed is excluded from the stage
columns (`staging/publish` are reset before `applyDelta`).

---

## 4. Findings — the exact cause of the 100k slowdown

### F1. Publication is a single O(N)-request transaction that dominates every operation.
`publish`/`publishDelta` issues `~2N` requests (`N` puts to `records` + `N` deletes from `staging`,
after a `getAll(STAGING)` of all `N` staged rows) in **one** atomic transaction. `txMax` in the table
*is* that transaction: 23.5 s @50k, **53.5 s @100k cold, 71 s @100k warm**, 70.6 s for the 100k
small-delta. It is 62–74 % of cold total and the single largest cost everywhere.

### F2. Delta application does not scale with the change — it rewrites the whole revision.
For a **1 %** change at 100k, `applyDelta` still: `streamOrdered` the full base (cursorSteps =
100,098), re-stages **all 100,000** rows (`staging` = 73.6 s), then `getAll`s + `put`s + `delete`s all
100,000 rows (`publish` = 70.6 s). The actual change work (`delta`) is **125 ms**. Delta cost is
**invariant to change size**: at 5k, small/medium/large deltas are 1238/1221/1211 ms — statistically
identical. This is mandatory remediation **(b) efficient small-delta**, empirically confirmed.

### F3. Retired revisions are never reclaimed → storage grows without bound.
Every publish leaves the previous revision's rows in place. After a single warm re-install,
`retiredRows == N` (2× storage). After 20 successive installs at 5k: `rows=100,000` for 5,000 live
records (`retiredRows=95,000`, 20 published manifests retained). At 100k warm, `retiredRows=100,000`
and `usageΔ ≈ 56 MB` for a 100k-record dataset. This is mandatory remediation **(a) revision GC**,
empirically confirmed.

### F4. The 100k "warm stall" is the pipeline running to completion, made slow by F1+F2+F3.
The previously reported "100k warm stalls >4 min" is reproduced as a **completed** 238 s warm install
(§3, `100k/warm`): staging 83.3 s + publish 71.0 s + the seed. Two compounding effects:
- **Super-linear staging cost as the DB fills.** Staging the *same* 100k rows costs 32.2 s on an empty
  DB (cold) but **83.3 s** on a DB already holding a full 100k revision (warm) — 2.6× for identical
  work. The write path grows with existing database size because nothing is reclaimed (F3): the
  `records`/`staging` B-trees and the unused retired rows inflate every subsequent write. Staging
  scaling vs N: 118 ms @5k → 8.4 s @50k (≈71× for 10× data) → 32.2 s @100k cold (≈3.8× for 2× data).
- **A single multi-second atomic transaction.** 53–71 s inside one `readwrite` tx leaves the main
  thread blocked for that whole window (F1).
In the *old* single-context harness (no fresh DB per sample), successive samples accumulated
revisions on top of an already-filled DB; the warm install then ran for minutes and the next sample's
growing DB exhausted the renderer — read at the time as a "stall." With per-sample isolation the
operation **completes** but is still unacceptably slow and leaves ~2× storage behind.

### F5. Everything is on the main thread; there is no worker offload and no batching cap.
The 32 tables' worth of staging calls run `ceil(N/500)` transactions sequentially; the publish tx is
uncapped at `~2N` requests. `staging` at 100k = 200 transactions of 500 rows. No backpressure,
yielding, or chunked/batched commit exists in the publish path.

---

## 5. What this fixes and does NOT fix (scope discipline)

- This report **identifies** the causes. It does **not** choose the redesign. The design decisions are
  deferred to:
  - **ADR-014** — revision lifecycle + GC (addresses F3, and the storage-inflation half of F4).
  - **ADR-015** — incremental storage strategy (addresses F1, F2; the transactional half of F4).
- No public API, schema, or persisted-layout change has been made. Legacy Core remains frozen.
- The 100k benchmarks remain **unaccepted**; qualification (R1-W04) follows the remediations.

---

## 6. Harness notes / caveats (for reproducibility)

- **Runner cleanup hang (cosmetic, non-blocking):** at 50k/100k the Node runner sometimes does not exit
  promptly after `browser.close()` on a large context; **all results are written to `result.{json,txt}`
  before cleanup**, so evidence is complete. Processes were reaped manually during collection.
- **Delta totals include a cold seed.** For delta workloads the reported `total`/`wall` include one
  cold install (to create the base revision); the stage columns (`staging`, `publish`, `materialize`,
  `delta`) are reset immediately before `applyDelta` and therefore describe the delta alone.
- **Proxy caveat:** native IndexedDB accessors (`oncomplete`, `onerror`, …) throw "Illegal invocation"
  when assigned through a Proxy whose `set` forwards to the proxy receiver; the probe's tx Proxy sets
  properties on the real target to avoid this. The probe therefore observes the real transactions.
- **100k runs** were executed as separate single-workload jobs (fresh DB each, ~86–238 s per sample)
  to avoid cross-sample accumulation; Chrome launched with
  `--js-flags=--max-old-space-size=4096 --enable-precise-memory-info --no-sandbox --disable-dev-shm-usage`.

---

## 7. Conclusion

The synchronization *correctness* was accepted at V2-GATE-013 within tested scope. The measured
scalability failure is fully explained by three properties of the current persistence path:

1. **Publication is one ~2N-request atomic transaction** (F1) — 53–71 s at 100k.
2. **Delta rewrites the entire revision**; the change-proportional work is negligible (F2) — a 1 %
   change at 100k costs ~145 s, of which 0.125 s is the change.
3. **Retired revisions are never reclaimed**, so storage (and consequent write cost) grows without
   bound (F3); this makes warm re-installs 2–2.6× more expensive than cold (F4).

These map one-to-one onto the two mandated remediations: **revision GC** (ADR-014) and **efficient
incremental delta** (ADR-015). The next step is to author those two ADRs against this evidence, then
implement and re-qualify at 100k (R1-W04). No further redesign proceeds until those ADRs are recorded.
