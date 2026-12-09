# W1-R4A Step 3 — Behavioral Characterization Matrix (baseline @ 8b24e5e)

Legend: PD = preventDefault, SP = stopPropagation. "Tgt" = event target (input
unless noted). Baseline code reference: _handleKeydown lines 3588-3705.

| # | Scenario | Input / context | PD | SP | Operation / intent | Authoritative transition | Events / callbacks |
|---|----------|-----------------|----|----|--------------------|--------------------------|--------------------|
| 1a | ArrowDown closed | 'ArrowDown', tooltip hidden, enabled, closed | yes | no | open | OPEN_REQUEST -> POPUP_OPENED | open:{} then onOpen |
| 1b | ArrowDown open | 'ArrowDown', open | yes | no | move(+1) [+shift range, +toggle] | activeKey -> next selectable | (none public on active change) |
| 1c | ArrowUp closed | 'ArrowUp', closed | yes | no | open | OPEN_REQUEST | open:{}, onOpen |
| 1d | ArrowUp open | 'ArrowUp', open | yes | no | move(-1) | activeKey -> prev selectable | none |
| 2a | Home | 'Home', open | yes | no | boundary first (visual if selected-first else first selectable) [+shift range] | activeKey -> first | none |
| 2b | End | 'End', open | yes | no | boundary last | activeKey -> last | none |
| 2c | PageDown | 'PageDown', open | yes | no | move(+10) | activeKey +/-10 clamped | none |
| 2d | PageUp | 'PageUp', open | yes | no | move(-10) | activeKey clamped | none |
| 2e | Home/End/Page* closed | any of above, closed | YES(2a/2b/2c/2d) | no | none (no-op body; PD still applied) | none | none |
| 3a | Enter activated | 'Enter', open, active valid | yes | no | select active option | selection replacement (engine) | select, change + onSelect/onChange; close:{} + onClose if single |
| 3b | Enter closed | 'Enter', closed | yes | no | open | OPEN_REQUEST | open:{}, onOpen |
| 3c | Space activated | ' ', open, non-searchable | yes | no | select active option | selection replacement | select, change |
| 4  | Searchable Space | ' ', open, searchable, Tgt==input | NO | YES | native text insertion preserved; no activation | (browser inserts; input event) | none |
| 4b | Searchable Enter | 'Enter', open, searchable | yes | no | select active | selection replacement | select, change |
| 5a | Escape | 'Escape', popup open, tooltip hidden | yes | no | close | CLOSE_REQUEST -> POPUP_CLOSED | close:{} then onClose (detail {} — no reason) |
| 5b | Escape tooltip | 'Escape', tooltip VISIBLE (pre-guard, even if !enabled) | yes | YES | dismiss tooltip ONLY, popup stays open | (tooltip.hidden=true) | none |
| 5c | Tab | 'Tab', open | no | no | close (native focus traversal preserved) | CLOSE_REQUEST | close:{} then onClose |
| 5d | Tab closed | 'Tab', closed | no | no | no-op | none | none |
| 6a | Ctrl/Cmd+A multi non-search | 'a'/'A', ctrl||meta, !alt, multi, !searchable | yes | no | select-all | selection replacement | change + onChange (announce) |
| 6b | Ctrl+A single | genMatch but single | no | no | no-op | none | none |
| 6c | Ctrl+A searchable | multi but searchable | no | no | no-op | none | none |
| 6d | Ctrl+Alt+A | alt set | no | no | no-op | none | none |
| 7a | Type-ahead plain | printable len-1, no ctrl/alt/meta | no | no | set active by prefix (500ms buffer) | activeKey -> match | none |
| 7b | Type-ahead modified | len-1 WITH ctrl/alt/meta | no | no | no type-ahead (falls through no-op) | none | none |
| 8  | Shift range | Arrow/Home/End/Page* with shiftKey, multi | yes | no | move + extend range from anchor (clear unless toggle) | selection replacement | select, change |
| 9  | Selected-first order | placement==='selected-first' | (as key) | no | movement uses visual model (selected first) | activeKey via visual pos | none |
| 10 | Disabled options | nav over disabled | (as key) | no | disabled cannot become active; skipped | none for disabled | none |
| 11 | Pagination boundary | move(+1) at last selectable, open, ack+infinite | yes | no | request load-more, hold active | coordinator.loadMore | data-projection events |
| 12 | Active/ARIA | after move | (as key) | no | aria-activedescendant updates; focus stays on input | DOM ARIA write | none |
| 13 | Tooltip priority | Escape with tooltip | yes | yes | dismiss tooltip (first) | tooltip.hidden | none |
| 14a | Repeated keydown | repeat events | (as key) | no | same mapping each time (idempotent decisions) | each processed | per key |
| 14b | Disabled host | keydown when !enabled | no (except Escape+tooltip pre-guard) | no | no-op | none | none |

## Notes / invariants to preserve
- Home/End/PageDown/PageUp call preventDefault EVEN WHEN CLOSED (the switch arm
  always PDs). ArrowDown/Up PD then branch open vs move. This asymmetry is
  significant and must be preserved byte-for-byte.
- ' ' searchable+input: SP yes / PD no (native insertion). Only this branch SPs.
- Escape pre-guard runs BEFORE !enabled check: Escape dismisses tooltip even when
  the select is disabled.
- Escape popup close and Tab close emit identical close detail {} (P1.3-D01).
- type-ahead buffer + 500ms timer are component-owned (not pure).
- No semantic selection decision is in _handleKeydown; it only delegates.
