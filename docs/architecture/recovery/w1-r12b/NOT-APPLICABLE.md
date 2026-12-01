# W1-R12B — Pointer-Interaction Execution Ownership (NOT APPLICABLE)

Status: **NOT APPLICABLE — no controller extraction; behavior characterized and guarded**
Parent: `933c633` (W1-R12A)
Branch: `codex/w1-r12b-pointer-interaction`
Core version: 1.23.3 (unchanged). Local only.

Per the W1-R12 directive: "A successful increment does NOT require adding
controllers — extending an existing owner or documenting NOT APPLICABLE is
valid. Do not manufacture an extraction."

## 1. What the pointer-interaction surface actually is

All pointer interaction lives inside `EnhancedSelect` as **listener bodies
subscribed by `InteractiveEventBinding`** (the W1-R9B DOM-subscription owner).
The listeners are registered in one `bindings.push(...)` block in
`_attachEventListeners` (targets and types):
- `inputContainer` `pointerdown` / `click`
- `inputContent` `pointermove` / `pointerup` / `pointerdown` (drag)
- `container` `click` (stopPropagation)
- `optionsContainer` `pointerdown` (blur-close suppression) / `click` (delegated option selection)
- `arrowContainer` `click`
- `clearControl` `pointerdown` / `click`
- document `pointerdown` (outside-click close)

These bodies only **interpret pointer input and dispatch engine/presentation
intents** (`_handleOpen('pointer')`, `_handleClose`, `_applyFocusIntent`,
`_selectOption`, `_loadMoreItems`). They do not own selection, active-key, or
popup authority — that remains in the engine / NavigationExecutor /
PopupPresentation / PopupGeometryCoordinator.

## 2. Why extraction is not warranted (directive non-negotiables)

The pointer handlers share a small **pointer-suppression state** with the
**non-pointer** paths:

| State | Refs | Also read/written by |
|-------|------|----------------------|
| `_multiScrollDrag` (22) | drag begin/update/end | `_inputContainer` **click** handler; keydown guard (line ~3785) |
| `_suppressNextOpenClick` (8) | trigger pointerdown | `_inputContainer` **click** handler |
| `_suppressBlurClose` (4) | options pointerdown | `input` **blur** handler (line ~2183) |

The directive explicitly classifies exactly these as **"spurious boundaries NOT
to extract": `_suppressBlurClose`, `_suppressNextOpenClick`, `_rangeAnchorKey`**,
and constrains a pointer-execution owner to: preserve `InteractiveEventBinding`
(subscription stays), not duplicate DOM subscriptions, not become a second
active-key authority, not mutate selection outside the engine, not reinterpret
keyboard intents, not own popup state, not add a second scroll scheduler, and
not create per-option listeners.

Given that:

1. The suppression state is **cross-consumed by blur/click/keyboard** — moving
   it into a pointer owner would force the blur/click/keyboard handlers to reach
   back into the pointer owner (a second authority), or split a single small
   boolean across two owners (a manufactured, leaky boundary). Both are
   prohibited.
2. The handlers are already faithfully separated by concern: subscription is
   `InteractiveEventBinding`; authority is the engine/presenters; the listener
   bodies are thin interpretation + dispatch. There is no *un-owned* pointer
   responsibility to relocate — only listener bodies that must stay adjacent to
   the DOM subscription they are registered with.
3. `_loadMoreItems` click delegates and `_selectOption` routes through the engine
   — extracting would either duplicate dispatch or merely forward calls
   (a no-op indirection the directive forbids).

Therefore **no pointer-execution owner is introduced**. The correct, non-
manufactured action is to characterize and guard the existing behavior.

## 3. Coverage of the enumerated pointer scenarios (B3)

Added `packages/core/tests/w1-r12b-pointer-interaction.spec.ts` — 15
characterization tests binding the pointer scenarios through the public DOM
pointer/click paths (no private-state poking except the two suppression flags
the behaviors are defined by). All 15 pass:

1. Trigger (button) pointerdown opens the popup
2. Arrow click toggles the popup
3. Clear-control pointerdown is recognized (no popup toggle)
4. Option click selects and closes in single mode
5. Disabled option click does not select
6. Outside pointerdown closes the popup
7. Inside (option) pointerdown does not close the popup
8. Options pointerdown sets blur-close suppression
9. Chip remove click removes the chip
10. Scrollbar pointer detection is inert outside a scrollable multi select
11. Horizontal multi pointerdown has a multi-scroll-drag state
12. Keyboard handling is independent of pointer state (Escape closes)
13. Arrow pointerdown is excluded from the trigger path
14. Uses delegated option click (no per-option listener)
15. Disconnect after pointer open is safe

These complement the existing coverage in `interaction.spec.ts`,
`latest-chip-scroll.spec.ts`, `chip-animation-lifecycle.spec.ts`,
`dropdown-open-scroll.spec.ts`, and the multi-select / RTL e2e scenarios.

## 4. Gate results

| Gate | Baseline (933c633) | R12B | Match |
|------|--------------------|------|-------|
| core unit | 100 / 1450 / 1 | **101 / 1465 / 1** | +1 file, +15 tests |
| data-loading | 48 | 48 | ✓ |
| SSR | 10 | 10 | ✓ |
| contracts | 73 / 6 | 73 / 6 | ✓ |
| root tsc / core tsc | 31 / 53 | 31 / 53 | identities identical |
| lint | 0 / 6 | 0 / 6 | ✓ |
| build (6 pkgs) | clean | clean | ✓ |

No source change (only test additions); runtime/perf is therefore identical to
R12A by construction — no new code path, no re-measurement required.

## 5. Conclusion

Pointer-interaction execution remains where it must: adjacent to its
`InteractiveEventBinding` subscription and the engine/presenter authorities
whose intents it dispatches. The shared suppression flags are the directive's
named spurious boundary. R12B is a documented NOT APPLICABLE with a new
15-test characterization guard.
