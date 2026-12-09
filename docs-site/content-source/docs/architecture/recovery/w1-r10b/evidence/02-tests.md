# W1-R10B — Tests

## New spec: packages/core/tests/w1-r10b-selected-presentation.spec.ts (19 tests)

Pure planning:
1. planChipRender — mounts new keys in desired order
2. planChipRender — reports removed keys to exit + detects order change
3. planChipRender — no-op when order matches
4. planChipRender — empty desired set (all exit)
5. deriveMultiSelectPlaceholder — placeholder only when empty
6. deriveMultiSelectPlaceholder — hidden when logical selection exists
7. deriveMultiSelectPlaceholder — default fallback + horizontal scroll reset

ChipPresenter unit:
8. mounts chips with label + remove button; invokes onLabelCreated
9. reorders active badges without remounting (identity preserved)
10. moves focus out before exit; marks inert; no-animation finishes immediately
11. tracks pending exit per chip; finishes independently; invokes onExitFinished
12. clear() cancels exit resources + detaches chip DOM

Component integration:
13. delegates chip realization to presenter (no _chipElements/_chipExitStates on component);
    _chipPresenter instanceof ChipPresenter; pendingExitCount === 0
14. chip remove button click flows through presenter remove wiring → selection updates
15. registers each chip label in the component label→key map via onLabelCreated effect
16. renders default remove-icon fallback (×) via setIconContent effect
17. relocates focus via active-badge query when the focused chip is removed
18. preserves chip node identity + canonical order through normalized projection
19. keeps placeholder hidden until the final chip exit completes

## Updated pre-existing spec: packages/core/tests/chip-animation-lifecycle.spec.ts

Two assertions that probed the removed private field `_chipExitStates.size` were
updated to the equivalent presentar-owned invariant:
`(select as any)._chipPresenter.pendingExitCount`. This preserves the exact tested
behaviour (no pending exit resources remain after disconnect / mode switch) while
reflecting the new owner of that state. No behavioural expectation changed.

## Full core unit suite

97 files / 1397 pass / 1 skip  (R10A: 96 / 1378 / 1)
Delta: +1 file, +19 tests, 0 new skips.
