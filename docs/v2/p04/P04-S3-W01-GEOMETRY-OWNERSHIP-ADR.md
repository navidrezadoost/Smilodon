# ADR-011 — Geometry Ownership & Scroll-Position Authority (P04-S3 / W01)

- **Status:** Proposed (P04-S3 W01)
- **Supersedes/extends:** ADR-010 (Fenwick viewport geometry), ADR-002 (sparse viewport data source),
  P04-S2 Ownership Map (`docs/v2/p04/P04-S2-OWNERSHIP-MAP.md`)
- **Baseline:** P04-S3 W00 `fad5e41` (worktree `/tmp/smilodon-p00`, branch `v2/p00-baseline`)
- **Program:** Smilodon 2.0, P04-S3 (Variable-Height Geometry and Scroll-Anchor Consistency)

---

## 1. Context

P04-S1/S2 established an opt-in sparse viewport: geometry sizes the logical scroll space from the
logical row count (no row array), and a materialized window supplies DOM rows. That work assumed a
**single fixed row height** and treated measurement as a future concern
(`SparseViewportController.installWindow` currently calls `geometry.measure(row, estimatedRowHeight)`
with the *estimate*, a placeholder). It also kept a *very simple* anchor (first row key + zero offset).

Variable-height rows (wrapping labels, rich rows, distinct group-header heights) break three of those
assumptions:

1. **Height is not uniform** — a single estimate is wrong once real DOM heights are known, so offsets
   and total scroll height drift from reality (content jumps as you scroll into measured regions).
2. **Measurement crosses the DOM boundary** — real heights only exist once a row is mounted in the
   browser (via `ResizeObserver`). Core geometry cannot and must not read the DOM.
3. **Scroll position has no single owner** — today the controller *records intent* (`captureAnchor`/
   `anchorTargetOffset`) but the DOM layer actually sets `scrollTop`. With measurement corrections,
   rendering, virtualization, and measurement can each independently move `scrollTop`, double-correcting
   or fighting the browser's native scroll anchoring.

This ADR fixes **ownership**: who owns each kind of height/position state, and who is the single
authority allowed to change scroll position. W02–W05 then implement against this boundary.

## 2. Decision

### 2.1 Ownership boundary table (one owner per value)

| Value | Owner (single source of truth) | Written by | Read by |
| --- | --- | --- | --- |
| **Logical row identity** | `data-hub` projection (`NavProjectionData` ordinal) + stable row key (`optionKey`/group key) | provider (build) | controller, geometry, anchor |
| **Query-snapshot identity** (`QuerySnapshotId` + revision) | `data-hub` provider `QuerySnapshot` | provider `openQuery` | controller (generation guard), anchor |
| **Layout generation** | rendering layer, surfaced to core as a monotonically increasing integer | render/DOM adapter (W05) | measurement batches, geometry (staleness rejection) |
| **Estimated height** (per row class) | **core geometry subsystem** | geometry config (header vs option baselines) | geometry, controller |
| **Measured height** | **browser DOM** (the boundary); transported into core by the measurement adapter | `ResizeObserver` adapter (W05) → `reportMeasurements` (W02) | geometry index |
| **Cumulative offsets** (row→offset, offset→row, total) | **core geometry subsystem** | derived from estimates + measured corrections | controller, scroll coordinator |
| **Scroll position** (`scrollTop`) | **single scroll coordinator** (see §2.2) | scroll coordinator only | controller (intent), renderer (read) |
| **Anchor identity + displacement** | **scroll coordinator** (holds anchor state), keyed on stable row key + snapshot | scroll coordinator | scroll coordinator |
| **Rendered (materialized) window** | controller (`MaterializedWindow`) | controller | renderer |

**Rule:** Data Hub **must not depend on the DOM**. It owns *persistent row identity* and supplies
logical rows for ranges; it never computes or stores pixel geometry. Pixel geometry lives only in
`core/sparse`.

**Rule:** the browser DOM is the **only** producer of true heights. Core geometry *stores* measured
heights (so it can answer offsets), but only via an explicit, batched, snapshot/generation-stamped
input from the adapter layer. No core or data-hub code reads `getBoundingClientRect`.

### 2.2 Single scroll-position authority ("one coordinator")

Exactly **one** component — the **scroll coordinator** — is permitted to write the scroll container's
`scrollTop`. Concretely:

- The **rendering layer** renders the materialized window; it **reads** `scrollTop` but never sets it to
  perform correction.
- The **virtualization/controller** computes *intended* windows from `scrollTop` and may compute a
  *desired* correction offset, but expresses it as an **intent** to the coordinator, not a direct write.
- The **measurement adapter** reports sizes; it never moves the scroll position itself.
- Only the **coordinator** applies corrections, and it does so **once per animation frame**, choosing
  between (a) do nothing, (b) apply an anchor-preserving delta, and (c) honor a navigation intent
  (selected-reveal / Home / End).

This prevents the classic double-correction fight: renderer + native scroll anchoring + measurement all
nudging `scrollTop` in the same frame.

### 2.3 Interaction with native scroll anchoring

The browser's native scroll anchoring (CSS `overflow-anchor`) and our anchor preservation target the
**same** symptom. To avoid fighting:

- The scroll coordinator is the authority; the container that we correct sets
  `overflow-anchor: none` on the scroll content **when** coordinator-driven anchoring is active (so the
  browser does not *also* adjust), OR we delegate entirely to native anchoring for the cases it handles
  and disable our correction there. **Decision:** coordinator anchors explicitly (deterministic,
  testable, stable-key based) and disables native anchoring on the managed container. This is required
  because native anchoring keys on DOM nodes (which are recycled in a virtualized list) — exactly the
  case it does poorly. (W05 wires `overflow-anchor`; W06 tests the deterministic behavior.)

### 2.4 `measure()` semantics (batch, not scalar)

The current `GeometryIndex.measure(rowIndex, heightPx)` is a placeholder. W02 replaces the *public*
measurement input with a **batched** contract carrying snapshot + layout-generation identity:

```
reportMeasurements(batch: MeasurementBatch): void
  MeasurementBatch = { snapshotId, layoutGeneration, measurements: RowMeasurement[] }
  RowMeasurement   = { rowKey, heightPx }
```

Per-row string keys (not DOM node identity, not index) are the unit, because DOM nodes are recycled.
The existing scalar `measure(rowIndex, heightPx)` on `GeometryIndex` may be retained internally for the
geometry implementations' fast update path, but the **public** boundary is the batch + key form. The
internals convert key→ordinal via the current window's key↔ordinal map, rejecting ordinals not in the
current snapshot/generation (staleness).

## 3. Height index choice (summary; detail in W03)

Separate **baseline estimates** for group-header rows vs option rows (`estimatedHeaderHeight`,
`estimatedOptionHeight`). `offset(i) = Σ_{p<i} est(class(p)) + Σ_{p<i, measured}(measured − est(class(p)))`.
Backed by a sparse correction structure (sorted measured ordinals + prefix sums, or a segmented/Fenwick
tree — decided by W03's benchmark). **No second dense array of row objects** ever. The known
`FenwickTree.resize()` defect (ADR-010) is neither fixed nor relied upon; any structure uses a fresh
rebuild on row-count change.

## 4. Consequences

- **Positive:** a single, testable owner for each value; no double-correction; deterministic anchor
  behavior under recycled DOM nodes; Data Hub stays DOM-free; geometry stays additive and opt-in.
- **Cost:** W02–W05 implement the boundary (measurement contract, height index, coordinator + anchor,
  ResizeObserver adapter). The controller gains a small amount of coordination code, but the DOM
  ownership actually *simplifies* (renderer stops writing `scrollTop`).
- **Compatibility:** the P04-S1 frozen `NavigationIndex` contract is unaffected. `GeometryIndex` gains a
  documented batch measurement input; existing strategies keep working (scalar `measure` retained as an
  internal fast path). Core legacy virtualizer is untouched.

## 5. Out of scope

- Algorithm changes to the navigation projection (W00 already measured these are not the bottleneck).
- Fixing `FenwickTree.resize()` (ADR-010 stands).
- Any default-mode activation (the sparse path remains opt-in).
