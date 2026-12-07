# P06-S3-R4 — Final Contract Settlement Report

Directive: **SM-V2-P06-S3-R4**. Scope (bounded): settle the four remaining P06-S3 contract items
(truthful reclamation outcomes, authorization binding, pinned-read consistency, retention evidence)
with **honest, reproducible evidence**, then qualify end-to-end and **stop**. This is a *settlement*
deliverable. It does **not** claim TL ratification, and does **not** open a PR, merge to main,
publish, bump versions, or force-push (all forbidden by the directive). Commits are normal pushes to
`origin/v2/p00-baseline`. Execution stops after this report.

**R3 frozen items (§1) were NOT reimplemented:** atomic compare-and-bump; atomic epoch guards inside
destructive transactions; require-existing-leadership; per-identity GC coalescing; the persisted
`reclaiming` marker; ADR-014 retention/lease; raw retained-storage accounting; the `20×10k` & `4×20k`
results; the no-GC negative controls; the 14 BENCH-gated skips. No new coordination subsystem, no
Legacy Core, no adapter changes, no unrelated perf work.

---

## A. Baseline and final SHA

| Item | Value |
| --- | --- |
| **Reviewed baseline** (start of R4) | `252b8566f7022a1c78c95f063b16557324abb36f` (`origin/v2/p00-baseline`; R3 report) |
| R4 commit 1 — §3 truthful reclamation outcomes (R4-B) | `24aec0c` |
| R4 commit 2 — §4 authorization/scope binding + async grant ownership (R4-C) | `0db2ba2` |
| R4 commit 3 — §2 pinned-read consistency boundary + race regressions (R4-A) | `432d2b7` |
| R4 commit 4 — §5 deterministic default-retention evidence | `fd6a310` |
| R4 commit 5 — §6 cross-browser pinned-read-race + observer-visible GC outcome (27/27) | `3de149c` |
| R4 commit 6 — this report | *(appended on top; exact remote SHA reported after push)* |
| **Final HEAD at report time** | `3de149cfae317262af7fa1aa5f5961b212622776` |

Files changed in R4 (source + tests + evidence; **no** Legacy Core, adapters, or version numbers):

```
 packages/data-hub/src/storage/idb-store.ts                | 199 +++++++--
 packages/data-hub/src/storage/installer.ts                |  48 ++
 packages/data-hub/src/sync/leader.ts                      | 131 +++++-
 packages/data-hub/src/sync/index.ts                       |   1 +
 packages/data-hub/tests/sync/leader-gc-integration.spec.ts |   4 +-
 packages/data-hub/tests/sync/r2-safety-lifecycle.spec.ts  |   6 +-
 packages/data-hub/tests/sync/r4-retention-floor.spec.ts   |  80 ++
 packages/data-hub/tests/sync/r4a-pinned-read-race.spec.ts | 260 +++++++++++
 packages/data-hub/tests/sync/r4b-reclaim-outcomes.spec.ts | 491 +++++++++++
 packages/data-hub/tests/sync/r4c-auth-binding.spec.ts     | 198 +++++++
 docs/v2/p06/evidence/cross-browser-pub-gc/*               |  (entry.ts / run.mjs / result.{json,txt})
 docs/v2/p06/P06-S3-R4-REPORT.md                           |  (this file)
```

---

## B. Settlement matrix (9 items)

| # | Item | Type | Change | Evidence |
| --- | --- | --- | --- | --- |
| **R4-A1** | Pinned read could observe a reclamation committed *between* validation and record read → successful **partial** view | Source | `resolveByKeys` / `countRecords` (incl. the full-base row-count backstop) now validate the manifest, the `reclaiming` marker, the overlay-chain dependencies **and** read the rows in **one** `readonly` transaction (one snapshot). | `r4a-pinned-read-race` A-3/A-4 |
| **R4-A2** | Multi-transaction page reads (`readPage`/`streamOrdered`) could be assembled *across* a reclamation start and returned as a partial | Source | Result-boundary re-check `assertChainStillReadable` (fresh snapshot: head + every chain dependency manifest present and not `reclaiming`) before **both** page return boundaries. Ancestor/overlay protection preserved. | `r4a-pinned-read-race` A-1/A-2/A-5 |
| **R4-A3** | (Mandatory negative control) prove a read that passed validation then races a reclamation cannot return a partial | Test | Park reads past validation (interpose `readRawLayer`), commit a real reclamation (marker + destructive batch), resume, assert rejection. Overlay/tombstone ancestor case included. | `r4a-pinned-read-race` A-1..A-5 (5) |
| **R4-B1** | Reclamation outcomes collapsed to one undifferentiated result; a cancelled/interrupted pass could read as `complete`; a no-op indistinguishable from a real reclamation | Source | `reclaimRetired` returns `interrupted` (not unconditional `complete`) when revisions remain interrupted; `runLeaderGc` derives a **truthful** `status` (`complete/cancelled/interrupted/stale-leader/not-leader/unknown`); `PostPublishGcOutcome` gains a required `status`; a no-op is `complete` with **zero** reclaimed rows. | `r4b-reclaim-outcomes` B-1..B-8 (8) |
| **R4-B2** | GC failure must never change the publication result | Source + test | `runLeaderGc` surfaces the storage status; a thrown reclaim is observable via `onPostPublishGc` and never alters the settled commit. | `r4b-reclaim-outcomes` B-7/B-8 |
| **R4-C1** | A `ReclaimAuthorization` for one dataset/scope could authorize reclamation of another (mismatched `metaKey`) | Source | `reclaimRetired` rejects, **before** any destructive work, a `datasetKey`/`scopeIdentity`/`metaKey` that does not match the target ref (`metaLeaderKey`), with `ScopeMismatchError`. | `r4c-auth-binding` C-1..C-4 |
| **R4-C2** | Async grant ownership: a grant superseded or a tab disposed *during* async leadership validation could still authorize a pass | Source | `authorizeLeadership` captures the grant **before** the `epoch.validate` await; re-asserts invalid/auth-mismatch after it; rejects a superseded grant or non-leader state (`NotLeaderError`) after the await. `grantForReclaim` now carries `datasetKey`+`scopeIdentity`. | `r4c-auth-binding` C-5/C-6 |
| **R4-§5** | Retention floor evidence was implicit; directive wants ONE small deterministic retention test | Test | Protected within the default 30 000 ms floor → eligible after → reclaimed on a later pass; floor unchanged; no heartbeat/timer. | `r4-retention-floor` (1) |
| **R4-§6** | Cross-browser qualification must include the pinned-read race and observer-visible GC outcome | Harness | Two real-browser cases added and run on Chromium/Firefox/WebKit. | cross-browser `pinned-read-race`, `gc-outcome-visible` (27/27 PASS) |

No new coordination subsystem was introduced. Reclamation authorization, the persisted leader epoch,
retention, and the ADR-014 lifecycle are unchanged in spirit from R2/R3; R4 makes the **contract at
the read boundary** and the **reported outcomes** truthful and reproducibly evidenced.

---

## C. R4-A — pinned-read consistency boundary (`r4a-pinned-read-race.spec.ts`, 5 tests, all pass)

The R3 baseline validated a pinned read in its own `readonly` transaction, then read records in a
**separate** transaction (and, for pages, assembled across several transactions). A GC pass could
commit the `reclaiming` marker + a destructive batch in that gap and the reader returned a
**successful partial**. R4-A closes this two ways:

- **Single-snapshot point/count reads.** `assertRevisionReadableInTx` (manifest + `reclaiming`
  marker + full-base row-count backstop) and `resolveChainInTx` (overlay-chain dependency validation)
  now run **inside the same `readonly` transaction** that performs the record reads for
  `resolveByKeys` and `countRecords` (including the full-base fast path, which previously did a
  separate validate tx then a count tx).
- **Result-boundary page check.** `readPage` (and therefore `streamOrdered`) re-validates the head and
  **every** chain dependency in a fresh snapshot via `assertChainStillReadable` before returning a
  page. The `reclaiming` marker is monotonic (set before the first destructive batch, cleared only by
  a completed reclamation that deletes the manifest), so a reclamation that begins **while** a page
  is assembled is always observed and the page is rejected — never a partial.

Negative controls (deterministic barriers, no wall-clock races):

- **A-1** `readPage` (full base) parked after its first raw-layer fetch → reclaim committed → resume →
  `REVISION_UNAVAILABLE`.
- **A-2** `streamOrdered` parked mid-stream → reclaim → the in-flight page rejects; emitted < full
  count (never a silent partial tail).
- **A-3** `resolveByKeys` — a partial (no-marker) deletion the single validation+read snapshot
  observes is rejected by the same-snapshot row-count backstop (`row-count-mismatch`); a full
  reclamation committed before the read is likewise rejected. Never a sparse map.
- **A-4** `countRecords` (full base) rejects a partial base (8 rows deleted, no marker) via the
  same-snapshot row-count backstop.
- **A-5** overlay/tombstone — an **ancestor** reclaimed mid-page rejects the overlay page (no stale
  fall-through to a missing ancestor).

> **Note on fake-IDB vs. real IDB interleaving.** A stricter "interleave a separate readwrite txn's
> deletes *while* the reader's transaction is in-flight" experiment is not a sound negative control
> under `fake-indexeddb` (its cross-transaction visibility does not match the native engine). The
> guarantee R4-A provides — validate+read+backstop in **one snapshot** — is verified by A-3/A-4
> (mutation already committed when the snapshot is taken ⇒ atomic rejection), and the *real engine*
> behaviour is corroborated by the cross-browser `pinned-read-race` case (§G).

---

## D. R4-B — truthful lifecycle-visible reclamation outcomes (`r4b-reclaim-outcomes.spec.ts`, 8 tests, all pass)

Driven end-to-end through the production path `SyncCoordinator → createLeaderGatedGcHook →
runLeaderGc → ScopedHub → SnapshotInstaller`:

- **B-1** complete pass reclaims and reports `status:'complete'`, `reclaimed:true`.
- **B-2** a completed pass that reclaims nothing (no eligible retiree) reports `status:'complete'`
  with `reclaimedRevisions:[]` — a valid no-op, never claimed as rows reclaimed.
- **B-3** cancel-before-mutation reports `cancelled` at `after-authorization`, zero deletions.
- **B-4** cancel between batches (parked) reports `cancelled`; committed batches stay; retiree
  preserved (recoverable).
- **B-5** an interrupted pass (quota injected on records) reports `interrupted` (recoverable), **not**
  `complete`; the retiree keeps its `reclaiming` marker and is not exposed as a complete view.
- **B-6** a mid-pass takeover reports `stale-leader`; committed batches stay; the current leader
  completes.
- **B-7** the publication result is **unaffected** by any GC outcome.
- **B-8** a thrown reclaim callback is surfaced via `onPostPublishGc` (`failed`) and never alters the
  committed result.

Source: `reclaimRetired` returns `interrupted` when `interruptedRevisions` is non-empty (previously it
unconditionally returned `complete`); `leader.ts` derives a truthful `ReclaimOutcomeStatus` for every
`runLeaderGc` path (not-leader→`not-leader`, fenced→`stale-leader`, ran→storage status, thrown
StaleLeadershipError→`stale-leader`), and `PostPublishGcOutcome` now carries a **required** `status`.

---

## E. R4-C — authorization binding + async grant ownership (`r4c-auth-binding.spec.ts`, 6 tests, all pass)

- **C-1** `grantForReclaim` carries `datasetKey` + `scopeIdentity`.
- **C-2** a grant for dataset Y cannot reclaim dataset X (`ScopeMismatchError`; nothing deleted).
- **C-3** a forged/unrelated `metaLeaderKey` is rejected.
- **C-4** a matching grant is accepted and reclaims.
- **C-5** disposing the coordinator during the async `epoch.validate` yields `NotLeaderError` (no
  reclamation).
- **C-6** replacing the grant during that await yields `NotLeaderError` (superseded grant).

Source: `ReclaimAuthorization` gained optional `datasetKey`/`scopeIdentity`; `reclaimRetired` derives
`expectedMetaKey = metaLeaderKey(ref.datasetKey, ref.scopeIdentity)` and rejects any mismatch **before**
the preflight epoch check and before any batch. `authorizeLeadership` captures `grantAtStart` before
the await and rejects an invalid/auth-mismatch grant, a superseded grant, or a non-leader state after
it. Compare-and-bump semantics are unchanged (frozen from R3; covered by `r3-safety-lifecycle` A×3).

---

## F. §5 — default retention floor evidence (`r4-retention-floor.spec.ts`, 1 test, passes)

ONE small deterministic test over the real persistence path proves the ADR-014 default **30 000 ms**
retention floor (unchanged): a retired revision is (1) **protected** within the window (`deferred`,
nothing deleted, still fully readable), (2) **eligible** after it, and (3) **reclaimed** on a later
pass (rows + manifest gone; active revision intact). No change to the 30 s floor; no heartbeat/timer.
The clock is injected via `ReclaimOptions.now` (anchored to real `Date.now()`, advanced by a
definitive margin).

**Report corrections carried forward (from the R3 evidence set):** `preGcPeakRows` wording is
reclaimed-baseline, not a live product ceiling; the direct-install negative control is a
configuration comparison, not a throughput claim; `3×100k` is explicitly **DEFERRED** (fake-IDB cost;
`4×20k` retains the same "one-revision-width" property); no native-throughput or physical-disk claims
are made (all absolute times are fake-indexeddb-bound); the browser harness is **method-patched** (it
interposes `readRawLayer`/`deleteRevisionRecords` for deterministic barriers) and is disclosed as
such.

---

## G. Qualification (§6)

### G1. Unit / integration suite

| Gate | Result |
| --- | --- |
| Full suite (`vitest run`) | **495 passed / 14 skipped / 0 failed**, `EXIT=0` (49 files: 45 passed, 4 skipped) |
| Unhandled rejections / errors | none (`grep -c Unhandled` = 0) |
| Typecheck (`tsc --noEmit -p tsconfig.build.json`) | `EXIT=0` |
| Build (`npm run build`) | `EXIT=0` |

The R3 baseline was **475 passed / 14 skipped / 0 failed**. R4 adds **20** passing tests (R4-B ×8,
R4-C ×6, R4-A ×5, retention ×1) → **495**. The **14** skipped are the same pre-existing opt-in benches
(`perf-100k-gate014` ×5, `perf-100k` ×1, `r2-scalability` ×2, `r3-scalability` ×2, `merge-amplification`
×2) — unchanged. No unrelated benches were added or run.

### G2. Cross-browser (real IndexedDB / Web Locks / BroadcastChannel)

Image `mcr.microsoft.com/playwright:v1.59.1-noble`; real Chromium 147, Firefox 148, WebKit 26.4;
9 cases × 3 browsers.

| Browser | Cases | Result |
| --- | --- | --- |
| Chromium 147 | 9 | 9/9 PASS |
| Firefox 148 | 9 | 9/9 PASS |
| WebKit 26.4 | 9 | 9/9 PASS |
| **Total** | **27** | **27/27 PASS, `EXIT=0`** |

The two new R4 cases (all three browsers):
- **`pinned-read-race`** — `manifestGone:true`, `readThrew:true`,
  `readRejectedUnavailable:true`, `readCode:"REVISION_UNAVAILABLE"` (never a partial).
- **`gc-outcome-visible`** — reclaiming pass `{outcome:"ran", reclaimed:true, status:"complete"}`;
  genuine no-op pass `{outcome:"ran", status:"complete", reclaimedRevisions:0, deletedRows:0}`.

The 7 R3 cases (`pub-then-gc`, `follower-no-gc`, `handoff-pub-gc`, `burst-coalesce`,
`follower-released-lock-no-acquire`, `disposal-cancellation`, `boundary-authorization`) remain PASS on
all three browsers. Evidence: `docs/v2/p06/evidence/cross-browser-pub-gc/result.{json,txt}`.

---

## H. What is NOT claimed

- **No TL ratification.** This is a settlement/evidence deliverable; the phase gate remains
  `PARTIALLY_ACCEPTED / PHASE_GATE_PENDING`.
- **No integrated 100k claim.** Integrated `100k` remains **unqualified** (per §1) and is **not**
  claimed here.
- **No throughput / SLA / physical-disk numbers.** All absolute times are fake-indexeddb-bound; the
  browser harness is method-patched for determinism and is disclosed as such.
- **No `3×100k`.** Explicitly deferred (`4×20k` retained in place of it).
- **No Legacy Core, adapter, or version changes.**

---

## I. Non-negotiable compliance

| Rule | Status |
| --- | --- |
| No force-push | ✅ (normal pushes only) |
| No PR to main / no merge / no publish / no version bump | ✅ |
| No Legacy Core / adapter changes | ✅ |
| No unrelated perf work | ✅ |
| ADR-014 retention/lease, CAS, epoch guards, marker, coalescing untouched | ✅ (frozen; not reimplemented) |
| Stop after submitting this settlement evidence | ✅ |

---

## J. Reproduce

From `packages/data-hub` (worktree deps symlinked to a shared `node_modules` with
`fake-indexeddb`, `typescript`, `vite`, `vitest`):

```
./node_modules/.bin/vitest run --config vitest.config.ts --testTimeout=120000     # 495 / 14 / 0
./node_modules/.bin/tsc --noEmit -p tsconfig.build.json                            # tsc exit 0
npm run build                                                                     # build exit 0

# focused:
./node_modules/.bin/vitest run --config vitest.config.ts tests/sync/r4a-pinned-read-race.spec.ts -t A-
./node_modules/.bin/vitest run --config vitest.config.ts tests/sync/r4b-reclaim-outcomes.spec.ts
./node_modules/.bin/vitest run --config vitest.config.ts tests/sync/r4c-auth-binding.spec.ts
./node_modules/.bin/vitest run --config vitest.config.ts tests/sync/r4-retention-floor.spec.ts
```

Cross-browser (see `docs/v2/p06/evidence/cross-browser-pub-gc/webkit-container.md` for the full
invocation):

```
docker run --rm -v <main-repo>:/main:ro -v <worktree>:/work -v <dh-deps>:/tmp/smilodon-dh-deps:ro \
  --network host -w /work -e SP6LD_MAIN_REPO=/main -e SP6LD_BROWSERS=chromium,firefox,webkit \
  -e SP6LD_TIMEOUT=120000 -e NO_PROXY=localhost,127.0.0.1 -e no_proxy=localhost,127.0.0.1 \
  mcr.microsoft.com/playwright:v1.59.1-noble node docs/v2/p06/evidence/cross-browser-pub-gc/run.mjs
```

---

## K. Final status

| Field | Value |
| --- | --- |
| **Gate** | `PARTIALLY_ACCEPTED` / `PHASE_GATE_PENDING` (unchanged — R4 is settlement evidence, not ratification) |
| **Baseline** | `252b8566f7022a1c78c95f063b16557324abb36f` |
| **Final HEAD (report time)** | `3de149cfae317262af7fa1aa5f5961b212622776` + this report commit |
| **Unit suite** | 495 passed / 14 skipped / 0 failed (`EXIT=0`, no unhandled) |
| **Typecheck / build** | `EXIT=0` / `EXIT=0` |
| **Cross-browser** | 27/27 PASS (Chromium, Firefox, WebKit), `EXIT=0` |

Stop. Settlement evidence submitted; awaiting the phase-gate decision.
