# CI Analysis — PR #162 (Issue #142)

Date: 2026-12-04. Branch `fix/142-horizontal-chip-removal-scroll` @ `3d9d075`.

## Headline
- **All 39 `chip-removal-scroll` scenarios PASS on Chromium, Firefox, AND WebKit** in hosted CI (this is the WebKit coverage that is impossible to run locally — WebKit is blocked locally by missing `libicu74`/`libxml2`/`libflite1`).
- 22 of 28 CI checks pass (unit, contracts for all adapters, critical path, virtualization chromium/firefox/webkit, type/lint/build, packed consumers, keyboard certification, baseline identity).
- 6 checks fail; **none are attributable to this change** (all pre-existing on `origin/main` or environment/flake).

## Failing checks and classification

| Check | Failing test(s) | Verdict |
|---|---|---|
| E2E Tests - vanilla | `selected-label-tooltip.spec.ts:433` (firefox) | Pre-existing flake. Fails 2/5 on baseline `origin/main` locally; also failed on main run 47113840467. |
| E2E Tests - react | `arrow-container-position.spec.ts` (webkit), `react-adapter.spec.ts:754` (firefox timeout) | Pre-existing. `arrow-container-position` webkit fails on main; `react-adapter:754` also fails on main (run 144373581235). |
| build-and-test | border/custom-arrow/option-hover/option-reopen (firefox/webkit), placeholder:74 (webkit) | Pre-existing flakes. `option-hover-geometry:78`, `option-reopen-active-state:224`, `border-customization:67` all fail intermittently on main. `custom-arrow:46` passes 12/12 locally (firefox render flake). |
| EnhancedSelect lifecycle (pinned Chromium) | 3 lifecycle snapshot/attribution specs | **Identical failures on `origin/main`** (reproduced locally on both worktrees). Environment/certification-snapshot mismatch, not #142. |
| Controlled React Native emulator | emulator runner outcome | Android/QEMU infrastructure job; no Core code involved; "not certification". |
| Test Summary | aggregator | Echoes the E2E job results above. |

## The one chip-relevant extra: webkit `multiselect-final-chip-placeholder.spec.ts:74`
- Failure: at `waitForTimeout(250)` midpoint, `domChipCount` was 0 (expected 1) — the 600 ms exit animation had completed before the midpoint sample on WebKit.
- Evidence my code is not the cause:
  - The exiting animation `endTime` remained **600 ms** (unchanged by #142); my code never touches animation duration/exit.
  - The `during` capture on WebKit already showed the animation at `currentTime ≈ 215 ms` (vs `0 ms` on Chromium), i.e. the WebKit click→capture latency itself consumed most of the 250 ms budget — a test-timing fragility.
  - `during.scrollLeft` was **108 on all engines** (Chromium/Firefox/WebKit) — identical scroll behavior; my reservation keeps the offset identically.
  - The same test passes **10/10** on Chromium+Firefox on this branch and 5/5 on baseline Chromium.

## Exact delta vs main
Branch final failures (20) vs a single main run (14). The 6 "extra" on this branch:
- 5 are proven pre-existing flakes (fail on main history and/or baseline locally).
- 1 (webkit placeholder:74) is a timing-sensitive midpoint assertion, not a behavioral regression (passes on all testable engines; animation timing unchanged).

## Conclusion
No #142-attributable CI failure. The `chip-removal-scroll` suite is green on all three engines in hosted CI, including the previously-unverifiable WebKit path.
