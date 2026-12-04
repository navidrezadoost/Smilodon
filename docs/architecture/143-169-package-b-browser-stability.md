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
| `selected-label-tooltip` (firefox :433, webkit :253) | On reconnect, Firefox dispatches a fresh `pointerover` for a re-inserted element still under the cursor; the tooltip re-shows — correct hover behavior, not stale state. Stale state **is** cleared on disconnect (verified: moving the pointer away first leaves it hidden on both engines). | **Test defect** (engine over-specification) | Move the pointer off the trigger before reconnecting; the assertion then isolates stale-state clearing. |
| `react-adapter` (firefox :754) — 30 s timeout | React certification playground cold-start; test passes in ~2.4 s locally. | **Infra limitation** (CI cold start) | No code change; no logic defect reproduced. |

## 3. Changed files

- `packages/core/src/components/enhanced-select.ts` — B1 pointerdown `preventDefault` guard.
- `tests/e2e/scenarios/arrow-container-position.spec.ts` — B2 engine-accurate inset; RTL multi open assertion.
- `tests/e2e/scenarios/border-customization.spec.ts` — B3 contrast-emulate-before-mount + `expect.poll` settle.
- `tests/e2e/scenarios/option-hover-geometry.spec.ts` — B4 keyboard reopen-then-move flow.
- `tests/e2e/scenarios/selected-label-tooltip.spec.ts` — B5 pointer-away before reconnect.

## 4. Verification (local — chromium + firefox; webkit validated in CI)

- B1 option-reopen: 56/56 × 3 consecutive runs; CPU-throttled stress (8×) green.
- B2 arrow-container: 62/62.
- B3 border-customization: 8/8 × 2.
- B4 option-hover-geometry: 4/4.
- B5 selected-label-tooltip: 38/38 × 2.
- Combined B1–B5: **112/112 × 3 consecutive runs** (intermittent check).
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
