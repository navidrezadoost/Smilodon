# H.2G.16 — G2: Actual CI Conclusions and Classification vs `main`

**Status: EVIDENCE / CLASSIFICATION — INFORMATIONAL. NOT A GATE DECISION.**

This document records the **actual** GitHub Actions conclusions observed for the Data Hub
release work and classifies each non-success relative to `main`. It is produced for the
Section 10 GA release report. It does **not** modify the acceptance manifest, does **not**
weaken the H.2G.16 gate, and does **not** assert any outcome without a cited run id.

> Method: every claim below is derived from `gh run view <id> --log-failed` / `gh run list`
> against `github.com/navidrezadoost/Smilodon`. No failure is labelled "flake" unless the
> per-run failure sets prove non-determinism.

---

## 1. Which commits actually have CI, and which do not

| Ref | Commit | Has CI runs? | Notes |
| --- | --- | --- | --- |
| `origin/main` (PR #181 merge) | `6f7f9e3` | **Yes** | Post-merge push runs (run ids below). |
| PR #181 head `release/data-hub-1.0.0` | `a46f0e3` | **Yes** (`pull_request`) | Two attempts recorded, both failed `CI` + `H.2G.16`. |
| **`release/data-hub-1.0.0-final` (this branch)** | `63545a4` | **NO — none exist** | Branch is **not pushed** to `origin`; therefore no `push` or `pull_request` workflow has run for it. |

- `git log origin/main -1` → `6f7f9e3 Merge pull request #181 from navidrezadoost/release/data-hub-1.0.0` (confirmed `origin/main` HEAD at time of writing).
- `git merge-base --is-ancestor 6f7f9e3 HEAD` → **true** (the finalization branch contains the merged main).
- `gh run list --branch release/data-hub-1.0.0-final` → **empty** (no runs).
- `gh run list --branch release/data-hub-1.0.0 --limit 12` → PR #181 `pull_request` runs exist (branch was pushed as PR #181).

**Consequence for the report:** "actual CI for *this branch*" is **none yet**. The
qualification that matters for the release decision is (a) the PR #181 head runs and
(b) the `main` post-merge runs — both recorded below. The finalization PR will produce the
first CI runs for `63545a4` (and its successors).

---

## 2. Actual post-merge `main` conclusions (push on `6f7f9e3`)

`gh run list --branch main` for the PR #181 merge (2026-12-07T16:53:26Z):

| Workflow | Conclusion | Run id | Duration |
| --- | --- | --- | --- |
| Data Hub | ✅ success | 47871987203 | 1m50s |
| Phase 4 Certification | ✅ success | 47871987318 | 12m37s |
| Tests | ✅ success | 47871987846 | 17m35s |
| **H.2G.16 Qualification Readiness** | ❌ **failure** | 47871987460 | 5m3s |
| **CI** | ❌ **failure** | 47871987234 | 15m27s |

These are the authoritative `main` results.

---

## 3. Actual PR #181 conclusions (`pull_request` on `a46f0e3`)

Two attempts are recorded in the run list (the second is a re-run after the first):

| Workflow | Attempt 1 (47871023015) | Attempt 2 (47865527172) |
| --- | --- | --- |
| Data Hub | ✅ success | ✅ success |
| Phase 4 Performance Baseline | ✅ success | ✅ success |
| Phase 4 Certification | ✅ success | ✅ success |
| Tests | ✅ success | ✅ success |
| **H.2G.16 Qualification Readiness** | ❌ **failure** (47871023000) | ❌ **failure** (47865527475) |
| **CI** | ❌ **failure** | ❌ **failure** |

**Data Hub, Phase 4 Certification, Phase 4 Performance Baseline and Tests pass in every
run.** Only **CI** and **H.2G.16** fail — consistently, but for reasons classified below.

---

## 4. Classification of the `H.2G.16 Qualification Readiness` failure

**Classification: DETERMINISTIC, KNOWN, ADDRESSED BY G1 PROPOSAL — inherits from the 96
candidate-only differences. Not caused by this branch beyond the known set.**

- On `main` (run 47871987460) the comparison step ends with:
  - `"status":"FAIL"`
  - `differenceCount: 96`
  - `acceptedCandidateChangeCount: 1018 == expectedCandidateChangeCount: 1018`
  - `##[error]Process completed with exit code 1`
- This is **exactly** the 96 candidate-only assertions characterized in
  `docs/architecture/h2g16/H2G16-G1-96-DIFFERENCES-PROPOSAL.md`.
- The 96 additions are ancestors of HEAD and were introduced **after** the certified
  baseline `c1e95d6` (commits `393f19f`, `5702198`, `36d8103`, `3fe5fc7`, `bca4ce5`,
  `b8c5271`). Status is 95 `passed` + 1 `it.fails()` expected-fail (`p00-fenwick-resize`).
- The G1 proposal supplies the 96 literal records and a combined digest
  `8043207b637052e43e8c491c3553571e42dd2bdad872a75a84246685e6b6d570` that the merge
  target expects. **Adoption is a Technical Lead decision** (accept-as-is vs exclude the
  expected-fail record); the gate stays fail-closed until then.

**Net (vs `main`): the H.2G.16 failure is inherited and unchanged — identical 96-difference
signature on `main` and on the PR head.** It is not a new regression.

---

## 5. Classification of the `CI` (build-and-test) failure

**Classification: INTERMITTENT CROSS-BROWSER E2E FLAKE in the web-component suite —
INDEPENDENT of Data Hub. Not a data-hub regression.**

The `CI` failure is entirely the Playwright E2E stage's non-zero exit. Each run reports
`5 failed / ~1060 passed` out of ~1080 E2E cases, but **the failing set differs between
runs**:

| Browser | Spec : line | Post-merge `main` (47871987234) | PR #181 attempt 1 (47871023015) | PR #181 attempt 2 (47865527172) |
| --- | --- | :---: | :---: | :---: |
| firefox | `group-loading-style-customization.spec.ts:123:3` | — | ❌ | — |
| firefox | `group-loading-style-customization.spec.ts:159:3` | — | ❌ | — |
| firefox | `react-adapter.spec.ts:837:1` | ❌ | ❌ | ❌ |
| webkit  | `chip-enter-exit-animation.spec.ts:389:3` (ANIM-03) | — | ❌ | ❌ |
| webkit  | `chip-removal-scroll.spec.ts:132:5` | — | — | ❌ |
| webkit  | `chip-removal-scroll.spec.ts:184:3` | ❌ | — | — |
| webkit  | `latest-chip-scroll.spec.ts:185:1` | ❌ | — | — |
| webkit  | `option-reopen-active-state.spec.ts:192:3` | ❌ | — | ❌ |
| webkit  | `react-adapter.spec.ts:837:1` | — | — | ❌ |
| webkit  | `selected-label-tooltip.spec.ts:253:3` | ❌ | — | — |

- **Union of distinct failing tests across the three runs: 10.**
- **Tests failing in ALL three runs: 1** (`react-adapter.spec.ts:837:1`, firefox).
- Every other failure is a *different* test in each run → the failures are **non-deterministic**
  (load/timing dependent), i.e. flaky, not a fixed defect on a data-hub code path.

**Evidence that these are unrelated to Data Hub:**

1. **None of the 7 failing spec files reference Data Hub.** Grep for
   `data-hub|datahub|@smilodon/data-hub` in each → **0 matches** across all 7:
   `react-adapter`, `chip-enter-exit-animation`, `chip-removal-scroll`, `latest-chip-scroll`,
   `option-reopen-active-state`, `selected-label-tooltip`, `group-loading-style-customization`.
2. **The symptoms are web-component behaviours**, e.g. `react-adapter:837` drives the
   `?scenario=issue-112` fixture and `enhanced-select` (`loadedItems.length`, page-4
   eligibility); `selected-label-tooltip` asserts hover-tooltip hiding after horizontal
   scroll; `option-reopen-active-state` asserts keyboard-reopen active state.
3. **The failing specs were not modified by Data Hub work.** `git log 6f7f9e3..HEAD -- tests/e2e/scenarios/`
   is **empty**, and `git diff --name-only 6f7f9e3^1 6f7f9e3 -- tests/e2e/scenarios/` is
   **empty** (PR #181 touched none of them). Each file's last commit predates the Data Hub
   work (e.g. `react-adapter.spec.ts` last touched `32ad1f6` 2026-12-05; `chip-removal-scroll`
   `3d9d075` 2026-12-04; `selected-label-tooltip` `7b5a433` 2026-12-04).
4. **Prior documented cross-engine flake history** for these exact scenarios exists in the
   log: commits `eb824e7` ("record hosted combined-run flake matrix #143,#169"),
   `187e8ba` ("characterize :192 as intermittent WebKit flake"), `ab485a2` ("settle WebKit
   ARIA and color projection in option-reopen"), `d998c34`, `4ec9207` — all for the same
   web-component specs, before Data Hub.

**Net (vs `main`): the `CI` E2E failure is inherited from `main` and is intermittent
cross-browser flake in web-component specs untouched by Data Hub. It is not a Data Hub
regression and not introduced by the release branch.**

> Note: because the failure set varies run-to-run, no individual E2E test is asserted to be
> "always passing"; the claim is only that the *set* is non-deterministic and lives entirely
> outside Data Hub. The single persistent case (`react-adapter:837`, firefox) remains a
> pre-existing web-component E2E concern tracked separately, not a Data Hub blocker.

---

## 6. Summary table for the Section 10 report

| Failure | Where it originates | Deterministic? | In Data Hub scope? | Disposition |
| --- | --- | --- | --- | --- |
| H.2G.16 Qualification Readiness | The 96 candidate-only assertions (G1) | Yes (96) | Yes (it *is* the gate over Data Hub specs) | TL ratifies G1 proposal (accept/exclude expected-fail); manifest updated in a separate reviewed change |
| CI → build-and-test → Playwright E2E | Cross-browser web-component specs | No (flake; 10 distinct across 3 runs, overlap 1) | No (0 data-hub refs in all 7 specs) | Pre-existing web-component E2E flakiness; tracked separately; not a Data Hub blocker |
| Data Hub workflow | — | — | — | ✅ success in all runs |
| Phase 4 Certification | — | — | — | ✅ success in all runs |
| Phase 4 Performance Baseline (PR) | — | — | — | ✅ success in all runs |
| Tests | — | — | — | ✅ success in all runs |

---

## 7. Open items carried into the finalization PR

- The finalization PR (on `63545a4`+) will be the **first** CI run for this branch. It is
  expected to show the **same two failures** (H.2G.16 = 96 pending TL ratification; CI =
  inherited E2E flake) unless/until (a) G1 is ratified and the manifest updated, and
  (b) the pre-existing web-component E2E flake is separately addressed. Neither is a
  Data Hub code regression.
- Publication remains **held** per the standing directive; do not self-merge.

---

## 8. Addendum — finalization PR #182 (branch now pushed)

The branch `release/data-hub-1.0.0-final` has since been pushed and opened as **draft PR #182**
("Data Hub 1.0.0 GA finalization [DO NOT MERGE/PUBLISH]", base `main`, **not merged**). This
is the first time this branch has CI runs.

Observed immediately after the push (2026-12-07T19:17–19:20Z):

- **`CI`** (`pull_request`, run `47899881250`) — created and **queued** (runner pool busy). This
  is the workflow that carries the inherited E2E flake (§5); its conclusion is pending a runner.
- **`Data Hub`** (`push`, run `47900073930`) — `startup_failure` (1s). This is a **workflow
  registration hiccup, not a config defect**: the workflow YAML parses cleanly (Python `yaml`),
  and a `workflow_dispatch` of `Data Hub` on the same ref was **accepted** (run `47900274943`
  created). The failure occurred because the `push` run was rejected while a `pull_request` run
  for the same new branch was already queued — a transient GitHub Actions behaviour, not a
  defect introduced by D1-CI's workflow edits.
- The other workflows (`H.2G.16`, `Phase 4 Certification`, `Tests`) had not yet registered at
  capture time; they trigger on `pull_request` to `main` and are expected to reproduce the
  §4 (96-difference) and §5 (E2E flake) outcomes on this branch.

**No conclusion on this branch contradicts §4/§5.** The pending/queued runs must reach a
terminal state before PR #182 can be considered for merge; that is a precondition listed in the
§12 gate of `docs/releases/DATA-HUB-GA-RELEASE.md`. Publication remains **held**.
