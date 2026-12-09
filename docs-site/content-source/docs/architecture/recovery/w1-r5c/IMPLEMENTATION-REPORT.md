# W1-R5C — Guarded Virtualization Lifecycle Isolation

**Commit subject:** `refactor(core): isolate guarded virtualization lifecycle`
**Parent:** W1-R5B `8e17e4164cd2c1ca56abebda5c62922f5421e591` ("refactor(core): isolate DOM realization and render scheduling")
**Scope:** W1-R5C only. Guarded virtualization stays PRIVATE and disabled by default. No public API/type/flag/default/adapter/bundle/version change. W1-R6 not begun.

> Per program rule, this report does not embed its own commit SHA; the W1-R5C hash is reported out-of-band.

## 1. Objective
Give guarded (private) virtualization a single explicit lifecycle owner without replacing the virtualizer, changing default rendering, or moving selection/active identity off the headless engine.

## 2. What changed

### New subsystem
`packages/core/src/components/enhanced/guarded-virtualization.ts` (513 lines) —
`GuardedVirtualizationController`. One explicit owner of:
- the `Virtualizer` instance + current `{startIndex,endIndex}` window;
- the options-container scroll listener;
- the per-option `ResizeObserver`;
- measurement generations + invalidation;
- the scheduled window-update RAF;
- top/bottom spacer geometry construction;
- teardown/disposal of every retained resource.

It **reuses** `Virtualizer` (`packages/core/src/utils/virtualizer.ts`, unchanged) and holds only
bookkeeping/lifecycle state. Dependencies are explicit and injected: options container,
render-plan readers (`getFilteredKeys`/`getFilteredIndex`/`getIndexToKey`), config reader
(`getEstimatedItemHeight`), `requestFrame`/`cancelFrame`, `onRequestRender`, `onGuardedScroll`.
`Virtualizer` calculations (computeWindow/updateWindow/cumulativeOffset/scrollToKey/measureItem)
are invoked verbatim — no reimplementation.

### Component rewiring (`packages/core/src/components/enhanced-select.ts`)
- 7490 → **7220 lines**; diff vs parent `+92 / −362`.
- Replaced the ~15 guarded lifecycle fields with `private _guarded = new GuardedVirtualizationController({...})`.
- The ~18 microstate-only methods now delegate to the controller. Render-pipeline coupling
  (rewriting `_renderPlan`, scroll capture/restore around the DOM rebuild, spacer *append* into
  the freshly-cleared container, empty/busy/load-more, accessibility sync) stays in the component.
- The scroll listener routes through `onGuardedScroll` → `_scheduleGuardedVirtualWindowUpdate`
  (preserves the established scheduling seam).
- Compatibility accessors (`_guardedVirtualizer`, `_guardedVirtualWindow`, `_guardedVirtualWindowRafId`,
  `_guardedOptionResizeObserver`, `_guardedScrollListenerAttached`) expose the single-owned state
  under historical private names so the existing lifecycle/race suite keeps asserting the same
  facts — state is NOT duplicated.

## 3. Private activation preserved (C4)
- Activation (`_guarded` requested = true) happens only in `updateWindow()`, reachable only via the
  component's private `_updateGuardedVirtualWindow`, which product code never calls — tests only.
- The guarded module is NOT exported from any public barrel; no config type/flag/`virtualize`
  semantic/default changed. No auto-enable for large datasets.

## 4. Geometry & identity (C5)
- All offset/window/spacer/measurement math moved verbatim. Controller reads identity only via
  injected deps; it owns no selection/active state. Engine remains authoritative.
- "Registered key never treated as mounted without a DOM target": mounted keys are derived from
  DOM; `materializeKey` returns true only after a re-render creates the target.

## 5. Tests (C6)
New `packages/core/tests/w1-r5c-guarded-virtualization.spec.ts` — 12 tests (all pass):
repeated activation/teardown; scroll coalescing + disconnect cancel; ResizeObserver create/dispose;
dataset replacement; filtering; distant-key materialization (true ⇒ DOM target exists); unmounted-key
non-mounting; selected-first identity; multi-instance isolation; custom-renderer invalidation;
disconnect/reconnect cleanup; private/disabled-by-default.
Mutation probes (restored byte-identical, sha256 `7ba1ce7c…`): M1 (skip listener removal) → 4 fail;
M2 (don't record window) → hang (offenders detected); M3 (leak instance/observer) → 23 fail.
Existing guarded integration suite (104 tests) retained unchanged.

## 6. Performance (C7) — Chromium, R5C vs R5B parent
Default full mount within noise (1000: 191.1 vs 192.1 ms; 10k: 2201.7 vs 2202.3 ms; identical node
counts). Guarded bounded window: after scroll sweep holds a fixed ~5 rows / 337 shadow nodes at
N=1k/10k/100k (vs default 1017/10017/41857); planning sub-2ms at 100k; window update <1ms at 100k.
No material regression. Not a speed claim — default full-mounts, guarded bounds; distinct behaviors.

## 7. Regression gates (C8) — vs parent 8e17e41
| Gate | Result |
|------|--------|
| Full build | exit 0 (coreBundle restored) |
| Core unit | **87 files / 1285 passed / 1 skipped** (parent 86/1273/1; +1 file/+12 = new spec) |
| Data-loading | 48/48 |
| SSR | 10/10 |
| Contracts | 73 / 6 skipped |
| tsc root / core | **31 / 53** (baselines; zero new errors in new files) |
| Lint | 0 errors / 6 pre-existing warnings |
| Browser R5B / R4A / R4B / R3A on R5C UMD | 10/10, 10/10, 6/6, 9/9 |
Skips unchanged. Public APIs/events unchanged. Default rendering unchanged. Guarded bounded DOM verified.

## 8. Acceptance criteria
1. Original virtualizer reused ✔ (imported, unchanged). 2. One explicit lifecycle owner ✔.
3. Selection/active identity engine-owned ✔. 4. Default rendering unchanged ✔.
5. Geometry/mounted-key accounting correct ✔. 6. Observers/listeners/RAFs/measurements disposed ✔.
7. Browser + deterministic tests ✔. 8. No material perf regression ✔.
9. No public API/dep/version/adapter change ✔. 10. One focused local commit + reproducible evidence ✔.

## 9. Remaining risks / watchpoints
- The guarded activation seam is test-only; there is no product entry point, so guarded mode is
  not exercised in production flows (by design). Any future public activation must re-open a
  dedicated design review (W1-R6+).
- Spacer geometry is validated behaviorally (integration suite), not asserted in the synthetic
  perf sweep; a future change to spacer append ordering should add an explicit spacer assertion.
- Compatibility accessors preserve the private test contract; if the harness is migrated to
  `_guarded.*` in a later wave, the accessors can be removed.
