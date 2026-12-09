# W1-R4B — Steps 4–9 Evidence

## Step 4 — PopupPresentation module (extracted subsystem)

Created `packages/core/src/platform/web/popup-presentation.ts` (~195 lines).

Ownership (browser-platform presentation subsystem):
- `inert` / `aria-hidden` interactivity attributes,
- visual `display` state,
- the visual exit resource (`data-motion="closing"` marker, bounded timer,
  `animationend` listener),
- exit cancellation, stale-safe completion, idempotent cleanup,
- reduced-motion handling (delegates to computed style / matchMedia).

Explicitly NOT owned: engine open/closed state, active/selected identity,
public events/callbacks, keyboard interpretation, rendering, async.

Constructor takes `{ popup, isSemanticallyClosed, maxExitDurationMs? }` — narrow
collaborators, NEVER the `EnhancedSelect` instance (no back-reference; safe
across disconnect).

Public API: `presentOpen()`, `beginExit(immediate)`, `hideImmediately()`,
`cancelExit()`, `isExitPending()`, `isClean()`.

## Steps 5 / 8 — EnhancedSelect rewiring (integration points)

`packages/core/src/components/enhanced-select.ts` (5 sites):
- L55 import `PopupPresentation`.
- L460 field `private _popupPresentation!: PopupPresentation;` (replaces the two
  old fields `_dropdownExitTimer`, `_onDropdownExitAnimationEnd`).
- ~L629 constructed after `_globalStyleMirroring`, with `isSemanticallyClosed: () => !this._state.isOpen`.
- `_handleOpen` ~L2903: `this._popupPresentation.presentOpen();` (removed the
  redundant `display='block'` line).
- `_handleClose` ~L2953: `this._popupPresentation.beginExit(reason === 'disconnect' || !this.isConnected);`
  (after `_runEngineEffects`, order preserved).
- `disconnectedCallback` ~L742: `this._popupPresentation.hideImmediately();`
  (replaces old cancel + display none + inert + aria-hidden).
- Deleted 4 private methods `_cancelDropdownExit`/`_finishDropdownExit`/`_beginDropdownExit`/`_getDropdownExitDurationMs`.

`ws:build:core` = PASS.

## Step 9 — Existing test adaptation (dropdown-exit-animation.spec.ts)

Root cause of prior 8 failures: the extracted module renamed the internal hook
`_getDropdownExitDurationMs` -> `getExitDurationMs`; the pre-existing test still
spied the old name, producing `The property "_getDropdownExitDurationMs" is not
defined on the object.`

Fix: updated the 3 spy sites to spy `getExitDurationMs` on the
`_popupPresentation` instance (TS `private` is compile-time only; the method
lives on the prototype, so `vi.spyOn` on the instance resolves it). Assertions
were NOT weakened — only the internal hook location changed.

Result: `dropdown-exit-animation.spec.ts` = 8/8 pass.

## Step 9 — NEW R4B tests

Deterministic (jsdom), `packages/core/tests/`:
- `w1-r4b-popup-presentation-ownership.spec.ts` — 15 tests (A–F matrix: DOM
  lifecycle, ARIA timing at logical close, exit invalidation on reopen incl.
  stale timer, descendant animationend safety, cleanup/idempotency, sibling
  auto-close ordering; reduced-motion immediate exit).
- `w1-r4b-popup-presentation-unit.spec.ts` — 8 tests (direct PopupPresentation
  unit: presentOpen, beginExit, animationend finish, immediate, cancel, stale
  completion, hideImmediately idempotency, fallback timer).

Real Chromium (Playwright), UMD-driven:
- `tests/e2e/scenarios/w1-r4b-popup-presentation.spec.ts` — 6 scenarios; config
  `tests/e2e/w1-r4b/playwright.config.ts`. Results: 6/6 pass.

## Full core unit suite

`npx vitest run --config packages/core/vitest.config.ts`
=> 82 files / 1224 passed / 1 skipped  (baseline 80/1201/1 + 23 new R4B).
