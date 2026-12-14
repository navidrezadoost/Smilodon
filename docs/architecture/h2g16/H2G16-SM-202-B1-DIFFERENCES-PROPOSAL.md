# H.2G.16 — SM-202-B1: Governance Proposal for the 13 Candidate-Only Differences

**Status: PROPOSED — TL-H2G16-SM202-B1-001 (PENDING).**

> **This document does not modify the acceptance manifest and does not weaken any gate.**
> Acceptance is applied only by a separate, reviewed governance-only change after the
> Technical Lead ratifies this proposal. All 13 records are literal, exact, additive
> `missing → passed` transitions for net-new assertions.

## 1. What the gate currently reports

On PR #226 candidate `2db5e482e91bd6a2eee4e346817b14d7e47364df` (tree
`e81527f841987cf9449251a03fabefe0bfaa4984f3fedc7cbab82737ab4e1ba4`, PR #226 based on
`main` `f3c1767`) the certified-baseline comparison reports **13 differences**, all of
the form:

```
{ identity: <candidate test>, baseline: "missing", candidate: "passed" }
```

- Certified baseline: `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`
- `baselineAssertions`: 703; `candidateAssertions`: 1802
- `differenceCount`: **13**; removed 0; regressed 0; changed-outcome 0
- `commandFailureCount`: 0

## 2. Provenance — all 13 are from the new SM-202-B1 test file

Every one of the 13 assertions is a `core-unit` test in
`packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts`, introduced by commit
`70514b9e34e939457dae1a6f68d423c6ddcfdc93` (*perf(sm-202): avoid redundant flat-list
rendering on warm reopen*) — an ancestor of the candidate HEAD and **not** an ancestor of
the certified baseline.

They are the failing-first TDD tests required by the TL-SM202-B1-001 task: 4 of them fail on
the baseline `f3c1767` implementation and all 13 pass with the optimization.

### Exact identities

1. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: reuses realized option nodes on warm reopen of an unchanged flat single collection`
2. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: does not re-decorate (re-render) reused rows during warm reopen`
3. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: preserves selection and emits no unsolicited selection-change on warm reopen`
4. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: keeps active-option state and aria-activedescendant correct after reuse`
5. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds when the source collection is replaced`
6. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds when options are inserted or removed`
7. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds when item ordering changes`
8. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds when the search query / filtered projection changes`
9. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds when selected-first ordering changes the projected order`
10. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: updates disabled-state changes correctly on reopen`
11. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds when a relevant config value changes (direction)`
12. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds when controlled selection is replaced`
13. `core-unit :: packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts :: SM-202-B1 warm-reopen option DOM reuse :: rebuilds after unmount/remount`

## 3. Applied acceptance (the exact mechanical change, when ratified)

Append 13 `historical-addition` records to `records[]` of
`docs/architecture/h2g16/historical-acceptance-manifest.json` (the exact objects are in
`H2G16-SM-202-B1-PROPOSED-RECORDS.json`), then recompute `authorizedIdentitySetDigest`
with `digestIdentities(records.map(r => r.identity))` (algorithm: *sha256(sorted
identities, LF-joined, trailing LF, UTF-8)*).

| Field | Before | After |
| --- | ---: | ---: |
| records | 1080 | **1093** |
| `counts.historicalAdditions` | 1072 | **1085** |
| `counts.semanticTransitionSuccessors` | 3 | 3 (unchanged) |
| `counts.contractTransitions` | 1 | 1 (unchanged) |
| `counts.legacyApprovedChanges` | 51 | 51 (unchanged) |
| `authorizedIdentitySetDigest.digest` | `e8185c44…` | **`31200dca3ba0814cdd4fddb695d2e3168e0686519c3e6301671e58475ba3f82c`** |
| `authorizedIdentitySetDigest.count` | 1080 | **1093** |

The digest above is a pure function of the proposed record set; re-derive it with
`scripts/h2g16-acceptance-manifest.mjs` (`digestIdentities`) after any edit. Merging the
proposed records and recomputing the digest passes `validateManifest` (1093 records).

## 4. What this proposal explicitly does NOT do

- Does not delete, disable, or weaken any gate assertion or the fail-closed validator.
- Does not accept any `failed`, `skipped`, or `removed` assertion.
- Does not use wildcards/patterns — every identity is literal and exact.
- Does not change the certified baseline (`c1e95d6`) or the comparison logic.
- Does not touch production source, dependencies, workflows, or generated bundles.
- This PR (#226) does **not** modify the manifest; the manifest update is left for a
  separate governance-only change after `TL-H2G16-SM202-B1-001` is approved.

## 5. Why this is purely additive (no regression)

`differenceCount: 13`, removed/regressed: 0, changed-outcome: 0, `commandFailureCount: 0`.
All 13 are net-new passing SM-202-B1 assertions in a new spec file. No pre-existing
assertion identity is affected.

## 6. Ratification record (pending)

1. **Technical Lead**: review and ratify (or decline) this proposal as
   **`TL-H2G16-SM202-B1-001`**. Until then the status is PENDING and no manifest change is
   made.
2. On approval, a separate governance-only change appends the 13 records (§3) to
   `docs/architecture/h2g16/historical-acceptance-manifest.json`, updates
   `authorizedIdentitySetDigest` (count 1093, digest `31200dca…`) and
   `counts.historicalAdditions` (1085), and records `TL-H2G16-SM202-B1-001` in the
   `decisions` map.
