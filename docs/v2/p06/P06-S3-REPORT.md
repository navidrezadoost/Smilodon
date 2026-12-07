# P06-S3 — Authoritative GC Integration Report

- **Directive:** `SM-V2-P06-S3-R1` (conditional development GO), building on P06-S1
  (`src/sync/cross-tab.ts`) and P06-S2 (`src/sync/leader.ts`, `docs/v2/p06/P06-S2-REPORT.md`).
- **Date:** 2026-12-07
- **Branch:** `v2/p00-baseline` @ worktree `/tmp/smilodon-p00-verify`. **Baseline commit:** `2ec6258`
  (tag `p06-s3-baseline`).
- **Status:** S1–S8 delivered. S3 fencing analysis is **GO** (no unresolved TOCTOU). V2-GATE-014
  remains **OPEN / PHASE_GATE_PENDING** — this report is *implementation validation*, **not** Tech-Lead
  ratification, and it does **not** accept the gate.
- **No push / merge / publish / history rewrite / worktree deletion performed.** Legacy Core frozen and
  untouched. No new coordination subsystem, no new schema migration, no adapter changes.

---

## 1. Scope delivered

P06-S2 delivered leader-gated GC as a *callable* (`runLeaderGc` / `createLeaderGatedGcHook`) but did
**not** wire it into any actual publication lifecycle. P06-S3:

1. **Establishes that the leader GC fence is safe to place on the post-publish path** (S3 — fencing
   analysis + empirical concurrency proof). This is the gate: if it had failed, S4 would not proceed.
2. **Wires leader-gated GC into the `SyncCoordinator` post-publish lifecycle** (S4): a *committed*
   publication schedules a coalesced, abortable, leader-gated GC pass per dataset identity.
3. **Qualifies it** with integration tests I-01..I-10 (S5), cross-browser real-IndexedDB execution in
   Chromium/Firefox/WebKit (S6), and full-suite regression (S7).

| Component | Change |
| --- | --- |
| `src/sync/coordinator.ts` | New `postPublishGc` / `onPostPublishGc` options; `schedulePostPublishGc`; per-identity coalescing; `gcController` (abort on `dispose`); `whenGcIdle()`. |
| `src/sync/leader.ts` | New `createLeaderGatedGcHook(coordinator, reclaim, onOutcome?)` returning `() => Promise<PostPublishGcOutcome>` (wraps `runLeaderGc` with `requireExistingLeadership: true`). |
| `src/sync/index.ts` | Export `PostPublishGcContext`, `PostPublishGcEvent`, `createLeaderGatedGcHook`, `PostPublishGcOutcome`. |

The leader/epoch/fence and the ADR-014 active-pointer guard are **reused unchanged** — P06-S3 adds only
*when* GC is scheduled, never a second coordination mechanism.

---

## 2. Baseline preservation (S1)

`2ec6258` verified reachable; A/B commit chain intact. Tag `p06-s3-baseline` created on the pre-S3 head.
All work is additive commits on top of the baseline. Source-control summary in §10.

---

## 3. Evidence matrix (S2)

All figures below are lifted verbatim from **committed** artifacts; **no numbers are extrapolated or
invented**.

| Evidence | Source (committed) | Key measured facts |
| --- | --- | --- |
| 100k benchmark (5/5 pass, **logging only, zero assertions**) | `docs/v2/p05/evidence/p05-r1-perf/gate014-perf-run.txt` (`ef8c830`) | cold-install N=100000: 16233 ms, maxSyncBlock 531.4 ms, ~15.16 MB; warmValidation p50 51.65 / p95 53.74 ms; twenty-publications growthPerRev 0 (×20), retainedRevisionCounts all 1, rowsPerCount stable, **stabilized=true**; gc-reclaim6k 6484 ms, peakRows 24750→6000, peakApproxBytes 3,586,740→883,560, **recordsReclaimed 18750, revisionsReclaimed 4**, maxSyncBlock 9.5 ms; recovery-after-interrupted-gc abortedDeletedRows 0, resumedDeletedRows 0, **converged=true**. |
| Cross-browser GC (18/18 PASS, 6 cases × 3 engines) | `docs/v2/p06/evidence/cross-browser-gc/result.txt` | webLocks=true, consoleErrors=0; gc-active-preserved reclaimed 0, protectedAncestorsRetained=true, activeRows 403; cross-tab-lock totalReclaimed 1; cross-tab-two-pages reclaimed 1. |
| Cross-browser leader (12/12 PASS, P06-S2) | `docs/v2/p06/evidence/cross-browser-leader/result.txt` | stale-leader-fenced: earned 1 vs current 2, active intact; frozen-tab-recovery: resumed=false. |
| Skip inventory | (BENCH-gated) | 10 skips total: perf-100k-gate014 (5), perf-100k (1), merge-amplification (4). |

**Interpretation constraints honored:** logical storage reclamation (rows/bytes deleted from IndexedDB)
is reported separately from *physical* disk reclamation (browser quota estimates, which are not exact);
ADR-014 declares **no numeric PASS thresholds** — the 100k benchmark is *measured, not gated*.

### 3.1 ADR-014 facts relied on (`docs/v2/p05/ADR-014-REVISION-LIFECYCLE-AND-GC.md`)

- `ProtectedRevisions = {Active} ∪ Ancestors(Active)` via `resolveChain(active)`.
- Retention floor (default 30 s) is a **time floor**, not a renewal deadline.
- §2.1: the reclaimer **re-reads the active pointer inside the deletion transaction** and aborts if the
  target became active.

---

## 4. Fencing analysis (S3) — conclusion: **GO**

The directive's S3 gate: *is the leader fence safe to place on the destructive GC path? Is there an
unresolved TOCTOU between "authorize" and "delete"?* Answers Q1–Q5 with code + empirical proof.

### Q1 — Can two tabs hold identical epochs? **NO.**
`LeaderEpoch.bump` is a single read-modify-write inside one short IndexedDB transaction; the `sm:leader`
Web Lock serializes acquisition. Concurrent bumps yield **distinct, strictly increasing** values (unit
test: three concurrent bumpers → `[1,2,3]`).

### Q2 — Can an older epoch overwrite a newer one? **NO.**
`bump` writes only `current+1`; it never writes an absolute or caller-supplied value.

### Q3 — Can a stale leader (authorize → lose → resume) perform a destructive op? **Safe, not by the epoch alone.**
`authorizeLeadership()` is a **preflight** re-read of the persisted epoch. A leader that passes preflight
and is displaced *after* preflight can still issue a `reclaimRetired`. **But** the destructive deletion
is guarded *per batch* by the **ADR-014 active-pointer re-read inside the `deleteRangeBatched`
transaction** (`installer.ts` `guard(s)` runs first in the txn, then page + delete — atomically). A stale
leader that slips past preflight can therefore only delete **non-active, past-retention** retirees; a
newer leader reclaiming the same set is **idempotent-safe** (`deleteRetiredManifest` returns `true` for
"already gone"). The active revision and its ancestors are never stripped by a stale leader.

### Q4 — Is the epoch checked *within the same atomic mutation boundary* as deletion? **NO — and this is the key honest finding.**
The epoch is **preflight-only**; it is *not* re-checked inside the deletion transaction. **The
load-bearing destructive-mutation fence is the active-pointer CAS, not the epoch.** The epoch gates
*eligibility and attribution* (who is allowed to attempt GC); the active-pointer gates *safety* (what may
be removed). This is sound precisely because the active-pointer guard is the in-transaction invariant,
and the epoch is not relied upon to hold across the delete window.

### Q5 — Is the active pointer re-read against the current authoritative revision at deletion time? **YES.**
`guard(s)` re-reads `metaActiveKey` inside each batch transaction and throws `RevisionBecameActive` if the
target became active, aborting that batch.

### 4.1 Empirical proof of no unresolved TOCTOU — `tests/sync/gc-fencing-concurrency.spec.ts` (3/3 pass)

- **S3-C1:** a fenced stale leader is rejected by `authorize()` **before** `reclaim()` runs
  (`StaleLeadershipError`).
- **S3-C2:** two independent concurrent GC passes converge; active + ancestors survive/resolve fully;
  retired rows are deleted **exactly once** (summed `deletedRecordRows` equals the true retired row
  count). *Observation reported honestly:* both passes may *report* the same revision as reclaimed (pass
  B read it as candidate before A deleted its manifest, then `deleteRetiredManifest` returns `true` for
  the idempotent no-op). The assertion is on **unique-row accounting**, not on unique reporting — this is
  safe.
- **S3-C3:** a GC pass racing a publish never strips the newly-active revision.

**S3 verdict: GO.** No unresolved TOCTOU. S4 proceeds.

### 4.2 Documentation/invariant mismatch (reported, not a fencing defect)

ADR-014 §2.3 prose states *"unknown lease ⇒ protected (fail-safe: keep, never delete)."* The code
(`installer.ts`, the `withinWindow || lease === true` branch ⇒ defer; else reclaim) together with §3
semantics and all tests implement: **window elapsed + unknown lease ⇒ reclaim**. The code is the safe
one — the retention window is a time floor independent of lease renewal, so a frozen-tab GC is not
blocked forever. **Recommend** the TL correct the §2.3 prose to match the implemented semantics (doc
change, out of scope here).

---

## 5. Post-publish GC integration (S4)

Committed `55151f8`.

- On a **committed** result only (`SyncResult.kind === 'committed'` and access still holds), the
  coordinator calls `schedulePostPublishGc(identity, committedRevision)` **after the result settles** —
  never on `no-change`, `failed`, `access-blocked`, or a cancelled/aborted attempt.
- **Per-identity coalescing:** `gcState: Map<key, {running, dirty}>`. If a pass is running, a new commit
  sets `dirty` and returns; the running drainer does **at most one** extra pass. `maxConcurrent = 1` per
  coordinator. A burst of N commits coalesces to ≤ 2 passes.
- **Abortable:** `dispose()` aborts `gcController`; an in-flight pass observes the signal, emits
  `{type:'cancelled'}` and stops. A blocked pass counts as 1 in the burst test (`passesWhileBlocked = 1`).
- **Observable failures:** a GC error emits `{type:'failed', error}` and does **not** retry-loop; the
  already-committed publication remains intact and observable.
- `whenGcIdle()` awaits all drainers (test / shutdown helper).
- `createLeaderGatedGcHook` wraps `runLeaderGc` with `requireExistingLeadership: true`, so the hook
  **never acquires** leadership — a follower's post-publish GC is a no-op (`not-leader`), and a stale
  leader is `fenced`. This is what prevents two tabs from double-driving destructive GC.

---

## 6. Integration tests I-01..I-10 (S5)

`tests/sync/leader-gc-integration.spec.ts` — **10/10 pass.** Real `SnapshotInstaller.install` via a real
`ScopedHub`, driven through the real `SyncCoordinator` post-publish hook → `runLeaderGc` →
`reclaimRetired`. (`revStrategy` enters `downloading → applying → publishing` to satisfy the state
machine.)

| ID | Scenario | Assertion |
| --- | --- | --- |
| I-01 | Committed publish schedules GC | exactly one pass; retired revision reclaimed; active intact. |
| I-02 | Failed attempt | no GC scheduled. |
| I-03 | Cancelled attempt | no GC scheduled. |
| I-04 | `no-change` | no GC scheduled. |
| I-05 | Follower (other tab holds `sm:leader`) | `not-leader`; nothing reaped. *(Holder keeps the Web Lock via a manual pending `locks.request`; both tabs share ONE lock manager.)* |
| I-06 | Stale/fenced leader | `fenced`; reclaim not invoked. |
| I-07 | GC throws | `failed` observable; committed publication unchanged. |
| I-08 | `dispose()` mid-pass | `cancelled`; pass stops. |
| I-09 | Burst of commits | coalesced ≤ 2 passes; `maxConcurrent=1` (blocked pass = 1, then ≤ 2 total). |
| I-10 | 6 real publications | storage bounded to the active revision; active view resolves fully. |

---

## 7. Cross-browser qualification (S6)

`docs/v2/p06/evidence/cross-browser-pub-gc/` — two **real tabs** sharing one origin, per-case fresh
origin storage, real Web Locks + BroadcastChannel + native IndexedDB, in the version-matched Playwright
container (`mcr.microsoft.com/playwright:v1.59.1-noble`). Only the network strategy is stubbed: its
`run()` performs a **real local `SnapshotInstaller.install`** and reports `committed`, so GC executes
through the genuine publication boundary.

| Case | Asserts |
| --- | --- |
| `pub-then-gc` | Leader publishes twice → last GC `ran`; retired after GC = 0; active revision 2, liveRecords 40. |
| `follower-no-gc` | While A holds `sm:leader`, B's committed publish → `not-leader`; retirees retained (`retiredPresent:2`). |
| `handoff-pub-gc` | B takes over (epoch bump), B's publish GC `ran` (retired 0, active intact); A fenced (`grantedEpoch:1` vs `currentEpoch:2`). |
| `burst-coalesce` | `passesWhileBlocked:1`, `passesTotal:2` (≤ 2). |

**Result: 12/12 PASS** (4 cases × 3 engines): Chromium 147.0.7727.15, Firefox 148.0.2, WebKit 26.4;
`webLocks=true` everywhere; `consoleErrors:0`. Machine-readable: `result.json` / `result.txt`; recipe:
`webkit-container.md`.

### 7.1 Suspension mechanism & limitations (reported truthfully)

The `handoff-pub-gc` case represents **authority loss / descheduling**: tab B bumps the leader epoch
while tab A's coordinator object remains in a still-open page, after which A's next leader-only action is
fenced. **This is NOT a literal frozen JavaScript event loop** — the harness does not suspend A's JS
thread. A genuinely frozen tab would additionally have its Web Lock released by the UA heuristic
(notably WebKit), which cannot be reproduced in-process here. The guarantee this case exercises (epoch +
active-pointer re-read fencing) is the safety-relevant one; the frozen-tab *Web Lock release* path is
covered separately by P06-S2 `frozen-tab-recovery`.

---

## 8. Full qualification (S7)

| Check | Result |
| --- | --- |
| Typecheck `tsc --noEmit -p tsconfig.build.json` | **exit 0** |
| Build emit `tsc -p tsconfig.build.json` | **exit 0** |
| Full `vitest run` (BENCH off) | **457 passed \| 10 skipped (467), 0 failed**, 39 passed files + 2 skipped files |
| Focused new suites | `gc-fencing-concurrency` (3) + `leader-gc-integration` (10) = **13/13** |

The **10 skips are the same BENCH-gated opt-ins** as the V2-GATE-014 closeout (4 merge-amplification + 1
perf-100k + 5 perf-100k-gate014). Baseline was **444 passed**; the delta is **+13** (3 fencing + 10
integration) — no previously-passing test regressed.

---

## 9. Risks & residual observations

- **R1 (by design, documented):** the epoch is a preflight fence; safety at the mutation boundary rests on
  the ADR-014 active-pointer re-read inside each deletion transaction (Q4). This is sound but means the
  *epoch* alone is not the destructive-op fence — reviewers must reason about the active-pointer guard as
  the load-bearing invariant.
- **R2 (doc/invariant):** ADR-014 §2.3 lease prose contradicts code (§4.2). Needs TL correction; code is
  the safe behavior.
- **R3 (test nuance):** concurrent GC passes may both *report* reclaim of a revision while deleting its
  rows exactly once (§4.1). Idempotent and safe; callers should not treat `reclaimedRevisions` as a
  globally-unique delta.
- **R4 (benchmark):** the 100k benchmark remains logging-only with no declared thresholds (§3); no PASS/FAIL
  is asserted from it here.

---

## 10. Commits

| Commit | Contents |
| --- | --- |
| `58ea73f` | `gc-fencing-concurrency.spec.ts` — S3 empirical fencing/concurrency proof (3/3). |
| `55151f8` | S4 integration: `coordinator.ts` post-publish GC scheduling + coalescing + abort; `leader.ts` `createLeaderGatedGcHook`; exports. |
| `c4de2a4` | S5 `leader-gc-integration.spec.ts` (I-01..I-10). |
| `6fd204a` | S6 cross-browser post-publication leader-gated GC evidence (12/12, 3 engines). |
| *this report* | S8 consolidated report. |

Baseline: `2ec6258` (tag `p06-s3-baseline`). Nothing pushed; all local on `v2/p00-baseline`.

---

## 11. Conformance — directive checkpoints

| Checkpoint | Status |
| --- | --- |
| Baseline 2ec6258 preserved (S1) | ✅ |
| Evidence matrix, no invented numbers (S2) | ✅ |
| Fencing Q1–Q5; GO or stop (S3) | ✅ **GO** |
| Leader-gated GC on post-publish lifecycle (S4) | ✅ |
| Tests I-01..I-10 (S5) | ✅ 10/10 |
| Cross-browser incl. WebKit, truthfully reported limitations (S6) | ✅ 12/12 |
| Full regression 444+new / 10 skips / 0 fail (S7) | ✅ 457 / 10 / 0 |
| No push/merge/publish/rewrite/worktree-delete; Core frozen | ✅ |
| No TL-ratification claim; no invented thresholds | ✅ |
| Distinguish logical vs physical storage reclamation | ✅ §3 |

---

## 12. Relationship to V2-GATE-014 / next steps

- This increment **closes P06-S2's follow-on #1** (wire leader-gated GC into the coordinator's
  post-publish hook) while preserving ADR-014's active-pointer guard as the ultimate backstop and adding
  no second coordination subsystem.
- **V2-GATE-014 remains OPEN / PHASE_GATE_PENDING.** Acceptance is a Tech-Lead ratification decision — not
  asserted here. Recommended TL follow-ups: (a) correct ADR-014 §2.3 lease prose; (b) rule on whether
  cross-tab lease liveness (BroadcastChannel heartbeat) is desired — safety does not depend on it, the
  time-based retention floor is the guarantee.
- **Not authorized / not done:** push, merge, publish, history rewrite, worktree deletion. Legacy Core
  frozen.
