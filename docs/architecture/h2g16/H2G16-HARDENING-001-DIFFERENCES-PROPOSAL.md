# H.2G.16 — TL-SMILODON-PRODUCT-HARDENING-001: Acceptance Manifest Update (PR #252 Workstreams B & C)

**Decision: TL-SMILODON-PRODUCT-HARDENING-001 — APPROVED (Technical Lead directive).**
**Status: APPLIED to `docs/architecture/h2g16/historical-acceptance-manifest.json`.**

> Companion record: `H2G16-HARDENING-001-PROPOSED-RECORDS.json` (records added, identities
> retired, digest before/after).

## 1. Context

PR #252 (`hardening/tl-smilodon-product-hardening-001`, base `f4da43f` / `origin/main`
1.25.4) adds two unit-test suites that appear in the `core-unit` Vitest inventory:

| Workstream | Commit | File | New identities |
| --- | --- | --- | --- |
| B — CSP-safe WorkerManager | `09d1a05` | `packages/core/tests/worker-manager-csp.spec.ts` | 4 passing |
| C — FenwickTree.resize repair | `f3c6b3e` | `packages/core/tests/p00-fenwick-resize.spec.ts` | 10 passing (replacing 5 retired) |

Hosted run `50519695049` (job `155882054643`, `Baseline test identity and outcome
comparison (Node 20)`) reported `status: FAIL` with a single manifest error:
`historical[967] unused/stale acceptance record (candidate identity missing)` for the
`p00-fenwick-resize` `(standalone observation)` records.

## 2. Decision SM-DH-GA-01-R3 repair obligation (Workstream C)

Decision `SM-DH-GA-01-R3` accepted the P00 fenwick sentinel suite as a known-defect
reproduction and recorded: *"when `resize()` is repaired, a future authorized semantic
transition must promote this sentinel to a normal correctness assertion."*

Commit `f3c6b3e` repairs `FenwickTree.resize()` (rebuild on grow/shrink; preserves existing
values; negative sizes throw `RangeError`) and replaces the `(standalone observation)`
describe with the `(correctness)` describe:

- **Retired (5 records, candidate-only, `baselineStatus: missing`, decision
  `SM-DH-GA-01-R3`):** the four `(standalone observation)` passing assertions and the
  `it.fails` sentinel `DEFECT (expected fail): add into a grown slot after resize is lost`.
  They have **no certified-baseline counterpart**, so they cannot be expressed as a
  baseline `supersededIdentity` (the validator/apply path requires the superseded identity to
  exist in the certified baseline). They are removed from `records[]` and listed verbatim in
  the `records_removed` / `contractTransitions[].retiredIdentities` fields.
- **Added (10 records, `historical-addition`, `baselineStatus: missing`,
  `candidateStatus: passed`, decision `TL-SMILODON-PRODUCT-HARDENING-001`):** the ten
  `P00 FenwickTree.resize (correctness)` assertions, all observed `passed` on the PR #252
  candidate in the run artifact.
- **Contract transition `hardening-001-fenwick-resize-repair`** records the retired → successor
  mapping (no `supersededIdentity`; `successorsBelongToApprovedSet: true`;
  `doubleCounted: false`).

## 3. Workstream B (WorkerManager strict CSP)

Commit `09d1a05` adds `packages/core/tests/worker-manager-csp.spec.ts` with 4 passing
identities under `WorkerManager — CSP-safe contract (no dynamic code evaluation)`. They are
appended as `historical-addition` records (`baselineStatus: missing`, `candidateStatus:
passed`).

## 4. Bounded update — before / after

| Quantity | Before | After |
| --- | ---: | ---: |
| manifest `records[]` | 1123 | 1132 (−5, +14) |
| `historicalAdditions` | 1115 | 1124 |
| `semanticTransitionSuccessors` (actual records) | 8 | 8 (unchanged) |
| `contractTransitions` | 2 | 3 |
| `legacyApprovedChanges` | 51 | 51 (unchanged) |
| `counts.semanticTransitionSuccessors` | 3 (stale; 8 actual) | 8 (corrected to actual) |
| `authorizedIdentitySetDigest` | `9ef5e952…` | `1850184a51174a20331d7af59fca36fd68c1d79f20c1e6f3cec8a4b1ba2894f6` |

`counts.semanticTransitionSuccessors` is corrected from 3 (stale since the SM-202 contract-transition successors were appended) to the actual 8. No baseline assertion, legacy change,
other historical record, `certifiedBaseline` (`c1e95d63…`), `requiredCandidate`
(`3f6a0dd…`), or validation/comparison mechanism is modified.

## 5. Verification

- `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs` — 11/11 pass.
- `node --test scripts/tests/h2g16-assertion-identity.test.mjs` — 14/14 pass.
- `node --test scripts/tests/h2g16-evidence-integrity.test.mjs` — 9/9 pass.
- Replay of the updated manifest against the hosted run's downloaded inventories
  (`baseline` 703 assertions, `candidate` 1841 assertions): all 1183 records consumed
  exactly once (accepted = expected = 1183), remaining baseline = remaining candidate =
  658, **differences = 0**.
- Hosted re-run of `Baseline test identity and outcome comparison (Node 20)` on the
  updated branch is the authoritative confirmation (see final report).
