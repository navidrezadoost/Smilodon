# P05-R1 — GC & Scalability Completion Report

- **Directive:** `SMILODON-V2 — P05-R1 REVISION_LIFECYCLE_AND_SCALABILITY_COMPLETION`
  (`P05_R1_GC_GO — P06_S1_CONTINUE`)
- **Program:** Smilodon 2.0, P05-R1
- **Date:** 2026-12-06
- **Worktree:** `v2/p00-baseline` (base `a8e9357` + accepted regression `1b18499`/`e9949be`/`7aace9b`)
- **Status:** **COMPLETE for review.** V2-GATE-014 remains **OPEN** (not ratified). No push/merge/publish.
- **Modules:** `packages/data-hub/src/storage/`, `packages/data-hub/src/sync/`, `packages/data-hub/src/access/`

> This directive explicitly does **not** accept or ratify the prior work; it runs the remaining
> lifecycle-GC and scalability-completion tasks end to end and surfaces every defect found. The
> accepted regression baseline (`1b18499`, `e9949be`, `7aace9b`) is preserved untouched.

---

## 1. Baseline preservation (Task 1)

The three accepted commits sit on top of `a8e9357` and were **not modified**:

| Commit | Subject |
| --- | --- |
| `1b18499` | test(p05-r1): merge read-path regression matrix + amplification harness |
| `e9949be` | fix(p05-r1): incremental resumable k-way merge + real delta/flatten integrity + ETag-only revalidation |
| `7aace9b` | docs(p05-r1): merge remediation report |

`P05-R1-REVIEW-VERDICT.md` is left **untracked** (never committed), per directive.

### The 4 skipped tests (pre-existing)

The suite reports **4 skipped** tests. They are **exactly** the four `describe.skipIf(!BENCH)`
benchmark cases (N = 2k / 20k / 50k / 100k) in
`packages/data-hub/tests/sync/merge-amplification.spec.ts`. They:

- exercise the **read/merge path only** (overlay read amplification under a tombstone-heavy head),
- are gated behind `BENCH=1` solely to keep the heavy O(N) workloads out of the routine CI run,
- have **no** bearing on GC, cross-tab coordination, or integrity — none of the areas this directive
  changes. They run green when `BENCH=1` is set.

This directive adds one more `BENCH=1`-gated case (`perf-100k.spec.ts`, Task 4), so the routine run
now shows **5 skipped**, all `BENCH`-gated by design (documented in §4).

---

## 2. Revision-lifecycle GC (Task 2 / ADR-014)

The ADR-014 storage engine was already largely implemented in `src/storage/installer.ts`
(`reclaimRetired`, `listRevisions`, retirement stamping in the publish transaction,
`REVISION_UNAVAILABLE`). While qualifying it end-to-end this directive **found and fixed a correctness
defect** in reclamation (below).

### 2.1 DEFECT FOUND — active overlay-chain ancestors were reclaimable (fixed)

`reclaimRetired` excluded only the **active revision itself** (`if (rev === activeRev) continue;`)
from reclamation candidates. It did **not** exclude the active revision's **ADR-015 overlay-chain
ancestors** (`origin`, `origin.origin`, …, base). Under ADR-015 a delta stores only its *changed* keys
and resolves every other key by walking up its chain; reclaiming an ancestor therefore **silently
corrupts the active resolved view** (keys that live only in the ancestor become unresolvable).

- **Reproduced** deterministically: with `r3` an active delta over `r2` over `r1`, a
  `reclaimRetired(retentionMs:0)` deleted `r1`/`r2` and then `r000010` (present only in `r1`) became
  unresolvable from the still-active `r3`. Now covered by `gc-failure-injection.spec.ts`
  ("concurrent GC and delta publication") and by the cross-browser `gc-active-preserved` case.
- **Fix** (`installer.ts` `reclaimRetired`): compute
  `protectedRevs = new Set(await store.resolveChain(ref, activeRev))` (plus `activeRev`) once per pass,
  and skip any candidate in that set. The chain is exactly `[active, origin, …, base]`, so the entire
  structurally-live set is now protected for the whole pass. Commit `ba4a06e`.
- **Evidence it is fixed:** the failing assertion now passes; the cross-browser real-IDB case reports
  `reclaimed: 0, viewIntact: true` with a 3-deep overlay chain (Chromium 147 + Firefox 148, §6).

This is exactly the class of "unseen lifecycle-order defect" the directive asks to surface; it must
be reviewed and re-qualified before any ratification.

### 2.2 Engine properties (as implemented + now qualified)

- **Never-active / never-ancestor:** active rev and its full `resolveChain` are excluded at candidate
  selection *and* the active pointer is re-checked inside every batch transaction (`RevisionBecameActive`
  guard).
- **Bounded retention floor** (default 30 s) + optional live-lease probe (`isLeaseLive`); `'unknown'`
  lease falls back to the time floor (fail-safe).
- **Bounded, interruptible, resumable, idempotent** deletion (batched key-range deletes, per-batch
  short `readwrite` txn, yield between batches, `signal` abort).
- **Scope/dataset isolation** via exact key-range prefix.
- **Quota-tolerant** (reclaim only frees space; a quota error stops that revision and continues).

---

## 3. Cross-tab safety (Task 3 / P06-S1)

The `P06-S1-COORDINATION-CONTRACTS.md` was defined but **not implemented** before this directive.
This work delivers the **coordination foundation** with fully injectable dependencies and qualifies
the safety-critical cross-tab lifecycle paths. See `P06-S1-REPORT.md` for the module detail.

- **`src/sync/cross-tab.ts`**: `TabLocks` (Web Locks wrapper, non-blocking `ifAvailable`, pass-through
  fallback when `navigator.locks` absent), `RevisionChannel` (advisory `BroadcastChannel` wrapper),
  `LeaseRegistry` (local reader leases + `isLeaseLive`), `CrossTabCoordinator` facade, and
  `createCrossTab` capability detection.
- **`ScopedHub`**: gated `reclaimRetired` / `listRevisions` (ADR-014 §6) and `readPageWithStats`.
- **Qualified:**
  - unit (`tests/sync/cross-tab.spec.ts`, 15 tests) against a fake lock manager + fake broadcast bus;
  - **real browser** two-context Web Locks serialization and a true **two-page cross-tab race**
    (Chromium + Firefox, §6) — only one tab reclaims, active revision always intact and resolvable.

---

## 4. End-to-end 100k workloads + full latency metrics (Task 4)

Harness: `packages/data-hub/tests/sync/perf-100k.spec.ts` (`BENCH=1`). Reports **p50 / p95 / max** per
operation — kept **separate** from the single-shot ~5.4 s cold first-page *stress* metric. Full table,
config and caveats: `P05-R1-100K-PERFORMANCE.md`. Captured raw runs:
`docs/v2/p05/evidence/p05-r1-perf/`.

Headline (N = 100,000, fake-indexeddb; see caveats in the perf doc):

| Operation | p50 (ms) | p95 (ms) | max (ms) |
| --- | ---: | ---: | ---: |
| firstPage (100) | 12.4 | 14.0 | 15.2 |
| pageDeep (100) | 3.8 | 6.2 | 6.5 |
| pointLookup (50 keys) | 1.3 | 1.4 | 5.1 |
| prefixSearch (100) | 6.1 | 10.5 | 16.7 |
| fullScan (97,500 recs) | 108,855 | 109,168 | 109,203 |
| deltaApply (1k ops) | 14.5 | 25,652 | 46,626 |
| flatten (20k) | 0.03 | 21,850 | 24,278 |
| reclaim (20k, 4 revs / 62.5k rows) | 54,079 | — | — |

**Key finding — amortized-flatten tail on `deltaApply`:** the p50 is a cheap O(change) apply
(~15 ms), but the p95/max spike to ~25–47 s because every `maxDeltasPerBase` (8) deltas trigger an
in-`applyDelta` flatten of the whole base. This is honest tail latency (not averaged away) and is a
candidate for moving flatten off the apply path or chunking it. `fullScan`/`reclaim` numbers are
dominated by fake-indexeddb's synchronous cursor emulation (see perf doc); real-browser reads are in
§6 and the perf doc.

---

## 5. Failure-injection qualification (Task 5)

`tests/sync/gc-failure-injection.spec.ts` (5 cases, all pass) covers the cross-cutting recovery cases:

| Case | What it proves |
| --- | --- |
| crash after publish, before cleanup | just-retired revision survives intact and is reclaimed on the next pass; active untouched |
| **concurrent GC + delta publication** | a delta publishing while GC runs never loses the active/ancestor view (regression for §2.1) |
| old-snapshot read during flatten | a reader pinned to the pre-flatten revision keeps resolving through a flatten; only `REVISION_UNAVAILABLE` if reclaimed |
| access revocation during cleanup | pinned reads of a reclaimed revision fail closed (`AccessDenied`) after revocation, never leak |
| repeated recovery after interruption | aborted reclaim + repeated `recover()` converge idempotently; active untouched |

Plus the pre-existing `tests/sync/gc-adr014.spec.ts` (17 tests: never-delete-active, lease,
isolation, resumable crash-mid-reclaim, quota-during-reclaim). Other Task-5 cases named in the
directive (staging crash, crash-before-publish) are covered in `tests/storage/storage-integrity.spec.ts`
(INT-*).

---

## 6. Regression + cross-browser real-IDB (Task 6)

### 6.1 Full regression suite

```
Test Files  34 passed | 1 skipped (35)
     Tests  410 passed | 5 skipped (415)
```

- **410 passed** = the prior 390 + new cross-tab (15) + failure-injection (5), and the new
  perf harness is `BENCH`-skipped in routine runs.
- **5 skipped** = the 4 pre-existing `BENCH` merge-amplification cases + 1 new `BENCH` perf case.
- **P02–P05** tests remain green with GC active (no regressions). `tsc --noEmit -p
  tsconfig.build.json` clean; `vite build` clean.

### 6.2 Real IndexedDB in real browsers

Harness `docs/v2/p06/evidence/cross-browser-gc/` (esbuild bundle of the real `IdbStore` /
`SnapshotInstaller` driven by Playwright against native IndexedDB). **12 / 12 cases PASS** on both
**Chromium 147** and **Firefox 148**:

| Case | Chromium | Firefox |
| --- | --- | --- |
| gc-active-preserved (ancestor protection, 3-deep chain) | PASS | PASS |
| gc-resumable | PASS | PASS |
| recover-staging (crashed-install cleanup on fresh connection) | PASS | PASS |
| pinned-reclaimed → REVISION_UNAVAILABLE | PASS | PASS |
| cross-tab-lock (Web Locks serialize two reclaimers) | PASS | PASS |
| cross-tab-two-pages (true two-tab race, distinct IDB connections) | PASS | PASS |

Raw results: `docs/v2/p06/evidence/cross-browser-gc/result.{json,txt}`.

**WebKit: documented environment gap (not a code failure).** WebKit cannot launch in this sandbox —
Playwright reports missing host system libraries (`libicu74`, `libxml2`, `libflite1`), which require
root (`sudo npx playwright install-deps`) unavailable here. The harness is ready to run WebKit with
`SP5GC_BROWSERS=webkit` once those libraries are installed. This is a **qualification gap to close
before ratification**, not a passing claim.

---

## 7. Reports / ADR updates (Task 7)

- `P05-R1-GC-AND-SCALABILITY-REPORT.md` — this document.
- `P05-R1-100K-PERFORMANCE.md` — full 100k profiler table, config, caveats.
- `P06-S1-REPORT.md` — cross-tab coordination module, tests, cross-browser evidence.
- `ADR-014` — updated with the ancestor-protection invariant and qualified status.
- `ADR-015` — updated with the GC/chain interaction note.

---

## 8. Remaining risks / open items before ratification

1. **WebKit not qualified** in this environment (missing host libs). Close with
   `SP5GC_BROWSERS=webkit` on a host with `playwright install-deps`.
2. **Amortized-flatten tail** on `deltaApply` (p95 ≈ 25–47 s at 100k). Correct and bounded, but a
   UX/latency risk; consider async/chunked flatten or widening `maxDeltasPerBase`.
3. **`LeaseRegistry` is local (single-page)** — cross-tab lease *liveness* via `BroadcastChannel`
   heartbeats is the next P06-S1 increment; today the time-based retention floor is the safety
   guarantee across tabs (ADR-014 §3), and real two-tab serialization is proven via Web Locks.
4. **`reclaimRetired`/`listRevisions` are wired on `ScopedHub` and unit/browser-tested**, but the
   sync coordinator does not yet invoke `reclaimRetired` automatically after each publish — scheduling
   is a follow-on wiring task (engine + safety are done and qualified).
5. **V2-GATE-014 remains OPEN** — this report is evidence for review, not a ratification.

---

## 9. Commits (this directive, worktree only — no push)

| Commit | Subject |
| --- | --- |
| `ba4a06e` | fix(p05-r1): protect active overlay-chain ancestors from GC reclamation |
| `3790303` | feat(p06-s1): cross-tab coordination foundation (locks, advisory channel, leases) |
| `17b667a` | test(p05-r1): end-to-end 100k workload latency harness (p50/p95/max) |
| `f7a2c9a` | test(p06): cross-browser real-IndexedDB GC/recovery qualification harness |
| _(docs commit follows)_ | docs: P05-R1 GC-and-scalability report, 100k performance, P06-S1, ADR updates |

`P05-R1-REVIEW-VERDICT.md` remains untracked.
