# W1-R11A — Open-Selected Scroll Orchestration Ownership

**Increment:** W1-R11A (first of R11A → R11B → R11C)
**Branch:** `codex/w1-r11a-open-selected-scroll`
**Parent:** `b00350be725e72bde5310d000affcbfcad7475d8` (W1-R10 consolidated HEAD)
**Commit subject:** `refactor(core): isolate open-selected scroll orchestration`
**Core version:** unchanged (1.23.3) — parity-preserving refactor only.
**Scope:** LOCAL ONLY (no push / merge / rebase / tag / version bump / publish).

---

## 1. Objective

Give the deferred one-shot selected-option positioning — the "open-selected
scroll" — a single explicit owner (A1–A4). The component previously held ~145
lines of generation/entrance-settling/cancellation/cleanup orchestration inline
alongside popup, render, virtualization, and geometry responsibilities. R11A
extracts that orchestration into a narrow controller without introducing any new
semantic engine, scheduler, or state authority.

## 2. Inspection (A2) — actual current implementation

The open-selected scroll was implemented entirely inside `enhanced-select.ts`:
`_scheduleOpenSelectedScroll` (the 145-line deferred operation: generation capture,
entrance animation settle via `getAnimations` finish/cancel + bounded fallback
timer, user-input/user-scroll cancellation listeners, deferred frame, and cleanup),
`_cancelOpenSelectedScroll` (generation bump + cleanup), and the supporting
`_restorePreservedOptionsViewport` / `_scrollToSelected` /
`_scrollOptionWithinOptionsContainer` / `_captureOptionsViewportAnchor` /
`_getDropdownEntranceFallbackDurationMs` execution helpers. Historical alternate
names were investigated and confirmed absent from the current source.

Read before choosing the boundary: W1-R4B (popup presentation), W1-R5A/B/C
(render planning, render execution/scheduling, guarded virtualization), W1-R9
(lifecycle/event/config owners), W1-R10 (structure/presentation/geometry).

## 3. Design (A3–A4)

New module `packages/core/src/components/enhanced/open-selected-scroll.ts`
(233 lines): `OpenSelectedScrollController` with `schedule(config)`, `cancel()`,
and read-only `generation` / `active`. It owns the operation generation, the
entrance-settling schedule, the user-interaction/scroll cancellation, and bounded
cleanup. Deterministic scroll-target decisions remain outside it (in
`resolveSelectedTargetKey` + the injected `runScroll` effect → `_scrollToSelected`).

### Ownership boundary (A3)

Owns: operation identity, deferred execution, scroll scheduling, animation
lifetime, scroll cancellation, pending-materialization coordination (via effect),
cleanup. Does **not** own: logical popup state, selected/active identity, item
registry, render-cycle identity, virtualization window, popup geometry, connection
identity. Reuses the component's existing keyboard-active-change generation (as a
predicate) and lifecycle-timer set — no competing generation/connection authority.

## 4. Component changes (5944 → 5843 lines; +40 / −141)

Removed: fields `_openSelectedScrollGeneration`, `_openSelectedScrollCleanup`;
the inline bodies of `_scheduleOpenSelectedScroll` / `_cancelOpenSelectedScroll`.
Added: `_openSelectedScroll` controller field; `_runOpenSelectedScroll(onOpen)`
effect. Kept verbatim: all execution helpers (`_scrollToSelected`,
`_scrollOptionWithinOptionsContainer`, `_captureOptionsViewportAnchor`,
`_restorePreservedOptionsViewport`, `_getDropdownEntranceFallbackDurationMs`,
`_materializeGuardedVirtualKey`).

## 5. Files

| File | Change | sha256 |
|------|--------|--------|
| `.../enhanced/open-selected-scroll.ts` | **new** (233 lines) | `10ff4412ccf14fa847e89229f7155a923f9f0a5e6bcc130fb615151609f7245e` |
| `.../enhanced-select.ts` | modified (5944→5843; +40/−141) | `474ee3d5dc4c19232e834ee2c1d83756fab2f4c94447e9f9e6b8d258d1719530` |
| `.../tests/w1-r11a-open-selected-scroll.spec.ts` | **new** (13 tests, 208 lines) | `8550904eeef42d4a157e66438945682a7df760ba087b5e20c46f901bd5cd75e9` |
| `.../tests/selected-options-open-scroll-policies.spec.ts` | observability update (generation probe) | `64b569d4d92c683f76184666335630e8463e47dbfb1b24c71e2e89ac6351a45c` |

## 6. Gates (all green)

| Gate | Parent b00350b | R11A | Verdict |
|------|----------------|------|---------|
| Core unit | 98 / 1409 / 1 | 99 / 1422 / 1 | PASS (+1 file, +13 tests) |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 / 6 | 0 / 6 | UNCHANGED |
| Build | clean | clean | PASS |
| Vanilla-chromium e2e | 92 / 5 / 0 | 92 / 5 / 0 | PASS |

## 7. Race/lifecycle (A5) & resource ownership (A6)

13 new tests cover supersession, disabled-config, user-input/user-scroll
cancellation, close/disconnect invalidation, keyboard-navigation invalidation, and
timer release. Scenario→test map and full resource acquisition/release inventory:
`evidence/02-tests.md`, `evidence/03-resource-inventory.md`.

## 8. Performance (A7)

Repeated open/close with selected scroll (200 items, 40 rounds): parent 31.85
ms/round, R11A 32.07 ms/round — parity. Same DOM operations, relocated bookkeeping.

## 9. Mutation qualification

9/10 decisive detections; M1 (generation clause) classified **equivalent**
(defense-in-depth, unreachable independently because `cancel()`-cleanup already
cancels all stale frames/timers) with an explicit bit-identical probe. Detail:
`evidence/04-regression.md`.

## 10. Verdict

W1-R11A complete: open-selected scroll orchestration is isolated behind an injected
controller with explicit inputs, reused cancellation signals, and zero logical /
identity / render / geometry authority. All gates green, real-browser behavior
preserved, perf parity, decisive mutations caught. Local commit only.

Proceeding automatically to W1-R11B.
