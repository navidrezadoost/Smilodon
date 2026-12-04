# Web Release Candidate — Core 1.24.0 and React 1.16.0

Status: **Candidate prepared; local combined qualification complete on available engines
(Chromium + Firefox); WebKit verification deferred to hosted CI; PR open (Draft); publication pending.**

- Baseline: `origin/main` at `818e50b4995dacf33380b9395fb2fd9c73d144f1`
- Branch: `release/web-1.24.0`
- Release worktree: prepared from the verified `818e50b` baseline.

## Scope

This candidate ships the reviewed, merged web changes from Package A (feature completion) and
Package B (browser-stability corrections), plus the Package C release-preparation work.
It is additive over the last published web release; no public API is removed.

### Added

- **Item presentation refresh & atomic dataset replacement for acknowledged pagination (Issue #144):**
  `select.refreshItemPresentation(resolve, { revision })` (Core `EnhancedSelect` + React typed
  `SelectHandle` forwarder) remaps labels/groups/disabled across the coordinator's cumulative
  accepted records in place, preserving identity, order, pagination, and selection. `revision` is
  required and must be monotonic; the resolver is synchronous. The async result is
  `applied` / `stale` / `invalid` / `unsupported` / `failed`.
- **`select.replaceDataSet({ items, initialPage, hasMore })`** (Core + React handle) atomically
  replaces the accepted dataset for a wholesale query/dataset change with an **explicit**
  `initialPage`, advancing the query generation so in-flight work completes as `stale` and
  retaining selection by identity (local-page mode only).
- Full contract: [Acknowledged pagination & presentation refresh](../ACKNOWLEDGED-PAGINATION.md);
  mock consumer: `packages/react/examples/LocalePresentationExample.tsx`.

### Fixed

- **Pointer blur-close race across the browser matrix (Package B, #143/#169):** Core now calls
  `preventDefault()` on the options-container `pointerdown` for primary-button option targets
  only, keeping focus on the input and removing the 150 ms blur-close / 150 ms suppress-window
  race. Non-option targets, secondary buttons, and touch pan-scroll are untouched. No public API
  change. See [Package B evidence](../architecture/143-169-package-b-browser-stability.md).
- **Horizontal chip-removal scroll correction (Issue #142):** reserves the exiting chip's laid-out
  width until the correction completes and moves the viewport to the nearest still-valid offset
  instead of letting it snap. Adds backward-compatible
  `multiSelectDisplay.scrollOnChipRemovalBehavior` (`'smooth'` default, `'auto'`); reduced motion
  forces the instant path.
- **Pointer selection no longer retains multi-select active state (Issue #143):** pointer-driven
  multi-select selection/deselection clears the engine's active key, so `activeIndex` projects
  `-1` and `aria-activedescendant` is absent while selected styling is kept. Keyboard and
  programmatic activation still establish the active option. No public API change.

### Integration requirements

- **Core peer for React is now `^1.24.0`.** This is a real, demonstrated requirement: the React
  `SelectHandle` declares `refreshItemPresentation` / `replaceDataSet` as required typed methods
  that import Core types (`PresentationRefreshOptions`, `PresentationRefreshResult`,
  `DatasetReplacement`, `DatasetReplacementResult`) that ship only in Core 1.24.0. Consumers on
  React 1.16.0 must resolve Core ≥ 1.24.0.
- Vue/Solid/Vanilla/Svelte stay on Core peer `^1.23.0`; that caret range already accepts 1.24.0
  and no breaking change requires an adapter bump. Those packages are **not** re-versioned in this
  candidate.

### Known limitations / deferrals

- Two WebKit-only `option-reopen-active-state` scenarios (`:192` ARIA active-descendant delay,
  `:367` CSS color-transition projection) are settled with bounded `expect.poll` wrappers; the
  assertions and their contracts are preserved. WebKit must be confirmed green in hosted CI.
- `latest-chip-scroll:185` (WebKit), `chip-enter-exit-animation:174` (Firefox),
  `group-loading-style-customization:159` (Firefox), and `react-adapter:754` (WebKit) are
  intermittent/historical residuals that pass locally on Chromium + Firefox; WebKit confirmation
  is delegated to hosted CI (3×).
- Phase 4 Performance Baseline lifecycle/memory certification (pinned Chromium 156) fails on the
  host Chromium 147 build with 3 lifecycle assertions. This is **pre-existing** (identical
  failures on workflow runs that predate the Package B changes) and is **not waived** here.
  The Chromium browser performance baseline job itself succeeded.

## Package release plan

| Package | Previous | Candidate | Action |
| --- | ---: | ---: | --- |
| `@smilodon/core` | `1.23.3` | `1.24.0` | Publish. Feature + fixes. |
| `@smilodon/react` | `1.15.0` | `1.16.0` | Publish. Handle forwarders; peer `@smilodon/core ^1.24.0`. |
| `@smilodon/vue` | `1.13.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/solid` | `1.13.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/vanilla` | `1.13.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/svelte` | `2.3.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/angular` | `1.13.0` | Excluded | Angular support discontinued. |
| `@smilodon/react-native` | `1.10.0` | Excluded | No native source change. |

The lockfile was updated with a minimal, hand-applied edit (root `version`, `packages[""]`
version, `packages/core` version, `packages/react` version, and the React Core-peer) to avoid npm
version drift; `npm ci --dry-run` passes.

## Local qualification summary (this candidate)

Host: Chromium + Firefox available; WebKit blocked locally (missing `libicu74`/`libflite1`).

| Gate | Result |
| --- | --- |
| Core unit tests | 106 files / 1545 passed, 1 skipped |
| Adapter contract tests (all) | 73 passed, 6 skipped |
| Core data-loading tests | 48 passed |
| Typecheck (root + core + angular) | pass |
| Lint | pass (0 errors; 6 pre-existing warnings in docs-site/scripts) |
| Workspace build (9 workspaces) | pass |
| Targeted e2e (#144, #142, #143, chip enter/exit, final-chip) Chromium+Firefox | 142 passed |
| Residual identities (group-loading + react-adapter) Chromium+Firefox | 44 passed |
| Issue #144 static-server public-flow fixture Chromium+Firefox | 16 passed |
| H.2G.16 assertion comparison | status PASS; digest `3b186209…dda3`; 1018/1018 expected; differenceCount 0; commandFailureCount 0 |
| H.2G.16 self-tests | 34 pass |
| Packed-consumer (Core 1.24.0 + React 1.16.0 tarballs) runtime | 14/14 pass |
| Packed-consumer TypeScript declaration resolution | pass (`tsc --noEmit`, strict, skipLibCheck:false) |

WebKit execution, Phase 4 Performance Baseline lifecycle/memory, and hosted certification gates
are confirmed only via CI after the Draft PR is opened. No merge, tag, publish, or issue closure
occurs in this package.
