# V2-GATE-014 — P05-R1 GC Correctness Qualification Closeout

- **Review ID:** `V2-GATE-014`
- **Prior disposition:** `GC_CORRECTNESS_ACCEPTED — PHASE_GATE_PENDING`
- **Closeout status (this document):** **qualification evidence complete; final TL ratification PENDING**
- **Scope:** P05-R1 revision-lifecycle / GC scalability remediation (ADR-014, ADR-015)
- **Reference baseline (implementation):** `ba4a06e` (ancestor-protection GC fix) + the A1–A3 evidence
  commits below.
- **Legacy Core:** FROZEN. **Push / Merge / npm publication:** NOT AUTHORIZED. **Version changes:**
  NOT AUTHORIZED.
- **Directive:** `SMILODON-V2`

> This document assembles the evidence the directive required to close out `V2-GATE-014` (tasks A1–A4).
> It **does not** itself accept the gate. It distinguishes plainly between **implementation
> validation** (what the code is proven to do, below) and **final TL ratification** (a separate
> decision the Technical Lead still owes). Nothing here re-marks a measured limit as passing.

---

## 1. What the prior gate accepted, and what was still open

`V2-GATE-014` recorded GC **correctness** as **accepted** (`GC_CORRECTNESS_ACCEPTED`) but held the
**phase gate** open (`PHASE_GATE_PENDING`) pending four closeout items the directive enumerated:

| Item | Requirement | Location |
| --- | --- | --- |
| **A1** | Revision-**identity** safety & liveness tests (per-revision row sets, not aggregate counts) | `tests/sync/gc-revision-identity.spec.ts` |
| **A2** | 100k scalability measurements across the A2 workload list | `tests/sync/perf-100k-gate014.spec.ts` → `evidence/p05-r1-perf/gate014-perf-run.txt` |
| **A3** | WebKit qualification on **real** IndexedDB via a version-matched container | `docs/v2/p06/evidence/cross-browser-gc/` |
| **A4** | Inventory of skipped tests + ADR-014 implementation-vs-ratification wording | §4 / ADR-014 |

All four are now complete and committed (see §5). **The gate is not yet accepted** — this closeout is
the document the TL reviews to make that decision.

---

## 2. A1 — GC revision-identity safety & liveness

**File:** `packages/data-hub/tests/sync/gc-revision-identity.spec.ts` (commit `3f10ba7`, **8/8 pass**).

The prior `gc-adr014.spec.ts` proved safety partly via **aggregate** row counts, which cannot fully
distinguish "the right rows survived" from "the right *number* of rows survived." A1 closes that gap
by reading the concrete persisted rows owned by a specific revision — via its `recordKeyPrefix` key
range — and asserting exact presence/absence **per revision identity**.

| Case | What it proves |
| --- | --- |
| 3-deep overlay chain present | active + every `resolveChain(active)` ancestor physically present |
| unrelated retired reclaimable + storage shrinks | a non-protected retired revision is reclaimed and retained storage actually **decreases** |
| live lease blocks, then frees | a live lease protects a retired revision; once released (time floor) it is reclaimed |
| flatten → `origin === undefined` | a successful flatten removes dependence on superseded ancestors |
| superseded ancestors reclaimed | ancestors become reclaimable once no longer in `resolveChain(active)` |
| interrupted GC resumes | after a mid-batch abort, the next pass deletes only the remaining rows (no repeat unsafe delete) |
| frozen tab (unknown lease) | reclamation is bounded by the **time floor**, not lease cooperation — a frozen tab cannot pin forever |
| expired pinned reader → `REVISION_UNAVAILABLE` | a pinned read of a reclaimed revision fails with the **defined** error, never silently empty/mixed |

This complements (does not replace) `gc-failure-injection.spec.ts` and `gc-adr014.spec.ts` (17 tests),
and the three-engine real-IndexedDB harness (§3).

---

## 3. A3 — WebKit on real IndexedDB (version-matched container)

**Harness:** `docs/v2/p06/evidence/cross-browser-gc/` (`run.mjs`, `entry.ts`) run inside
`mcr.microsoft.com/playwright:v1.59.1-noble`, matching the repository's pinned `playwright@1.59.1`
(`package-lock.json`). Evidence: `result.txt`, `result.json`, `webkit-container.md`.

The host environment could not launch WebKit directly (missing `libicu74`/`libxml2`/`libflite1`); the
version-matched container resolves that **without** changing the pinned Playwright version. Every
case runs against **real native IndexedDB** in a fresh browser context (fresh origin storage) per
`(browser, case)`.

**Result: 18/18 PASS across Chromium 147.0.7727.15, Firefox 148.0.2, and WebKit 26.4**, `webLocks=true`
on every case, `consoleErrors=0`.

| Case | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| gc-active-preserved (`protectedAncestorsRetained:true`, activeRows 403) | PASS | PASS | PASS |
| gc-resumable | PASS | PASS | PASS |
| recover-staging | PASS | PASS | PASS |
| pinned-reclaimed (throws `REVISION_UNAVAILABLE`) | PASS | PASS | PASS |
| cross-tab-lock (totalReclaimed=1) | PASS | PASS | PASS |
| cross-tab-two-pages (two distinct connections, reclaimed=1) | PASS | PASS | PASS |

The WebKit host-library gap noted in the earlier ADR-014 status is **closed for qualification
purposes**; it was an environment gap, not a product defect.

---

## 4. A2 — 100k scalability measurements

**Harness:** `packages/data-hub/tests/sync/perf-100k-gate014.spec.ts`
(`BENCH=1`; opt-in, like `perf-100k.spec.ts`). **Full run: 5/5 pass**; raw log committed at
`docs/v2/p05/evidence/p05-r1-perf/gate014-perf-run.txt` (commit `ef8c830`). Read-path and delta
baselines remain in `evidence/p05-r1-perf/metrics.txt` and `P05-R1-100K-PERFORMANCE.md`.

**Caveat (unchanged):** absolute O(N) times for full-scan/reclaim/flatten are **fake-indexeddb-bound**
and not representative of native IndexedDB throughput; the *algorithmic* and *lifecycle* properties
(stabilization, bounded blocking, idempotent recovery, zero mixed reads) are the point and are proven
independently by the conformance + real-IndexedDB harnesses. **No invented PASS thresholds** are
applied — measurements are reported as measured.

### 4.1 Measured evidence (one representative run)

| Workload | Key measurement |
| --- | --- |
| Cold install N=100,000 | 16,233 ms; maxSyncBlock 531.4 ms; rows 100,000; ≈15.16 MB; RSS 564.3 MB / heap 216.8 MB |
| Warm validation N=100,000 | p50 51.65 / p95 53.74 ms |
| 20 successive publications (PUB_N=10k) | growthPerRev **all 0 B**; retainedRevisions **all 1**; finalRows 10,000; ≈1.48 MB; **stabilized = true** |
| navAfter20Updates | p50 2.76 / p95 3.78 ms |
| smallDelta(100) | p50 1.87 / p95 2.17 ms |
| largeDelta(20,000) | p50 529.84 / p95 536.08 ms |
| tombstoneDelta(5,000) | p50 63.94 / p95 66.36 ms |
| compaction(flatten) TAIL 6k | 2,704 ms; maxSyncBlock 10.2 ms; txns rw 6 / ro 14 |
| GC reclaim TAIL 6k | 6,484 ms; peakRows 24,750 → postGcRows 6,000; recordsReclaimed **18,750**; revisionsReclaimed 4; maxSyncBlock 9.5 ms |
| interrupted-GC recovery | converged = true (resume is an idempotent no-op after a full pass — see note) |
| sparse-query-during-publication | p50 0.37 / p95 0.46 ms; **errors 0**; publishWall 1,057 ms (max 861.91 ms = single-threaded publish stall, as documented) |

**Note on the recovery row:** after the main GC pass reclaims all retirees, the abort-then-resume
sequence has nothing left to delete (`abortedDeletedRows 0`, `resumedDeletedRows 0`). It therefore
demonstrates **idempotent re-run convergence** rather than partial-progress resume; the *partial*
resume property is proven directly by the A1 interrupted-GC test and `gc-resumable` (both browsers).

### 4.2 A benchmark defect found and fixed during closeout (`ef8c830`)

The 100k harness hung indefinitely in the compaction/GC test at ~6k rows. Root cause: `recordsStats`
JSON-stringified every row's `value`; flattened bases persist tombstones as `value === undefined`, and
`JSON.stringify(undefined)` returns the *value* `undefined` (not a string), so `.length` threw inside
the fake-indexeddb `onsuccess` handler — **swallowed**, leaving the promise permanently pending. Fixed
by serialising tombstones conservatively and wrapping the loop in a reject-on-error `try/catch`, and
by reading via a single `getAll()` (fake-indexeddb 6.2.9 also aborts a long-lived readonly cursor with
`AbortError` over the mixed flattened-base store). This is a **harness** defect, not a product defect;
the full run now completes.

---

## 5. A4 — Skipped-test inventory & ADR-014 wording

### 5.1 Skipped-test inventory

Full suite (BENCH off): **418 passed | 10 skipped (428)**, 0 failed.

| Source | Skipped | Gate | Purpose |
| --- | --- | --- | --- |
| `tests/sync/merge-amplification.spec.ts` | 4 | `describe.skipIf(!BENCH)` | read-amplification sweep at N = 2k/20k/50k/100k |
| `tests/sync/perf-100k.spec.ts` | 1 | `describe.skipIf(!BENCH)` | 100k end-to-end read/delta latency profile |
| `tests/sync/perf-100k-gate014.spec.ts` | 5 | `describe.skipIf(!BENCH)` | V2-GATE-014 closeout benchmark (§4) |

**All 10 skipped tests are `BENCH`-gated opt-in benchmarks.** None is a silently disabled correctness
test; each runs and asserts when `BENCH=1` (the gate014 set has been run to completion, §4). The
earlier "410 passed | 5 skipped" figure predated the gate014 file; the count is now 418/10/428.

### 5.2 ADR-014 wording

ADR-014's status was rewritten (commit `38ec570`) to state: **implementation design validated; TL
ratification pending — implementation validation ≠ final ratification**, and that **V2-GATE-014 is
not accepted** until this closeout is reviewed. Its evidence list was refreshed (A1 suite, WebKit
qualified, current suite counts, gate014 evidence log). No P05 report or raw evidence was altered.

---

## 6. Summary of qualification evidence

| Dimension | Evidence | Verdict |
| --- | --- | --- |
| GC revision-identity safety & liveness | `gc-revision-identity.spec.ts` (8) + `gc-adr014` (17) + `gc-failure-injection` | **validated** |
| Never delete active / overlay ancestors | `protectedAncestorsRetained:true` in 3 engines; `gc-active-preserved` | **validated** |
| Real-IndexedDB across engines | 18/18 PASS, Chromium 147 / Firefox 148 / **WebKit 26.4**, webLocks=true | **validated** |
| Bounded storage under republish | 20 publications → growth 0 B/rev, retained 1 | **validated** |
| Bounded main-thread block (GC/flatten) | maxSyncBlock ≤ 10 ms at TAIL 6k | **validated** |
| Interruptible / idempotent reclaim | A1 interrupted-resume, `gc-resumable`, recovery line | **validated** |
| No mixed reads during publish | sparse-query-during-publication errors = 0 | **validated** |
| 100k absolute throughput | fake-IDB-bound; measured, no invented thresholds | **measured, not gated** |
| Full suite regressions | 418 passed / 10 skipped (all BENCH) / 0 failed | **clean** |

---

## 7. Disposition

- **Implementation:** validated for the GC correctness + scalability-remediation scope above.
- **Gate:** **`PHASE_GATE_PENDING` remains** — this closeout is the input to the TL's decision. It
  does **not** set `GC_CORRECTNESS_ACCEPTED` to a final acceptance, and it does not accept the phase.
- **Not authorized / unchanged:** Push, Merge, npm publication, version changes, Legacy Core (FROZEN).

### Commits in this closeout

| Commit | Purpose |
| --- | --- |
| `3f10ba7` | A1 — GC revision-identity safety & liveness tests |
| `c691ba6` | A3 — WebKit real-IndexedDB GC qualification via Playwright container |
| `5e5f25b` | A2 — 100k closeout benchmark (initial) |
| `03d8c2c` | A2 — bound GC/compaction/recovery workload wall time |
| `ef8c830` | A2 — fix tombstone-value hang; capture full gate014 perf run |
| `38ec570` | A4 — ADR-014 implementation-vs-ratification wording + evidence refresh |
