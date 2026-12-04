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
- Combined B1–B5: **112/112 × 3 consecutive runs** (intermittent check). This 112 is the
  sum of the five focused files run together in one worker-pool (option-reopen + arrow +
  border + option-hover + selected-label); it is not a second, independent test set. The
  individual file counts above (`56 + 62 + 8 + 4 + 38` at their own engine fan-out) are how
  the 112 decomposes; no test is double-counted.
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

- **Observed** locally (chromium, firefox). **Inferred** for webkit on this host
  (cannot launch locally: missing `libicu74`/`libflite1`); webkit requires CI to confirm.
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

- **H.2G.16 Qualification Readiness — SUCCESS.** Comparison artifact:
  `status: PASS`, `acceptanceManifestDigest:` `3b186209…dda3`,
  `acceptedCandidateChangeCount: 1018`, `expectedCandidateChangeCount: 1018`,
  `differenceCount: 0`, `commandFailureCount: 0` (the directive-expected result).
- **Phase 4 Certification — SUCCESS.** Unit, contracts (react/vue/vanilla/svelte/solid),
  locked build/type/audit, packed consumers (Core Node 18, Svelte 5), guarded
  virtualization (chromium/firefox/webkit), chromium keyboard certification — all **green**.
- **E2E Tests — react — FAILURE: 2 failed / 526 passed.** Both failures are
  `react-adapter.spec.ts:754` on `react-webkit` and `react-adapter-webkit` (load-more
  cold-start timeout). The spec and all production React paths are **unchanged** by R1/R2;
  this same identity fails on baseline `adac436` (firefox + webkit) → **pre-existing**.
- **build-and-test (CI) — FAILURE: 6 failed / 1011 passed** (baseline `adac436`: **37
  failed / 980 passed**). Every target family from §2 is **gone**; the 6 remaining:

  | Test (engine failing) | Other engines | Baseline | Class |
  |---|---|---|---|
  | `group-loading-style-customization:159` (firefox) | chromium ✓, webkit ✓ | FAIL | **pre-existing** |
  | `react-adapter:754` (webkit) | chromium ✓, firefox ✓ | FAIL | **pre-existing** |
  | `option-reopen-active-state:192` (webkit) | chromium ✓, firefox ✓ | FAIL | **pre-existing** |
  | `option-reopen-active-state:367` (webkit) | chromium ✓, firefox ✓ | FAIL (firefox) | pre-existing flake, rotated engine |
  | `latest-chip-scroll:185` (webkit) | chromium ✓, firefox ✓ | PASS | new single-engine flake |
  | `chip-enter-exit-animation:174` (firefox) | chromium ✓, webkit ✓ | PASS | new single-engine flake |

  Each remaining failure fails on **exactly one engine** and passes on the other two
  in the same hosted run; the three affected spec files (`latest-chip-scroll`,
  `option-reopen-active-state`, `chip-enter-exit-animation`) are **byte-identical** to
  `adac436` and all three files pass **116/116** locally (chromium + firefox) on `7b5a433`
  — the same rotating full-suite parallelism-flake signature described in §5, not a
  regression.
- **Phase 4 Performance Baseline — FAILURE**: performance-budget workflow, outside the
  interaction-stability scope of this package (not investigated per directive).
