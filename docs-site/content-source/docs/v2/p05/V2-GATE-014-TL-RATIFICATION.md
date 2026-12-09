# V2-GATE-014 — Technical Lead Ratification

- **Gate:** `V2-GATE-014`
- **Disposition (this document):** **RATIFIED** — bounded GC correctness + stated measurement scope
  accepted by the Technical Lead.
- **Ratified implementation baseline:** `f23f8b046781be987f1adfc4ae8a89a31703bfdd` (`P06-S3-R5: bounded
  contract closure (settlements A/B/C)`), which is the HEAD of `v2/p00-baseline` carrying the R5
  reclamation-outcome semantics.
- **Predecessor evidence document (historical, preserved):** `P05-R1-GATE-014-CLOSEOUT.md` — assembled
  the A1–A4 qualification evidence and left the gate `PHASE_GATE_PENDING` for the TL decision. That
  document remains the record of how the evidence was produced; it is **not** rewritten here.
- **Directive:** `SMILODON-V2` → `SM-V2-P06-LC-01`
- **Legacy Core:** FROZEN. **Push / PR-to-main / Merge / npm publication / version changes:**
  NOT AUTHORIZED by this ratification. **Heartbeat / lease renewal:** DEFERRED.
- **Program:** Smilodon 2.0 — P05-R1 (GC correctness) ratified at the P06-S3 boundary.

---

## 1. Decision

The Technical Lead **RATIFIES `V2-GATE-014`** on the basis recorded in the closeout
(`P05-R1-GATE-014-CLOSEOUT.md`) and the R5 bounded-contract closure at `f23f8b0`. Ratification
accepts:

| Item | Accepted as |
| --- | --- |
| **A1** | GC revision-identity safety & liveness (`gc-revision-identity.spec.ts`, 8 tests) — per-revision row-set evidence, not aggregate counts. |
| **A2** | 100k scalability **measured** within the fake-indexeddb-bound scope (algorithmic/lifecycle properties proven; absolute throughput not gated). |
| **A3** | WebKit qualification on real native IndexedDB in a version-matched container (18/18 across Chromium / Firefox / WebKit). |
| **A4** | Skipped-test inventory (all `BENCH`-gated) and ADR-014 implementation-vs-ratification wording. |

The TL additionally accepts the **P06-S3 core** and the **R5 reclamation-outcome semantics** (a
cancelled / interrupted / stale-leader / not-leader pass is never reported as a successful reclamation;
a completed no-op reports `reclaimed: false` with positive `deferred`).

**Scope of the ratification (bounded):** this accepts *GC correctness* and the *measurement scope
explicitly stated* in the closeout. It does **not** widen acceptance to the limitations in §3.

---

## 2. Governance references

- **Authoritative gate status:** the gate is **RATIFIED** as of `f23f8b0`. This supersedes the
  `PHASE_GATE_PENDING` disposition recorded in `P05-R1-GATE-014-CLOSEOUT.md` (which is preserved
  unchanged as historical evidence).
- **ADR-014:** `ADR-014-REVISION-LIFECYCLE-AND-GC.md` — its status block and "Status /
  qualification evidence" section are updated to record ratification referencing this document and
  `f23f8b0`.
- **Held open by this ratification:** the bounded asynchronous-lifecycle corrections tracked under
  `SM-V2-P06-LC-01` (see §4) are **not** covered by the gate acceptance; they are a separate, bounded
  correction whose closure is recorded separately and does not reopen the accepted GC qualification.

---

## 3. Retained limitations (unchanged by ratification)

Ratification does **not** re-mark any measured limit as passing. The following remain open, exactly as
the closeout recorded them:

- **100k absolute scalability is unqualified** — full-scan/reclaim/flatten timings are fake-indexeddb
  bound and not representative of native IndexedDB throughput. Only the *algorithmic* and *lifecycle*
  properties (stabilization, bounded blocking, idempotent recovery, zero mixed reads) are proven.
- **No native-browser throughput SLA** is asserted. The three-engine harness proves correctness on
  native IndexedDB, not throughput.
- **No idle-period reclamation liveness** is claimed — GC is driven at publish/takeover, not on an idle
  timer; a dataset with no further activity is not re-scanned indefinitely.
- **BroadcastChannel heartbeat and lease renewal are DEFERRED** — lease protection relies on the
  time-based retention floor as the fail-safe (a frozen tab's unknown lease cannot pin forever), but
  there is no heartbeat that proves a reader is *alive* between floor ticks.
- **Remaining asynchronous-lifecycle ownership corrections** are tracked under `SM-V2-P06-LC-01`
  (see §4) and are **not** part of the ratified scope.

---

## 4. Remaining lifecycle corrections (tracked under SM-V2-P06-LC-01)

The TL identified that, although a DISPOSED-during-await operation was already proven harmless, a
*valid replacement* lifecycle could still be disturbed by a *superseded* operation gating only on
"not disposed" plus `canTransition('follower')`. That bounded correction is tracked as
`SM-V2-P06-LC-01` and does not reopen the accepted GC qualification:

- **LC-01** — superseded `resumeLeadership()` / `relinquish()` must not modify a replacement grant's
  state, grant, or notifications (ownership by grant identity, not transition legality).
- **LC-02** — `validate()` capture-before-await so a validation in flight across disposal / replacement
  never dereferences a cleared grant or blesses another grant.
- **LC-03** — cancellation is re-checked at the mutation-transaction *entry* boundary (after the
  `getDb()` await and before opening a new marker / final-manifest `readwrite` transaction), preserving
  an already-started transaction's completion semantics.

Closure of `SM-V2-P06-LC-01` is recorded in `P06-LC-01-REPORT.md`.

---

## 5. What this ratification does NOT authorize

- **No Legacy-main integration**, **no npm publication**, and **no production-readiness claim**. The
  gate is a correctness/qualification milestone, not a release authorization.
- **No version bump**, **no force-push**, **no PR-to-main**, **no merge**.
- **No reopening of the accepted GC qualification** and **no new comprehensive Gate-014 review**.
- **No adapter changes, no heartbeat, no lease renewal.**

---

## 6. Traceability

| Artifact | Reference |
| --- | --- |
| Ratified implementation baseline | `f23f8b046781be987f1adfc4ae8a89a31703bfdd` |
| Historical qualification closeout | `P05-R1-GATE-014-CLOSEOUT.md` |
| Revision lifecycle ADR (ratified) | `ADR-014-REVISION-LIFECYCLE-AND-GC.md` |
| R5 reclamation-outcome report | `docs/v2/p06/P06-S3-R5-REPORT.md` |
| Lifecycle-closure report | `P06-LC-01-REPORT.md` |
| Direction | `SMILODON-V2` → `SM-V2-P06-LC-01` |
