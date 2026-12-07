# P06-LC-01 — Bounded Asynchronous-Lifecycle Closure

- **Directive:** `SM-V2-P06-LC-01`
- **Predecessor:** `V2-GATE-014` — **RATIFIED** (see `docs/v2/p05/V2-GATE-014-TL-RATIFICATION.md`)
- **Ratified implementation baseline:** `f23f8b046781be987f1adfc4ae8a89a31703bfdd` (HEAD of
  `v2/p00-baseline`, R5 bounded contract closure)
- **Branch:** `v2/p00-baseline`
- **Scope:** three bounded corrections (LC-01, LC-02, LC-03) to the leader lifecycle and the
  reclamation cancellation boundary, plus documentation reconciliation. **No** new feature, **no**
  Legacy Core / adapter change, **no** heartbeat / lease renewal, **no** reopening of the accepted
  GC qualification.

This round does **not** re-review or re-open `V2-GATE-014`. It closes the three asynchronous-lifecycle
ownership corrections the TL tracked separately at ratification (`SM-V2-P06-LC-01`), and reconciles the
R5 outcome-matrix document with the shipped implementation semantics.

---

## 1. Production corrections

All production changes are additive ownership/cancellation guards on top of the ratified baseline. No
existing safety assertion was removed, and no semantics were weakened. New code is tagged
`P06-S3-LC-0N` for traceability.

### LC-01 — superseded `resumeLeadership()` / `relinquish()` ownership (`src/sync/leader.ts`)

The failure mode: an async op that started under a grant could resolve *after* a concurrent lifecycle
(a relinquish that cleared the grant, or a relinquish + fresh acquisition that **replaced** it) had run.
Gating only on "not disposed" plus `canTransition('follower')` is insufficient — a *valid replacement*
leader may legally sit in `relinquishing` (it can transition to `follower`), so a superseded op could
steal the replacement's `→ follower` transition or emit a vacancy it has no authority to emit.

- **`resumeLeadership()`** — after the async epoch validation, the operation is **superseded** if the
  installed grant is no longer the one it captured (`this.grant !== grantAtStart`). A superseded resume
  returns `false` immediately and performs **no** transition, grant change, or announcement.
- **`relinquish()`** — after the async compare-and-bump, the operation applies its result only when it
  still owns its grant (`this.grant === ownedGrant`); otherwise it returns without clearing the
  replacement grant, forcing a transition, or announcing vacancy. Ownership is by grant **identity**.
- **`tryAcquireLeadership()`** — each acquisition allocates a **fresh** grant object, so a
  replacement is never `===` its superseded predecessor even when it reuses the freed `sm:leader` lock
  slot / the same tab id. This is what makes identity-based ownership reliable across lifecycle reuse.

The identity check replaces the previous (insufficient) "exists & not disposed" + `canTransition`
guarding. No production semantics beyond ownership were changed; `tryAcquireLeadership`'s
grant-construction (fresh object per acquisition) was reverted to its correct form to preserve the
existing `leader.spec.ts` grant-identity contract.

### LC-02 — capture-before-await in `validate()` (`src/sync/leader.ts`)

The failure mode: `validate()` read `this.grant` again *after* awaiting the persisted-epoch read. A
concurrent `dispose()`/`relinquish()` during the await could clear `this.grant` (→ `null`, causing a
TypeError) or a re-acquisition could **replace** it, so the post-await read would validate a *different*
grant than the one observed at entry.

- `validate()` now samples the grant **once** before the await (`grantAtStart`), validates that
  captured grant's epoch and auth epoch, and returns `false` if `this.grant !== grantAtStart` (superseded
  / cleared) or the tab is no longer leader. It never dereferences a cleared grant and never validates a
  replacement grant it did not observe at entry.

`authorizeLeadership()` already used capture-before-await (R4-C); LC-02 brings `validate()` to the same
contract.

### LC-03 — cancellation at the mutation-transaction entry boundary (`src/storage/installer.ts`)

The failure mode: the caller-level `signal.aborted` checks that precede `markReclaiming` and
`deleteRetiredManifest` run **before** those helpers `await store.getDb()`. A disposal during that await
could therefore still open a fresh marker / final-manifest `readwrite` transaction — a mutation the
pass had already been cancelled for.

- New `ReclaimAbortedBeforeMutation extends ReclaimCancelledError` and helper
  `getDbAfterAbortCheck(store, ref, revision, signal)`: it awaits `getDb()`, then throws
  `ReclaimAbortedBeforeMutation` if `signal?.aborted` — i.e. the abort is re-checked **after** the async
  boundary and **before** the new transaction is opened.
- `markReclaiming` and `deleteRetiredManifest` now obtain their handle via this helper (both accept an
  optional `signal`), closing the entry-boundary window for the first mutation and the final-manifest
  deletion. Already-started atomic transactions keep their documented completion semantics unchanged —
  only the *entry* of a new mutation transaction is guarded.

---

## 2. Deterministic evidence (new tests, all green, all mutation-verified)

### `tests/sync/lc01-lifecycle-ownership.spec.ts` — 6 tests (LC-01 + LC-02)

Uses a parkable `getDb` gate and a state machine that models a concurrent tab, so a real replacement
lifecycle (a distinct grant object with a newer epoch) is installed *while* the operation under test is
suspended mid-await.

| Test | Asserts |
| --- | --- |
| **LC-01-A** | A resume suspended mid-validation, while a superseded-lifecycle replacement leader is installed and the machine is in `relinquishing`, resumes `false`, does **not** transition the replacement, leaves `grant === replacement`, and announces nothing. |
| **LC-01-A2** (control) | The same setup but the replacement stays `leader`: resume `false`, stays leader, `authorizeLeadership()` returns the replacement grant. |
| **LC-01-B** | A relinquish suspended mid-compare-and-bump, while a replacement grant is installed: after resume it does **not** clear/clobber the replacement, stays leader, the replacement stays authorized, and no `''` vacancy is announced. |
| **LC-02-A** | `validate()` suspended, then `dispose()`: resolves `false` (no TypeError / no dereference of a cleared grant). |
| **LC-02-B** | `validate()` suspended across a relinquish + fresh acquisition: returns `false` (never validates the other grant); the replacement validates `true` and authorizes. |
| **LC-02-C** | `authorizeLeadership()` suspended across a relinquish + fresh acquisition: rejects (`NotLeaderError` / `StaleLeadershipError`), never authorizes the other grant; the replacement authorizes. |

**Mutation verification:**
- reverting the resume guard to the old `canTransition`-only form ⇒ **LC-01-A fails**;
- reverting `validate()` to the post-await `this.grant` deref ⇒ **LC-02-A fails**;
- removing the `relinquish` grant-identity gate ⇒ **LC-01-B fails**.
All source was restored after each mutation (diff re-confirmed).

### `tests/sync/lc03-cancellation-boundary.spec.ts` — 3 tests (LC-03)

Instruments `store.getDb()` so a target call parks (the abort is raised during the await) and records
any `readwrite` transaction opened over `[meta, manifests]`. Because the only `getDb()` callers on the
marker/delete path are the two mutation helpers, call #1 = `markReclaiming`, call #2 =
`deleteRetiredManifest`. Two full revisions are seeded (r1 retired, r2 active).

| Test | Asserts |
| --- | --- |
| **LC-03-A** | Abort during the marker helper's `getDb()` await ⇒ `status:'cancelled'`, `stage:'before-mutation'`, **zero** readwrite transactions over `[meta, manifests]`, r1 not marked `reclaiming`, no interrupted revisions. (Before LC-03 the marker txn opened and the pass reported `before-manifest-delete`.) |
| **LC-03-B** | Abort during the final-manifest helper's `getDb()` await ⇒ `status:'cancelled'`, `stage:'before-manifest-delete'`, **zero** new transactions, r1 stays `reclaiming:true`, exactly one interrupted revision, `reclaimedRevisions === 0`. |
| **LC-03-C** (control) | No cancellation ⇒ `status:'complete'`, `reclaimedRevisions === 1`, r1 gone, one active revision. |

**Mutation verification:** removing the `if (signal?.aborted) throw ReclaimAbortedBeforeMutation`
re-check ⇒ **LC-03-A fails** (the marker transaction opens and the pass reports `before-manifest-delete`).
Source restored (diff re-confirmed).

---

## 3. R5 outcome-matrix reconciliation (`docs/v2/p06/P06-S3-R5-REPORT.md`)

The R5 report's §2 matrix was reconciled against the shipped implementation. **Production semantics were
not changed to match the document; the document was corrected to match the verified implementation.**
Three corrections (§2 "Reconciliation (SM-V2-P06-LC-01)" in that report):

1. `ReclaimOutcomeStatus` has **no** `deferred` member — it is
   `complete | cancelled | interrupted | stale-leader | not-leader | unknown`; `deferred` is a
   statistic, not a status.
2. A policy-deferral-only pass is reported `completed:true, status:'complete', reclaimed:false,
   stats.deferred ≥ 1` (not a distinct `deferred` status).
3. A mid-pass stale leader is `outcome:'ran', status:'stale-leader'` (the pass *was* entered);
   `outcome:'fenced'` is reserved for pre-pass fencing.

The reconciliation also records the **attempted vs. completed** distinction and the **residual
partial-deletion-statistics** limitation (row counts may be `> 0` on a non-completed pass; `reclaimed`
is gated on `completed` so a partial deletion is never reported as reclaimed).

---

## 4. Qualification (bounded)

| Gate | Command | Result |
| --- | --- | --- |
| Full unit suite | `vitest run --config vitest.config.ts --testTimeout=120000` | **513 passed / 14 skipped (527), 0 failed**, `EXIT=0`; Test Files 49 passed / 4 skipped (53) |
| New LC-01/02/03 tests | `vitest run … lc01-lifecycle-ownership.spec.ts lc03-cancellation-boundary.spec.ts` | **9 passed / 0 failed**, `EXIT=0` |
| Typecheck | `tsc --noEmit -p tsconfig.build.json` | `EXIT=0` |
| Build | `npm run build` | `EXIT=0` |

Baseline (ratified `f23f8b0`) was **504 passed / 14 skipped / 0 failed**. LC-01 adds **9 net** passing
tests (LC-01/02 spec +6, LC-03 spec +3). **Skip count is unchanged at 14** (all `BENCH`-gated
scalability/performance specs; none is a settled-contract test). No retries added; no test weakened.

No heavy benchmark was re-run (the directive forbids it). The cross-browser evidence remains the
ratified **27/27** from R5 — the LC corrections are IndexedDB-lifecycle-ordering guards exercised
deterministically under `fake-indexeddb` (they are not native-transaction-boundary behaviors that the
browser harness must re-qualify).

---

## 5. Remaining limitations

- **The 27/27 cross-browser evidence is carried forward, not re-run** for LC-01. The new evidence is
  deterministic (parkable `getDb`/fake lock manager / instrumented transactions); a native-browser
  re-run is out of the bounded scope of this directive.
- **Idle-period reclamation liveness, native-browser throughput SLAs, and heartbeat/lease renewal**
  remain unqualified/DEFERRED exactly as recorded at ratification. LC-03 tightens cancellation at the
  mutation-transaction *entry* only; it does not change the semantics of an already-started atomic
  transaction.
- The **R5 disposition** line in `P06-S3-R5-REPORT.md` (`CORE_SAFETY_ACCEPTED /
  FINAL_CONTRACT_SETTLEMENT_PENDING`) is a historical R5 disposition; the reconciliation adds a
  correction note and does not rewrite the R5 outcome semantics.

---

## 6. Disposition

LC-01, LC-02, and LC-03 are implemented, covered by deterministic mutation-verified tests, and the R5
outcome matrix is reconciled with the shipped implementation. Baseline safety is preserved
(513 passed / 14 skipped / 0 failed, typecheck 0, build 0). `V2-GATE-014` remains **RATIFIED** and the
accepted GC qualification is **not** reopened.

**STOP after this report + push** — per directive, no force-push, no PR-to-main, no merge, no npm
publish, no version bump, no Legacy Core / adapter change, no heartbeat / lease renewal.
