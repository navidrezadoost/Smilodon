# H.2G.16 — SM-201-R1: Governance Proposal for the 12 Candidate-Only Differences

**Status: RATIFIED — TL-H2G16-SM201-R1-001 (APPROVED).**

> **Ratification (TL-H2G16-SM201-R1-001).** Technical Lead approved. The 12 records in
> §2/§3 are appended to `docs/architecture/h2g16/historical-acceptance-manifest.json` in the
> separate governance-only change `chore/h2g16-sm201-r1-ratification` (PR targeting the
> reconciled PR #214 branch `fix/react-sm201-r1-controlled-ownership` at `d8f1116`).
> Canonical lineage: PR #213 is merged into `main` (`0544695`); its R1 implementation
> commit `85cdc30` introduced all 12 identities. The assertion identities and their
> authorized `missing → passed` transitions are unchanged from the reviewed proposal.

This document is a *bounded governance proposal* under the H.2G.16 certified-baseline
comparison (`scripts/run-h2g16-assertion-comparison.mjs`). It does **not** weaken the gate
and does **not** auto-approve anything. Acceptance is applied only by the separate, reviewed
governance-only change that adds the records + digest to
`docs/architecture/h2g16/historical-acceptance-manifest.json`.

---

## 1. What the gate currently reports

On the reconciled candidate `d8f1116d832382e339cef375c145fca27be0ec41` (PR #214, based on
`main` `0544695` with PR #213 merged) the certified-baseline comparison reports **12
differences** (identical to the earlier PR #213 view), all of the form:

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

## 3. Applied acceptance (the exact mechanical change)

The ratified change appends **12 `historical-addition` records** to `records[]` in the
manifest (one per identity in §2), each with:

```json
{
  "identity": "<see §2>",
  "baselineStatus": "missing",
  "candidateStatus": "passed",
  "introducingCommit": "85cdc30907f7288598645d4e15ad844c0b33d6ec",
  "introducingSubject": "fix(react): attribute controlled selection by Core operation identity (SM-201 R1)",
  "acceptanceCategory": "historical-addition",
  "rationale": "SM-201-R1 net-new passing Core change-event provenance/parity assertion. Ratified under TL-H2G16-SM201-R1-001 ...",
  "technicalLeadDecision": "TL-H2G16-SM201-R1-001"
}
```

The formal decision identifier `TL-H2G16-SM201-R1-001` is recorded in the schema-compatible
`technicalLeadDecision` field of each record (and in the manifest `decisions` map) — the
manifest schema is **not** changed to accommodate it.

and to update `authorizedIdentitySetDigest` and `counts.historicalAdditions`. The digest is
recomputed by `digestIdentities(records.map(r => r.identity))` (algorithm:
`sha256(sorted identities, LF-joined, trailing LF, UTF-8)`).

**Manifest before ratification:** 1068 records, digest
`4e7bcd0b45d68a08ff045642f6d61a6580c5470aae1dcf77c667f8c3b7448f44` (verified valid).

**After ratification (applied, digest recomputed by the existing implementation):**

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
> The reviewed record objects are in
> **[`H2G16-SM-201-R1-PROPOSED-RECORDS.json`](./H2G16-SM-201-R1-PROPOSED-RECORDS.json)**.
> Merging its `records_toAppend` into the manifest and recomputing the digest **passes
> `validateManifest`** (1080 records, digest `e8185c44…`). The ratified records are now
> applied to the manifest in the separate governance-only change; the JSON file remains the
> proposal artifact.

## 4. What this proposal explicitly does NOT do

- It does **not** delete, disable, or weaken any existing gate assertion or the fail-closed
  manifest validator.
- It does **not** accept any `failed`, `skipped`, or `removed` assertion.
- It does **not** use wildcards/patterns — every identity is literal and exact.
- It does **not** change the certified baseline (`c1e95d6`) or the comparison logic.
- Acceptance is applied **only** by the separate, governance-only change
  (`chore/h2g16-sm201-r1-ratification`) after the Technical Lead ratified this proposal as
  `TL-H2G16-SM201-R1-001`; the ratified change touches only the manifest and this
  proposal/records set (no production source, tests, dependencies, workflows, or
  comparison scripts).

## 5. Why this is purely additive (no regression)

The candidate comparison reports `differenceCount: 12`, `removed/regressed: 0`,
`changed-outcome: 0`, `commandFailureCount: 0`. All 12 are net-new passing SM-201
provenance/parity assertions. There is no behavioral change to any pre-existing assertion
identity in this set.

## 6. Ratification record

1. **Technical Lead** reviewed this proposal and ratified the 12 SM-201-R1 net-new
   assertions as **`TL-H2G16-SM201-R1-001` (APPROVED)** — identities and `missing → passed`
   transitions unchanged from the reviewed proposal.
2. The **separate, governance-only change** (`chore/h2g16-sm201-r1-ratification`, PR
   targeting the reconciled `fix/react-sm201-r1-controlled-ownership` branch at `d8f1116`)
   appended the 12 records (§3) to `docs/architecture/h2g16/historical-acceptance-manifest.json`,
   updated `authorizedIdentitySetDigest` (count 1080, digest `e8185c44…`) and
   `counts.historicalAdditions` (1072), and recorded the decision in the manifest
   `decisions` map under `TL-H2G16-SM201-R1-001`. All 1068 prior records, the 3
   semantic-transition successors, the contract transition, and the certified baseline are
   unchanged.
3. `scripts/run-h2g16-assertion-comparison.mjs` re-run against the candidate reports
   **0 unaccepted differences and 0 command failures** (the gate is green, not bypassed).
