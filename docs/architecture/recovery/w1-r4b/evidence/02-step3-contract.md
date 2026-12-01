# W1-R4B Step 3 — Behavioral contract (baseline f759e1c)

Observable signals: host [data-open], dropdown style.display, dropdown
[data-motion], dropdown [inert], dropdown [aria-hidden], combobox/listbox/option
ARIA, focus (shadowRoot.activeElement), emitted open/close detail + onOpen/onClose,
announcements. Semantic close = data-open removed + ARIA closed + events fired
immediately; visual exit = display:none deferred until animation settles.

| # | Scenario | Synchronous result | Visual settlement |
|---|----------|--------------------|-------------------|
| 1 | Programmatic open() | data-open=true, engine open, ARIA expanded=true, display=block, inert/aria-hidden removed, open:{} then onOpen | immediate |
| 2 | Programmatic close() | data-open removed, ARIA expanded=false, close:{} then onClose, inert+aria-hidden set | display:none after exit anim |
| 3 | Keyboard open (ArrowDown closed) | as (1) | immediate |
| 4 | Keyboard close (Escape/Tab) | as (2) | deferred |
| 5 | Pointer open | as (1); clears active identity | immediate |
| 6 | Outside-pointer dismissal | as (2) via _handleClose('outside-pointer') | deferred |
| 7 | Disabled component | open() -> DISABLED_CHANGED effect, no visual open | n/a |
| 8 | Repeated open()/close() | idempotent: engine bails, no duplicate events | stable |
| 9 | Reopen during exit | _cancelDropdownExit removes timer+listener+data-motion; inert/aria-hidden removed; display=block; stale finish is a no-op | new open wins |
| 10 | Disconnect while open | _handleClose('disconnect'): engine close, ARIA closed, begin exit immediate (display=none since !isConnected) | immediate |
| 11 | Disconnect while exit pending | cancelDropdownExit then begin immediate -> display:none | immediate |
| 12 | Reconnect + interaction | normal open/close resumes | normal |
| 13 | Multi-instance sibling auto-close | opening one closes others (each fires its own close:{} + onClose) | per-instance |
| 14 | Focus retention | focus stays on combobox input across open/move/close (no stray focus move on close) | n/a |
| 15 | ARIA sync | aria-expanded/controls/activedescendant/selected/disabled/multiselectable/busy correct | n/a |
| 16 | Reduced motion | exit duration = 0 -> immediate display:none | immediate |

INVARIANTS:
- inert + aria-hidden applied at LOGICAL close (not animation completion).
- data-motion='closing' adds pointer-events:none (CSS) -> no interaction during exit.
- stale finish guarded by (isOpen==false && data-motion=='closing').
- cleanup idempotent; no retained refs to disconnected instances.
- sibling auto-close order: engine OPEN_REQUEST for self happens AFTER closing siblings.
