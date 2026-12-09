# W1-R11A — Tests & race/lifecycle characterization (A5)

## New spec: packages/core/tests/w1-r11a-open-selected-scroll.spec.ts (13 tests)

OpenSelectedScrollController unit:
1. runs the scroll once current; reduced-motion settles immediately (runScroll called once with onOpen)
2. does not run when disabled config is passed
3. cancel supersedes a pending operation (generation advances; never runs)
4. a newer schedule supersedes an older one (only the latest runs)
5. user wheel/pointer interaction cancels the pending operation
6. user scroll (scrollTop moved) cancels the pending operation
7. a close before execution invalidates the operation (isOpen guard)
8. a disconnect before execution invalidates the operation (isConnected guard)
9. a keyboard navigation after scheduling invalidates the operation (keyboardGeneration guard)
10. clears its bounded fallback timer on cancel (no timer retention)

Component integration:
11. owns the deferred operation via the controller (no legacy _openSelectedScrollGeneration / _openSelectedScrollCleanup fields)
12. cancels the operation on close and on disconnect
13. pointer opening followed immediately by close leaves no active operation

## Updated pre-existing spec: selected-options-open-scroll-policies.spec.ts

The "snapshots onOpen per opening and immediately cancels when automatic scrolling
is disabled" test probed the removed private field `_openSelectedScrollGeneration`.
It now reads `_openSelectedScroll.generation` — the identical invariant, new owner.
No behavioural expectation changed.

## A5 required-scenario coverage map

Parent behavior is characterized by the existing suites (all green) plus the new
controller spec. Scenario -> covering test(s):

1.  Open followed immediately by close            -> new #7, #13; dropdown-open-scroll.spec
2.  Open, close, reopen before deferred scroll    -> new #3/#4 (supersession); open-scroll-policies
3.  Keyboard navigation before scheduled scroll   -> new #9
4.  Pointer interaction during scroll animation    -> new #5
5.  Filter replacement while target pending        -> selected-options-render-plan / -projection
6.  Dataset replacement before materialization     -> selected-options-virtualization / setItems specs
7.  Render-cycle supersession                      -> w1-r5b-render-execution (RenderScheduler)
8.  Selected-value replacement during deferred     -> selected-options-open-scroll-policies (config re-snapshot)
9.  Disconnect during scroll animation             -> new #8, #12; lifecycle specs
10. Reconnect with obsolete callback pending       -> new #8 (isConnected guard) + R9 connection specs
11. Grouped and selected-first presentation        -> selected-options-grouped-projection / -visual-navigation
12. Guarded virtualization with distant target     -> w1-r5c-guarded-virtualization / selected-options-virtualization
13. Missing target                                 -> open-scroll-policies (targetKey null -> no-op)
14. Multiple independent component instances       -> multi-instance specs (full suite)
15. Reduced-motion behavior                        -> new #1; parent reduced-motion path preserved (behavior 'auto')

## Full core unit suite

99 files / 1422 pass / 1 skip  (parent: 98 / 1409 / 1)
Delta: +1 file, +13 tests, 0 new skips.

## Real-browser (Chromium)

Vanilla-chromium e2e: 92 pass / 5 skip / 0 fail (parent: same set, 0 fail).
Confirms open/close, selected-first, grouping, virtualization, tooltip, and
search behaviors are unchanged in a real browser.
