# W1-R12 — Consolidated Report
## Residual Presentation Ownership & Interaction Consolidation

**Core version:** 1.23.3 · **State:** LOCAL ONLY (no push/publish)
**Parent (required):** `5064844` (W1-R11 consolidated)
**Increments:** R12A → R12B → R12C (sequential; each gate-green before advancing)

## 1. Commit chain

| Step | Commit | Subject |
|------|--------|---------|
| parent | `5064844a50f177367748b8c21469bd372e149821` | docs(recovery): consolidate W1-R11 and publish review bundle |
| R12A | `933c6330f5254dc010aec636487b43c1ecddf45b` | refactor(core): consolidate selected-label tooltip ownership |
| R12B | `c2896d1` | test(core): characterize pointer-interaction ownership (W1-R12B NOT APPLICABLE) |
| R12C | `a55d31e` | refactor(core): consolidate busy presentation ownership |

## 2. Increment outcomes

### R12A — Selected-label tooltip ownership (APPLICABLE, extended existing owner)
Rather than adding a `TooltipController`, the tooltip state machine was moved
into the existing `ChipPresenter` (`selected-presentation.ts`), which R10B already
referenced via its exit effects and had explicitly deferred. The presenter now owns
trigger tracking, show/hide/position/dismiss, deferred-hide timer, resize
observation, measure scheduling, and `aria-describedby` sync. `enhanced-select.ts`
5845→5610; `selected-presentation.ts` 387→750. +2 tests (dismissed re-show guard,
off-viewport suppression). Mutation: 6 decisive, 2 proven-equivalent.

### R12B — Pointer-interaction execution ownership (NOT APPLICABLE)
No controller. Pointer handlers are `InteractiveEventBinding` listener bodies that
dispatch engine/presentation intents and share suppression state (`_suppressBlurClose`,
`_suppressNextOpenClick`, `_multiScrollDrag`) with blur/click/keyboard paths — the
spurious boundaries the directive forbids. Deliverable: 15 characterization tests
(`w1-r12b-pointer-interaction.spec.ts`). No source change.

### R12C — Busy presentation ownership (APPLICABLE, new owner) + consolidation
New `BusyPresentationOwner` (`busy-presentation.ts`, 127 lines) owns the deferred
min-display-time visible state machine (`visible`/`startedAt`/`generation`/`hideTimer`
+ `begin`/`sync`/`cancel`), deriving from injected effects and applying via
`requestRender`/`onHideCompleted`/`onCancel`. Render-owned bucket DOM/observer,
render scheduling, and logical busy remain with their existing authorities.
`enhanced-select.ts` 5610→5567. +12 state-machine tests. Mutation: 8/8 decisive,
0 equivalent. Includes the C5 open-time snapshot audit and C6 budget analysis.

## 3. Ownership map (before → after across R12)

| Responsibility | Before R12 | After R12 |
|----------------|-----------|-----------|
| Selected-label tooltip state machine | inline in `EnhancedSelect` | `ChipPresenter` |
| Pointer interaction dispatch + suppression | inline handlers | inline handlers (NOT APPLICABLE — shared state) |
| Busy presentation visible machine | inline `_busyPresentation*` | `BusyPresentationOwner` |
| Busy bucket DOM + observer + render | `EnhancedSelect` | `EnhancedSelect` (unchanged) |
| Logical busy / request authority | engine + R6 controller | engine + R6 controller (unchanged) |
| Open-time snapshots | `EnhancedSelect` | `EnhancedSelect` (audited, retained) |

## 4. LOC

| File | R11 end | R12 end | Δ |
|------|---------|---------|---|
| `enhanced-select.ts` | 5845 | 5567 | −278 |
| `selected-presentation.ts` | 387 | 750 | +363 |
| `busy-presentation.ts` | — | 127 | +127 |

Net across component + two owners: −278 + 363 + 127 (relocation, not growth of logic).

## 5. Dependency graph (owners consuming the component / engine)

```
EnhancedSelect
 ├─ SelectEngineBridge            (engine authority: open/active/selected/busy-state)
 ├─ AcknowledgedRequestController (R6: request/snapshot) → busyPresentation closures
 │      └─→ BusyPresentationOwner (R12C) ── visible ─→ _renderOptions
 ├─ ChipPresenter                 (R10B + R12A tooltip) ──→ tabIndex/aria on chips
 ├─ OpenSelectedScrollController  (R11A)
 ├─ NavigationExecutor            (R11B)
 ├─ PopupPresentation / PopupGeometryCoordinator (R4B/R10C)
 ├─ ConnectionLifecycle / InteractiveEventBinding / ConfigurationLifecycle (R9)
 └─ RenderScheduler (R5B) — render plan is component-owned
```

The two R12 owners are visible-effect/derivation seams only; neither holds
request, snapshot, render-scheduling, or selection authority.

## 6. Remaining responsibility budget (C6) / diminishing returns

The R11C residual clusters are resolved as follows: tooltip → owned (R12A);
pointer interaction → NOT APPLICABLE (R12B); busy presentation → owned (R12C);
open-time snapshots → audited, ambient (R12C). Remaining `EnhancedSelect` volume is
legitimate delegated orchestration and thin facades over owned subsystems. Further
extraction would cross spurious boundaries (shared suppression booleans,
render-owned DOM) or create single-session-scoped owners — diminishing returns.

## 7. Regressions, mutation, performance, resource lifecycle

- **Deterministic gates (R12C final):** core unit 102 files / 1477 passed / 1 skipped;
  data-loading 48; SSR 10; contracts 73/6; root tsc 31 & core tsc 53 identities
  unchanged; lint 0/6; build clean (6 pkgs).
- **Browser (real Chromium):** full vanilla-chromium 4 failed / 137 passed / 5 skipped
  — the pre-existing, parallelism-sensitive set; tooltip 19/19. Pre-existing failures
  proven against the parent build.
- **Mutation:** R12A 6 decisive / 2 equivalent; R12C 8/8 decisive.
- **Perf parity:** R12A show/refresh within noise; R12C begin/sync identical to timer
  resolution across repeats.
- **Resource lifecycle:** the busy owner's hide timer uses the component lifecycle
  timer set (`_setLifecycleTimeout`) and is cleared on `begin`/`cancel`; the component
  clears the bucket observer via `onHideCompleted`/`onCancel`. Tooltip observation is
  disconnected in `disconnectedCallback` (R12A).

## 8. Open-time snapshot ownership assessment (C5)

`_selectedOptionsSelectionAtOpen`, `_selectedOptionsConfigAtOpen`,
`_scrollToSelectedConfigAtOpen` are open-session-scoped read mirrors captured at one
open edge, consumed only by the render plan, cleared/re-captured per session.
Extraction NOT warranted (single-session lifetime; no shared logic). See
`w1-r12c/evidence/07-open-time-snapshot-audit.txt`.

## 9. Outstanding debt

- Pre-existing e2e flakes (basic-selection close/keyboard under load) — unrelated to R12.
- Pre-existing root/core tsc errors — identities unchanged.

## 10. Recommended next decision

The residual presentation ownership named for W1-R12 is complete. Further
presentation extraction is assessed as diminishing returns (§6). Any next increment
(W1-R13) is **not authorized** by this directive; a new directive should be issued
before proceeding.

## Archive

| Field | Value |
|-------|-------|
| Local archive worktree | `/tmp/smilodon-w1r12c` |
| Archive HEAD | `a55d31e` (R12C) + this consolidated-report commit |
| Physical archive | `/tmp/smilodon-w1r12-review-bundle.tar.gz` |
| Manifest | `w1-r12-review-bundle.sha256` |
| Chain | `5064844 → 933c633 → c2896d1 → a55d31e → <report commit>` |
| Verification | `sha256sum -c` over manifest entries |
