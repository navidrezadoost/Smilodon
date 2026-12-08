# H.2G.16 — SM-DH-GA-01-R3: Ratified 96-Identity Acceptance and Verified PASS

**Decision: SM-DH-GA-01-R3 — APPROVED (Technical Lead).**
**Result: H.2G.16 comparison PASS.**

This record documents the Technical Lead's ratification of the exact 96 P00/P04
candidate-only identities (the G1 proposal), the mechanical/provenance corrections applied,
the expected-failure disposition, and the actual comparison run that now passes.

---

## 1. Identity-format correction (mechanical)

The G1 proposed JSON records carried **file-level** identities (no suite prefix). The actual
runtime constructs identities in `scripts/run-h2g16-assertion-comparison.mjs` as:

```js
inventories[tree].set(`${suite} :: ${identity}`, status);           // suite = 'core-unit'
// and in compare-h2g16-assertions.mjs:
const identity = `${relativeFile} :: ${[...ancestors, title].join(' :: ')}`;
```

So the correct literal form is `core-unit :: <relativeFile> :: <ancestors…> :: <title>`. All 96
records were re-issued with the `core-unit :: ` prefix.

### Provenance check (authoritative inventory, not the proposal)

The literal identities were extracted from the **actual runner inventory** — a real
`vitest run --config packages/core/vitest.config.ts --reporter=json` executed with the same
`vitestInventory` logic — and compared to the corrected G1 set:

| Check | Result |
| --- | --- |
| candidate `p00-`/`p04-` candidate-only identities (not in the existing 964) | **96** |
| corrected G1 set | **96** |
| candidate-only P00/P04 **not** in G1 | **0** |
| G1 **not** in candidate-only P00/P04 | **0** |
| G1 identities missing entirely from candidate inventory | **0** |

→ The corrected set is a **1:1 exact** match to the actual 96 candidate-only assertions. No
identity is inferred from `validateManifest`; consumption by the real comparison runner is the
test (see §4).

---

## 2. Expected-failure disposition (FenwickTree.resize)

Identity:
`core-unit :: packages/core/tests/p00-fenwick-resize.spec.ts :: P00 FenwickTree.resize (standalone observation) :: DEFECT (expected fail): add into a grown slot after resize is lost`

**Disposition: accepted as a known-defect reproduction sentinel — NOT evidence of correct
`FenwickTree` growth.**

Verified before acceptance that the defective `resize()` method is unused by supported
production execution paths:

- `FenwickTree.resize()` is defined at `packages/core/src/utils/fenwick-tree.ts:112` and has
  **zero production callers** — `grep -rn '\.resize(' packages/*/src` (excluding comments)
  returns nothing.
- The virtualizer rebuilds on length change via `createFenwickTree(newLength)`
  (`packages/core/src/utils/virtualizer.ts:352`), never `resize()`.
- Sparse integration explicitly avoids it: `packages/core/src/sparse/geometry.ts:63`
  (“Rebuild a FRESH tree on size change (never FenwickTree.resize())”) and
  `packages/core/src/sparse/measured-geometry.ts:33` (same, citing ADR-010).

The test is retained **unchanged** as an `it.fails()` sentinel (it currently fails as expected,
reported `passed`). **ADR-010 obligation preserved:** when `resize()` is repaired, a future
authorized semantic transition must **promote this sentinel to a normal correctness assertion**.
If any supported production path ever depends on the defective behaviour, that dependency is a
release blocker rather than a basis for this disposition.

---

## 3. Bounded manifest update

Appended **only** the corrected 96 identities to
`docs/architecture/h2g16/historical-acceptance-manifest.json`. Preserved unchanged:

- 964 existing historical additions, 3 semantic-transition successors, 51 legacy approved
  changes, 1 contract transition, the certified baseline `c1e95d6`, and the validation and
  comparison mechanisms (no wildcard acceptance; fail-closed gate untouched).
- TL decision recorded under `decisions["SM-DH-GA-01-R3"]`.

Resulting counts:

| Quantity | Value |
| --- | ---: |
| historical additions | **1060** |
| semantic-transition successors | 3 |
| **total manifest records** | **1063** |
| legacy approved changes | 51 |
| expected accepted candidate changes | **1114** |

**Recomputed digest** (over the corrected identities — the submitted `8043207b…` was computed
from the proposal's prefix-less representation and is **not** used):

```
d5fe3ebd14b34289fb3113e9765e097eb2b26f249a58a14aaf138464d3b244ab
```

`validateManifest()` returns OK (recordCount 1063, legacyCount 51,
historical-addition 1060, semantic-transition-successor 3).

---

## 4. Actual comparison result (verified PASS)

Command (canonical, as in CI):

```
node scripts/run-h2g16-assertion-comparison.mjs test-results/h2g16/assertions
```

This performs real `npm ci` + workspace builds in **both** the certified-baseline worktree
(`c1e95d6`) and the candidate tree, then runs `core-unit`, `data-loading`, `contracts` vitest
suites and the discovery TAP in each, and applies the manifest.

| Field | Required | Observed |
| --- | --- | --- |
| status | PASS | **PASS** |
| acceptedCandidateChangeCount | 1114 | **1114** |
| expectedCandidateChangeCount | 1114 | **1114** |
| differenceCount | 0 | **0** |
| commandFailureCount | 0 | **0** |
| acceptanceDigest | d5fe3ebd… | **d5fe3ebd…** |

- candidateCommit `9302641…` (manifest update), baselineCommit `c1e95d6`.
- baselineAssertions 703, candidateAssertions 1773.

No unexpected identity appeared; nothing was auto-accepted. Compact result preserved at
`docs/architecture/h2g16/H2G16-R3-COMPARISON-RESULT.json`.
