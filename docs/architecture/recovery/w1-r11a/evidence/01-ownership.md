# W1-R11A — Ownership (open-selected scroll orchestration)

## Extracted ownership

New module: `packages/core/src/components/enhanced/open-selected-scroll.ts` (233 lines)

Owns exactly:
1. **Open-session scroll operation identity** — a single monotonic
   `generationId`; every `cancel()`/`schedule()` advances it. The `schedule()`
   call supersedes any live operation first (restores-then-lifts analogue).
2. **Deferred scroll execution** — the operation runs only after the dropdown's
   entrance geometry settles (animation `finish`/`cancel` listeners, or a bounded
   fallback timer when `Element.getAnimations()` is unavailable), then a single
   deferred animation frame executes `runScroll(onOpen)` (reveal / align / preserve).
3. **Scroll-specific scheduling** — animation frames (`requestAnimationFrame`) and
   the bounded fallback `setTimeout`, registered into the host lifecycle-timer set
   via injected `registerTimer`/`unregisterTimer`.
4. **Scroll animation lifetime** — push/await dropdown entrance animations, remove
   their finish/cancel listeners on cleanup.
5. **Scroll-specific cancellation** — user wheel/touchstart/pointerdown and
   genuine user scroll (`|scrollTop - initial| > 1`) cancel the operation; `cancel()`
   and disconnect invalidate it.
6. **Pending materialization coordination** — the decision to materialize runs
   through the injected `runScroll`, which calls `_scrollToSelected` (which in turn
   materializes a guarded virtual key when needed).
7. **Scroll operation cleanup** — remove listeners, cancel frames, clear the timer,
   clear the cleanup slot.

## NOT owned (mandatory authorities preserved)

- **Logical popup state** — engine (`POPUP_OPEN_REQUEST`/`CLOSE`); the controller
  reads an injected `isOpen` predicate.
- **Selected / active identity** — engine + registry; the controller never resolves
  or mutates identity; target resolution stays in `resolveSelectedTargetKey`
  (utils) invoked by `_scrollToSelected`.
- **Item registry** — untouched.
- **Render-cycle identity** — `RenderScheduler`; the controller is scheduled by the
  component *after* options render.
- **Virtualization window state** — `GuardedVirtualizationController`; the controller
  never reads/mutates the window directly.
- **Popup geometry** — `PopupGeometryCoordinator`; not touched.
- **Component connection identity** — the controller reads an injected `isConnected`
  predicate; it does not create or advance any connection signal.

## Reused cancellation signals (no competing authority)

- Reads the component's **existing** `_keyboardActiveChangeGeneration` as a
  predicate (`keyboardGeneration()`): a keyboard navigation that occurred after the
  open still supersedes the scheduled scroll. The controller does **not** own or
  advance that generation.
- Reads the component's **existing** live `_config.scrollToSelected.enabled` via
  `scrollEnabled()` as an additional guard (a config change to disabled cancels).
- Registers its timer in the host's **existing** `_lifecycleTimers` set (R9
  disconnect cleanup) so no scroll timer survives disconnect.

## Component changes (enhanced-select.ts, 5944 → 5843 lines; +40 / −141)

Removed fields:
- `_openSelectedScrollGeneration`
- `_openSelectedScrollCleanup`

Removed method bodies (moved into `OpenSelectedScrollController`):
- `_scheduleOpenSelectedScroll` (≈145 lines of scheduling/race/cleanup logic)
- `_cancelOpenSelectedScroll` (now a one-line delegator)

Added:
- `_openSelectedScroll` (`OpenSelectedScrollController`) field constructed in the
  field initializer with explicit deps.
- `_runOpenSelectedScroll(onOpen)` — the injected `runScroll` effect: routes to
  `_restorePreservedOptionsViewport` (preserve) or `_scrollToSelected` (reveal/align).

Kept verbatim (execution / identity / geometry authority):
- `_scrollToSelected`, `_scrollOptionWithinOptionsContainer`,
  `_captureOptionsViewportAnchor`, `_restorePreservedOptionsViewport`,
  `_getDropdownEntranceFallbackDurationMs`, `_materializeGuardedVirtualKey`.

## Injected deps (OpenSelectedScrollDeps)

optionsContainer, dropdown, isOpen, isConnected, scrollEnabled,
keyboardGeneration, entranceFallbackDurationMs, runScroll, registerTimer,
unregisterTimer.

## Test observability seam

The controller exposes read-only `generation` and `active` (both diagnostics). The
pre-existing `selected-options-open-scroll-policies.spec.ts` probed the removed
`_openSelectedScrollGeneration`; it now reads `_openSelectedScroll.generation`
(identical invariant, new owner).
