# P00 — Test Baseline

**Baseline SHA:** `9c437394886f6b9b6a8eb38b80aadc5c2ad23d0b` · **Run:** 2026-12-06
**Host:** Manjaro Linux, AMD Ryzen 9 7845HX, 30 GiB, Node v24.13.1, npm 11.8.0,
TypeScript 5.9.3, Vitest 4.1.12, Playwright 1.59.1.

All commands were run in the isolated worktree `/tmp/smilodon-p00` after
`npm ci`. Status vocabulary: **PASS / FAIL / SKIP / NOT_RUN**.

## 1. Install & build

| Step | Command | Result |
|---|---|---|
| Install | `npm ci` | **PASS** — 827 packages |
| Build (all workspaces) | `npm run build` | **PASS** — 9 workspaces. Emits a Vite `eval` warning from `packages/core/dist/index.js` (existing `WorkerManager`; see contract ledger). |

> **Build side effect (safety note):** `npm run build` also regenerates the *tracked*
> artifact `packages/react-native/src/generated/coreBundle.ts` (embedded core bundle for
> the RN WebView bridge). P00 restored it via `git checkout --` so the baseline, source
> tree stays byte-identical to the commit. Later phases running `npm run build` must make
> an explicit restore-or-commit decision; tracked as a P09/P10 build-hygiene item.

## 2. Unit & contract suites

| Suite | Command | Result |
|---|---|---|
| Unit (core, jsdom) | `npm run test:unit` (via `npm test`) | **PASS** — 106 files, **1545 passed**, **1 skipped**, 0 failed |
| Data-loading | `npm run test:unit:data-loading` | **PASS** — 3 files, 48 passed |
| Contracts (adapters) | `npm run test:contracts` | **PASS** — 7 files, **73 passed**, **6 skipped**, 0 failed |

Notes:
- Contract tests resolve adapters via built `dist`, so they require `npm run build`
  first. Running `npm test` before a build yields "Failed to resolve import
  @smilodon/vanilla|vue|svelte" — an **ordering prerequisite**, not a defect. This is
  the documented order the CI uses.
- The pre-existing `React Contract Tests: 11/54 passed` line inside `react.contract`
  output is a sub-count printed by the test (the file itself reports 50 passed / 6
  skipped). Not a failure.
- The one skipped unit test and 6 skipped contract tests are pre-existing declared
  skips (documented by name in the run log), not silent omissions.

### Packed consumer / type consumers

| Suite | Command | Result |
|---|---|---|
| Packed React 18 + Solid 1.9 consumers | `npm run test:types:react-solid` | **PASS** — "strict NodeNext and Bundler checks" |
| Packed React Native type consumer | `npm run test:types:react-native` | **PASS** — "NodeNext + Bundler; DOM-free", packs/installs cleanly |

## 3. Static analysis

| Step | Command | Result |
|---|---|---|
| Lint | `npm run lint` | **PASS** — 0 errors, **6 warnings** (pre-existing: `docs-site/js/navigation.js`, `docs-site/js/playground.js`, `scripts/benchmark.js` unused vars) |
| Typecheck | `npm run typecheck` | **PASS** — root `tsc --noEmit`, `@smilodon/core` (test/src/build configs), `@smilodon/angular` |

## 4. Browser E2E

`npm run test:e2e:preflight` **FAILS** for WebKit (missing host libraries) and
therefore `npm run test:e2e` cannot run as-written. Chromium `147.0.7727.15` and
Firefox `148.0.2` launch successfully; **WebKit `2272` does not launch** on this host.

Two Vite fixture servers (`:5173` vanilla, `:5178` adapter-parity, per
`playwright.config.ts`) were started bound to `127.0.0.1`, and E2E was run with
`NO_PROXY=localhost,127.0.0.1` because the machine's `http_proxy` returns `503` for
localhost.

| Project | Command | Result |
|---|---|---|
| Chromium | `playwright test --project=chromium` (within combined run) | executed |
| Firefox | `playwright test --project=firefox` | executed |
| WebKit | — | **NOT_RUN** (host libs missing; see SOURCE-PROVENANCE §5) |
| Combined | `playwright test --project=chromium --project=firefox` | **720 tests** → **707 passed**, **3 failed**, **10 skipped** |

### The 3 failures — tracked baseline flake observations (UNRESOLVED through P01)

These are recorded as **open baseline observations**, not as either "environment-only"
or "infra-only". An isolated pass does **not** prove an infrastructure-only cause; it
only rules out a deterministic single-test data/logic defect under that exact build. Each
is tracked with a stable ID for P07/P09.

Classification vocabulary (from directive): **confirmed-deterministic** ·
**reproducible-concurrency-dependent** · **intermittent-unexplained** ·
**environment-only**.

| ID | Test | Browser | Original failure | Isolated rerun | Classification |
|---|---|---|---|---|---|
| **P00-FLAKE-01** | `scenarios/react-adapter.spec.ts:837` | chromium | 30 s timeout waiting `.load-more-button` in combined run (exit 1) | PASSED (~1.2 s) | **reproducible-concurrency-dependent** (reproduced on full re-run; passes isolated) |
| **P00-FLAKE-02** | `scenarios/react-adapter.spec.ts:837` | firefox | 30 s timeout waiting `.load-more-button` in combined run | PASSED | **reproducible-concurrency-dependent** (same test as 01, other browser) |
| **P00-FLAKE-03** | `scenarios/group-loading-style-customization.spec.ts:159` | firefox | 30 s timeout waiting for async-loaded group/style state in combined run | PASSED | **reproducible-concurrency-dependent** |

Common trigger hypothesis: both Vite fixture servers plus two browser projects running
in parallel saturate timing on a `load-more`/async-state wait; the shared 30 s ceiling is
reached only under parallel load. Because a full-suite **re-run reproduced the same three**,
they are **not** concluded to be `environment-only` — they are concurrency-dependent in this
configuration and do **not** indicate a functional (Single/Multi-Select) regression (no
assertion on selection semantics fails; all pass when run singly).

Owner: **test-infra**. Disposition required **before release qualification** (P09/P10);
may remain open through P01. A naive `retry`/timeout bump is **not** an accepted fix —
the fix must make the wait deterministic (event/marker-based), not merely longer.

### The 10 skips

The 10 browser skips are the 5 declared `test.skip(...)` placeholders in
`tests/e2e/scenarios/search.spec.ts` (4) and `tests/e2e/scenarios/multi-select.spec.ts`
(1), executed ×2 browsers. These are intentional `@all` placeholders in the template,
**not** silently-skipped runs.

## 5. Focused P00 Fenwick observation (new, test-only)

| Suite | Command | Result |
|---|---|---|
| Fenwick resize characterization | `vitest run packages/core/tests/p00-fenwick-resize.spec.ts` | **PASS** — 4 passed, **1 expected fail** (`it.fails`), 0 failed |

This test was authored during P00 (allowed: "a focused Fenwick correctness test"). It
documents a **latent bug** in `FenwickTree.resize()` (grow-after-update loses values).
The defective case is asserted with **`it.fails`** so the suite stays green while the
reproduction stays executable; it is not a passing assertion and not a silent skip.
Production `Virtualizer` does not call `resize()` (zero production call-sites), so **no
Select behavior is affected**. Repair/reliance decision is reserved to **ADR-010 (P01
WS4)**. Details in `VIRTUALIZATION-BASELINE.md` §4.

## 6. Environment-attributed non-results (do not count as pass)

| Item | Status | Reason |
|---|---|---|
| WebKit E2E | **NOT_RUN** | missing `libicu*.so.74`, `libxml2.so.2`, `libflite_*.so.1`, `libjxl.so.0.8` |
| Chrome-for-Testing 156 keyboard certification (`w1-p1-3-t2/t3`) | **NOT_RUN** | dedicated CDP suites pin Chromium-156 build; only repo Chromium 147 available |
| Native iOS/Android RN runtime | **NOT_RUN** | no device/simulator; explicitly excluded from certification |
| `npm run test:e2e` aggregate | **NOT_RUN** | fails at preflight (WebKit) before reaching browsers |
