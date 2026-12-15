# H.2G.16 — SM-202-B2: Governance Proposal for the 6 Candidate-Only Differences

**Status: PROPOSED — TL-H2G16-SM202-B2-001 (PENDING).**

> **What this is.** On PR #231 candidate `9775ec6` the certified-baseline comparison
> reports 6 differences, all candidate-only `missing → passed` identities from the new
> `packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts` (introduced by `9775ec6`).
> The acceptance manifest is immutable and only updated by a Technical-Lead-ratified
> governance change, so this document records the bounded proposal (exact identities,
> expected digest, mechanical change) **without modifying the manifest or weakening the
> gate**. No manifest change is made in PR #231. This mirrors
> `H2G16-SM-202-B1-DIFFERENCES-PROPOSAL.md` (TL-H2G16-SM202-B1-001).

## 1. What the gate currently reports

On PR #231 candidate `9775ec6eebc681b8edf6af3fa7b7cad5e73ebede` (tree
`dacd1260824a7700cf7a78f9513d7e1abc49d320`, PR #231 based on `main` `c5e8d0e`) the
certified-baseline comparison reports **6 differences**, all of the form:

```
{ identity: <candidate test>, baseline: "missing", candidate: "passed" }
```

- Certified baseline: `c1e95d637ddbdda426448e8944c7bfe766e6b7fa` (candidate `requiredCandidate`
  lineage unchanged; comparison baseline is the certified baseline)
- `baselineAssertions`: 703; `candidateAssertions`: 1808
- `acceptedCandidateChangeCount` == `expectedCandidateChangeCount` == **1144**
- `differenceCount`: **6**; removed 0; regressed 0; changed-outcome 0
- `commandFailureCount`: 0
- `acceptanceManifestDigest`: `31200dca3ba0814cdd4fddb695d2e3168e0686519c3e6301671e58475ba3f82c` (current manifest, 1093 records, unchanged)

Artifact: `h2g16-assertion-inventory-49541832721/comparison.json` (job
`Baseline test identity and outcome comparison (Node 20)`, run `49541832721`).

## 2. Provenance — all 6 are from the new SM-202-B2 test file

Every one of the 6 assertions is a `core-unit` test in
`packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts`, introduced by commit
`9775ec6eebc681b8edf6af3fa7b7cad5e73ebede` (*perf(sm-202): sync option ARIA incrementally
during chunked rendering*) — the candidate HEAD of PR #231 and **not** an ancestor of the
certified baseline.

They are the TDD tests required by the SM-202-B2 Candidate 1 implementation: **3 of them
fail on the baseline `c5e8d0e`** implementation (`expected 18 / 33 / 15 to be less than or
equal to 6` ARIA writes per row) and **all 6 pass with the optimization**. Tests 3, 4 and 6
are semantic-invariance controls that pass on both trees (the change alters write
volume/timing, not the ARIA contract).

### Exact identities

1. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: does not re-sync an already-mounted row on every later chunk`
2. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: keeps per-row ARIA write count constant as the chunk count doubles`
3. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: keeps the final option ARIA identical to the full sync (role, selected, disabled)`
4. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: applies aria-selected to the selected row after a selection in the chunked list`
5. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: applies option ARIA to custom-renderer rows as each chunk mounts`
6. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: has option ARIA on the first chunk while the rest is still rendering`

## 3. Applied acceptance (the exact mechanical change, when ratified)

Append 6 `historical-addition` records to `records[]` of
`docs/architecture/h2g16/historical-acceptance-manifest.json` (the exact objects are in
`H2G16-SM-202-B2-PROPOSED-RECORDS.json`), then recompute `authorizedIdentitySetDigest`
with `digestIdentities(records.map(r => r.identity))` (algorithm: *sha256(sorted
identities, LF-joined, trailing LF, UTF-8)*), record `TL-H2G16-SM202-B2-001` in the
`decisions` map, and add `counts.historicalAdditions`.

| Field | Before | After |
| --- | ---: | ---: |
| records | 1093 | **1099** |
| `counts.historicalAdditions` | 1085 | **1091** |
| `counts.semanticTransitionSuccessors` | 3 | 3 (unchanged) |
| `counts.contractTransitions` | 1 | 1 (unchanged) |
| `counts.legacyApprovedChanges` | 51 | 51 (unchanged) |
| `authorizedIdentitySetDigest.digest` | `31200dca…` | **`fd2cb66fb2bb56a7344325dad067fcb480e860dfc739100e5f21b0a0f327b5f8`** |
| `authorizedIdentitySetDigest.count` | 1093 | **1099** |

The digest above is a pure function of the proposed record set; re-derive it with
`scripts/h2g16-acceptance-manifest.mjs` (`digestIdentities`) after any edit. A simulated
merge (current manifest + the 6 proposed records) passes `validateManifest` (1099
records).

## 4. What this proposal explicitly does NOT do

- Does not delete, disable, or weaken any gate assertion or the fail-closed validator.
- Does not accept any `failed`, `skipped`, or `removed` assertion.
- Does not use wildcards/patterns — every identity is literal and exact.
- Does not change the certified baseline (`c1e95d6`) or the comparison logic.
- Does not touch production source, dependencies, workflows, or generated bundles.
- This PR (#231) does **not** modify the manifest; the manifest update is left for a
  separate governance-only change after `TL-H2G16-SM202-B2-001` is approved.

## 5. Why this is purely additive (no regression)

`differenceCount: 6`, removed/regressed: 0, changed-outcome: 0, `commandFailureCount: 0`.
All 6 are net-new passing SM-202-B2 assertions in a new spec file. No pre-existing
assertion identity is affected (verified: the 6 entries in `comparison.json` are exactly
the 6 new test titles).

## 6. Ratification record

1. **Technical Lead**: **PENDING** — `TL-H2G16-SM202-B2-001`.
2. On approval, a separate governance-only change appends the 6 records (§3) to
   `docs/architecture/h2g16/historical-acceptance-manifest.json`, updates
   `authorizedIdentitySetDigest` (count 1099, digest `fd2cb66f…`) and
   `counts.historicalAdditions` (1091), and records `TL-H2G16-SM202-B2-001` in the
   `decisions` map. Until then the certified-baseline comparison stays red on this
   candidate **only** for these 6 new identities, exactly as it did for B1 before
   `TL-H2G16-SM202-B1-001` was ratified.
