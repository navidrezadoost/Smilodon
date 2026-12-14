# SM-202-PERFORMANCE-01-A — Select Performance Baseline and Causal Attribution

**Workstream:** SM-202-PERFORMANCE-01-A (Phase A — benchmarking, instrumentation, profiling, analysis only)
**State:** Baseline and causal attribution established (no production change)
**Date:** 2026-12-14
**Packages under test:** `@smilodon/core@1.25.2`, `@smilodon/react@1.16.0`
**Upstream source measured:** `main` @ `42c09a3` (SM-201 R1 lineage; `operationId` marker present)
**Harness source:** `qualification/sm202-select-performance/` (this branch)

> **PRELIMINARY (Phase A).** Measurement boundaries in this Phase A report were
> corrected by the A-R1 revision; these numbers are preserved for the record but
> are **not** the authoritative baseline. See
> [`SM-202-A-R1-REVISION.md`](./SM-202-A-R1-REVISION.md). Where they disagree,
> A-R1 governs.

---

## 1. Scope and constraints

This report is **Phase A only**: it establishes a reproducible benchmark harness,
measures the current select rendering behaviour, and attributes the dominant
cost to specific source. It makes **no production change** — no optimization, no
viewport-window activation, no API/dependency/manifest change, no attempt to
close #202. Those are deferred pending a separate decision.

Everything here is measured. Where a metric could not be collected (WebKit host
libraries; capabilities on the earliest JSONs) it is stated explicitly rather
than fabricated.

---

## 2. Architecture under test (the mechanism)

`<enhanced-select>` renders options through `_renderOptions()`
(`packages/core/src/components/enhanced-select.ts`). There are **three** render
strategies, selected at runtime:

1. **Virtual window** — only when the guarded virtualizer is active
   (`this._guarded.hasVirtualizer`). The virtualizer is **disabled by default**;
   the public React `virtualized` prop maps to core `virtualize`, which selects
   the *chunked* path, **not** the windowed path (the prop docs state this).
2. **Incremental chunked** (the default for large flat lists) — active when
   `!hasVirtualizer && virtualize !== false && groupedItems.length === 0 &&
   filteredIndices.length > 300`. It realizes **every** option, 80 per frame
   (`chunkSize = 80`, one chunk per `requestAnimationFrame` via
   `_requestLifecycleFrame`).
3. **Legacy full synchronous** — the fallback when `filteredIndices.length ≤ 300`
   or `virtualize === false`. It realizes **every** option synchronously in a
   single `filteredIndices.forEach(...)`.

Every render begins with `this._optionsContainer.innerHTML = ''` (full teardown),
so each open rebuilds the list from scratch; nothing is retained between opens.

The React adapter (`packages/react/src/Select.tsx`) pushes `items` into core in a
post-commit `useEffect` (`setItems`), so React "mount" time is render + effect
flush + core ingest.

**Key structural finding, established before measurement:** the default path is
chunked realization of **all** rows across frames — there is no viewport window
in the default configuration. Every realized row is a `SelectOption` element
built by `OptionRealizer.renderSingle` → `new SelectOption(...)` →
`decorateBuiltInOption(...)` (per-option `setAttribute` calls, including
`createsStackingContext` decisions).

---

## 3. Method and sampling discipline

- **Targets:** `published` installs the exact published versions into an isolated
  consumer with its own `node_modules`; `upstream` builds the workspace packages,
  `npm pack`s them, and installs the tarballs. The *same* harness source is
  bundled (Vite) against whichever target is installed — only the package differs.
- **Isolation:** fresh browser **per scenario** (a leak/OOM in one size cannot
  contaminate the next). Incremental JSON persistence after every scenario.
- **Workload boundaries:**
  - `mount` = `setItems` (native) or render+effect+ingest to first ingest (React).
  - `coldOpen` = fresh mount per iteration, then `open()` → first row → quiescent settle.
  - `warmReopen` = mount+open once, then loop close/open (list reused).
  - `select` = pointer click → value converged AND exactly one `change` event.
  - `keyboard` = focus + ArrowDown×3 + Enter → converged.
  - `remove` = preselect multi, open, click one chip-remove → selection shrinks.
- **Iterations:** 100 cold/warm/select + 50 keyboard/remove at 1,000; scaled to
  n≥10 at 10,000 to avoid renderer OOM. Medians primary; p95 secondary.
- **Engines:** Chromium (headless shell 1217) primary; Firefox cross-check. All
  browser launches are proxy-free (`http_proxy` scrubbed, `no_proxy=*`) and use
  `127.0.0.1` (see §14).
- **Provenance:** recorded per run (embedded `provenance` block); upstream is
  distinguished from published by the `operationId` marker in `dist/index.js`.
- **Capabilities:** the runner records each engine's support for
  `longTask`/`eventTiming`/`layoutShift`. Chromium reports all three `true`
  (confirmed in the secondary and upstream evidence). The earliest evidence JSONs
  (published/firefox primary) were captured before the capability probe landed;
  those cells are covered by the later runs, so no metric depends on an
  unavailable API.

**Correctness gate:** every timed workload also asserts exactly-once change
semantics (`changeCount === 1`) and convergence. All reported cells below have
`invalid = 0` and `changeCount = 1` unless flagged.

---

## 4. Upstream vs published — does current source reproduce the behaviour?

**Yes, identically.** Measuring `upstream` (SM-201 R1 lineage, `operationId`
marker = true) against `published` on Chromium yields the same results within
run-to-run noise:

| scenario (coldOpen median, ms) | published 1.25.2 | upstream @42c09a3 | Δ |
|---|---|---|---|
| native-single-100   | 155.75  | 157.05  | +1.3 |
| native-single-1000  | 349.5   | 349.3   | −0.2 |
| native-single-10000 | 2397.3  | 2285.35 | −112 |
| native-multi-1000   | 349.6   | 349.7   | +0.1 |
| native-multi-10000  | 2263.05 | 2397.8  | +135 |
| react-single-1000   | 349.7   | 349.7   | 0.0 |
| react-single-10000  | 2338.65 | 2314.65 | −24 |
| react-multi-10000   | 2282.7  | 2337.9  | +55 |

The 10,000-row deltas (±112–135 ms) are the same magnitude as the
warm>cold anomaly (§9) and are **not** a source change — the CPU profile is
unchanged (`_render` 4.0% vs 4.3%), and all workloads remain `invalid = 0`.

**Attribution of the difference since 1.25.2:** since tag `v1.25.2`, exactly one
commit touched `packages/core/src` (`85cdc30`, SM-201 R1 operation-identity) and
two touched react (`85cdc30`, `bcc9a51`, controlled ownership). These add
provenance/identity plumbing and controlled-state handling; they do **not** touch
`_renderOptions`, `_renderSingleOption`, `OptionRealizer`, or `decorateBuiltInOption`.
The measured data confirms this: the render cost is identical. The limitation is
present in current source.

---

## 5. Scenario inventory (declared before execution)

Primary: `native-single-{100,1000,10000}`, `native-multi-{…}`,
`react-single-{…}` (uncontrolled), `react-multi-{…}` — 12 scenarios.
Secondary (`--secondary`): `native-single-{…}-legacyfull` (`virtualize:false`) and
`react-single-{…}-controlled` — 6 scenarios.

---

## 6. Published Chromium results (primary matrix)

All cells `invalid = 0`, `changeCount = 1`. Medians in ms.

| scenario | mount | coldOpen | warmReopen | select | keyboard | remove | rows@settle |
|---|---|---|---|---|---|---|---|
| native-single-100   | 2.6   | 155.75  | 155.9   | 4.75 | 46.7   | –     | 100   |
| native-single-1000  | 2.4   | 349.5   | 351.6   | 7.6  | 37.05  | –     | 1000  |
| native-single-10000 | 7.7   | 2397.3  | 2507.75 | 48.6 | 75.95  | –     | 10000 |
| native-multi-100    | 1.5   | 154.8   | –       | 4.0  | –      | 84.0  | 100   |
| native-multi-1000   | 1.7   | 349.6   | –       | 6.0  | –      | 228.6 | 1000  |
| native-multi-10000  | 7.05  | 2263.05 | –       | 36.7 | –      | 1367.4| 10000 |
| react-single-100    | 15.6  | 156.6   | 155.7   | 7.4  | 48.9   | –     | 100   |
| react-single-1000   | 13.65 | 349.7   | 351.7   | 9.5  | 38.9   | –     | 1000  |
| react-single-10000  | 12.75 | 2338.65 | 2468.25 | 46.35| 81.65  | –     | 10000 |
| react-multi-100     | 15.6  | 155.4   | –       | 4.5  | –      | 84.2  | 100   |
| react-multi-1000    | 14.2  | 349.8   | –       | 7.1  | –      | 228.5 | 1000  |
| react-multi-10000   | 13.8  | 2282.7  | –       | 36.45| –      | 1323.1| 10000 |

Evidence: `docs/releases/SM-202-EVIDENCE/published-chromium-primary.json`.

Notable observations:
- **mount is cheap** (2–16 ms): ingestion/registry is not the bottleneck — this is
  the chunked path realizing only a few chunks before the open.
- **coldOpen dominates** and scales with size: 156 ms @100 → 349 ms @1000 →
  ~2.4 s @10000. Roughly linear in realized-row count (1000→10000 is ~6.9×, not
  10×, because per-open fixed cost is amortized).
- React mount reports ~14 ms with `ingested = true`; React coldOpen matches native
  — the React layer adds mount overhead but **not** open cost (core dominates).
- **select ≈ 4–49 ms** (grows with size — the click resolves identities against
  the full registry); **keyboard ≈ 37–82 ms**; **remove ≈ 84 ms @100 → 1.37 s
  @10000** (chip removal triggers a full re-render of the realized list).

---

## 7. Cross-browser — Firefox

Firefox reproduces the same shape (all `invalid = 0`), confirming the limitation
is engine-independent:

| scenario | coldOpen | warmReopen | select | remove |
|---|---|---|---|---|
| native-single-100   | 162   | 161   | 11   | –    |
| native-single-1000  | 342   | 353   | 13   | –    |
| native-single-10000 | 2525.5| 2722.5| 82   | –    |
| native-multi-1000   | 343.5 | –     | 12   | 237  |
| native-multi-10000  | 2400  | –     | 65.5 | 2057 |
| react-single-1000   | 346   | 355   | 15   | –    |
| react-single-10000  | 2641  | 2829  | 72   | –    |
| react-multi-10000   | 2598.5| –     | 61   | 1883 |

Evidence: `docs/releases/SM-202-EVIDENCE/published-firefox-primary.json`.
Firefox coldOpen @1000 (342) matches Chromium (349.5); @10000 it is ~5% higher.
Firefox `remove` @10000 is higher (2057 vs 1367) but the same order.

---

## 8. WebKit — not runnable in this environment (honest limitation)

WebKit could **not** be launched on this host: Playwright's bundled WebKit
requires `libicu74`/`libxml2`/`libflite1`, but this Manjaro host ships
`libicuuc.so.78` and lacks `libflite1`. The runner records this via
`report.capabilities.webkit = { launchError: ... }` rather than emitting zeros.
This is an environmental limitation, analogous to the documented pre-existing
`build-and-test` e2e flake; it is not a defect in the harness or the product.
WebKit remains unmeasured in Phase A.

---

## 9. Causal attribution of the dominant cost

### 9.1 CPU profile (Chromium, native-single-1000, open window)

Source: `published-chromium-primary.json` → `cpuProfiles[0]` (functions from the
Vite bundle `index-*.js`; mapped by name to source concepts).

| self % | function | source |
|---|---|---|
| 4.3% | `_render` | enhanced-select / option-realizer (JS) |
| 1.2% | `appendChild` | native DOM (fragment insertion) |
| 1.1% | `setAttribute` | native DOM (per-option decoration) |
| 1.0% | `createsStackingContext` | decoration-path helper |
| 0.3% | `decorateBuiltInOption` | `dom-realizer.ts` |
| 0.2% | `_syncRenderedOptionAccessibility`, `_syncLegacyActiveAria`, `SelectOption` ctor | per-option bookkeeping |

74% idle / 12% program: within a single `open()` the main thread is idle *between
chunks* (each chunk waits a `requestAnimationFrame`). The wall-clock `coldOpen` of
349 ms is therefore dominated by **frame cadence** (1000/80 ≈ 13 chunks ⇒ ≥13
frames ≈ 216 ms at 60 Hz floor) plus the per-option DOM/decoration work above.
This is why the *perceived* first-paint can be sub-100 ms while the *settled*
open time is the full realization time.

### 9.2 Source-line attribution

- Full teardown each open: `enhanced-select.ts` `_renderOptions()` →
  `this._optionsContainer.innerHTML = ''`.
- Chunk gate: `shouldIncrementalRender = !hasVirtualizer && virtualize !== false
  && groupedItems.length === 0 && filteredIndices.length > 300`.
- Chunk size / cadence: `const chunkSize = 80;` and `_requestLifecycleFrame(renderChunk)`
  (`requestAnimationFrame`-backed) — one 80-row chunk per frame, repeated until
  `cursor >= filteredIndices.length`. **All** rows are realized.
- Legacy full synchronous fallback: `filteredIndices.forEach(...)` — all rows in
  one task.
- Per-option construction: `OptionRealizer.renderSingle` → `new SelectOption(...)`
  → `decorateBuiltInOption(...)` (per-option `setAttribute`, stacking-context
  decision, accessibility sync).

### 9.3 Path comparison — the cost is *moved*, not *removed*

The secondary `virtualize:false` (legacy full-sync) scenarios isolate the paths:

| size | chunked mount | chunked coldOpen | legacyfull mount | legacyfull coldOpen |
|---|---|---|---|---|
| 100   | 2.6  | 155.75 | 2.65   | 156.55 |
| 1000  | 2.4  | 349.5  | 22.65  | 200.2  |
| 10000 | 7.7  | 2397.3 | 233.3  | 723.35 |

The legacy path pays the realization cost in **mount** (`setItems` synchronously
realizes all rows: 233 ms @10000), leaving `coldOpen` fast (rows already exist).
The chunked default pays it in **coldOpen**, across frames. **Neither windows.**
The default merely defers full realization to open time; the total work is the
same and scales with dataset size.

### 9.4 The warm-reopen anomaly (warm ≥ cold)

Warm reopen is **not** faster than cold (e.g. 10k: warm 2507.75 > cold 2397.3;
Firefox 10k: warm 2722.5 > cold 2525.5). This is expected given §9.1: every
reopen re-runs `innerHTML = ''` and re-realizes all rows, so there is no
"warmed" retained DOM. The marginal slowdown is consistent with increased GC
pressure / larger heap from prior cycles. This is a direct consequence of
non-retained, full realization and rules out any cache-like fast path.

### 9.5 DOM lifecycle — nothing is ever released

`domLifecycle` (rows present before open / at first presentation / after settle /
after close / after reopen), published Chromium:

| scenario | before | first | settle | close | reopen |
|---|---|---|---|---|---|
| native-single-1000  | 240 | 1000  | 1000  | 1000  | 1000  |
| native-single-10000 | 240 | 10000 | 10000 | 10000 | 10000 |
| native-multi-10000  | 240 | 10000 | 10000 | 10000 | 10000 |
| react-single-10000  | 80  | 10000 | 10000 | 10000 | 10000 |

At 10,000 options, **all 10,000 rows exist** at first presentation and remain
through settle, close, and reopen. The `before = 240` is three pre-realized
chunks (240 = 3×80) flushed by `setItems`' initial frames; `react before = 80` is
the first lazy chunk after the effect-driven ingest. There is no release on close
and no windowing.

---

## 10. Scaling summary (§6–§9 consolidated)

- coldOpen scales ~linearly with dataset size on both engines.
- select and keyboard grow with size (identity resolution over the registry).
- remove grows steeply (full re-render of the realized list).
- No path (chunked default, legacy full, React) windows to the viewport; the
  virtualizer that would is off by default and not reachable via the public
  `virtualized` prop.

---

## 11. Contract checks

The harness asserts, per workload, the functional contract that performance work
must not regress:

- **Exactly-once change:** every select/keyboard/remove sample emits exactly one
  `change` (`changeCount = [1]` observed across all reported cells).
- **Convergence:** `getSelectedValues()` reflects the action (`allConverged`),
  and remove shrinks selection by exactly one (e.g. 10000: `[5000,6666,8333]`
  after removing the 4th of 4 preselected — note 833 is disabled in the fixture,
  so multi preselect yields 4).
- **Identity stability:** selections are arrays of stable values.
- **Native host + shadow root:** the element is `<enhanced-select>` with a shadow
  root in both native and React surfaces.
- **Ingest:** React mount reports `ingested = true` (loadedItems/rows present).

Contract probe wiring is present in both harness surfaces (`verifyContracts`);
this is asserted by the workload invariants above on every timed sample.

---

## 12. Proposed performance budgets (UNCERTIFIED)

These are **proposals for a later phase**, not certified thresholds, and are
explicitly **not** enforced in Phase A. They are anchored to the measured
baseline so a future optimization has a target:

| metric (1,000 options, Chromium) | measured baseline | proposed budget (proposal) |
|---|---|---|
| coldOpen settled | ~350 ms | not to exceed baseline until windowing lands |
| select | ~8–10 ms | keep ≤ 16 ms (1 frame) |
| keyboard | ~37–45 ms | keep ≤ 50 ms |
| React mount | ~14 ms | keep ≤ 20 ms |

At 10,000 options, a windowed implementation is the only credible route to a
stable sub-second open; the baseline of ~2.4 s is recorded as the "before"
reference. **UNCERTIFIED.**

---

## 13. Secondary scenarios

Source: `docs/releases/SM-202-EVIDENCE/published-chromium-secondary.json`
(18 scenarios: 12 primary + 6 secondary; all `invalid = 0`, no errors).

- **Legacy full-sync (`virtualize:false`)** — isolates the paths (§9.3):

  | size | mount | coldOpen | select |
  |---|---|---|---|
  | 100   | 2.65   | 156.55 | 4.8   |
  | 1000  | 22.65  | 200.2  | 34.9  |
  | 10000 | 233.3  | 723.35 | 414.1 |

  The legacy path realizes all rows synchronously in `setItems` (mount grows
  with size: 233 ms @10k), so coldOpen is fast (rows pre-exist). But because
  every selection re-renders the **entire** list synchronously, `select` is
  414 ms @10k versus 48.6 ms on the chunked default — the chunked path's only
  real advantage is spreading that same work across frames.

- **React controlled** — `react-single-{…}-controlled`:

  | size | mount | coldOpen | select |
  |---|---|---|---|
  | 100   | 15.5  | 156.6   | 6.5   |
  | 1000  | 12.1  | 349.6   | 11.2  |
  | 10000 | 13.0  | 2313.4  | 60.7  |

  Controlled matches uncontrolled coldOpen (2313 vs 2338 @10k) within noise: the
  controlled re-render adds per-selection React commit cost (select 60.7 vs 46.35
  @10k) but does **not** change the core open cost, which remains the dominant,
  dataset-linear term.

---

## 14. Reproducibility / harness notes

- Run: `node qualification/sm202-select-performance/run-benchmark.mjs --target
  {published|upstream} --browsers {chromium|firefox|webkit} [--secondary]`.
- Proxy-free launch and `127.0.0.1` binding were required for Firefox/WebKit to
  reach the local server on hosts that export `http_proxy` (else
  `NS_ERROR_NET_ERROR_RESPONSE`).
- Evidence JSONs (gitignored `results/*.json`) are snapshotted under
  `docs/releases/SM-202-EVIDENCE/`.
- `SM202_ONLY=<substr>` filters scenarios for smoke validation (not for report
  numbers).

---

## 15. Verdict

**SM-202-A — PERFORMANCE BASELINE AND CAUSAL ATTRIBUTION ESTABLISHED.**

The default select rendering path realizes **every** option (chunked 80/frame,
or full-sync), never windows to the viewport, and retains all rows across
close/reopen. This is the dominant, dataset-size-linear cost; it is reproduced on
published 1.25.2 and current upstream, on Chromium and Firefox, and is attributed
to `_renderOptions` full teardown + all-row realization via `OptionRealizer` /
`decorateBuiltInOption`, with `coldOpen` gated by frame cadence. No production
change was made. WebKit is unmeasured (host libraries); capabilities were not
present on the earliest evidence JSONs. Optimization and any #202 closure remain
out of scope for Phase A.

---

## 16. Evidence index

- `docs/releases/SM-202-EVIDENCE/published-chromium-primary.json`
- `docs/releases/SM-202-EVIDENCE/published-firefox-primary.json`
- `docs/releases/SM-202-EVIDENCE/published-chromium-secondary.json`
- `docs/releases/SM-202-EVIDENCE/upstream-chromium-primary.json`
- Harness: `qualification/sm202-select-performance/` (`harness/`, `scenarios/`,
  `fixtures/`, `run-benchmark.mjs`).
