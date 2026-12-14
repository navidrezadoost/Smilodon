# H.2G.16 — SM-202-B1: Ratified 13-Identity Acceptance (TL-H2G16-SM202-B1-001)

**Decision: TL-H2G16-SM202-B1-001 — APPROVED (Technical Lead).**
**Result: the 13 candidate-only SM-202-B1 identities are accepted; the certified-baseline
comparison for the current `main` tree is expected to report 0 differences.**

This record documents the ratification of the exact 13 net-new SM-202-B1 Core assertions
proposed in `H2G16-SM-202-B1-DIFFERENCES-PROPOSAL.md`. It is a **governance-only** change
on top of `main`; it contains no production source, test assertion, dependency, workflow,
or comparison-script change.

---

## 1. Canonical lineage

PR #226 (`perf/sm202-b1-warm-reopen-reuse`) was **merged** into `main` at
`3a15e6d758a0ff9e95109e32343ad699b7656c15` (parents `f3c1767` + `16e5c97`). Its SM-202-B1
implementation commit `70514b9e34e939457dae1a6f68d423c6ddcfdc93` introduced **all 13**
proposed assertion identities in the new file
`packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts` (247 lines, 13 `it(...)` cases).

| Check | Result |
| --- | --- |
| `git log --diff-filter=A -- packages/core/tests/sm202-b1-warm-reopen-reuse.spec.ts` | `70514b9` only |
| `70514b9` ancestor of `main` (`3a15e6d`) | yes |
| `70514b9` ancestor of certified baseline `c1e95d6` | **no** |
| Tree of PR head `16e5c97` vs `main` `3a15e6d` | identical (`828c10a4…`) |
| Diff `f3c1767..3a15e6d` | 4 files, +648: `enhanced-select.ts` (+157), new spec (+247), proposal md (+100), proposed records (+144) |

At PR merge time the manifest on `f3c1767` was unchanged (digest `e8185c44…`, 1080 records).
The post-merge `main` CI run `49345790102` (H.2G.16 Qualification Readiness, `3a15e6d`)
reported `status: FAIL`, `differenceCount: 13`, `baselineAssertions: 703`,
`candidateAssertions: 1802`, `commandFailureCount: 0`, manifest digest `e8185c44…` —
the same 13 differences observed on the PR (#226 run `49332447614`).

## 2. Independent audit of the 13 identities

Re-discovered from the actual Vitest JSON report on `main` (`3a15e6d`) using the
comparison runner's own `readVitestReport`/identity normalization
(`packages/core/vitest.config.ts` → `core-unit :: <relfile> :: <ancestor> :: <title>`):
13 assertions, 13 `passed`, 0 failed. The discovered set equals the 13 proposed
identities **1:1 exactly** (all `missing` in certified baseline → `passed` in candidate).

Independent digest recomputation over `manifest.records` + the 13 proposed records
(sorted, LF-joined, trailing LF, SHA-256) = `31200dca3ba0814cdd4fddb695d2e3168e0686519c3e6301671e58475ba3f82c`,
matching `proposedDigest`.

No `failed`, `skipped`, `removed`, or changed-outcome assertion is accepted. No SM-200 or
SM-201 file, manifest record, or decision is touched. The only manifest change is the
append of the 13 `historical-addition` records plus the bounded digest/count/decision
bookkeeping.

## 3. Bounded manifest update

Appended **only** the 13 ratified `historical-addition` records to
`docs/architecture/h2g16/historical-acceptance-manifest.json`. Preserved unchanged:

- All 1080 pre-existing records (byte-identical values), `legacyApprovedChanges` (51),
  `contractTransitions` (2 entries; counts: 1 transition, 3 semantic-transition successors),
  `certifiedBaseline` (`c1e95d637ddbdda426448e8944c7bfe766e6b7fa`), and the existing
  decisions map (`D1`, `D2`, `D3`, `R5`, `SM-DH-GA-01-R3`, `TL-H2G16-SM201-R1-001`).
- The validation and comparison mechanisms — no wildcard acceptance, no gate weakening.
- Decision `TL-H2G16-SM202-B1-001` recorded in each record's schema-compatible
  `technicalLeadDecision` field and in the manifest `decisions` map (no schema change).

| Quantity | Before (main) | After |
| --- | ---: | ---: |
| total manifest records | 1080 | **1093** |
| historical additions (`counts`) | 1072 | **1085** |
| semantic-transition successors (`counts`) | 3 | 3 (unchanged) |
| contract transitions (`counts`) | 1 | 1 (unchanged) |
| legacy approved changes (`counts`) | 51 | 51 (unchanged) |

**Digests** (recomputed with the existing `digestIdentities` implementation — not copied):

| | Digest |
| --- | --- |
| before | `e8185c444d53747f65ae652c3d744c7b2ff2ea1a48fab240f771f89d6f9d84a4` |
| after | **`31200dca3ba0814cdd4fddb695d2e3168e0686519c3e6301671e58475ba3f82c`** |

`loadManifest()` / `validateManifest()` return OK (recordCount 1093, legacyCount 51,
`historical-addition` 1085, `semantic-transition-successor` 8, superseded 2).

## 4. Validation and fail-closed controls executed

- `node --test scripts/tests/h2g16-acceptance-manifest.test.mjs` → 11/11 pass.
- `node --test scripts/tests/h2g16-assertion-identity.test.mjs scripts/tests/h2g16-evidence-integrity.test.mjs` → 23/23 pass (34 total together).
- `npm run test:unit:discovery` → 86/86 pass (Playwright/Vitest discovery unaffected).
- Negative controls on temporary, uncommitted fixtures/plans:
  - digest altered → `loadManifest` rejects (`authorized identity-set digest mismatch`);
  - count altered → rejects (`count 1092 != actual record count 1093`);
  - record present but identity absent from candidate → rejects (`unused/stale acceptance record`);
  - identity already present in baseline → rejects (`identity unexpectedly present in baseline`);
  - candidate status mismatch → rejects (`candidate status … != expected …`);
  - non-literal wildcard identity → never matched by exact map key → rejected as stale;
  - one record dropped while the candidate identity is present → the identity remains in
    the candidate inventory and is reported by `compareInventories` as a difference
    (not silently accepted).

## 5. Expected comparison result (gate)

CI run `49345790102` on `main` (`3a15e6d`) with the pre-ratification manifest reported
`differenceCount 13` (`commandFailureCount 0`). The 13 identities are exactly the
candidate-only differences audited in §2, so the certified-baseline comparison on this
governance PR (`node scripts/run-h2g16-assertion-comparison.mjs`) is expected to report:
`status PASS`, `differenceCount 0`, `commandFailureCount 0`, `acceptanceDigest 31200dca…`.
The authoritative result is the H.2G.16 Qualification Readiness run on this PR.

## 6. Scope confirmation

The governance-only change `chore/h2g16-sm202-b1-ratification` touches **only**:

- `docs/architecture/h2g16/historical-acceptance-manifest.json`
- `docs/architecture/h2g16/H2G16-SM-202-B1-DIFFERENCES-PROPOSAL.md`
- `docs/architecture/h2g16/H2G16-SM-202-B1-PROPOSED-RECORDS.json`
- `docs/architecture/h2g16/H2G16-SM-202-B1-DECISION.md` (this file)

No production source, test assertion, dependency, workflow, or comparison-script change.
Issue #202 remains open; no further optimization is included.
