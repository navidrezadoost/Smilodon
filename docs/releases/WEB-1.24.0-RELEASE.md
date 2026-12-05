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

- **`option-reopen-active-state:192` (WebKit) — intermittent projection flake (pre-existing).**
  On clean runs the keyboard-**Tab**-reopen sequence projects `aria-activedescendant` in ~1.7 s
  and the test passes; under 2-worker contention the projection occasionally lags past 5 s and
  the test fails, as it also does intermittently on **baseline `818e50b`**. `activeKey` is always
  correct and all ~25 other `option-reopen` WebKit cases pass. An `expect.poll` settlement was
  tried and **reverted** (it did not change the outcome); the original single-read assertion is
  retained. On the corrected head `eb824e7` this identity passed on WebKit in the combined run.
- **`option-reopen-active-state:367` (WebKit) — settled.** The custom-rendered pointer-select
  colour assertion is read through `expect.poll` (thresholds/assertion unchanged); it passes on
  WebKit and on Chromium/Firefox.
- The **combined 2-worker `build-and-test` E2E** has a **baseline flake floor of ~5** on
  byte-identical specs: the baseline and the first candidate run each reported ~5 failed /
  ~1012 passed / 15 skipped with a rotating set, while the corrected candidate head `eb824e7`
  reported **2 failed / 1015 passed** (only the two pre-existing Firefox intermittents below).
  The failing **set rotates** among `group-loading-style-customization:159`
  (Firefox), `react-adapter:754` (Firefox), `latest-chip-scroll:185` (WebKit),
  `selected-label-tooltip:253` (WebKit), `chip-enter-exit-animation:174` (Firefox), and
  `chip-removal-scroll:200` (WebKit). These pass in the dedicated per-adapter jobs and in
  isolated local Chromium/Firefox runs. The full baseline-vs-candidate matrix is in
  [Package B evidence §8d](../architecture/143-169-package-b-browser-stability.md).
- **Phase 4 Performance Baseline** — the failing job is the **lifecycle/memory certification
  (pinned Chromium 156)** on the host Chromium 147 build (three lifecycle assertions,
  `phase-4-lifecycle-attribution:700`, `phase-4-lifecycle-owner-attribution:175`,
  `phase-4-lifecycle-stress:536`). This is **pre-existing** (identical on runs that predate
  Package B) and **not waived**; the Chromium browser performance baseline job succeeds.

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
