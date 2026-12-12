# H.2G.16 — SM-201-R1: Governance Proposal for the 12 Candidate-Only Differences

**Status: PROPOSAL — AWAITING TECHNICAL LEAD RATIFICATION. NOT YET ACCEPTED.**

This document is a *bounded governance proposal* under the H.2G.16 certified-baseline
comparison (`scripts/run-h2g16-assertion-comparison.mjs`). It does **not** modify the
acceptance manifest, does **not** weaken the gate, and does **not** auto-approve anything.
The gate stays fail-closed until the Technical Lead ratifies this proposal and a separate,
reviewed change adds the records + digest to
`docs/architecture/h2g16/historical-acceptance-manifest.json`.

---

## 1. What the gate currently reports

On candidate commit `5bb5fea2587a39adc8ecdcca8d26b042a5ba2589` (PR #213) the certified-baseline
comparison reports **12 differences**, all of the form:

```
{ identity: <candidate test>, baseline: "missing", candidate: "passed" }
```

i.e. **candidate-only net-new assertions** that do not exist in the certified baseline —
no removed assertions, no status regressions (`passed`→`failed`), and **no changed
outcomes**.

- Certified baseline: `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`
- Baseline relationship: ancestor of the candidate HEAD (all 12 were introduced *after* it).
- Status breakdown: **12 `passed`**, 0 expected-fail, 0 skipped, 0 failed.
- `commandFailureCount`: 0.

## 2. Provenance — where the 12 come from

Every one of the 12 assertions lives in a spec file introduced by SM-201-R1 commit
`85cdc30907f7288598645d4e15ad844c0b33d6ec`
(*fix(react): attribute controlled selection by Core operation identity (SM-201 R1)*),
which is an ancestor of the candidate HEAD and **not** an ancestor of the certified
baseline.

| File | Assertions | Subject |
| --- | ---: | --- |
| `packages/core/tests/change-event-provenance.spec.ts` | 11 | Core selection-event provenance (`reason`/`operationId`) |
| `packages/core/tests/enhanced-select-selection-compatibility.spec.ts` (H. event parity) | 1 | SM-201 user proposals carry a `reason` but no `operationId` |
| **Total** | **12** | |

All 12 are in the `core-unit` suite (`packages/core/vitest.config.ts`).

### Exact identities

1. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: pointer proposals carry reason=pointer and no operationId`
2. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: keyboard proposals carry reason=keyboard`
3. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: keyboard range and select-all carry reason=keyboard`
4. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: removing a selected chip carries reason=pointer`
5. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: local setSelectedValues carries reason=external-value-sync and the supplied operationId`
6. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: local setSelectedValues without an operationId omits the field entirely`
7. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: clear() carries reason=programmatic`
8. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: server-side hydration carries the operationId through the async continuation`
9. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: a superseded async operation never emits its operationId`
10. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: a disconnect invalidates an in-flight operation so it never emits`
11. `core-unit :: packages/core/tests/change-event-provenance.spec.ts :: SM-201 change event provenance :: a genuine proposal after an async operation keeps a reason but no operationId`
12. `core-unit :: packages/core/tests/enhanced-select-selection-compatibility.spec.ts :: W1-R3A selection compatibility projection :: H. event parity :: SM-201: user proposals carry a reason but no operationId`

## 3. Proposed acceptance (the exact mechanical change)

If ratified, the change is to append **12 `historical-addition` records** to `records[]` in
the manifest (one per identity in §2), each with:

```json
{
  "identity": "<see §2>",
  "baselineStatus": "missing",
  "candidateStatus": "passed",
  "introducingCommit": "85cdc30907f7288598645d4e15ad844c0b33d6ec",
  "introducingSubject": "fix(react): attribute controlled selection by Core operation identity (SM-201 R1)",
  "acceptanceCategory": "historical-addition",
  "rationale": "SM-201 controlled-selection ownership net-new passing assertion ...",
  "technicalLeadDecision": "SM-201-R1"
}
```

and to update `authorizedIdentitySetDigest` and `counts.historicalAdditions`. The digest is
recomputed by `digestIdentities(records.map(r => r.identity))` (algorithm:
`sha256(sorted identities, LF-joined, trailing LF, UTF-8)`).

**Existing manifest:** 1068 records, digest
`4e7bcd0b45d68a08ff045642f6d61a6580c5470aae1dcf77c667f8c3b7448f44` (verified valid).

**Proposed after acceptance:**

| Field | Value |
| --- | --- |
| `authorizedIdentitySetDigest.count` | **1080** (1068 + 12) |
| `authorizedIdentitySetDigest.digest` | **`e8185c444d53747f65ae652c3d744c7b2ff2ea1a48fab240f771f89d6f9d84a4`** |
| `counts.historicalAdditions` | 1060 → **1072** |
| `counts.semanticTransitionSuccessors` | 3 (unchanged) |
| `counts.contractTransitions` | 1 (unchanged) |

> The digest above was computed over the existing 1068 identities **plus** the 12 identities
> in §2 (sorted). It is a pure function of the proposed record set; re-derive it with
> `scripts/h2g16-acceptance-manifest.mjs` (`digestIdentities`) after any edit.
>
> The ready-to-review record objects are in
> **[`H2G16-SM-201-R1-PROPOSED-RECORDS.json`](./H2G16-SM-201-R1-PROPOSED-RECORDS.json)**.
> Merging its `records_toAppend` into the current manifest and recomputing the digest
> **passes `validateManifest`** (1080 records, digest `e8185c44…`). The file is a proposal
> artifact only and is intentionally **not** applied to the manifest.

## 4. What this proposal explicitly does NOT do

- It does **not** delete, disable, or weaken any existing gate assertion or the fail-closed
  manifest validator.
- It does **not** accept any `failed`, `skipped`, or `removed` assertion.
- It does **not** use wildcards/patterns — every identity is literal and exact.
- It does **not** change the certified baseline (`c1e95d6`) or the comparison logic.
- It does **not** touch the manifest — acceptance requires a **separate reviewed PR** after
  the Technical Lead signs off on this document.

## 5. Why this is purely additive (no regression)

The candidate comparison reports `differenceCount: 12`, `removed/regressed: 0`,
`changed-outcome: 0`, `commandFailureCount: 0`. All 12 are net-new passing SM-201
provenance/parity assertions. There is no behavioral change to any pre-existing assertion
identity in this set.

## 6. Ratification procedure

1. **Technical Lead** reviews this proposal, confirms the 12 are the intended SM-201-R1
   net-new assertions, and signs off.
2. A **separate, reviewed change** appends the 12 records (§3) to
   `docs/architecture/h2g16/historical-acceptance-manifest.json`, updates
   `authorizedIdentitySetDigest` (count 1080, digest `e8185c44…`) and
   `counts.historicalAdditions` (1072).
3. Re-run `scripts/run-h2g16-assertion-comparison.mjs`; the gate then reports 0 differences.

Until step 2 lands, **the gate is expected to remain red on the 12 candidates**, and that
red is *expected and explained*, not a regression.
