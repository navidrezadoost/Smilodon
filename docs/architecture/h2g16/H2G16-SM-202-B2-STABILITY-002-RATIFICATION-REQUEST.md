# Ratification request — H.2G.16 SM-202-B2-STABILITY-002 (19 net-new identities)

**To:** Technical Lead
**From:** CI repair / release-readiness stream (TL-SMILODON-RELEASE-READINESS-002)
**Status of this note:** DRAFT — prepared for the TL; nothing in it has been applied.
**Proposal already on main:** `docs/architecture/h2g16/H2G16-SM-202-B2-STABILITY-002-DIFFERENCES-PROPOSAL.md`
and `...-PROPOSED-RECORDS.json` (merged via PR #237, `b8dcc07`).
**Manifest state on main:** sha256 `f5a3b4e4ca2586ee1dc11522cb98a8706307f7f58de86790c5a34971ebd302f0`,
1099 records, `historicalAdditions: 1091`, `legacyApprovedChanges: 51` — **unchanged**.
The proposal was filed, not ratified: no `…DECISION…` document exists under
`docs/architecture/h2g16/` for this stream.

---

## 1. What is being asked

A single decision: **ratify, reject, or amend** the 19 net-new H.2G.16 assertion identities
introduced by **PR #235** (`22539e1`, tree `476eb03e`), or direct that they be handled
otherwise (e.g. removed from the candidate inventory by an explicit change).

Proposed decision id: **`TL-H2G16-SM202-B2-STABILITY-002-001`**
Proposed digest: **`f4f8d950330fc70fdf8ce79e2ef0358f75f3f44796d132d0441fd020ce67b73a`**
Introducing commit: `25b2c275fa8281e1af1aa5b0ea08efa567a53469`
Certified baseline: `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`

If ratified, the effect is a manifest append:

| | before | after |
|---|---|---|
| records | 1099 | 1118 |
| `counts.historicalAdditions` | 1091 | 1110 |
| `legacyApprovedChanges` | 51 | 51 |
| accepted candidate changes | 1150 | 1169 |
| H.2G.16 `differenceCount` | 19 | 0 |

---

## 2. Why the decision is needed

H.2G.16 `Baseline test identity and outcome comparison (Node 20)` fails on `main`
(`b8dcc07`) with:

- `status FAIL`
- `differenceCount 19`
- `commandFailureCount 0`
- `baselineAssertions 703`, `candidateAssertions 1827`
- `acceptedCandidateChangeCount 1150`, `expectedCandidateChangeCount 1150`

The 19 identities are present in the candidate inventory and absent from the manifest.
`compareInventories` reports each as a `missing → passed` difference; the gate is FAIL
unless `differences.length === 0`.

They come from the three **core** diagnostic specs added by PR #235:

| spec | identities |
|---|---|
| `sm202-b2-stability-investigation` | 12 |
| `sm202-b2-stability-002-dynamic` | 5 |
| `sm202-b2-stability-002-experiment` | 2 |
| **total** | **19** |

The fourth diagnostic spec from PR #235, the React spec, produces no H.2G.16 identities.

The PR #235 commit itself records that these specs are "not H.2G.16-ratified"
(`25b2c27`). No identity was removed, renamed, skipped, or silently ratified anywhere
in this stream — the manifest on `main` is byte-identical to before the fix.

---

## 3. What is *not* the cause any more

The original hosted H.2G.16 run `49585744996` reported **`commandFailureCount: 2`**. Both
were explained and both are now cleared:

1. `candidate:build:@smilodon/react` exited 2 on four TypeScript errors in
   `packages/react/tests/sm202-b2-stability-002-react.spec.tsx` (lines 42, 46, 229, 230).
   Fixed by PR #236 (test-only typing; no `@ts-ignore`, no compiler relaxation, no
   production change).
2. The second failure was the downstream `candidate/core-unit.json` `ENOENT` produced by
   `prepareTree()` returning early after the failed build.

Post-fix, the hosted run reports `commandFailureCount 0`, and the only failure left is the
19-identity difference list. The locked Node 22 build/type/unit/contract check on `main`
now **succeeds**.

---

## 4. Evidence

- `VERDICT.md` — verdict record for the stream
- `H2G16-RECONCILIATION.md` — attribution of the 19 identities and of both original
  command failures
- `H2G16-SM-202-B2-STABILITY-002-DIFFERENCES-PROPOSAL.md` — the proposal as merged
- `H2G16-SM-202-B2-STABILITY-002-PROPOSED-RECORDS.json` — the 19 proposed records
- `MAIN-POST-MERGE-CI.md` — CI state on `main` at `b8dcc07`
- `pr236-checks-now.json`, `pr236-h2g16-comparison-failed.log` — hosted CI at the fix head

Manifest digest on `main` at `b8dcc07`:
`f5a3b4e4ca2586ee1dc11522cb98a8706307f7f58de86790c5a34971ebd302f0`

---

## 5. What happens either way

**If ratified:** a separate decision commit (following the `3f4b25e` proposal →
`d58a8b8` decision precedent) appends the 19 records and updates the digest/counts.
H.2G.16 assertion comparison then has `differenceCount 0`, and Step E
(published-vs-candidate perf/browser re-qualification) can begin.

**If rejected or amended:** the 19 identities need an explicit disposition (e.g. a
preceding change that removes them from the candidate inventory), otherwise the gate
stays FAIL. I will not remove, rename, skip, or ratify them on my own.

Nothing has been published, tagged, version-bumped, or released; issues #202 and #203
remain OPEN; no PR is open.
