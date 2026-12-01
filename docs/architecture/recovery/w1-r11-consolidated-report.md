# W1-R11 — Consolidated Engineering Report (R11A / R11B / R11C)

**Directive:** W1-R11 — Scroll Orchestration, Navigation Execution & Interaction-Boundary Consolidation.
**Core version:** 1.23.3 (unchanged). **Mode:** LOCAL ONLY (no push/merge/rebase/tag/version/publish).
**Scope completed:** W1-R11A, W1-R11B, W1-R11C. **W1-R12 NOT authorized — STOP after this report.**

---

## Commit identities

| Increment | Parent | Commit | Subject |
|-----------|--------|--------|---------|
| (prior) | — | `b00350be725e72bde5310d000affcbfcad7475d8` | docs(recovery): consolidate W1-R10 and publish review bundle |
| **W1-R11A** | `b00350b` | `ce04d00d8609c74a7e7f7ce84fb6c694942ca6e4` | refactor(core): isolate open-selected scroll orchestration |
| **W1-R11B** | `ce04d00` | `452a28030c027f241d7f5f32be7efc0ac5cfb3e7` | refactor(core): isolate navigation execution ownership |
| **W1-R11C** | `452a280` | `ad28cdbe9d6867d5759b72258dd6fbbc0afd050d` | docs(recovery): publish W1-R11C interaction-boundary consolidation analysis |

Chain: `b00350b → ce04d00 → 452a280 → ad28cdb`. Each increment's own SHA is
reported here out-of-band (not embedded in its commit).

---

## Architectural ownership established

| Concern | Owner (R11) | Module | Authority boundary |
|---------|-------------|--------|--------------------|
| Deferred one-shot selected-option scroll (operation generation, entrance-settling scheduling, user-interaction/scroll cancellation, bounded cleanup) | R11A | `components/enhanced/open-selected-scroll.ts` | `OpenSelectedScrollController` owns operation identity + deferred execution + scroll cancellation + cleanup; scroll-target decisions remain in `resolveSelectedTargetKey` + injected `runScroll` → `_scrollToSelected`; reads keyboard-active generation as a predicate only; owns no popup/selected/active/render/geometry state |
| Keyboard-intent execution dispatch (intent → effect routing) | R11B | `components/enhanced/navigation-executor.ts` | `NavigationExecutor` is stateless; routes each R4A-resolved `KeyboardIntent` to one injected effect; owns no resolution (R4A), active/selected identity (engine), focus, accessibility, or scroll |
| Interaction-boundary consolidation | R11C | *(no module — documented no-op)* | Inventory + ownership map + responsibility budget + façade feasibility; no additional boundary justified without a substantive (W1-R12-scale) extraction |

Unchanged owners preserved across R11: headless engine (selection/active identity),
R4A `resolveKeyboardIntent` (interpretation authority), `PopupPresentation` (R4B),
`PopupGeometryCoordinator` (R10C), `GuardedVirtualizationController`,
`RenderScheduler`/render planning, option realizers, `SelectedValueResolver`,
`ChipPresenter` (R10B), `AcknowledgedRequestController`, R9 lifecycle owners.

### Deliberate non-extractions (documented)

- **R11A:** scroll-target *decision* (kept in `_scrollToSelected`), the scroll
  execution helpers, viewport-anchor capture/restore — retained as injected
  effects; the controller owns only the deferred operation lifecycle.
- **R11B:** intent *resolution* stays in R4A `resolveKeyboardIntent`; the former
  inline `boundary`/`activate` bodies are preserved verbatim as
  `_handleBoundaryIntent`/`_handleActivateIntent` (no second authority); `native-space`
  stays component-local and inert.
- **R11C:** `_suppressBlurClose`/`_suppressNextOpenClick`/`_rangeAnchorKey`
  explicitly NOT wrapped (spurious-boundary avoidance); tooltip/pointer/busy
  clusters deferred to W1-R12+.

---

## Source-line trajectory

| State | `enhanced-select.ts` | R11 module added | Notes |
|-------|----------------------|------------------|-------|
| Parent `b00350b` | 5,944 | — | W1-R10 consolidated HEAD |
| R11A `ce04d00` | 5,843 (+40 / −141) | open-selected-scroll.ts (233) | controller + 13 tests |
| R11B `452a280` | 5,845 (+60 / −58) | navigation-executor.ts (101) | executor + helpers + 26 tests |
| R11C `ad28cdb` | 5,845 (0 — docs only) | — (documented no-op) | inventory/budget/debt/feasibility |

Net component change across R11: **5,944 → 5,845 = −99 lines**, with **334 lines**
of focused, individually-owned modules added (R11A + R11B).

---

## Dependency graph (R11 additions)

```
EnhancedSelect (facade)
  ├─ open-selected-scroll.ts  OpenSelectedScrollController(deps)              [state: operation gen/cleanup]
  │     schedule(config) / cancel() / generation / active
  │     deps: optionsContainer, dropdown, isOpen, isConnected, scrollEnabled,
  │           keyboardGeneration, entranceFallbackDurationMs,
  │           runScroll(onOpen)→_runOpenSelectedScroll, register/unregisterTimer
  │
  └─ navigation-executor.ts   NavigationExecutor(effects)                      [stateless router]
        execute(intent, modifiers) → exactly one effect
        effects: open→_handleOpen, move→_moveActive,
                 boundary→_handleBoundaryIntent, activate→_handleActivateIntent,
                 selectAll→_selectAll, closeEscape→_handleClose('escape'),
                 closeTab→_handleClose, typeAhead→_handleTypeAhead

Flow (keydown):
  KeyboardEvent → resolveKeyboardIntent (R4A) → decision(intent, stop/prevent)
      → [dismiss-tooltip handled inline] → NavigationExecutor.execute(intent, mods)
          → effect → existing execution helper → engine (_setActive/_selectOption/...)
                                               → accessibility sync / render / scroll owners
```

---

## Scroll-lifecycle diagram (R11A)

```
open() → _scheduleOpenSelectedScroll → OpenSelectedScrollController.schedule(config)
   ├─ capture generation (gen++)
   ├─ await dropdown entrance settle (getAnimations finish/cancel; bounded fallback timer)
   ├─ register user-input/user-scroll cancellation listeners
   ├─ defer one frame → runScroll(onOpen) → _runOpenSelectedScroll
   │       'preserve' → _restorePreservedOptionsViewport
   │       else       → _scrollToSelected  (target resolved deterministically)
   └─ cleanup: remove listeners, cancel frame/timers, bump generation

cancel() → gen++ + cleanup  (called on close / disconnect / keyboard nav / supersede)
```

---

## Navigation boundaries (R11B)

- **Resolution authority (unchanged):** R4A `resolveKeyboardIntent` — deterministic
  interpretation of key+modifiers+state → `KeyboardIntent` + stop/prevent decision.
- **Execution authority (new dispatch owner):** `NavigationExecutor` — one effect
  per executable intent; payload/modifiers passed verbatim; inert for
  `native-space`/`dismiss-tooltip`/`none`.
- **Semantic authority (unchanged):** engine (`_setActive`/`_moveActive`/
  `_selectKeyboardRange`/`_selectAll`) and accessibility sync in the component.

---

## Qualification results (all green)

| Gate | R11A vs b00350b | R11B vs ce04d00 | R11C (no-op) |
|------|-----------------|-----------------|--------------|
| Core unit | 98/1409/1 → 99/1422/1 | 99/1422/1 → 100/1448/1 | 100/1448/1 (identical) |
| Data-loading | 48 → 48 | 48 → 48 | 48 (identical) |
| SSR | 10 → 10 | 10 → 10 | 10 (identical) |
| Contracts | 73/6 → 73/6 | 73/6 → 73/6 | 73/6 (identical) |
| Root tsc | 31 → 31 (identical ids) | 31 → 31 (identical ids) | 31 (identical) |
| Core tsc | 53 → 53 (identical ids) | 53 → 53 (identical ids) | 53 (identical) |
| Lint | 0/6 → 0/6 | 0/6 → 0/6 | 0/6 (identical) |
| Build | clean | clean (coreBundle reverted) | identical |
| Vanilla-chromium e2e | 92/5/0 | 92/5/0 | 92/5/0 (identical) |

---

## Mutation summary

- **R11A:** 9/10 decisive; M1 (generation clause) **equivalent** — redundant with
  `cancel()` cleanup, proven bit-identical via probe.
- **R11B:** 9/10 decisive; M5 (`escape` reason → default) **equivalent** —
  `POPUP_CLOSED.reason` value never read; `close` detail is `{}`.

Both equivalences are justified in their increments' `evidence` docs.

---

## Performance

| Increment | Workload | Parent | Self | Verdict |
|-----------|----------|--------|------|---------|
| R11A | open/close w/ selected scroll (200 items, 40 rounds) | 31.85 ms/round | 32.07 ms/round | parity |
| R11B | real-Chromium nav bench (400×9, median ms/key) | move 0.06935 / boundary 0.07045 / mixed 0.06752 | move 0.06755 / boundary 0.07020 / mixed 0.06788 | parity (±3%, noise) |

---

## Resource inventory (no leaks introduced)

- R11A: operation timers/frames registered via `_lifecycleTimers` (existing set);
  all released on cleanup/cancel/close/disconnect. See
  `w1-r11a/evidence/03-resource-inventory.md`.
- R11B: `NavigationExecutor` allocates no timers/listeners/DOM; pure dispatch.
- R11C: no code changes.

---

## Remaining debt / W1-R12 candidates (NOT authorized)

1. **Selected-label tooltip subsystem** — ~10 inline fields / ~11 methods
   (`_selectedLabelTooltip*`); coherent, extractable.
2. **Pointer interaction** — `_multiScrollDrag` (22 refs), suppress flags,
   `_isPointerOnInputScrollbar`, document pointerdown; coherent cluster.
3. **Busy presentation** — `_busyPresentation*` (4 fields, ~5 methods).
4. **Open-time snapshots** — selection/config/scroll-at-open (3 fields);
   small cohesive group.
5. **~900-line façade** — infeasible in one increment (needs ~4,900 lines shed);
   staged extraction of (1)–(4) plausibly yields ~1,500–2,500 lines; ~900 is a
   multi-phase target.

---

## Evidence index

- `w1-r11a/IMPLEMENTATION-REPORT.md`, `w1-r11a/evidence/{00-baseline,01-ownership,02-tests,03-resource-inventory,04-regression}.{txt,md}`, `perf-{parent,r11a}.json`
- `w1-r11b/IMPLEMENTATION-REPORT.md`, `w1-r11b/evidence/{00-gates.txt,00-{core,root}-tsc-ids-*.txt,01-ownership.md,02-tests.md,03-mutation.md,perf-{parent,r11b}.json}`
- `w1-r11c/IMPLEMENTATION-REPORT.md`, `w1-r11c/evidence/{00-gates.txt,01-field-inventory.txt,02-method-inventory.txt,03-responsibility-budget.md}`
- `w1-r11-review-bundle.sha256` — SHA-256 manifest of the above (see §Archive).

---

## Archive

| Item | Value |
|------|-------|
| Local archive worktree | `/tmp/smilodon-w1r11c` |
| Archive HEAD | `74cd450` (consolidated report commit; on top of `ad28cdb` R11C) |
| Physical archive | `/tmp/smilodon-w1r11-review-bundle.tar.gz` |
| Archive size | ~34 KB (38 members) |
| Archive SHA-256 | recorded authoritatively in `w1-r11-review-bundle.sha256` footer (the manifest is the canonical artifact the archive wraps; no self-referential hash is embedded here) |
| Manifest | `w1-r11-review-bundle.sha256` — 32 file entries (modules, specs, perf harness, all R11A/B/C docs + evidence, consolidated report) |
| Verification | `sha256sum -c` → 32 OK / 0 FAIL (recorded in manifest footer) |

---

## Next

**STOP.** W1-R11 is complete (R11A, R11B, R11C). W1-R12 is NOT authorized.
