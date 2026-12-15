# H.2G.16 — SM-202-B2: Ratification Main-Push Verification (TL-H2G16-SM202-B2-001)

**Decision: TL-H2G16-SM202-B2-001 — APPROVED (Technical Lead).**
**Verdict: `TL-H2G16-SM202-B2-001 — RATIFIED AND MAIN-PUSH VERIFIED`.**

This record captures the post-merge evidence for the governance-only ratification PR
#232. It records what the hosted `main` (event `push`) `H.2G.16 Qualification Readiness`
workflow reported on the merge commit, and confirms the manifest state on `main`.
It changes no source, test, workflow, script, or manifest byte.

---

## 1. Merge lineage

| Item | Value |
| --- | --- |
| Ratification PR | #232 (`chore/h2g16-sm202-b2-ratification`) → `main` |
| Merged by | `navidrezadoost` (maintainer) at `2026-12-15T14:31:56Z` |
| Merge commit | `6a2e0dcb7c17f564583bdfa4f8eea2c7868ff6fd` |
| Merge tree | `85fb45572efb7f30663d5d2d7c588c150ded4e67` |
| Parents | `e7f0e133d4dd7eeea3b24f9a566c50930cfa60f1` (pre-ratification `main`) + `32fe5f4db14c35e0092963c6e521c3812c208d74` (PR head) |
| Merge diff (`e7f0e13..6a2e0dc`) | 4 files, +300/−21: `H2G16-SM-202-B2-DECISION.md` (new), `H2G16-SM-202-B2-DIFFERENCES-PROPOSAL.md`, `H2G16-SM-202-B2-PROPOSED-RECORDS.json`, `historical-acceptance-manifest.json` |
| Implementation PR #231 | merged at `e7f0e133d4dd7eeea3b24f9a566c50930cfa60f1` |
| Implementation commit (introducing) | `9775ec6eebc681b8edf6af3fa7b7cad5e73ebede` |
| Certified baseline (unchanged) | `c1e95d637ddbdda426448e8944c7bfe766e6b7fa` |

The PR was merged by the maintainer; the governance branch did not self-merge.

## 2. Main-push H.2G.16 result

`H.2G.16 Qualification Readiness` — run `49564007585` (event `push`, head
`6a2e0dcb7c17f564583bdfa4f8eea2c7868ff6fd`, created `2026-12-15T14:32:00Z`,
completed `success` at `2026-12-15T14:35:36Z`):
<https://github.com/navidrezadoost/Smilodon/actions/runs/49564007585>

All five jobs passed, including
`Baseline test identity and outcome comparison (Node 20)` (job `152611128864`), which
reported:

| Field | Value |
| --- | --- |
| `status` | **`PASS`** |
| `baselineCommit` | `c1e95d637ddbdda426448e8944c7bfe766e6b7fa` |
| `candidateCommit` | `6a2e0dcb7c17f564583bdfa4f8eea2c7868ff6fd` |
| `candidateTreeHash` | `b06a12968e13fe8ea0b0fe931b4af27f357357bb9755677926d8a71702d411af` |
| `baselineAssertions` / `candidateAssertions` | 703 / 1808 |
| `acceptedCandidateChangeCount` / `expectedCandidateChangeCount` | **1150 / 1150** |
| `acceptanceManifestDigest` | **`fd2cb66fb2bb56a7344325dad067fcb480e860dfc739100e5f21b0a0f327b5f8`** |
| `differenceCount` / `commandFailureCount` | **0 / 0** |

The same job ran the acceptance-manifest and evidence-integrity tests to completion:
`h2g16-evidence-integrity` 9/9, `h2g16-assertion-identity` 14/14,
`h2g16-acceptance-manifest` 11/11.

Before ratification, main-push run `49554023571` (`e7f0e13`) reported `status FAIL`,
`differenceCount 6`, `acceptedCandidateChangeCount 1144`, digest `31200dca…`. The six
differences are settled on `main`.

Other main-push workflows on `6a2e0dc` (none is a gate for this decision):

| Workflow | Run | Conclusion |
| --- | --- | --- |
| `H.2G.16 Qualification Readiness` | `49564007585` | **success** (5/5 jobs) |
| `Tests` | `49564007423` | success |
| `Phase 4 Certification` | `49564007408` | success |
| `Deploy Smilodon Documentation` | `49564007478` | success |
| `CI` | `49564007586` | failure — `build-and-test` E2E 8 failed / 15 skipped / 1239 passed, all matching pre-existing `main` failures (`sm192-load-more-label` firefox ×3 + webkit ×3, `option-reopen-active-state:192` webkit, `selected-label-tooltip:253` webkit, `react-adapter:837` firefox) |

## 3. Manifest state on `main` (`6a2e0dc`)

Verified directly against `origin/main` files:

- `records`: **1099**; `authorizedIdentitySetDigest.count`: 1099;
  recomputed `digestIdentities` over the 1099 identities =
  `fd2cb66fb2bb56a7344325dad067fcb480e860dfc739100e5f21b0a0f327b5f8` (match).
- `counts`: `legacyApprovedChanges` 51, `historicalAdditions` 1091,
  `semanticTransitionSuccessors` 3, `contractTransitions` 1.
- Exactly 6 records carry `introducingCommit = 9775ec6…`, all
  `acceptanceCategory = historical-addition`, `technicalLeadDecision = TL-H2G16-SM202-B2-001`.
- `decisions["TL-H2G16-SM202-B2-001"].status = APPROVED`; the seven pre-existing
  decisions are unchanged.

## 4. PR #232 CI result (non-gate workflows, separately attributed)

26 of 28 checks passed on PR #232 (`32fe5f4`), including the `H.2G.16 Qualification
Readiness` run `49561808310` (PASS, differenceCount 0, accepted == expected == 1150,
digest `fd2cb66f…`), `Tests` (all contract/E2E suites, `E2E Tests - react` passed),
`Phase 4 Performance Baseline`, `chromium-keyboard-certification`,
`sm-201-controlled-selection-e2e`, and `Regression, lint, and build (Node 20)`.
Two failed, neither is a test result attributable to this PR:

- `Guarded virtualization (webkit)` (run `49561809068`, job `152603263837`):
  infrastructure — browser install failed (`packages.microsoft.com` apt repo
  `403 Forbidden` / "no longer signed", exit 100); no test executed.
- `build-and-test` (run `49561808201`, job `152603260772`): all pre-E2E steps passed
  (build, lint, typecheck, unit tests 118+3+7 files / 1675+48+73 passed, packed
  consumers); E2E 7 failed / 15 skipped / 1241 passed, all 7 matching pre-existing
  failures on earlier `main` push runs `49512239489` and `49356836582`
  (`sm192-load-more-label` firefox ×3 + webkit ×3, `option-reopen-active-state:192`
  webkit ×1).

This record does not claim those failures are fixed or harmless. The prior
`TL-H2G16-SM202-B2-001` watchpoints (§7 of the decision) remain recorded and unmitigated.

## 5. Scope confirmation

This verification record is documentation only. It adds no manifest record, changes no
count or digest, and includes no production source, test, dependency, workflow, or
comparison-script change. Issue #202 remains open.

## 6. Merge of this record and subsequent `main` push (`56e65bc`)

This record itself was merged by the maintainer `navidrezadoost` as PR #233 at
`2026-12-15T15:20:05Z` → merge commit `56e65bcb0a67c06bf8aec676e98cd269b5d08262`
(tree `1be131bb0532352bb3081fedbcc0933ff85b617f`, parents `6a2e0dc` + `bb6629b`).

`H.2G.16 Qualification Readiness` run `49574452107` (event `push`, head `56e65bc`) is
**success** on attempt 3, all 5 jobs passed. The comparison job `152656285028` reported
`status PASS`, `candidateCommit 56e65bc`, `candidateTreeHash 7a740756…`,
`baselineAssertions 703` / `candidateAssertions 1808`,
`accepted == expected == 1150`, `acceptanceManifestDigest fd2cb66f…`,
`differenceCount 0`, `commandFailureCount 0`.

Attempt 1 failed only in `Locked build, type, unit, and contract checks (Node 22)`:
`scripts/test-react-native-native-types.mjs` runs a floating `npm install` in a
temporary consumer, which hit `ETARGET No matching version found for
@babel/helpers@^7.29.20`. Attempt 2 failed with the same class (`E404
.../helpers-7.29.20.tgz is not in this registry`). The tarball became available on the
registry a few minutes later and attempt 3 passed. This is external npm registry
publish-lag, not related to this documentation-only change; no workflow or script was
modified.

Other main-push workflows on `56e65bc`: `Phase 4 Certification` success,
`Deploy Smilodon Documentation` success, `CI` failure (same pre-existing E2E failures as
§2), `Tests` pending at the time of writing.
