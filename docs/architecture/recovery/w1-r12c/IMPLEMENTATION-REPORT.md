# W1-R12C — Busy Presentation Ownership & Architectural Consolidation

**Parent:** `c2896d1` (R12B, pointer-interaction NOT APPLICABLE)
**Scope:** Residual presentation ownership (busy presentation) + open-time
snapshot audit (C5) + responsibility-budget consolidation (C6).
**Core version:** 1.23.3, LOCAL ONLY.

## 1. Decision

The busy presentation is **extractable** and is now owned by a dedicated
`BusyPresentationOwner` (`packages/core/src/components/enhanced/busy-presentation.ts`).
R11C classified the busy presentation cluster as "COHERENT, extractable
(candidate)"; the directive permits a busy-presentation owner that **derives and
applies visible effects** but does **not** own request/snapshot/render/selection
authority.

The extracted slice is the *deferred min-display-time visible state machine*:

- fields `visible`, `startedAt`, `generation`, `hideTimer` (the former
  `_busyPresentation*` fields, one-for-one);
- `begin()` / `sync()` / `cancel()` (the former `_beginBusyPresentation` /
  `_syncBusyPresentation` / `_cancelBusyPresentation` bodies, ported faithfully);
- the private `clearHideTimer()` (the former `_clearBusyPresentationHideTimer`).

It derives from injected effects (`isBusy` = engine authority, `isEnabled` +
`minimumDisplayTime` = config) and applies effects through `requestRender`,
`onHideCompleted`, and `onCancel`. It injects the component's existing
`_setLifecycleTimeout` / lifecycle-timer set via `scheduleTimeout` / `clearTimeout`,
so timer ownership is unchanged.

### Deliberately NOT moved (stay in `EnhancedSelect`)

- render-owned bucket DOM: `_busyBucket`, `_busyBucketContentObserver`,
  `_createBusyBucket`, `_appendBusyBucket`, `_syncBusyBucketContent`,
  `_clearBusyBucketContentObserver`, `_hasAccessibleBusyContent`;
- render scheduling (`RenderScheduler`) and the option render plan — the owner's
  `requestRender` calls the component's `_renderOptions`;
- request / snapshot / selection authority (`_state.isBusy` is read, never written).

This keeps a single visible-effect boundary: the component owns the DOM, the
owner owns the timing/derivation state machine, and the engine owns logical busy.

## 2. Wiring

`EnhancedSelect` constructs `_busyPresentation = new BusyPresentationOwner({...})`
next to the other subsystem owners. All former call sites now route to it:

- `AcknowledgedRequestDeps` closures (`syncBusyPresentation` / `beginBusyPresentation`
  / `cancelBusyPresentation` / `busyPresentationVisible`) → owner methods/getter;
- `_setBusy(true)` → `this._busyPresentation.begin()`;
- `disconnectedCallback` → `this._busyPresentation.cancel()`;
- `_renderOptions` head → `this._busyPresentation.sync()`;
- render reads (`_renderOptions` bucket append) → `this._busyPresentation.visible`.

`_clearBusyBucketContentObserver` remains a component method (render-owned) and is
invoked via `onHideCompleted` / `onCancel`. The former `_appendBusyBucket`'s
`startedAt` stamp was removed: `begin()` always stamps `startedAt`, so the stamp
was redundant (verified behaviorally identical).

## 3. Gates

| Gate | Baseline (c2896d1) | R12C | Result |
|------|--------------------|------|--------|
| core unit | 101 files / 1465 / 1 skip | 102 files / 1477 / 1 skip | +1 file, +12 tests |
| data-loading | 48 | 48 | identical |
| ssr | 10 | 10 | identical |
| contracts | 73 / 6 | 73 / 6 | identical |
| root tsc | 31 errors | 31 errors | identities identical |
| core tsc | 53 errors | 53 errors | identities identical |
| lint | 0 / 6 | 0 / 6 | identical |
| build (6 pkgs) | clean | clean | clean |

Tests added: `packages/core/tests/w1-r12c-busy-presentation.spec.ts` (12 cases pinning
begin/sync/min-display hold/generation guard/disable/cancel/onHideCompleted and the
non-finite-minimum edge). `busy-bucket-customization.spec.ts` cancellation call
re-targeted from the removed private `_cancelBusyPresentation` to
`_busyPresentation.cancel()`. Evidence: `evidence/03-gates.txt`, `00-*-tsc-ids.txt`.

## 4. End-to-end (real Chromium, aliased Vite, R12C worktree build)

Full vanilla-chromium suite: 4 failed / 137 passed / 5 skipped — the same
pre-existing, parallelism-sensitive set recorded for the R12A/R12B baselines.
Tooltip spec 19/19. Pre-existing proven by running the two `basic-selection`
failures against the **parent `c2896d1` build** (identical failures), and by the
option-hover/virtualization specs passing serially at `workers=1`.
See `evidence/05-e2e-baseline-vs-r12c.txt`.

## 5. Performance parity (real Chromium, UMD)

| Workload | Baseline (c2896d1) | R12C |
|----------|--------------------|------|
| begin (ms/sample) | 0.0001 | 0.0001 |
| sync (ms/sample) | 0.00005 | 0.00005 |

Identical to timer resolution across repeated runs. See `evidence/06-perf-*.json`.

## 6. Mutation probes

8 probes against `BusyPresentationOwner`; **8/8 decisive kills, 0 equivalent
survivors**. M4 (generation guard) initially survived because every
`begin()`/`cancel()` clears the hide timer; a discriminating queued-stale-timer
test was added, closing the gap, and the probe is now KILLED. Full detail in
`evidence/04-mutation.txt`.

## 7. Open-time snapshot ownership audit (C5)

Three open-session snapshot fields (`_selectedOptionsSelectionAtOpen`,
`_selectedOptionsConfigAtOpen`, `_scrollToSelectedConfigAtOpen`) are captured at
one open edge, consumed only by the render plan to freeze ordering/placement, and
cleared/re-captured per open session. Assessment: **open-session-scoped read
mirror, not an authority; extraction NOT warranted.** Full analysis in
`evidence/07-open-time-snapshot-audit.txt`.

## 8. Responsibility budget (C6) / diminishing returns

`enhanced-select.ts`: 5610 → 5567 lines (−43); new `busy-presentation.ts`: 127 lines.
The net move is modest because the extracted state machine is small and its
render-owned collaborators (bucket DOM, observer, render scheduling) correctly stay
in the component. Across R12 (A/B/C) the residual presentation clusters named in
the R11C budget are now resolved:

- tooltip → owned by `ChipPresenter` (R12A);
- pointer interaction → NOT APPLICABLE (R12B; shared suppression state);
- busy presentation → owned by `BusyPresentationOwner` (R12C);
- open-time snapshots → audited, retained ambient (R12C).

Remaining `EnhancedSelect` size is concentrated in legitimate, already-delegated
orchestration (engine bridge, render plan assembly, registry/view facades, custom
renderer integration) and thin facades over owned subsystems. Further extraction
would cross spurious boundaries (shared suppression booleans, render-owned DOM) or
create single-session-scoped owners — diminishing returns.

## 9. Remaining / outstanding debt

- Pre-existing e2e flakes (basic-selection close/keyboard under load) are unrelated
  to R12 and out of scope for this directive.
- Pre-existing root/core tsc errors are unchanged in identity.
- No push/publish performed.
