# ADR-010 — Fenwick / Viewport Height Geometry

**Status:** PROPOSED (P01) · **Program:** SMILODON-V2 · **Phase:** P01 Workstream 4
**Gate:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTANCE` · **Baseline:** Core 1.24.1 @ `9c43739`
**Supersedes the deferred decision** recorded in P00 (`VIRTUALIZATION-BASELINE.md` §4).

## Context

The viewport needs a **height index**: prefix sums of row heights for (a) scroll → item
(`indexAtOffset`) and (b) item → scroll offset, plus updates as rows are measured. Two forces
shape the decision:

1. **P00 Fenwick defect.** `FenwickTree.resize()` (grow-after-update) silently loses values
   (P00 finding; reproduced: build `[10,20,30]`, `resize(5)`, `add(3,40)` → `sum(3)` reads
   **130**, should be **190**). It is **production-inert today** — `Virtualizer.setItemsLength`
   rebuilds via `createFenwickTree` and never calls `resize()`; repo-wide search shows **zero**
   production call-sites.
2. **Scale + geometry under v2.** Data Hub introduces sparse windows and revision churn; the
   height index must withstand 10k–1M rows, frequent measurement updates during scroll, and
   variable-height correction (sparse measured heights over an estimate), plus anchor
   restoration on deep scroll under revision changes.

The question: **reuse / repair / extend / replace** the current Fenwick approach.

## Alternatives evaluated (all implemented in `docs/v2/p01/spikes/ws4-geometry/geometry.ts`)

| Candidate | Structure | offset read | indexAtOffset | set | build |
|---|---|---|---|---|---|
| **Fenwick** (Core's approach) | BIT over `Float64Array` | O(log n) | O(log n) | O(log n) | O(n) linear |
| **Segmented** | sqrt-decomposition buckets | O(√n) | O(√n) | **O(1)** | O(n) |
| **Fixed-height** | single estimate | O(1) | O(1) | O(1) no-op | O(1) |

All three pass a **correctness comparison** against brute-force prefix sums (offsets, total,
`indexAtOffset` inversion, `set` deltas) — `geometry.spec.ts` (8/8).

## Measured results (host: AMD Ryzen 9 7845HX, Node 24.13.1; per-op µs; two runs shown for stability)

| n | impl | build ms | offset µs | indexAtOffset µs | set µs |
|---|---|---|---|---|---|
| 10k | fenwick | 0.51 | 0.394 | 0.089 | 0.040 |
| 10k | segmented | 0.23 | 0.109 | 0.169 | 0.038 |
| 10k | fixed | 0.02 | 0.020 | 0.024 | 0.013 |
| 100k | fenwick | 0.94 | 0.031 | 0.142 | 0.020 |
| 100k | segmented | 0.50 | 0.184 | 0.275 | 0.006 |
| 100k | fixed | 0.00 | 0.005 | 0.005 | 0.005 |
| **1M** | **fenwick** | 3.94 / 3.75 | **0.0166 / 0.0165** | **0.147 / 0.141** | 0.021 / 0.019 |
| **1M** | **segmented** | 3.57 / 3.52 | 0.56 / 0.56 | 0.46 / 0.46 | **0.006 / 0.009** |
| **1M** | **fixed** | 0.00 | 0.005 | 0.005 | 0.005 |

Raw data: `docs/v2/p01/benchmarks/ws4-geometry-results.json` (+ `-run2`).

### Interpretation

- **Fenwick read path is flat in n**: offset 0.017 µs and `indexAtOffset` 0.147 µs at **1M**,
  essentially unchanged from 100k. This is the dominant cost during scroll.
- **Segmented degrades**: offset 34× slower than Fenwick at 1M; not viable as the primary read
  index at scale, though its `set` is the fastest (O(1) bucket) — useful only in update-heavy,
  read-light paths that v2 does not have.
- **Fixed** is ideal but only valid for **uniform heights** (O(1), zero build). It is the right
  choice for the **common fixed-height case**, not a general replacement.
- Build is O(n) for Fenwick (3.9 ms @1M) — built **off-main-thread** in Data Hub (worker/IDB),
  so main-thread cost is only window reads.

## Decision

**REUSE the Fenwick approach for variable-height geometry, EXTENDED with a fixed-height fast
path, and REPAIR the standalone `resize()` contract (not the production path).**

Concretely (all decisions are **v2 / Data Hub owned**, *not* Core — Core is untouched in P01):

1. **R1 — Reuse Fenwick as the variable-height prefix index.** It is the best read-scaling
   structure at 1M (flat O(log n), confirmed twice). Data Hub owns its own Fenwick-style index
   (linear-build O(n)) rather than importing Core's class, keeping the ADR-001 boundary clean.
2. **R2 — Fixed-height fast path.** When all rows share a height (the default; `virtualize`
   default `true`), use O(1) arithmetic (no index at all). Promotion to variable-height occurs
   only after a measurement deviates beyond `measurementThreshold` (existing Core policy).
3. **R3 — Sparsity.** Variable-height index stores *deltas from the estimate*, not absolute
   heights, so sparse measurement keeps memory near O(measured) overlay on a Float64 index;
   rebuild is O(n) when deltas are too dense (threshold policy in P04).
4. **R4 — `resize()` disposition.** The v2 index **does not expose a public `resize()`**. Size
   changes rebuild from preserved heights (matching Core's *safe* `createFenwickTree` path).
   If a `resize`-like API is ever needed, it MUST recompute aggregates — the P00 defect must
   not be reintroduced. **Do not patch Core's `FenwickTree` in P01** (production not authorized);
   Core's defect stays documented via `it.fails` in `p00-fenwick-resize.spec.ts`. A Core-side
   repair is a **separate, later decision** (see Open Q).
5. **R5 — Anchor restoration.** Deep-scroll anchor restoration uses `indexAtOffset` (already
   O(log n), 0.147 µs @1M) to find the first visible item, then `offset` for its translate. On
   **revision change** the anchor is re-resolved by **key** (ADR-002 `locateOption`), not by
   index, so a same-item scroll position is preserved even if row indices shift.
6. **R6 — Variable-height correction.** Measured heights for windowed rows update the index
   (O(log n) `set`, 0.021 µs @1M) and adjust a cumulative anchor delta so already-rendered
   rows above the viewport don't jump (standard "measure & correct" pattern); validated in P04.

### Why not full REPLACE with segmented
Segmented read cost (0.46–0.56 µs @1M) is 3–34× Fenwick's and degrades with n; v2 is
**read-dominant** (scroll), so Fenwick wins. Segmented's only advantage (O(1) `set`) does not
offset its read penalty. Rejected as primary; retained as a documented alternative.

### Why not "replace with fixed-height only"
Fixed-height is exact only for uniform rows; variable-height (custom option content) is a
shipping feature. Fixed is adopted as the **fast path**, not the general case.

## Failure cases

| # | Failure | Required behavior |
|---|---|---|
| F1 | `resize()`-style grow after updates | never used; rebuild-from-heights only (R4) |
| F2 | Out-of-range index to `offset`/`set` | clamp/reject; no silent corruption |
| F3 | Height delta below threshold | keep estimate (avoid churn), per Core policy |
| F4 | Revision change during deep scroll | re-anchor by key (R5), not stale index |
| F5 | NaN / ≤0 measured height | reject measurement; keep estimate |
| F6 | Index build at 1M on main thread | must not happen — build off-main-thread (Data Hub worker) |

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| Keep Core's `FenwickTree` as-is and import it into Data Hub | Creates `data-hub → core` runtime edge (ADR-001); public `resize()` defect risk |
| Patch Core `FenwickTree.resize()` now | Production changes not authorized in P01; separate decision |
| Segmented as primary | Read cost degrades 3–34× at 1M; v2 is read-dominant |
| Fixed-height only | Wrong for variable-height content (shipping feature) |
| Main-thread Fenwick build at 100k–1M | 3.9 ms @1M blocks the main thread; must be off-thread |

## Open questions

- **Q1:** Should Core's `FenwickTree.resize()` be repaired in a later Core phase (removing the
  `it.fails` and promoting it), or kept `@internal`-documented as unsupported? **Recommendation:**
  repair in a dedicated Core phase *after* P01 gate; until then Data Hub uses its own index. This
  ADR records the v2 decision and leaves the Core change to its own authorization.
- **Q2:** Sparse-delta threshold (when to rebuild) — settle empirically in P04 with real
  measurement distributions; not fixed here.

## P01 status

**Design + measured evidence complete.** All three candidates pass brute-force correctness
(8/8). Benchmark run twice (stable). Decision: **reuse Fenwick (variable-height) + fixed fast
path (R1–R6)**, `resize` repair deferred to a later Core auction. No production code changed.
