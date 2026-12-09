# W1-R10B — Selected-Value Interaction & Chip Presentation Ownership

**Increment:** W1-R10B (second of R10A → R10B → R10C)
**Branch:** `codex/w1-r10b-selected-presentation`
**Parent:** `43ef69d` refactor(core): isolate component structure ownership (W1-R10A)
**Commit subject:** `refactor(core): isolate selected-value presentation ownership`
**Core version:** unchanged (1.23.3) — parity-preserving refactor only.
**Scope:** LOCAL ONLY (no push / merge / rebase / tag / version bump / publish).

---

## 1. Objective

Isolate **selected-value (chip) presentation ownership** out of the monolithic
`EnhancedSelect`, mirroring the ownership discipline established in R10A. The
goal is a narrow, explicit presentation boundary that:

- owns the **chip DOM realization** and the **chip exit-animation resource
  lifetime**, while
- owning **no** selection identity/state authority and **no** cross-cutting
  interaction authority (scroll, focus, tooltip, placeholder).

This is a structural refactor: DOM output, selection semantics, scroll, focus,
tooltip, and placeholder behaviour are all preserved byte-for-byte.

## 2. What was extracted

New module `packages/core/src/components/enhanced/selected-presentation.ts` (387
lines):

- **`ChipPresenter`** — owns the chip element map and exit-state map. Methods:
  `getActiveBadges`, `getActiveRemoveButtons`, `getBadge`, `keyForBadge`,
  `mountedOrder`, `clear`, `render`, plus private `createChip` / `updateChip` /
  `cancelExit` / `beginExit` / `finishExit`. Read-only `pendingExitCount`.
- **`planChipRender(currentKeys, desiredKeys)`** — pure mount/exit/reorder plan.
- **`deriveMultiSelectPlaceholder(input)`** — pure placeholder decision.

The presenter receives the already-projected entries (`ChipEntry[]`) and every
cross-cutting effect through an injected `ChipPresenterEffects` object, so it
never reaches into component state.

### Deliberately NOT extracted (documented ownership decision)

The **selected-label tooltip subsystem** (~16 methods) was **not** moved. It is
entangled with component-owned resource lifecycle (`_lifecycleTimers`,
`_setLifecycleTimeout`, `_requestLifecycleFrame`) and reads engine/state broadly
(`_getSelectedEntries`, `_getItemLabel`, `_acknowledgedPendingSearchQuery`).
Moving it would duplicate resource authority (violating G8/G9) for no ownership
gain. The presenter interacts with it only through two injected callbacks:
`onExitBeginLabel` (clear description + reset tooltip triggers on exit-begin) and
`onExitFinished` (the component wires it to the existing tooltip/placeholder
reconciliation). Selection identity/records remain owned by R3/R6C and are not
re-extracted.

## 3. Component changes (`enhanced-select.ts`, 6150 → 6001 lines; +58 / −207)

Removed:
- fields `_chipElements`, `_chipExitStates`
- methods `_cancelChipExit`, `_finishChipExit`, `_beginChipExit`, `_createChip`,
  `_updateChip`

Added:
- `_chipPresenter` (`ChipPresenter` instance) constructed in the field initializer
  with effect wiring to existing component methods.

Kept, now thin delegators:
- `_getActiveChipBadges`, `_getActiveChipRemoveButtons`, `_renderSelectedChips`,
  `_clearChipPresentation`.

Kept verbatim (interaction authority):
- `_moveFocusOutOfChip`, `_syncMultiSelectPlaceholderVisibility`, and the
  `_updateInputDisplay` focus-relocation block (now resolving the focused chip via
  `this._chipPresenter.keyForBadge` / `getBadge`).

## 4. Files

| File | Change | sha256 |
|------|--------|--------|
| `packages/core/src/components/enhanced/selected-presentation.ts` | **new** (387 lines) | `073234de887fdcb93be2d5b134a0c6e367ed892c2b25ae62d384ff629f8a5cfe` |
| `packages/core/src/components/enhanced-select.ts` | modified (6150→6001; +58/−207) | `2866a99581ef228fe55fd14e0d97250b274eb9b2fa14f2554360198b6cef7b13` |
| `packages/core/tests/w1-r10b-selected-presentation.spec.ts` | **new** (19 tests, 340 lines) | `ff4dca48df15d58a892652e6085b5d5c7437fa80be9434308e8da1fa3b888ca2` |
| `packages/core/tests/chip-animation-lifecycle.spec.ts` | 2-line observability update | `228392956bf4f8166a9316cccb00e1af535458a73f970a13269f3d0d3c96d5ef` |

## 5. Gates (all green)

| Gate | Parent 43ef69d | R10B | Verdict |
|------|----------------|------|---------|
| Core unit | 96 / 1378 / 1 | 97 / 1397 / 1 | PASS |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 / 6 | 0 / 6 | UNCHANGED |
| Build | clean | clean | PASS |

Typecheck error identifiers diffed parent↔R10B: identical (empty diff both for
root and core).

## 6. Presentation parity

Chip DOM (tag / sorted attrs / children) across four scenarios (two-chips,
three-chips, no-remove-button, custom-icon) is **byte-identical** parent vs R10B
after normalizing the per-instance random `uniqueId`. Evidence:
`evidence/chip-dom-parent.norm.json`, `evidence/chip-dom-r10b.norm.json`.

## 7. Performance

Chip render churn (10 / 2 selected alternating, 50 rounds): parent 57.52 ms/round,
R10B 56.91 ms/round — parity (no regression). No new observers/timers/allocations
in hot paths. Evidence: `evidence/perf-parent.json`, `evidence/perf-r10b.json`.

## 8. Mutation qualification

9 / 9 decisive probes detected (reorder, exit-begin, placeholder, focus-out,
tooltip exit-begin, inert marking, icon content, remove aria-label). 4 probes
(M7, M11, M12, M13) classified as **equivalent / redundant** mutants with
justification (see `evidence/03-regression.md`): each is masked by an independent
intentional recovery path in the retained interaction code, or by a redundant
call in the render loop. All restores verified (diff + sha256). Full detail:
`evidence/03-regression.md`.

## 9. Ownership & resource inventory

- **Presented**: chip element map, chip exit `Animation[]` + `setTimeout` +
  `allSettled(finished)` completion promise. Cleared on disconnect via
  `_clearChipPresentation → presenter.clear` (cancels timers/animations, detaches DOM).
- **Not presented**: selection identity/records (R3/R6C), scroll generation,
  focus execution, tooltip subsystem, placeholder input (R10A), `_selectedLabelKeys`,
  `_lastRenderedChipKeys`. No new global listeners; no resource leaks introduced.

## 10. Remaining debt / notes

- Test observability: `chip-animation-lifecycle.spec.ts` previously read the
  private `_chipExitStates.size`; now reads `_chipPresenter.pendingExitCount`
  (same invariant, new owner). Documented in `evidence/03-regression.md`.
- Correction (amended before R10C): the new spec's exit-finish simulation
  assigned `animation.playState` directly, which `tsc` rejects as read-only.
  Corrected via a writable cast (`(animation as { playState: string })`). Runtime
  behaviour identical; core tsc remains 53 with identical identities after the fix.
- The four equivalent mutants indicate the chip presenter's outputs are
  redundantly guarded by retained interaction recovery paths — an intentional
  consequence of keeping focus/scroll/tooltip authority in the component.
- R10C (popup geometry/positioning/scroll coordination) proceeds next, not
  touching `PopupPresentation` (R4B) or `GuardedVirtualizationController`
  ownership.

## 11. Verdict

W1-R10B complete: chip/selected-value presentation is isolated behind an
injected presenter with explicit inputs and zero selection/interaction authority.
All gates green, presentation byte-identical, perf parity, decisive mutations
caught. Local commit only; W1-R10C not yet started.
