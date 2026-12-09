# P05 — W09 Report: Full Regression & Three-Engine Compatibility (P05-W09-REPORT)

**Status:** W09 complete. **P05 is NOT accepted here** — feeds `V2-P05 — SYNCHRONIZATION_ACCEPTANCE`.
**Related:** `P05-W08-REPORT.md`, `P05-PERFORMANCE-RESULTS.md`, `P05-W08-FAILURE-CLASSIFICATION.md`.
**Environment:** Node v24.13.1; Chromium 147.0.7727.15; Firefox 148.0.2; WebKit 26.4 (Playwright container `mcr.microsoft.com/playwright:v1.59.1-noble`). All browser commands `NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1`.

---

## 1. Purpose

W09 confirms that the P05 synchronization work (W01–W08) did not regress the wider codebase, and that
the sync durability contract holds across all three browser engines. It runs the full vitest regression
(core, data-loading, contracts, data-hub), the full typecheck surface, and a three-engine engine-level
qualification.

---

## 2. Full vitest regression

| Suite | Config | Files | Tests | Result |
|---|---|---|---|---|
| Discovery | `node --test` | — | 18 | ✅ pass |
| Core unit | `packages/core/vitest.config.ts` | 114 | 1 640 pass, 1 expected-fail, 1 skipped | ✅ pass |
| Core data-loading | `packages/core/vitest.data-loading.config.ts` | 3 | 48 | ✅ pass |
| Contracts | `tests/contracts/vitest.config.ts` | 7 | 73 pass, 6 skipped | ✅ pass |
| Data-hub (P05 sync + all) | `packages/data-hub/vitest.config.ts` | 26 | 317 | ✅ pass |

**Total run:** all suites green. (The 1 expected-fail and the skips are pre-existing, intentional, and
unrelated to P05 — they match the baseline disposition, not new failures.)

### 2.1 Regression found & fixed in W09

- **RG-1 — test source failed root `tsc`.** `packages/data-hub/tests/sync/policies.spec.ts` initialized
  `FakeBackend.incremental` to `{ kind: 'not-modified' }`, but `IncrementalResponse` (post-W03 contract
  correction `0021562`) no longer admits `'not-modified'` (valid: `changes|snapshot|no-change|
  resync-required`). The data-hub **build** tsconfig (`tsconfig.build.json`) covers only `src/`, so this
  test-only type error was invisible there and surfaced only under the root `tsc --noEmit`.
  - **Class:** test-only type annotation drift (not a runtime defect — the 20 tests pass at runtime).
  - **Fix:** initialize `incremental` to `{ kind: 'no-change' }` (the tests override it per-case; initial
    value is never asserted directly). One-line change.
  - **Verified:** root `tsc --noEmit` now exits 0; `policies.spec.ts` still 20/20.

---

## 3. Typecheck surface

| Target | Command | Result |
|---|---|---|
| Root | `tsc --noEmit` | ✅ exit 0 (after RG-1 fix) |
| `@smilodon/core` | `tsc -p tsconfig.{test,src,build}.json` | ✅ exit 0 |
| `@smilodon/angular` | `tsc -p tsconfig.json` | ✅ exit 0 |
| `@smilodon/data-hub` build | `tsc -p packages/data-hub/tsconfig.build.json --noEmit` | ✅ clean |

---

## 4. Three-engine compatibility

The P05 sync durability contract was qualified on all three engines via the dedicated engine battery
(`docs/v2/p05/evidence/w08-engine/`, checks E1–E7 asserting **result AND persisted state**), run in the
Playwright container so WebKit is available:

| Engine | Version | Checks E1–E7 | Result |
|---|---|---|---|
| Chromium | 147.0.7727.15 | 7/7 PASS | ✅ |
| Firefox | 148.0.2 | 7/7 PASS | ✅ |
| WebKit | 26.4 | 7/7 PASS | ✅ |

Command (single run, all three engines):
```
docker run --rm --network host -v /tmp/smilodon-p00:/repo -w /repo \
  -e NO_PROXY=localhost,127.0.0.1 -e no_proxy=localhost,127.0.0.1 \
  -e SP5W08_ENGINES=chromium,firefox,webkit \
  mcr.microsoft.com/playwright:v1.59.1-noble \
  node docs/v2/p05/evidence/w08-engine/run.mjs
```
`result.json` / `result.txt` now hold all three engines from this single run; `result.webkit.*` is
retained as supplementary.

### 4.1 Note on the broader Playwright E2E suite

`npm run test:e2e:preflight` fails on the host because the host lacks Chromium/Firefox system libraries
(`libicu74`, `libxml2`, `libflite1`) — the same environment limitation as F3. This is **not** a P05
regression: the P05 sync work lives in `@smilodon/data-hub` and is **not** wired into the app E2E
fixtures (sync/sparse are opt-in and inert unless enabled). The app E2E suite, when run, executes inside
the container by design. The P05-relevant three-engine compatibility is fully covered by §4.

---

## 5. W09 disposition

- **Full vitest regression:** green (all suites, all files).
- **Typecheck (root + core + angular + data-hub):** green.
- **Three-engine sync compatibility:** Chromium, Firefox, WebKit all pass E1–E7.
- **One regression fixed:** RG-1 (test-only type drift), re-verified.

No P05 acceptance is claimed by W09. Disposition is the TL's at
`V2-P05 — SYNCHRONIZATION_ACCEPTANCE`.
