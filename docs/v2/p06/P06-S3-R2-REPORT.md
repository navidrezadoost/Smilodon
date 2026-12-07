# P06-S3-R2 — Safety & Lifecycle Correction Report

Directive: **SM-V2-P06-S3-R2**. Scope: correct the F01–F04 findings raised by the independent review
that rejected the prior P06-S3 GO, and re-qualify. This report is a *correction* deliverable; it does
**not** claim TL ratification and does not open a PR, merge, publish, bump versions, or force-push
(forbidden by the directive). All commits are normal pushes to `origin/v2/p00-baseline`.

---

## 1. Reviewed baseline & final SHA

| Item | Value |
| --- | --- |
| Reviewed baseline (start of R2) | `14bc03b3cc7699740a65cd780d85c29ad17f40de` (`origin/v2/p00-baseline` at R2 start) |
| R2 commit 1 — source corrections + regressions | `761ac39` |
| R2 commit 2 — ADR clarification + scalability | `484443e` |
| R2 commit 3 — cross-browser harness + evidence | `7470642` |
| Final HEAD at report time | `7470642` (report commit appended on top; exact remote SHA reported after push) |

The review's verdict on the prior S3 GO was **rejected** because strict leadership authorization was
enforced only at *preflight*, not at the destructive mutation boundary. R2 changes only
`packages/data-hub/src/{storage/installer.ts,sync/leader.ts,sync/coordinator.ts}`, adds
`tests/sync/r2-safety-lifecycle.spec.ts` + `tests/sync/r2-scalability.spec.ts`, updates ADR-014, and
extends the cross-browser harness. No Legacy Core, adapters, or version numbers were touched.

---

## 2. Finding-by-finding correction matrix

| ID | Severity | Finding (review) | Correction (R2) | Evidence |
| --- | --- | --- | --- | --- |
| **F01** | Critical | Leadership was checked in preflight only; a leader displaced after authorization could still perform destructive GC mutations (authorize→takeover→resume TOCTOU). | The authorized **leader epoch is carried into every destructive transaction** and re-asserted inside the same `STORE_META` transaction that deletes (records batches, nav batches, and the final manifest delete). `LeaderCoordinator.grantForReclaim()` produces the boundary authorization; `runLeaderGc` forwards it into the reclaim callback. `relinquish()` no longer bumps when obsolete (would fence a live successor). | §3, §4 (F01-negative + runLeaderGc + relinquish tests), cross-browser `boundary-authorization` |
| **F02** | High | `if (!leader \|\| !opts.requireExistingLeadership)` let a follower *acquire* leadership even when `requireExistingLeadership` was true. | `runLeaderGc` with `requireExistingLeadership=true`: a follower returns `not-leader` **without** attempting acquisition; a current leader validates; an obsolete leader is `fenced`. The acquisition-enabled default is preserved. | §4 (F02 tests), cross-browser `follower-released-lock-no-acquire`, `follower-no-gc` |
| **F03** | High | `SyncCoordinator` passed an `AbortSignal` to `postPublishGc`, but `createLeaderGatedGcHook` discarded it; disposal did not propagate to reclamation. | The hook accepts `(ctx, signal)` and forwards the signal into `runLeaderGc` → reclaim callback → `reclaimRetired`, which checks it before the manifest stage and after every batch. A cancelled pass throws `ReclaimCancelledError` and never removes the manifest of a partially-reclaimed revision (recoverable). | §5, cross-browser `disposal-cancellation` |
| **F04** | Medium | The coalesced follow-up GC pass set `rev = undefined` then `committedRevision: rev as DatasetRevision` (type assertion hiding an invalid value). | Track the latest real committed revision per identity; each pass reports it. No `undefined`, no assertion. Per-identity isolation preserved; follow-up reflects the latest commit. | §6, F04 tests |

No new heartbeat, periodic timer, lease-renewal, or coordination subsystem was introduced. The only
coordination remains the persisted leader epoch (P06-S1/S2) and the existing BroadcastChannel / Web
Locks primitives.

---

## 3. Exact transaction-boundary analysis (F01)

**Problem.** Preflight `authorizeLeadership()` re-reads the persisted epoch once before a pass. Between
that read and the actual row deletion there are `await`s (lease probes, manifest listing, chain
resolution, batch yields). A leader that passes preflight and is then displaced — a newer tab bumps
the persisted epoch — would, without a second check, continue deleting rows it no longer has authority
to delete.

**Correction.** The reclamation path receives a `ReclaimAuthorization`
`{ leaderEpoch, metaKey, onStale(granted,current)=>Error, now? }`. `reclaimRetired` builds a single
`guard(s)` closure that runs **inside every destructive transaction**:

- records batches — `deleteRangeBatched(STORE_RECORDS, …, { guard })`
- nav batches — `deleteRangeBatched(STORE_NAV, …, { guard })`
- final manifest delete — `deleteRetiredManifest(ref, rev, guard)` (a `STORE_META`+`STORE_MANIFESTS`
  transaction)

Inside that transaction the guard reads `STORE_META[authorize.metaKey]` (the persisted leader epoch)
and throws `authorize.onStale(…)` (a `StaleLeadershipError`) if it no longer equals
`authorize.leaderEpoch`. Because the read and the `del` are in the **same** transaction, a takeover
cannot slip between the check and the mutation. The check sits alongside the ADR-014 active-pointer
guard (also re-read in the same transaction), so both structural safety and leadership are enforced at
the mutation boundary.

**Propagation, not swallowing.** A stale rejection is re-thrown (never folded into a generic
"deferred" count); already-committed batches stay committed (no rollback claim). The public
`assertLeaderEpoch()` remains the fast preflight; the load-bearing check is in-transaction.

**Grant plumbing.** `LeaderCoordinator.grantForReclaim()` re-validates (throwing `NotLeaderError` /
`StaleLeadershipError` exactly like `authorizeLeadership`) and returns the authorization value;
`onStale` constructs a `StaleLeadershipError` so the storage layer needs no sync-layer import.
`now` uses the coordinator clock so retention is measured on the leader's timeline.

**Relinquishment.** Previously `relinquish()` always bumped the epoch. An *obsolete* leader stepping
down would then bump again, invalidating the live successor's grant. R2 validates first and only
bumps (and only announces vacancy) when still current; an obsolete leader yields without fencing the
successor.

---

## 4. Deterministic negative controls & results (F01, F02)

All in `tests/sync/r2-safety-lifecycle.spec.ts` (real `LeaderCoordinator`, `runLeaderGc`,
`SnapshotInstaller.reclaimRetired`, fake-indexeddb).

- **F01-negative** — A acquires epoch E. A's pass begins (preflight passes). A deterministic
  interposition — a `setTimeout(0)` takeover timer aligned with the between-batch yield of
  `deleteRangeBatched` and `batchSize:1` — performs B's takeover (epoch → E+1) *between A's batches*.
  The stale pass rejects with `StaleLeadershipError`; A never crosses the mutation boundary. The
  retiree's **manifest survives** (recoverable; remaining rows ≤ all rows — launched batches stay
  committed). B, the current leader, then reclaims it with its own authorization and removes the
  manifest only after all rows are gone.
- **F01-runLeaderGc** — a takeover performed inside the reclaim callback (after authorization,
  before the first destructive batch) causes the forwarded (now stale) authorization to be rejected
  at the boundary; the retiree survives.
- **F01-relinquish** — obsolete leader A steps down after B's takeover; the persisted epoch is
  **unchanged** and B remains a valid current leader. Counterpart test: a *current* leader stepping
  down **does** bump (its own grant becomes stale).
- **F02** — A is leader with its acquisition Web Lock already released (the realistic post-publish
  state). B, a follower, runs `runLeaderGc(… requireExistingLeadership:true)`: outcome `not-leader`,
  reclaim never invoked, epoch unchanged (no acquisition), B not leader, A still leader, retiree
  untouched. Second test: a follower's post-publish hook never acquires; the real leader reclaims.

---

## 5. Cancellation propagation evidence (F03)

- **Dispose-before-GC** — an already-aborted signal passed through `runLeaderGc` → hook → 
  `reclaimRetired` deletes nothing; the retiree is intact.
- **Dispose-between-batches** — aborting mid-pass throws `ReclaimCancelledError`, the manifest is
  **preserved** (resumable), and a later non-aborted pass completes reclamation cleanly. A partial
  reclaim is never reported as a successful, complete one.
- **Hook-wiring** — the hook accepts `(ctx, signal)` and forwards the coordinator's disposal
  `AbortSignal` to the reclaim callback (previously discarded).
- Cross-browser `disposal-cancellation`: a disposed coordinator's aborted signal leaves the retired
  count unchanged in all three engines.

No parallel cancellation controller was added; the existing `gcController` signal is threaded through.
`REVISION_UNAVAILABLE` semantics are unchanged: an interrupted pass never exposes a partial revision
as a complete view (the manifest is removed only after all rows are gone).

---

## 6. Coalescing context evidence (F04)

- **F04 (latest revision)** — while the first GC pass is blocked, two more commits arrive and coalesce
  to a single follow-up. Every GC context carries a **finite, positive** committed revision (never
  `undefined`); the follow-up reports the **latest** commit; total passes ≤ 2 (bounded).
- **F04-identity** — two identities (`customers`, `orders`) publish independently; each identity's GC
  context only ever observes its own committed revision (no cross-identity leakage).

The concurrency guarantee is explicitly per-identity: at most one pass per identity, with one bounded
follow-up (dirty flag). A publication during the follow-up pass is not lost (it re-sets the dirty flag
on the next pass or schedules a fresh one).

---

## 7. ADR-014 clarification (SM-V2-ADR014-CLARIFICATION-01)

`docs/v2/p05/ADR-014-REVISION-LIFECYCLE-AND-GC.md` §2 (invariant 3 + a new **Clarification** block) and
§3 were corrected so the prose matches the implementation:

1. **Retention window is the eligibility floor** (mandatory minimum age from `retiredAt ?? createdAt`).
   It is *not* a guarantee of deletion at the deadline — eligibility is evaluated when a GC pass runs,
   and that pass is scheduled by the post-publish path (no timer).
2. **A live lease always defers**, regardless of age.
3. **After the window elapses, an unknown/unreadable/expired lease does not block** — the revision is
   reclaimable (subject to the active-pointer + ancestor protection and leader authorization). An
   unknown lease is therefore **not** perpetual protection; readers that must keep a revision readable
   past the window must hold a live lease.

The prior prose "unknown lease ⇒ protected" over-promised protection past the window and contradicted
the code (which reclaims once the window has elapsed); this is now stated explicitly. The clarification
adds **no** heartbeat, periodic timer, renewal daemon, or coordination channel. The default 30 s
retention is unchanged.

---

## 8. Integrated scalability measurements

`tests/sync/r2-scalability.spec.ts` drives the **full lifecycle** — publish → `SyncCoordinator` →
leader-gated post-publish GC hook (`createLeaderGatedGcHook`, F01 authorization + F03 signal) →
`reclaimRetired` — with a controlled clock (retirement timeline advanced a full window between
publications). Logging-only; no invented thresholds. Run with `BENCH=1`.

| Workload | Publications | Records/rev | Peak retained rows | Active rows | Active rev | GC-pipeline p50 | max |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `integrated-20x10k` | 20 | 10,000 | **10,000** | 10,000 | 20 | 220.48 ms | 359.73 ms |
| `integrated-100k` | 3 | 100,000 | **100,000** | 100,000 | 3 | 20,365.38 ms | 21,194.94 ms |

Key property: retained rows stay at exactly `recordsPer` (they do **not** grow with the number of
publications), demonstrating that post-publish leader-gated GC keeps storage bounded end-to-end
through the real publication/coordination pipeline. Absolute times are fake-indexeddb-bound
(documented in the P05 benchmark) and are not a product claim.

---

## 9. Suite & browser results

**Unit/integration suite** (fake-indexeddb, `vitest run`):

```
Test Files  40 passed | 3 skipped (43)
     Tests  468 passed | 12 skipped (480)   // 0 failed
```

- Was 457 passed / 10 skipped at baseline; **+11** new deterministic R2 regressions, **+2** BENCH-gated
  scalability workloads (skipped without `BENCH=1`). Skips are all opt-in benchmarks.
- `tsc --noEmit -p tsconfig.build.json`: exit 0. `tsc -p tsconfig.build.json` (emit): exit 0.

**Cross-browser** (Playwright `v1.59.1-noble`; chromium 147.0.7727.15, firefox 148.0.2, webkit 26.4;
real Web Locks / BroadcastChannel / IndexedDB; two real tabs sharing one origin where applicable):

**21/21 PASS** (7 cases × 3 engines), `webLocks=true` everywhere, `consoleErrors: 0`.

| Case | engine result |
| --- | --- |
| `pub-then-gc` | PASS ×3 — `lastGc:"ran"`, `retiredAfterGc:0`, `activeRevision:2`, `liveRecords:40` |
| `follower-no-gc` | PASS ×3 — `lastGc:"not-leader"`, `retiredPresent:2` |
| `handoff-pub-gc` | PASS ×3 — B takes over (`lastGc:"ran"`, `retired:0`); A fenced `granted 1 / current 2` |
| `burst-coalesce` | PASS ×3 — `passesWhileBlocked:1`, `passesTotal:2` |
| `follower-released-lock-no-acquire` *(R2/F02)* | PASS ×3 — `lastGc:"not-leader"`, `epochAfterA:1`, `epochAfterB:1`, `leaderBIsLeader:false`, `retiredPresent:1` |
| `disposal-cancellation` *(R2/F03)* | PASS ×3 — `disposed:true`, `retiredBefore:1`, `retiredAfter:1` |
| `boundary-authorization` *(R2/F01)* | PASS ×3 — `staleRejected:true`, `retiredAfterStale:1`, `reclaimedByCurrent:1`, `retiredAfterCurrent:0` |

Evidence: `docs/v2/p06/evidence/cross-browser-pub-gc/{result.json,result.txt,webkit-container.md}`.

---

## 10. Remaining limitations

- **Suspension modelling.** The `handoff-pub-gc` case simulates authority loss by an explicit takeover
  (epoch bump), not a literally frozen JS event loop. A trivially frozen tab's UA-driven Web Lock
  release is out of scope here (covered by P06-S2 `frozen-tab-recovery`).
- **Cancellation granularity.** The signal is checked before the manifest stage and *after* each atomic
  batch; a batch already in flight completes. This is by design (no long transaction held across
  `await`s) and consistent with the interruptible/resumable invariant.
- **Aligned ack-points in the harness.** The F01-negative *synchronous* between-batch interposition is a
  unit-level deterministic test; the cross-browser `boundary-authorization` case interposes the
  takeover *before* the pass (stale authorization) and before a re-run, which is the reproducible
  analogue in a real browser.
- **Timing.** Integrated and 100k numbers are fake-indexeddb-bound; they are lifecycle/algorithmic
  evidence, not throughput claims.
- **No throughput/SLA claims.** Per directive, no thresholds were invented.

---

## 11. Proposed TL gate verdict (pending TL decision — not asserted)

Based on the corrections and evidence above, this report **proposes** the following for TL review. It
does **not** claim ratification:

- F01 (Critical): corrected — leadership enforced at the destructive mutation boundary, with a
  deterministic negative control and cross-browser stale-authorization rejection.
- F02 (High): corrected — followers never acquire to GC (require-existing semantics fixed).
- F03 (High): corrected — disposal signal threaded to reclamation; partial reclaim never reported
  complete; recoverable.
- F04 (Medium): corrected — coalesced context carries the latest real committed revision, per identity.

Qualification: full suite 468 passed / 12 skipped (opt-in benches) / 0 failed; typecheck + build exit
0; cross-browser 21/21 PASS across three engines; integrated scalability shows bounded retention
through the real pipeline. **Proposed verdict: GO — subject to TL ratification.** Execution stops here
per directive; no PR, merge, publish, version bump, or force-push was performed.
