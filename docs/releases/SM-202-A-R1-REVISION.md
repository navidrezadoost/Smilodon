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
> is updated only with **bounded/diagnostic** Lane A + Lane B evidence, plus
> the EXEC-003 execution-recovery acceptance (Gates A/B/C); the mandatory
> qualification matrix is **not** complete, so the A-R1 verdict is
> **INCOMPLETE** (not `QUALIFIED`). Final qualification is intentionally
> withheld until the bounded qualification plan in
> `sm202-ar1-exec002-evidence/.../HANDOFF-EXEC-002.md` is executed with budget,
> checkpoint and resume controls.
>
> **EXEC-003 candidate identity.** The execution-recovery acceptance was run
> against the containment candidate **`59f3bdafa65fcc37cdbb4eb94b28a0ed8918e190`**
> (tree **`9ea482c6e16421afb8dda1158dcb09cda5dc00de`**) in an isolated clean
> worktree (`/tmp/sm202-cand`). Gates A, B and C are recorded in §15.
> **These results are execution-recovery diagnostics, not final qualification
> evidence**; historical Lane B artifacts were produced at pre-containment
> revisions and do **not** certify the `59f3bda` tree.
>
> **Evidence classification (kept distinct, nothing retroactively relabelled):**
> (a) Phase A preliminary — `docs/releases/SM-202-EVIDENCE/`;
> (b) execution-recovery diagnostics — the six Lane B smokes in
> `sm202-ar1-exec002-evidence/2026-12-14T11-32-15Z/`;
> (c) corrected bounded candidate smoke — Gate C in
> `sm202-ar1-exec002-evidence/2026-12-14T12-40-00Z-gate-c/`;
> (d) final authoritative qualification evidence — **does not exist yet**.
> Sealed archives: `/home/navidrezadoost/sm202-evidence-archive/` (SHA-256 in §15).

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
> **INCOMPLETE**. The deduplicated coverage table is below (§10.1); the
> historical inventory keyed by `(target, browser, scenarioId)` over all
> retained artifacts is **45 QUALIFIED / 34 UNVERIFIABLE / 20 INVALID / 78
> MISSING** (177 cells — corrected; earlier drafts carried stale counts
> 41/36/21/79). These are **inventory counts, not a qualification percentage**,
> and **none** of the historically QUALIFIED cells were produced from the
> final candidate tree `59f3bda` (§10.1).

**Lane A — deterministic harness tests.** `node --test tests/*.test.mjs` from
the clean `59f3bda` worktree: **67 pass / 0 fail** (exit 0, ~1.0 s), including
the 21 scenario/budget/verdict-control tests, negative controls 1–10, and the
fail-closed validator controls (Gate A, §15).

**Lane B — six exact 1,000-option minimal smokes** (`--scenario-ids native-single-1000`,
bounded ⇒ terminal verdict `INCOMPLETE`, `fullQualification:false`; raw artifacts retained).
All six were produced at pre-containment commit `c7cd05d` / tree `f3d1ea2b`:

| target | browser | workloads | workload states | validation verdict | report |
|---|---|---|---|---|---|
| published | chromium | all 6 | QUALIFIED | INCOMPLETE (bounded) | `published-2026-12-14T11-37-26-481Z.json` |
| upstream | chromium | all 6 | QUALIFIED | INCOMPLETE (bounded) | `upstream-2026-12-14T11-40-44-628Z.json` |
| published | firefox | mount,coldOpen,select | QUALIFIED | INCOMPLETE (bounded) | `published-2026-12-14T11-44-26-013Z.json` |
| upstream | firefox | mount,coldOpen,select | QUALIFIED | INCOMPLETE (bounded) | `upstream-2026-12-14T11-46-58-412Z.json` |
| upstream | webkit (container) | mount,coldOpen,select | QUALIFIED | INCOMPLETE (bounded) | `upstream-2026-12-14T11-49-28-466Z.json` |
| published | webkit (container) | mount,coldOpen,select | QUALIFIED | INCOMPLETE (bounded) | `published-2026-12-14T11-52-05-381Z.json` |

WebKit now launches and runs real workloads in the Playwright container via the
docker0 gateway (`via: container:mcr.microsoft.com/playwright:v1.59.1-noble`).
Gate B independently re-validated all six against their raw artifacts (§15):
target/browser/scenario/workload identity agree, `rawArtifact` SHA-256 and line
counts match (386/386/245/245/245/245), report statistics reconstruct exactly
from raw, workload states are QUALIFIED, and the overall verdict is
`INCOMPLETE` as expected for bounded smokes. They are **not** re-run merely
because the terminal verdict is partial by design.

### 10.1 Deduplicated coverage table (corrected)

Coverage key: `source revision + package artifact + browser + scenario +
workload + configuration + measurement schema`. The historical inventory
classifies each `(target, browser, scenarioId)` cell with the *best* state
across workloads; the columns below split that by the **source revision** that
produced the cell (so a cell's revision is explicit, and an old-revision cell
is never mistaken for candidate qualification).

**By classification and source revision (177 historical cells):**

| source revision | QUALIFIED | UNVERIFIABLE | INVALID | MISSING |
|---|---|---|---|---|
| `9cf8826` | 29 | 0 | 8 | 0 |
| `84a6a73` | 11 | 0 | 0 | 0 |
| `c7cd05d` | 4 | 0 | 0 | 0 |
| `a04ad4d` | 1 | 0 | 1 | 0 |
| none (null provenance) | 0 | 34 | 11 | 78 |
| **total** | **45** | **34** | **20** | **78** |

**By classification and target/browser (177 cells):**

| target/browser | QUALIFIED | INVALID | UNVERIFIABLE | MISSING |
|---|---|---|---|---|
| published/chromium | 1 | 0 | 17 | 14 |
| published/firefox | 1 | 0 | 11 | 17 |
| published/webkit | 1 | 11 | 0 | 17 |
| upstream/chromium | 22 | 1 | 6 | 0 |
| upstream/firefox | 19 | 7 | 0 | 3 |
| upstream/webkit | 1 | 1 | 27 | 0 |

**Mandatory matrix (10 mandatory scenario IDs × 6 target/browser = 60 required
unique cells): 16 QUALIFIED (all historical, pre-`59f3bda`) / 44 not qualified.**
Split by revision of the 16 historically QUALIFIED mandatory cells:
`9cf8826` → 9 (upstream/firefox); `84a6a73` → 7 (upstream/chromium);
`c7cd05d` → 3 (published × three browsers for `native-single-1000`);
`a04ad4d` → 1 (upstream/chromium `native-single-100`).

**Final-candidate qualification (tree `59f3bda`):**
`required unique cells` (mandatory, for this exact tree) = 60;
- `qualified unique cells` = **0** (no mandatory cell has been executed and
  certified at `59f3bda`);
- `diagnostic-only cells` = **2** (Gate C: published/chromium and
  upstream/chromium, `native-single-1000` / `select` only, bounded, verdict
  INCOMPLETE by design — **not** qualification);
- `remaining invalid / unverifiable / missing cells` for `59f3bda` = 58 (the
  44 historically non-qualified mandatory cells plus the 14 mandatory cells
  never executed; the two Gate C cells reduce "missing" only diagnostically).

Every cell's class is one of QUALIFIED / UNVERIFIABLE / INVALID / MISSING (per
scenario) and per-workload QUALIFIED / NOT_QUALIFIED / BLOCKED / UNSUPPORTED;
the overall matrix verdict is `INCOMPLETE` and no qualification percentage is
claimed.

### 10.2 Setup-vs-interaction overhead finding (final, EXEC-003)

Wall time per sample is **not** interaction latency. From the retained
workload wall-clock lines, the non-selection overhead (per-sample remount +
trusted-input harness round-trips + reset/open setup + verification/teardown)
dominates the cheap interactions. For `native-single-1000` / `select` on
upstream chromium: **total wall ≈ 668 ms/sample, measured selection ≈ 12 ms,
non-selection overhead ≈ 656 ms (≈98 %)**. This overhead must **not** be
labelled SDK interaction latency; the measured `select` boundary is
selection-convergence only and keeps setup/remount, dropdown opening,
interaction dispatch, selection convergence, presentation, and
verification/teardown distinct.

- upstream chromium (`overhead-upstream-chromium.json`): warmReopen 105 samples
  37200 ms → 354.3 ms/sample vs 185.9 ms measured (overhead 168.4, 47.5 %);
  mount 35/200 → 5.7 vs 2.85 (2.9, 50.1 %); coldOpen 105/36800 → 350.5 vs 185.7
  (164.8, 47 %); **select 105/70100 → 667.6 vs 11.75 (655.9, 98.2 %)**; keyboard
  35/22300 → 637.1 vs 12.65 (624.5, 98 %).
- published webkit (`overhead-published-webkit.json`, total wall 118300 ms):
  mount 35/300 → 8.6 vs 4 (4.6, 53.3 %); coldOpen 105/43500 → 414.3 vs 219.5
  (194.8, 47 %); **select 105/74500 → 709.5 vs 15 (694.5, 97.9 %)**.

This is why an exhaustive 36-scenario × 3-engine matrix is many hours and why
the bounded execution plan samples principal cells only and excludes the
per-phase profiles from bounded runs. Machine-readable:
`setup-profile/overhead-{published-webkit,upstream-chromium}.json` in the
sealed archive.

---

## 11. Contract checks and non-regression (§16)

- `npm run test:unit`, `npm run test:contracts` and the qualification node tests
  (`node --test qualification/sm202-select-performance/tests/*.test.mjs`) are run
  after the benchmark to avoid CPU-contention skew, capturing exit status
  per-command (`PIPESTATUS` / `set -o pipefail`).
- Verified: `git diff --name-only c9241fb..HEAD -- packages` is empty — **no
  production source changed**. The dirty worktree file
  `packages/react-native/src/generated/coreBundle.ts` is untouched and excluded
  from this branch's commits.
- Qualification node tests (clean `59f3bda` worktree, Gate A):
  **67 pass / 0 fail, exit 0** (earlier draft's 42 was stale). ESLint
  (`--no-cache`): exit 0.

### 11.1 Scoped diff inventory (`main...HEAD`, 10 commits)

- **41 files, +13337 / −1.** No `coreBundle.ts`, no production source, no
  `package.json` / lockfile, no dependency or version change.
- Docs: `SM-202-A-R1-REVISION.md`, `SM-202-PERFORMANCE-ATTRIBUTION-REPORT.md`,
  `REACT-SM-201-CONTROLLED-SELECTION-HANDOFF.md`, `SM-202-EVIDENCE/*.json` (4).
- Harness/tests/diagnostics: `qualification/sm202-select-performance/**` (35
  files), `.eslintrc.json`, `.gitignore`.
- Raw traces and evidence archives are **excluded** from the PR.

---

## 12. Ranked Phase B optimization proposal (proposal only — NOT implemented)

> Ranked from the corrected A-R1 attribution and the EXEC-003 Gate C smoke.
> **Proposal only**: none of these are implemented in this branch, no production
> rendering source is changed, and nothing here claims a measured speed-up.
> Each candidate lists the source functions, the exact triggering operation,
> the confirmed evidence, the expected measurable benefit, functional risks,
> smallest safe scope, focused tests, and a before/after benchmark. All are
> judged against the fail-closed A-R1 harness (same boundaries, same validity
> gates); the `select` measured window is *selection-convergence only*, so
> improvement claims must be made on the matching boundary and never on wall
> time.

**Evidence base common to all candidates.** `_renderOptions()`
(`packages/core/src/components/enhanced-select.ts:5821`) begins with
`this._optionsContainer.innerHTML = ''` — a full DOM teardown of the list on
every render — then rebuilds filtered indices, the render plan, the guarded
virtualizer (only when `_guarded.isActive`) or the chunked path, else
`filteredIndices.forEach(... _renderSingleOption ...)`. Each option is built by
`OptionRealizer.renderSingle()` (`enhanced/option-realizer.ts:81`): `new
SelectOption(...)`, `decorateBuiltInOption()` (`dom-realizer.ts:91`), an
`optionRemove` listener, append, `ensureRendered()`. The `domLifecycle`
observations in the six Lane B reports show `completionVsReopen retained 0 /
recreated 1000`, `reopenedNotReused 1000`, `retainedAfterClose 920`, i.e. a
close+reopen discards realizable rows rather than reusing them.

### Candidate A — avoid unnecessary full DOM teardown on reopen (reuse rendering state)

- **Relevant source functions:** `_renderOptions()`
  (`enhanced-select.ts:5821`, the `innerHTML = ''` teardown),
  `_handleOpen()` (`:2771`), `_handleClose()` (`:2822`, which already keeps
  the option DOM), `_renderSingleOption` → `OptionRealizer.renderSingle()`
  (`option-realizer.ts:81`), `decorateBuiltInOption()` (`dom-realizer.ts:91`).
- **Exact triggering operation:** close-then-open (warm reopen) and any
  `_renderOptions()` call that rebuilds option rows whose realization inputs
  (data, virtualize flag, configuration) have not changed since the last build.
- **Confirmed evidence:** `domLifecycle.completionVsReopen.retained = 0`,
  `recreated = 1000`, `reopenedNotReused = 1000`; warm-reopen measured median
  ≈ 185 ms on `native-single-1000` (Lane B, chromium) with the full teardown in
  the open path.
- **Expected measurable benefit:** warm reopen stops paying the
  all-row realization cost (~1000 rows recreated → reuse); the `warmReopen`
  boundary drops toward the no-remount cost. Primary metric: `warmReopen`
  measured median at the same boundary; secondary: rows recreated per reopen.
- **Functional regression risks:** stale rows after data/filter/selection
  changes; differing option identity/order after `selected-first`/grouping;
  stale ARIA/active-option state; the change must not leak the existing
  validity gate (exactly-once `change`, selected identity).
- **Smallest safe scope:** track a realization key (data reference + config +
  virtualize + order) in `_renderOptions()`; when an open/close leaves the key
  unchanged, skip the teardown and reuse the already-realized rows instead of
  re-running `_renderSingleOption` for every row. Do **not** touch the legacy
  full-sync or custom-renderer paths in the first cut.
- **Focused tests required:** `domLifecycle` retain/reuse assertions on
  close→reopen; identity/order stability after reuse; invalidation on data
  mutation and on `selected-first`/RTL/grouped re-render; the existing negative
  controls and `assertSelected` cardinality gate.
- **Before/after benchmark:** `native-single-1000` `warmReopen` (and `coldOpen`
  unchanged as control), chromium + one other engine, using the same A-R1
  harness/boundaries; report measured median, rows recreated, and the
  `domLifecycle` retained/recreated counts; `certified:false` unless the full
  sample plan runs.

### Candidate B — avoid full-list reconstruction after selection

- **Relevant source functions:** `_selectOption()` (`enhanced-select.ts:3672`,
  the single-mode `this._renderOptions()` after
  `_dispatchSelection({type:'SELECT_KEY_REQUEST'})`), the multi-mode
  `_renderOptions()` after `TOGGLE`, `_handleOptionRemove()` (`:3805`),
  `_renderOptions()` itself, and `_applySelectionStyles`/the option style pass
  that calls `_renderOptions()`.
- **Exact triggering operation:** a trusted pointer/keyboard selection (`select`
  / `keyboard` workloads) and chip removal — the post-selection
  "re-render to update all option styles" call.
- **Confirmed evidence:** `select` on `native-single-1000` is ~12 ms measured
  (Lane B, all targets) after the selection; the `domLifecycle` shows the
  list is fully rebuilt on the render path; `_selectOption` calls
  `_renderOptions()` on every selection. The full list rebuild is unnecessary
  for a single selected-identity change.
- **Expected measurable benefit:** `select` (and `keyboard`/`remove`) measured
  median reduction for the selection-convergence boundary; rows re-realized per
  selection → 0 (style/ARIA update only).
- **Functional regression risks:** stale `aria-selected`/selected styling;
  multi-select chip state; `selected-first` ordering re-sort must still occur
  when configured; `change` cardinality/identity gate.
- **Smallest safe scope:** replace the post-selection full
  `_renderOptions()` with a targeted selected-style/ARIA refresh for the
  previously and newly selected option nodes; keep the full rebuild only when
  ordering (`selected-first`) or filtering actually changes.
- **Focused tests required:** selected identity + exactly-once `change` gate
  (unchanged); ARIA/selected-class on old and new option; multi-select
  toggle; `selected-first` still reorders; keyboard selection; negative
  controls.
- **Before/after benchmark:** `select` and `keyboard` on `native-single-1000`
  at the same convergence boundary; report measured median/p95, rows recreated
  per selection, and callback cardinality; `certified:false` for a bounded run.

### Candidate C — reduce repeated option decoration / layout work

- **Relevant source functions:** `decorateBuiltInOption()` (`dom-realizer.ts:91`
  — classNames, `dir`, `part`, `dataset` index/value/smIndex,
  `data-sm-selectable`/`smValue`), `OptionRealizer.renderSingle()`
  (`option-realizer.ts:81`), `_renderSingleOption`
  (`enhanced-select.ts`), and the per-option `getBoundingClientRect`/layout
  reads in the harness row listing (`harness/app.js listOptionRows`) used by the
  trusted path.
- **Exact triggering operation:** realizing each of the N options at open/mount
  (and any path that re-decorates every option), plus layout reads that force
  synchronous layout per option.
- **Confirmed evidence:** `coldOpen` measured ≈ 185 ms (chromium, upstream) and
  `mount` ≈ 2–6 ms; cost scales linearly with realized rows (≈0.18 ms/row at
  1000). `domLifecycle` rows at completion = 1000, i.e. every row is realized
  and decorated.
- **Expected measurable benefit:** lower per-row decoration/layout cost so the
  dataset-linear slope of `coldOpen`/`mount` decreases; same-boundary measured
  median and a reduced ms/row.
- **Functional regression risks:** missing `part`/dataset/ARIA attributes
  consumed by consumers and CSS; layout-avoidance must not change row rects
  observed by trusted input; cross-shadow styling.
- **Smallest safe scope:** avoid per-row synchronous layout reads (batch/
  defer where the harness does not require an immediate rect), and hoist
  invariant decoration (shared `part`, static directories) out of the per-row
  loop; keep the dataset/identity attributes exactly as-is.
- **Focused tests required:** attribute contract tests for decorated options;
  trusted click still resolves the same rect/identity; negative controls;
  `domGrowth`/row counts unchanged.
- **Before/after benchmark:** `coldOpen` and `mount` on `native-single-1000`
  (and `mount` on 100), report measured median and ms/row; `certified:false`
  for a bounded run.

### Candidate D — viewport-windowed rendering (higher-risk architectural alternative)

- **Relevant source functions:** `GuardedVirtualizationController`
  (`enhanced/guarded-virtualization.ts` — `requested` set only in
  `updateWindow(scrollTop, viewportHeight)`, `isActive`, `hasVirtualizer`),
  `_renderOptions()`'s guarded branch (`_appendGuardedTopSpacer` /
  `_appendGuardedBottomSpacer`), `enhanced-select.ts` `virtualize` config, and
  the `virtualized` prop path (which today selects the chunked path, not the
  windowed one).
- **Exact triggering operation:** opening/rendering a large list — the windowed
  path is not the default; the chunked path (`CHUNK_SIZE 80` via rAF) is what
  `virtualize:true` exercises.
- **Confirmed evidence:** `coldOpen`/`mount` scale with the full dataset
  (1000 rows realized at completion, 10000-option cells historically
  INVALID/UNVERIFIABLE), so windowing is the only candidate that changes the
  O(N) to O(viewport) scaling; it is higher-risk because it changes what the DOM
  contains.
- **Expected measurable benefit:** `coldOpen`/`mount` sub-linear in dataset size
  (realized rows ≈ viewport window), for very large lists (10,000). Not a win
  for 1,000 at this boundary necessarily.
- **Functional regression risks:** trusted pointer targets and keyboard option
  traversal must see windowed rows; ARIA `aria-setsize`/`aria-posinset`;
  scroll-to-selected; `domGrowth` semantics; search/filter re-window; consumer
  assumptions about row count; this is the largest blast radius.
- **Smallest safe scope:** expose the existing guarded windowed path behind an
  explicit opt-in only (do not make it default); keep it out of this phase —
  it is a proposed alternative for a separate, larger change.
- **Focused tests required:** the full existing validity gates under windowing;
  keyboard traversal across the window; scroll-to-selected; trusted input rect
  resolution; ARIA position sizing; `domGrowth` under windowing.
- **Before/after benchmark:** `coldOpen` at 1,000 and 10,000 (sub-linear slope),
  same boundaries; report realized-row count vs dataset size;
  `certified:false` for bounded runs.

**Ranking.** A and B are the smallest, highest-confidence, DOM-lifecycle-proven
candidates (A reuses retained state; B removes a full rebuild on selection).
C lowers the per-row slope. D is the architectural alternative for 10,000-option
scaling and carries the largest risk. No candidate is implemented in this phase.

---

## 13. Evidence index (A-R1)

- Harness/diagnostics: `qualification/sm202-select-performance/`
  (`harness/`, `scenarios/`, `fixtures/`, `runner/`, `run-benchmark.mjs`,
  `validate-evidence.mjs`, `analyze-report.mjs`, `settle-ci.mjs`, `tests/`).
- Phase A preliminary evidence (preserved, not authoritative):
  `docs/releases/SM-202-EVIDENCE/`.
- A-R1 full-run reports: `qualification/sm202-select-performance/results/`
  (gitignored; referenced by path + `rawArtifact.sha256`).
- **Sealed evidence archive (stable location):** unordered
  `qualification/sm202-select-performance/results/` and the raw traces are
  **not** in the source PR; the durable archive is
  `/home/navidrezadoost/sm202-evidence-archive/` (§15).

---

## 14. Verdict

**SM-202-A-R1 — PERFORMANCE QUALIFICATION INCOMPLETE (bounded qualification
ready; final qualification withheld).** The authoritative verdict string is
returned from a completed full run's `validation.verdict` via `verdictString()`
(see §5). At this time the full mandatory matrix has **not** completed; the
bounded/diagnostic Lane A (67/67) and Lane B (six exact-ID 1,000-option smokes,
including WebKit-in-container) evidence is recorded above and in
`sm202-ar1-exec002-evidence/`.

The EXEC-003 execution-recovery acceptance (§15) is complete and passed; it is
**execution-recovery diagnostics**, not final qualification. The Phase B
proposal (§12) is ready for Technical Lead review.

---

## 15. EXEC-003 execution-recovery acceptance (Gates A, B, C)

Candidate under test: **`59f3bdafa65fcc37cdbb4eb94b28a0ed8918e190`**, tree
**`9ea482c6e16421afb8dda1158dcb09cda5dc00de`**, clean isolated worktree
`/tmp/sm202-cand` (HEAD + tree verified). `main` baseline is `c9241fb` (PR #223
merged); this branch is 10 commits ahead.

**Gate A — deterministic integrity (PASS).** From the clean `59f3bda` worktree,
`node --test tests/*.test.mjs` → **tests 67, pass 67, fail 0, cancelled 0,
skipped 0, todo 0, exit 0** (`set -o pipefail`). Negative controls 1–10 present
and passing (failed convergence, duplicate callbacks, wrong identity, missing
scenario, insufficient samples, missing provenance, duplicate scenario
identity, missing raw, launch failure as success, timeout as success), plus
exact-ID selection, invalid-observation FAIL, resume provenance mismatch and
INCOMPLETE cell re-run. (A first attempt in the clean worktree failed 2 files
only because the worktree lacked `node_modules`/`jsdom`; satisfied with a
read-only symlink — not a candidate failure.)

**Gate B — evidence replay (PASS as diagnostics).** All six Lane B reports
re-validated against raw (`2026-12-14T11-32-15Z`, §10): provenance
`c7cd05d`/`f3d1ea2b`; raw SHA-256 and line counts match files
(386/386/245/245/245/245); statistics reconstruct exactly from raw with R-type-7
+ `toFixed(2)` rounding; workload states QUALIFIED; `validation.verdict =
INCOMPLETE` and `fullQualification:false` as expected. `select` interactionIds
are strictly increasing and unique where present; full-record duplicates occur
only for coarse discrete `mount`/`coldOpen` timing values and are coincidental
(not duplicate counting of one observation). No invalid-as-valid, no missing
raw, no duplicate double-counting. All six are pre-containment and therefore
**do not certify `59f3bda`**.

**Gate C — immutable-candidate bounded smoke (PASS as diagnostic).** ONE exact
scenario (`native-single-1000`), ONE explicit workload (`select`), ONE fixed
browser (Chromium 147.0.7727.15), finite budget (`--run-budget-ms 300000`,
`--no-profiles`), both from clean `59f3bda`, both terminal verdict `INCOMPLETE`
(exit 3 by design, `*-latest.json` not updated, pageErrors 0):

| target | installed core sha256 | samples | valid | state | median | p95 | min–max | report |
|---|---|---|---|---|---|---|---|---|
| published (`@smilodon/core@1.25.2`, `@smilodon/react@1.16.0`) | `260c2711…da743e` | 105 | 100 | QUALIFIED | 12.6 ms | 15.42 | 8.5–19.2 | `published-2026-12-14T12-38-36-285Z.json` |
| upstream (packed `59f3bda`) | `24dc9e7c…a20e99c` | 105 | 100 | QUALIFIED | 12.5 ms | 14.3 | 8.3–18.4 | `upstream-2026-12-14T12-36-52-799Z.json` |

Provenance `sourceCommitSha = 59f3bda…`, `sourceTreeSha = 9ea482c6…`; upstream
tarballs `smilodon-core-1.25.2.tgz` (`3b308b25…4e449c9`) and
`smilodon-react-1.16.0.tgz` (`2fc9a92f…c71e3c2`). Every non-warmup sample used
the trusted pointer path (`trusted.path = trusted-pointer`), `valid = true`,
`timedOut = false`, `error = null`, `invalidReason = null`; the `assertSelected`
gate verified selected identity + exactly-once `change` callback. This is a
diagnostic smoke, **not** a substitute for final statistical sample counts.

**Sealed immutable evidence archive** (`/home/navidrezadoost/sm202-evidence-archive/`):

| archive | bytes | SHA-256 |
|---|---|---|
| `sm202-ar1-exec002-historical-2026-12-14T11-32-15Z.tar` | 42772480 | `f6d0341bb7ee12025353687bff78801a13d30c899b4bf7d6f77cf7a30eac591d` |
| `sm202-ar1-exec003-gate-c-2026-12-14T12-40-00Z.tar` | 430080 | `b42b58d0f78ddb388ad6beabbd4b094e14e720309768c50ee43a6bbad3d0febb` |

Both extracted and internally checksum-verified (`SHA256SUMS.txt`, 77 + 8
entries OK). The archive preserves the (a)/(b)/(c)/(d) distinction; no
historical artifact was deleted, overwritten or relabelled.

### 15.1 Hosted CI status (PR #224)

The first hosted CI run on this PR surfaced a real defect in the containment
commit `59f3bda`: `qualification/sm202-select-performance/run-benchmark.mjs`
called `loadCheckpoint(...)` in the `--resume` path without defining/importing
it, so `eslint .` failed (`no-undef` at `run-benchmark.mjs:418`) and three jobs
(`build-and-test`, `Regression, lint, and build (Node 20)`, `Locked build,
type, unit, and contract checks (Node 22)`) failed. Fixed in the follow-up
commit **`9918123`** (`fix(sm-202): define missing loadCheckpoint used by
--resume`), which adds the loader (reads prior `results/<target>-*.json`,
ignores non-authoritative `*-latest.json`, classifies a cell QUALIFIED only
when all workloads are QUALIFIED, carries provenance + scenario for
`planResume`). That commit is a **qualification-harness fix only** — no
production source, dependency or test change.

**Candidate tree identity.** The Gate C evidence was produced from tree
`9ea482c6…` (candidate `59f3bda`). The `loadCheckpoint` fix changes the tree to
`48d35f5b1fd04db88df513086ee71915b51e73d3` (HEAD `9918123`). Gate A + local lint
were re-run on the fixed tree (`67/67`, exit 0, lint clean); Gate C is not
re-run because the fix only affects the `--resume` code path (not exercised by
the non-resume Gate C smoke) — stated as an identity note, not a claim that the
`59f3bda` tree is the final PR head.

CI results after the fix (run `49291324639` / `49291324770` / `49291324658`):
**26 pass, 2 fail, 0 pending** (final state):
- **`Chromium browser performance baseline (Node 20)` — FAIL (infrastructure):**
  Playwright browser install failed because the runner's apt fetch of
  `https://packages.microsoft.com/ubuntu/24.04/prod` returned `403 Forbidden`
  (`Installation process exited with code: 100`). Not code-related.
- **`build-and-test` — E2E failures (PRE-EXISTING on `main@c9241fb`):**
  `tests/e2e/scenarios/react-adapter.spec.ts:837`,
  `sm192-load-more-label.spec.ts` (load-more fetchLimit / pageSize / terminal
  exhaust), `group-loading-style-customization.spec.ts:159` timing out in
  Firefox/WebKit. The same `build-and-test` job failed on `main@c9241fb`
  (CI run `49217502592`) with the identical E2E test failures — this is an
  outstanding baseline failure, not caused by this branch.
- `Tests` workflow: **success** on `9918123`.
- Local qualification tests: 67/67 (Gate A) on the fixed tree.

No failure is claimed resolved that was not re-run; the two unresolved failures
above remain open.

**Local checks on the fixed tree** (`48d35f5b`, clean worktree):
`node --test tests/*.test.mjs` → 67 pass / 0 fail, exit 0;
`npx eslint qualification/sm202-select-performance/run-benchmark.mjs` → exit 0.
