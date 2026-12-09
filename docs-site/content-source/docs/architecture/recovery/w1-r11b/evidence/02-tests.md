W1-R11B — test map

NEW: packages/core/tests/w1-r11b-navigation-execution.spec.ts (26 tests)

Layer 1 — NavigationExecutor dispatch unit (15 tests):
  - each of the 10 executable intents routes to exactly its mapped effect and returns true
  - payload passthrough (move delta, boundary 'first'/'last', type-ahead char) + modifiers verbatim
  - native-space / dismiss-tooltip / none are inert (no effects, returns false)

Layer 2 — end-to-end navigation through EnhancedSelect public surface (11 tests):
  B4 scenario                                        -> intent path exercised
  ArrowDown/ArrowUp on closed popup opens            -> open
  ArrowDown skips disabled, advances active          -> move (+1) / move (-1)
  PageDown / PageUp move by 10                       -> move (+/-10)
  Home / End jump to first / last selectable         -> boundary (single)
  Shift+End extends keyboard range to last (multi)   -> boundary (multi + shift, _selectKeyboardRange)
  Enter activates active option and selects          -> activate
  Escape closes popup                                -> close-escape
  Tab closes open popup                              -> close-tab
  type-ahead on searchable popup selects match       -> type-ahead
  Ctrl/Cmd+A selects all in multi mode               -> select-all
  Shift+ArrowDown extends keyboard range (multi)     -> move (multi + shift)
  empty dataset: arrows open but no active           -> open / move (no target)

Existing suites (unchanged) that exercise the same paths:
  w1-p1-3-t1-keyboard-navigation.spec.ts, w1-r4a-keyboard-intents.spec.ts,
  keyboard-page-boundary.spec.ts, selected-options-*.spec.ts, e2e vanilla-chromium.
