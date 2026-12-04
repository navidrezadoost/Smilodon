# Package B — Browser Interaction Stability (#143, #169)

Branch: `fix/143-169-browser-stability` · Base: `main` @ `adac436` (PR #172 merge)
Scope: stabilize pointer interactions and cross-browser geometry/tooltip lifecycle
for the Playwright 3-browser matrix (`chromium`, `firefox`, `webkit`). This report is
evidence + a manifest-delta statement; it does **not** modify the frozen acceptance
manifest.

## 1. Acceptance-manifest impact (unchanged)

- Path: `docs/architecture/h2g16/historical-acceptance-manifest.json`
- recordCount: **967** (unchanged)
- authorizedIdentitySetDigest: `3b186209760e098be86d3a6d782d48b80beffec9007695610833bef5f2d8dda3` (unchanged)
- No unit/contract assertion identities were added, removed, or renamed.
  All edits to e2e scenarios preserve every `test()` title verbatim; only test
  **bodies** changed. The default stylesheet is byte-for-byte unchanged
  (`3c7670ab…`, 71952 chars / 75786 bytes), so the W1-R1 parity and W1-R2 mirroring
  golden guards remain green without edits.
- Net H.2G.16 identity delta vs `adac436`: **0**.

## 2. Failure → resolution matrix (CI assertion failures on `adac436` `build-and-test`)

| Spec / assertion (engine) | Root cause | Class | Resolution |
|---|---|---|---|
| `option-reopen` (#143) — chromium :331, firefox :104/:136, webkit :104/:319/:331/:343/:355/:498 | Option `mousedown`/`pointerdown` did not `preventDefault`, so clicking an option blurred the input to `<body>`; the delayed (150 ms) blur-close raced the 150 ms `_suppressBlurClose` window and won under slow CI, closing the popup mid multi-select. | **Production defect** | `enhanced-select.ts` `_optionsContainer` pointerdown: `event.preventDefault()` on primary-button option targets (keeps input focus; does not move focus to body). |
| `arrow-container-position` (webkit) — :208 ×2, :250 ×6, :290, :367 | WebKit faithfully renders the 1.5 px default border; Chromium/Firefox snap to 1 px. Assertions compared inset to the literal `11` (chromium 1 px border), so WebKit's 11.5 px inset failed exactly at the ±0.5 boundary. | **Test defect** | Use the engine-accurate `flowInsetLeft` (= `borderLeftWidth + paddingLeft`, already present) instead of hard-coded `11`/`19`. |
| `arrow-container-position` (webkit) — RTL horizontal multi `:391` | Old assertion `not.toHaveAttribute('data-open')` encoded the #143 blur-close bug; once fixed, a pointer pick correctly keeps horizontal multi open. | **Test defect** | Assert `data-open="true"` (correct new behavior). |
| `border-customization` (firefox) — :112 `fieldOutline` | Firefox does not invalidate an element that already matches `:focus-within` when `prefers-contrast` flips **on after mount**; the media-block outline rule stays unapplied. With contrast emulated **before** mount it renders correctly (verified: `3px solid rgb(1,2,3)`). | **Infra limitation** (Firefox engine invalidation) | Emulate contrast before the element is created; validate the HC ring on a freshly-mounted host. Also convert racing border-color reads to `expect.poll` (transition settles deterministically). |
| `option-hover-geometry` (webkit) — :78 / :104 (`activeIndex` 0→2) | B1 fix makes a single-select close on pick while keeping input focus; a following `input.focus()` is a no-op and no longer re-opens (previously the blur-close/reopen bug left it open so a single ArrowDown advanced to 2). | **Test defect** (encoded the bug) | ArrowDown re-opens on the selected option (index 0); a second ArrowDown advances past the disabled option to index 2 — the correct combobox flow. |
| `selected-label-tooltip` :433 (firefox `:433`) — disconnect/reconnect only; the webkit `:253` failure is a **separate** horizontal-scroll scenario (see §7) | The prior body hid the tooltip *before* disconnecting, so it never proved that disconnect cleans up an **actively displayed** tooltip. The stale-state cleanup and the observation that a re-inserted element under the cursor legitimately receives a fresh `pointerover` (a new event, not stale state) are two different facts that must not be conflated. | **Test defect** (under-specified + conflated pointer-movement with focus/cleanup) | Rewritten to disconnect **while the tooltip is active**, verify cleanup **while detached** (tooltip node `hidden === true`, ARIA `aria-describedby` released) via retained node references, move the pointer away, then reconnect and confirm no stale presentation and a legitimate hover re-shows it. |
| `react-adapter` (firefox :754) — 30 s timeout | React certification playground cold-start; test passes in ~2.4 s locally. | **Infra limitation** (CI cold start) | No code change; no logic defect reproduced. |

### 2a. B1 interaction-mode compatibility (R2)

The primary-button `pointerdown` `preventDefault()` guard is scoped to option targets
under the options container (`event.button === 0 && findOptionElement(event)`). Pointer
movement and non-option targets fall through, so scrolling/background behavior is
unchanged. Coverage of the supported interaction modes, verified against existing tests
plus a temporary touch-emulation diagnostic (deleted after use, no new permanent test):

- **Mouse select/deselect, custom-rendered, disabled policies, keyboard-after-pointer,
  single-close, multi-remain-open, shift-range, ctrl/meta modifier** —
  `option-reopen-active-state.spec.ts` (#143 block), `disabled-option-close.spec.ts`,
  `multi-select.spec.ts`, `w1-r4a-keyboard-intent.spec.ts`. All green with the guard in place.
- **Touch** (emulated `hasTouch`, Chromium): tap on an option selects and **keeps the popup
  open** in multi-select; selects and **closes** in single-select; `pointerdown` is
  `defaultPrevented` **only** for option targets, not the container background. No
  `touch-action` override exists, so the guard does not suppress pan-scroll gestures.
  **No regression reproduced; production code unchanged by R2.**

The earlier pointer-leave comment in the B5 scenario conflated ordinary pointer movement
with focus/cleanup; the rewritten body distinguishes the two (a reconnect `pointerover`
is a fresh event, not residual state).

### 2b. B3 — initial-render vs. runtime contrast (R2 scope)

The before-mount fixture certifies the **initial high-contrast rendering contract**
(component mounted under `prefers-contrast: more`). It does **not** establish that a
dynamic `prefers-contrast` change on an already mounted, focused component updates in
Firefox (the observed engine invalidation gap). We do **not** claim runtime contrast
switching was corrected. See `docs/KNOWN-LIMITATIONS.md` → "Firefox: runtime
`prefers-contrast` flip on an already-mounted component".

### 2c. B5 — active-tooltip disconnect/reconnect result (R2)

Rewritten scenario (`disconnect and reconnect clears stale tooltip state and can show it
again`, title unchanged) now proves: tooltip active → disconnect **while active** →
cleanup verified **in the detached component** (`tooltip.hidden === true`,
`input.aria-describedby === null`, same tooltip node retained by identity) → pointer moved
away → reconnect shows **no** stale tooltip/ARIA → subsequent legitimate hover re-shows
it with text and `aria-describedby`. Passes **38/38 × 2** on chromium+firefox
(full file). The change is a test-strengthening only; the product already cleans up via
`hide(true)` + `disconnectObservation()` on disconnect.

## 3. Changed files

- `packages/core/src/components/enhanced-select.ts` — B1 pointerdown `preventDefault` guard.
- `tests/e2e/scenarios/arrow-container-position.spec.ts` — B2 engine-accurate inset; RTL multi open assertion.
- `tests/e2e/scenarios/border-customization.spec.ts` — B3 contrast-emulate-before-mount + `expect.poll` settle.
- `tests/e2e/scenarios/option-hover-geometry.spec.ts` — B4 keyboard reopen-then-move flow.
- `tests/e2e/scenarios/selected-label-tooltip.spec.ts` — B5 disconnect-with-active-tooltip cleanup verification.

## 4. Verification (local — chromium + firefox; webkit validated in CI)

- B1 option-reopen: 56/56 × 3 consecutive runs; CPU-throttled stress (8×) green.
- B2 arrow-container: 62/62.
- B3 border-customization: 8/8 × 2.
- B4 option-hover-geometry: 4/4.
- B5 selected-label-tooltip: 38/38 × 2.
- Combined B1–B5 focused run on this host: a single invocation of the five scenario files
  (`option-reopen-active-state`, `arrow-container-position`, `border-customization`,
  `option-hover-geometry`, `selected-label-tooltip`) under the two locally-available
  engines (chromium + firefox) via
  `playwright test --project=chromium --project=firefox <5 files>`, repeated three
  consecutive times, all green. The observed execution count in that combined invocation
  is a function of that exact filter and engine set and is **not** the sum of the
  per-file standalone counts (`56 + 62 + 8 + 4 + 38 ≠ combined`) — those per-file numbers
  are each produced under their own engine fan-out and are not additive. The authoritative
  per-engine Package B figure is the hosted 3-engine result in §8 (84 scenarios/browser,
  250/252 across three engines).
- Core unit (`vitest.config.ts`): 1545 passed, 1 skipped, 0 failed.
- Data-loading: 48/48. Contracts: 73 passed, 6 skipped, 0 failed.
- Typecheck: clean (`tsc --noEmit` + core + angular). Lint (changed files): clean.
- Full build: 9 workspaces OK. Core unit discovery: 18/18. H.2G.16 manifest self-tests: 14/14.
- #144 regression (`w1-p1-6-presentation-refresh.spec.ts`): 16/16 (8 × 2 engines).
- Chip regression (#142 removal-scroll, enter/exit animation, final-chip placeholder): 84/84.

## 5. Full-suite note

`tests/e2e/scenarios` × chromium+firefox (600 tests) on a single loaded host shows a
small, **rotating** set of unrelated failures (dropdown exit animation, group/loading
styling, basic-selection keyboard/scroll, one react-adapter). Every one passes
standalone in ≤3.5 s and the failing set changes run-to-run → pre-existing full-suite
parallelism flakiness, not a regression from these changes.

## 6. Limitations / observed vs inferred

- **Observed** locally (chromium, firefox). **Observed in hosted CI** for webkit (this
  host cannot launch local webkit: missing `libicu74`/`libflite1`); all webkit results in
  this record come from the GitHub CI 3-browser matrix, not a local run.
- **Emulated-touch vs. physical-device:** touch coverage in §2a is *emulated* touch
  (`hasTouch` under Chromium). Emulated-touch verification is **not** exhaustive
  mobile-device qualification; no physical iOS/Android device matrix was run. See
  `docs/KNOWN-LIMITATIONS.md`.
- The B3 root cause (Firefox `prefers-contrast` post-mount invalidation) was reproduced
  and isolated with contrast-emulated-before-mount; the longhand-vs-shorthand variation
  was ruled out (shorthand renders correctly when emulated before mount), so the
  stylesheet was left unchanged.
- The react-adapter :754 timeout is inferred infrastructure (not reproducible locally).
- R2 touch/pointer compatibility was verified with a temporary emulated-touch diagnostic
  (deleted after use); **no production change** was made to `enhanced-select.ts` in R2 —
  the R1 B1 guard already covers touch (button 0) and leaves non-option targets and
  pan-scroll untouched.

## 7. Horizontal-scroll tooltip qualification (R2)

The webkit `selected-label-tooltip.spec.ts` failure near **:253** is the
`hides a hovered chip tooltip after horizontal scrolling moves its trigger fully out of
view` scenario — a **distinct** scenario from disconnect/reconnect, and unchanged in
`d998c34`.

Mechanism confirmed by inspection and execution: the `input-content` `scroll` listener
(owned by `ConnectionLifecycleCoordinator`, wired to `refreshSelectedLabelTooltipMeasurements`
→ `ChipPresenter.refreshMeasurements()`) re-evaluates each trigger's visibility via
`_isSelectedLabelVisibleInViewport()` and calls `hide()` when the active chip scrolls fully
out of the viewport. Because the test moves `scrollLeft` programmatically **without moving
the pointer**, the tooltip can only hide through this scroll-driven invalidation — it is
not a coincidental hover loss.

Result: passes consistently **38/38 × 2** locally (chromium+firefox) as part of the full
file; **retained unchanged**. WebKit confirmation is part of the hosted qualification.

## 8. Hosted qualification (R2 — SHA `7b5a433`, merged to `main` as `818e50b`)

Results on the PR head `7b5a433db42a161cca34bd4749f21416ddd87f06` (GitHub re-renders
the same check-suite on the merge commit `818e50b`; the runs are authored on `7b5a433`).

### 8a. Package B focused scenario set (5 B1–B5 files, 3 engines)

The Package B interaction scenarios (`option-reopen-active-state`, `arrow-container-position`,
`border-customization`, `option-hover-geometry`, `selected-label-tooltip`) number **84
relevant scenarios per browser, i.e. 252 executions across the three engines**
(chromium + firefox + webkit).

| Engine | Result |
|---|---|
| Chromium | **84 / 84** |
| Firefox | **84 / 84** |
| WebKit | **82 / 84** |
| **Combined** | **250 / 252** |

The **two remaining unsuccessful scenarios are both in WebKit, both in
`option-reopen-active-state.spec.ts`**: `:192` (keyboard reopening — `activeKey` is set to
`beta` but `aria-activedescendant` is null) and `:367` (custom-rendered option — background
RGB assertion fails after pointer selection). These are the Priority A residuals; their
bounded qualification is recorded in the release-preparation report (Package C §3) and, if
a test-settlement correction is adopted, in the follow-up settlement record. They are **not**
claimed resolved in this evidence record.

### 8b. Adjacent CI residuals (outside the 84-scenario focused set)

The full `build-and-test` workflow runs the entire `tests/e2e/scenarios` corpus and shows
additional failures among scenarios that are **not** part of the Package B focused set:

- **E2E Tests — react — FAILURE: 2 failed / 526 passed.** Both are
  `react-adapter.spec.ts:754` (react-webkit + react-adapter-webkit; timeout waiting for the
  load-more control). The spec and all production React paths are unchanged by R1/R2; the
  same identity also failed on baseline `adac436` (firefox + webkit), consistent with a
  pre-existing intermittent load-more timing failure.
- **build-and-test (CI) — FAILURE: 6 failed / 1011 passed** (baseline `adac436`: 37 failed /
  980 passed). Every Package B target family from §2 is **gone**. The 6 residuals, each
  failing on exactly one engine while the other two pass in the same run, on spec files that
  are byte-identical to `adac436`:

  | Spec:line (engine) | Other engines | Baseline | Provisional class |
  |---|---|---|---|
  | `group-loading-style-customization:159` (firefox) | chromium ✓, webkit ✓ | FAIL | historical failure (Priority C) |
  | `react-adapter:754` (webkit) | chromium ✓, firefox ✓ | FAIL | historical failure (Priority C) |
  | `option-reopen-active-state:192` (webkit) | chromium ✓, firefox ✓ | FAIL | Package B residual (Priority A) |
  | `option-reopen-active-state:367` (webkit) | chromium ✓, firefox ✓ | FAIL (firefox) | Package B residual (Priority A) |
  | `latest-chip-scroll:185` (webkit) | chromium ✓, firefox ✓ | PASS | candidate-regression check (Priority B) |
  | `chip-enter-exit-animation:174` (firefox) | chromium ✓, webkit ✓ | PASS | candidate-regression check (Priority B) |

  These are labelled **provisional** pending the bounded focused qualification mandated for
  Package C; they are **not** asserted here as confirmed infrastructure flakes. The two
  Priority B identities (`latest-chip-scroll:185`, `chip-enter-exit-animation:174`) passed on
  baseline and so require a baseline-vs-candidate comparison before any classification.

- **Phase 4 Performance Baseline — FAILURE**: performance-budget workflow (see the package
  release report for the recorded metric; not waived here).

### 8c. Governance and certification status on the candidate

- **H.2G.16 Qualification Readiness — SUCCESS.** Comparison artifact: `status: PASS`,
  `acceptanceManifestDigest:` `3b186209760e098be86d3a6d782d48b80beffec9007695610833bef5f2d8dda3`,
  `acceptedCandidateChangeCount: 1018`, `expectedCandidateChangeCount: 1018`,
  `differenceCount: 0`, `commandFailureCount: 0`.
- **Phase 4 Certification — SUCCESS** (unit, contracts react/vue/vanilla/svelte/solid,
  locked build/type/audit, packed consumers, guarded virtualization chromium/firefox/webkit,
  chromium keyboard certification).

### 8d. Package C hosted combined-run result (candidate vs baseline)

The Package B evidence above was reconciled against the **combined 2-worker** `build-and-test`
E2E job (the only hosted job that runs the scenario specs on **all three engines**, including
WebKit). The Package C candidate `fab1fb1` was compared against the verified baseline
`818e50b` on that same job:

| Spec:line (engine) | Baseline `818e50b` | Candidate `fab1fb1` | Class |
|---|---|---|---|
| `group-loading-style-customization:159` (firefox) | FAIL | FAIL | **pre-existing** |
| `react-adapter:754` (firefox) | FAIL | FAIL | **pre-existing** |
| `option-reopen-active-state:192` (webkit) | FAIL | FAIL | **pre-existing, unresolved** |
| `latest-chip-scroll:185` (webkit) | FAIL | **PASS** | flake rotation (no code change) |
| `selected-label-tooltip:253` (webkit) | FAIL | **PASS** | flake rotation (no code change) |
| `chip-enter-exit-animation:174` (firefox) | PASS | FAIL | flake rotation (no code change) |
| `chip-removal-scroll:200` (webkit) | PASS | FAIL | flake rotation (no code change) |

The baseline and the first candidate run each report **5 failed / ~1012 passed / 15 skipped**;
the failing *set* rotates between runs on spec files that are byte-identical between baseline
and candidate (the only source change in the candidate is the `option-reopen-active-state.spec.ts`
`:367` colour-transition poll). The combined job therefore has a **baseline flake floor of ~5**
under 2-worker contention; individual identities pass in the dedicated per-adapter jobs and in
isolated local runs. (The corrected head `eb824e7`, with the `:192` settlement reverted, dropped
to **2 failed / 1015 passed** — only the two pre-existing Firefox intermittents — see below.)

Re-run on the corrected candidate head `eb824e7` (the `:192` settlement reverted to the
original single-read assertion): the combined job reported **2 failed / 1015 passed / 15
skipped**, and **all five contested identities passed on all three engines including WebKit**
(`option-reopen-active-state:192`, `chip-removal-scroll:200`, `chip-enter-exit-animation:174`,
`latest-chip-scroll:185`, `selected-label-tooltip:253`). The only two remaining failures were
the **pre-existing** Firefox intermittents `group-loading-style-customization:159` (5.9 s) and
`react-adapter:754` (30.3 s timeout), both of which also fail on the baseline.

Corrected classification of the two Priority A WebKit identities:

- **`option-reopen-active-state:192` (webkit) — INTERMITTENT WebKit projection flake
  (pre-existing).** On clean runs the keyboard-**Tab**-reopen sequence projects
  `aria-activedescendant` in ~1.7 s and the test passes (`activeKey` is always `beta`, and all
  ~25 other `option-reopen` WebKit cases including `:215` ArrowDown-open pass). Under 2-worker
  contention the projection occasionally lags past 5 s and the test fails, and it also fails
  intermittently on the **baseline**. An `expect.poll` settlement (tried in an intermediate
  commit) did not change the outcome (it still failed when the projection exceeded the poll
  bound), so it was reverted to the original single-read assertion — which is the honest,
  baseline-equivalent behaviour and passes on a clean run. Not a deterministic defect; a
  bounded pre-existing WebKit timing edge in the Tab-reopen path.
- **`option-reopen-active-state:367` (webkit) — SETTLED.** The custom-rendered pointer-select
  colour assertion is read through `expect.poll` so the in-flight colour transition no longer
  races the read; thresholds and the assertion are unchanged, and it passes on WebKit (~1.7 s)
  and on Chromium/Firefox.

### 8e. Phase 4 Performance Baseline — recorded metric (not waived)

The "Phase 4 Performance Baseline" workflow's failing job is
**`EnhancedSelect lifecycle and memory certification (pinned Chromium)`**, not a numeric
budget. The **Chromium browser performance baseline** job succeeds. The lifecycle/memory job
fails on the host Chromium 147 with three assertions
(`phase-4-lifecycle-attribution.spec.ts:700`,
`phase-4-lifecycle-owner-attribution.spec.ts:175`,
`phase-4-lifecycle-stress.spec.ts:536`) — identical identities on runs that predate the
Package B changes, i.e. **pre-existing** and attributable to running pinned-Chromium-156
certification on the host Chromium 147 build. Recorded here and **not waived**.
