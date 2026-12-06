# P04 — Phase Exit Readiness Assessment (S1–S4)

**Program:** Smilodon 2.0, Phase P04 (Sparse viewport, measured geometry, cross-browser qualification)
**Directive:** V2-P04-S4_CROSS_BROWSER_QUALIFICATION_AUTHORIZED
**Review gate:** V2-GATE-011 (target: P04 exit readiness)
**Workstream:** W08 — P04 exit assessment
**Date:** 2026-12-06

This assessment classifies every P04 obligation into one of the directive's five buckets. Deferred
obligations are **carried forward explicitly** — nothing is quietly dropped.

| Bucket | Meaning |
|---|---|
| ✅ Completed & certified | Implemented, tested, and qualified; evidence attached. |
| 🟡 Implemented, not certified | Code exists and passes unit tests, but lacks a certification this phase requires. |
| ⏸ Deferred by ADR | Deliberately deferred under a recorded ADR. |
| ⛔ Not implemented | Not started; not required for P04 exit. |
| 🚫 Blocked (external) | Cannot proceed due to an external constraint. |

---

## 1. P04-S1 — Navigation projection index (ratified: V2-GATE-008)

| Obligation | Bucket | Evidence |
|---|---|---|
| Frozen `NavigationIndex` (order, eligibility, eligible ordinals, visual row map, group headers) | ✅ Completed & certified | V2-GATE-008 ratification; frozen by W02 cross-browser use unchanged |

## 2. P04-S2 — Real data-hub sparse viewport provider

| Obligation | Bucket | Evidence |
|---|---|---|
| `DataHubSparseProvider` over real IdbStore/SnapshotInstaller/AccessGate/ScopedHub | ✅ Completed & certified | datahub-provider evidence 12/12; data-hub 166 tests |
| Data Hub remains zero `@smilodon/*` runtime dep; DOM-free | ✅ Completed & certified | ADR-011 §2.1; P04-S3 report §8 |
| Off-thread / cooperative nav projection build | ✅ Completed & certified | W00 addendum + W05 cross-browser perf |

## 3. P04-S3 — Variable-height geometry & scroll-anchor consistency (V2-GATE-010 CONDITIONAL_GO)

| Obligation | Bucket | Evidence |
|---|---|---|
| `SparseMeasuredGeometry` variable-height index (W03) | ✅ Completed & certified | p04-w03 tests; W02/W03 cross-browser geometry snapshot |
| Measurement contract + `GeometryController` (W02) | ✅ Completed & certified | p04-w02 tests |
| `ScrollAnchorCoordinator` (W04) | ✅ Completed & certified | p04-w04 tests; CB-11/12 cross-browser |
| `ResizeObserverMeasurementAdapter` (W05) | ✅ Completed & certified | p04-w05 tests; CB-13/14 cross-browser |
| GM-01..GM-16 coverage (W06) | ✅ Completed & certified | p04-w06 tests + sparse-browser 6/6 |
| Geometry benchmarks 5k/50k/100k (W07) | ✅ Completed & certified | w07-geometry result; W05 cross-browser perf |
| W00 verification exceptions closed | ✅ Completed & certified | `200649e` (tsc 0, transport nit fixed) — this phase W00 |
| `FenwickTree.resize()` defect | ⏸ Deferred by ADR-010 | Neither fixed nor relied upon |

## 4. P04-S4 — Cross-browser qualification (this phase)

| Obligation (W00–W09) | Bucket | Evidence |
|---|---|---|
| W00 verification exception closure | ✅ | `200649e`; tsc/typecheck 0 |
| W01 browser environment documented | ✅ | `P04-S4-BROWSER-ENVIRONMENT.md` |
| W02 20-scenario functional matrix on 3 engines | ✅ | `result-{chromium,firefox,webkit}`: 20/20 each |
| W03 geometry-consistency certification | ✅ | `result-comparison.json`: logicalIdentitiesMatch, strictViolations [] |
| W04 10 lifecycle stress cases on 3 engines | ✅ | `result-*`: 30/30 each |
| W05 cross-browser performance parity | ✅ | `perf-comparison.json`: parityOk, deepSeek correct, DOM constant |
| W06 full legacy regression gate | ✅ | `w06-regression/result.txt`: all suites match baseline |
| W07 defect classification | ✅ | `P04-S4-DEFECT-CLASSIFICATION.md`: 0 implementation defects |
| W08 phase exit assessment | ✅ | this document |
| W09 report | ✅ | `P04-S4-REPORT.md` |

### Deferred / not-certified items carried into P05

| Item | Bucket | Note |
|---|---|---|
| Wire W02–W05 coordinator fully into the opt-in sparse controller end-to-end with `overflow-anchor: none` (`SparseSelect`-level integration) | 🟡 Implemented, not certified | Modules are implemented + certified in isolation and in browser fixtures; the top-level select integration is P05 scope (P04-S3 report §12). |
| Broader lower-end-device / real-device matrix (beyond 3 desktop engines) | 🟡 Not certified | Desktop Chromium/Firefox/WebKit certified; mobile/lower-end device qualification is out of the P04-S4 directive scope. |
| WebKit on native host (non-container) | 🚫 Blocked (external) | Host lib mismatch; qualified via version-matched container (DE-10). |
| Lint debt (3 errors / 6 warnings) in pre-P04 files | ⏸ Deferred (cleanup) | KNOWN_BASELINE (DE-11); tracked for a separate cleanup; does not block P04 exit. |
| `FenwickTree.resize()` | ⏸ Deferred by ADR-010 | Unchanged from P04-S3. |

## 5. P04 Definition of Done

| DoD criterion | Met? | Evidence |
|---|---|---|
| Sparse opt-in; core legacy frozen; no default-mode activation | ✅ | No default-mode change in S2–S4 diff (docs + sparse-only source) |
| Data Hub zero `@smilodon/*` runtime dependency | ✅ | Unchanged; imports verified in P04-S3 §8 |
| Variable-height geometry correct with real measurement | ✅ | CB-10/11/12/13/14/17 + W03 geometry snapshot on 3 engines |
| Scroll-anchor consistency under height changes / recycling | ✅ | CB-11/12/14, W04-01/07 on 3 engines |
| Deep seek (50k) correct and fast | ✅ | CB-02; W05 deep-seek `true` all engines; cold init ≤14ms @100k |
| Mounted DOM bounded/constant regardless of dataset size | ✅ | W05 `mountedDomConstant: true` (14 nodes) |
| Cross-browser qualification (Chromium + Firefox + WebKit) | ✅ | 30/30 each; geometry invariants strict-pass |
| Performance parity across engines | ✅ | parityOk within documented 4× factor; deep-seek correct |
| No regression to legacy suites | ✅ | W06: all suites identical to baseline |
| TypeScript clean | ✅ | tsc 0, typecheck 0 |
| No open implementation defects | ✅ | W07: 0 IMPLEMENTATION_DEFECT |
| Deferred obligations tracked | ✅ | §4/§5 tables |

**P04 exit verdict: READY.** All P04 obligations that are in scope are completed and certified;
remaining items are explicitly deferred (ADR-010, P05 integration, lint cleanup) or external blockers
(host WebKit), none of which are open implementation defects.

---

Generated with [Continue](https://continue.dev)

Co-Authored-By: Continue <noreply@continue.dev>
