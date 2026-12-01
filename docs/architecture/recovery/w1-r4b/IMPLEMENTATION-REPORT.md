# W1-R4B — Popup Presentation, Focus & Accessibility Execution Ownership

**Status:** Implementation complete (local only; no push/merge/tag/publish).
**Scope:** SMILODON Core Architectural Recovery — Wave 1, run R4B.
**Parent commit:** `f759e1c4fccb99622034c06ed1a97bc73ac0efca` (W1-R4A).
**Core version:** 1.23.3 (unchanged).
**Report SHA:** intentionally not embedded; provided out-of-band.

> Per the W1-R4B directive, this report describes the change without citing its
> own resulting commit SHA. W1-R5 is NOT authorized; work STOPs after W1-R4B.

---

## 1. Objective

Extract *popup presentation, focus/accessibility presentation execution, and the
visual exit lifecycle* out of the `EnhancedSelect` god-component into a dedicated
browser-platform subsystem that owns real resources — without creating a new
accessibility engine, replacing `DefaultSelectEffectRunner`, or building a
generic `PopupManager`/DI framework.

Ownership split preserved:

| Concern | Owner |
|---|---|
| popup open/closed authority, active/selected identity | **selection engine** |
| public methods/events/callbacks (open/close/select/change) | **EnhancedSelect** |
| popup DOM presentation + visual exit lifecycle | **`PopupPresentation`** (new) |
| ARIA derivation | **accessibility engine** (`deriveAccessibilityState`) |
| DOM accessibility effects application | **web-platform effects** (`applyAccessibilityEffects`) |
| keyboard interpretation | **W1-R4A** `resolveKeyboardIntent` |

## 2. What changed

### 2.1 New subsystem — `packages/core/src/platform/web/popup-presentation.ts`

A focused class (176 lines) that is the **sole owner** of:

- interactivity attributes: `inert`, `aria-hidden`;
- visual `display` state;
- the visual exit resource: the `data-motion="closing"` marker, a bounded
  fallback timer, and the `animationend` listener;
- exit cancellation, stale-safe completion, and idempotent cleanup;
- reduced-motion handling (delegates to `matchMedia` / computed style).

It explicitly **does not** own engine state, active/selected identity, public
events, keyboard interpretation, rendering, or async data.

Constructor collaborators are narrow and explicit —
`{ popup, isSemanticallyClosed, maxExitDurationMs? }` — and it **never** receives
the `EnhancedSelect` instance, so it holds no back-reference into a possibly
disconnected component.

Public API: `presentOpen()`, `beginExit(immediate)`, `hideImmediately()`,
`cancelExit()`, `isExitPending()`, `isClean()`.

Key correctness properties:
- **Stale-safety**: `finishExit()` no-ops unless the popup is still semantically
  closed AND still carries the closing marker — a late `animationend`/timer from
  a superseded close can never hide a freshly reopened popup.
- **Bounded**: a timer (`duration + 34ms` grace, capped at 10s) guarantees
  completion even if `animationend` never fires (e.g. animation canceled).
- **Composite animations**: descendant `animationend` is ignored; multi-timeline
  composite animations wait for the bounded timer rather than the first timeline.

### 2.2 `EnhancedSelect` rewiring — `packages/core/src/components/enhanced-select.ts`

Net **−67 lines** (7679 → 7612). Integration points:

| Location | Before | After |
|---|---|---|
| fields | `_dropdownExitTimer`, `_onDropdownExitAnimationEnd` | `_popupPresentation: PopupPresentation` |
| constructor | — | construct subsystem with `isSemanticallyClosed: () => !this._state.isOpen` |
| `_handleOpen` | cancel exit + remove inert/aria-hidden + `display=block` | `this._popupPresentation.presentOpen()` |
| `_handleClose` | `_beginDropdownExit(...)` | `this._popupPresentation.beginExit(reason === 'disconnect' \|\| !this.isConnected)` (after `_runEngineEffects`, order preserved) |
| `disconnectedCallback` | cancel + `display=none` + inert + aria-hidden | `this._popupPresentation.hideImmediately()` |
| private methods | `_beginDropdownExit`, `_cancelDropdownExit`, `_finishDropdownExit`, `_getDropdownExitDurationMs` (~62 lines) | **deleted** (owned by subsystem) |

No behavior was relocated outside the presentation boundary; the engine remains
authoritative for open/closed state and ARIA derivation/effects were already
funneled through `applyAccessibilityEffects` (strengthened, not forked).

## 3. Behavioral contract (verified)

Matrix from `evidence/02-step3-contract.md`, all covered by tests:

- **A. DOM lifecycle**: open → `display:block`, interactive; close → stays
  `display:block` with `data-motion="closing"` while noninteractive; finish →
  `display:none`, marker cleared.
- **B. ARIA timing**: `inert`+`aria-hidden` applied at **logical** close (before
  any animation); combobox `aria-expanded` flips to `false` at logical close;
  reopened during exit restores interactivity.
- **C. Exit invalidation**: reopening cancels the pending exit; a stale
  `animationend`/timer cannot hide a reopened popup.
- **D. Descendant safety**: `animationend` from descendants is ignored.
- **E. Cleanup/idempotency**: repeated close during exit emits one `close`;
  disconnect releases all resources (`isClean()` true); open/close cycles leave
  no residual state.
- **F. Sibling auto-close**: opening a sibling closes the other first (it enters
  a noninteractive exit), then self opens.

## 4. Tests added / adapted

| File | Type | Count | Result |
|---|---|---|---|
| `packages/core/tests/dropdown-exit-animation.spec.ts` (adapted) | jsdom | 8 | pass |
| `packages/core/tests/w1-r4b-popup-presentation-ownership.spec.ts` (new) | jsdom | 15 | pass |
| `packages/core/tests/w1-r4b-popup-presentation-unit.spec.ts` (new) | jsdom unit | 8 | pass |
| `tests/e2e/scenarios/w1-r4b-popup-presentation.spec.ts` (new) | real Chromium | 6 | pass |
| `tests/performance/w1-r4b-popup-presentation-bench.spec.ts` (new) | perf | 1 | pass |

**Adaptation rationale (dropdown-exit-animation.spec.ts):** the extracted module
renamed the internal duration hook `_getDropdownExitDurationMs` → `getExitDurationMs`.
The pre-existing test spied the old name; the fix retargets the 3 spy sites to
`getExitDurationMs` on the `_popupPresentation` instance. **No assertion was
weakened** — only the internal hook location moved with the owned code.

## 5. Full qualification (Step 10)

| Gate | Result | Baseline |
|---|---|---|
| core unit (`vitest --config packages/core/vitest.config.ts`) | **82 files / 1224 passed / 1 skipped** | 80 / 1201 / 1 (+2 files, +23 tests) |
| data-loading unit | **48 / 48 passed** | 48 |
| SSR import-safety | **10 / 10 passed** | 10 |
| contracts (`tests/contracts`) | **73 passed / 6 skipped** | 73 / 6 |
| lint (`eslint .`) | **0 errors, 6 warnings** | 0 errors, 6 pre-existing warnings |
| tsc (`--noEmit`, core) | **53 errors, 0 in R4B files** | 53 (verified identical on pristine W1-R3B worktree) |
| `ws:build:core` | **PASS** | PASS |

`coreBundle.ts` was regenerated by the full build and **restored** (never staged).

## 6. Performance (Step 11)

Real Chromium, UMD-driven, p50/p95 per operation (see `evidence/04-step11-perf.md`):

| workload (per-op ms) | baseline p50 | R4B p50 | Δ |
|---|---:|---:|---:|
| open/close cycle | 24.51 | 24.58 | +0.3% |
| reopen-during-exit | 26.20 | 26.23 | +0.1% |
| mount/unmount | 7.68 | 6.90 | −10% (faster) |

Differences are within run-to-run noise. No regression.

## 7. Compliance

- Reused existing engine/effects infrastructure; no new accessibility engine, no
  `DefaultSelectEffectRunner` replacement, no generic `PopupManager`/DI framework.
- Extracted subsystem owns real resources (timer + listener + marker), not merely
  relocated lines.
- No public API, event, or ARIA-semantics change; `coreBundle.ts` untouched.
- Excluded areas unchanged: state machine, keyboard-intent design, reconciliation,
  rendering, virtualization, async, adapters.
- All work local; no push/merge/rebase/tag/version-bump/publish; Core stays 1.23.3.

## 8. Evidence index

`docs/architecture/recovery/w1-r4b/evidence/`
- `00-baseline.txt` — baseline blobs, line counts, suite baseline, Risk-7 check.
- `01-step2-inspection.md` — ownership classification.
- `02-step3-contract.md` — 16-scenario behavioral matrix.
- `03-steps4-9-evidence.md` — module + rewiring + tests.
- `04-step11-perf.md` — perf/resource evidence.
- `perf-w1-r4b.json`, `perf-w1-r4a-baseline.json` — raw perf output.
