# Smilodon Data Hub — SM-200 Large Sparse Projection — Candidate Engineering Report

**Directive:** SM-200-SPARSE-PROJECTION-01 (WP-02 — Large Dataset Projection Correctness)
**Issue:** [#200](https://github.com/navidrezadoost/Smilodon/issues/200) — `DataHubSparseProvider` throws `RangeError` on large datasets due to unbounded `Array.push` argument expansion during navigation projection.
**Branch:** `fix/data-hub-large-sparse-projection`
**Baseline:** `origin/main` = `8523df3` (`@smilodon/data-hub@1.0.0`)
**Pull request:** [#206](https://github.com/navidrezadoost/Smilodon/pull/206) — narrow, open, **not merged**
**Status:** DEVELOPMENT GO, PUBLICATION HELD. Candidate ready for Technical Lead review. **No version bump, no publish, not self-merged.** Issue #200 remains **open**.

> **Verification note:** All results below are from local verification in this candidate worktree (Node v24.13.1, native-IndexedDB Chromium). Remote CI on PR #206 is **pending** at the time of writing and is not cited here.

---

## 1. Baseline and scope

- `origin/main` was clean at `8523df3` (merge of PR #204 + PR #205). Registry carried only `@smilodon/data-hub@1.0.0` (integrity `sha512-iZR6…mLr9Tg==`).
- Issue #200 was **open and unfixed** (definition-of-done unchecked). Issue #199 is closed and was treated as **frozen / out of scope**.
- Work was isolated to one narrow PR (#206) for #200 only. `IdleGcScheduler` (`idle-gc.ts`) was not touched. No WP-03 work was started.

## 2. Root cause (confirmed)

The navigation projection **order phase** appended source indices with:

```ts
this.orderSourceIdx.push(...sel, ...rest);
```

Array spread into a call expands every element into a distinct function argument. Beyond the engine's argument-count limit (~125k–130k args on V8) this throws `RangeError: Maximum call stack size exceeded`, even though `orderSourceIdx` is a plain array of numbers.

This existed at **two** sites — the **flat** path (`stepOrder`) and the **grouped** path (`flushGroup`). Because the synchronous facade, the cooperative phased build, and the worker all share the same `BuildPhases` machine, **all three execution modes failed**. The issue text named only one site; the second (grouped) site was found and fixed in the same change.

Direct throw threshold on the host Node (v24): 60k args OK, **130k throws**, 250k throws.

## 3. Minimal fix (verbatim)

`packages/data-hub/src/sparse/nav-build.ts` — both unbounded spread sites replaced with one bounded helper. Diff stat: **1 file changed, 25 insertions(+), 16 deletions(-)**. No other production change.

```ts
private stepOrder(_slice: number): void {
  if (!this.grouping) {
    if (!this.orderInitialized) {
      this.appendOrderedIndices(0, this.matched.length);
      this.orderInitialized = true;
      this.beginAssign();
    }
    return;
  }
  /* grouped: per-record group cursor unchanged … */
}

private flushGroup(end: number, groupKey: string): void {
  this.headerBeforeOrdinal.push(this.orderSourceIdx.length);
  this.headerGroups.push(groupKey);
  this.appendOrderedIndices(this.groupStart, end);
}

private appendOrderedIndices(start: number, end: number): void {
  const selectedFirst = this.cfg.selectedFirst;
  // Selected-first: emit selected indices, then unselected, each in source order.
  for (let i = start; i < end; i += 1) {
    if (selectedFirst && selectedFirst.has(this.matched[i].key)) this.orderSourceIdx.push(i);
  }
  for (let i = start; i < end; i += 1) {
    if (!(selectedFirst && selectedFirst.has(this.matched[i].key))) this.orderSourceIdx.push(i);
  }
}
```

`orderSourceIdx` is byte-for-byte identical to the old spread output for every input, at any size. `grep 'push(\.\.\.'` on the file now matches only explanatory comments.

## 4. Correctness matrix vs. an independent reference

`tests/sparse/sm200-large-projection.spec.ts` (13 tests, all pass) validates against an **independent reference implementation that is not derived from `BuildPhases`** (the reference itself initially reproduced the `RangeError` via its own spread until it too was written with loops — an independent confirmation of the root cause). `BIG = 130,000`.

| Case | Guarantee |
|---|---|
| Flat 130k | No `RangeError`; exact `totalOptions` / `totalRows` / order |
| Selected-first at beginning / middle / end | Promoted keys appear first **within source order** (`pickedAsc`) |
| Single giant group | Builds at 130k; exact counts/order |
| 1,000 group boundaries | Exact headers, `groupCount`, header rows |
| Grouped selected-first | Promotion stays **within each group**, never crosses a boundary |
| Disabled options | Remain rows; exactly ineligible; `eligibleOptions` exact; seek forward/back |
| Filter | `order` indices map into **matched**, not raw records |
| Empty filter | Exact zero-count projection |
| First / middle / final windows | Exact key ranges |
| Grouped boundary header | Header precedes its group at the right ordinal |
| Phased 250k == sync | Identical output |
| Grouped phased 250k | Identical output |

## 5. Off-thread / cooperative scale

`tests/sparse/sm200-offthread-scale.spec.ts` (2 tests, 130k, no IndexedDB):
- **Worker path:** `posted === 1`, `lastBuildReport().execution === 'worker'`, `mainThreadSlices === 0`, output matches the sync build.
- **Cooperative path:** `yields > 10`, output matches the sync build.

This confirms the fix reaches every execution mode, not just the synchronous facade.

## 6. Real-provider end-to-end

`tests/sparse/sm200-provider-e2e.spec.ts` (2 tests, N = 12,000, shared stack, ~9s):
- `DataHubSparseProvider` first / middle / final windows exact; nav first/last + `locateOption`.
- Revision invalidation → `StaleSnapshotError`.
- Aborted signal → rejects with `name: 'ViewportAbortedError'` **before** materializing.

## 7. Native-IndexedDB Chromium acceptance

Harness: `packages/data-hub/qualification/sm200-published-projection/run-large-projection.mjs` (real Chromium via Playwright, real browser IndexedDB, no React / no Core / no ERP code). Evidence under `…/sm200-published-projection/evidence/`.

| Mode | Size | Engine | Outcome | Evidence |
|---|---|---|---|---|
| candidate (local build) | **100,000** | Chromium native IDB | **PASS** — exact first/mid/final | `large-projection-candidate.json` |
| candidate (local build) | **250,000** | Chromium native IDB | **PASS** — exact first/mid/final | `large-projection-candidate.json` |
| published 1.0.0 | 130,000 | Chromium native IDB | **`RangeError: Maximum call stack size exceeded`** | `large-projection-published.json` |

Candidate ledger: 100k → first rows 4.0s; 250k → first rows 20.6s (native IDB install dominated by bulk `put`). All `okFirst/okMid/okFinal === true`, no page errors.

## 8. Published 1.0.0 fail-before (Node reference)

`evidence/published-node-fail-before.json` — the published `1.0.0` archive (integrity-verified) built through the same projection:

| Size | flat | grouped |
|---|---|---|
| 60,000 | OK | OK |
| 130,000 | `RangeError` | `RangeError` |
| 250,000 | `RangeError` | `RangeError` |

Establishes that the failure is in published 1.0.0 at the acceptance scales and in **both** paths.

## 9. Preserved contracts

- **No public export / schema change.** No change to exported symbols, `NavProjectionData` shape, or runtime package surface.
- **`package.json` version unchanged (1.0.0).** Publication held; a later combined 1.0.1 release is out of scope here.
- **`idle-gc.ts` untouched** (frozen `IdleGcScheduler`).
- **Lifecycle / authz unchanged** — snapshot install, open-query, revision invalidation, and cancellation behavior preserved and re-asserted in the e2e suite.

## 10. Packaging

`npm run build`, `check:dts`, and `verify-package.mjs` all pass. `tsc --noEmit -p tsconfig.build.json` exit 0. No version bump; the local build packs as `@smilodon/data-hub@1.0.0` for the candidate acceptance run.

## 11. Test totals

Full `data-hub` unit suite: **665 passed / 15 skipped / 0 failed (69 files)** — 17 new SM-200 tests over the 648-test baseline. Focused sparse + conformance: green.

## 12. Lint and static analysis

- Spec/unit files added by this change are **lint-clean**.
- `eslint .` (root `npm run lint`) remains at the **pre-existing baseline of 138 errors / 27 warnings, all in the committed bundle `tests/e2e/issue-191/react-fixture.bundle.js`** — none introduced by this change.
- `eslint .` does not scan `.mjs` (default extensions), so the qualification harnesses — including the pre-existing SM-199 harness — are not part of that gate. The new harness is clean under a node environment (`eslint --env node …` → exit 0); its only per-file hits without it are `process` `no-undef`, identical to every existing `qualification/*.mjs`.

## 13. Files changed

```
 M packages/data-hub/src/sparse/nav-build.ts
 A packages/data-hub/tests/sparse/sm200-large-projection.spec.ts
 A packages/data-hub/tests/sparse/sm200-offthread-scale.spec.ts
 A packages/data-hub/tests/sparse/sm200-provider-e2e.spec.ts
 A packages/data-hub/qualification/sm200-published-projection/run-large-projection.mjs
 A packages/data-hub/qualification/sm200-published-projection/README.md
 A packages/data-hub/qualification/sm200-published-projection/evidence/*.json   (3)
```

## 14. Browser coverage

Chromium verified natively for both reproduction (published) and acceptance (candidate). WebKit remains **host-blocked** (missing system libraries) and was not chased; Firefox is not required by this directive and was not run.

## 15. Out of scope (unchanged)

- Issue #199 (closed, frozen).
- Pre-existing stale `verify:packed` pin and the pre-existing `react-webkit` tooltip E2E failure — separate maintenance items, not touched.
- WP-03 and the future 1.0.1 publication/version bump.

## 16. CI

Remote CI on PR #206 is **pending** as of this report. Local verification (sections 4–12) is complete and green. The Technical Lead should confirm CI before merge.

## 17. Reviewer checklist

1. Fix is bounded and byte-identical output — both spread sites removed (flat + grouped).
2. No public API / schema / packaging change; version still 1.0.0; `idle-gc.ts` untouched.
3. 17 new tests + native-IDB acceptance evidence committed.
4. Publication held; #200 remains open; PR not self-merged.

## 18. Disposition

Minimal, contract-preserving fix for #200, fully covered by structural, off-thread, provider, and native-IndexedDB acceptance tests, with an honest reproduction on published 1.0.0. Ready for Technical Lead review on PR #206.

**SM-200-SPARSE-PROJECTION-01 — LARGE DATASET PROJECTION CORRECTNESS QUALIFIED.**
