# W1-R9B — Isolate Component Event Resource Ownership — Implementation Report

**Increment:** W1-R9B (of the R9 three-part directive; R9C follows).
**Commit subject:** `refactor(core): isolate component event resource ownership`
**Parent:** `3888abf` (`refactor(core): isolate component lifecycle coordination`, W1-R9A).
**Core version:** 1.23.3 (unchanged; no bump).
**Scope:** local only; no push/merge/rebase/tag/publish.

---

## 1. Objective

Give the component a single explicit owner of the **lifetime** of its interactive event listeners —
the delegated/control handlers wired onto the stable control elements (shadow root, container,
input container, input content, input, options container, clear control, arrow container) — without
taking over any behaviour those handlers implement.

Before R9B these ~21 listeners were registered ad-hoc inside `_attachEventListeners`, invoked once
from the **constructor**. There was no single named owner of their lifetime, and lifetime was
asymmetric: only the `_arrowContainer` click handler was explicitly removed on disconnect, the rest
persisted implicitly on internal elements. Adding or auditing a listener meant editing a large block
with no invariant guaranteeing attach/detach symmetry or rebind safety.

## 2. Design

New module `packages/core/src/components/enhanced/interactive-event-binding.ts` (73 lines):

- `InteractiveEventBinding` holds an array of `EventBinding` descriptors
  `{ target, type, listener, options? }`.
- `bind(bindings)` first `unbind()`s any previously-bound set (idempotent — rebinding never
  accumulates), then registers every descriptor and records it.
- `unbind()` removes exactly the recorded descriptors and clears the registry (idempotent).
- Getters `isBound` / `size` expose ownership state for diagnostics and tests.
- The owner never invokes a listener itself; it only calls `addEventListener` / `removeEventListener`.
  Handlers, options and targets are supplied explicitly per `bind()`, so the module never receives the
  component instance and cannot reach selection/engine/render/registry authority.

**Component wiring (`enhanced-select.ts`):**
- `_attachEventListeners()` now *builds a descriptor list* from the component's own handler closures
  (bodies moved verbatim, each inline listener given the proper event type: `PointerEvent`,
  `MouseEvent`, `WheelEvent`, `KeyboardEvent`) and calls `this._interactiveEvents.bind(bindings)`.
- The constructor no longer calls `_attachEventListeners`; it is now called from `connectedCallback`
  (after `_connectionLifecycle.attach()`), giving symmetric attach/release with disconnect.
- `disconnectedCallback` replaces the arrow-only removal with `this._interactiveEvents.unbind()`,
  releasing the whole set.
- The `findOptionElement` / `resolveOptionRecord` / `handleOptionEvent` closures stay as component
  closures inside `_attachEventListeners`; they are not moved.

**Single lifetime owner, no authority absorption.** The owner holds only listener registration
state. The per-animation cancel listeners (`_optionsContainer` wheel/touchstart/pointerdown/scroll)
belong to a different scoped animation helper and are intentionally left in place. Observers and
per-invocation timers/rAF remain on their existing owners (`_lifecycleTimers`/`_lifecycleRafs` and the
individual observer disconnect wiring). See `evidence/01-stepA2-ownership.md`.

## 3. Files changed

| File | Change | sha256 |
|------|--------|--------|
| `packages/core/src/components/enhanced/interactive-event-binding.ts` | **new** (73 lines) | `929d3e98e9e5e825e0e3ab80952960b428c4daafece8647dd229008c465316ac` |
| `packages/core/src/components/enhanced-select.ts` | **+56 / −41** (6354 → 6369 lines) | `c3e5af885a81bb7f1b7fd3173c8610b65254817fa51821987938630e3d7e7cd0` |
| `packages/core/tests/w1-r9b-event-resource-ownership.spec.ts` | **new** (14 tests) | `5dff1f3be2c001ee1d3a41cbe3ef667ac00c532ae70b1fd43bd1acd083d2a4a2` |
| `tests/performance/w1-r9b-event-binding-bench.spec.ts` + `tests/performance/w1-r9b-perf.config.ts` | **new** perf harness | — |
| `docs/architecture/recovery/w1-r9b/evidence/*` | **new** evidence | — |

## 4. Qualification

- **14 tests** (3 module ownership + 11 component integration/lifecycle), all green. Actual bound
  count 21 on connect, 0 after disconnect, stable across reconnect cycles.
  (`evidence/02-stepA5-tests.md`).
- **Mutation testing** (bounded `timeout --signal=KILL 30`): **7 / 7 detected**, 0 survived,
  0 invalid, 0 timed out, all restore_ok.
- **Performance** parity vs parent R9A UMD (`evidence/03-stepA6-performance.md`).
- **Full gates** unchanged except the intended +14 tests (`evidence/04-stepA7-regression.md`):
  core unit 94/1357/1 · data-loading 48 · SSR 10 · contracts 73/6 · root tsc 31 · core tsc 53 ·
  lint 0err/6warn · build clean.

## 5. Non-goals / boundaries honoured

- Did not change the interaction model — handler bodies are preserved verbatim.
- Did not touch the connection-scoped listeners (owned by W1-R9A's `ConnectionLifecycleCoordinator`).
- Did not touch observers or per-invocation timers/rAF (separate owners).
- Did not touch attribute/configuration lifecycle (that is W1-R9C).
- Did not fix pre-existing tsc diagnostics or behavioural quirks.

## 6. Follow-on

W1-R9C (configuration & attribute lifecycle) proceeds automatically per directive. R10 is NOT
authorized.
