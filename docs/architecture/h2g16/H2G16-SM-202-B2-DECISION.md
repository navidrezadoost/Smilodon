# H.2G.16 — SM-202-B2: Ratified 6-Identity Acceptance (TL-H2G16-SM202-B2-001)

**Decision: TL-H2G16-SM202-B2-001 — APPROVED (Technical Lead).**
**Result: the 6 candidate-only SM-202-B2 identities are accepted; the certified-baseline
comparison for the current `main` tree is expected to report 0 differences.**

This record documents the ratification of the exact 6 net-new SM-202-B2 Core assertions
proposed in `H2G16-SM-202-B2-DIFFERENCES-PROPOSAL.md`. It is a **governance-only** change
on top of `main`; it contains no production source, test assertion, dependency, workflow,
or comparison-script change.

---

## 1. Canonical lineage

| Item | Value |
| --- | --- |
| `main` at the start of this governance change (base) | `e7f0e133d4dd7eeea3b24f9a566c50930cfa60f1` (tree `d7adfee0d272a1f4a1a7a9b4988f06c51c82ee20`) |
| Evidence PR #230 | **merged** at `890d3a7e399c6b4bd5e08f4661b9f7f5e2e1f4de` (2026-12-15T13:39:46Z) |
| Implementation PR #231 | **merged** at `e7f0e133d4dd7eeea3b24f9a566c50930cfa60f1` (2026-12-15T13:43:02Z) |
| SM-202-B2 Candidate 1 implementation commit | `9775ec6eebc681b8edf6af3fa7b7cad5e73ebede` (tree `dacd1260824a7700cf7a78f9513d7e1abc49d320`) |
| Proposal commit on PR #231 | `0bc361d6bcfdf4f58d2c3edb195276c654b3c747` |
| Certified baseline (unchanged) | `c1e95d637ddbdda426448e8944c7bfe766e6b7fa` |
| Merged PR #231 diff | 4 files, +391/−4: `enhanced-select.ts` (+22/−4), `sm202-b2-incremental-a11y-sync.spec.ts` (+186, new), proposal md (+108), proposed records (+75) |

`9775ec6` is an ancestor of `main` (`e7f0e13`) and is **not** an ancestor of the certified
baseline `c1e95d6`. `git log --diff-filter=A -- packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts`
returns `9775ec6` only; the merged spec file is byte-identical to `9775ec6`'s version
(sha256 `a6c587f01ad30187d85b933ed7be7bb543555bbb3f26c23d4d8d588e94d1f7d9`) and contains
exactly 6 `it(...)` cases under the single `describe` block
`SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental`.

At PR #231 merge time the manifest was unchanged from `TL-H2G16-SM202-B1-001`
(digest `31200dca…`, 1093 records). The post-merge `main` CI run `49554023571`
(`H.2G.16 Qualification Readiness`, `e7f0e13`, event `push`) reported
`status: FAIL`, **`differenceCount: 6`**, `commandFailureCount: 0`,
`acceptedCandidateChangeCount: 1144`, `expectedCandidateChangeCount: 1144`,
`baselineAssertions: 703`, `candidateAssertions: 1808`, manifest digest `31200dca…` —
the same 6 differences observed on PR #231.

## 2. Independent audit of the 6 identities

Re-discovered from the actual Vitest JSON/TAP reports in the retained main-branch
comparison artifact (`h2g16-assertion-inventory-49554023571`, run `49554023571`,
candidate `e7f0e13`) using the comparison runner's own `readVitestReport`/`tapInventory`
and identity normalization (`<suite> :: <relfile> :: <ancestor> :: <title>`; baseline
root = `test-results/h2g16/baseline-worktree`):

- Reconstructed inventories: 1808 candidate assertions (118 core-unit files), 703 baseline
  assertions — equal to `candidateAssertions` / `baselineAssertions` in `comparison.json`.
- The candidate inventory contains exactly 6 identities under
  `packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts`, all `passed`; the set is
  **identical 1:1** to the 6 proposal records. None is present in the baseline inventory.
- The 6 retained `comparison.json` differences are exactly those 6 identities, all
  `{ baseline: "missing", candidate: "passed" }`; no `failed`, `skipped`, `removed`,
  outcome-changed, or command-failure entry exists.
- None of the 6 is already in `records[]`, `legacyApprovedChanges`, or a contract
  transition (superseded/successor) of the manifest.
- Applying the current (pre-ratification) manifest with `applyAcceptancePlan` throws
  nothing (no stale records), consumes exactly 1144 recorded acceptance entries (51
  legacy + 1085 historical-addition + 8 semantic-transition-successor, matching
  `acceptedCandidateChangeCount`), and leaves **exactly these 6** differences.

Independent digest recomputation over `manifest.records` + the 6 proposed records
(`digestIdentities`: sha256, sorted identities, LF-joined, trailing LF, UTF-8) =
`fd2cb66fb2bb56a7344325dad067fcb480e860dfc739100e5f21b0a0f327b5f8`, matching `proposedDigest`.

### The six ratified identities

1. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: does not re-sync an already-mounted row on every later chunk`
2. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: keeps per-row ARIA write count constant as the chunk count doubles`
3. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: keeps the final option ARIA identical to the full sync (role, selected, disabled)`
4. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: applies aria-selected to the selected row after a selection in the chunked list`
5. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: applies option ARIA to custom-renderer rows as each chunk mounts`
6. `core-unit :: packages/core/tests/sm202-b2-incremental-a11y-sync.spec.ts :: SM-202-B2 chunked rendering: per-chunk accessibility sync is incremental :: has option ARIA on the first chunk while the rest is still rendering`

All: `introducingCommit = 9775ec6eebc681b8edf6af3fa7b7cad5e73ebede`,
`introducingSubject = perf(sm-202): sync option ARIA incrementally during chunked rendering`,
`acceptanceCategory = historical-addition`, `technicalLeadDecision = TL-H2G16-SM202-B2-001`.
No other identity is accepted.

## 3. Bounded manifest update

Appended **only** the 6 ratified `historical-addition` records (verbatim from
`H2G16-SM-202-B2-PROPOSED-RECORDS.json`) to
`docs/architecture/h2g16/historical-acceptance-manifest.json`. Preserved unchanged:

- All 1093 pre-existing records (byte-identical values), `legacyApprovedChanges` (51
  entries), `contractTransitions` (2 entries; counts: 1 transition, 3 semantic-transition
  successors), `certifiedBaseline`
  (`c1e95d637ddbdda426448e8944c7bfe766e6b7fa`), `requiredMainBaseline`, `requiredCandidate`,
  and the existing decisions map (`D1`, `D2`, `D3`, `R5`, `SM-DH-GA-01-R3`,
  `TL-H2G16-SM201-R1-001`, `TL-H2G16-SM202-B1-001`).
- The validation and comparison mechanisms — no wildcard acceptance, no gate weakening.
- Decision `TL-H2G16-SM202-B2-001` recorded in each record's schema-compatible
  `technicalLeadDecision` field and in the manifest `decisions` map (established B1
  governance schema; no schema change).

| Quantity | Before (`main` `e7f0e13`) | After |
| --- | ---: | ---: |
| total manifest records | 1093 | **1099** |
| historical additions (`counts`) | 1085 | **1091** |
| semantic-transition successors (`counts`) | 3 | 3 (unchanged) |
| contract transitions (`counts`) | 1 | 1 (unchanged) |
| legacy approved changes (`counts`) | 51 | 51 (unchanged) |
| authorized identity-set count | 1093 | **1099** |

**Digests** (recomputed with the existing `digestIdentities` implementation — not copied):

| | Digest |
| --- | --- |
| before | `31200dca3ba0814cdd4fddb695d2e3168e0686519c3e6301671e58475ba3f82c` |
| after | **`fd2cb66fb2bb56a7344325dad067fcb480e860dfc739100e5f21b0a0f327b5f8`** |

`loadManifest()` / `validateManifest()` return OK (recordCount 1099, legacyCount 51,
`historical-addition` 1091, `semantic-transition-successor` 8, superseded 2).

## 4. Validation and fail-closed controls executed

- `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs` → 11/11 pass.
- `node --test scripts/tests/h2g16-assertion-identity.test.mjs scripts/tests/h2g16-evidence-integrity.test.mjs` → 23/23 pass.
- `npm run test:unit:discovery` → 96/96 pass (Playwright/Vitest discovery unaffected).
- Negative controls on temporary, uncommitted fixtures/plans (same controls as
  `TL-H2G16-SM202-B1-001`):
  - digest altered → `validateManifest` rejects (`authorized identity-set digest mismatch`);
  - count altered → rejects (`authorizedIdentitySetDigest.count 1098 != actual record count 1099`);
  - duplicate record appended → rejects (`duplicate baseline identity across records`);
  - invalid candidate status → rejects (`invalid status for records[…]`);
  - record present but identity absent from candidate → `applyAcceptancePlan` rejects (`unused/stale acceptance record`);
  - identity already present in baseline → rejects (`identity unexpectedly present in baseline`);
  - candidate status mismatch → rejects (`candidate status failed != expected passed`);
  - wildcard/pattern identity → a literal `*` string is never matched by the exact identity
    Map key and is rejected as a stale record (no pattern expansion exists);
  - one record dropped while the candidate identity is present → the identity remains in
    the candidate inventory and is reported by `compareInventories` as a difference
    (not silently accepted).

## 5. Comparison result (gate)

CI run `49554023571` on `main` (`e7f0e13`) with the pre-ratification manifest reported
`differenceCount 6` (`commandFailureCount 0`). The 6 identities are exactly the
candidate-only differences audited in §2.

The identical local runner (`node scripts/run-h2g16-assertion-comparison.mjs`, run on this
governance tree, baseline `c1e95d6` checked out as a detached worktree and prepared with
`npm ci` + all workspace builds, candidate = this working tree including the 4 governance
files) reports:

| Field | Value |
| --- | --- |
| `status` | **PASS** |
| `baselineCommit` | `c1e95d637ddbdda426448e8944c7bfe766e6b7fa` |
| `candidateCommit` (checked-out HEAD) | `e7f0e133d4dd7eeea3b24f9a566c50930cfa60f1` |
| `candidateTreeHash` (incl. uncommitted governance changes) | `f1d382f022914de5e891bbbcf7fe5a8793a8b5fc10cbb8fa9aed67ccb89a2fc6` |
| `baselineAssertions` / `candidateAssertions` | 703 / 1808 |
| `acceptedCandidateChangeCount` | **1150** |
| `expectedCandidateChangeCount` | **1150** |
| `differenceCount` | **0** |
| `commandFailureCount` | **0** (22 commands, all exit 0) |
| `acceptanceManifestDigest` | `fd2cb66f…` (recordCount 1099, historical-addition 1091 + semantic-transition-successor 8, legacy 51) |

The 6 newly accepted identities each appear in `acceptedCandidateChanges` as
`{ baselineStatus: missing, candidateStatus: passed, category: historical-addition,
decision: TL-H2G16-SM202-B2-001 }`. The authoritative result is the H.2G.16 Qualification
Readiness run on this PR and, after merge, the main-push run.

## 6. Scope confirmation

The governance-only change `chore/h2g16-sm202-b2-ratification` touches **only**:

- `docs/architecture/h2g16/historical-acceptance-manifest.json`
- `docs/architecture/h2g16/H2G16-SM-202-B2-DIFFERENCES-PROPOSAL.md`
- `docs/architecture/h2g16/H2G16-SM-202-B2-PROPOSED-RECORDS.json`
- `docs/architecture/h2g16/H2G16-SM-202-B2-DECISION.md` (this file)

No production source, test assertion, dependency, workflow, or comparison-script change.
Issue #202 remains open; no further optimization, release, or version bump is included.

## 7. Recorded risks (not addressed by this decision)

- **Separate CI failure (not inherited by default):** on main-push run `49554023517`,
  `E2E Tests - react` failed on WebKit in `selected-label-tooltip.spec.ts:253` (614 passed,
  15 skipped, 1 failed). Its fixture has 205 options, below the B2 chunking threshold
  (`filteredIndices.length > 300`). That supports a separate attribution but does not by
  itself prove the failure is inherited or harmless; this decision does not classify it,
  and the test is not altered, skipped, or softened.
- **Correctness watchpoint (unproven, not mitigated here):** the B2 implementation
  synchronizes each newly appended chunk without a final full-set reconciliation on that
  path. The 6 ratified tests do not directly establish behavior when engine-owned
  selection or disabled state changes between chunks. This is preserved as a targeted
  correctness risk to be investigated with a bounded deterministic test if needed; no
  defect is asserted to be proven.
