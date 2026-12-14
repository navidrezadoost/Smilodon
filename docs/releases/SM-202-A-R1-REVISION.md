# SM-202-PERFORMANCE-01-A-R1 — Benchmark Integrity Correction and Settle Attribution

**Workstream:** SM-202-PERFORMANCE-01-A-R1 (revision of the Phase A benchmark)
**Branch:** `perf/sm202-a-r1-benchmark-integrity`
**Baseline of this revision:** `main` @ `c9241fb` (Phase A merge, PR #223)
**Date:** 2026-12-14
**Scope:** qualification infrastructure, diagnostics, benchmarking and docs **only**

---

## 0. Status of this document

> **DRAFT — NO FINAL QUALIFICATION HAS BEEN CLAIMED.**
> The exhaustive three-engine run was **halted** (EXEC-002) before completion
> after establishing harness defects and runaway-cost evidence. This document
> is updated only with **bounded/diagnostic** Lane A + Lane B evidence; the
> mandatory qualification matrix is **not** complete, so the A-R1 verdict is
> **INCOMPLETE** (not `QUALIFIED`). Final qualification is intentionally
> withheld until the bounded qualification plan in
> `sm202-ar1-exec002-evidence/.../HANDOFF-EXEC-002.md` is executed with budget,
> checkpoint and resume controls.

This is the **A-R1 revision addendum** to
[`SM-202-PERFORMANCE-ATTRIBUTION-REPORT.md`](./SM-202-PERFORMANCE-ATTRIBUTION-REPORT.md).

The Phase A report (§1–§16 of that file) is **preserved unchanged and marked
preliminary** (§1). Several of its measurements used boundaries that A-R1
corrects; the Phase A numbers are therefore **not** the authoritative baseline.
Where Phase A and A-R1 disagree, **A-R1 governs**. The causal conclusion
(full, non-windowed row realization; no release on close) is unchanged and was
independently re-derived with the corrected harness.

No production source, dependency, manifest or version was changed. Release
remains on **HOLD**. Optimization, windowing activation, any #202 closure and
SM-203 are out of scope.

---

## 1. Why A-R1 exists — Phase A defects corrected

A-R1 fixes seven integrity defects found in the Phase A harness (each has a
regression test in `qualification/sm202-select-performance/tests/`):

| # | Defect in Phase A | A-R1 correction |
|---|---|---|
| 1 | Warm-reopen `settleMs` boundary disagreed with the open boundary, so warm/cold compared different windows | Single `observeOpen` boundary set for every open (§2) |
| 2 | `waitForQuiescence` resolved `settled:true` on **timeout** | Explicit-outcome waits: no success-on-timeout, no pending-forever promise (§2, §4) |
| 3 | Observers/timers could leak across samples | Observers always released on completion (§2) |
| 4 | `requestAnimationFrame` used as a paint proxy | Paint/first-usable-presentation is an explicit boundary; rAF is not treated as proof of paint (§2) |
| 5 | Shared variable made `rowsAtFirstPresentation === rowsAfterSettle` tautological | Independent per-boundary DOM counts, membership-verified (§2) |
| 6 | Selection driven programmatically, so "trusted input" was not actually exercised; validity used `changeCount>0`/`Array.isArray` as proof | Trusted Playwright pointer/keyboard drivers separate from the programmatic diagnostic path; per-sample functional gate asserts **actual selected identity** and exact once-only `change` payload (§3, §4) |
| 7 | An **absent** `event-timing` entry was folded in as `0` | Event-timing summary distinguishes `unsupported` / `below-threshold` / `unobserved` / `not-applicable`; absent is **never** zero (§3) |

A-R1 also corrects the controlled-React harness path: `rerender` was a no-op, so
a controlled `onChange` updated the harness's `committedValue` but never
re-rendered the Select; the fail-closed gate correctly flagged
`nativeSelection=[]`. Assigning `rerender` in `mount()` lets a controlled
selection converge (verified: `nativeSelection=[1]`). Harness-only.

---

## 2. Measurement model (A-R1)

- **Trusted vs programmatic (§3):** timed `select`/`keyboard`/`remove` use real
  Playwright input; the programmatic path is retained only as a diagnostic and is
  never mixed into the primary numbers.
- **Independent open boundaries (§2):** `openRequest` → `firstRealizedOption` →
  `firstUsablePresentation` → `expectedRealizationCompletion` → `domQuiescence`,
  each carrying its own DOM count (membership verified; group headers split from
  options).
- **Functional validity gate (§4):** every timed sample asserts exactly-once
  `change`, convergence to the expected `selectedValues`, identity stability, host
  + shadow root, and React ingest. Any failed invariant marks the observation
  invalid and it is excluded from the valid set (retained in raw).
- **Evidence states (§5):** each workload is `QUALIFIED`, `UNSUPPORTED`,
  `NOT_QUALIFIED`, `INCOMPLETE` or `BLOCKED`. The overall verdict is `QUALIFIED`
  only if provenance, browser coverage, scenario identities, per-workload
  validity and sample counts, and raw-artifact retention all pass; otherwise
  `INCOMPLETE`. A mandatory browser launch failure is `BLOCKED`, never success.
- **Fail-closed validator (§5):** `validate-evidence.mjs` (core-only) is the sole
  gate; it never manufactures success. It is exercised by 10 negative controls
  plus a positive control.

---

## 3. Sampling (§7)

- Every timed workload: **≥ 5 warm-up + ≥ 30 valid** samples.
- Principal 1,000 cold-open / warm-reopen / select: **≥ 100 valid** samples.
- p99 is **reported but never certified** (finite-sample quantile is not a
  certified tail claim).
- Shares are never expressed as prices or "prices as shares" — every figure is a
  time (ms) with its sample count.

---

## 4. Raw retention and reconstructable statistics (§6)

- Every report embeds the **raw observations** per workload and a
  `rawArtifact` reference (JSONL location + SHA-256 + line count).
- `fixtures/stats.mjs` computes every reported statistic from the **valid raw
  set only**, using documented R-type-7 linear-interpolation quantiles;
  `recomputeFromRaw()` reconstructs the reported stats from the retained raw so
  an auditor can re-derive every number.
- The raw artifact is written incrementally per scenario (survives a crash).

---

## 5. Three-way controlled comparison (§8)

1. **published** (registry `@smilodon/core@1.25.2` + `@smilodon/react@1.16.0`)
2. **upstream** (packed current source)
3. **controlled** React models kept **distinct** — `stable-ref`,
   `equiv-arrays`, `source-replacement` — so array-identity churn is not
   conflated with controlled ownership. React incremental on/off (`eager`) is
   measured separately.

Secondary scenarios (§9): legacy full-sync (`virtualize:false`), selected-first
ordering, RTL, grouped, controlled multi, eager incremental.

---

## 6. Provenance and environment (§10)

Recorded per run and validated (fail-closed): full source commit + tree SHA,
requested and resolved package versions, installed `dist/index.js` SHA-256,
no-workspace-alias proof, package manager, build command, and host environment
(CPU count, architecture, Node, Playwright version, viewport).

---

## 7. Cross-browser (§11) — WebKit is now measured

Phase A could not launch WebKit on this host (missing `libicu74`/`libflite1`).
A-R1 runs WebKit **in the Playwright container** (`mcr.microsoft.com/playwright:v1.59.1-noble`):

- the container reaches the host harness server over the **docker0 gateway**
  (`172.17.0.1`), not `--network host`; servers bind `0.0.0.0`;
- the server is run **alongside** the WebKit worker (async spawn) so the event
  loop can serve the container;
- the worker speaks **NDJSON over interactive stdin (`docker run -i`)** and is a
  warm, long-lived worker;
- proxy env is stripped and `no_proxy=*` inside the container.

WebKit now runs the **actual workloads** (not just a launch probe). Chromium and
Firefox run as host browsers. All three engines are mandatory (§11).

---

## 8. Phase attribution (§12)

Chromium captures **source-mapped CPU profiles** over six phases; quiet waits
(idle/quiescence) are excluded from attribution so time is not fabricated from
idle gaps. WebKit has no CDP CPU profile; its phase attribution is recorded as
`profileAvailable:false` rather than emitting zeros.

---

## 9. Diagnostic experiments (§13) and budgets (§15)

`runner/analysis.mjs` is a pure function of the retained raw observations;
`analyze-report.mjs` recomputes the experiments and budgets from any saved report.

- **Experiment A — path placement** (chunked vs legacy full-sync): compares mount
  and coldOpen per size; the cost is **moved** from mount to open, not removed.
- **Experiment B — warm vs cold reopen**: warm/cold ratio; no retained-DOM fast
  path when warm ≥ cold.
- **Experiment C — DOM lifecycle**: node-identity retention/recreation; realized
  rows are not released on close and reopen reuses no retained nodes.
- **Experiment D — React controlled-model responsibility**: uncontrolled vs
  stable-ref vs equivalent-arrays vs source-replacement, plus incremental on/off.
- **Budgets**: frame-aligned **absolute** proposals and **comparative**
  `maxAllowed = baseline × factor`, both explicitly **`certified:false`**.
- **§17 settle CI**: `settle-ci.mjs` compares a baseline report and a candidate
  report per workload signature (`browser::scenario::workload`) with a
  deterministic bootstrap CI of the median — disjoint CIs ⇒ distinguishable
  difference, overlap ⇒ "no distinguishable difference". Diagnostic only
  (`certified:false`).

---

## 10. Results

> **Status: BOUNDED DIAGNOSTIC EVIDENCE ONLY — not a qualification result.**
> The exhaustive run was halted (EXEC-002). The full mandatory matrix is
> **INCOMPLETE**; see the evidence inventory (MISSING 79 / UNVERIFIABLE 36 /
> INVALID 21 / QUALIFIED 41 cells across all retained artifacts). No
> qualification verdict is claimed here.

**Lane A — deterministic harness tests.** `node --test tests/*.test.mjs`:
**67 pass / 0 fail** (~1.0 s), including 21 scenario/budget/verdict-control
tests, 4 negative controls, and the fail-closed validator controls.

**Lane B — exact 1,000-option minimal smokes** (`--scenario-ids native-single-1000`,
bounded ⇒ terminal verdict `INCOMPLETE`, `--no-profiles`; raw artifacts retained):

| target | browser | workloads | state | report |
|---|---|---|---|---|
| published | chromium | all 6 | QUALIFIED | `published-2026-12-14T11-37-26-481Z.json` |
| upstream | chromium | all 6 | QUALIFIED | `upstream-2026-12-14T11-40-44-628Z.json` |
| published | firefox | mount,coldOpen,select | QUALIFIED | `published-2026-12-14T11-44-26-013Z.json` |
| upstream | firefox | mount,coldOpen,select | QUALIFIED | `upstream-2026-12-14T11-46-58-412Z.json` |
| upstream | webkit (container) | mount,coldOpen,select | QUALIFIED | `upstream-2026-12-14T11-49-28-466Z.json` |
| published | webkit (container) | mount,coldOpen,select | QUALIFIED | `published-2026-12-14T11-52-05-381Z.json` |

WebKit now launches and runs real workloads in the Playwright container via the
docker0 gateway (`via: container:mcr.microsoft.com/playwright:v1.59.1-noble`).

**§5 setup-vs-interaction overhead finding.** From the retained Lane B / pre-stop
workload wall-clock lines, setup (per-sample remount + harness round-trips)
dominates wall time for the cheap interactions:
- `select` — ~668 ms wall/sample vs ~12 ms measured (≈ **98 % setup**);
- `keyboard` — ~637 ms wall/sample vs ~13 ms measured (≈ **98 % setup**);
- `coldOpen` / `warmReopen` — ~350 ms vs ~185 ms measured (≈ **47 % setup**).

This is why an exhaustive 36-scenario × 3-engine matrix is many hours and why
the bounded execution plan samples principal cells only and excludes the
per-phase profiles from bounded runs. Machine-readable:
`setup-profile/overhead-{published-webkit,upstream-chromium}.json`.

---

## 11. Contract checks and non-regression (§16)

- `npm run test:unit`, `npm run test:contracts` and the qualification node tests
  (`node --test qualification/sm202-select-performance/tests/*.test.mjs`) are run
  after the benchmark to avoid CPU-contention skew, capturing exit status
  per-command (`PIPESTATUS`).
- Verified: `git diff --name-only c9241fb..HEAD -- packages` is empty — **no
  production source changed**.
- Qualification node tests: 42 pass / 0 fail. ESLint (`--no-cache`): exit 0.

---

## 12. Ranked Phase B recommendations (preliminary, non-authoritative)

> Ranked from the corrected A-R1 attribution; not a commitment and not executed
> in this phase.

1. **Stop re-realizing the entire list on every open/select.** The dominant cost
   is full, dataset-linear row realization (`_renderOptions` full teardown +
   all-row `OptionRealizer.renderSingle`/`decorateBuiltInOption`), paid at
   `coldOpen` on the chunked path and at `mount` on the legacy path.
2. **Retain or reuse realized rows across close/open** (currently
   `innerHTML = ''` and nothing is released or reused).
3. **Make the viewport window reachable from the public API** — the guarded
   virtualizer is off by default and the `virtualized` prop selects the chunked
   path, not the windowed path.
4. **Reduce per-selection full re-render** (select/remove scale with realized
   rows).
5. Re-measure against the A-R1 baseline with the same fail-closed harness; add
   certified tail (p99) only once sample sizes support it.

---

## 13. Evidence index (A-R1)

- Harness/diagnostics: `qualification/sm202-select-performance/`
  (`harness/`, `scenarios/`, `fixtures/`, `runner/`, `run-benchmark.mjs`,
  `validate-evidence.mjs`, `analyze-report.mjs`, `settle-ci.mjs`, `tests/`).
- Phase A preliminary evidence (preserved, not authoritative):
  `docs/releases/SM-202-EVIDENCE/`.
- A-R1 full-run reports: `qualification/sm202-select-performance/results/`
  (gitignored; referenced by path + `rawArtifact.sha256`).

---

## 14. Verdict

**SM-202-A-R1 — PERFORMANCE QUALIFICATION INCOMPLETE (bounded qualification
ready; final qualification withheld).** The authoritative verdict string is
returned from a completed full run's `validation.verdict` via `verdictString()`
(see §5). At this time the full mandatory matrix has **not** completed; the
bounded/diagnostic Lane A (67/67) and Lane B (six exact-ID 1,000-option smokes,
including WebKit-in-container) evidence is recorded above and in
`sm202-ar1-exec002-evidence/`.
