# W1-R10 — Consolidated Engineering Report (R10A / R10B / R10C)

**Directive:** W1-R10 — Component Presentation, Selected-Value Interaction & Geometry Ownership.
**Core version:** 1.23.3 (unchanged). **Mode:** LOCAL ONLY (no push/merge/rebase/tag/version/publish).
**Scope completed:** W1-R10A, W1-R10B, W1-R10C. **W1-R11 NOT authorized.**

---

## Commit identities

| Increment | Parent | Commit | Subject |
|-----------|--------|--------|---------|
| (prior) | — | `2c164f2` | docs(recovery): consolidate W1-R9 and publish review bundle |
| **W1-R10A** | `2c164f2` | `43ef69d33468d5455278c9f8313e385f44886d91` | refactor(core): isolate component structure ownership |
| **W1-R10B** | `43ef69d` | `dba0516748886dd7878907a23438a966fa0c8852` | refactor(core): isolate selected-value presentation ownership |
| **W1-R10C** | `dba0516` | `90c968016648bc28082502c17667624befd0afe3` | refactor(core): isolate popup geometry coordination |

Chain: `2c164f2 → 43ef69d → dba0516 → 90c9680`. Each increment's own SHA is
reported here out-of-band (not embedded in its commit).

---

## Architectural ownership established

| Concern | Owner (R10) | Module | Authority boundary |
|---------|-------------|--------|--------------------|
| Static shadow-DOM structure construction, assembly, structural refs | R10A | `components/enhanced/component-structure.ts` | builds 13 static elements + fixed hierarchy from an explicit `StructureBuildConfig`; returns typed `StructuralRefs`; never receives the component instance (only an injected `onArrowSlotChange` callback) |
| Selected-value (chip) DOM realization + chip exit-animation resource lifetime | R10B | `components/enhanced/selected-presentation.ts` | `ChipPresenter` owns chip element/exit maps + animation/timer resources; receives already-projected `ChipEntry[]` and injected `ChipPresenterEffects`; zero selection identity authority |
| Popup placement resolution + reflection, stacking-context ancestor lift/restore | R10C | `components/enhanced/popup-geometry.ts` | `PopupGeometryCoordinator` owns resolved placement + lifted-ancestor resource lifetime; pure `createsStackingContext` / `resolveDropdownPlacement`; never decides open state |

Unchanged owners preserved across R10: headless engine (selection/active
identity), `PopupPresentation` (R4B popup display lifecycle),
`GuardedVirtualizationController` (virtual window/spacers), render
planning/scheduling, `dom-realizer`/option realizers, `GlobalStyleMirroring`,
`SelectedValueResolver`, keyboard-intents, `AcknowledgedRequestController`,
connection/interactive/configuration lifecycle owners (R9).

### Deliberate non-extractions (documented in each increment)

- **R10A:** dynamic option realization, group headers, tooltip/chip *behaviour*,
  popup display lifecycle, virtualization spacers, style mirroring — excluded
  (other owners / R10B / R10C).
- **R10B:** selected-label tooltip subsystem (~16 methods) retained — entangled
  with `_lifecycleTimers`/`_setLifecycleTimeout`/`_requestLifecycleFrame` and
  broad engine state; moved only through injected callbacks (`onExitBeginLabel`,
  `onExitFinished`). Selection identity/records remain R3/R6C.
- **R10C:** `_updateDropdownVisibility` (display/`data-open`/accessibility
  coupling), open-selected scroll orchestration, `_scrollToSelected`,
  multi-select drag scroll retained — entangled with lifecycle timers, engine
  state, render plan, and virtualization. Same G8/G9 reasoning: no duplication of
  resource/scroll authority.

---

## Source-line trajectory

| State | `enhanced-select.ts` | R10 module added | `enhanced/` total |
|-------|----------------------|------------------|-------------------|
| Parent `2c164f2` | 6,377 | — | 16 modules / 5,445 |
| R10A `43ef69d` | 6,150 (+55 / −282) | component-structure.ts (405) | 17 modules |
| R10B `dba0516` | 6,001 (+58 / −207) | selected-presentation.ts (387) | 18 modules |
| R10C `90c9680` | 5,944 (+23 / −80) | popup-geometry.ts (194) | 19 modules / 6,431 |

Net component reduction across R10: **6,377 → 5,944 = −433 lines (−6.8%)**, with
**986 lines** of focused, individually-owned modules added. Total R10 churn:
+6,272 / −569 across source + specs + docs.

---

## Dependency graph (R10 additions)

```
EnhancedSelect (facade)
  ├─ component-structure.ts   buildStructure(config,onArrowSlotChange,scopeClass) → StructuralRefs
  │                             assembleStructure(shadow,refs,uniqueId)      [pure DOM build]
  ├─ selected-presentation.ts ChipPresenter(effects)                            [state: chip/exit maps]
  │                             planChipRender / deriveMultiSelectPlaceholder [pure]
  └─ popup-geometry.ts        PopupGeometryCoordinator(deps)                    [state: placement/lifted]
                                createsStackingContext / resolveDropdownPlacement [pure]

No R10 module imports the component; all wiring flows component → module via
explicit config/deps/effects. No cross-module R10 dependencies.
```

---

## Qualification results (all green)

| Gate | Parent `2c164f2` | R10A | R10B | R10C (HEAD) |
|------|-----------------|------|------|-------------|
| Core unit (files/pass/skip) | 95 / 1368 / 1 | 96 / 1378 / 1 | 97 / 1397 / 1 | 98 / 1409 / 1 |
| Data-loading | 48 | 48 | 48 | 48 |
| SSR | 10 | 10 | 10 | 10 |
| Contracts | 73 / 6 | 73 / 6 | 73 / 6 | 73 / 6 |
| Root tsc errors | 31 | 31 (identical) | 31 (identical) | 31 (identical) |
| Core tsc errors | 53 | 53 (identical) | 53 (identical) | 53 (identical) |
| Lint | 0 err / 6 warn | 0 / 6 | 0 / 6 | 0 / 6 |
| Build | clean | clean | clean | clean |
| New R10 tests | — | +10 | +19 | +12 |
| Mutation detected | — | 11/11 (+1 gap closed) | 9/9 decisive (4 equivalent) | 9/9 (+1 gap closed) |
| Parity evidence | — | structural DOM byte-identical | chip DOM byte-identical | geometry byte-identical |
| Perf vs parent | — | parity (≤0.035 ms) | parity (57.52→56.91) | parity (12.19→12.60) |

Cumulative R10 test delta: **+41 tests** (1378 → 1409 pass). No pre-existing
failure changed state in any increment.

---

## Mutation summary

- **R10A (component-structure):** 11/11 detected, 0 equivalent. A surviving mutant
  (sibling order M10b) exposed a test gap → closed by strengthening the ordering
  assertion. M5b was caught by an existing spec.
- **R10B (selected-presentation):** 9/9 decisive probes detected; 4 probes
  (M7/M11/M12/M13) classified **equivalent/redundant** and documented — each masked
  by an independent intentional recovery path in the retained interaction code or a
  redundant render-loop call.
- **R10C (popup-geometry):** 9/9 detected. M5 (position promotion) initially
  survived because jsdom reports `getComputedStyle().position === ''` for plain
  elements → closed by adding a test with an explicit inline `position:static`
  stacking-context ancestor (promoted `relative` on lift, restored `static`).
  All restores verified (diff + sha256).

---

## Presentation / geometry parity evidence

- **Structural DOM (R10A):** shadow signature byte-identical to parent
  (`w1-r10a/evidence/02a-structural-dom-*.json`, empty diff). DOM node counts
  identical (47 total).
- **Chip DOM (R10B):** four scenarios (2/3-chip, no-remove, custom-icon)
  byte-identical after normalizing per-instance `uniqueId`
  (`w1-r10b/evidence/chip-dom-*.norm.json`).
- **Geometry (R10C):** four scenarios (bottom-plain, top, auto, nested) byte-identical
  — `data-placement`, open-ancestor marker, promoted z-index var, and post-close
  restored position/marker (`w1-r10c/evidence/geometry-*.json`, empty diff).

---

## Resource inventory (no leaks introduced)

| Owner | Owned resource | Release path |
|-------|----------------|--------------|
| ChipPresenter (R10B) | chip element map; per-chip `Animation[]` + `setTimeout` + `allSettled` promise | `clear()` cancels timers/animations, detaches DOM; called on disconnect via `_clearChipPresentation` |
| PopupGeometryCoordinator (R10C) | lifted-ancestor list (element + original inline position/zIndex + marker) | `restore()` on close and on re-lift (idempotent, always restores-then-lifts) |
| component-structure (R10A) | none (returns refs, no listeners/timers) | — |

No new global listeners, observers, timers, or unbounded allocations introduced by
R10. Existing resource owners (lifecycle timers, connection signal, virtualization)
unchanged.

---

## Behavioural notes (intentional, qualified)

- R10A: construction is deterministic and fixed-order; only host interaction is the
  injected `onArrowSlotChange` callback (mirrors `dom-realizer.ts` precedent).
- R10B: chip DOM update/reorder preserves node identity; focus relocation and tooltip
  reconciliation remain in the component and are invoked through presenter callbacks.
- R10C: lift always `restore()`s prior ancestors first (no double-lift accumulation);
  placement resolution order and stacking rule set preserved exactly (asserted).

---

## Regressions discovered (documented, NOT fixed)

None new across R10A/R10B/R10C. No pre-existing failure changed state.

---

## Remaining debt / W1-R11 candidates (not authorized)

- **Open-selected scroll orchestration** (`_scheduleOpenSelectedScroll`,
  `_cancelOpenSelectedScroll`, `_scrollToSelected`) + **multi-select drag scroll** —
  the largest remaining un-extracted interaction cluster. Requires resource-lifecycle
  ownership (not duplication) of lifecycle timers, engine open/selected state, the
  render plan, and `GuardedVirtualizationController`. Prime W1-R11 candidate.
- **Selected-label tooltip subsystem** (~16 methods) — entangled with resource
  timers and broad state; a future extraction would need to move timer ownership
  first.
- **`_updateDropdownVisibility`** — remains the single integration point coupling
  lift/placement to `data-open`/`display`/accessibility (intentional).
- `enhanced-select.ts` is still ~5,944 lines; remaining responsibility classes should
  continue to be extracted one cohesive owner per increment.

---

## Evidence index

- `w1-r10a/IMPLEMENTATION-REPORT.md` + `w1-r10a/evidence/*`
- `w1-r10b/IMPLEMENTATION-REPORT.md` + `w1-r10b/evidence/*`
- `w1-r10c/IMPLEMENTATION-REPORT.md` + `w1-r10c/evidence/*`
- `w1-r10-review-bundle.sha256` — SHA-256 manifest of the R10 artifacts and production modules.

---

## Next

W1-R10 complete (R10A → R10B → R10C, all gates green, automatic progression).
**W1-R11 is NOT authorized**; await directive before proceeding.
