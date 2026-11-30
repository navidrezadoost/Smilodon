W1-R11B — Navigation executor ownership boundary

MODULE: packages/core/src/components/enhanced/navigation-executor.ts (101 lines)
  `NavigationExecutor` — stateless intent→effect router.
  - execute(intent: KeyboardIntent, modifiers): boolean
      routes each resolved intent to exactly one injected NavigationEffects callback.
      returns false (inert) for native-space / dismiss-tooltip / none.

OWNS:
  - dispatch of a resolved KeyboardIntent to the correct execution effect.

DOES NOT OWN (no second authority introduced):
  - intent resolution  -> R4A `resolveKeyboardIntent` (component still calls it first)
  - active/selected identity -> engine (`_moveActive`/`_setActive`/`_selectKeyboardRange`/`_selectAll`)
  - focus state machine -> component
  - accessibility representation -> component accessibility subsystem
  - scroll scheduling -> OpenSelectedScrollController + interaction scroll helpers
  - DOM or KeyboardEvent access -> none in the module

COMPONENT WIRING (enhanced-select.ts):
  - field `_navigationExecutor` constructed with effects:
      open        -> this._handleOpen()
      move        -> this._moveActive(delta, modifiers)
      boundary    -> this._handleBoundaryIntent(boundary, modifiers)   [restored verbatim]
      activate    -> this._handleActivateIntent(modifiers)             [restored verbatim]
      selectAll   -> this._selectAll()
      closeEscape -> this._handleClose('escape')
      closeTab    -> this._handleClose()
      typeAhead   -> this._handleTypeAhead(char)
  - `_handleKeydown`: dismiss-tooltip handled inline before delegation (not a
    navigation effect); all other intents delegated to `_navigationExecutor.execute`.
  - boundary/activate bodies that were previously inline in the keydown switch are
    preserved verbatim as `_handleBoundaryIntent` / `_handleActivateIntent`
    (break->return, closure vars -> destructured opts). No navigation semantics change.
