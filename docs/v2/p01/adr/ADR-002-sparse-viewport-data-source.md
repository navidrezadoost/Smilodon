# ADR-002 — Sparse `ViewportDataSource` Contract

**Status:** PROPOSED (P01) · **Program:** SMILODON-V2 · **Phase:** P01 Workstream 2
**Gate:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTANCE` · **Baseline:** Core 1.24.1 @ `9c43739`

## Context

P00 (`VIRTUALIZATION-BASELINE.md` §2) established that today's render plan is **dense on the
main thread**: `buildLegacyRenderPlan()` materializes `filteredKeys`, `filteredIndices`,
`displayIndexByKey`, `sourceIndexByKey` for the **entire** filtered set, and even the
"virtual-window" mode keeps the full key array + both maps in memory. At 100k–1M records
with a Data Hub backend this is impossible: the records are not all on the main thread, and
materializing them to compute a window defeats the purpose.

v2 therefore needs a **sparse, viewport-addressed** data source: the UI asks for
"the rows in the window around offset X", never "give me all rows", and the provider
returns only the rows it can address without scanning everything before them.

The frozen legacy contracts (P00 ledger L01–L25) must remain the source of truth for
*visible behavior*; the sparse source is an internal viewport backend that feeds the same
rendered rows the dense plan used to produce.

## Requirements (from charter + P00)

1. **Revision-pinned snapshots** — every read carries the `revision` it was computed
   against; a read against a stale revision is rejected/stale-tagged, never silently mixed.
2. **Logical count vs rendered row count are separate** — `totalOptions` (logical options)
   ≠ `totalRows` (options + group-header rows). Both are required for `aria-setsize`,
   scroll geometry, and header visibility.
3. **Offset/limit (or range) access** — random access by offset; no whole-collection fetch.
4. **Row identity independent of DOM** — a row's identity is a stable key, not a DOM node
   or array position; when the DOM recycles a node the identity is unchanged.
5. **Random access at 0 / 50k / 99,999** — cost must be O(window), not O(offset).
6. **No main-thread materialization of preceding records** — asking for rows
   `[99_990, 100_000)` must not build rows `[0, 99_990)`.
7. **Preserve acknowledged pagination** — the existing `protocol: 'acknowledged'`
   `onSearch`/`onLoadMore` contract (P00) remains valid; the sparse source may *back* it.
8. **Group-header offsets** — sparse reads include interleaved header rows at correct
   offsets; an option's logical index and its row index differ by the number of headers
   before it.

## Decision

### D1 — Core consumes a structural interface; the implementation is injected

`ViewportDataSource` (types-only, in Core's proposed `./data-provider` subpath, ADR-001 D3)
is a **structural** interface. Data Hub (or any app provider) implements it. The app injects
an instance via config. Core never imports Data Hub.

### D2 — Contract shape (candidate, strictly compilable — see spike)

```ts
type Revision = number & { readonly __brand: 'Revision' };

interface ViewportRow {
  /** Row identity, stable across DOM recycling and revisions (if still present). */
  readonly rowKey: string;
  readonly kind: 'option' | 'group-header';
  /** Logical option index (options only); null for a header row. */
  readonly optionIndex: number | null;
  /** Stable option key (options only); null for a header row. */
  readonly optionKey: string | null;
  /** Group id this row belongs to (header or member). */
  readonly groupKey: string | null;
}

interface ViewportSnapshot {
  readonly revision: Revision;
  /** Total logical options in the current query result. */
  readonly totalOptions: number;
  /** Total rows including inserted group-header rows. */
  readonly totalRows: number;
}

interface ViewportDataSource {
  /** Current pinned snapshot; null before the first first-class build. */
  snapshot(): ViewportSnapshot | null;

  /**
   * Return rows [offset, offset+limit) of the CURRENT revision.
   * MUST be O(limit), MUST NOT materialize rows before `offset`.
   * Throws/returns a stale error if `revision` != current.
   */
  getRowWindow(revision: Revision, offset: number, limit: number): Promise<readonly ViewportRow[]>;

  /** Map a stable option key to its logical option index, or null if absent. */
  locateOption(revision: Revision, optionKey: string): Promise<number | null>;

  /** Map a logical option index to its row index (headers counted). */
  optionIndexToRowIndex(revision: Revision, optionIndex: number): Promise<number | null>;

  /**
   * Acknowledge the rows actually measured by the viewport (height feedback).
   * Used for geometry correction (ADR-010). No-op for fixed-height sources.
   */
  measureRows?(revision: Revision, rows: readonly { rowKey: string; heightPx: number }[]): void;
}
```

> **Note (deferred to gate):** exact generic-parameterization of the *content* payload
> (data records) is intentionally left as `ViewportRow` metadata only; the row's *rendered
> content* is resolved via a separate content accessor (or included in `ViewportRow` as an
> opaque `payload?: unknown`). This avoids coupling Core's types to the user's record shape
> (see ADR-001 Q1). The spike fixes a minimal shape; the final shape is frozen only after
> WS3 experiments substantiate it.

### D3 — Revision semantics

- Revision is **monotonic** per source instance.
- A new query result, sync delta, or projection produces a **new** revision.
- Reads are always pinned: a request computed against revision R must be served from R's
  index or rejected as stale; there is **no cross-revision row mixing**.
- In-flight window requests are coalesced/aborted on revision change (single-flight).

### D4 — Row identity

- `rowKey` is stable within a revision and, where the underlying node survives, across
  revisions. Group headers also get `rowKey`s (e.g. `g:${groupKey}#h`).
- Identity is **never** the array position or a DOM node reference.

### D5 — Pagination compatibility

The acknowledged-protocol callbacks (`onSearch(query, request)`,
`onLoadMore(page, request)`) remain unchanged. The Data Hub source **appends** loaded
records to a growing revision (new revision on each page append) and continues to serve
windows sparsely. Existing single/multi-select pagination tests (P00) must keep passing.

## Complexity analysis

| Operation | Dense today (P00) | Sparse (target) |
|---|---|---|
| Open list (first snapshot) | O(n) build all maps | O(n) index build **off-main-thread**; main thread holds only counts + window |
| `getRowWindow(offset, limit)` | O(n) (slice full arrays) | **O(limit)**, independent of offset |
| `locateOption(key)` | O(1) map | O(1) hash lookup (index) |
| Scroll to offset 99,999 | O(n) | O(1) geometry + O(limit) rows |
| Memory main thread | O(n) keys + 2 maps | O(window) + O(1) counts |
| Memory worker/IDB | n/a | O(n) index (sparse-friendly) |

## Verification — deterministic mock + contract tests (P01 spike)

A `MockViewportDataSource` (deterministic PRNG, no I/O) that:
- generates `totalOptions` options with optional group headers,
- honors offset/limit with O(limit) work,
- throws `StaleRevisionError` on revision mismatch,
- records **how many rows it materialized** so a test can assert "no preceding materialization".

Contract tests (see `docs/v2/p01/spikes/ws2-viewport/`):
- **random access** at offsets `0`, `50_000`, `99_999` (and near-total) returns correct
  rows in O(limit) and never touches preceding rows,
- **revision pinning**: read against old revision after bump → stale error,
- **row identity**: re-reading same offset twice returns equal `rowKey`s; DOM recycling is
  simulated by discarding nodes and re-requesting → same keys,
- **counts**: `totalRows = totalOptions + headerCount`, header rows interleave correctly,
- **locateOption / optionIndexToRowIndex** agree and invert each other.

## Failure cases

| # | Failure | Required behavior |
|---|---|---|
| F1 | Window request against a stale revision | throw `StaleRevisionError`; caller re-snapshots (no mixing) |
| F2 | `offset+limit > totalRows` | clamp; return available rows; never over-read |
| F3 | `offset < 0` or non-integer | reject (RangeError); no silent clamp of identity |
| F4 | Locate key that was removed by a sync delta | return `null` (not a neighbor's index) |
| F5 | Two concurrent windows on same revision | served independently; no interleaved mutation |
| F6 | Source has zero options | `totalRows = 0`; empty window; `snapshot()` non-null with revision |

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| Return full arrays to Core and let Core slice | Re-introduces O(n) main-thread materialization (the P00 problem) |
| Key-based API only (no offset) without counts | Virtualizer/aria-setsize need totals; scroll geometry needs offsets |
| Mutate a single array in place across revisions | Breaks revision pinning; causes cross-revision mixing and identity drift |
| Embed Core's dense `RenderPlan` type as the contract | Couples Core internals to Data Hub; violates ADR-001; types-only subpath instead |
| Synchronous getRowWindow | Blocks main thread on IDB/worker; must be async (Promise) |

## Open questions

- **Q1:** Should `getRowWindow` take `(offset, limit)` or `(startRow, endRow)`? *(Recommendation:
  `(offset, limit)` matches Virtualizer's `buffer+viewport` window math; validated in spike.)*
- **Q2:** Is `measureRows` better as a separate feedback channel (worker postMessage) rather
  than a method on the source? *(Recommendation: method here; transport impl may forward.)*

## P01 status

**Design complete. Candidate interfaces compile strictly (`tsc --strict`, exit 0). Mock +
23 contract tests pass** covering random access at 0/50k/99,990 and exact 99,999, no
preceding materialization (instrumented), revision pinning, row identity under simulated
DOM recycling, header interleaving (head + tail blocks), key/index inversion, all six
failure cases (F1–F6), and the `measureRows` ADR-010 hook. No production code changed.

> **Design-validation note:** building the spike surfaced two arithmetic errors in the
> *mock's group-block math* (option↔row mapping and header-before counting). Both were
> caught by the contract tests and corrected. This is direct evidence the contract tests
> are meaningful (they fail on real off-by-one errors), not tautological. Final interface
> freeze deferred to gate.
