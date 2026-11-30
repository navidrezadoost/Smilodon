# W1-R9B — Step A2: Instance-Scoped Resource & Listener Ownership Inventory

Parent `3888abf` (W1-R9A). `enhanced-select.ts` = 6354 lines
sha256 `9c8a5a9d11b903afef8b59969f9cd381354b5e536bed5ced4ed1645749e47add`.

## Taxonomy of instance-scoped resources

| Resource | Acquired | Scope | Released (where) | Notes |
|----------|----------|-------|------------------|-------|
| Shadow-root pointerover/out/focusin/out/keydown | constructor `_attachEventListeners` (2129-2138) | **element lifetime** (persistent) | never (dies with element) | anonymous handlers on `_shadow`; no field |
| `_optionsContainer` pointerdown / click (delegated) | constructor (2366, 2398) | element lifetime | never | anonymous |
| `_inputContainer` pointerdown / click | constructor (2174, 2237) | element lifetime | never | anonymous |
| `_inputContent` pointermove/up/cancel/wheel | constructor (2269-2289) | element lifetime | never | anonymous |
| `_input` focus/blur/input/keydown | constructor (2300-2401) | element lifetime | never | anonymous |
| `_container` click (stopPropagation) | constructor (2295) | element lifetime | never | anonymous |
| `_clearControl` pointerdown/click | constructor (2159-2168) | element lifetime | never | anonymous |
| `_arrowContainer` click = `_boundArrowClick` | constructor (2155) | element lifetime | `disconnectedCallback` (876) | stored handler; **removed on disconnect, only re-added at construction** |
| `_createInput` internal focus (readOnly toggle) | `_createInput` (1750) | element lifetime | never | on owned input |
| `_createArrowContainer` slotchange | `_createArrowContainer` (1995) | element lifetime | never | on owned slot |
| `_intersectionObserver` (infinite scroll) | `_initializeObservers` (2424) | **reconstructable** | disconnect (867); rebuilt on request-coordinator change (783, 5326) | guarded by `_intersectionObserver !== observer` |
| `_resizeObserver` | guarded virtualizer | reconstructable | disconnect (867) | |
| `_arrowPositionAncestorObserver` | `_observeArrowPositionAncestors` (2034) | **connection-ish** | disconnect (828) | parents' class/style |
| `_selectedLabelTooltipResizeObserver` | `_observeSelectedLabelTooltipTargets` (2814) | **connection-ish** | disconnect (848) + self-managed | observes input + chip labels |
| `_busyBucketContentObserver` | busy bucket sync (5911) | reconstructable | disconnect (5804) | |
| `_selectedLabelTooltipMeasureFrame` (rAF) | `_scheduleSelectedLabelTooltipMeasure` | per-invocation | disconnect (851) | |
| `_latestChipScrollFrame` (rAF) | `_scheduleLatestChipScroll` | per-invocation | `_cancelLatestChipScroll` (4497) | |
| `_lifecycleTimers` / `_lifecycleRafs` sets | `_setLifecycleTimeout` / `_requestLifecycleFrame` | per-invocation | `_clearLifecycleTasks` on disconnect (848) | already centralized |
| `_busyTimeout` / `_searchTimeout` / `_typeTimeout` | scattered | per-invocation | disconnect (869-871) | bare number fields |
| `_selectedLabelTooltipHideTimer` | tooltip hide | per-invocation | `_hideSelectedLabelTooltip` | tracked in `_lifecycleTimers` |
| `_busyPresentationHideTimer` | busy presentation | per-invocation | `_cancelBusyPresentation` (5752) | tracked in `_lifecycleTimers` |
| Mutations from an arrow click: `_busyPresentationHideTimer` etc. | | | | |

## Ownership boundary for W1-R9B

The **coherent, extractable unit** is the *interactive event wiring of the stable control
elements* — the constructor-time `_attachEventListeners` block. This is a single conceptual owner:
"register the delegated/control event handlers that drive the component's interaction model."

Constraints that shape the extraction:
- The target elements (`_shadow`, `_container`, `_inputContainer`, `_inputContent`, `_input`,
  `_optionsContainer`, `_clearControl`, `_arrowContainer`) are all built in the constructor and
  persist for the element's lifetime. Handlers therefore never need re-attachment during the
  element's life; the only reason to release one is *disconnect*, after which the element is
  detached and must be re-mountable.
- Handlers currently call back into a large private surface (`_handleOpen`, `_handleClose`,
  `_handleKeydown`, `_selectOption`, `_handleSearch`, `_beginMultiScrollDrag`, …). The clean
  extraction passes these as narrow injected delegates, keeping selection/engine authority in the
  component.
- The `_arrowContainer` listener is the only one currently removed on disconnect; making ALL
  interactive listeners attach on connect and detach on disconnect gives uniform, symmetric
  lifetime (this is the behavioural gap to close, not a new authority).

Out of scope for R9B (documented, not changed):
- Observers (`IntersectionObserver`/`ResizeObserver`/`MutationObserver`) keep their existing
  individual disconnect wiring; they are re-constructed on demand and each already has an owner.
  R9B focuses on *event listeners* (the "event resource" in the increment title).
- per-invocation timers/rAF remain on the existing `_lifecycleTimers`/`_lifecycleRafs` mechanism.
- delegated-controller internal resources remain owned by those controllers.

## Decision

Extract an `InteractiveEventBinding` module that owns the listener acquisition/release for the
stable control elements. It:
- receives the element handles + a delegate bag of callbacks (narrow, no `this`);
- `bind()` registers every interactive handler and is idempotent (unbinds first);
- `unbind()` removes every handler including `_boundArrowClick`;
- is bound once when the element connects (or constructs) and unbound on disconnect, giving
  symmetric lifetime and removing the current arrow-only asymmetry.
