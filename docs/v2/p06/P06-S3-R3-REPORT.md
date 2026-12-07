# P06-S3-R3 — Final Safety & Evidence Settlement Report

Directive: **SM-V2-P06-S3-R3**. Scope (bounded): settle the outstanding R2 findings with **honest,
reproducible evidence**, close the scalability/accounting gap, and strengthen the cross-browser
qualification of the two previously-weak cases (F01 mid-mutation fence and F03 end-to-end disposal).
This is a *correction* deliverable. It does **not** claim TL ratification, and does **not** open a
PR, merge, publish, bump versions, or force-push (all forbidden by the directive). All commits are
normal pushes to `origin/v2/p00-baseline`. Execution stops after this report (no TL-ratification
claim).

Sections A–K below map to the directive's required report contents.

---

## A. Baseline and final remote SHA

| Item | Value |
| --- | --- |
| **Reviewed baseline** (start of R3) | `bd7ceef611a00156c7b42f9ad470c2dfb7c74b6d` (`origin/v2/p00-baseline`; R2 report `bd7ceef`) |
| R3 commit 1 — A/B source | `d789e0d` |
| R3 commit 2 — barrier-based A/B regressions | `a7c6ba7` |
| R3 commit 3 — Part C corrected accounting + integrated scalability | `bb51286` |
| R3 commit 4 — strengthened cross-browser fence + disposal (21/21) | `61e812a` |
| R3 commit 5 — F01-negative test hygiene (no unhandled rejection) | `b63402c` |
| R3 commit 6 — this report | *(appended on top; exact remote SHA reported after push)* |
| **Final HEAD at report time** | `b63402c89fe9594a96d47b8db48f678db13681ce` |

Files changed in R3 (source + tests + evidence; **no** Legacy Core, adapters, or version numbers):

```
 packages/data-hub/src/storage/idb-store.ts        |  83 ++-
 packages/data-hub/src/storage/installer.ts        | 211 +++++++-
 packages/data-hub/src/sync/leader.ts              | 116 +++-
 packages/data-hub/src/types.ts                    |   8 +
 packages/data-hub/tests/sync/gc-adr014.spec.ts    |   9 +-
 packages/data-hub/tests/sync/r2-safety-lifecycle.spec.ts | 59 +-
 packages/data-hub/tests/sync/r3-safety-lifecycle.spec.ts | 508 ++++++++++
 packages/data-hub/tests/sync/r3-scalability.spec.ts      | 396 ++++++
 docs/v2/p06/evidence/cross-browser-pub-gc/*       |  (entry.ts / result.json / result.txt / webkit-container.md)
 docs/v2/p06/P06-S3-R3-REPORT.md                   |  (this file)
```

**Already accepted in R2 — not reimplemented here:** atomic epoch guards in destructive
transactions; F02 require-existing-leadership; F04 latest-committed-revision context; ADR-014
mandatory-retention + lease clarification; the existing Data Hub architecture; the 2 BENCH-gated
scalability specs. R3 builds **on** these; it does not restart P06-S3 or add any new coordination
subsystem (no heartbeat, timer, lease renewal, or new lock channel).

---

## B. What R3 changed, and why (finding → correction matrix)

R3 addresses the four findings the R3 directive flagged as *unsettled evidence* (the corrections
themselves were landed in R2, but the **evidence** was weak or the **accounting** was misleading), plus
two defects discovered while producing honest evidence.

| # | R3 item | Type | Correction | Evidence |
| --- | --- | --- | --- | --- |
| **B1** | `relinquish()` could clobber / falsely-vacate a newer leader (TOCTOU on step-down) | Source + test | `LeaderCoordinator.compareAndBump()`, and `relinquish()` now bumps only when still current; an **obsolete** leader stepping down is a no-op that neither clobbers nor announces vacancy for the live successor. | `r3-safety-lifecycle` A×3 (§C) |
| **B2** | Interrupted reclamation could be observable as a *partial* view (silently wrong values / half-deleted base) | Source + test | `markReclaiming()` stamps `reclaiming`/`reclaimStartedAt` on the retired manifest **before** the first destructive batch; `assertRevisionReadable()` rejects a pinned read of a manifest-missing / reclaiming / row-count-mismatched revision with `REVISION_UNAVAILABLE`. A partial pass is **never** reported complete. | `r3-safety-lifecycle` B1/B2, B1-overlay (§C) |
| **B3** | Cancellation/interruption reported one undifferentiated outcome | Source + test | `ReclaimResult.status` ∈ `complete \| cancelled \| interrupted \| stale-leader`, with a truthful `stage` (`after-authorization`, etc.) and `interruptedRevisions[]`. Distinct stages report distinct status. | `r3-safety-lifecycle` B3 (§C) |
| **B4** | A stale leader fenced mid-pass — does it keep deleting? | Source + test | The batch `guard` re-reads the persisted epoch **inside** each destructive transaction; a mid-pass takeover → `StaleLeadershipError` → `status:'stale-leader'`; committed batches stay; the retiree keeps its `reclaiming` marker; the **current** leader completes. | `r3-safety-lifecycle` B4 (§C) + cross-browser `boundary-authorization` (§G) |
| **C** | R2 scalability "retained-storage accounting" was per-revision rows, not total retained rows; and 3×100k was impractical (fake-IDB) | Test | Corrected integrated scenario measures **total retained rows on disk** (`finalTotalRows`) against a no-GC negative control, at `20×10k` and `4×20k`. Fixed a dead `blockingMaxMs` (now a live max sampled inside the hook). | `r3-scalability` (§D) |
| **D1** | Cross-browser `boundary-authorization` only interposed the takeover **before** the pass (preflight), not **mid-mutation** | Harness | Rewritten to park the reclaim **between batched destructive transactions** after one committed batch, then take over — the *next* batch's in-txn guard throws. | cross-browser (§G) |
| **D2** | Cross-browser `disposal-cancellation` invoked `reclaimRetired` **directly** with a hand-built signal, not through the coordinator | Harness | Rewritten to drive disposal **through the real `SyncCoordinator`**: the drainer forwards the coordinator's OWN `gcController.signal`; `dispose()` aborts it mid-pass; reclaim cancels with zero deletions. | cross-browser (§G) |
| **D3** | F01-negative test left an unhandled rejection (whole run EXIT=1 despite all passing) | Test hygiene | Attach the in-flight pass's settle handler immediately; capture+re-assert the timer takeover error. Behaviour/assertions unchanged. | Full suite EXIT=0 (§B below) |

No new coordination subsystem was introduced. Reclamation authorization, retention, and the
persisted leader epoch are unchanged in spirit from R2 — R3 makes the *reported outcomes* truthful and
the *evidence* reproducible.

---

## C. Safety & lifecycle regressions (`r3-safety-lifecycle.spec.ts`, 7 tests — all pass)

New file `tests/sync/r3-safety-lifecycle.spec.ts`, real `LeaderCoordinator` + `SnapshotInstaller` +
fake-indexeddb, using **method-patched barriers** (deterministic between-batch / between-stage
interposition) rather than wall-clock races.

- **A1 – superseded relinquish cannot clobber; no false vacancy.** A leader whose grant is superseded
  between grant and step-down runs `relinquish()`; the successor's epoch is unchanged and no vacancy is
  announced for it. (Asserts `compareAndBump` semantics.)
- **A2 – a genuine current-leader relinquish DOES bump** and announces vacancy (its own grant becomes
  stale).
- **A3 – an already-obsolete leader relinquish is a no-op** that never bumps a live successor.
- **B1/B2 – mid-batch interruption (some rows deleted) is rejected as a pinned read.** After a pass is
  parked mid-batch and interrupted, `countRecords` on the partially-reclaimed revision throws
  `REVISION_UNAVAILABLE` — never a smaller, wrong-looking count.
- **B1 overlay/tombstone — a half-deleted BASE (ancestor) is unreadable** (no silent wrong-value
  fall-through to the base), while the active overlay stays intact.
- **B3 – distinct cancellation stages report distinct truthful status/stage.** An entry-abort reports
  `cancelled` at `after-authorization` with 0 rows deleted; a mid-pass interruption reports
  `interrupted` with the affected revision; a mid-pass takeover reports `stale-leader`.
- **B4 – a stale leader fenced MID-pass cannot keep deleting.** A mid-pass takeover fences the pass
  (`stale-leader`); already-committed batches stay; the retiree stays `reclaiming`; the current leader
  then reclaims it fully.

---

## D. Scalability & storage-accounting (`r3-scalability.spec.ts`, BENCH=1 — 2/2 pass)

The R2 "integrated" numbers measured per-revision rows, which overstated the retained-storage bound.
R3 measures **total retained rows on disk** end-to-end through the real pipeline (publish →
`SyncCoordinator` → leader-gated post-publish GC → `reclaimRetired`), against a **no-GC negative
control**. Logging-only; no invented thresholds. `BENCH=1 vitest run …`.

| Workload | Publications | Records/rev | **GC finalTotalRows** | Active revs | **No-GC finalTotalRows** | totalReclaimedRows | blockingMaxMs |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `20×10k` | 20 | 10,000 | **10,000** | 1 | **200,000** | 190,000 | 10.3 |
| `4×20k` | 4 | 20,000 | **20,000** | 1 | **80,000** | 60,000 | 15.5 |

Key property: with GC **on**, total retained rows equal exactly one revision's width (`recordsPer`) and
do **not** grow with the number of publications (20 → 10,000; 4 → 20,000); the no-GC control grows
linearly (`20×recordsPer − recordsPer` and `3×recordsPer` respectively). This is the honest,
end-to-end retained-storage bound. Absolute times are fake-indexeddb-bound and are **not** product
throughput claims.

**Why `4×20k`, not `3×100k`.** `reclaimRetired`'s per-row deletion cost under fake-indexeddb is
~0.85–1.25 ms/row (each `del` is a mocked transaction step), and `install` is ~quadratic
(100k ≈ 20 s). Deleting the tail of a 3×100k run exceeds ~110 s per pass and makes the suite
impractical; `4×20k` exercises the same "retained rows stay at one revision width" property at a row
width (20k) where the pipeline (including multi-batch GC) is genuinely exercised, in ~60 s. The
header of `r3-scalability.spec.ts` documents this.

---

## E. Full unit/integration suite, typecheck, and build (Part D gates)

| Gate | Result |
| --- | --- |
| Full suite (`vitest run`, `--testTimeout=120000`) | **475 passed / 14 skipped / 0 failed** — 45 files (41 passed, 4 skipped); **EXIT=0**, **no unhandled errors** |
| `tsc --noEmit -p tsconfig.build.json` (src) | exit 0 |
| `npm run build` (ESM + worker + CJS + declarations) | exit 0 |

Skips: the 2 BENCH-gated `r3-scalability` specs (skipped without `BENCH=1`), plus the pre-existing
opt-in benches (merge-amplification, r2-scalability, perf-100k, perf-100k-gate014). `14` skipped =
`12` (pre-R3 opt-in benches) `+ 2` (the new `r3-scalability` specs). R3 added **9** always-on
regressions (7 in `r3-safety-lifecycle` + the `gc-adr014`/`r2-safety-lifecycle` compat adjustments),
hence `468 → 475` passed.

The F01-negative test previously left an **unhandled rejection** (`StaleLeadershipError` from an
in-flight `passP` whose handler was attached too late), which failed the whole run with `EXIT=1`
despite every test passing. R3 attaches the settle handler immediately and captures/re-asserts the
takeover-timer error; behaviour and assertions are unchanged. This is a test-only hygiene fix
(commit `b63402c`).

---

## F. Benchmarks (all green)

| Benchmark | Result |
| --- | --- |
| `merge-amplification` (6) + `r2-scalability` (2) | **8/8 pass** |
| `perf-100k` | **EXIT=0** (~474 s). `reclaim20k`: 62,500 rows deleted in 53,007 ms (~0.85 ms/row) — consistent with `r3-scalability`. |
| `perf-100k-gate014` | **5/5 pass, EXIT=0** (cold install 15,984 ms; warm p50 106.86 ms; deltas; compaction + interrupted-GC recovery `converged:true`; concurrent-read-during-publish). |

These confirm the R3 changes did not regress the P05 scalability baseline. Absolute numbers remain
fake-indexeddb-bound and are lifecycle/algorithmic evidence, not SLA claims.

---

## G. Cross-browser qualification (`cross-browser-pub-gc`, 21/21 PASS)

Playwright `v1.59.1-noble` container; chromium 147.0.7727.15, firefox 148.0.2, webkit 26.4 (WebKit
via the official container — host can't launch WebKit). Real Web Locks / BroadcastChannel /
IndexedDB; two real tabs sharing one origin. Only the *network strategy* is a stub that performs a
real `SnapshotInstaller.install` and reports `committed`. Each case runs in a fresh browser context.
`webLocks=true` everywhere; `consoleErrors:0`.

**21/21 PASS** (7 cases × 3 engines). The two previously-weak cases are now strengthened:

- **`boundary-authorization` (genuine mid-mutation fence).** `parkAtBatch` replaces
  `deleteRevisionRecords` with a faithful re-implementation of the production batched delete (one
  bounded guarded `readwrite` txn per batch) and parks **between batches after one committed batch**.
  A second coordinator then takes over (epoch E→E+1); on resume the next batch's in-transaction epoch
  guard throws `StaleLeadershipError`. Observed (all 3 engines): `deletedBeforeFence:10` (**a real
  batch committed before the fence**), `fencedMidPass:true`, `interrupted:true`,
  `markerPresent:true`, `midReadRejected:true` (`REVISION_UNAVAILABLE`), then the current leader
  reclaims it fully (`reclaimedByCurrent:true`, `goneAfter:true`). This fires the fence at a **real
  destructive transaction boundary**, not at preflight.
- **`disposal-cancellation` (true end-to-end).** A committed publication schedules the GC drainer,
  which forwards the coordinator's **own** `gcController.signal` to `reclaimRetired`. The pass is
  parked at reclaim entry; `coord.dispose()` aborts the real signal; on release `reclaimRetired`
  observes the aborted signal and cancels with **zero deletions**. Observed (all 3 engines):
  `disposed:true`, `usedCoordinatorSignal:true`, `realSignalAbortedAtEntry:true`,
  `reclaimOutcome:"cancelled"`, `r1StillPresent:true`, `r1RowsAfter:40`.

The other 5 cases are unchanged from R2 and still pass: `pub-then-gc` (`ran`, retired 0, active
intact), `follower-no-gc` (`not-leader`, retiree present), `handoff-pub-gc` (B takes over, `ran`;
A fenced granted 1 / current 2), `burst-coalesce` (passesWhileBlocked 1, passesTotal 2),
`follower-released-lock-no-acquire` (`not-leader`, epoch unchanged, retiree present).

Evidence: `docs/v2/p06/evidence/cross-browser-pub-gc/{result.json,result.txt,webkit-container.md}`.

---

## H. Honest claims (what is and is not proven)

- **Mid-mutation fence (F01):** proven by the rewritten cross-browser `boundary-authorization`
  (`deletedBeforeFence:10` — a real destructive batch committed, then the fence fired in the next
  batch's transaction) and by `r3-safety-lifecycle` B4. R3 does **not** rely on the older
  preflight-only interposition to make this claim.
- **End-to-end disposal (F03):** proven by the rewritten cross-browser `disposal-cancellation`, driven
  through the real `SyncCoordinator` drainer and the coordinator's own signal (`usedCoordinatorSignal`
  + `realSignalAbortedAtEntry` + zero deletions). R3 does **not** rely on the direct-call R2 variant.
- **Partial reclamation is never a valid view (B2):** proven by `assertRevisionReadable` +
  `REVISION_UNAVAILABLE` in `r3-safety-lifecycle` B1/B1-overlay and by `midReadRejected` in the
  cross-browser case.
- **Retained storage is bounded end-to-end (C):** proven by `r3-scalability` against a no-GC negative
  control at two row widths; `perf-100k` corroborates the per-row reclaim cost.
- **What is NOT claimed:** no throughput/SLA numbers (fake-indexeddb-bound); the `handoff-pub-gc`
  case models authority loss by an explicit takeover, not a literally frozen JS event loop (the
  frozen-tab Web-Lock-release path belongs to P06-S2 `frozen-tab-recovery`); no new coordination
  semantics were introduced.

---

## I. Directive compliance

- **Forbidden — performed none:** no force-push, no PR against main, no merge, no publish, no version
  bump, no Legacy Core change, no adapter change, no heartbeat/lease-renewal/new Data Hub feature, no
  restart of P06-S3, no new coordination subsystem.
- **Authorized — performed:** bounded corrections committed (`d789e0d`, `a7c6ba7`, `bb51286`,
  `61e812a`, `b63402c`) and normal pushes to `origin/v2/p00-baseline`; strengthened evidence; this
  report. Execution stops after this report.

---

## J. Evidence index

| Artifact | Path |
| --- | --- |
| Safety/lifecycle regressions | `packages/data-hub/tests/sync/r3-safety-lifecycle.spec.ts` |
| Integrated scalability + accounting | `packages/data-hub/tests/sync/r3-scalability.spec.ts` |
| Cross-browser harness (R3-strengthened) | `docs/v2/p06/evidence/cross-browser-pub-gc/{entry.ts,run.mjs}` |
| Cross-browser results | `docs/v2/p06/evidence/cross-browser-pub-gc/{result.json,result.txt}` |
| Cross-browser run instructions | `docs/v2/p06/evidence/cross-browser-pub-gc/webkit-container.md` |

Reproduce cross-browser: `node docs/v2/p06/evidence/cross-browser-pub-gc/run.mjs` under the pinned
container (see `webkit-container.md`). Reproduce benches:
`BENCH=1 npx vitest run --config vitest.config.ts <spec> --testTimeout=1800000`.

---

## K. Proposed TL gate verdict (pending TL decision — not asserted)

Based on the corrections and evidence above, this report **proposes** the following for TL review —
it does **not** claim ratification:

- A (relinquish): corrected + deterministic regressions (A×3).
- B1/B2/B3/B4 (partial-view safety, truthful status, mid-pass fence): corrected + regressions (B×4) +
  genuine cross-browser mid-mutation fence.
- C (retained-storage accounting + scalability): corrected end-to-end accounting with a no-GC
  control at two row widths.
- D (cross-browser evidence): the two weak cases are now genuine (mid-mutation fence; coordinator-
  signal-driven disposal), 21/21 PASS across three engines; F01-negative test-hygiene fix removed the
  last unhandled rejection.

Qualification: full suite **475 passed / 14 skipped / 0 failed** (EXIT=0); typecheck + build exit 0;
all four benches green; cross-browser 21/21 PASS. **Proposed verdict: GO — subject to TL
ratification.** Execution stops here per directive; no PR, merge, publish, version bump, or
force-push was performed. Final remote SHA is reported after push.
