# V2-GATE-013 — P05 Phase Acceptance & Scalability Remediation Authorization

- **Review ID:** `V2-GATE-013`
- **Decision:** `V2-P05 — SYNCHRONIZATION_ACCEPTED_WITH_MANDATORY_SCALABILITY_REMEDIATION`
- **Phase accepted (functional):** P05 — Synchronization, Revision Consistency and Recovery (W00–W10)
- **Reviewed baseline:** `28ffaa4`
- **Date recorded:** 2026-12-06
- **Authorized tracks:** `P05-R1` (Storage & Synchronization Scalability) and `P06-S1` (Cross-Tab Coordination Foundation)
- **Next review:** `V2-GATE-014 — STORAGE_SCALABILITY_AND_CROSSTAB_FOUNDATION_REVIEW`
- **Authorizations:** `V2-P05-R1_SCALABILITY_REMEDIATION_AUTHORIZED`, `V2-P06-S1_CROSSTAB_FOUNDATION_AUTHORIZED`
- **Legacy Core:** FROZEN. **Push / Merge / npm publication:** NOT AUTHORIZED. **Version changes:** NOT AUTHORIZED.

> This record captures the Technical Lead's decision. It does **not** retroactively alter the P05
> reports or raw evidence, which are preserved unchanged. The 100k benchmarks remain recorded as a
> measured scalability limit — they are **not** re-marked as passing.

---

## 1. Disposition summary

| Dimension | Disposition |
|---|---|
| Functional synchronization | **Accepted** |
| Revision and atomic-publication tests | **Accepted within the tested scope** |
| Three-browser synchronization integration (E1–E7) | **Accepted for E1–E7** |
| 100k synchronization performance | **NOT accepted** |
| Revision garbage collection | **Required remediation** (R1-W02) |
| Efficient small-delta application | **Required remediation** (R1-W03) |
| Complete v2 release qualification | **NOT granted** |

---

## 2. What was accepted, and on what evidence

- **Functional synchronization** — the `SyncCoordinator` state machine, five sync policies, wire
  protocol, triggers, and freshness/offline/access handling are implemented and pass the sync suite
  (151 tests / 11 files) and full data-hub suite (317 tests / 26 files). Accepted.
- **Revision & atomic publication** — `SYNC-01..24` conformance tests and `INT-01..05` storage-integrity
  fault-injection tests assert **both** returned results **and** committed persistent state. Accepted
  **within the tested scope** (5k/50k failure-injection; 100k correctness covered by conformance at
  fixture scales, not by a 100k performance claim).
- **Three-browser integration** — Chromium 147.0.7727.15, Firefox 148.0.2, WebKit 26.4 each pass
  checks E1–E7 (install-publish, delta-atomic, conflict, generation-fence, partial-not-active,
  recovery, tombstone), asserting committed state. Accepted **for E1–E7**.
- **Full regression** — core 1 640, data-loading 48, contracts 73, data-hub 317, discovery 18; root +
  core + angular + data-hub typecheck exit 0. Recorded as supporting evidence.

## 3. What was NOT accepted, and why

- **100k synchronization performance** — measured cold ≈ 91–98 s and warm **non-deterministic/stalling**
  (>4 min renderer stall in one isolated run). The benchmark evidence in
  `docs/v2/p05/P05-PERFORMANCE-RESULTS.md` §3.2 stands **unchanged**: 100k durability performance is a
  scalability limit, **not** a pass. No PASS threshold is asserted.
- **Revision garbage collection** — the installer has **no old-revision GC**; storage grows per full
  install. Required remediation under **R1-W02** (ADR-014).
- **Efficient small-delta application** — `applyDelta` re-materializes and re-publishes the entire
  revision (O(N)); a 1% delta costs ≈ a warm install at 50k. Required remediation under **R1-W03**
  (ADR-015).
- **Complete v2 release qualification** — **NOT granted.** Full P06 acceptance and GA qualification
  remain blocked by the unresolved P05 scalability defects.

## 4. Authorized remediation scope

### Track A — P05-R1: Storage and Synchronization Scalability
- **R1-W01** — Root-cause profiling of the 100k workload (`P05-R1-ROOT-CAUSE-ANALYSIS.md`).
- **R1-W02** — Revision lifecycle & GC (`ADR-014-REVISION-LIFECYCLE-AND-GC.md`) + cleanup
  implementation + crash/multitab safety tests.
- **R1-W03** — Efficient incremental delta (`ADR-015-INCREMENTAL-STORAGE-STRATEGY.md`).
- **R1-W04** — 100k reliability & performance qualification
  (`P05-R1-PERFORMANCE-QUALIFICATION.md`); measured baselines + proposed targets for TL ratification;
  no invented PASS thresholds.

### Track B — P06-S1: Cross-Tab Coordination Foundation
- **S1-W01** — Coordination ownership model.
- **S1-W02** — Web Locks + publication fencing.
- **S1-W03** — BroadcastChannel + revision reconciliation.
- **S1-W04** — Coordinate with revision GC.
- Report: `docs/v2/p06/P06-S1-REPORT.md`.

## 5. Constraints and stop-the-line conditions

- Legacy Core FROZEN; no framework expansion or additional engine integrations under this authorization.
- No push/merge/publish/version-bump.
- Escalate immediately on: partial/mixed committed revision; cross-scope record leakage; unauthorized
  publication after revocation; irrecoverable active-manifest corruption; unbounded retained storage
  with no enforceable cleanup policy; regression in existing public Core behavior.
- Both tracks must preserve the regression obligations in §C of the directive (Core default behavior,
  additive sparse behavior, Data Loading, Search/Navigation revision consistency, selected-key
  resolution, atomic publication, scope isolation + Access Gate, SSR-safe imports, prior browser
  behavior).
- **New failure-injection tests are mandatory** for GC and incremental-storage correctness — the 317
  passing tests are not evidence for newly implemented GC/incremental behavior.

## 6. Preserved evidence (unchanged)

The following P05 artifacts are preserved as submitted and are not edited by this decision:
`P05-CONFORMANCE-MATRIX.md`, `P05-PERFORMANCE-RESULTS.md`, `P05-W08-REPORT.md`,
`P05-W08-FAILURE-CLASSIFICATION.md`, `P05-W09-REPORT.md`, `P05-PHASE-EXIT-ASSESSMENT.md`,
`P05-PHASE-REPORT.md`, `ADR-013-SYNC-COORDINATOR.md`, and all files under
`docs/v2/p05/evidence/`.
