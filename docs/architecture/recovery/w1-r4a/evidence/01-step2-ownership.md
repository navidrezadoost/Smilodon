# W1-R4A Step 2 — Interaction Architecture Inspection & Ownership Classification

Source inspected @ 8b24e5e (enhanced-select.ts, 7709 lines):

_handleKeydown (3588) — the single keydown entrypoint; attaches at 2357 to _input.
  Structure:
   1. Escape-with-tooltip-visible pre-guard (preventDefault+stopPropagation+return).
   2. !enabled early-return.
   3. switch(e.key): ArrowDown/Up, Home, End, PageDown/PageUp, Enter/' ',
      Escape, Tab, 'a'/'A', default(type-ahead).

_moveActive (3706) — delta-based movement; selected-first visual model OR flat
  selectable-index model; load-more boundary at forward end; shift-range extension.
_moveToVisualBoundary (3782) — Home/End under selected-first; visual first/last.
_selectKeyboardRange (3798) — dispatches to visual or index range; delegates
  semantic range build to _selectVisualRange/_selectRange (engine replacement).
_handleTypeAhead (3976) — accumulates buffer + 500ms window timer; moves active 'search'.
_handleOpen (2887) / _handleClose (2941) — engine OPEN_REQUEST/CLOSE_REQUEST +
  popup/ARIA/event/scroll orchestration.
_applyFocusIntent (2868) — accessibility effect focus application.
_runEngineEffects (2443) — runs engine effect array (focus, aria writes, popup).

## Ownership classification

PURE KEYBOARD-INTENT INTERPRETATION (candidate for extraction):
  - Mapping (key, modifiers, popupOpen, enabled, searchable, selectionMode,
    target-is-input, tooltip-visible) -> a discrete interaction decision:
      * which high-level operation to run (open, move±delta, boundary, activate,
        close-escape, close-tab, select-all, type-ahead, dismiss-tooltip, native-space, noop)
      * whether preventDefault() is requested
      * whether stopPropagation() is requested
  - The decision is a deterministic function of explicit scalar inputs; it retains
    no KeyboardEvent, no DOM node, no component reference.

MUST REMAIN IN BROWSER EXECUTION LAYER (EnhancedSelect):
  - DOM focus calls (_applyFocusIntent -> element.focus())
  - DOM event cancellation (calling e.preventDefault / e.stopPropagation)
  - Public event emission (open/close/select/change) + callback ordering
  - Popup animations (_beginDropdownExit / entrance)
  - Accessibility DOM writes (_syncLegacyActiveAria, aria-expanded)
  - Rendering (_renderOptions, _updateInputDisplay)
  - Scroll scheduling (_scheduleOpenSelectedScroll, scrollIntoView)
  - Async data loading (_requestKeyboardLoadMore -> coordinator)
  - Resource disposal, timers (type-ahead window timer lives in component)
  - ALL semantic selection/navigation decisions: _moveActive, _selectKeyboardRange,
    _selectRange, _selectVisualRange, _selectAll, range anchor management. The
    engine (select-machine) + selection-policy remain the sole semantic authority.

CONCLUSION: Only the *dispatch decision* (which operation + suppression flags) is
pure. Movement/selection semantics, load-more, and all DOM effects stay in the
component. The extraction must not duplicate navigation algorithms or introduce a
second state machine — it maps inputs to a decision, then the component executes.

Duplicate-capability check: no existing engine module interprets raw keyboard
events. accessibility.ts computes ARIA/focus *effects* from engine state; it does
not read KeyboardEvent. select-machine consumes abstract events (FOCUS_GAINED,
OPEN_REQUEST, etc.), not key codes. No engine duplication occurs.
