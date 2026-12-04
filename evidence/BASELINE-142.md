# Issue #142 — Baseline Reproduction (pre-fix)

**Branch:** `fix/142-horizontal-chip-removal-scroll` @ `df69467` (origin/main)
**Worktree:** `/tmp/smilodon-142`
**Engine:** Chromium (Playwright) — Firefox/WebKit deferred to fix-phase matrix.
**Probe:** `tests/e2e/scenarios/__issue142-baseline-probe.spec.ts` (temporary; deleted after archive).
**Protocol:** horizontal multi-select, `overflowX:'auto'`, `scrollToLatestChip:true`, `scrollToLatestChipBehavior:'smooth'`, width 220px, 8 chips, scroll fully to the inline-end, remove the last chip; sample `scrollLeft/scrollWidth/clientWidth/active/exiting/removedConnected` every animation frame for ~900ms.

## Release preconditions (Step 1)
- `npm view @smilodon/core@1.23.4` → **E404 (not published)**; `1.23.3` is the current published version.
- No in-flight 1.23.4 release: no `1.23.4` tags, no version bump in history.
- `origin/main` HEAD = `df694670b36e2fee82ad0baffdb9295f540a2061` (PR #161 merge) — confirmed.

## Results (all three cases: exactly ONE frame of scrollLeft motion = instant jump)

| Case | before.scrollLeft | final.scrollLeft | scrollWidth before→after | single-frame jump | frames w/ motion |
|---|---|---|---|---|---|
| LTR, no exit anim | +1634 | +1416 | 1840 → 1622 | **218 px in 1 frame** | 1 |
| RTL, no exit anim | −1256 | −1092 | 1408 → 1244 | **164 px in 1 frame** | 1 |
| LTR, `::part(chip-exiting)` 300ms (reporter) | +1634 | +1416 | 1840 → 1622 | **218 px in 1 frame** (@317ms) | 1 |

### Reporter scenario timeline (LTR, consumer 300ms exit animation)
```
  0ms sl=1634 sw=1840 active=8 exit=0 rm=true
 17ms sl=1634 sw=1840 active=7 exit=1 rm=true   <- exit begins, chip held in layout slot
317ms sl=1416 sw=1622 active=7 exit=0 rm=false  <- exit ends: slot freed, browser clamps 218px instantly
```

## Root cause (confirmed)
`ChipPresenter.beginExit()` keeps the exiting chip in its layout slot and defers
DOM removal to `finishExit()` (`selected-presentation.ts`), which runs **after** the
exit animation's `finished` promise (or fallback timer). `EnhancedSelect._updateInputDisplay()`
runs synchronously at removal and restores `scrollLeft` while the exiting slot still
exists, so no correction is scheduled. When `finishExit()` finally removes the node,
the scrollable width shrinks and the browser clamps `scrollLeft` to the new maximum
in a single frame → abrupt jump. No kernel correction / smooth scroll is applied on
this range-reduction path (the existing `_scheduleLatestChipScroll` only handles additions).

## Conclusion
Baseline reproduces #142 deterministically: a single-frame, abrupt clamp (218px LTR /
164px RTL) whenever the inline-end offset exceeds the post-removal maximum, in both
LTR and RTL, with or without a consumer chip-exit animation. Ready to proceed to Step 2
(config contract) and Step 3 (range-reduction correction) upon authorization.
