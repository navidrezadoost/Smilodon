# H.2G.16 — TL-SMILODON-CORE-RELEASE-READINESS-001: Governance Proposal for 9 Candidate-Only Differences

**Decision: TL-SMILODON-CORE-RELEASE-READINESS-001 — APPROVED (Technical Lead directive).**
**Status: APPLIED to `docs/architecture/h2g16/historical-acceptance-manifest.json`.**

> Companion record: `H2G16-CORE-RC-001-PROPOSED-RECORDS.json` (records added, digest
> before/after). The acceptance manifest is updated only by a Technical-Lead-ratified
> governance change; this bounded append is made under the
> `TL-SMILODON-CORE-RELEASE-READINESS-001` directive, in the same way the previous
> directive ratified its own workstream B/C test identities
> (`H2G16-HARDENING-001-DIFFERENCES-PROPOSAL.md`). No baseline assertion, legacy change,
> other historical record, or comparison mechanism is modified.

## 1. Context

PR #255 (`release/core-2.0.0-readiness-001`, head commit
`bf15e85451dd01d88cc40e560c4eafd41465fedd`, tree
`d18928ee9100845c45ca152dcf9aafd10b8ab2b9debc32161adfaf26d2652b40`, base `main`
`83073bb42b7ccc62c969ffcc26e7878201926648`) adds two unit-test suites to the `core-unit`
Vitest inventory (one new file, one modified file) as part of workstream B (CSP feature
detection and CSP-safe worker fallback):

| Workstream | Commit | File | New identities |
| --- | --- | --- | --- |
| B — CSP feature detection | `b003a38` | `packages/core/tests/csp-feature-detection.spec.ts` | 8 passing |
| B — WorkerManager fallback | `b003a38` | `packages/core/tests/worker-manager-csp.spec.ts` | 1 passing |

Hosted run `50626227469` (job `156214658961`, `Baseline test identity and outcome
comparison (Node 20)`) reports `status: FAIL`:

- `baselineAssertions: 703`, `candidateAssertions: 1850`
- `acceptedCandidateChangeCount: 1183`, `expectedCandidateChangeCount: 1183`
- `commandFailureCount: 0`
- `differenceCount: 9` — all `{ baseline: "missing", candidate: "passed" }`
- acceptance manifest digest
  `1850184a51174a20331d7af59fca36fd68c1d79f20c1e6f3cec8a4b1ba2894f6` — valid; all 1183
  accepted records consumed once.

No existing identity was removed, renamed, skipped, or changed outcome: the 9 differences
are exactly the 9 new tests. Evidence: `comparison.json` from the hosted job (artifact
`h2g16-assertion-inventory-50626227469`).

## 2. Provenance — all 9 are from the workstream B commit `b003a38`

All 9 are introduced by `b003a38a8585f6f7bc627864bd83a6e74b73f99b` (PR #255), which is not
an ancestor of the certified baseline `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`. None is
present in the baseline inventory, in `records[]`, in `legacyApprovedChanges[]`, or as a
contract transition in the manifest. Exact literal identities are in
`H2G16-CORE-RC-001-PROPOSED-RECORDS.json` (`records_toAppend`).

### `core-unit :: packages/core/tests/csp-feature-detection.spec.ts` (8)

1. `CSP feature detection — non-evaluating defaults :: default detection performs no eval and no Function construction`
2. `CSP feature detection — non-evaluating defaults :: reports false (never optimistic true) when no declarative policy is observed`
3. `CSP feature detection — non-evaluating defaults :: grants inline-script authorization only with an explicit unsafe-inline source`
4. `CSP feature detection — non-evaluating defaults :: grants dynamic-evaluation authorization only with an explicit unsafe-eval source`
5. `CSP feature detection — non-evaluating defaults :: falls back to default-src for script directives`
6. `CSP feature detection — non-evaluating defaults :: requires every declared meta policy to grant the keyword`
7. `CSP feature detection — non-evaluating defaults :: canCreateWorkers() reflects the Worker global and declarative worker-src/child-src`
8. `CSP feature detection — non-evaluating defaults :: detectEnvironment() stays conservative and consistent with meta-tag policy`

### `core-unit :: packages/core/tests/worker-manager-csp.spec.ts` (1)

9. `WorkerManager — CSP-safe contract (no dynamic code evaluation) :: falls back to main thread when an asynchronously blocked worker fires error before responding`

## 3. Why these are additive (no transition)

Workstream B changed behavior only for the case where worker creation is blocked and the
worker fails asynchronously; the existing 4 `worker-manager-csp` assertions are unchanged
and still pass (`never calls eval…`, `rejects serialised callback payloads…`,
`falls back to main-thread execution when worker creation is blocked (strict CSP)`,
`getWorkerManager returns a singleton instance`). The 9 new identities are therefore pure
`historical-addition` records (`baselineStatus: missing`, `candidateStatus: passed`) with
no `semanticTransitionSuccessor` and no `contractTransition`.

## 4. Bounded update — before / after

| Quantity | Before | After |
| --- | ---: | ---: |
| manifest `records[]` | 1132 | 1141 (+9) |
| `historicalAdditions` | 1124 | 1133 |
| `semanticTransitionSuccessors` | 8 | 8 (unchanged) |
| `contractTransitions` | 3 | 3 (unchanged) |
| `legacyApprovedChanges` | 51 | 51 (unchanged) |
| `authorizedIdentitySetDigest` | `1850184a…` | `970ccbf41b479c664aa37dddc4f90734d874c184c8dac01bfa2992fbb441d2d3` |

No baseline assertion, legacy change, other historical record, `certifiedBaseline`
(`c1e95d63…`), `requiredCandidate` (`3f6a0dd…`), or validation/comparison mechanism is
modified.

## 5. Verification

- `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs` — 0 failures.
- `node --test scripts/tests/h2g16-assertion-identity.test.mjs` — 0 failures.
- `node --test scripts/tests/h2g16-evidence-integrity.test.mjs` — 0 failures.
- Replay against the hosted run's downloaded inventories (artifact
  `h2g16-assertion-inventory-50626227469`; `baseline` 703 assertions, `candidate` 1850
  assertions) with the manifest as currently committed: 1183 accepted, **differences = 9**
  (reproduces the hosted job exactly).
- Replay of the **applied** manifest (this decision's 9 records + digest + counts) against
  the same hosted inventories: `validateManifest` passes, digest
  `970ccbf41b479c664aa37dddc4f90734d874c184c8dac01bfa2992fbb441d2d3` (1141 records),
  accepted = expected = 1192, residual baseline = residual candidate = 658,
  **differences = 0**.
- Hosted re-run of `Baseline test identity and outcome comparison (Node 20)` on the
  updated branch is the authoritative confirmation.

## 6. Decision

Approved and applied under `TL-SMILODON-CORE-RELEASE-READINESS-001`: bounded append of the
exact 9 identities above (all `historical-addition`, `baselineStatus: missing`,
`candidateStatus: passed`). Authorized identity-set digest is
`970ccbf41b479c664aa37dddc4f90734d874c184c8dac01bfa2992fbb441d2d3` (count 1141).

