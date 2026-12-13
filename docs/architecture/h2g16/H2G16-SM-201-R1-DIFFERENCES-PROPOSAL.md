# H.2G.16 — SM-201-R1: Governance Proposal for the 12 Candidate-Only Differences

**Status: RATIFIED — TL-H2G16-SM201-R1-001 (APPROVED).**

> **Ratification:** Technical Lead decision `TL-H2G16-SM201-R1-001` (approved).
> The 12 records in §2/§3 were appended to
> `docs/architecture/h2g16/historical-acceptance-manifest.json` in the separate,
> governance-only change `chore/h2g16-sm201-r1-ratification` (PR targeting the
> `fix/react-sm201-r1-controlled-ownership` implementation branch). The assertion
> identities and their authorized `missing → passed` outcome transitions are unchanged
> from the reviewed proposal; only the provenance (`introducingCommit`) and the decision
> identifier were corrected to the actual PR #214 lineage.

This document is a *bounded governance proposal* under the H.2G.16 certified-baseline
comparison (`scripts/run-h2g16-assertion-comparison.mjs`). It does **not** modify the
acceptance manifest, does **not** weaken the gate, and does **not** auto-approve anything.
The gate stays fail-closed until the Technical Lead ratifies this proposal and a separate,
reviewed change adds the records + digest to
`docs/architecture/h2g16/historical-acceptance-manifest.json`.

---

## 1. What the gate currently reports

On candidate commit `4b3d61c2ca73012aec29a49cb7637786dc61a30b` (PR #214,
`fix/react-sm201-r1-controlled-ownership`) the certified-baseline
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
`11351aceb38910289e3ad6764f3bf92be486d54f`
(*fix(react): attribute controlled selection by Core operation identity (SM-201 R1)*),
which is an ancestor of the candidate HEAD and **not** an ancestor of the certified
baseline.

> **Provenance correction (TL-H2G16-SM201-R1-001).** Earlier drafts of this document
> cited commit `85cdc30907f7288598645d4e15ad844c0b33d6ec` (and PR #213). That commit
> belongs to the obsolete PR #213 lineage and is **not** an ancestor of the PR #214
> candidate `4b3d61c`. The R1 implementation was re-committed into PR #214 as
> `11351aceb38910289e3ad6764f3bf92be486d54f`, verified via Git history
> (`git log --diff-filter=A -- packages/core/tests/change-event-provenance.spec.ts`
> and `git log -S "SM-201: user proposals carry a reason but no operationId" --
> packages/core/tests/enhanced-select-selection-compatibility.spec.ts`) to be the commit
> that introduced all 12 proposed assertion identities. No identity is introduced by any
> other commit.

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

The ratified change appends **12 `historical-addition` records** to `records[]` in
the manifest (one per identity in §2), each with:

```json
{
  "identity": "<see §2>",
  "baselineStatus": "missing",
  "candidateStatus": "passed",
  "introducingCommit": "11351aceb38910289e3ad6764f3bf92be486d54f",
  "introducingSubject": "fix(react): attribute controlled selection by Core operation identity (SM-201 R1)",
  "acceptanceCategory": "historical-addition",
  "rationale": "SM-201-R1 net-new passing Core change-event provenance/parity assertion. Ratified under TL-H2G16-SM201-R1-001: candidate-only identity (baselineStatus=missing) observed passing on PR #214 candidate; introduced by 11351ac (SM-201-R1 implementation commit). Additive only — no removed, failed, skipped, or outcome-changed assertion is accepted.",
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
> **[`H2G16-SM-201-R1-PROPOSED-RECORDS.json`](./H2G16-SM-201-R1-PROPOSED-RECORDS.json)**
> (provenance-corrected to `11351ac` / `TL-H2G16-SM201-R1-001`). Merging its
> `records_toAppend` into the manifest and recomputing the digest **passes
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
   targeting the `fix/react-sm201-r1-controlled-ownership` implementation branch) appended
   the 12 records (§3) to `docs/architecture/h2g16/historical-acceptance-manifest.json`,
   updated `authorizedIdentitySetDigest` (count 1080, digest `e8185c44…`) and
   `counts.historicalAdditions` (1072), and recorded the decision in the manifest
   `decisions` map under `TL-H2G16-SM201-R1-001`. All 1068 prior records, the 3
   semantic-transition successors, the contract transition, and the certified baseline are
   unchanged.
3. `scripts/run-h2g16-assertion-comparison.mjs` re-run against the candidate then reports
   **0 unaccepted differences and 0 command failures** (the gate is green, not bypassed).
