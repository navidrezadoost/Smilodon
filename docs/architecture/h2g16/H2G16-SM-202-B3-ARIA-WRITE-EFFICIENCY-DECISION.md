# H.2G.16 — SM-202-B3 ARIA Write Efficiency: Technical Lead Decision

**Decision ID:** `TL-H2G16-SM202-B3-ARIA-WRITE-EFFICIENCY-001`
**Status:** **APPROVED — exact 5 passing historical additions**
**Date:** 2026-12-16
**Decision authority:** Technical Lead, under explicit repository-owner delegation
(**TL-SMILODON-FULL-NPM-RELEASE-001**, Executive Release Directive — Coordinated Monorepo
Publication, 2026-12-16). This is an auditable delegated decision, not a cryptographic
human signature.
**Base:** `ac276ecd0a64c5d6c525948155b450175ddf206c` (`main`, the approved release baseline)
**Related PRs:** #248 (implementation, merged `74bfbddce6303e9a60e13e4f00b8964cc932cdd7`),
#249 (proposal, merged `ac276ecd0a64c5d6c525948155b450175ddf206c`)

## 1. Decision

Approve the **exact 5 literal Core assertion acceptance identities** filed in
`docs/architecture/h2g16/H2G16-SM-202-B3-ARIA-WRITE-EFFICIENCY-PROPOSED-RECORDS.json`
(proposal PR #249) as `historical-addition` records in
`docs/architecture/h2g16/historical-acceptance-manifest.json`.

The authorization is bounded to the five candidate-only, passing identities introduced by
PR #248's implementation commit `9c4b06a7e2740b97690517a5fc89a59a01772d6a`
(`perf(core): write option/combobox/listbox ARIA attributes only when the live DOM value
differs`) in `packages/core/tests/web-accessibility-effects.spec.ts`. There are no failed,
skipped, removed, renamed, superseded, or outcome-changed identities in the approved set.
All five are `missing → passed` historical additions.

## 2. Ratified inventory

| Core spec | Exact approved identities |
| --- | ---: |
| `packages/core/tests/web-accessibility-effects.spec.ts` | 5 |
| **Total** | **5** |

1. `does not re-write option ARIA attributes that already hold the target value`
2. `writes only the option ARIA attribute whose value actually changes`
3. `re-normalises an externally drifted option row (live DOM is the comparison source)`
4. `does not re-write unchanged combobox and listbox ARIA attributes`
5. `only rewrites the live region text when the announcement changes`

Each identity is the literal string
`core-unit :: packages/core/tests/web-accessibility-effects.spec.ts :: web accessibility effect applier :: <title>`
and is appended verbatim from the proposal's `records_toAppend`.

## 3. Bounded manifest effect

| Field | Before | After |
| --- | ---: | ---: |
| `records.length` | 1118 | **1123** |
| `counts.historicalAdditions` | 1110 | **1115** |
| `counts.legacyApprovedChanges` | 51 | 51 |
| `counts.semanticTransitionSuccessors` | 3 | 3 |
| `counts.contractTransitions` | 1 | 1 |
| Accepted / expected candidate changes | 1169 | **1174** |
| Unexplained identity differences (expected) | 5 | **0** |

**Authorized identity set digest:** `9ef5e9521ee6dd9ed87d37da277a4cf83ca8443dfaaa6799fec39cd4b598287e`
(algorithm `sha256(sorted identities, LF-joined, trailing LF, UTF-8)`, count 1123).

The existing 1118 records, all prior decision entries, certified baseline
`c1e95d637ddbdda426448e8944c7bfe766e6b7fa`, the legacy records, contract transitions,
required refs (`requiredMainBaseline`, `requiredCandidate`), and the manifest
validation/comparison logic remain **unchanged**. No wildcard acceptance is authorized.

## 4. Mechanical transcription

This decision is applied by the release engineer under explicit release authority
(`TL-SMILODON-FULL-NPM-RELEASE-001`, §2). The engineer transcribes the five records and the
digest/counts mechanically; the engineer does not independently ratify the tests.

The manifest changes are exactly:

- `authorizedIdentitySetDigest.count`: `1118` → `1123`
- `authorizedIdentitySetDigest.digest`: `f4f8d950330fc70fdf8ce79e2ef0358f75f3f44796d132d0441fd020ce67b73a`
  → `9ef5e9521ee6dd9ed87d37da277a4cf83ca8443dfaaa6799fec39cd4b598287e`
- new `decisions["TL-H2G16-SM202-B3-ARIA-WRITE-EFFICIENCY-001"]` record (status `APPROVED`)
- five records appended to `records[]` in proposal order
- `counts.historicalAdditions`: `1110` → `1115`

## 5. Verification and required sequence

1. Review this decision and the exact governance diff (manifest + this document only).
2. Run `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs`,
   `scripts/tests/h2g16-assertion-identity.test.mjs`, and
   `scripts/tests/h2g16-evidence-integrity.test.mjs`.
3. Require the authoritative H.2G.16 hosted workflow to confirm `status: PASS`,
   `differenceCount: 0`, `commandFailureCount: 0`, `acceptedCandidateChangeCount: 1174`,
   and `expectedCandidateChangeCount: 1174` on the final release candidate before publication.
4. Record the decision in a separate governance commit, preserving all prior records and
   decisions unchanged.
5. No test exclusions, assertion changes, skipped identities, or CI configuration bypasses
   are authorized.

## 6. Exclusions and risks

This is a **governance-only ratification**. It is not a runtime fix, not a performance
benchmark, and not approval to close Issues #202 or #203. It does not authorize changing
source, tests, workflow, comparison algorithm, or branch protection. The release itself is
governed separately by `TL-SMILODON-FULL-NPM-RELEASE-001`.

**Final decision:** `TL-H2G16-SM202-B3-ARIA-WRITE-EFFICIENCY-001 — APPROVED; EXACT 5 PASSING
HISTORICAL ADDITIONS; HOSTED REQUALIFICATION REQUIRED.`
