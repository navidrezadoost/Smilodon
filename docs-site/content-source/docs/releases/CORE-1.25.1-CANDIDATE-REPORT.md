# Smilodon Core 1.25.1 — Candidate Qualification Report

**Directive:** SM-1.25.1-CLIPBOARD-01-R2 (Root Cause Acceptance and Final Patch Qualification)
**Branch:** `fix/single-select-clipboard-search`
**Baseline:** `origin/main` = `cb0b615328e89970de018e1783c00bd15dcef729` (core 1.25.0, react 1.16.0)
**Proposed release title:** *Smilodon Core 1.25.1 — Clipboard Search and Whitespace Normalization Fix*
**Status:** Candidate ready for Technical Lead review. **Publication HELD. Not self-merged.**

---

## 1. Accepted fix (verbatim)

`packages/core/src/components/enhanced-select.ts`, in `_renderOptions`:

```typescript
// Filter items by search query. Trim to match the search/notification
// lifecycle (_filterItemsByQuery and the minSearchCharacters gate both trim).
// Without the trim, a query carrying leading/trailing whitespace (common when
// pasting clipboard text) passes _handleSearch's trimmed filter and notifies a
// non-zero count, but the render filter below matches on the untrimmed string
// and renders an empty popup. See SM-1.25.1-CLIPBOARD-01.
const query = this._acknowledgedSearchMode === 'remote'
  ? ''
  : this._state.searchQuery.toLowerCase().trim();
```

Diff of production source (`git diff --stat`): **1 file changed, 7 insertions(+), 2 deletions(-)**. No other production change.

## 2. Root cause (confirmed)

`EnhancedSelect._renderOptions` filtered options with `this._state.searchQuery.toLowerCase()` (no `.trim()`), while `_filterItemsByQuery` and the `minSearchCharacters` gate both `.trim()`. A query carrying leading/trailing whitespace (typed or pasted) therefore **notified a non-zero item count but rendered an empty (or partial) popup**. Reproduced in R1 via a real React Legacy Remote Search fixture. Fix normalizes the effective *render* filter only.

## 3. Cross-browser verification matrix

Regression spec: `tests/e2e/scenarios/legacy-remote-clipboard-proof.spec.ts` (12 tests, 4 `@all` describe blocks). Fixture: `playground/legacy-remote-clipboard.{html,tsx}` (real React `@smilodon/react` `Select`, Legacy `onSearch`, `?match=label|alias&controlled&local&grouped&preselect&emptyWhileLoading&delays`).

| Engine | How run | Before fix | After fix |
|---|---|---|---|
| Chromium | native | **7 fail / 5 pass** | **12 / 12 pass** |
| Firefox | native (`NO_PROXY` for proxy bypass) | **7 fail / 5 pass** | **12 / 12 pass** |
| WebKit | Playwright `v1.59.1-noble` container (`--network=host`, `NO_PROXY`) | — | **12 / 12 pass** |

Fail-before confirmation was produced by temporarily reverting only `.trim()` and rebuilding `dist` (Chromium and Firefox both 7 fail / 5 pass); fix restored and rebuilt (12/12 each). The 5 passing-before tests are the non-regression cases (selection identity, grouped restore, no spurious change events, raw-query contract), which correctly continue to pass on unmodified 1.25.0.

Whitespace cases covered: trailing, leading, leading+trailing, whitespace-only (trimmed-empty parity), **internal spaces preserved** (`green apple` → only `gr-apple`, both `green apple` and ` green apple `), copy/paste, cut/paste. Plus: grouped options restore on effective-empty query (local+grouped), selected-option identity preserved across whitespace query (no change event), raw search callback receives **untrimmed** query.

**Environment note:** the host dev server bound IPv6-only `[::1]:5173` initially; the run used `127.0.0.1` with an IPv4 bind. Firefox requires `NO_PROXY=localhost,127.0.0.1` because the host sets `HTTP(S)_PROXY=127.0.0.1:8080`. These are harness conditions, not engine behavior differences. Use `--config` without `webServer` (reuse the manually-started dev server) to avoid the 5178 adapter-parity server dependency.

## 4. H.2G.16 governance settlement (required — Technical Lead action)

**Previous assertion identity (characterization spec):**
`core-unit :: packages/core/tests/phase-1-search-pagination-characterization.spec.ts :: Phase 1 search and pagination characterization :: characterizes a whitespace-query mismatch between search event results and rendered options`

**Previous expected behavior (recorded 1.10.0 behavior):**
query `' Apple '` → `searchDetail = { query: ' Apple ', count: 1, results: ['apple'] }` **but** `optionIndexes(element)` = `[]` (rendered empty). Comment: *"records the current 1.10.0 behavior; it is not the intended search contract."*

**Corrected expected behavior (SM-1.25.1):**
`optionIndexes(element)` = `[0]` (renders the same single match the search event reports). Search detail is unchanged (`query: ' Apple '`, `count: 1`, `results: ['apple']`).

**Disposition of the old identity:** **renamed** to
`core-unit :: packages/core/tests/phase-1-search-pagination-characterization.spec.ts :: Phase 1 search and pagination characterization :: renders the same trimmed result set that the search event reports for a whitespace query`
(the assertion's *meaning* changes from "characterize a known defect" to "assert corrected contract").

**New regression identities introduced:**
- `core-unit :: packages/core/tests/search-whitespace-render.spec.ts` :: `Whitespace search query render parity (SM-1.25.1-CLIPBOARD-01)` :: { trailing whitespace, leading whitespace, whitespace-only renders full list, host `setItems` replacement } (4 tests).

**H.2G.16 comparison result:** The bundled suite now reports **115 files / 1644 passed** (1 expected-fail = FenwickTree.resize sentinel, 1 skipped). The `phase-1-search-pagination-characterization` identity is present in `docs/architecture/baseline/w1-p1/W1-P1-CONTRACT-LEDGER.md` only as an *observed-source* reference (API-012); it is **not** in `docs/architecture/h2g16/historical-acceptance-manifest.json` records (introduced after the certified baseline). A literal re-run of the H.2G.16 comparator is therefore out of scope for this change until the Technical Lead authorizes the manifest update below.

**Proposed bounded manifest changes (NOT applied — Lead decision):** add one `contractTransitions` entry:
```json
{
  "transitionId": "SM-1.25.1-whitespace-render",
  "introducingCommit": "<this PR merge sha>",
  "decision": "TBD (new)",
  "description": "Render filter now trims like the search filter. The historical 'characterizes a whitespace-query mismatch' assertion is superseded (rendered [] -> [0]) and renamed; it characterized a known defect, not an intended contract.",
  "supersededIdentity": {
    "identity": "core-unit :: packages/core/tests/phase-1-search-pagination-characterization.spec.ts :: Phase 1 search and pagination characterization :: characterizes a whitespace-query mismatch between search event results and rendered options",
    "baselineStatus": "missing",
    "candidateStatus": "removed"
  },
  "successorIdentities": [
    "core-unit :: packages/core/tests/phase-1-search-pagination-characterization.spec.ts :: Phase 1 search and pagination characterization :: renders the same trimmed result set that the search event reports for a whitespace query",
    "core-unit :: packages/core/tests/search-whitespace-render.spec.ts :: Whitespace search query render parity (SM-1.25.1-CLIPBOARD-01) :: renders all matches for a query with trailing whitespace",
    "core-unit :: packages/core/tests/search-whitespace-render.spec.ts :: Whitespace search query render parity (SM-1.25.1-CLIPBOARD-01) :: renders all matches for a query with leading whitespace",
    "core-unit :: packages/core/tests/search-whitespace-render.spec.ts :: Whitespace search query render parity (SM-1.25.1-CLIPBOARD-01) :: renders the full list for a whitespace-only query",
    "core-unit :: packages/core/tests/search-whitespace-render.spec.ts :: Whitespace search query render parity (SM-1.25.1-CLIPBOARD-01) :: keeps rendering consistent after the host replaces items"
  ],
  "successorsBelongToApprovedSet": true,
  "doubleCounted": false
}
```
No historical meaning is silently rewritten: the old assertion's previous behavior is recorded here and in the test's inline comment.

## 5. Final qualification results

| Gate | Result |
|---|---|
| Core unit suite (`vitest run`) | **115 files / 1644 passed**, 1 expected-fail, 1 skipped |
| New unit spec (`search-whitespace-render.spec.ts`) | fail-before **4/4 fail** on 1.25.0 → **4/4 pass** on fix |
| Core typecheck (`tsc`, test+src+build) | **clean** |
| Core production build (rollup + d.ts) | **clean** (pre-existing benign `eval` warning only) |
| Search/keyboard e2e (`search`, `search-ctrl-a`, `search-space-input`) | Chromium **22 pass / 4 skip**, Firefox **22 / 4 skip**, WebKit **22 / 4 skip** |
| Packed React consumer regression | **PASS** — jsdom harness installing `smilodon-core-1.25.1.tgz` + `smilodon-react-1.16.0.tgz`; whitespace query `"ap "` rendered `[apple, apricot, gr-apple, grape]`; raw callback query `"ap "` preserved |
| Package export verification | `./` and `./sparse` import & execute under DOM; `./native-types`, `./data-provider` type-resolve (tsc, 0 errors) |
| React adapter suite (isolation) | **19/19 pass** on both fix and baseline; **5 consecutive full-suite runs** on fix all 19/19. The previously-flaky `keeps later-page custom React content…` test: 3/3 pass at `--workers=12 --repeat-each=3`; full suite 19/19 at `--workers=16` **concurrent with a full `vitest` run** (loaded-CPU stress). Identical 19/19 on reverted baseline. **Not reproduced under any stress condition; behavior identical on baseline and fix → pre-existing/harness, not a fix regression.** |
| Unit fail-before re-confirmation | Independent reverted-baseline `vitest run`: exactly **5 expected failures** (1 characterization + 4 whitespace-render); fix restored → **0 failures** (1644 pass). |
| Packed `dist` vs built `dist` | **byte-identical** (sha256 verified for index.js/index.cjs/sparse.js) → browser runs are a faithful packed-consumer regression |

No unrelated benchmarks were re-run.

## 6. Package preparation (1.25.1)

- `packages/core/package.json` version → **1.25.1**; `package-lock.json` core entry reconciled (`npm install --package-lock-only`). Only core's version changed; no other package versions touched. Exports block preserved unchanged.
- Fresh clean build (`dist/` removed and rebuilt) then `npm pack`.

**Candidate archive identity — `smilodon-core-1.25.1.tgz`:**

| Property | Value |
|---|---|
| File size | 2,331,462 bytes |
| Unpacked size | 10,502,762 bytes |
| File count | 94 |
| SHA-512 (npm integrity) | `sha512-zPFkpX8WNDnJuQ17lYbN09Csuw6A3Xa8w1t/zk51HFb7pcIxzWIPhSPFJD7NPR9fZY6eA3O7MZwGLdtXGaMe0w==` |
| SHA-256 | `19bfb0103108739eb006002731a2322fb903ccdf0ba25d4725cbe4b519cccb49` |
| SHA-1 | `5c136075c5a6c270657f6cdead381c32c6e8710d` |

- Fix present in packed bundle (`toLowerCase().trim()` in `dist/index.js`).
- Registry availability: `@smilodon/core@1.25.1` → **404 (available)**; current latest `1.25.0`.
- `npm publish ./smilodon-core-1.25.1.tgz --dry-run` → **succeeds** as `@smilodon/core@1.25.1` (latest, public), shasum/integrity match above.

## 7. Files in the change set

```
M  packages/core/src/components/enhanced-select.ts                         (fix: 7+/2-)
M  packages/core/tests/phase-1-search-pagination-characterization.spec.ts  (assertion corrected + renamed + documented)
+  packages/core/tests/search-whitespace-render.spec.ts                     (4 unit regressions)
+  playground/legacy-remote-clipboard.html                                  (React legacy-remote fixture page)
+  playground/legacy-remote-clipboard.tsx                                   (React legacy-remote fixture, retained: required to run accepted regression)
+  tests/e2e/scenarios/legacy-remote-clipboard-proof.spec.ts                (12-test cross-browser regression)
M  packages/core/package.json                                               (version 1.25.1)
M  package-lock.json                                                        (core version reconcile)
+  docs/releases/CORE-1.25.1-CANDIDATE-REPORT.md                            (this report)
```
Temporary investigation probes and built archives were removed before commit.

## 8. Constraints preserved (verified)

Editable input value left raw (`'  ap  '` preserved); search callback receives untrimmed query (`'ap '`); `onSearch` contract unchanged; internal spaces preserved (not collapsed); selection identity preserved across whitespace search; **no** change/select events emitted during search; keyboard and native clipboard paths unchanged; React source sync unchanged; legacy remote response ownership unchanged (acknowledged remote still renders `''` filter); **only** the effective render filter trims. React/other adapters untouched. Data Hub and sparse viewport untouched.

## 9. Known residual / caveats

- The React-adapter `keeps later-page custom React content…` flake observed once during earlier parallel qualification was **not reproduced under any stress condition** (5× full-suite isolation, `--workers=12 --repeat-each=3`, and `--workers=16` concurrent with a full `vitest` run). Behavior is identical on baseline and fix (both 19/19). It is pre-existing/harness jitter, not attributable to this fix.
- H.2G.16 manifest not edited (requires Lead decision; proposed entry in §4).
- Cross-browser runs used IPv4 (`127.0.0.1`) + `NO_PROXY` due to host proxy/IPv6-binding, and a manually-started dev server with `webServer` disabled for the focused runs. CI config unaffected.

## 10. Proposed publication sequence (after Lead acceptance)

1. Lead reviews this report; approves H.2G.16 manifest transition (§4).
2. Merge the PR (Lead).
3. `cd packages/core && npm publish ./smilodon-core-1.25.1.tgz` (exact archive above; verify integrity post-publish).
4. Tag `@smilodon/core@1.25.1`; enter **Maintenance Mode**.

## 11. Rollback

Revert the single production hunk in `_renderOptions` (restore `.toLowerCase()` without `.trim()`), rebuild, and republish from 1.25.0 sources. No state/schema changes; no dependent package version changes are required for rollback.

## 12. Sign-off checklist

- [x] Accepted fix applied verbatim; only production change.
- [x] Cross-browser fail-before / pass-after matrix complete.
- [x] Core unit, typecheck, build, search/keyboard e2e, packed consumer, exports verified.
- [x] Candidate archive packed, hashed, registry availability confirmed, dry-run publish OK.
- [ ] Technical Lead acceptance + H.2G.16 manifest decision.
- [ ] Merge + publish + tag + Maintenance Mode (performed by Lead; **not self-merged/published**).
