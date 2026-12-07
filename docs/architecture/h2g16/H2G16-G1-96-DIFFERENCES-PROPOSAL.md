# H.2G.16 — G1: Governance Proposal for the 96 Candidate-Only Differences

**Status: PROPOSAL — AWAITING TECHNICAL LEAD RATIFICATION. NOT YET ACCEPTED.**

This document is a *bounded governance proposal* under the H.2G.16 certified-baseline
comparison (`scripts/run-h2g16-assertion-comparison.mjs`). It does **not** modify the
acceptance manifest, does **not** weaken the gate, and does **not** auto-approve anything.
The gate stays fail-closed until the Technical Lead ratifies this proposal and a separate,
reviewed change adds the records + digest to
`docs/architecture/h2g16/historical-acceptance-manifest.json`.

---

## 1. What the gate currently reports

The certified-baseline comparison compares a fixed baseline commit against the candidate
tree. On the current `release/data-hub-1.0.0-final` branch head the comparison is expected
to report **96 differences**, all of the form:

```
{ identity: <candidate test>, baseline: "missing", candidate: "passed" }
```

i.e. **candidate-only net-new assertions** that do not exist in the certified baseline —
no removed assertions, no status regressions (`passed`→`failed`), no changed identities.

- Certified baseline: `c1e95d637ddbdda426448e8944c7bfe766e6b7fa`
- Baseline relationship: ancestor of the candidate HEAD (the 96 files were added *after*
  this commit).
- All 96 are in the `core-unit` suite (`packages/core/vitest.config.ts`).
- Status breakdown: **95 `passed`** + **1 `it.fails()` "expected-fail" that the reporter
  records as `passed`** (see §4 — flagged, do not accept blindly).

## 2. Provenance — where the 96 come from

Every one of the 96 assertions lives in a spec file introduced **after** the certified
baseline, all part of the P00/P04 (sparse viewport) workstreams. Neither the files nor the
assertions exist at `c1e95d6`:

| File | Assertions | Introducing commit | Subject |
| --- | ---: | --- | --- |
| `packages/core/tests/p00-fenwick-resize.spec.ts` | 5 | `393f19f` | docs(v2): capture P00 baseline and compatibility evidence |
| `packages/core/tests/p04-sparse-contract.spec.ts` | 17 | `5702198` | feat(p04): P04-S1 additive sparse viewport foundation (candidate, opt-in) |
| `packages/core/tests/p04-sparse-viewport.spec.ts` | 29 | `5702198` | feat(p04): P04-S1 additive sparse viewport foundation (candidate, opt-in) |
| `packages/core/tests/p04-w02-measurement.spec.ts` | 3 | `36d8103` | feat(p04): P04-S3 W01-W03 geometry ownership, measurement contract, height index |
| `packages/core/tests/p04-w03-measured-geometry.spec.ts` | 13 | `36d8103` | feat(p04): P04-S3 W01-W03 geometry ownership, measurement contract, height index |
| `packages/core/tests/p04-w04-scroll-anchor.spec.ts` | 7 | `3fe5fc7` | feat(p04): P04-S3 W04 scroll-anchor coordination |
| `packages/core/tests/p04-w05-resize-adapter.spec.ts` | 7 | `bca4ce5` | feat(p04): P04-S3 W05 real DOM ResizeObserver measurement adapter |
| `packages/core/tests/p04-w06-gm-coverage.spec.ts` | 15 | `b8c5271` | test(p04): P04-S3 W06 GM-01..GM-16 coverage (synthetic + real browser) |
| **Total** | **96** | | |

All six introducing commits are ancestors of the candidate HEAD and **not** ancestors of the
certified baseline.

## 3. Proposed acceptance (the exact mechanical change)

If ratified, the change is to append **96 `historical-addition` records** to
`records[]` in the manifest (one per identity below), each with:

```json
{
  "identity": "<see §6>",
  "baselineStatus": "missing",
  "candidateStatus": "passed",
  "introducingCommit": "<per §2>",
  "introducingSubject": "<per §2>",
  "acceptanceCategory": "historical-addition",
  "rationale": "P00/P04 sparse-viewport net-new passing assertion introduced after c1e95d6; ratified under this proposal (G1).",
  "technicalLeadDecision": "G1"
}
```

and to update `authorizedIdentitySetDigest` and `counts.historicalAdditions`. The digest is
recomputed by `digestIdentities(records.map(r => r.identity))` (algorithm:
`sha256(sorted identities, LF-joined, trailing LF, UTF-8)`).

**Existing manifest:** 967 records, digest `3b186209760e098be86d3a6d782d48b80beffec9007695610833bef5f2d8dda3` (verified valid).

**Proposed after acceptance:**

| Field | Value |
| --- | --- |
| `authorizedIdentitySetDigest.count` | **1063** (967 + 96) |
| `authorizedIdentitySetDigest.digest` | **`8043207b637052e43e8c491c3553571e42dd2bdad872a75a84246685e6b6d570`** |
| `counts.historicalAdditions` | 964 → **1060** |
| `counts.semanticTransitionSuccessors` | 3 (unchanged) |

> The digest above was computed over the existing 967 identities **plus** the 96 identities
> listed in §6 (sorted). It is a pure function of the proposed record set; re-derive it with
> `scripts/h2g16-acceptance-manifest.mjs` (`digestIdentities`) after any edit.
>
> The ready-to-review record objects (with per-file `introducingCommit`/`introducingSubject`)
> are in **[`H2G16-G1-96-PROPOSED-RECORDS.json`](./H2G16-G1-96-PROPOSED-RECORDS.json)** —
> generated deterministically from §6. It was verified that merging its `records_toAppend`
> into the current manifest and recomputing the digest **passes `validateManifest`**
> (`VALIDATION PASSED`, 1060 historical additions + 3 successors, digest `8043207b…`). The
> file is a proposal artifact only and is intentionally **not** applied to the manifest.

## 4. ⚠️ Flagged item — do NOT accept this one blindly

One of the 96 is **not a conventional passing assertion**:

```
packages/core/tests/p00-fenwick-resize.spec.ts :: P00 FenwickTree.resize (standalone observation) :: DEFECT (expected fail): add into a grown slot after resize is lost
```

- It is written with `it.fails(...)` (see the spec's header). It "passes" today **only
  because the underlying defect still reproduces**; the reporter maps a correctly-failing
  `it.fails` body to `passed`.
- The defect is a real grow-after-update bug in `FenwickTree.resize()` (sum 130 vs expected
  190). The spec states `FenwickTree.resize()` currently has **no production call-sites**
  (`Virtualizer.setItemsLength()` rebuilds via `createFenwickTree()`), so the method is
  standalone/untested/dead code pending ADR-010.
- **Stability risk:** when the defect is fixed (a decision reserved to ADR-010 / P01) this
  identity will begin to *fail* (the bug no longer reproduces), which the spec itself
  documents as "the intended signal to promote it to a normal assertion". Accepting it as a
  passed `historical-addition` therefore creates a **known future transition** that will
  require its own manifest `contractTransitions` entry at that time.

**Recommendation:** ratify the other **95** as a unit. For this 1, the Technical Lead should
choose explicitly between:

- **(4a) Accept as-is**, acknowledging the accepted identity is inherently unstable and will
  need a superseding transition when ADR-010 resolves the defect; or
- **(4b) Exclude it** from acceptance (leave the comparison to report it as a difference
  until ADR-010), so the manifest only records stable passing behavior.

The proposal's digest in §3 assumes **(4a)** (all 96). Choosing **(4b)** yields a 95-record
acceptance and a different digest — recompute accordingly (count 1062).

## 5. What this proposal explicitly does NOT do

- It does **not** delete, disable, or weaken any existing gate assertion or the
  fail-closed manifest validator.
- It does **not** accept any `failed`, `skipped`, or `removed` assertion.
- It does **not** use wildcards/patterns — every identity is literal and exact (the
  validator rejects anything else).
- It does **not** change the certified baseline (`c1e95d6`) or the comparison logic.
- It does **not** touch the manifest — acceptance requires a **separate reviewed PR** after
  the Technical Lead signs off on this document (see §7).

## 6. The 96 identities (exact, literal)

> Machine-checkable: this section's bullet list, stripped of Markdown, is exactly the
> authorized addition set for §3. SHA-256 of the **96** identities (sorted, LF-joined,
> trailing LF, UTF-8) = **`70f4c1d9856400a45e2cec2652d9c3c4eae0202cafaa27b413e0c5916c1ab62f`**.
> The **full-manifest** digest after merging them into the existing 967 (§3) is
> `8043207b637052e43e8c491c3553571e42dd2bdad872a75a84246685e6b6d570` (count 1063).

## 7. Ratification & follow-up process

1. **Technical Lead** reviews this proposal, confirms the 96 are the intended P00/P04
   additions, and resolves the §4 decision (4a accept-all-96 vs 4b exclude the `it.fails`
   identity).
2. On approval, a **separate reviewed PR** appends the ratified records to
   `historical-acceptance-manifest.json`, recomputes `authorizedIdentitySetDigest` and
   `counts`, and leaves the comparison gate unchanged.
3. The H.2G.16 CI job (`assertion-inventory`) then re-runs and must report `status: PASS`
   with `differenceCount: 0` and `acceptedCandidateChangeCount == expectedCandidateChangeCount`
   (967 legacy/historical records already accepted + the newly ratified ones).
4. Until step 2 lands, this document is the sole record of intent; **the gate remains FAIL
   on this branch by design** and that FAIL is expected and correct — it is not a data-hub
   regression.

## 8. Identity index

The 96 identities, grouped by source file, in literal form:



#### packages/core/tests/p00-fenwick-resize.spec.ts (5)

- `packages/core/tests/p00-fenwick-resize.spec.ts :: P00 FenwickTree.resize (standalone observation) :: DEFECT (expected fail): add into a grown slot after resize is lost`
- `packages/core/tests/p00-fenwick-resize.spec.ts :: P00 FenwickTree.resize (standalone observation) :: is a no-op when size is unchanged`
- `packages/core/tests/p00-fenwick-resize.spec.ts :: P00 FenwickTree.resize (standalone observation) :: lowerBound stays consistent with sums after resize`
- `packages/core/tests/p00-fenwick-resize.spec.ts :: P00 FenwickTree.resize (standalone observation) :: preserves prefix sums when growing`
- `packages/core/tests/p00-fenwick-resize.spec.ts :: P00 FenwickTree.resize (standalone observation) :: preserves remaining prefix sums when shrinking`

#### packages/core/tests/p04-sparse-contract.spec.ts (17)

- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: distinguishes disabled options per configured predicate`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: fetches a distant window directly without reading preceding rows`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: groups count separately from options (>=1000 nonempty groups)`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: honors AbortSignal (aborted read rejects, no rows recorded)`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: locates a stable key with a point query (no scan)`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: marks group header rows distinctly from option rows`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: never materializes the complete dataset`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: opens a 100k flat snapshot and reports exact counts`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: provides a navigation index that resolves first/last/next/prev eligible without full scan`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: records every request with the exact rows returned`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: rejects a released snapshot as stale`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: rejects a stale snapshot after a revision bump — never re-resolves`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: rejects reads when locked (access denied before work)`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 mock viewport provider :: supports independent selected-key sets for independent consumers`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 sparse contract — pure helpers :: assertWindowLength enforces result-length rules`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 sparse contract — pure helpers :: clampRowRange clamps offset/limit to total rows`
- `packages/core/tests/p04-sparse-contract.spec.ts :: P04-S1 sparse contract — pure helpers :: clampRowRange rejects structurally invalid ranges`

#### packages/core/tests/p04-sparse-viewport.spec.ts (29)

- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 deep random-access navigation :: End resolves the last selectable option in final visual order (skipping disabled)`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 deep random-access navigation :: Home resolves the first selectable option (skipping leading disabled)`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 deep random-access navigation :: locates a selected key far outside the current viewport (point query)`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 deep random-access navigation :: navigation skips disabled options and group headers`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 deep random-access navigation :: reports the enumeration limitation when a provider has no navigation index`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 deep random-access navigation :: seeks directly to logical option 50,000 without loading preceding pages`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 selected-first + grouped presentation :: counts headers separately from options in counts`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 selected-first + grouped presentation :: maps visual rows to option ordinals correctly across headers`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 selected-first + grouped presentation :: prevents structural headers from entering selection (no optionKey)`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 selected-first + grouped presentation :: promotes selected options only within their groups (group order preserved)`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 selected-first + grouped presentation :: two selects sharing a dataset present different selected-first projections`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 sparse viewport controller :: generation-validates async windows; superseded window never applies`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 sparse viewport controller :: keeps selection identity independent of the mounted window`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 sparse viewport controller :: materializes only the requested window plus bounded overscan`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 sparse viewport controller :: never overwrites newer query scope with an old window`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 sparse viewport controller :: preserves stable option keys independent of row position`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 sparse viewport controller :: releases snapshot and cancels work on disconnect`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 sparse viewport controller :: sizes geometry from the logical row count without materializing rows`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: fenwick: dataset count change does not corrupt geometry`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: fenwick: offset->row->offset round-trips`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: fenwick: variable-height update keeps conversions consistent`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: fixed: dataset count change does not corrupt geometry`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: fixed: offset->row->offset round-trips`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: fixed: variable-height update keeps conversions consistent`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: group-header height difference is represented sparsely`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: repeated deep seeks are stable across all strategies`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: sparse: dataset count change does not corrupt geometry`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: sparse: offset->row->offset round-trips`
- `packages/core/tests/p04-sparse-viewport.spec.ts :: P04-S1 viewport geometry strategies (Step 8) :: sparse: variable-height update keeps conversions consistent`

#### packages/core/tests/p04-w02-measurement.spec.ts (3)

- `packages/core/tests/p04-w02-measurement.spec.ts :: P04-S3 W02 — measurement contract helpers :: MeasurementBatch shape carries snapshot + layout generation + revision`
- `packages/core/tests/p04-w02-measurement.spec.ts :: P04-S3 W02 — measurement contract helpers :: isValidHeight accepts positive finite (incl. fractional) and rejects invalid`
- `packages/core/tests/p04-w02-measurement.spec.ts :: P04-S3 W02 — measurement contract helpers :: sanitizeMeasurements keeps valid rows, drops invalid/empty-key, preserves fractions`

#### packages/core/tests/p04-w03-measured-geometry.spec.ts (13)

- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-01: flat estimates match FixedHeightGeometry before any measurement`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-01: grouped selected-first 1000 groups offset/inverse consistent`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-02: distinct header vs option estimates`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-03: a measurement replaces the estimate exactly (no cumulative drift)`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-04: repeated measurement of changing heights does not accumulate error`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-07: deep-seek inverse is correct after partial distant measurements`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-11: a batch with a stale snapshot is rejected wholesale`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-11b: a batch with a stale layout generation is rejected wholesale`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-12: invalidate() clears measurements and bumps layout generation`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-13: reset() drops all measurements for a new snapshot (reordering invalidates)`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: GM-15: invalid heights and unknown rows are rejected individually`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: dispose() makes further reports no-ops and queries safe`
- `packages/core/tests/p04-w03-measured-geometry.spec.ts :: P04-S3 W03 — SparseMeasuredGeometry :: preserves fractional pixel heights`

#### packages/core/tests/p04-w04-scroll-anchor.spec.ts (7)

- `packages/core/tests/p04-w04-scroll-anchor.spec.ts :: P04-S3 W04 — ScrollAnchorCoordinator :: GM-05: measurement ABOVE the anchor keeps the anchor visually fixed (no jump)`
- `packages/core/tests/p04-w04-scroll-anchor.spec.ts :: P04-S3 W04 — ScrollAnchorCoordinator :: GM-06: measurement BELOW the anchor makes no scroll change`
- `packages/core/tests/p04-w04-scroll-anchor.spec.ts :: P04-S3 W04 — ScrollAnchorCoordinator :: GM-06b: measurement of the anchor row itself does not move its top`
- `packages/core/tests/p04-w04-scroll-anchor.spec.ts :: P04-S3 W04 — ScrollAnchorCoordinator :: GM-12: anchor removed -> explicit fallback retains offset (no jump)`
- `packages/core/tests/p04-w04-scroll-anchor.spec.ts :: P04-S3 W04 — ScrollAnchorCoordinator :: GM-12b: fallback to nearest surviving key when provided`
- `packages/core/tests/p04-w04-scroll-anchor.spec.ts :: P04-S3 W04 — ScrollAnchorCoordinator :: GM-16: revealTarget (selected-first / Home / End) returns the row top offset`
- `packages/core/tests/p04-w04-scroll-anchor.spec.ts :: P04-S3 W04 — ScrollAnchorCoordinator :: anchor does not bind across a different snapshot`

#### packages/core/tests/p04-w05-resize-adapter.spec.ts (7)

- `packages/core/tests/p04-w05-resize-adapter.spec.ts :: P04-S3 W05 — ResizeObserverMeasurementAdapter :: GM-11: a pending batch observed before invalidation is rejected (stale layout generation)`
- `packages/core/tests/p04-w05-resize-adapter.spec.ts :: P04-S3 W05 — ResizeObserverMeasurementAdapter :: GM-14: unobserves recycled rows (no observer leak across remounts)`
- `packages/core/tests/p04-w05-resize-adapter.spec.ts :: P04-S3 W05 — ResizeObserverMeasurementAdapter :: GM-14b: destroy() disconnects the observer and drops state`
- `packages/core/tests/p04-w05-resize-adapter.spec.ts :: P04-S3 W05 — ResizeObserverMeasurementAdapter :: SSR-safe: no ResizeObserver ctor -> inert adapter, no throw`
- `packages/core/tests/p04-w05-resize-adapter.spec.ts :: P04-S3 W05 — ResizeObserverMeasurementAdapter :: does not change selection/active-key (adapter only touches geometry)`
- `packages/core/tests/p04-w05-resize-adapter.spec.ts :: P04-S3 W05 — ResizeObserverMeasurementAdapter :: observes only mounted rows and reports coalesced measurement into geometry`
- `packages/core/tests/p04-w05-resize-adapter.spec.ts :: P04-S3 W05 — ResizeObserverMeasurementAdapter :: skips no-op re-reports (bounds callback volume)`

#### packages/core/tests/p04-w06-gm-coverage.spec.ts (15)

- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-01 uniform baseline matches fixed-height before measurement`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-02 distinct header/option estimates`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-03 first measurement replaces estimate exactly`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-04 repeated measurement non-cumulative`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-05/06 measurement above keeps anchor fixed; below no-op`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-07 deep seek after partial distant measurements round-trips`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-08 deep-seek 50k on a flat set before any measurement`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-09 far-order 100k after partial distant measurement`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-10 font/width change invalidates measurements (offsets recompute)`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-11 stale snapshot/generation batch rejected wholesale`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-12 anchor removed by filter -> explicit fallback (no jump)`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-13 snapshot change during pending measurement (reset drops measurements)`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-14 recycled DOM node stale measurement rejected (adapter unobserves on recycle)`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-15 invalid heights/out-of-range rejected`
- `packages/core/tests/p04-w06-gm-coverage.spec.ts :: P04-S3 W06 — GM-01..GM-16 consolidated :: GM-16 Home/End + selected reveal correct`

