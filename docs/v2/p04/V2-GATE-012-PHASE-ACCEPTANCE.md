# V2-GATE-012 — P04 Full Phase Acceptance Record

- **Review ID:** `V2-GATE-012`
- **Decision:** `V2-P04 — SELECT_INTEGRATION_ACCEPTED`
- **Phase accepted:** P04 — Sparse Viewport Integration (S1–S4)
- **Final implementation commit:** `4785171`
- **Approved baseline for P05:** `4785171`
- **Date recorded:** 2026-12-06
- **Next phase:** `V2-P05 — SYNCHRONIZATION_AND_RECOVERY`
- **Next review:** `V2-P05 — SYNCHRONIZATION_ACCEPTANCE`

> **Administrative note:** `V2-GATE-011` was already used for the P04-S3 interim review. To avoid
> duplicate identifiers, the full P04 acceptance is recorded as **`V2-GATE-012`**.

---

## 1. Disposition

P04 is **formally accepted for program progression**. P05 implementation is **authorized**
(`V2-P05_IMPLEMENTATION_AUTHORIZED`).

| Phase | Disposition |
| --- | --- |
| P00 — Baseline | Accepted |
| P01 — Architecture | Accepted |
| P02 — Persistence | Accepted |
| P03 — Approved search scope | Accepted |
| **P04 — Sparse viewport integration** | **Accepted (`SELECT_INTEGRATION_ACCEPTED`)** |
| P05 — Synchronization | Authorized |
| P06 — Multi-tab coordination | Not yet authorized |
| GA / npm publication | Not authorized |

## 2. Qualification boundary (provenance limitation — recorded per directive)

This decision relies on the **submitted P04-S4 results**, not an independent source-code audit.

- The six P04-S4 local commits and their raw evidence are **not accessible through the connected
  remote repository**; the local P04-S4 report is unavailable in the review environment.
- The gate therefore relies on reported results (cross-browser matrix outputs, geometry comparison,
  performance parity, regression gate, defect register).
- This limitation is **explicitly recorded as gate provenance** and does not affect acceptance for
  advancement to P05.

## 3. Three-engine browser qualification environment

| Engine | Version | Qualification path | Result |
| --- | --- | --- | --- |
| Chromium | 147.0.7727.15 | local + version-matched container | 30/30, 0 console errors |
| Firefox | 148.0.2 | local + version-matched container | 30/30, 0 console errors |
| WebKit | 26.4 | version-matched container (`mcr.microsoft.com/playwright:v1.59.1-noble`) | 30/30, 0 console errors |

Toolchain: Node v24.13.1 · TypeScript 5.9.3 · Vitest 4.1.12 · Playwright 1.59.1 · esbuild ·
CPU AMD Ryzen 9 7845HX.

`30/30` = CB-01..CB-20 (functional) + W04-01..W04-10 (lifecycle stress), per engine.
Native-host WebKit is not a separate release requirement; the version-matched container is the
valid qualification environment.

## 4. Accepted P04 evidence summary

| Area | Reported evidence | Gate assessment |
| --- | --- | --- |
| Geometry identity | No strict violations (`strictViolations: []`) | Pass |
| Deep seek | Correct across all three engines | Pass |
| Mounted DOM | 14 nodes, constant regardless of dataset size | Pass |
| 100k cold (geometry/viewport) init | ≤14 ms | Pass **for the reported metric** (see §5) |
| Legacy regression | Baseline-equivalent (1640/1/1, 48, 73/6, 166, 10) | Pass |
| Typecheck/build | `tsc` 0, `typecheck` 0, `build` 0 | Pass |
| Implementation defects | 0 outstanding | Pass |
| WebKit execution | Version-matched Playwright container | Valid qualification environment |

## 5. Metric labeling constraint (carried into P05)

The `≤14 ms` figure measures **geometry / viewport initialization** (and the W07 geometry microbenchmarks),
**not** complete cold `NavigationIndex` construction. It must never be presented as total cold
navigation-index construction time unless a measurement actually includes that work. P05 performance
reporting must preserve this labeling distinction.

## 6. Deferred obligations carried forward (not dropped)

| Item | Status | Owner |
| --- | --- | --- |
| `FenwickTree.resize()` standalone defect (ADR-010) | Tracked technical debt — not on the accepted sparse path | Deferred |
| Pre-existing lint debt (3 errors / 6 warnings) | Tracked — files untouched in S2–S4 | Deferred (cleanup) |
| Top-level select wiring of W02–W05 coordinator end-to-end | Implemented modules certified; integration is P05 scope | P05 |
| Native-host WebKit | Not a release requirement (container qualifies) | N/A |
| Deferred v2 feature obligations (P05–P06) | Carried forward per program plan | P05/P06 |

## 7. P04 document hierarchy (preserved)

All prior P04 reports and historical gate records are preserved unchanged:

- `docs/v2/p04/P04-S2-PERFORMANCE-ADDENDUM.md`
- `docs/v2/p04/P04-S3-W01-GEOMETRY-OWNERSHIP-ADR.md` (ADR-011)
- `docs/v2/p04/P04-S3-VERIFICATION-ADDENDUM.md`
- `docs/v2/p04/P04-S3-REPORT.md`
- `docs/v2/p04/P04-S4-BROWSER-ENVIRONMENT.md`
- `docs/v2/p04/P04-S4-DEFECT-CLASSIFICATION.md`
- `docs/v2/p04/P04-S4-PHASE-EXIT-ASSESSMENT.md`
- `docs/v2/p04/P04-S4-REPORT.md`
- `docs/v2/p04/V2-GATE-012-PHASE-ACCEPTANCE.md` (this record)

## 8. Baseline state confirmation

| Check | Value |
| --- | --- |
| Branch (v2 worktree) | `v2/p00-baseline` |
| HEAD | `4785171` |
| Working tree | clean |
| Primary worktree | `fix/single-select-arrow-reopen` @ `9c43739`, clean, untouched |
| Production Core legacy path | FROZEN |

**P05 regression measurements will be compared against baseline `4785171`.**

## 9. Next-step directive

P05 — Synchronization, Revision Consistency and Recovery is authorized (directive `V2-P05`,
approval `V2-GATE-012`). Execution begins with **P05-W00** (this record) → **P05-W01**
(`SyncCoordinator` + `ADR-013-SYNC-COORDINATOR.md`).

**Authorization:** `V2-P05_IMPLEMENTATION_AUTHORIZED`
**Program marker:** `SMILODON-V2 — V2-GATE-012_P04_ACCEPTED — P05_IMPLEMENTATION_AUTHORIZED — LEGACY_CORE_FROZEN`

---

Generated with [Continue](https://continue.dev)

Co-Authored-By: Continue <noreply@continue.dev>
