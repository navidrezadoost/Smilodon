# H.2G.16 — SM-202-B3-ARIA-WRITE-EFFICIENCY: Governance Proposal for 5 Candidate-Only Differences

**Status: PROPOSED — PENDING TECHNICAL LEAD DECISION (not ratified, not applied).**

> This document and its companion
> `H2G16-SM-202-B3-ARIA-WRITE-EFFICIENCY-PROPOSED-RECORDS.json` (this directory) are a
> **proposal only**. The acceptance manifest
> `docs/architecture/h2g16/historical-acceptance-manifest.json` is **not** modified by the
> proposal. The manifest is immutable and is updated only by a Technical-Lead-ratified
> governance change. Until such a change is approved, the H.2G.16 gate correctly stays red
> on any tree that contains the 5 new identities without a ratified record set.

## 1. Context

PR #248 (`perf(core): write option/combobox/listbox ARIA attributes only when the live DOM
value differs`, branch `perf/post002-aria-write-efficiency`, head commit
`9c4b06a7e2740b97690517a5fc89a59a01772d6a`, tree `289f587325fd7a0a9b1ef217ac9620193c53da50`,
base `main` `3fe51e2a4a434e6e66b17fc00a1214f550806e1d`, PR #247 merge) changes
`packages/core/src/platform/web/accessibility-effects.ts` to write an ARIA attribute only
when the element's live attribute value differs, and adds **5 unit tests** to the existing
file `packages/core/tests/web-accessibility-effects.spec.ts`. It is a runtime change
(board workstream B: SM-202 ARIA write efficiency), separate from the test-only e2e repair
in PR #247.

The file `packages/core/tests/web-accessibility-effects.spec.ts` is discovered by the
`core-unit` Vitest config (`packages/core/vitest.config.ts`,
`include: packages/core/tests/**/*.spec.ts`), which is one of the suites the
certified-baseline comparison reads (`scripts/run-h2g16-assertion-comparison.mjs`).

On the PR #248 head, hosted run `49852042798` (job `153613662841`,
`Baseline test identity and outcome comparison (Node 20)`) reports `status: FAIL` with
**5 candidate-only identities**, all `{ baseline: "missing", candidate: "passed" }`:

- `differenceCount: 5`
- `commandFailureCount: 0`
- `baselineAssertions: 703`, `candidateAssertions: 1832`
- `acceptedCandidateChangeCount: 1169`, `expectedCandidateChangeCount: 1169`
- acceptance manifest digest `f4f8d950330fc70fdf8ce79e2ef0358f75f3f44796d132d0441fd020ce67b73a`
  (`recordCount` 1118, `legacyCount` 51) — valid; all 1169 accepted records consumed once.

No existing identity was removed, renamed, skipped, or changed outcome: the 5 differences
are exactly the 5 new tests. Evidence: `comparison.json` from the hosted job (attached as
TL evidence for TL-SMILODON-POSTRELEASE-HARDENING-002; the identical `differences[]` list is
reproduced in `records_toAppend` below).

## 2. Provenance — all 5 are from the PR #248 ARIA write-efficiency commit

| Test | Identity (`core-unit :: packages/core/tests/web-accessibility-effects.spec.ts :: web accessibility effect applier :: …`) |
| --- | --- |
| 1 | `does not re-write option ARIA attributes that already hold the target value` |
| 2 | `writes only the option ARIA attribute whose value actually changes` |
| 3 | `re-normalises an externally drifted option row (live DOM is the comparison source)` |
| 4 | `does not re-write unchanged combobox and listbox ARIA attributes` |
| 5 | `only rewrites the live region text when the announcement changes` |

All 5 are introduced by `9c4b06a7e2740b97690517a5fc89a59a01772d6a` (PR #248), which is **not**
an ancestor of the certified baseline `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`. None is
present in the baseline inventory, in `records[]`, in `legacyApprovedChanges[]`, or as a
contract transition in the manifest. Exact literal identities are in
`H2G16-SM-202-B3-ARIA-WRITE-EFFICIENCY-PROPOSED-RECORDS.json` (`records_toAppend`).

Note on scope of the assertions (TL information, not a condition of acceptance): test 3
documents that an external mutation of engine-owned ARIA attributes is re-normalised on the
next effect apply — this preserves existing behaviour (the live DOM is the comparison
source); it does not make external DOM mutation a supported accessibility contract. Test 5
sits next to the existing live-region announcement behaviour; the loop over `ANNOUNCE`
continues to write the text only when it changes.

## 3. Proposed mechanical change (if the Technical Lead approves)

Append the 5 `historical-addition` records in `records_toAppend` to `records[]` of
`docs/architecture/h2g16/historical-acceptance-manifest.json`, recompute
`authorizedIdentitySetDigest` with `digestIdentities(records.map(r => r.identity))`
(algorithm: sha256(sorted identities, LF-joined, trailing LF, UTF-8)), record the decision
in the `decisions` map and adjust `counts.historicalAdditions`. No other manifest field is
touched; no gate, script, schema, or assertion is changed; no identity is removed, renamed,
or skipped. The proposed records are bound to a single literal identity set by digest (no
wildcard acceptance).

| Quantity | Current (`main` `3fe51e2a`) | Proposed |
| --- | ---: | ---: |
| manifest records | 1118 | **1123** |
| `counts.historicalAdditions` | 1110 | **1115** |
| `counts.semanticTransitionSuccessors` | 3 | 3 (unchanged) |
| `counts.legacyApprovedChanges` | 51 | 51 (unchanged) |
| `counts.contractTransitions` | 1 | 1 (unchanged) |
| `authorizedIdentitySetDigest.count` | 1118 | **1123** |
| `authorizedIdentitySetDigest.digest` | `f4f8d950330fc70fdf8ce79e2ef0358f75f3f44796d132d0441fd020ce67b73a` | **`9ef5e9521ee6dd9ed87d37da277a4cf83ca8443dfaaa6799fec39cd4b598287e`** |
| `acceptedCandidateChangeCount` | 1169 | **1174** |
| `expectedCandidateChangeCount` | 1169 | **1174** |
| `differenceCount` (on the PR #248 candidate) | 5 | **0** |
| `commandFailureCount` | 0 | 0 |

The proposed digest and counts were re-derived and verified against
`validateManifest` in `scripts/h2g16-acceptance-manifest.mjs` with a simulated manifest
(records 1123, digest `9ef5e952…`, `categoryCounts` historical-addition 1115 /
semantic-transition-successor 8) — the real manifest file is not modified by this proposal.

Proposed decision id: `TL-H2G16-SM202-B3-ARIA-WRITE-EFFICIENCY-001` (PROPOSED — the decision
value in the proposal JSON is the id the Technical Lead would ratify).

## 4. What this proposal does NOT do

- It does not modify `historical-acceptance-manifest.json` or any tracked repository file
  under `docs/architecture/h2g16/` other than adding the two proposal files.
- It does not change any test, source, workflow, or comparison script.
- It does not accept any `failed`, `skipped`, or `removed` assertion, and uses no wildcard.
- It is not a self-ratification: `status` is `PROPOSED` and `ratificationStatus` is
  `PENDING_TECHNICAL_LEAD`.
- It does not authorize a release, a version bump, a tag, or a publish, and does not close
  Issues #202/#203.

## 5. Expected validation after a Technical Lead ratification (not run here)

- `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs` → pass
- `node --test scripts/tests/h2g16-assertion-identity.test.mjs scripts/tests/h2g16-evidence-integrity.test.mjs` → pass
- authoritative hosted H.2G.16 workflow on the PR #248 candidate → `status: PASS`,
  `differenceCount: 0`, `commandFailureCount: 0`,
  `acceptedCandidateChangeCount == expectedCandidateChangeCount == 1174`,
  `acceptanceManifest.authorizedIdentitySetDigest == 9ef5e9521ee6dd9ed87d37da277a4cf83ca8443dfaaa6799fec39cd4b598287e`
- then PR #248 can be merged through the normal protected-branch process.
