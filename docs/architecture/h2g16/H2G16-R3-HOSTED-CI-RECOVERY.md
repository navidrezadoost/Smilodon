# H.2G.16 SM-DH-GA-01-R3 — §7 Hosted CI Recovery (Addendum)

Extends [`H2G16-G2-CI-CONCLUSIONS.md`](./H2G16-G2-CI-CONCLUSIONS.md) with the post-#182 state
and the settlement-branch candidate. Method unchanged: every claim is derived from
`gh api`/`gh run view` against `github.com/navidrezadoost/Smilodon`; no failure is called a
"flake" without per-run evidence, and no failure is waived wholesale.

## A. What actually ran after PR #182 merged (`main` = `5e61e3f`)

The merge of #182 triggered post-merge push workflows, but **none executed**:

| Workflow | Run id | Result | Started | Note |
| --- | --- | --- | --- | --- |
| Tests (`test.yml`) | 47900495119 | **startup_failure** | 19:25:45Z | 0 jobs, failed in <1s — never ran |
| Phase 4 Certification | 47900488662 | **startup_failure** | 19:25:40Z | 0 jobs |
| CI (`ci.yml`) | 47900223470 | **queued** (never started) | 19:22:03Z | 7h+ without a runner |
| Data Hub (push, branch) | 47900073930 | **startup_failure** | 19:19:59Z | 0 jobs |
| Data Hub (dispatch, branch) | 47900274943 | **queued** (never started) | 19:22:46Z | 7h+ without a runner |
| CI (PR) | 47899881250 | **queued** (never started) | 19:17:01Z | 7h+ without a runner |

- `startup_failure` with **zero jobs** and sub-second duration is a GitHub startup/queue
  failure, **not** a workflow defect: all six workflow YAML files parse cleanly
  (`js-yaml` load OK), `actions/permissions` show Actions **enabled** (`allowed_actions: all`),
  and the repo is **public** (free minutes — not a billing limit). At the same moment 7 other
  runs elsewhere in the repo were `in_progress`, so the runners were healthy; these specific
  runs were orphaned/stuck.
- **Conclusion:** there are **no completed post-#182 results for `main`**. The merge's code was
  never exercised by hosted CI. Per policy I did **not** cancel/re-run other runs.

## B. Last hosted results that actually completed (candidate `6f7f9e3`, PR #181 merge)

`main` @ 2026-12-07T16:53:26Z (the pre-#182 merge):

| Workflow | Run id | Result |
| --- | --- | --- |
| Tests | 47871987846 | ✅ success (17m35s) |
| Phase 4 Certification | 47871987318 | ✅ success (12m37s) |
| Data Hub | 47871987203 | ✅ success |
| **CI** | 47871987234 | ❌ failure |
| **H.2G.16 Qualification Readiness** | 47871987460 | ❌ failure |

### CI → `build-and-test` → E2E (step 12)

`1060 passed, 5 failed, 15 skipped` (11.2m). The 5 failures:

| Browser | Spec : line | Data-hub refs in spec |
| --- | --- | --- |
| firefox | `react-adapter.spec.ts:837:1` | 0 |
| webkit | `chip-removal-scroll.spec.ts:184:3` | 0 |
| webkit | `latest-chip-scroll.spec.ts:185:1` | 0 |
| webkit | `option-reopen-active-state.spec.ts:192:3` | 0 |
| webkit | `selected-label-tooltip.spec.ts:253:3` | 0 |

Classification (unchanged from §5 of the base doc): **intermittent cross-browser web-component
E2E flake, independent of Data Hub** — 10 distinct failures across 3 runs, only
`react-adapter:837` (firefox) persistent; the failing set differs run-to-run; none of the spec
files reference data-hub and none were modified by this branch. **Not a Data Hub regression.**

### H.2G.16 → `assertion-inventory` → baseline comparison (step 7)

`status: FAIL, differenceCount: 96, acceptedCandidateChangeCount: 1018 == expected 1018`.
This is the **G1 96 candidate-only assertions**. **Resolved on this branch (R3 §2):** the
historical-acceptance-manifest now carries the corrective `authorizedIdentitySetDigest`
(`d5fe3ebd…`, candidate `93026418`), `H2G16-R3-COMPARISON-RESULT.json` records
`status: PASS, differenceCount: 0` (1114 == 1114), and the three H2G16 evidence-integrity
suites pass locally (9 + 14 + 11). The other four H.2G.16 jobs (security audit, locked
build/type/unit/contracts, Core Node18 consumer, packed Svelte consumer) were already
success in run 47871987460.

## C. Disposition for the settlement branch (final candidate)

- The settlement branch (`release/data-hub-1.0.0-settlement`) is the **first** ref to carry
  both the NodeNext `.d.ts` fix (§5) and the accepted H.2G.16 identities (§2). Its CI runs are
  the authoritative completed results for the final candidate; they are captured in the
  settlement PR once pushed.
- **Expected:** Data Hub ✅ (NodeNext gate now green, §5); H.2G.16 ✅ (diff 0, §2); Tests/
  Phase 4 ✅; CI may still show the inherited web-component E2E flake (same 5, 0 data-hub
  refs) — classified above, **not a Data Hub blocker**.
- No blanket waiver: the H.2G.16 failure is *fixed* (not waived); the CI E2E flake is
  *classified with evidence* as pre-existing and out-of-scope, tracked separately.
- Publication remains **held**; the settlement PR is **not self-merged**.
