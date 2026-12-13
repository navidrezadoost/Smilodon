# H.2G.16 — SM-201-R1: Ratified 12-Identity Acceptance (TL-H2G16-SM201-R1-001)

**Decision: TL-H2G16-SM201-R1-001 — APPROVED (Technical Lead).**
**Result: H2G.16 comparison PASS against the reconciled PR #214 candidate `d8f1116`.**

This record documents the Technical Lead's ratification of the exact 12 net-new SM-201-R1
Core assertions proposed in `H2G16-SM-201-R1-DIFFERENCES-PROPOSAL.md`, on the reconciled
lineage where **PR #213 is canonical and merged into `main`**.

---

## 1. Canonical lineage

PR #213 (`fix/react-sm201-controlled-selection-ownership`) is **merged** into `main`
(`054469511b4e3c4c52412ae5bc91407e9cd4928f`). Its SM-201-R1 implementation commit,
`85cdc30907f7288598645d4e15ad844c0b33d6ec`, introduced **all 12** proposed assertion
identities — verified via Git history:

| File | Introduced by | Assertions |
| --- | --- | ---: |
| `packages/core/tests/change-event-provenance.spec.ts` | `85cdc30` (`git log --diff-filter=A`) | 11 |
| `packages/core/tests/enhanced-select-selection-compatibility.spec.ts` (H. event parity) | `85cdc30` (`git log -S`) | 1 |
| **Total** | | **12** |

`85cdc30` is an ancestor of `main` and of the reconciled candidate
`d8f1116d832382e339cef375c145fca27be0ec41`, and is **not** an ancestor of the certified
baseline `c1e95d6`.

PR #214 was reconciled against `main` via merge commit
`d8f1116d832382e339cef375c145fca27be0ec41` (parents `4b3d61c` + `0544695`). In that
candidate the `change-event-provenance.spec.ts` and `enhanced-select-selection-compatibility.spec.ts`
are **identical** to `main` (no diff), so the canonical introducing commit remains `85cdc30`.

## 2. Ratification boundary (before)

`node scripts/run-h2g16-assertion-comparison.mjs` against the unmodified manifest on the
reconciled candidate `d8f1116` reported:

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
- The decision identifier `TL-H2G16-SM201-R1-001` is recorded in the schema-compatible
  `technicalLeadDecision` field of each record and in the manifest `decisions` map **without
  changing the schema**.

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

## 5. Fail-closed gate (unchanged)

The negative-control suite `scripts/tests/h2g16-acceptance-manifest.test.mjs` (11 tests) and
an isolated temporary fixture prove that an unauthorized extra identity cannot be silently
accepted: it breaks the digest/count, and even with a recomputed digest it is rejected as
`unused/stale acceptance record` because it does not match any real inventory entry. The
temporary mutation is **not** committed.

## 6. Scope confirmation

The governance-only change `chore/h2g16-sm201-r1-ratification` touches **only**:

- `docs/architecture/h2g16/historical-acceptance-manifest.json`
- `docs/architecture/h2g16/H2G16-SM-201-R1-DIFFERENCES-PROPOSAL.md`
- `docs/architecture/h2g16/H2G16-SM-201-R1-PROPOSED-RECORDS.json`
- `docs/architecture/h2g16/H2G16-SM-201-R1-DECISION.md` (this file)

No production source, test assertion, dependency, workflow, or comparison-script change.
