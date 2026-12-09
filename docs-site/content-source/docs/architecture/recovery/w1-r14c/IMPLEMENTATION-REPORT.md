# W1-R14C — Certification Remediation (Implementation Report)

**Directive:** W1-R14C — bounded remediation of the W1-R14B Technical-Lead findings.
**Required parent:** `0bd4d1ec1fd85d55d118df7f4cfdbfad759e5cb1`
**Branch:** `codex/w1-r14c-certification-remediation`
**Worktree:** `/tmp/smilodon-w1r14c`
**Core version:** **1.23.3 (UNCHANGED)**
**State:** LOCAL ONLY — no push, publish, merge, rebase, tag, version bump.
**Integration / release:** **HOLD** (unchanged).

---

## 0. Scope and authority

W1-R14B returned a **CONDITIONALLY READY** verdict at parent `0bd4d1e` with four
findings. W1-R14C authorizes **bounded remediation** of the actionable ones and
**STOPS** afterwards. W1-R15 is NOT authorized. This increment makes **no core
version change, no adapter changes, no public-API change**.

Findings addressed here:

| Finding | Description | Action in R14C |
|---------|-------------|----------------|
| F-R14B-01 | `RenderScheduler` dropped concurrent waiters for one render cycle (only one resolver settled). | **FIXED** (C1) with RED→GREEN regression proof. |
| F-R14B-02 | W1-R13B cross-subsystem tests could pass vacuously (asserted too little). | **STRENGTHENED** (C2); each scenario proven non-vacuous by mutation. |
| F-R14B-03 | Dependency graph under-counted edges (regex 135 vs AST 159). | **REWRITTEN on the TypeScript AST** (C3); counts reconciled (not a regression). |
| F-R14B-04 | Qualification limits (WebKit absent; E2E not AT certification; env-specific serve). | **DOCUMENTED / RE-VERIFIED**; see §5. |

---

## 1. Commit chain

| # | Commit | Type | Subject |
|---|--------|------|---------|
| C1 | `cbaff8c` | fix(core) | settle all concurrent waiters for a render cycle |
| C2 | `ace794c` | test(core) | strengthen W1-R13B cross-subsystem regressions to prove behavior |
| C3 | `bf6d9f0` | docs(recovery) | rewrite depgraph on TypeScript AST and correct edge counts |

Parent of the chain is the required `0bd4d1e`. **HEAD = `bf6d9f0`.**

Files changed `0bd4d1e..HEAD` (6 files, +753 / −121):

```
docs/architecture/recovery/w1-r13a/ARCHITECTURAL-AUDIT.md          (A4 section update)
docs/architecture/recovery/w1-r13a/evidence/04-dependency-graph.txt (regenerated)
docs/architecture/recovery/w1-r13a/evidence/depgraph.mjs            (AST rewrite)
packages/core/src/components/enhanced/render-scheduler.ts          (F-R14B-01 fix)  ← ONLY runtime change
packages/core/tests/w1-r13b-cross-subsystem.spec.ts                (C2 strengthen)
packages/core/tests/w1-r14c-render-scheduler-concurrent.spec.ts    (C1 new test)
```

The **only production source file changed is `render-scheduler.ts`**. Everything
else is tests, docs, and the analysis script. This is central to the regression
argument in §4.

---

## 2. C1 — `RenderScheduler` concurrent-waiter fix (F-R14B-01)

**Defect.** `packages/core/src/components/enhanced/render-scheduler.ts` kept a
single waiter/resolver per render cycle, so when multiple callers awaited the
same cycle, only one was resolved (the rest hung until timeout or were lost).

**Fix.** Waiters are stored as `Map<cycle, Set<resolver>>` with a matching
`Map<cycle, Set<timerId>>`; each waiter gets its own timeout; `pendingCount`
sums the set sizes. When a cycle settles, **every** waiter in the set is
resolved (and each timer cleared).

**RED→GREEN proof.** New spec
`packages/core/tests/w1-r14c-render-scheduler-concurrent.spec.ts` (8 tests)
failed **8/8** against the **unmodified** source
(`evidence/f01-red-reproduction.txt`), then passed **8/8** after the fix.

```
RED  (unmodified source): 8 failed (f01-red-reproduction.txt)
GREEN (with fix):         8 passed  + existing render-scheduler suites still green
```

Full unit suite: **104 files / 1507 passed / 1 skipped** (R13 baseline 1499 + the
8 new C1 tests → +8, consistent).

---

## 3. C2 — Cross-subsystem regressions strengthened (F-R14B-02)

`packages/core/tests/w1-r13b-cross-subsystem.spec.ts` was rewritten so each
scenario **proves behavior** rather than merely succeeding when little happens.
Every scenario now drives real DOM/pointer/timing and asserts observable
outcomes:

- **X01** real DOM ordering + real scroll settlement.
- **X03** real `pointerdown` toggle.
- **X06** older-after-newer via a *controlled deferred* loader — newest wins,
  and exactly one emission (`[['2']]`) is observed.
- **X09** disconnect mid-flight → result dropped, no events.
- **X12** default-off guard **and** opt-in guarded windowing via
  `estimatedItemHeight` (proves the distinction, not just "no crash").
- **X14** real `[part="chip-remove"]` click.
- **X15** tooltip actually visible and survives resize.
- **X16** `data-placement` preserved across resize.

A controlled loader helper (`deferred` / `installControlledLoader`) makes the
otherwise-racy interleavings deterministic.

**Non-vacuity proof.** Each scenario was validated by **targeted source
mutation** — the mutation had to turn the specific test RED, and the source was
then restored **byte-exact** (verified). No scenario passed under its targeted
mutation. Full spec: **22/22 pass**; with the 5 related suites: **89/89**.

The listener tracker was corrected to key by identity and to count **only
Smilodon-owned `document` listeners** (immediate caller in
`packages/core/src/`), excluding nwsapi/jsdom lazily-added `mouseover`/
`mouseout` — removing a false-negative source that previously inflated coverage
claims.

---

## 4. C3 — Dependency graph on the TypeScript AST (F-R14B-03)

`docs/architecture/recovery/w1-r13a/evidence/depgraph.mjs` was rewritten to use
the **TypeScript compiler API** instead of regex line matching:

- imports, re-exports, and `export * from`;
- **multi-line** statements;
- per-statement type-only vs runtime classification;
- unresolved-import detection;
- runtime cycles, cross-subsystem direction, fan-in;
- a reconciliation section; `DEPGRAPH_LEGACY=1` reproduces the old 135.

**Reconciliation (why 135 ≠ 159 is not a regression):**

| Measure | Value |
|---------|-------|
| Legacy regex edge count | **135** (drops 30 multi-line statements) |
| AST per-statement edges | **165** (79 type-only, 86 runtime) |
| AST distinct from→to pairs | **156** |
| Multi-line statements previously missed | **30** (25 unique pairs) |
| Runtime cycles | **0** |
| Unresolved imports | **0** |
| Module count | **67** (unchanged) |

The independent R14A AST count of **159** sits inside the corrected per-statement
range (156 distinct … 165 per-statement). **Module count is unchanged (67)**, so
no new modules appeared — the discrepancy is edge *counting* method, **not a
regression**. Output is deterministic across runs (verified).

---

## 5. Requalification (all recomputed at HEAD)

| Suite | Result | vs R13 baseline |
|-------|--------|-----------------|
| Unit (`packages/core` full) | **104 files / 1507 passed / 1 skipped** | 1499 + 8 (C1) — expected |
| Data-loading | **48 passed** | identical |
| SSR | **10 passed** | identical |
| Contracts | **73 passed / 6 skipped** | identical |
| Lint | **0 errors / 6 warnings** (pre-existing: docs-site/js/navigation.js, docs-site/js/playground.js, scripts/benchmark.js) | identical |
| Root `tsc --noEmit` | **31 errors — IDs byte-identical** | identical |
| Core `tsc --noEmit` | **53 errors — IDs byte-identical** | identical |

tsc identities were compared path+code against the frozen baseline
(`/tmp/r14c-baseline/*-tsc-ids.txt`); both match exactly (31/31, 53/53).

### 5.1 Browser E2E — parity proof (HEAD vs parent)

The W1-R14B note that a raw E2E pass-count "overstates coverage" is confirmed and
resolved by a **parity test**: the identical Playwright project
(`vanilla-chromium`) was run against **HEAD** and against a **freshly built
parent (`0bd4d1e`)** in a scratch worktree, each serving its own `dist`.

```
HEAD      (bf6d9f0): 92 passed / 49 failed / 5 skipped
Baseline  (0bd4d1e): 92 passed / 49 failed / 5 skipped
Failing spec-file set : IDENTICAL (diff empty)
Failing test-title set : IDENTICAL (diff empty)
```

The failing set (identical on both):

```
16 rtl-chip-border-visibility.spec.ts
13 arrow-container-position.spec.ts
 5 search-space-input.spec.ts
 5 disabled-option-close.spec.ts
 4 selected-label-tooltip.spec.ts
 4 group-loading-style-customization.spec.ts
 2 basic-selection.spec.ts
```

These 49 are **pre-existing properties of the playground-dev-server serve**
(CSS custom-property / RTL-dir resolution under that particular server), and
reproduce **exactly, by identity, on the untouched parent**. The result is
deterministic (confirmed serially: identical). Therefore the **only runtime
change in this increment (C1) introduces ZERO browser-observable regression** —
the strict, configuration-independent statement that matters here. See
`evidence/e2e-parity-proof.txt` and the two raw logs.

> Context: W1-R13B reported `vanilla-chromium 138/3/5` using **"an aliased Vite
> dev server"** (R13B `evidence/browser-results.txt`), a purpose-built serve
> that resolved these CSS/RTL cases. That config lived outside the repo and is
> not reconstructed here; parity-vs-parent is the stronger evidence.

### 5.2 Performance — no regression vs R13B

Benchmark `tests/performance/w1-r13b-recovery-bench.spec.ts` (REPS=9, real
Chromium), against the HEAD UMD build (`evidence/perf-r14c.json`):

| N | open p50/p95 (ms) | close | selectedReconcile | keyboard/step | nodes |
|---|-------------------|-------|-------------------|---------------|-------|
| 100 | 6.0 / 7.9 | 1.1 / 1.4 | 2.7 / 3.8 | 1.19 / 1.37 | 100 |
| 1000 | 4.9 / 5.9 | 0.9 / 1.1 | 2.2 / 2.5 | 1.11 / 1.39 | 1000 |
| 10000 | 7.1 / 8.0 | 1.0 / 1.2 | 4.5 / 5.5 | 1.31 / 1.41 | 10000 |

connect/disconnect (N=100): p50 4.0 / p95 4.6 ms. Versus R13B (open 7.3/9.3,
5.4/8.6, 8.0/10.1): **equal or faster at every size** → **no material
regression**.

### 5.3 Build

All 6 packages build successfully; `packages/react-native/src/generated/coreBundle.ts`
is a build artifact (restored, never staged).

---

## 6. Remaining risks / limitations

- **F-R14B-04 (documented, not eliminated):**
  - **WebKit not run** — binary unavailable; not claimed as passing.
  - **Browser E2E ≠ assistive-technology certification.**
  - E2E pass-count is environment-sensitive; the reliable statement is
    **parity with parent** (§5.1), which is provided.
  - The inherited tsc errors (31 root / 53 core) and 6 lint warnings are
    **pre-existing and unchanged** — not remediated here (out of R14C scope).
- C1 fixes the *correctness* of concurrent-waiter settlement; it does not
  change the scheduler's timing model or public surface.
- C3 improves analysis fidelity only; it changes **no** product code.

---

## 7. Readiness recommendation

**READY (local)** for the W1-R14B remediation scope:

- F-R14B-01 **fixed** with RED→GREEN evidence;
- F-R14B-02 **addressed** with mutation-proven non-vacuous scenarios;
- F-R14B-03 **resolved** with an AST-based graph and a reconciled, non-regression
  accounting;
- F-R14B-04 **documented** with concrete, reproducible runs.

**No regression vs parent** across unit/data-loading/SSR/contracts/lint/tsc,
**performance**, and **browser E2E (identity-parity)**.

Core stays **1.23.3**. Integration/release remain **on HOLD**. **STOP after
R14C — W1-R15 is NOT authorized.**

---

## 8. Evidence index (`evidence/`)

| File | Contents |
|------|----------|
| `f01-red-reproduction.txt` | C1 RED run (8/8 fail on unmodified source) |
| `unit-full.txt` | core unit totals (1507/1) |
| `data-loading.txt` | 48 passed |
| `ssr.txt` | 10 passed |
| `contracts.txt` | 73 passed / 6 skipped |
| `lint.txt` | 0 errors / 6 warnings |
| `tsc-root-raw.txt` / `tsc-core-raw.txt` | raw tsc output (31 / 53) |
| `e2e-parity-proof.txt` | HEAD-vs-parent parity statement + methodology |
| `e2e-vanilla-chromium-head.txt` | raw HEAD E2E run |
| `e2e-vanilla-chromium-baseline-0bd4d1e.txt` | raw parent E2E run |
| `perf-r14c.json` | benchmark JSON (REPS=9) |
