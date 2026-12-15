# SM-202-B2-001 — Post-B1 Residual Rendering Cost Attribution and Optimization Selection

**Workstream:** SM-202-B2-001 (investigation only — no production change)
**Base:** `main` @ `c5e8d0ed020119906fae7f470f326e395d9893e5` (tree `60ea8207d5d904a5d4cec2b58cdcc106acb5622b`)
**Worktree branch:** `sm202-b2-001-investigation`
**Packages measured:** `@smilodon/core@1.25.2`, `@smilodon/react@1.16.0` (packed from the base tree)
**Date:** 2026-12-15

> **ALL B2 NUMBERS ARE DIAGNOSTIC.** They come from a bounded diagnostic runner
> (`qualification/sm202-select-performance/diagnostics-b2/`), not from the
> SM-202 qualification harness and not from a certified qualification run. They
> are adequate for *attribution* and *candidate selection*; they are **not** a
> qualification baseline, they do not replace `docs/releases/SM-202-EVIDENCE/*`,
> and they must not be quoted as qualified performance results.

**Verdict:** `SM-202-B2-001 — RESIDUAL COST ATTRIBUTED; IMPLEMENTATION CANDIDATE SELECTED`

---

## 1. Scope and non-goals

In scope: measure the post-B1 residual rendering cost of `<enhanced-select>`
(whose warm-reopen reuse branch landed in PR #226 / H2G.16 in PR #227),
attribute the residual to source, rank at most three optimization candidates,
and select exactly one. Nothing is implemented, merged, released, or closed.

Out of scope and not done: production code changes, manifest/H2G.16 changes,
closing Issue #202, self-merge, npm release, qualification-harness runs.

---

## 2. Benchmark configuration and reproduction

### 2.1 Cells and workloads (fixed before execution)

| cell | target | mount | Chromium | Firefox |
|---|---|---|---|---|
| `native-single-1000` | `<enhanced-select>` | size 1000, single, `virtualize: true`, not searchable | 5 warmup + 30 measured | 5 warmup + 30 measured |
| `native-single-10000` | `<enhanced-select>` | size 10000, single, `virtualize: true`, not searchable | 2 warmup + 10 measured | not run |
| `react-single-1000` | `@smilodon/react` `Select` | size 1000, single, `virtualized: true`, uncontrolled | 5 warmup + 30 measured | 5 warmup + 30 measured |

Workloads: `coldOpen` (fresh mount, then open) and `warmReopen` (mount once,
open+close, then measure `close()` → `open()`).

Browsers: Chromium `147.0.7727.15`, Firefox `148.0.2` (Playwright 1.59.1,
`launchCleanFrom` from `qualification/sm202-select-performance/runner/browsers.mjs`).

### 2.2 Commands

```
cd qualification/sm202-select-performance/diagnostics-b2
node run-b2.mjs --stage prep
node run-b2.mjs --stage run --browser chromium
node run-b2.mjs --stage run --browser firefox
node run-controls.mjs                       # selection-state control, chromium
node profile-b2.mjs --browser chromium --cells native-single-1000,native-single-10000 --samples 3
node analyze-b2.mjs                         # summary via fixtures/stats.mjs
```

`run-b2.mjs` reuses the upstream built harness (`qualification/sm202-select-performance/harness`)
bundled with Vite against the packed workspace packages in `.sm202-consumer-b2/`
(gitignored build output). The probe (`probe.mjs`) wraps the real prototype
methods and times `count` / inclusive / self (`performance.now()` around the
original); it does not replace behaviour. Every raw row records
`{cell, browser, version, workload, warmup, elapsedMs, rows, expected, probe}`.

### 2.3 Raw evidence (DIAGNOSTIC; untracked in this worktree)

| file | bytes | sha256 |
|---|---:|---|
| `raw/chromium-2026-12-15T11-11-03-317Z.jsonl` (native-1000 cold/warm) | 105063 | `2c6063a4f85c8984d19bf79ff6e90c150392a395394569d58978c2d427b00348` |
| `raw/chromium-2026-12-15T11-11-21-200Z.jsonl` (native-10000 + react-1000) | 141634 | `07cb5915384e356553738140c39054169b1d363c7586b4b05b53a74aed1f65a6` |
| `raw/firefox-2026-12-15T11-12-21-410Z.jsonl` (native-1000 + react-1000) | 204453 | `843ad5d3a19b91f9b3bdafc4da3834c0d7e13d1cf13e2f05878f9293ac0c17b7` |
| `raw-controls/controls-chromium-2026-12-15T11-14-31-195Z.json` | 1596 | `4cf7a0cdfb6574ef6f40b30e0800f41fc8ee3151e48e3c3e75b85999dbfde423` |
| `raw-profiles/profiles-chromium-2026-12-15T11-25-11-683Z.json` | 7233 | `4339fa6c77ab981f43d05d3d46c5c9a3a8ab48303a4a8ccab766520ac79aefcf` |
| `raw-profiles/profiles-chromium-2026-12-15T11-26-04-317Z.json` | 15616 | `1c9d09415ba52335d2a516e00f83f661aae515c93f4a45f5e1f50fdda6c0348a` |

Each `*.meta.json` records `sourceCommitSha`, `sourceTreeSha`, `diagnostic: true`.
All 304 raw rows have `rows === expected` (1000/1000 or 10000/10000); 44 are
warmup rows and are excluded from statistics. Stats use the SAME
`fixtures/stats.mjs` code (R-type-7 linear interpolation, `median`/`p95`).

---

## 3. Measured residual (DIAGNOSTIC)

Mean-of-samples probe timings are additive only for non-nested phases; medians
are the headline (n = measured samples).

| cell | browser | workload | n | median | p95 | rows |
|---|---|---|---:|---:|---:|---|
| native-single-1000 | chromium | coldOpen | 30 | 188.2 ms | 195.84 | 1000/1000 |
| native-single-1000 | chromium | warmReopen | 30 | 9.7 ms | 11.04 | 1000/1000 |
| native-single-10000 | chromium | coldOpen | 10 | 2237.05 ms | 2277.41 | 10000/10000 |
| native-single-10000 | chromium | warmReopen | 10 | 121.7 ms | 149.63 | 10000/10000 |
| react-single-1000 | chromium | coldOpen | 30 | 352.4 ms | 353.25 | 1000/1000 |
| react-single-1000 | chromium | warmReopen | 30 | 164.6 ms | 167.71 | 1000/1000 |
| native-single-1000 | firefox | coldOpen | 30 | 196 ms | 236.05 | 1000/1000 |
| native-single-1000 | firefox | warmReopen | 30 | 14 ms | 18 | 1000/1000 |
| react-single-1000 | firefox | coldOpen | 30 | 352 ms | 393.9 | 1000/1000 |
| react-single-1000 | firefox | warmReopen | 30 | 167 ms | 170 | 1000/1000 |

Reuse-branch hit rate: `renderCalls` reused 30/30 (native/react 1000) and 10/10
(native 10000) on `warmReopen`; rebuild 30/30 and 10/10 on `coldOpen`. So B1
reuse works and the remaining warm-reopen cost is *inside the reuse branch plus
the open path*, not a missed reuse.

### 3.1 Per-method probe (Chromium, mean count / inclusive / self per sample)

`native-single-1000 coldOpen`: `_renderSingleOption` 1000×, 19.88 ms incl;
`_syncRenderedOptionAccessibility` 13×, 5.97 ms; `_renderOptions` 1×, 2.43;
`_handleOpen` 2×, 5.71; `_appendMountedVirtualizationTargets` 26×, 1.44.

`native-single-1000 warmReopen`: `_renderSingleOption` 0; `_renderOptions` 1×,
1.65 (self 0.13); `_syncRenderedOptionAccessibility` 1×, 0.57; `_refreshVirtualizationScope`
0.35; `_refreshMountedVirtualizationScope` 0.24; `_handleOpen` 1×, 9.77 (self 8.09).

`native-single-10000 coldOpen`: `_renderSingleOption` 10000×, 194.17 ms;
`_syncRenderedOptionAccessibility` **125×, 493.82 ms incl (self 493.82)**;
`_appendMountedVirtualizationTargets` 250×, 50.03 (self 25.07);
`_syncLegacyActiveAria` 128×, 2.31; `_createLegacyRenderPlan` 1.29;
`_registerShadowItems` 0.56; `_computeRealizedOptionStateKey` 1.01;
`_renderOptions` 1×, 4.44; `_handleOpen` 2×, 8.31. Elapsed ≈ 134 frames @60 Hz
(125 chunk frames × 16.67 ms ≈ 2083 ms scheduling floor; measured mean 2226 ms).

`native-single-10000 warmReopen`: `_renderOptions` 1×, 22.93; `_handleOpen` 1×,
**123.87 (self 100.85)**; `_syncRenderedOptionAccessibility` 1×, 7.79;
`_refreshMountedVirtualizationScope` 4.42; `_refreshVirtualizationScope` 6.76;
`_computeRealizedOptionStateKey` 1.10; `_refreshMountedVirtualizationScope`/`_deriveVirtualizationScope`
copy O(N) arrays.

`react-single-1000 coldOpen`: same core profile as native-1000 (`_renderSingleOption`
1000×, 18.63 ms; `_syncRenderedOptionAccessibility` 13×, 5.32; elapsed 352.4 ms).

`react-single-1000 warmReopen`: core work is **the same as native** (`_handleOpen`
10.70 ms, `_renderOptions` 1.79, `_syncRenderedOptionAccessibility` 0.67), yet
elapsed is **164.6 ms vs native 9.7 ms**. This residual is NOT in the component
(the probe shows ~12 ms of core work). It is in the harness's `open()` boundary
wrapper (`react-app.js` uses `observeOpen`, whose `domQuiescence` boundary adds
a `quietMs = 150` wait that restarts on any mutation; `native` harness `open()`
is `el.open()` + rAF-count only). Measured separately: react `expectedRealizationCompletion`
≈ 20 ms, `domQuiescence` ≈ 171 ms, and a direct MutationObserver on the options
container shows the same 2059 attribute mutations, all within 14–16 ms, for
both native and react. **The React warm-reopen number is a harness-boundary
artifact of the diagnostic, not a product residual.** It is reported here so it
is not mistaken for an adapter cost.

Firefox probe agrees in shape: native-1000 cold `_renderSingleOption` 1000×,
44.87 ms, `_syncRenderedOptionAccessibility` 13×, 10.27 ms; warm `_renderOptions`
13.17 ms; react warm `_renderOptions` 11.50 ms and elapsed 167 ms (same
`observeOpen` 150 ms quiet-window artifact).

### 3.2 Selection-path control (Chromium, native-single-1000)

From `raw-controls/…json`: real pointer click on option index 1 (target
identity 1, option 0 disabled) after cold open: `convergenceMs` 23 ms,
`quiesce.settleMs` 271.9 ms, gate `valid: true` (`changeCount: 1`,
`selectedValues: [1]`), `rowCountAfterSelect` 1000. `selectRenderCalls`:
**one rebuild** `{reused:false, beforeCount:1000, afterCount:80, keyAfter:false}`
— `_renderSingleOption` 1000×, 21.1 ms; `_syncRenderedOptionAccessibility` 13×,
6.4 ms; `_selectOption` 7.9 ms. Warm reopen after selection: `reopenMs` 16.5 ms,
`reopenRenderCalls` `{reused:true, beforeCount:1000, afterCount:1000, keyAfter:true}`,
no per-row realization. I.e. a single selection invalidates the whole realized
list and re-runs the 13-chunk rebuild; it must rebuild all 1000 rows because the
selection fingerprint includes `selected:` and the realized DOM is not
incrementally patchable.

---

## 4. Source-level attribution (Step D)

### 4.1 10 000-row cold open — the chunked path calls the full-set accessibility sync per chunk

`enhanced-select.ts:5888 _renderOptions()` selects the chunked path when
`!hasVirtualizer && virtualize !== false && groupedItems.length === 0 &&
filteredIndices.length > 300` (`:6120`). It sets `chunkSize = 80` and schedules
`renderChunk()` via `_requestLifecycleFrame`. Each chunk does:

1. `_renderSingleOption` ×80 into a fragment (`option-realizer.ts:81` →
   `select-option.ts:339 _render`) — 10000 calls, 194 ms incl;
2. append the fragment, `_appendMountedVirtualizationTargets(renderedTargets)`
   (`:5494`) — `_getMountedVirtualizationKeys` filters/copies the children,
   then spreads `[...new Set([...mounted, ...new])]` → O(mounted) per chunk;
3. **`_syncRenderedOptionAccessibility()`** (`:2738`);
4. `_syncLegacyActiveAria()` → `_syncComboboxAccessibility`.

The decisive cost is (3). `_syncRenderedOptionAccessibility` does:

- `this._optionsContainer.querySelectorAll('[data-index]')` — scans **all**
  mounted rows (80, 160, …, 10000) and builds a Map keyed by `data-index`;
- `computeAccessibilityEffects(deriveAccessibilityState(state), { optionKeys:
  [...optionTargets.keys()] })` (`engine/accessibility.ts:205`), which maps
  **every** key to a `SYNC_OPTION_ARIA` effect (`computeOptionAccessibility`,
  `:188`);
- `applyAccessibilityEffects(effects, { getOptionByKey })`
  (`platform/web/accessibility-effects.ts:79 applyOption`): for every key
  `setAttribute('role','option')`, `setBooleanAttribute('aria-selected', …)`,
  `aria-disabled` set/remove.

Called once per chunk over a growing list, this is **O(N²/chunk) queries and
O(N²/chunk) attribute writes**: 125 invocations × (growing N). Probe: **125
calls, 493.82 ms inclusive (self 493.82) — the single largest instrumented
cost**, 22 % of the 2237 ms median elapsed (the rest is mostly the 125-frame
rAF pacing floor: 2083 ms). CDP CPU profile (`native-single-10000 coldOpen`,
3 samples, source-mapped via `sourcemap-resolve.mjs`) confirms the same lines:
`enhanced-select.ts:2742 querySelectorAll` 92.79 ms self, `:2738
_syncRenderedOptionAccessibility` 78.77, `accessibility.ts:218 optionKeys.map`
25.74, `accessibility-effects.ts:79 applyOption` 19.50, plus native
`setAttribute` 180.78, `getAttribute` 81.57, `querySelectorAll` 48.67;
`select-option.ts:339 _render` 132.06; `:5494 _appendMountedVirtualizationTargets`
18.66; `(program)` 1029.55.

Chunk-path invocation counts have an instrumentation shape worth noting:
`_handleOpen` counts 2 while `_renderOptions` counts 1 — i.e. one `_handleOpen`
call returns at the `if (this._state.isOpen) return;` guard (`:2784`) because the
element is already open (a second open request during the measured window),
and only one performs the render. `_syncRenderedOptionAccessibility` counts 125
per cold open — one per 80-row chunk (10000/80 = 125), with the chunked path
returning at `:6205` after the last chunk without a second full-list sync; the
1000-row cell counts 13 (1000/80 = 13). So the per-chunk relation is exact:
one full-set sync per realized chunk.

The same function is also called once at the end of the non-chunked path
(`:6246`) and once on the B1 reuse branch (`:5953`), where N ≤1000 it costs
~0.6–1.2 ms — i.e. the cost is purely a function of N × number of calls.

### 4.2 10 000-row warm reopen — stacking-context lift on an open after a 10k DOM exists

`_handleOpen` (`:2779`) sets `data-open` and calls `_liftStackingAncestors()`
(`:2808`) → `PopupGeometryCoordinator.liftStackingAncestors()`
(`popup-geometry.ts:157`), which walks `host.parentElement` (usually 1 ancestor)
and calls `getComputedStyle(ancestor)` then `createsStackingContext(style)`
(`:49`) — a pure JS predicate reading the computed style. On a warm reopen with
10 000 realized rows the probe shows `_handleOpen` inclusive **123.87 ms (self
100.85)**; CPU profile attributes **110–142 ms self to `popup-geometry.ts:49
createsStackingContext`** in the warm-reopen samples (`native-single-10000
warmReopen`: `createsStackingContext` 110.31 ms self; 2-sample file: 142.47).
A controlled ablation (normal open vs. `liftStackingAncestors` patched to a
no-op; 7 repeats each, same page warm) gave normal opens 160–229 ms vs
no-op 154–160 ms, i.e. the lift is only ~15–60 ms of the 160 ms wall; the
dominant part of the profile sample is therefore **forced style/layout
recalculation** (the first `getComputedStyle` read after `data-open` and the
10k-row tree mutations) attributed by V8 to the `createsStackingContext` line,
not the JS predicate itself.

Either way, this is a **style-recalculation cost** of the 10k-node shadow tree,
triggered by the open-path presentation mutations (`data-open`, lift
`position`/`zIndex`) — the same cost appears in `_handleClose` (measured
~107 ms during an open/close pair, of which `_captureOptionsViewportAnchor`
16.3 ms). It is not a candidate we can fix cheaply in JS without changing
presentation behaviour, and it is not what B2 selects.

Remaining warm-reopen costs at 10k are the O(N) scope copies in the reuse
branch: `_refreshVirtualizationScope` 6.76 ms (`_deriveVirtualizationScope`
`:5455`: `dataKeys` map over all records, `Array.from(registeredKeys)`,
`_getMountedVirtualizationKeys(children)` over 10k children,
`new Set(selectedKeys)`), `_refreshMountedVirtualizationScope` 4.42 ms (`:5484`,
another full children walk), `_syncRenderedOptionAccessibility` 7.79 ms
(once: `querySelectorAll` over 10k + 10k `applyOption` writes),
`_computeRealizedOptionStateKey` 1.10 ms (per-index key string).

### 4.3 1 000-row cold open — per-option realization dominates the JS

At 1000 rows, same chunked path (13 chunks of 80): `_renderSingleOption` 1000×
19.88 ms incl; `_syncRenderedOptionAccessibility` 13× 5.97 ms;
`_appendMountedVirtualizationTargets` 26× 1.44; the rest ≈ 2 ms. Elapsed median
188 ms ≈ 11 frames (13 chunks × 16.67 ms = 217 ms scheduling floor; the measured
frame-time floor dominates). CPU profile (3 samples): `(idle)` 212.8,
`(program)` 53.98, `select-option.ts:339 _render` 14.63,
`popup-geometry.ts:49 createsStackingContext` 3.94, `appendChild` 3.77,
`setAttribute` 3.05, `dom-realizer.ts:91 decorateBuiltInOption` 1.87.
So at 1000 the interactive JS is already small; the remaining cost is the
13-frame chunked realization itself. **No candidate should aim to re-window
this** — B1's reuse already removes the per-row cost on reopen (9.7 ms warm).

### 4.4 Selection path

`_selectOption` (`:3680`): single-select dispatches `SELECT_KEY_REQUEST`, then
**unconditionally `this._renderOptions()`** ("Re-render to update all option
styles") and closes if `closeOnSelect`. In `_renderOptions` the reuse key is
computed from `_computeRealizedOptionStateKey` (`:5842`), which includes
`selected:${sorted selectedIndices}` and `active:${activeIndex}`; the new
selection changes the key, so the reuse branch is skipped and the full
`innerHTML = ''` rebuild runs — all 1000 rows re-realized (observed
`beforeCount:1000 → afterCount:80`, `_renderSingleOption` 1000×, 21.1 ms).
The source comment itself states the reason: the render exists to "update all
option styles". A selection therefore re-realizes every row even though only
two rows changed selected state and one changed active state.

---

## 5. Semantic-safety evaluation (Step E)

Constraints any candidate must respect (from the engine contract and existing tests):

- `ITEMS_REGISTERED` (`engine/select-machine.ts:79`) is a *replace* registration:
  `registeredKeys = new Set(event.keys)` and `selectedKeys` is re-derived with a
  `replace` request over the new registered set; keys absent from the visible
  set are dropped from selection. So `_registerShadowItems` must still be given
  the exact filtered set, in order, on every render — it cannot be skipped or
  cached across a query/filter/order change.
- The accessibility attributes are the product contract: `role="option"`,
  `aria-selected`, `aria-disabled` on every mounted row; `aria-activedescendant`
  on the combobox pointing at the active row; `aria-expanded`, `aria-busy`,
  `aria-multiselectable` on listbox. Any "skip the sync" change must preserve
  the final state exactly, for every row, on every render path (cold, chunked,
  reuse, grouped, searching, guarded-virtualized, busy/load-more).
- Disabled policy, selected-first ordering, and filtered selection projection
  are engine-state inputs; candidates must not recompute them differently.
- Batched reads/writes must not change observable DOM state ordering for tests
  that observe mid-chunk state (existing tests may assert after open completes;
  chunked realization is deliberately progressive).

| candidate | semantic risk | assessment |
|---|---|---|
| 1. Per-chunk full-set accessibility sync → incremental / end-of-render | **Low.** Only the *timing* of attribute writes changes; if the sync is applied to the newly mounted chunk rows only, and one final full sync runs at completion, the post-open accessible state is byte-identical. Mid-chunk observation (a test asserting aria on row 0 while chunk 2 is pending) would still hold if the chunk's new rows are synced and previously synced rows are not re-touched. Requires keeping `aria-activedescendant`/combobox synced via the existing `_syncLegacyActiveAria`. | Candidate 1 |
| 2. Warm-reopen O(N) scope copies (`_deriveVirtualizationScope` / `_refreshMountedVirtualizationScope` / `_appendMountedVirtualizationTargets`) | **Low-medium.** `_virtualizationScope` is engine-owned bookkeeping (data/filtered/registered/window/mounted/selected/active keys). Reducing copies requires that no consumer reads scope mid-render and that `registeredKeys`/`selectedKeys` snapshots remain correct after `_registerShadowItems`. It buys ~11 ms of 121 ms at 10000 (9 %). | Candidate 2 |
| 3. Selection-path incremental patch instead of full rebuild | **High.** Requires updating option styles/classes for the previously and newly selected rows without re-realizing; the DOM realization includes custom element internals (`select-option` shadow style), `aria-selected`, disabled, selected-first reordering (order change ⇒ full rebuild is required), and the realized state key. A targeted patch needs engine-sanctioned "selected set unchanged except …" proof, and must fall back to full rebuild on any ordering/grouping/filter change. Measurable win at 1000: ~21 ms of the ~272 ms settle (a selection's visible badge already converges at 23 ms; completion after 272 ms is the rebuild tail). | Candidate 3 |

Rejected on safety/size: removing the `_selectOption` re-render entirely (breaks
selected styling), skipping `_registerShadowItems` on reuse (would violate the
`replace` selection-projection semantics on a filtered set), caching
`_computeRealizedOptionStateKey` components (no measured cost to remove; 1 ms),
and attempting to remove the `createsStackingContext`/style-recalc cost (it is a
browser layout cost of a presentation mutation, not a JS predicate, and removing
the lift changes popup stacking behaviour).

---

## 6. Candidate selection (Step F)

| # | candidate | exact location | measured bottleneck | affected workload | complexity | success metric |
|---|---|---|---|---|---|---|
| 1 | Eliminate the redundant per-chunk full-set accessibility sync: sync only the newly mounted rows inside `renderChunk` (or defer to one sync at completion), keeping the final ARIA state identical | `enhanced-select.ts:6166` (`renderChunk`: `_syncRenderedOptionAccessibility()` per chunk), `:2738`, `accessibility-effects.ts:79` | 125 calls × growing N = **493.82 ms** probe inclusive; profile 78.77 ms self + 92.79 ms `querySelectorAll` + 25.74 ms `optionKeys.map` + 19.50 ms `applyOption` + 180.78 ms native `setAttribute` + 81.57 ms `getAttribute` + 48.67 ms querySelectorAll | `native-single-10000` cold open (22 % of median elapsed), also 1000 cold (~6 ms) | Medium-low: change the loop body to pass the chunk's keys/rows; keep the final end-of-render full sync | 10 000-row cold open: `_syncRenderedOptionAccessibility` total ≤ ~10 ms (one end sync), no regression in 1000 cold/warm, ARIA post-state identical across all paths |
| 2 | Reduce warm-reopen O(N) scope recomputation in the reuse branch | `enhanced-select.ts:5934-5965` reuse branch; `:5455 _deriveVirtualizationScope`, `:5484 _refreshMountedVirtualizationScope`, `:5693 _refreshVirtualizationScope` | ~11 ms of the 121.7 ms warm reopen at 10000 (`_refreshVirtualizationScope` 6.76 + `_refreshMountedVirtualizationScope` 4.42); ~0.6 ms at 1000 | `native-single-10000 warmReopen` (9 %) | Medium: scope is engine bookkeeping read by virtualization consumers; needs audit that no consumer reads mid-render | 10 000-row warm reopen: reuse branch ≤ ~108 ms, no scope-semantic change |
| 3 | Incremental selection update instead of full rebuild | `enhanced-select.ts:3680 _selectOption` → `:3723`/`:3745`/`:3751` `_renderOptions()` | 1000 `_renderSingleOption` calls, 21.1 ms + 13-chunk pacing (~272 ms settle tail) per selection at 1000 rows | `_selectOption` path, single and multi | High: selected-first reorder, custom renderer/custom element internals, aria, disabled, ordering changes | selection completion without full realization; identical final DOM |

**Selected: Candidate 1** — eliminate the redundant per-chunk full-set
accessibility sync. It is the largest measured residual (493.82 ms inclusive
in the 10 000-row cold open; 22 % of median elapsed), is concentrated in one
function with an O(N²/chunk) shape that scales badly exactly where SM-202 is
about large lists, and has the lowest semantic risk: the final accessibility
state is unchanged, only the amount of redundant re-querying/re-writing in the
middle of realization goes away. Candidate 2 is a smaller (≈9 %) warm-reopen
win and requires an audit of engine-owned scope snapshots; Candidate 3 is
semantically the most invasive (selected-first ordering and custom element
realization) and its visible benefit at 1000 rows is a tail, not the
interactive boundary (selection badge converges at 23 ms).

This selection is a recommendation for a **future** implementation task; no
code was changed here.

---

## 7. Limitations and uncertainty (Step G)

1. **Diagnostic, not qualification.** All numbers above are from the bounded
   `diagnostics-b2` runner with a probe wrapper; they are not a substitute for
   `qualification/sm202-select-performance/run-benchmark.mjs` and must not be
   reported as qualified.
2. **Sample sizes.** CPU profiles are 2–3 samples per cell (attribution, not
   timing statistics); probe means are over the measured samples listed in §3.
   Firefox has only probe timings (no CPU profiles; CDP profiling is
   Chromium-only).
3. **10 000-row cold-open elapsed is dominated by chunk pacing** (125 rAF frames
   ≈ 2083 ms floor of the 2237 ms median). The JS cost the candidate removes is
   493.82 ms *inside* those frames, i.e. the candidate reduces frame work and may
   shorten frames that are currently long, not the 125-frame count itself. The
   success metric is stated against the sync phase, not against the wall time
   alone.
4. **The 10 000-row warm-reopen lift cost** is attributed by the profile to the
   `createsStackingContext` line, but ablation showed the JS predicate is small
   and the cost behaves like forced style recalculation of the 10k-node tree on
   presentation mutations. It is reported as a browser-layout cost, not as an
   optimization candidate.
5. **React warm-reopen residual (164.6 ms vs native 9.7 ms)** is a harness
   `observeOpen` `domQuiescence` quiet-window artifact of the diagnostic
   (`quietMs = 150` restarted by attribute mutations), not an adapter cost: the
   component probe on both targets is ~12 ms of core work and the
   MutationObserver shows the same 2059 mutations within 14–16 ms. The React
   `coldOpen` (352 ms) is the same chunked-path profile as native plus the
   adapter's post-commit `useEffect` item ingest.
6. **Single browser for 10 000 rows.** 10 000-row cell ran on Chromium only;
   the chunked path is shared, so the source attribution transfers, but no
   Firefox 10 000-row number is claimed.

---

## 8. Artifacts

- Tooling retained in `qualification/sm202-select-performance/diagnostics-b2/`:
  `run-b2.mjs`, `probe.mjs`, `analyze-b2.mjs`, `run-controls.mjs`,
  `profile-b2.mjs`, `sourcemap-resolve.mjs`.
- Raw evidence retained under `raw/`, `raw-controls/`, `raw-profiles/`
  (hashes in §2.3; `*.meta.json` carry repo-relative paths only). Scratch
  exploration scripts were removed.
- No production file modified. The only build output, `.sm202-consumer-b2/`,
  is gitignored and is not committed.
