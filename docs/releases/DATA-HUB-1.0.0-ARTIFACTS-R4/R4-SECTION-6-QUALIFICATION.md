# R4 §6 — Bounded qualification evidence

Directive **SM-DH-GA-01-R4**, workstream **§6**: a bounded (re-runnable, artifact-grounded)
qualification of the Data Hub 1.0.0 GA + Core 1.25.0 candidate at the R4 release commit, plus a
disposition of the pre-existing Legacy E2E failures.

Provenance: candidate commit **`bd5f27c`** (R4 §4) for the unit/contract suites; the final
artifacts (§5, commit `da91766`) were packed from the same tree. Node `v24.13.1`, npm `11.8.0`.
Browsers: Playwright Chromium `147.0.7727.15`, Firefox, WebKit (system-lib-limited, see below).

---

## 1. Bounded suites — all green

| Suite | Command | Result |
| --- | --- | --- |
| Data Hub unit | `vitest --config packages/data-hub/vitest.config.ts` | **608 passed, 14 skipped** (62 files) |
| `@smilodon/data-hub-react` unit | `vitest --config packages/data-hub-react/vitest.config.ts` | **22 passed** (3 files) |
| `@smilodon/data-hub-vanilla` unit | `vitest --config packages/data-hub-vanilla/vitest.config.ts` | **28 passed** (3 files) |
| 5-framework integration | `vitest --config tests/contracts/data-hub/vitest.config.ts` | **7 passed** (5 files: vanilla/react/vue/svelte/solid) |
| Root `tsc --noEmit` | `npx tsc --noEmit` | **clean (EXIT 0)** |
| Packed-consumer (§3 matrix) | `node packages/data-hub/qualification/packed-consumer.mjs` | **PASS** — both matrices, both bundler worker strategies, EXIT 0 |
| Int. browser smoke — Chromium | `node packages/data-hub/qualification/run.mjs` (project chromium) | **PASS** (integrated 100k + runtime evidence) |
| Int. browser smoke — Firefox | `node packages/data-hub/qualification/run.mjs` (project firefox) | **PASS** (integrated 100k + runtime evidence) |
| Int. browser smoke — WebKit | `node packages/data-hub/qualification/run.mjs` (project webkit) | **ENV-BLOCKED** — browser won't launch: host missing `libicu74`, `libxml2`, `libflite1` (see §3) |
| H.2G.16 settlement | historical acceptance manifest | **PASS (closed, not reopened)** — digest `d5fe3ebd…`, 1114 == 1114, `differenceCount: 0` (`docs/architecture/h2g16/H2G16-R3-COMPARISON-RESULT.json`) |

The packed-consumer on-the-fly pack of the data-hub family reproduces the §5 **FINAL** hashes
exactly (`data-hub` `c2bcb059…`, `-vanilla` `7553f3a2…`, `-react` `d2157870…`; core `1.25.0`
`f564ff6a…`) — the governing artifacts and the qualified artifacts are byte-identical.

## 2. Integrated browser smoke — stage detail

`run.mjs` serves the package root and runs `integrated-browser.spec.ts` (100k real-IndexedDB
lifecycle: init → install → gated-read → worker-start → worker-search → worker-terminate →
disposal; successive publications; lease heartbeat; idle GC; transactional auth boundary; nav
consistency; leader handoff) and `runtime-evidence.spec.ts` (idle-GC liveness, integrated sync,
retained-storage accounting).

- **Chromium:** integrated + runtime-evidence — **both passed**.
- **Firefox:** integrated + runtime-evidence — **both passed**.
- **WebKit:** both fail *before any assertion* — the browser process cannot start on this host
  (missing system libraries). This is an environment defect, not a code failure. The plan baseline
  (§D1) already records WebKit as "environment-limited" for runtime evidence.

## 3. WebKit environment limitation

`playwright install-deps`-style system packages `libicu74`, `libxml2`, `libflite1` are absent and
installing them needs passwordless `sudo` (unavailable in this container). The WebKit launch error
is Playwright's standard "Host system is missing dependencies to run browsers". No WebKit
assertion ever executes; there is no WebKit correctness signal to interpret. Chromium + Firefox
provide the cross-engine coverage for this run.

## 4. Legacy E2E failures — disposition (6, all pre-existing, flaky, NOT data-hub)

The `CI / build-and-test → E2E tests` job (root `playwright.config.ts`, all scenario specs ×
chromium/firefox/webkit) is red on both `main` and the data-hub branch for the **same select
component** specs. Union of distinct failing tests across three reference runs
(`47507437127`, `47512018147` on `main`; `47549425006` on the data-hub branch) — **6 distinct**:

| # | Engine | Spec | Nature |
| --- | --- | --- | --- |
| 1 | firefox | `group-loading-style-customization.spec.ts:159` | load-more sentinel visibility timing |
| 2 | firefox | `react-adapter.spec.ts:754/837` | later-page custom React content under controlled rerender (30 s timeout) |
| 3 | webkit | `react-adapter.spec.ts:837` | same, on webkit |
| 4 | webkit | `chip-enter-exit-animation.spec.ts:389` ANIM-03 | mid-animation progress sampling (30 s timeout) |
| 5 | webkit | `option-reopen-active-state.spec.ts:192` | keyboard reopen restores selected active option |
| 6 | firefox | `dropdown-open-selected-scroll.spec.ts:5` | selected-scroll after dropdown entrance geometry |

**Candidate relevance: none.**

- The data-hub branch (`f94f115..HEAD`) touches **zero** E2E specs and **zero** select-component
  source. The only core change is a **version string** (`1.24.1` → `1.25.0`) — no behavioral code.
- The same files fail identically on `main` runs (`47507437127` → `option-reopen-active-state`;
  `47512018147` → `group-loading-style-customization`, `react-adapter` `:754`,
  `option-reopen-active-state`, `dropdown-open-selected-scroll`).
- **Reproduced locally and passing**: the implicated spec files were run against the candidate tree.
  - `firefox`: `group-loading | react-adapter | dropdown-open-selected-scroll | option-reopen |
    chip-enter-exit` → **78 passed (EXIT 0)**, including the exact `react-adapter …:837`
    "keeps later-page custom React content…" case.
  - `chromium`: same selection → **78 passed (EXIT 0)**.

These are classic animation/geometry/timing flakes (30 s timeouts, mid-animation sampling, focus
restoration) that are engine- and load-sensitive in CI but green locally on the candidate. They are
**not** attributable to the Data Hub 1.0.0 GA or the additive Core 1.25.0 candidate.

## 5. Verdict

Bounded qualification for the R4 candidate: **PASS** on every suite that can run in this
environment (unit 608/+22/+28, 5-framework 7, root tsc clean, packed-consumer both matrices,
Chromium + Firefox browser smoke, H.2G.16 closed). The two environment-blocked items (WebKit
browser launch) and the pre-existing Legacy E2E flakes are both **non-candidate** and documented
here. No data-hub or Core-1.25.0 defect was observed.
