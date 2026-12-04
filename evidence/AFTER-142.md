# Issue #142 — After-fix measurements (post-implementation)

**Branch:** `fix/142-horizontal-chip-removal-scroll`
**Engine:** Chromium (Playwright). Firefox verified via full spec (26/26 pass); WebKit deferred to hosted CI (local WebKit blocked — missing system libs, no sudo).
**Config:** horizontal multi-select, `overflowX:'auto'`, `scrollToLatestChip:true`, width 220px, 8 chips, scroll fully to inline-end, remove chip(s); sequence recorded from every distinct `scroll` event.

Smoothness is proven from the sequence of distinct `scroll` offsets (each programmatic `scrollLeft` write fires a discrete `scroll` event). Baseline fired a SINGLE event (instant clamp); after the fix the same removal produces many intermediate offsets.

| Case | start | end | scrollWidth before→after | total move | distinct offsets | max single step |
|---|---|---|---|---|---|---|
| LTR, no exit anim | +1634 | +1416 | 1840 → 1622 | 218 px | **12** | **40 px** |
| RTL, no exit anim | −1256 | −1092 | 1408 → 1244 | 164 px | **11** | **44 px** |
| LTR, `::part(chip-exiting)` 300ms | +1634 | +1416 | 1840 → 1622 | 218 px | **11** | **34 px** |
| LTR, batch remove last-2 | +1634 | +1198 | 1840 → 1404 | 436 px | **13** | **97 px** |

Baseline (see BASELINE-142.md): the same removals produced **1 frame of motion** — 218 px (LTR) / 164 px (RTL) in a single frame. After the fix the largest single step is 34–97 px and the motion is distributed across 11–13 distinct offsets.

## Correctness checks
- Final offsets land on the true post-removal maximum (valid offset), e.g. LTR 1416 == 1622−206; RTL −1092 == −(1244−152).
- LTR, LTR-exit-anim, RTL produce the same final offset as baseline (no regression in final position — only the motion path is smoothed).
- Still-valid offsets are preserved with no motion (see `chip-removal-scroll.spec.ts` "preserves a still-valid offset").
- `'auto'` and `prefers-reduced-motion` clamp immediately (≤1 offset); no tween.
- Manual scroll (wheel) during the correction cancels the tween (state cleared).
