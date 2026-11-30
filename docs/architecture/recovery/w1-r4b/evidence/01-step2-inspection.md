# W1-R4B Step 2 — Implementation inspection & responsibility trace (baseline f759e1c)

## Methods and classification

_handleOpen (2888): component orchestration.
  Order: enabled guard -> engine DISABLED_CHANGED (if disabled) -> sibling auto-close
  loop (_instances.forEach other._handleClose()) -> engine OPEN_REQUEST -> bail if no
  POPUP_OPENED -> _runEngineEffects -> _cancelDropdownExit() -> remove inert/aria-hidden
  -> _markOpenStart -> config snapshots -> data-open -> lift ancestors -> display=block ->
  arrow -> pointer: clear active -> render -> placement -> setInitialActive -> emit open ->
  onOpen -> announce -> schedule scroll.
  Contains BOTH engine-decision coordination AND browser presentation writes.

_handleClose (2942): component orchestration.
  Order: capture viewport anchor -> engine CLOSE_REQUEST -> bail if no POPUP_CLOSED ->
  cancelOpenSelectedScroll -> clear selectionAtOpen -> remove data-open -> restore ancestors
  -> placement attr -> arrow -> _runEngineEffects (engine+ARIA close immediately) ->
  _beginDropdownExit(immediate if disconnect||!isConnected) -> emit close -> onClose -> announce.

_beginDropdownExit (3246): BROWSER PRESENTATION. inert+aria-hidden at logical close;
  display:none if immediate/already hidden; else data-motion=closing + animationend
  listener + bounded setTimeout(duration+34). Owns _dropdownExitTimer + animation listener.

_cancelDropdownExit (3231): clears _dropdownExitTimer, removes animationend listener,
  removes data-motion. Idempotent.

_finishDropdownExit (3240): guarded by isOpen==false && data-motion==='closing';
  cancels resources; display:none. STALE-SAFE: if a newer open set data-motion removed /
  isOpen true, this returns without hiding.

_getDropdownExitDurationMs (3267): reduced-motion -> 0; else computed animation duration;
  capped 10s.

_onDropdownExitAnimationEnd (457): if target!=dropdown || isOpen || data-motion!='closing'
  return; multi-timeline guard; finish.

_syncPopupAria (2455): thin -> _syncComboboxAccessibility.
_syncComboboxAccessibility (2460): deriveAccessibilityState -> SYNC_COMBOBOX_ARIA -> apply.
_syncListboxAccessibility (2823): derive + busy compat -> SYNC_LISTBOX_ARIA -> apply.
_syncRenderedOptionAccessibility (2847): derive + optionKeys -> SYNC_OPTION_ARIA -> apply.
_applyFocusIntent (2869): deriveAccessibilityState + focusIntents -> FOCUS_INTENT -> apply
  with applyFocus:true; targets input/clearButton/getActiveOption.
_runEngineEffects (2444): DefaultSelectEffectRunner.run with focusTrigger/syncAria callbacks.

## Responsibility assignment
- Popup open/closed authority: engine (POPUP_OPENED/POPUP_CLOSED effects). UNCHANGED.
- Accessibility semantics: deriveAccessibilityState (engine). UNCHANGED.
- ARIA DOM application: applyAccessibilityEffects (already consolidated & reused). STRENGTHEN ONLY.
- Focus DOM execution: applyAccessibilityEffects(applyFocus). Already a single boundary.
- Popup DOM presentation + exit lifecycle: currently inline in component. BEST extraction target.

## Decision
Extract ONE narrow subsystem: popup-presentation (DOM interactivity attrs, display,
exit animation/timer resources, cancellation, stale-safe finish, cleanup, reduced motion).
Accessibility/focus already funnel through applyAccessibilityEffects and DefaultSelectEffectRunner:
reuse, do not fork. No new state authority. No generic manager.
