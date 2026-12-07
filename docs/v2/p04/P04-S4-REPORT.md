# P04-S4 — Cross-Browser Qualification and P04 Exit Readiness

- **Directive:** `V2-P04-S4_CROSS_BROWSER_QUALIFICATION_AUTHORIZED`
- **Review gate:** `V2-GATE-011` (target: Cross-Browser Qualification and P04 Exit Readiness)
- **Program:** Smilodon 2.0, P04-S4 (workstreams W00–W09)
- **Status:** Workstreams complete; cross-browser qualification GREEN; **P04 exit READY** (pending review)
- **Recommendation to reviewer:** `V2-P04 — FULL_PHASE_ACCEPTANCE`
- **Date:** 2026-12-06

---

## 1. Source / baseline SHA

| Item | Value |
| --- | --- |
| Baseline entering P04-S4 (P04-S3 close) | `66c6ff6` — `docs(p04): P04-S3 W08-W09 regression gate + report` |
| P04-S4 range | `66c6ff6` → `ad02395` (5 commits, W00–W08; W09 = this report) |
| Branch / worktree | `v2/p00-baseline` @ `/tmp/smilodon-p00` |
| Primary worktree at close | `fix/single-select-arrow-reopen` @ `9c43739`, clean (untouched) |

P04-S4 commits:

```
200649e fix(p04): P04-S4 W00 verification exception closure
bfc15d2 test(p04): P04-S4 W02-W03 cross-browser CB matrix + geometry consistency
bb28e40 test(p04): P04-S4 W04 layout lifecycle stress matrix (3 engines)
ceb14ee test(p04): P04-S4 W05 cross-browser performance parity
ad02395 docs(p04): P04-S4 W06-W08 regression gate, defect register, exit assessment
```

No source changes to P04-S1..S3 production modules were made in P04-S4 except the W00 typecheck fix in
`transport.spec.ts`. All other P04-S4 work is test/evidence/docs.

## 2. Browser + Playwright matrix

| Engine | Version | Qualification path |
| --- | --- | --- |
| Chromium | 147.0.7727.15 | local + version-matched container |
| Firefox | 148.0.2 | local + version-matched container |
| WebKit | 26.4 | version-matched container (`mcr.microsoft.com/playwright:v1.59.1-noble`) |

Playwright pinned 1.59.1 (`@playwright/test` / `playwright` / `playwright-core`); container browser
revisions exactly match. WebKit-on-host is an `ENVIRONMENT_BLOCKER` (libicu/libxml2/flite mismatch);
it is qualified via the version-matched container, **not** substituted. See
`P04-S4-BROWSER-ENVIRONMENT.md`.

## 3. Exact commands + exit codes

| Command | Exit |
| --- | --- |
| `NO_PROXY=... node docs/.../cross-browser/run.mjs chromium firefox` (local) | 0 |
| `docker run ... run.mjs chromium firefox webkit` (container) | 0 |
| `NO_PROXY=... node docs/.../w05-performance/run.mjs chromium firefox` (local) | 0 |
| `docker run ... w05-performance/run.mjs chromium firefox webkit` (container) | 0 |
| `vitest --config packages/core/vitest.config.ts` | 0 |
| `vitest --config packages/core/vitest.data-loading.config.ts` | 0 |
| `vitest --config tests/contracts/vitest.config.ts` | 0 |
| `vitest --config packages/data-hub/vitest.config.ts` | 0 |
| `vitest --config packages/core/vitest.ssr.config.ts` | 0 |
| `npx tsc --noEmit` | 0 |
| `npm run typecheck` | 0 |
| `npm run build` (coreBundle reverted) | 0 |
| `npm run lint` | 1 (pre-existing debt, see §8) |

## 4. Per-browser functional outcomes (W02 + W04)

| Engine | CB-01..CB-20 | W04-01..W04-10 | Total | Console errors |
| --- | --- | --- | --- | --- |
| Chromium 147.0.7727.15 | 20/20 | 10/10 | **30/30** | 0 |
| Firefox 148.0.2 | 20/20 | 10/10 | **30/30** | 0 |
| WebKit 26.4 | 20/20 | 10/10 | **30/30** | 0 |

Functional coverage: initial mount, deep seek near 50k, Home/End with disabled options, group
boundary arrows, header non-selectability, selected-first ordering, independent projections, revision
invalidation (STALE), access revocation (DENIED), variable-height measurement, anchor preservation
above/below viewport, font/resize updates, DOM recycling, repeated mount/unmount, RTL, fractional
pixels, re-scroll after regrouping, scrollToSelected reveal, and console cleanliness.

Lifecycle stress (W04): rapid drags, deep seeks while measuring, width churn, font updates,
consecutive ResizeObserver notifications, open/close mid-measurement, selection during anchor
restoration, revision change near end, snapshot disposal churn, and zoom/scale.

## 5. Geometry + accessibility evidence (W03)

`result-comparison.json`:

- `logicalIdentitiesMatch: true`, `strictViolations: []`.
- Strict invariants enforced exactly: row identity/key, kind, measured flags, row/header counts
  (**210 rows, 10 headers**), `rowAtOffset(offsetOfRow(i)) === i` self-consistency, monotonic offsets,
  geometry-vs-DOM Δ < 1.5px.
- **Accepted engine differences** (documented, per directive): totalHeight Firefox +9.4%, WebKit +13.7%
  vs Chromium — genuine font-metric divergence, not a defect.
- Accessibility: rows carry `role="option"`, `aria-disabled` (headers/disabled true), `aria-selected`
  on options; scroller is `role="listbox"` with `aria-activedescendant`.

## 6. Benchmark methodology + results (W05)

Same W07 microbenchmarks run **inside** each engine at 5k/50k/100k (cold init, measurement update,
offsetOfRow, rowAtOffset inverse, anchor pair, deep-seek correctness, long-task probe, mounted-DOM
constancy, `performance.memory` where exposed). Sub-ms ops read ~0µs due to browser `performance.now()`
coarsening (documented); the gated signals are correctness + cold init.

| Engine | cold init @100k | deep-seek correct | mounted DOM | perf.memory |
| --- | --- | --- | --- | --- |
| Chromium | ~9.8–10.8 ms | true | 14 (constant) | exposed |
| Firefox | ~12–14 ms | true | 14 (constant) | NOT_MEASURABLE |
| WebKit | ~9 ms | true | 14 (constant) | NOT_MEASURABLE |

`perf-comparison.json`: `parityOk: true`, `deepSeekCorrectAllEngines: true`,
`mountedDomConstantAllEngines: true`. Worst parity ratio (Firefox cold init @50k) = 3.5× — within the
documented 4× factor.

## 7. P04-S3 verification exception disposition (W00)

| Exception | Disposition | Commit |
| --- | --- | --- |
| `memory-lifecycle.spec.ts` intentional `Error('boom')` | KNOWN_BASELINE, benign — full suite exits 0 with no Errors line; test byte-identical to baseline | none |
| `transport.spec.ts` TS2339 `init` | FIXED — `PostedRequest` type | `200649e` |
| Docs evidence fixtures breaking root `tsc` | RESOLVED via root `tsconfig` exclude (`docs/**/evidence/**`); does not hide source errors | `200649e` |

## 8. Regression results (W06)

All legacy suites identical to baseline `8801249`:

| Suite | Result |
| --- | --- |
| Core | 1640 passed, 1 expected fail, 1 skipped |
| Data-loading | 48 passed |
| Contracts | 73 passed, 6 skipped |
| Data-hub | 166 passed |
| SSR | 10 passed |
| `tsc --noEmit` / `npm run typecheck` | 0 / 0 |
| `npm run build` | success (coreBundle reverted) |
| `npm run lint` | 3 errors / 6 warnings — **pre-existing** (files last touched P03-S4 `4534df1`, untouched in S2–S4) |

## 9. Defect classification (W07)

See `P04-S4-DEFECT-CLASSIFICATION.md`. Summary: **0 IMPLEMENTATION_DEFECT**. 2 accepted engine
differences (DE-08 font metrics, DE-09 timing coarsening); 5 fixed test-fixture defects (DE-02/04/05/06/07);
2 environment blockers (DE-03 docs-fixture tsc, DE-10 host WebKit); 2 known baseline failures
(DE-01 intentional throw, DE-11 lint debt).

## 10. Open risks / blockers

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Host cannot run WebKit natively (lib mismatch) | Low | Version-matched container qualifies WebKit 26.4; documented (DE-10) |
| Pre-existing lint debt (3 errors/6 warnings) | Low | KNOWN_BASELINE (DE-11); separate cleanup; does not block P04 |
| Sub-ms geometry latency unmeasurable in browsers | Low | Correctness gated; per-op latency measured in Node W07 (`hrtime`) |
| Top-level select wiring of coordinator not yet certified end-to-end | Medium | P05 scope (P04-S3 §12) — carried forward |

## 11. Full P04 DoD

All in-scope DoD criteria met — see `P04-S4-PHASE-EXIT-ASSESSMENT.md` §5. Deferred obligations
(ADR-010 `FenwickTree.resize()`, P05 top-level wiring, lint cleanup, host WebKit) are carried forward
explicitly, not dropped.

## 12. Recommended disposition

**`V2-P04 — FULL_PHASE_ACCEPTANCE`.**

Rationale: Cross-browser qualification is complete and green on all three engines (30/30 functional +
lifecycle each, 0 console errors), geometry-consistency invariants hold strictly across engines,
performance parity is confirmed with deep-seek correctness and constant mounted DOM, the full legacy
regression gate matches baseline, and no implementation defect is open. The only outstanding items are
explicitly deferred (ADR / P05 / cleanup) or external environment blockers — none is a code defect.

---

Generated with [Continue](https://continue.dev)

Co-Authored-By: Continue <noreply@continue.dev>
