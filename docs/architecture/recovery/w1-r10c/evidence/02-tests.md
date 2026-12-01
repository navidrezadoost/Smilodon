# W1-R10C — Tests

## New spec: packages/core/tests/w1-r10c-popup-geometry.spec.ts (12 tests)

Pure predicates — createsStackingContext:
1. treats a plain static auto element as not a stacking context
2. detects positioned z-indexed, opacity, transform, filter stacking contexts
3. detects fixed/sticky, backdrop-filter, perspective, isolation, contain, will-change
4. does not treat static auto z-index as a stacking context

Pure predicates — resolveDropdownPlacement:
5. honours explicit bottom/top modes without measuring
6. auto: bottom when enough room below, top when not
7. auto: clamps desired height by computed max-height

PopupGeometryCoordinator unit:
8. lifts stacking-context ancestors and restores their original inline styles
9. promotes a static stacking-context ancestor to relative and restores it to static
10. syncPlacement resolves and reflects data-placement on the dropdown

Component integration:
11. owns dropdown placement via the coordinator and reflects data-placement when open
    (also asserts _popupGeometry instanceof PopupGeometryCoordinator and that the
     removed component fields _resolvedDropdownPlacement / _liftedAncestors are gone)
12. lifts stacking ancestors while open and restores them on close

## Coverage notes

- Test 9 was added specifically to make the position-promotion branch
  (`position === 'static'` → `'relative'`) decisively observable in jsdom (an
  ancestor with an explicit inline `position:static` plus a transform-triggered
  stacking context is promoted on lift and restored to `static` on restore). This
  kills mutation M5 (see 03-regression.md), which survived the initial 11-test set.
- Placement resolution is exercised through mocks of `getBoundingClientRect` /
  `getComputedStyle` / `window.innerHeight` so all three modes are determined
  deterministically without live layout.

## Full core unit suite

98 files / 1409 pass / 1 skip  (R10B: 97 / 1397 / 1)
Delta: +1 file, +12 tests, 0 new skips.
