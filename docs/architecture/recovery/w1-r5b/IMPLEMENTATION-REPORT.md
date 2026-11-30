# W1-R5B — DOM Realization & Render Scheduling Ownership

**Commit subject:** `refactor(core): isolate DOM realization and render scheduling`
**Parent:** W1-R5A (`b298517`, "refactor(core): extract deterministic render planning")
**Scope:** W1-R5B only. No public API/type/flag/default change. Guarded virtualization stays private (W1-R5C). No adapter/release/bundle change.

> Per program rule, this report does not embed its own commit SHA; the W1-R5B commit hash is reported out-of-band.

## 1. Objective
Extract two remaining concerns out of the monolithic `enhanced-select.ts` without changing observable behavior:
- **B3 — DOM realization:** the pure construction/normalization of option and group-header DOM.
- **B4 — Render scheduling:** the render-cycle identity / supersession bookkeeping that prevents stale DOM from being published.

Both are now deterministic, unit-testable modules; the component delegates and keeps interaction/lifecycle wiring.

## 2. What changed

### New modules
| File | Lines | Responsibility |
|------|-------|----------------|
| `packages/core/src/components/enhanced/dom-realizer.ts` | 117 | `buildGroupHeader(group, index, {renderer?, customClassName?})` and `decorateBuiltInOption(option, {index, value, …classes, direction, selected, active, disabled})`. Constructs/normalizes group headers and applies the built-in option decoration contract (`part="option"`, `dir`, `data-index`/`data-value`/`data-sm-index`/`data-sm-value`, `data-sm-selectable`, state classes). **Binds no listeners.** |
| `packages/core/src/components/enhanced/render-scheduler.ts` | 136 | `RenderScheduler` class: `current`/`completed` getters, `isCurrent(id)`, `begin()→{id,previousId}`, `waitFor(id)`, `complete(id, completed)`, `resolvePending(completed, beforeId)`, `reset()`, `pendingCount`. Owns the render-cycle waiter/timeout machinery (default waiter timeout 120s). |

### Component rewiring (`packages/core/src/components/enhanced-select.ts`)
- `enhanced-select.ts`: **7549 → 7490 lines** (net **−59**); diff vs parent `+32 / −91`.
- `_renderOptions` group-header block → `buildGroupHeader(...)`; `_renderSingleOption` built-in decoration block → `decorateBuiltInOption(...)`. Custom-renderer normalization (`_normalizeCustomOptionElement`) intentionally remains in the component (coupled to element-reuse tracking maps).
- Replaced four render-cycle fields (`_renderCycleId`, `_completedRenderCycleId`, `_renderCycleWaiters`, `_renderCycleWaiterTimeouts`) with `private _renderScheduler = new RenderScheduler();`. The three cycle methods delegate; `disconnectedCallback` calls `reset()`; `_renderOptions` uses `begin()` + `isCurrent()` guards. All direct `_renderCycleId`/`_completedRenderCycleId` references eliminated.

## 3. Behavior preserved (gates)
- **G4/G5:** DOM construction centralized; supersession guarded by `isCurrent` — stale cycles never publish.
- **G6:** default (non-guarded) path unchanged — verified identical browser + perf behavior vs R5A (see B7/B8). Guarded virtualization untouched and private.
- **G9:** lifecycle reset on disconnect; no orphaned waiters/timers.

## 4. New tests
| File | Tests | Result |
|------|-------|--------|
| `packages/core/tests/w1-r5b-render-scheduler.spec.ts` | 12 | pass |
| `packages/core/tests/w1-r5b-dom-realizer.spec.ts` | 8 | pass |
| `packages/core/tests/w1-r5b-render-execution.spec.ts` (12 race/lifecycle scenarios) | 12 | pass |
| **R5B unit total** | **32** | **32 pass** |

Component-level scenarios: full mount (not bounded), chunk no-omit/no-dup/order, two-quick-renders supersession, filtering-while-pending, dataset replacement, disconnect-before-completion, reconnect, grouped order (`setGroupedItems`), selected-first, multi-instance isolation, custom-renderer node-reuse (no duplicate mount/listeners), custom-renderer replace.

## 5. Real-browser (B7) — Chromium
`tests/e2e/w1-r5b/playwright.config.ts` + `tests/e2e/scenarios/w1-r5b-render-execution.spec.ts` (10 tests, standalone UMD via `W1R5B_UMD`).
- **R5B build: 10/10 pass.** **R5A baseline UMD: 10/10 pass** (identical set → no observable browser change).
- Evidence: `evidence/02-stepB7-r5b-browser.txt`, `evidence/03-stepB7-r5a-baseline-browser.txt`, `evidence/04-stepB7-browser-qualification.md`.

## 6. Performance (B8) — Chromium
`tests/performance/w1-r5b-perf.config.ts` + `w1-r5b-render-execution-bench.spec.ts` (`W1R5B_PERF_UMD` / `W1R5B_PERF_OUT`).
| Workload (p50 ms) | R5B | R5A baseline |
|-------------------|-----|--------------|
| initial N=100 / 500 / 1000 / 2000 | 6.30 / 94.3 / 192.4 / 387.6 | 6.50 / 93.9 / 192.4 / 387.9 |
| repeated filter p50/p95 | 3.70 / 113.7 | 4.00 / 113.9 |
| dataset replacement p50/p95 | 66.5 / 67.3 | 66.4 / 68.2 |
| shadow DOM nodes N=100…2000 | 117 / 517 / 1017 / 2017 | identical |
- Mount is **linear** (~0.19 ms/item) → no super-linear scheduling overhead. DOM nodes = **N + 17** → full mount, **not** memory-bounded virtualization.
- Evidence: `evidence/perf-w1-r5b.json`, `evidence/perf-w1-r5a-baseline.json`, `evidence/05-stepB8-performance.md`.

## 7. Verification gates (G10)
| Gate | Result |
|------|--------|
| Core unit suite | **86 files / 1273 passed / 1 skipped** (parent R5A: 83/1241/1; +3 files/+32 tests all green) |
| Data-loading | 48/48 |
| SSR | 10/10 |
| Contracts | 73/6 |
| `tsc` root (`tsconfig.json`) | **31** (baseline) — zero errors reference R5B files |
| `tsc` core (`packages/core/tsconfig.json`) | **53** (baseline) — zero errors reference R5B files |
| Lint | **0 errors / 6 pre-existing warnings** |
| `ws:build:core` | exit 0; `coreBundle.ts` untouched |

Only R5B source/test/doc/e2e/perf files are staged (explicit paths; `node_modules` symlink is not tracked).

## 8. Out of scope / next
- Guarded virtualization lifecycle isolation remains W1-R5C (next, automatic). Public surface, defaults, config types, adapters and bundles are unchanged by W1-R5B.
