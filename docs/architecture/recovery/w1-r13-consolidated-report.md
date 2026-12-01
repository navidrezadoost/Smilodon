# W1-R13 — Consolidated Report
## Architectural Integrity, Cross-Subsystem Regression Hardening & Recovery Closure

**Core version:** 1.23.3 · **State:** LOCAL ONLY (no push/publish/merge/tag/version bump)
**Parent (required):** `96ce472af6c07dcb9b783cfb0bdf311571390e0e` (W1-R12 review-bundle manifest)
**Increments:** R13A → R13B → R13C (sequential; each gate-green before advancing)

## 1. Commit chain

| Step | Commit | Subject |
|------|--------|---------|
| parent | `96ce472af6c07dcb9b783cfb0bdf311571390e0e` | docs(recovery): add W1-R12 review bundle SHA-256 manifest |
| R13A | `2a61a72f669c2d88ad1f8568a9abfcdba3e26db2` | docs(recovery): audit architectural ownership and compatibility |
| R13B-a | `86f6d7f` | test(core): harden cross-subsystem recovery regressions |
| R13B-b | `2342c10` | docs(recovery): qualify W1-R13B cross-subsystem regressions |
| R13C | this report commit | docs(recovery): consolidate W1-R13 qualification and closure |

## 2. Increment outcomes

### R13A — Architectural integrity & compatibility audit (AUDIT ONLY)
Full responsibility→owner matrix (21 responsibilities, single authority per
responsibility, no competing state machine), dependency graph (67 files / 135
edges, 63 type-only / 72 runtime, **0 runtime cycles**), and public-surface
compatibility check (index/types/config/data-loading **byte-identical** to the
historical baseline `bf17387`; `observedAttributes` and 27 public methods
identical). Enhanced `enhanced/*` modules are internal-only (no export drift).
Findings: no P0/P1; F1 (P2 delegation bloat), F2 (P2 façade coupling, advisory),
F3 (P3 SSR entry API-075), F4 (P3 inherited tsc). No source change.

### R13B — Cross-subsystem regression & lifecycle qualification (TESTS + EVIDENCE)
Added `packages/core/tests/w1-r13b-cross-subsystem.spec.ts` — a 22-test
public-surface interaction matrix (X01–X18 + concurrency/lifecycle/resource-bound
cases), including **B3-M1** (a completion carrying a correct requestId but a stale
queryGeneration is rejected) that closes a mutation-surfaced test gap. Real-browser
qualification (chromium/firefox; WebKit not installed) reproduced only the
documented pre-existing failures plus a proven load-sensitive tooltip/hover flake
(19/19 serially). Performance characterization showed **no material regression**
vs the parent build; retention probe (50 cycles) showed **no accumulation**;
mutation qualification **5/5 killed**. No production source change.

### R13C — Closure (CLASSIFY / REMEDIATE / REQUALIFY)
C1 classified all findings: **no P0, no P1**; P2 advisory; P3 pre-existing or
already-closed. C2 bounded remediation = **justified no-op** — no reproducible
in-scope product defect exists; the pre-existing E2E failures are baseline
test/fixture expectation mismatches (re-confirmed serially on the R13C build),
outside recovery scope. C3 stop conditions not triggered. C4 requalification is
**identical to the parent baseline on every gate green at parent**. C5 assessment:
**READY** (recommendation only). No source change.

## 3. Findings classification summary (C1)

| ID | Sev | Disposition |
|----|-----|-------------|
| R13A-F1 | P2 | Advisory (delegation bloat) — not remediated |
| R13A-F2 | P2 | Advisory (façade coupling) — not remediated |
| R13A-F3 | P3 | Pre-existing/documented (SSR API-075) |
| R13A-F4 | P3 | Inherited (root/core tsc) — ids unchanged |
| R13B-F1 | P3 | Load-sensitive E2E flake — passes serially |
| R13B-F2 | P3 | Mutation test gap — closed by B3-M1 |

## 4. Deterministic gate matrix (R13C requalification = parent baseline)

| Gate | Parent baseline | R13C |
|------|-----------------|------|
| unit | 1499 passed / 1 skipped | 1499 / 1 |
| data-loading | 48 | 48 |
| contracts | 73 / 6 skipped | 73 / 6 |
| SSR import-safety | 10 (green) | green |
| lint | 0 errors / 6 warnings | 0 / 6 |
| root tsc | 31 (inherited ids) | 31 |
| core tsc | 53 (inherited ids) | 53 |
| build (6 pkgs) | clean | clean |
| public surface vs `bf17387` | IDENTICAL | IDENTICAL |

## 5. Regression / mutation / performance / lifecycle

- **Cross-subsystem matrix:** 22/22 pass (public surface only).
- **Browser:** chromium 138/3/5, firefox 136/5/5 — failures are the recorded
  pre-existing set; tooltip 19/19 serially (**not a regression**). WebKit not run.
- **Mutation:** 5/5 killed (generation invalidation, requestId acceptance,
  interactive-event cleanup, connection scroll-listener cleanup, busy min-display).
- **Performance (chromium p50):** open 7.3 / 5.4 / 8.0 ms at 100 / 1k / 10k; no
  material regression vs parent (within run variance).
- **Lifecycle/retention:** 50 cycles → body children 0, persistent host nodes 0, no
  accumulation.

## 6. Closure assessment (C5): **READY** (recommendation only)

All R13 gates green; no P0/P1; no new failure/diagnostic/public drift across
recovery. Residual items carried forward are pre-existing and out of recovery
scope: WebKit not installed; pre-existing E2E failures; inherited tsc; SSR API-075;
P2 architecture debt. See `w1-r13c/evidence/C5-closure-assessment.md`.

**This document does not authorize W1-R14, integration, merge, tag, or publish.**

## 7. Explicit non-authorizations

- W1-R14 — **NOT** authorized.
- Integration (merge/rebase to mainline) — **NOT** authorized.
- No push, tag, publish, or version bump was performed. Core remains 1.23.3.

## Archive

| Field | Value |
|-------|-------|
| Local archive worktree | `/tmp/smilodon-w1r13c` |
| Archive HEAD (pre-report) | `2342c10` (R13B) + R13C evidence in this commit |
| Physical archive | `/tmp/smilodon-w1-r13-review-bundle.tar.gz` |
| Manifest | `docs/architecture/recovery/w1-r13-review-bundle.sha256` |
| Chain | `96ce472 → 2a61a72 → 86f6d7f → 2342c10 → <report commit>` |
| Verification | `sha256sum -c` over manifest entries |
| Preserved prior archives | `w1-r11`, `w1-r12` bundles left intact |

Bundle content: all `docs/architecture/recovery/w1-r*/` evidence directories and
consolidated reports (R1–R13). Excluded: `node_modules`, symlinks, RN generated
bundles, `test-results/`, transient harness outputs, and the bundle/manifest files
themselves (to avoid self-reference).
