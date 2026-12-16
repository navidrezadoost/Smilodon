# H.2G.16 — SM-202-B2-STABILITY-002: Technical Lead Decision

**Decision ID:** `TL-H2G16-SM202-B2-STABILITY-002-001`  
**Status:** **APPROVED — exact 19 passing historical additions**  
**Date:** 2026-12-16  
**Decision authority:** Technical Lead decision recorded by ChatGPT under the repository owner's explicit delegation in the project conversation. This is an auditable delegated decision, not a cryptographic human signature.  
**Base:** `463f0bd64a564f894288ec675d952b44f06a279a` (main, before ratification)  
**Related issue:** #239

## 1. Decision

Approve the **exact 19 literal Core diagnostic acceptance identities** in `docs/architecture/h2g16/H2G16-SM-202-B2-STABILITY-002-PROPOSED-RECORDS.json` as `historical-addition` records in `docs/architecture/h2g16/historical-acceptance-manifest.json`.

This authorization is bounded to the observed `missing → passed` identities introduced by PR #235 (introducing commit `25b2c275fa8281e1af1aa5b0ea08efa567a53469`). There are no failed, skipped, removed, renamed, superseded, or outcome-changed identities in the approved set. The typing failures in tests introduced by PR #235 were corrected by PR #236.

The H.2G.16 main-branch run for `463f0bd64a564f894288ec675d952b44f06a279a` reported `differenceCount: 19`, `commandFailureCount: 0`, `acceptedCandidateChangeCount: 1150` and `expectedCandidateChangeCount: 1150`. These 19 missing-to-passed identities are the outstanding historical acceptance changes; the presence of the candidate records is not a release certification.

## 2. Ratified inventory

| Diagnostic Core spec | Exact approved identities |
| --- | ---: |
| `sm202-b2-stability-investigation.spec.ts` | 12 |
| `sm202-b2-stability-002-dynamic.spec.ts` | 5 |
| `sm202-b2-stability-002-experiment.spec.ts` | 2 |
| **Total** | **19** |

**Experimental ARIA characterization:** The two experimental identities describe unsupported external mutations of engine-owned `role` / `aria-selected` DOM attributes. Approval preserves those deterministic observations as diagnostics; it does **not** make external DOM mutation a supported accessibility contract or certify an ARIA drift repair. The React diagnostic spec from PR #235 is outside this exact 19-identity `core-unit` inventory.

## 3. Bounded manifest effect

| Field | Before | After |
| --- | ---: | ---: |
| `records.length` | 1099 | 1118 |
| `counts.historicalAdditions` | 1091 | 1110 |
| `counts.legacyApprovedChanges` | 51 | 51 |
| `counts.semanticTransitionSuccessors` | 3 | 3 |
| `counts.contractTransitions` | 1 | 1 |
| Accepted / expected candidate changes | 1150 | 1169 |
| Unexplained identity differences (expected) | 19 | 0 |

**Authorized identity set digest:** `f4f8d950330fc70fdf8ce79e2ef0358f75f3f44796d132d0441fd020ce67b73a`

The existing 1099 records, prior decision entries, certified baseline `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`, the legacy records, transitions, required refs, and manifest validation/comparison logic must remain unchanged. No wildcard acceptance is authorized.

## 4. Verification and required sequence

1. Review this decision and the exact two-file governance diff.
2. Run `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs`, assertion identity tests, and evidence integrity tests.
3. Require the authoritative H.2G.16 hosted workflow to confirm `status: PASS`, `differenceCount: 0`, `commandFailureCount: 0`, `acceptedCandidateChangeCount: 1169`, and `expectedCandidateChangeCount: 1169` before calling this integration qualified.
4. Merge through the normal protected-branch process after review and required checks; do not bypass CI.
5. After the ratified decision has landed on `main`, start the separately gated published-versus-candidate performance/browser requalification (Step E).

## 5. Exclusions and risks

This is a **governance-only ratification**, not a runtime fix, not a performance benchmark, not an npm-release decision, and not approval to close Issues #202 or #203. No source, tests, workflow, comparison algorithm, branch protection, version, tag, or package publication may be changed under this decision.

**Final decision:** `TL-H2G16-SM202-B2-STABILITY-002-001 — APPROVED; EXACT 19 PASSING HISTORICAL ADDITIONS; HOSTED REQUALIFICATION REQUIRED.`
