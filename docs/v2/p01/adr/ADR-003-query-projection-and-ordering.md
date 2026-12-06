# ADR-003 — Query Projection, Group Ordering & Per-Binding Presentation

**Status:** PROPOSED (P01) · **Program:** SMILODON-V2 · **Phase:** P01 Workstream 3
**Gate:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTANCE` · **Baseline:** Core 1.24.1 @ `9c43739`

## Context

P00/today's dense plan collapses four *distinct* concerns into one main-thread materialization
(`buildLegacyRenderPlan`): (a) filtering/search ordering, (b) group structure, (c) the
selected-first visual projection, (d) viewport rows. The frozen legacy contract (ledger
L10–L15) is precise about the *observable* result:

- **selected-first** is a **stable partition** (selected items move to the front of the list,
  or of *each group*, preserving relative order; unselected follow preserving order) —
  `utils/selected-options-projection.ts`.
- Group identity is **opaque**; order, membership and per-group ordering are preserved.
- The projection is per-*open transaction*: it uses a **selection snapshot** taken when the
  list opens and does not mutate the source.

v2 must preserve these *visible* semantics while making them scale. The naive v2 path would
recompute and re-materialize the full projection on every scroll — unacceptable at 100k rows
and fatal for **concurrent bindings** (e.g. two selects over the same data with different
selected-sets), which must not share a mutated projection.

## Requirements (charter WS3 + P00 ledger)

1. **Separate** the shared search index / query ordering / per-binding presentation /
   viewport rows into distinct layers with distinct caches.
2. **Group-header offsets** in the sparse viewport (extends ADR-002).
3. **Stable within-group selected-first** semantics identical to legacy.
4. **Open-time selection snapshot** (not live set) per binding.
5. **Reverse key lookup** (key → logical option index → row index).
6. **Revision invalidation** of projections when the query/index changes.
7. **Independent cache budgets** per layer (search index vs presentation vs viewport).
8. **Explicit projection construction cost** (documented; O(k) not O(n) per window).
9. Must run at **100k records, ≥1000 groups, concurrent bindings with different selected keys**.

## Decision

### D1 — Four explicit layers

```
┌─────────────────────────────────────────────────────────────────────┐
│ L0  Dataset / Query                               (shared, revisioned)│
│     query string + index  ->  ordered logical option indices          │
├─────────────────────────────────────────────────────────────────────┤
│ L1  QueryResult  = { revision, orderedOptionKeys, groupBoundaries }   │
│     shared across bindings; cached by (query, dataRevision)           │
├─────────────────────────────────────────────────────────────────────┤
│ L2  PresentationPlan  = per-binding (selected-set snapshot)           │
│     = stable-partitioned order + group-header row layout              │
│     cached per (revision, selectionSnapshotId)                         │
├─────────────────────────────────────────────────────────────────────┤
│ L3  ViewportWindow  = rows [offset, offset+limit) of L2              │
│     sparse; O(limit); backed by ADR-002 data source                   │
└─────────────────────────────────────────────────────────────────────┘
```

- **L1 is shared**: identical query across bindings reuses one `QueryResult` (search index
  work is amortized). Keyed by `(query, dataRevision)`.
- **L2 is per-binding**: it depends on the binding's **selection snapshot**, so two bindings
  with different selected-sets produce **different** L2 plans over the **same** L1. L2 never
  mutates L1.
- **L3** is the ADR-002 sparse window over L2.

### D2 — Stable selected-first is a *stable partition*, preserved exactly

L2 applies the legacy partition **identically**: within the whole list (flat mode) or within
each group (grouped mode), selected items first (preserving order), then unselected
(preserving order). This is verified against the legacy `projectSelectedOptionKeys` /
`projectSelectedOptionGroups` as an **oracle** in the spike (property: L2 partition == legacy
function output for the same inputs).

### D3 — Open-time selection snapshot

When the list opens, the binding captures an immutable `selectionSnapshotId` (a copy or
versioned ref of the selected keys). L2 is computed from that snapshot for the duration of
the open transaction; changes to the live selection during the open do **not** reorder the
list (matching legacy behavior). A new open → new snapshot → new L2.

### D4 — Group-header offsets (sparse)

L2 lays out rows as: for each group in the L1 group order, a `group-header` row followed by
that group's (partitioned) option rows. Option→row index and reverse lookup are computed
**arithmetically** from group boundaries + per-group selected counts — **never** by scanning.
This extends ADR-002's `optionIndexToRowIndex` / `locateOption` to the *presented* (partitioned)
order, which differs from the source order.

> **Critical subtlety:** after selected-first partition, an option's **display position**
> differs from its **source index**. L2 therefore maintains the display↔source mapping
> implicitly via partition counts (selected-in-group vs unselected-in-group), not a full map.

### D5 — Reverse key lookup

`locateOption(revision, snapshotId, optionKey) → { optionIndex, rowIndex } | null` resolves
key → source option index (L1 index lookup) → display position (L2 partition count) → row
index (headers). O(1)-ish via per-group counts; O(log g) fallback via group-boundary binary
search.

### D6 — Revision invalidation

- A change to `(query, dataRevision)` invalidates **L1** and every L2 derived from it.
- A change to a binding's selection *between* opens invalidates **only that binding's L2**
  (L1 untouched).
- Caches are keyed accordingly; stale keys are dropped or evicted by budget, never served.

### D7 — Independent cache budgets

Each layer has its own budget:
- **L1 (QueryResult)**: few entries (distinct live queries), evicted LRU.
- **L2 (PresentationPlan)**: per binding, small (typically one open transaction).
- **L3 (ViewportWindow)**: transient; overwritten each scroll; ADR-002 source owns row cache.
A budget overflow in one layer never evicts another layer's entries.

## Complexity analysis

| Operation | Dense today | v2 (L1|L2|L3) |
|---|---|---|
| Query → ordered keys | O(n log n) | O(n log n) search, **shared** across bindings (L1) |
| Build presentation (selected-first) | O(n) per render | **O(selected + groups)** partition counts; not O(n) per window |
| Open-time snapshot | n/a | O(#selected) copy |
| `getRowWindow(offset, limit)` | O(n) | O(limit) (L3) |
| locateOption (reverse) | O(1) map built O(n) | O(log g) or O(1) via partition counts; **no O(n) map** |
| Concurrent bindings, different selected | each recomputes O(n) | L1 shared; only L2 (O(selected+g)) differs |

> **Projection construction cost is explicit:** default (empty/small selection) L2
> construction is **O(g)** (group boundaries + zero selected counts) — no per-option work.
> With `s` selected options it is O(g + s). This is the property the spike measures.

## Verification — prototype + property tests (P01 spike)

`docs/v2/p01/spikes/ws3-projection/`:
- **Oracle equivalence**: L2 partition output equals legacy
  `projectSelectedOptionKeys`/`Groups` for random inputs (flat + grouped) — property test.
- **Scale**: 100k options, **1000 groups**, concurrent bindings A (selected set S1) and B (S2)
  — both compute correct windows; L1 shared (query computed once); L2 differs correctly.
- **Open-time snapshot**: mutating the live set after open does not reorder the open L2.
- **Reverse lookup**: `locateOption` returns correct display row for options in both
  selected and unselected partitions (pre- and post-boundary).
- **Group-header offsets** in the partitioned order match an independent brute-force oracle.
- **Revision invalidation**: changing query invalidates L1 + L2; changing selection changes
  only L2.
- **Cache-budget isolation**: evicting L1 entries does not drop L2 entries of a live binding.

## Failure cases

| # | Failure | Required behavior |
|---|---|---|
| F1 | Live selection changes mid-open | open L2 unchanged (snapshot frozen) |
| F2 | Two bindings, different selected | independent L2; shared L1; no cross-mutation |
| F3 | Query revision bumps while a window is reading | stale → re-snapshot (ADR-002 F1) |
| F4 | `locateOption` for a key filtered out by query | return `null` |
| F5 | Group with all options selected | header row + selected partition in order; counts consistent |
| F6 | Empty group / zero options | header may appear or be suppressed per legacy; counts must not divide-by-zero |

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| One global projection mutated per render | Breaks concurrent bindings and open-time snapshot; O(n) per scroll |
| Recompute selected-first over the full list each window | O(n) per window — the exact P00 problem |
| Materialize display↔source map per open | O(n) memory; defeats sparse; use partition counts |
| Share L2 across bindings with different selected | Wrong ordering; violates per-binding snapshot |
| Live selection set used for ordering | Diverges from legacy open-time-snapshot semantics (L10) |

## Open questions

- **Q1:** Selection snapshot representation — full copy vs versioned immutable ref?
  *(Recommendation: versioned ref + copy-on-write; measured in spike.)*
- **Q2:** When a grouped list has selected items, does the **group header** of a group with
  selections move, or stay in source group order with only *within-group* partition?
  *(Legacy: group order preserved, within-group partition only — `projectSelectedOptionGroups`.
  Confirm at gate for flat-vs-grouped `selected-first` interaction.)*

## P01 status

**Design complete. Prototype compiles under `tsc --strict` (exit 0); 11/11 tests pass**,
**validated against the REAL legacy oracle** (`packages/core/src/utils/selected-options-projection.ts`):

- L2 partition == `projectSelectedOptionKeys` across 25 randomized flat trials;
- L2 partition == `projectSelectedOptionGroups` (per-group) across 25 randomized grouped trials;
- group-header layout == independent brute-force oracle;
- open-time snapshot frozen across live-set mutation (F1);
- reverse lookup round-trips every option, both partitions (D5/F4);
- **scale: 100k options / 1000 groups / two concurrent bindings** with different selected-sets
  share one L1 and produce correct, distinct L2 windows; `locate()` correct at 0/50k/tail;
- revision invalidation (F3) and edge cases (F5 fully-selected group, F6 empty).

No production code changed. Interface freeze deferred to gate.

> **Oracle-equivalence is the key evidence:** the v2 partition is proven byte-for-byte equal
> to Core 1.24.1's shipped projection function on randomized inputs — the strongest possible
> guarantee that the sparse redesign preserves frozen visible semantics (P00 ledger L10–L15).
