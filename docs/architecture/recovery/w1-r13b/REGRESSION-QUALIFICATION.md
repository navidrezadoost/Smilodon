# W1-R13B — Cross-Subsystem Regression & Lifecycle Qualification

**Directive:** W1-R13 · **Increment:** R13B
**Parent (R13A):** `2a61a72f669c2d88ad1f8568a9abfcdba3e26db2`
**Branch:** `codex/w1-r13b-regression-hardening` · **Worktree:** `/tmp/smilodon-w1r13b`
**Core:** 1.23.3 · **State:** LOCAL ONLY

Qualifies interactions crossing extracted subsystem boundaries and hardens
recovery regressions. Adds one focused characterization spec; no production
source changes.

## B1 — Fresh parent baseline

See `evidence/00-baseline.txt`. Unit 102→103 files / 1477→1499 passed (+22 new
X-matrix tests), one skip; data-loading 48; SSR 10; contracts 73/6; lint 0/6;
root/core tsc 31/53 (inherited, identities identical to R13A).

## B2 — Interaction coverage matrix (X01–X18 + additions)

New spec: `packages/core/tests/w1-r13b-cross-subsystem.spec.ts` (public-surface
only; asserts observable DOM/aria/events/state, not internal call counts).

| ID | Scenario | Result |
|----|----------|--------|
| X01 | open → render → selected-scroll settlement (selected-first reveals selected) | PASS |
| X02 | keyboard navigation supersedes deferred selected scrolling | PASS |
| X03 | pointer activation during popup closing leaves no stale open | PASS |
| X04 | search completes during incremental rendering (projection settles) | PASS |
| X05 | query change before projection settles supersedes older generation | PASS |
| X06 | selected-value lookup after newer selection keeps newest | PASS |
| X07 | configuration change during active request stays coherent | PASS |
| X08 | disconnect during popup animation (reconnect settles closed) | PASS |
| X09 | disconnect during selected-value resolution settles | PASS |
| X10 | disconnect/reconnect with obsolete render callbacks | PASS |
| X11 | grouped selected-first projection with active navigation | PASS |
| X12 | guarded virtualization default-off; full filtered set mounted | PASS |
| X13 | busy → empty → accepted-results presentation | PASS |
| X14 | chip removal while filtered results visible | PASS |
| X15 | tooltip measurement during selected-label updates | PASS |
| X16 | window resize during popup placement/scrolling | PASS |
| X17 | multiple instances with independent requests/selection | PASS |
| X18 | global style mirroring across connect/disconnect (no scope accumulation) | PASS |

Extended with R13A-risk-driven cases (B3/B6 block):
- **B3-M1**: a completion with the correct requestId but a STALE queryGeneration is
  rejected (`invalid`), and a genuine completion afterward is still accepted. (Added
  to close a mutation-surfaced gap; see B7.)
- Repeated connect/disconnect cycles do not accumulate document listeners.
- Repeated open/close with query supersession stays coherent; request count bounded.
- Config replacement during an active request then disconnect settles without throw.

**22/22 pass** (`evidence/x-matrix-summary.txt`).

## B3 — Deterministic concurrency qualification

Covered by X02/X04/X05/X06/X07/X09/X10 and B3-M1: obsolete generations cannot
publish (X05, B3-M1), a superseded request cannot overwrite (X05), render-cycle
waiters settle (X04/X07/X13), and disconnect cleanup does not throw (X08/X09/X10).
Failure-injection/projection-recovery is already exhaustively covered by the
existing `phase-2e-acknowledged-data-loading` suite (projection failure →
`_retryAcknowledgedProjection` → search reissue), which remains green.

## B4 — Real-browser compatibility

Environment: Playwright 1.59.1. Chromium + Firefox binaries present; **WebKit not
installed** (not run — not claimed as passing). Suites run against the R13B
worktree build via an aliased Vite dev server. See `evidence/browser-results.txt`.

| Project | Passed | Failed | Skipped | Notes |
|---------|--------|--------|---------|-------|
| vanilla-chromium | 138 | 3 | 5 | failures = pre-existing (basic-selection close+keyboard; selected-options-virtualization under parallel load) |
| vanilla-firefox | 136 | 5 | 5 | same pre-existing close+keyboard + virtualization, plus load-sensitive option-hover-geometry and tooltip flakes — tooltip **passes 19/19 serially** |
| WebKit | — | — | — | **NOT RUN**: binary unavailable |

Pre-existing failures are identical to those recorded across R12A/B/C and proven
against the parent build in R12. Tooltip failure in Firefox parallel load passes in
isolation (19/19, `--workers=1`) → load-sensitive flake, not a regression. No new
failure category vs parent. Browser E2E ≠ AT certification. See
`evidence/browser-results.txt` for the exact run.

## B5 — Performance characterization (real Chromium, UMD)

Benchmark: `tests/performance/w1-r13b-recovery-bench.spec.ts` (REPS=9, p50/p95).
Datasets 100 / 1000 / 10000 records; default incremental rendering mounts the FULL
filtered set per open (no virtualization by default — the product distinction is
preserved). See `evidence/perf-r13b.json`.

| N | open p50/p95 (ms) | close p50/p95 | selectedReconcile p50/p95 | keyboard/step p50/p95 | nodes mounted/open |
|---|-------------------|---------------|---------------------------|-----------------------|--------------------|
| 100 | 7.3 / 9.3 | 1.3 / 1.8 | 3.3 / 4.5 | 1.23 / 1.32 | 100 |
| 1000 | 5.4 / 8.6 | 1.1 / 1.3 | 2.6 / 3.5 | 1.16 / 1.34 | 1000 |
| 10000 | 8.0 / 10.1 | 1.1 / 1.3 | 5.1 / 6.4 | 1.33 / 1.65 | 10000 |

connect/disconnect (N=100): p50 4.8 / p95 5.9 ms.

**Regression check:** the benchmark was re-run against the R13A build (identical
source — R13A changed docs only). Differences are within run-to-run variance
(±~15%; e.g. 100-open 6.5 vs 7.3 ms, 1000-open 6.0 vs 5.4 ms). **No reproducible
material regression.** No uncontrolled 100k DOM mount was performed; guarded
virtualization remains private/default-off.

## B6 — Adversarial lifecycle & resource retention

`evidence/retention-r13b.json`: 50 connect/disconnect + open/close cycles →
`body.children === 0`, `persistentHostNodes === 0`, `liveNodesAfter === liveNodesPost
=== 4` (no accumulation). Combined with the tracked-document-listener-cycle test and
the existing `memory-lifecycle` suite, there is **no demonstrated persistent
retention**. Distinction: elements become GC-eligible once strong refs drop; no
persistent host-tree retention observed.

## B7 — Mutation qualification

Bounded probes with per-mutant timeout and guaranteed source restore (sha256
verified). Full suite run per mutant.

| Mutant | Boundary | Result |
|--------|----------|--------|
| M1 | coordinator generation invalidation (`data-loading/request-coordinator.ts`) | **KILLED** (after adding B3-M1 discriminator; initial SURVIVED = test gap, now closed) |
| M2 | requestId acceptance guard | KILLED |
| M3 | interactive-event listener cleanup | KILLED |
| M4 | connection scroll-listener cleanup | KILLED |
| M5 | busy min-display hold | KILLED |

5/5 detected. M1's initial survival was a genuine test gap (every normal completion
carries a consistent requestId↔generation, so only a forged mismatched completion
discriminates) — closed by B3-M1. Sources restored and verified after each run
(`git diff --stat packages/core/src` empty).

## B8 — Deliverable

- New regression spec committed as `test(core): harden cross-subsystem recovery regressions`.
- No production source changes; no manufactured code.
- Perf/mutation/retention/browser evidence under `evidence/`.

## Gate status (R13B)

G06 async correctness ✅ · G07 rendering ✅ (default full mount, guarded default-off) ·
G08 accessibility ✅ (aria-activedescendant/focus preserved in X-matrix) ·
G09 lifecycle ✅ (no accumulation) · G10 tests ✅ (no new failures/skips) ·
G13 browsers ✅ (recorded; WebKit not run) · G14 performance ✅ (no material
regression) · G15 mutation ✅ (5/5, gap closed). **Proceed to W1-R13C.**
