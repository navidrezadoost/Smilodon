# ADR-015 — Incremental Storage Strategy (Efficient Small-Delta Application)

- **Status:** Proposed (P05-R1-W03)
- **Program:** Smilodon 2.0, P05-R1 — Storage/Sync Scalability Remediation
- **Directive:** `V2-GATE-013` → `SYNCHRONIZATION_ACCEPTED_WITH_MANDATORY_SCALABILITY_REMEDIATION`
- **Date:** 2026-12-06
- **Module:** `packages/data-hub/src/storage/`
- **Related:** ADR-014 (revision lifecycle + GC), ADR-005 (storage/search SPI), ADR-013 (sync coordinator)
- **Evidence:** `docs/v2/p05/P05-R1-ROOT-CAUSE-ANALYSIS.md` (F1, F2, F4); `evidence/r1-w01/`

## Context

V2-GATE-013 recorded **efficient small-delta as a required remediation**. R1-W01 measured the exact
cost of the current model:

- `applyDelta` **materializes the entire base revision** (`streamOrdered` full cursor scan →
  `Map`), applies the ops to the map, then **re-stages ALL N rows** and runs the shared publish
  transaction that `getAll`s all staged rows and `put`s + `delete`s all N of them.
- Therefore the work is `O(N)` regardless of the change size. At 100k, a **1% change**:
  `materialize ≈ 0.9 s`, `staging ≈ 73.6 s`, `publish ≈ 70.6 s`, and the **actual op application =
  0.125 s**. At 5k, small / medium / large deltas cost **1238 / 1221 / 1211 ms** — identical.
- Independently (ADR-014), every delta also leaves an entire retired revision behind, compounding F4.

Requirement: publish a delta in time proportional to the **change**, not the dataset, while preserving
the revision-consistency guarantees already accepted:

1. **Atomic visibility** — a new revision becomes active all-at-once or not at all (D12 ack rule).
2. **No mixed-revision reads** — a reader pinned to revision R sees exactly R, never R's rows mixed
   with a newer revision's.
3. **Idempotent replay** — re-applying a change set (at-least-once sync) is safe.
4. **Reliable tombstones** — deletes must persist and survive across the delta chain.
5. **Correct checkpoint publication** — the sync checkpoint commits atomically with the revision.
6. **Revision-pinned query consistency** — `resolveByKeys`/`readPage` for R are stable while R lives.
7. **Stable selected-key identity** — a selected key resolves to the same record across a delta that
   did not touch it.
8. **No mandatory full SearchIndex rebuild** when an incremental update is possible; incompatible
   indexes are **explicitly invalidated**, not silently stale.
9. **Bounded chain depth** — compaction keeps the delta chain bounded.

A design that merely **accelerates writes by making queries traverse an unbounded delta chain is
unacceptable** (explicitly rejected by the directive). Reads must stay O(page), not O(chain).

## Options considered

### Option A — Copy-on-write records + revision overlays

Store published records keyed by revision (as today: `recordKey(scope, dataset, rev, key)`). A delta
writes **only the changed keys** into a new revision namespace, plus a compact per-revision **overlay
index** (changed-key set + tombstone set). A read for revision R resolves: look in R's own overlay
first (upserts/tombstones), else **fall through to the base revision R₀** recorded as R's parent.

```
records:  …┆R₀┆key  (full base)
          …┆R₁┆key  (only keys changed at R₁)
          …┆R₂┆key  (only keys changed at R₂)
manifest[R] . parent = R₀ ; overlay = { upserts: [keys], deletes: [keys] }
```

- **Write:** O(change) — only changed keys are written to the new revision. No full re-stage, no
  full `getAll`.
- **Read `key` at R:** check R's overlay; if absent, hop to `parent` (R₀) and read there. **One hop**
  for a single-layer overlay over a full base.
- **Read page / stream at R:** must merge `parent` stream with R's upserts/dels. With one parent
  this is a bounded merge; with **chained parents it degrades to O(depth) per page** — exactly the
  unbounded-chain hazard.
- **Tombstones:** explicit in the overlay; reliable across the chain if compaction is disciplined.
- **Compaction:** periodically "flatten" a chain into a fresh full base revision (copy the resolved
  state into a new `R₀'`), bounded like GC (ADR-014).

### Option B — Base snapshot + bounded delta segments with tombstones + compaction

A **base revision** is a full materialization (as today). Each delta appends a **bounded delta
segment** recording only `{upserts, tombstones}` for that change set, **chained** to the previous
revision. Reads traverse base + ordered segments. To keep depth bounded, a segment count / total-bytes
threshold triggers **compaction** into a new base (or merges the oldest segments).

- **Write:** O(change) — append one segment.
- **Read:** resolve through base + up to `D` segments (D = bounded compaction threshold). Per key that
  is O(D) small point lookups; per page it is a bounded k-way merge.
- **Tombstones:** first-class in segments.
- **Compaction:** mandatory and resumable; without it reads grow unbounded → rejected unless depth is
  hard-capped.

### Option C (baseline, for comparison) — current full-revision rewrite

O(N) write, O(1) read (single revision). This is what we are replacing; it is the correctness
reference the new design must not regress.

## Decision

**Adopt Option A (copy-on-write records with a single-layer overlay over a compacted base), with
Option B's segment semantics used only inside compaction.** Concretely:

- A revision R has an **`origin`** (the base revision it was copied from) and a **changed-set overlay**
  written in R's own `recordKey` namespace (only `upserts` and `tombstones`).
- **Reads are capped at depth 1 for the hot path:** a delta is always applied onto the *current base*
  (origin), never chained arbitrarily. When the number of deltas since the base reaches a small cap
  `maxDeltasPerBase` (default **8**), the next delta (or an opportunistic compaction pass) **flattens**
  to a fresh base revision whose `records` rows are the fully-resolved state. Thus:
  - a delta write is O(change);
  - a read is at most `1 (overlay) + 1 (base)` point lookups, and a page read is a bounded merge of
    the base page with at most the current base's overlays — **depth bounded by `maxDeltasPerBase`,
    never unbounded**;
  - flattening is where the O(N) cost lives, but it is **amortized**: after 8 deltas, one O(N) flatten
    — i.e. ~1/8 of the current per-delta full rewrite, and only when a base is *materialized* (which
    on the 1%-change workload is rare).
- **No mixed-revision reads:** the overlay's `origin` is immutable; a read for R reads R's overlay and
  R's `origin` base only, both fixed by R's manifest. Publishing R+1 does **not** mutate R or its
  origin — it writes new overlay rows and flips the pointer atomically.
- **Atomic publication:** the delta publish is the *same shape* as today but its request count is
  **O(change)**: `put` the changed/tombstoned overlay rows + write the manifest (+ active pointer +
  generation) in **one** transaction. There is no `getAll(STAGING)` over N and no N puts/dels. The
  base is untouched.
- **Idempotent replay:** overlay rows are keyed `(rev, key)`; re-writing the same upsert/tombstone is
  a no-op-equivalent put. Base revision CAS (`baseRevision` + `generation`) rejects replay onto the
  wrong base (existing `SyncRevisionConflictError`/`StaleGenerationError`).
- **Reliable tombstones:** a delete writes an explicit tombstone row (e.g. a sentinel value type in
  R's namespace) so the resolver knows "deleted at R" vs "absent" (which falls through to origin).
- **Checkpoint publication:** checkpoint/etag ride on the manifest exactly as today; unchanged.
- **Pinned consistency / selected-key identity:** unchanged keys are **not rewritten**; a pinned read
  of an untouched key resolves through `origin` to the same physical row it had before the delta, so
  identity is stable.
- **Search/nav invalidation:** the delta knows its **changed-key set**; if the search index supports
  incremental upsert/delete it is updated incrementally (no full rebuild); if it does not, the changed
  set triggers **explicit invalidation** of the affected segment, never a silent stale read.

### Why A over a pure B (segment chain)

Option B's strength is minimal write; its weakness is that **reads pay for chain depth on every
access**. The directive forbids "accelerating writes by making queries traverse an unbounded delta
chain." Hard-capping B's depth makes it materially identical to A (a base + ≤D segments is a base + a
bounded overlay) but forces the resolver and the page-merge to handle a general k-way merge on the hot
path. Option A collapses that to a **single immutable origin + one overlay layer**, keeping the page
read a bounded two-source merge and the point read a bounded two-lookup resolution — simpler to prove
consistent and to test. Compaction in A is a *flatten* (write a resolved base), which is a single
well-understood O(N) operation we already have (full install) and that composes directly with
ADR-014's reclamation.

Option B's segment/tombstone semantics are retained **inside** the overlay/flatten mechanics (a
delta's overlay *is* a segment; flattening *is* applying the chain), so we lose nothing in
expressiveness while keeping the hot-path read proof simple.

## Invariants (all enforced; each has a failure-injection test)

1. **INV-ATOMIC:** publishing an overlay revision is a single transaction; no reader observes a
   half-applied overlay.
2. **INV-NOMIX:** a read for R reads only R's overlay + R's immutable `origin`; a newer revision never
   affects R's view.
3. **INV-REPLAY:** applying the same change set twice onto the same base yields the same resolved
   state (idempotent); applying onto a stale base is rejected (CAS).
4. **INV-TOMBSTONE:** a deleted key stays deleted across overlays until a flatten, and after flatten is
   absent; a delete then re-upsert resolves to the upsert (last-writer-wins within the chain order).
5. **INV-CHECKPOINT:** the checkpoint committed with revision R is atomically consistent with R's
   content (same transaction).
6. **INV-PIN:** `resolveByKeys`/`readPage` for a live revision R are stable (no flapping) while R
   exists, and surface `REVISION_UNAVAILABLE` (ADR-014) if R is reclaimed.
7. **INV-KEYID:** a key untouched by a delta resolves to the same record value/identity before and
   after.
8. **INV-INVALIDATE:** an index that cannot update incrementally is invalidated explicitly on a delta;
   no stale-served query.
9. **INV-DEPTH:** the number of overlays between any live revision and its origin base is ≤
   `maxDeltasPerBase`; flattening enforces this and is resumable/crash-safe (partial flatten leaves
   the previous chain valid; the flatten writes to a *new* origin only on completion).

### Compaction / flatten is bounded, resumable, crash-safe

Flattening resolves `origin + overlays` into a **new** base revision `B'`:
- Stream `origin` (bounded pages), overlay the pending deltas, stage into a fresh revision namespace
  in **bounded batches**, then atomically publish `B'` as the new origin and re-point the current
  active revision's `origin` to `B'` (or fold the active revision into `B'` entirely). Because the new
  base is written under a **new** revision id, a crash mid-flatten leaves the old chain fully intact
  and readable; the partial `B'` is `ABANDONED` and reclaimed by ADR-014. Flatten is never run
  synchronously on the read path and never holds a long transaction (same batching discipline as GC).

## Storage layout (additive)

> **Resolution note (P05-R1 completion).** The overlay chain is **structural**: a live delta resolves
> keys that live only in an ancestor (`origin`, `origin.origin`, …, base), not just in the active
> revision. This has a hard consequence for **ADR-014 GC**: reclamation MUST protect the active
> revision's **entire `resolveChain(activeRev)`**, not merely the active revision itself. Reclaiming an
> ancestor silently corrupts the active resolved view. This was found and fixed during P05-R1
> completion (`reclaimRetired` now skips every revision in `resolveChain(activeRev)`); see
> `P05-R1-GC-AND-SCALABILITY-REPORT.md` §2.1 and the cross-browser `gc-active-preserved` case.

- **Reuse** the `records` store and `recordKey(scope, dataset, rev, key)` layout — a revision's own
  rows are its overlay; an origin base's rows are its full set. No new store is required for the data.
- Manifest additions (additive, on the existing manifest row from ADR-014):
  - `origin?: DatasetRevision` — the base revision this revision overlays (`undefined` ⇒ full base).
  - `deltaCount?: number` — deltas since origin (drives `maxDeltasPerBase`).
  - `changedKeys?: string[]` (or a range descriptor) — the upsert+delete set of this delta, used for
    search/nav incremental update or invalidation and for tombstone resolution.
- **Tombstone representation:** a tombstone is a row in the revision namespace with a sentinel marker
  (e.g. `{ __tombstone: true }`) so `resolveByKeys` distinguishes "deleted at R" (tombstone present →
  not found) from "not in R" (absent → fall through to origin).

Resolution rule for R:
```
resolve(rev, key):
  row = records[rev][key]
  if row is tombstone:            → NOT_FOUND (deleted at rev)
  if row exists:                  → row.value
  if manifest[rev].origin exists: → resolve(manifest[rev].origin, key)   // exactly one hop
  else:                           → NOT_FOUND
```

## Public surface (additive, gate-guarded; no breaking change)

- `SnapshotInstaller.applyDelta` **keeps its signature and return type** but its implementation
  switches to the overlay path. `DeltaApplyResult` unchanged (`upserts`, `deletes`, …).
- New optional `IdbStore`/`ScopedHub` method: `flatten(ref, revision, opts?): Promise<FlattenResult>`
  (bounded compaction pass). Idempotent; safe at bootstrap/after N deltas.
- `resolveByKeys`/`readPage`/`streamOrdered` resolve through the (bounded) origin hop internally;
  their public contracts are unchanged except they are now O(1–2 lookups)/bounded merge instead of
  O(1)-on-a-full-revision.

## Consequences

- **Small-delta writes become O(change):** the 100k 1% delta (73.6 s staging + 70.6 s publish) drops
  to a single O(changed) transaction; `materialize` disappears from the delta path.
- **Reads stay bounded:** ≤1 origin hop; page reads merge base + ≤`maxDeltasPerBase` overlays, not an
  unbounded chain.
- **Amortized flatten** pays one O(N) cost per `maxDeltasPerBase` deltas — a ~8× reduction in the
  full-rewrite frequency at the default cap, tunable.
- **Composes with ADR-014:** reclaimed revisions are the retired bases/overlays; flatten and GC share
  bounded-batch, resumable, crash-safe discipline.
- **Mandatory new failure-injection tests** (the 317 baseline is **not** evidence here): mixed-read
  prevention under concurrent publish, idempotent replay, tombstone persistence across overlays and
  after flatten, checkpoint atomicity, pinned-read stability, selected-key identity, index
  invalidation, depth cap enforcement, crash mid-flatten, and flatten vs concurrent delta publish.
- **Risk:** resolver complexity. Mitigated by capping depth at 1 origin + a small overlay count and by
  keeping the existing full-install path as the flatten primitive (already tested).

## Alternatives considered

- **Current full rewrite (OC):** rejected — the measured O(N) failure (F2).
- **Pure unbounded segment chain (B without cap):** rejected by directive (queries traverse unbounded
  chain).
- **Materialize-on-read caching only** (cache resolved views, keep full-rewrite writes): rejected — the
  write is the measured bottleneck; caching reads does not address staging/publish O(N).
- **Rewrite only changed rows within the same revision namespace (no new revision):** rejected — it
  breaks atomic visibility and revision-pinned consistency (a reader would see a half-updated
  revision) and violates INV-ATOMIC/INV-PIN.
- **CRDT/per-key version vectors:** overkill for a single-writer-per-revision, last-writer-wins sync
  model; adds metadata cost without addressing the core O(N) write.

## Validation plan (R1-W03 → W04 → V2-GATE-014)

- Unit + failure-injection tests for every invariant above (new file).
- Measure at 5k/50k/100k (R1-W04): small-delta latency must be approximately flat in N and
  proportional to change size (contrast with the measured "1% at 100k ≈ 145 s"); confirm reads remain
  O(page) and depth stays ≤ cap; confirm P02–P05 consistency tests still pass (no mixed reads, no
  pinned-read regression).
- No invented PASS thresholds: compare against measured baselines and propose targets for TL.
