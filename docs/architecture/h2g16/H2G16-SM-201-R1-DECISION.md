# H.2G.16 — SM-201-R1: Ratified 12-Identity Acceptance (TL-H2G16-SM201-R1-001)

**Decision: TL-H2G16-SM201-R1-001 — APPROVED (Technical Lead).**
**Result: H.2G.16 comparison PASS against the PR #214 candidate.**

This record documents the Technical Lead's ratification of the exact 12 net-new SM-201-R1
Core assertions proposed in `H2G16-SM-201-R1-DIFFERENCES-PROPOSAL.md`, the provenance
corrections applied, and the actual comparison run that now passes.

---

## 1. Scope and provenance correction

The proposal and its proposed records originally cited the **obsolete PR #213 lineage**
(candidate `5bb5fea…`, introducing commit `85cdc30…`). Those commits are **not** ancestors of
the PR #214 candidate `4b3d61c2ca73012aec29a49cb7637786dc61a30b`. The SM-201-R1
implementation was re-committed into PR #214 as:

| Commit | Subject |
| --- | --- |
| `11351aceb38910289e3ad6764f3bf92be486d54f` | `fix(react): attribute controlled selection by Core operation identity (SM-201 R1)` |

Verified via Git history to be the commit that introduced **all 12** proposed assertion
identities (no identity introduced by any other commit):

| File | Introduced by | Assertions |
| --- | --- | ---: |
| `packages/core/tests/change-event-provenance.spec.ts` | `11351ac` (`git log --diff-filter=A`) | 11 |
| `packages/core/tests/enhanced-select-selection-compatibility.spec.ts` (H. event parity) | `11351ac` (`git log -S`) | 1 |
| **Total** | | **12** |

`11351ac` is an ancestor of the candidate `4b3d61c`. The proposal, its proposed-records JSON,
and this decision were corrected accordingly; **no assertion identity and no authorized
outcome transition was altered.**

## 2. Ratification boundary (before)

`node scripts/run-h2g16-assertion-comparison.mjs` against the unmodified manifest on candidate
`4b3d61c` reported:

| Field | Value |
| --- | ---: |
| differenceCount | **12** |
| differences matching the proposal literally | **12 / 12** |
| `baseline: missing`, `candidate: passed` | **12 / 12** |
| removed | 0 |
| newly failed | 0 |
| changed outcome | 0 |
| commandFailureCount | 0 |

The 12 differences were a **1:1 exact** match to `H2G16-SM-201-R1-PROPOSED-RECORDS.json`
(zero missing, zero extra). No additional difference appeared; nothing was auto-absorbed.

## 3. Bounded manifest update

Appended **only** the 12 ratified `historical-addition` records to
`docs/architecture/h2g16/historical-acceptance-manifest.json`. Preserved unchanged:

- The 1068 pre-existing records (byte-identical), 3 semantic-transition successors, 1
  contract transition (2 entries), 51 legacy approved changes, and the certified baseline
  `c1e95d6`.
- The validation and comparison mechanisms — no wildcard acceptance, no gate weakening.
- The formal decision identifier `TL-H2G16-SM201-R1-001` is recorded in the schema-compatible
  `technicalLeadDecision` field of each record and in the manifest `decisions` map **without
  changing the schema**.

Resulting counts:

| Quantity | Before | After |
| --- | ---: | ---: |
| total manifest records | 1068 | **1080** |
| historical additions | 1060 | **1072** |
| semantic-transition successors (`counts`) | 3 | 3 (unchanged) |
| contract transitions (`counts`) | 1 | 1 (unchanged) |
| legacy approved changes | 51 | 51 (unchanged) |

**Digests** (recomputed with the existing `digestIdentities` implementation — not copied):

| | Digest |
| --- | --- |
| before | `4e7bcd0b45d68a08ff045642f6d61a6580c5470aae1dcf77c667f8c3b7448f44` |
| after | **`e8185c444d53747f65ae652c3d744c7b2ff2ea1a48fab240f771f89d6f9d84a4`** |

`validateManifest()` returns OK (recordCount 1080, legacyCount 51, historical-addition 1072).

## 4. Actual comparison result (verified PASS)

Command (canonical, as in CI):

```
node scripts/run-h2g16-assertion-comparison.mjs test-results/h2g16/assertions
```

| Field | Required | Observed |
| --- | --- | --- |
| status | PASS | **PASS** |
| differenceCount | 0 | **0** |
| commandFailureCount | 0 | **0** |
| acceptanceDigest | e8185c44… | **e8185c44…** |
| previously accepted records changed | 0 | **0** |

Pre-ratification (same candidate, unmodified manifest): `status FAIL`, `differenceCount 12`,
`commandFailureCount 0`. Post-ratification: `status PASS`, `differenceCount 0`.

## 5. Fail-closed negative control

An isolated temporary fixture (a copy of the manifest with **one** extra fabricated
`historical-addition` identity not present in the candidate inventory) is rejected by
`validateManifest`/`applyAcceptancePlan` — the digest no longer matches and the record is
`unused/stale`. This proves an unauthorized additional identity cannot be silently accepted;
the gate is not weakened. The temporary mutation is **not** committed.

## 6. Scope confirmation

The governance-only change `chore/h2g16-sm201-r1-ratification` touches **only**:

- `docs/architecture/h2g16/historical-acceptance-manifest.json`
- `docs/architecture/h2g16/H2G16-SM-201-R1-DIFFERENCES-PROPOSAL.md`
- `docs/architecture/h2g16/H2G16-SM-201-R1-PROPOSED-RECORDS.json`
- `docs/architecture/h2g16/H2G16-SM-201-R1-DECISION.md` (this file)

No production source, test assertion, dependency, workflow, or comparison-script change.
