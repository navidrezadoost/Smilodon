# W1-R11B — Navigation Execution Ownership

**Increment:** W1-R11B (second of R11A → R11B → R11C)
**Branch:** `codex/w1-r11b-navigation-execution`
**Parent:** `ce04d00d8609c74a7e7f7ce84fb6c694942ca6e4` (W1-R11A HEAD)
**Commit subject:** `refactor(core): isolate navigation execution ownership`
**Core version:** unchanged (1.23.3) — parity-preserving refactor only.
**Scope:** LOCAL ONLY (no push / merge / rebase / tag / version bump / publish).

---

## 1. Objective

Give keyboard navigation *execution* a single explicit dispatch owner (B1–B2). The
component previously held a ~50-line inline `switch (intent.type)` inside
`_handleKeydown` that routed each R4A-resolved `KeyboardIntent` to execution
helpers. R11B extracts that dispatch into a narrow, stateless router without
introducing any second active-index authority, keyboard resolver, focus machine,
accessibility representation, or scroll scheduler.

## 2. Inspection (B2) — actual current implementation

Intent resolution already lived in R4A `resolveKeyboardIntent`
(`enhanced/keyboard-intents.ts`); the component called it from `_handleKeydown`
and then executed the result via an inline switch. Execution targets were ordinary
component helpers: `_handleOpen`, `_moveActive`, `_setActive`/
`_moveToVisualBoundary`/`_getSelectableOptionIndices`/`_selectKeyboardRange`
(boundary), `_selectOption` (activate), `_selectAll`, `_handleClose`, and
`_handleTypeAhead`. `dismiss-tooltip` (before execution) and `native-space`/`none`
(inert) were component-local concerns.

Read before choosing the boundary: W1-R4A (intent resolver), W1-R11A
(open-selected scroll), W1-R10 (structure/presentation/geometry), W1-R5 (render),
W1-R9 (lifecycle/event/config).

## 3. Design (B1–B3)

New module `packages/core/src/components/enhanced/navigation-executor.ts`
(101 lines): `NavigationExecutor` with a single `execute(intent, modifiers):
boolean` method routing to an injected `NavigationEffects` interface (one callback
per executable intent). It is stateless: no engine state, no DOM, no
`KeyboardEvent`, no `window`.

### Ownership boundary

Owns: dispatch of a resolved intent to exactly one execution effect. Does **not**
own: intent resolution (R4A), active/selected identity (engine), focus,
accessibility (component subsystem), scroll (OpenSelectedScrollController /
interaction scroll helpers), render/geometry. Enforcement: one callback per intent,
payload/modifiers passed through verbatim; the module returns `false` for the
intents the component intentionally handles elsewhere (`native-space`,
`dismiss-tooltip`, `none`).

## 4. Component changes (5843 → 5845 lines; +60 / −58)

Removed: the inline `switch (intent.type)` body from `_handleKeydown`.
Added: `_navigationExecutor` field (effects wired to existing helpers);
`_handleBoundaryIntent(boundary, opts)` and `_handleActivateIntent(opts)` — the
former inline `boundary`/`activate` case bodies restored **verbatim** (breaks
become returns, closure vars become destructured `opts`). `_handleKeydown` now
performs only the pre-execution `dismiss-tooltip` check (not a navigation effect)
and delegates the rest. Kept verbatim: `resolveKeyboardIntent` call, all execution
helpers, accessibility sync, scroll.

## 5. Files

| File | Change | sha256 |
|------|--------|--------|
| `.../enhanced/navigation-executor.ts` | **new** (101 lines) | `9691e3b7106f9f0c8c9e63fd5854926f2e05839c23b0fe70e7499463e1f96fa2` |
| `.../enhanced-select.ts` | modified (5843→5845; +60/−58) | `2c52cb72b82bcab70769df3c29eac4b790e232e08bfe737338b7da2d203dee67` |
| `.../tests/w1-r11b-navigation-execution.spec.ts` | **new** (26 tests, 283 lines) | `2fae2607ccd6958db3ee5155e853c4a87fbd4011677ab27edf5e77a4c600bca6` |
| `tests/performance/w1-r11b-navigation-bench.spec.ts` | **new** (perf) | `00d05edead4e2893a5ce069eaf28c1e94d9a3ee75418e5128a52896aaba7b9a3` |
| `tests/performance/w1-r11b-perf.config.ts` | **new** (perf config) | `66e3efcdc64c7e48b227f322d0c3c3b596db5eafc10b05477d8d49523d200551` |

## 6. Gates (all green)

| Gate | Parent ce04d00 | R11B | Verdict |
|------|----------------|------|---------|
| Core unit | 99 / 1422 / 1 | 100 / 1448 / 1 | PASS (+1 file, +26 tests) |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 / 6 | 0 / 6 | UNCHANGED |
| Build | clean | clean | PASS |
| Vanilla-chromium e2e | 92 / 5 / 0 | 92 / 5 / 0 | PASS |

## 7. B4 scenarios & tests

26 new tests: 15 executor-dispatch unit tests + 11 end-to-end scenarios driving
real keydowns through the public surface (open, disabled-skip move, PageUp/Down,
Home/End single + multi-shift range, Enter activate, Escape, Tab, type-ahead,
select-all, empty dataset). Map: `evidence/02-tests.md`.

## 8. Performance (B5)

Real-Chromium bench (400 inner × 9 reps, median ms/key); parent `ce04d00` UMD vs
R11B HEAD UMD: move −2.6%, boundary −0.4%, mixed +0.5% — parity (noise; the
dispatch indirection is dwarfed by DOM work). Detail: `evidence/00-gates.txt`.

## 9. Mutation qualification

9/10 decisive detections; M5 (`escape` reason → default) classified **equivalent**
(POPUP_CLOSED.reason value is never read; close detail is `{}`). Detail:
`evidence/03-mutation.md`.

## 10. Verdict

W1-R11B complete: navigation execution dispatch is isolated behind a stateless
`NavigationExecutor` with injected effects and zero logical/identity/focus/
accessibility/scroll authority; the former inline boundary/activate bodies are
preserved verbatim as named helpers. All gates green, real-browser behavior
preserved, perf parity, decisive mutations caught. Local commit only.

Proceeding automatically to W1-R11C.
