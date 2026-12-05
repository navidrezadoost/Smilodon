# Web Release — Core 1.24.0 and React 1.16.0

Status: **Published.** Core 1.24.0 and React 1.16.0 are published to the public npm
registry (`https://registry.npmjs.org/`) and verified with a public-registry consumer
smoke test. Release source commit: `8282154b9b418e6fb5220cedd31a2a48ad9c966b`.

- **Verified release source (published artifact source):** `8282154b9b418e6fb5220cedd31a2a48ad9c966b`
  (merge of PR #176 — the three lifecycle test corrections — onto `27d2db5`; production
  source identical to `27d2db5`).
- **Publication date:** 2026-12-05.
- **Registry:** `https://registry.npmjs.org/` (public npm). The GitHub Packages workflow was
  not used.
- **Release tags:** `v1.24.0` (Core 1.24.0), `v1.16.0` (React 1.16.0) — both annotated, both
  pointing at `8282154b9b418e6fb5220cedd31a2a48ad9c966b`.

## Scope

This release ships the reviewed, merged web changes from Package A (feature completion) and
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
- **Typed React imperative forwarding** — `SelectHandle` exposes the SM-144 methods with Core types.
- **Monotonic presentation revision coordination** — duplicate/lower revisions report `stale`;
  a newer valid revision is retained and eventually applied.
- **Safe handling of obsolete acknowledged requests** — a successful refresh invalidates in-flight
  work under the prior presentation epoch (completions resolve `stale`, never overwrite).

### Fixed

- **Horizontal chip-removal scroll correction (Issue #142):** reserves the exiting chip's laid-out
  width until the correction completes and moves the viewport to the nearest still-valid offset
  instead of letting it snap. Adds backward-compatible
  `multiSelectDisplay.scrollOnChipRemovalBehavior` (`'smooth'` default, `'auto'`); reduced motion
  forces the instant path.
- **Pointer selection no longer retains multi-select active state (Issue #143):** pointer-driven
  multi-select selection/deselection clears the engine's active key, so `activeIndex` projects
  `-1` and `aria-activedescendant` is absent while selected styling is kept. Keyboard and
  programmatic activation still establish the active option. No public API change.
- **Pointer blur-close race across the browser matrix (Package B, #143/#169):** Core calls
  `preventDefault()` on the options-container `pointerdown` for primary-button option targets
  only, keeping focus on the input and removing the 150 ms blur-close / 150 ms suppress-window
  race. Non-option targets, secondary buttons, and touch pan-scroll are untouched. No public API
  change. See [Package B evidence](../architecture/143-169-package-b-browser-stability.md).
- Selected-label consistency across locale changes; acknowledged pagination continuity during
  presentation refresh; cross-browser geometry and tooltip qualification.

### Compatibility

- Core: **1.24.0**
- React: **1.16.0**
- React Core peer: **`^1.24.0`** (the React `SelectHandle` imports Core types that ship only in
  Core 1.24.0; consumers on React 1.16.0 must resolve Core ≥ 1.24.0).
- Vue / Solid / Vanilla / Svelte remain on Core peer `^1.23.0`, which already accepts 1.24.0;
  those adapters are **not** re-versioned in this release.

| Package | Previous | Published | Action |
| --- | ---: | ---: | --- |
| `@smilodon/core` | `1.23.3` | `1.24.0` | Published. Feature + fixes. |
| `@smilodon/react` | `1.15.0` | `1.16.0` | Published. Handle forwarders; peer `@smilodon/core ^1.24.0`. |
| `@smilodon/vue` | `1.13.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/solid` | `1.13.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/vanilla` | `1.13.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/svelte` | `2.3.0` | Unchanged | `^1.23.0` peer already accepts 1.24.0. |
| `@smilodon/angular` | — | Excluded | Angular support discontinued. |
| `@smilodon/react-native` | — | Excluded | No native source change. |

### Known limitations

- **Presentation refresh and dataset replacement currently support acknowledged local-page
  pagination only.** Remote/hybrid search and cursor pagination are rejected as `unsupported`.
- **Legacy `setItems`/`setGroupedItems` do not synchronize acknowledged cumulative pagination
  state** — they rebuild the registry from their argument only and do not touch the coordinator's
  cumulative accepted set. Use `replaceDataSet` / `refreshItemPresentation` for coherent changes.
- **Firefox runtime contrast switching remains limited.**
- **Intermittent animation and scroll qualification exceptions remain documented** (E-1 through
  E-4 below).
- **WebKit can exhibit delayed `aria-activedescendant` projection during keyboard reopening**
  (E-5 below).
- **Complete accessibility conformance is not claimed.** The combined browser suite is **not**
  entirely green (see exceptions).

## Published artifacts

| Package | Version | SHA-256 | npm integrity |
| --- | ---: | --- | --- |
| `@smilodon/core` | 1.24.0 | `ed5ab4cc3f358e36310834b24be112d5755d0623210c6949e16775f950ee98bb` | `sha512-V+LMvQ+2PawsEpks7uhtRoUHBRbPsHe4/N0ghTi8BoZrlm3ubCp2VoQELFKc3Mn7yP9LyAshw7fBwGvsVqwEww==` |
| `@smilodon/react` | 1.16.0 | `61cf01b91b8762f91362703fe98dca1f0294b76f0b7ef95e095e5f86939d2968` | `sha512-gp7leUpi+hwN+QZi6JHuF7GeNYXzoWDpXytl6Z/zSdSgfoyRoqHYE4ge6vBJ6rK4yGGy+23T0IT9KUQvxwSqpw==` |

- **Verified `latest` dist-tags:** `@smilodon/core` → `1.24.0`; `@smilodon/react` → `1.16.0`.
- **React peer dependency:** `@smilodon/core: ^1.24.0` (verified in the published manifest).
- **Tarballs:** `smilodon-core-1.24.0.tgz` (`https://registry.npmjs.org/@smilodon/core/-/core-1.24.0.tgz`),
  `smilodon-react-1.16.0.tgz` (`https://registry.npmjs.org/@smilodon/react/-/react-1.16.0.tgz`).
  Registry-served bytes were re-hashed and matched the approved SHA-256 exactly.

## Registry-consumer smoke test (public npm only)

Fresh fixture installing `@smilodon/core@1.24.0` + `@smilodon/react@1.16.0` from
`registry.npmjs.org`:

| Check | Result |
| --- | --- |
| Exact resolved versions | core `1.24.0`, react `1.16.0` |
| Peer dependency conflict | none (`npm ls` clean; core 1.24.0 deduped under react) |
| ESM exports | core 66, react 4 |
| CommonJS exports | core 66, react 4 |
| TypeScript declaration resolution | pass (`tsc --noEmit`, strict; `node16` and `bundler` moduleResolution) |
| Initialization | `<enhanced-select>` defined + connected; acknowledged local-page ready |
| `refreshItemPresentation` availability | present; `{status:'applied', revision:1}` |
| `replaceDataSet` availability | present; `{status:'applied'}` |
| Acknowledged local-page pagination | reached 18 accepted items over 2 pages |
| Localized-label refresh | all labels relocalised; selected label refreshed (`Kiwi` → `کیوی`) |
| Dataset replacement | committed (`Kiwi (fresh)` + `Xigua`); `hasMore=false`; selection preserved |

## Release-specific exceptions (documented, not waived)

These are documented release exceptions under the no-retry / no-threshold-change policy. The
`build-and-test` E2E step is **not** entirely green; the failing set is intermittent on
byte-identical specs. On the merged release source `8282154b` the combined E2E run reported
**1016 passed / 1 failed / 15 skipped**, where the single failure is E-5.

- **E-1 — `chip-enter-exit-animation:389`** (Firefox 30 s timeout; WebKit animation-clock sampling).
  Intermittent observation (animation-timing sampling under CI load). High confidence.
- **E-2 — `chip-removal-scroll:132`** (WebKit RTL; smooth-scroll frame coalescing). Final offset
  valid; only intermediate-step count low. High confidence.
- **E-3 — `chip-removal-scroll:184`** (WebKit; custom exit animation). Same shape as E-2. High confidence.
- **E-4 — `latest-chip-scroll:185`** (WebKit; pointer-drag timing; `scrollLeft`). Intermittent;
  passes on other runs. Medium-high confidence.
- **E-5 — `option-reopen-active-state:192`** (WebKit). `activeKey`/selection always correct, but
  `aria-activedescendant` can lag during a sub-150 ms reopen. This is a **real residual WebKit
  accessibility weakness** (a pre-existing delayed blur-close aria-projection timing behavior),
  **not** an infrastructure-only failure. Tracked via Issue #169.

Full register and baseline/candidate CI evidence: the R3 exception record retained with the
release evidence.

## Certification results

- **EnhancedSelect lifecycle & memory certification (pinned Chromium):** **PASS** (job success;
  corrected specs, instrumented arm reports `resizeTargets: 0`). Verified on the certified PR head
  `9bec934`; production source identical on the merged release source.
- **H.2G.16 assertion identity/outcome comparison:** **PASS** on `8282154b9b418e6fb5220cedd31a2a48ad9c966b`
  — `acceptedCandidateChangeCount 1018` / `expectedCandidateChangeCount 1018`, `differenceCount 0`,
  `commandFailureCount 0`, acceptance manifest digest `3b186209760e098be86d3a6d782d48b80beffec9007695610833bef5f2d8dda3`.
- **Guarded virtualization:** chromium, firefox, **webkit** — PASS.
- **Contract tests** (vanilla/react/vue/svelte/solid), **E2E** vanilla/react/svelte/vue, **E2E
  Critical Path**, **unit**, **keyboard certification** — PASS on the certified source.

## Installation

```bash
npm install @smilodon/core@1.24.0 @smilodon/react@1.16.0
```

## Resolved issues

- #142 — Horizontal chip-removal scroll correction.
- #143 — Pointer selection does not retain multi-select active state.
- #144 — Explicit presentation refresh & atomic dataset replacement.

## Open tracking

- **Issue #169 remains open** and tracks the residual E-5 WebKit accessibility weakness and the
  remaining intermittent browser/scroll qualification exceptions (E-1 through E-4). It is not
  resolved by this release.
