# H.2G.16 — SM-202-B2-STABILITY-002: Governance Proposal for 19 Candidate-Only Differences

**Status: PROPOSED — PENDING TECHNICAL LEAD DECISION (not ratified, not applied).**

> This document and its companion `H2G16-SM-202-B2-STABILITY-002-PROPOSED-RECORDS.json` (this directory)
> are a **proposal only**. The acceptance manifest
> `docs/architecture/h2g16/historical-acceptance-manifest.json` is **not** modified by
> TL-SMILODON-RELEASE-READINESS-002. The manifest is immutable and is updated only by a
> Technical-Lead-ratified governance change. Until such a change is approved, the H.2G.16
> gate correctly stays red on `main`.

## 1. Context

PR #235 (`test(sm202): add TL-SM202-B2-STABILITY-002 diagnostic specs (not H2G.16-ratified)`,
commit `25b2c275fa8281e1af1aa5b0ea08efa567a53469`, merged into `main` at
`22539e1b1346e5014764ad48ade72746917622e3`) added four diagnostic spec files without
H.2G.16 acceptance records. Three of them are discovered by the `core-unit` Vitest config
(`packages/core/vitest.config.ts`, `include: packages/core/tests/**/*.spec.ts`), which is
one of the three suites the certified-baseline comparison reads.

On the candidate tree at `22539e1`, after the React build type error (PR #236) is
corrected, the comparison runner (`scripts/run-h2g16-assertion-comparison.mjs`) reports
`status: FAIL` with **19 candidate-only identities**, all `{ baseline: "missing",
candidate: "passed" }`, and `commandFailureCount: 0`, `differenceCount: 19`,
`baselineAssertions: 703`, `candidateAssertions: 1827`,
`acceptedCandidateChangeCount: 1150`, `expectedCandidateChangeCount: 1150`
(hosted run `49711193381`, job `153131882506`).

Evidence is attached to TL-SMILODON-RELEASE-READINESS-002 (PR #236 review evidence).

## 2. Provenance — all 19 are from PR #235 diagnostic specs

| File | Identities | Spec path |
| --- | ---: | --- |
| `sm202-b2-stability-investigation.spec.ts` | 12 | `packages/core/tests/sm202-b2-stability-investigation.spec.ts` |
| `sm202-b2-stability-002-dynamic.spec.ts` | 5 | `packages/core/tests/sm202-b2-stability-002-dynamic.spec.ts` |
| `sm202-b2-stability-002-experiment.spec.ts` | 2 | `packages/core/tests/sm202-b2-stability-002-experiment.spec.ts` |

All 19 are introduced by `25b2c275fa8281e1af1aa5b0ea08efa567a53469` (PR #235), which is
**not** an ancestor of the certified baseline `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`.
None is present in the baseline inventory, in `records[]`, in `legacyApprovedChanges[]`,
or as a contract transition in the manifest.

The fourth file added by PR #235,
`packages/react/tests/sm202-b2-stability-002-react.spec.tsx`, is **not** one of the three
compared reports (the comparison reads only `core-unit`, `data-loading`, `contracts`, and
discovery TAP), so it contributes zero differences.

### The 19 identity categories (scenarios)

- `sm202-b2-stability-investigation.spec.ts` — 12 scenarios under
  `TL-SM202-B2-STABILITY-001 intermediate-state consistency`
  (Scenario 1 … Scenario 12)
- `sm202-b2-stability-002-dynamic.spec.ts` — 5 tests under
  `TL-SM202-B2-STABILITY-002 Step C — dynamic disabled-state update mid-chunk via supported setItems`
- `sm202-b2-stability-002-experiment.spec.ts` — 2 tests under
  `TL-SM202-B2-STABILITY-002 Step A — external ARIA drift, pre-B2 vs post-B2`

Exact literal identities are in
`H2G16-SM-202-B2-STABILITY-002-PROPOSED-RECORDS.json` (this directory) (`records_toAppend`) and
`d-candidate-only-identities.txt`.

## 3. Proposed mechanical change (if the Technical Lead approves)

Append the 19 `historical-addition` records in `records_toAppend` to `records[]` of
`docs/architecture/h2g16/historical-acceptance-manifest.json`, recompute
`authorizedIdentitySetDigest` with `digestIdentities(records.map(r => r.identity))`
(algorithm: sha256(sorted identities, LF-joined, trailing LF, UTF-8)), record the decision
in the `decisions` map and adjust `counts.historicalAdditions`. No other manifest field is
touched; no gate, script, schema, or assertion is changed; no identity is removed, renamed,
or skipped.

| Quantity | Current (`main` `22539e1`) | Proposed |
| --- | ---: | ---: |
| manifest records | 1099 | **1118** |
| `counts.historicalAdditions` | 1091 | **1110** |
| `counts.semanticTransitionSuccessors` | 3 | 3 (unchanged) |
| `counts.legacyApprovedChanges` | 51 | 51 (unchanged) |
| `authorizedIdentitySetDigest.digest` | `fd2cb66fb2bb56a7344325dad067fcb480e860dfc739100e5f21b0a0f327b5f8` | **`f4f8d950330fc70fdf8ce79e2ef0358f75f3f44796d132d0441fd020ce67b73a`** |
| `acceptedCandidateChangeCount` | 1150 | **1169** |
| `expectedCandidateChangeCount` | 1150 | **1169** |
| `differenceCount` | 19 | **0** |
| `commandFailureCount` | 0 | 0 |

Proposed decision id: `TL-H2G16-SM202-B2-STABILITY-002-001` (PROPOSED — the decision
value in the proposal JSON is the id the Technical Lead would ratify).

## 4. What this proposal does NOT do

- It does not modify `historical-acceptance-manifest.json` or any tracked repository file
  under `docs/architecture/h2g16/`.
- It does not change any test, source, workflow, or comparison script.
- It is not a self-ratification: `status` is `PROPOSED` and `ratificationStatus` is
  `PENDING_TECHNICAL_LEAD`.

## 5. Expected validation after a Technical Lead ratification (not run here)

- `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs` → pass
- `node --test scripts/tests/h2g16-assertion-identity.test.mjs scripts/tests/h2g16-evidence-integrity.test.mjs` → pass
- `node scripts/run-h2g16-assertion-comparison.mjs` → `status: PASS`, `differenceCount: 0`,
  `acceptedCandidateChangeCount == expectedCandidateChangeCount == 1169`
