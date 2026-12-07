# ADR-014 — Revision Lifecycle and Reclamation (GC)

- **Status:** **RATIFIED** by the Technical Lead for the bounded GC-correctness scope —
  see `V2-GATE-014-TL-RATIFICATION.md`. `V2-GATE-014` is **accepted** at implementation baseline
  `f23f8b0`. The engine is implemented and its correctness is qualified by the evidence below;
  ancestor-protection invariant (§2.1) is covered by failure-injection + cross-browser real-IndexedDB
  evidence (Chromium, Firefox, **and WebKit**). Ratification is **bounded** to GC correctness and the
  stated measurement scope: 100k absolute scalability, native-browser throughput SLAs, and idle-period
  reclamation liveness remain **unqualified**; BroadcastChannel heartbeat and lease renewal are
  **DEFERRED**; remaining async-lifecycle ownership corrections are tracked separately under
  `SM-V2-P06-LC-01`. Gate acceptance does **not** authorize Legacy-main integration, npm publication,
  or production readiness. The prior `P05-R1-GATE-014-CLOSEOUT.md` is preserved as historical evidence.
- **Program:** Smilodon 2.0, P05-R1 — Storage/Sync Scalability Remediation
- **Directive:** `V2-GATE-013` → `SYNCHRONIZATION_ACCEPTED_WITH_MANDATORY_SCALABILITY_REMEDIATION`
- **Date:** 2026-12-06
- **Module:** `packages/data-hub/src/storage/`
- **Evidence:** `docs/v2/p05/P05-R1-ROOT-CAUSE-ANALYSIS.md` (F3, F4); `evidence/r1-w01/`

## Context

V2-GATE-013 accepted synchronization *correctness* but recorded **revision GC as a required
remediation**. The root-cause analysis (R1-W01) measured the failure precisely:

- Every publish writes a full revision into `records` under a new `datasetRevision`; **nothing ever
  deletes the superseded revision's rows**. After one warm re-install `retiredRows == N` (2× storage);
  after 20 successive installs, 5k records occupy 100,000 `records` rows across 20 published
  manifests (`retiredRows = 95,000`, `usageΔ ≈ 8.7 MB` for a 5k dataset). At 100k, one warm install
  leaves `retiredRows = 100,000` and `usageΔ ≈ 56 MB`.
- Retained rows are not merely wasted space: they **inflate the cost of every subsequent write**.
  Staging the same 100k rows costs 32 s on an empty DB but 83 s on a DB already holding a full
  revision (2.6×) — the unused B-tree pages and retired rows make the write path grow with history.
- The `nav` store also accumulates projections **per revision** (`navKey` is revision-scoped); a
  `gcNavProjections(db, ref, keepRevision)` helper exists but is only invoked manually.

So the current design is **unbounded**: storage and per-write cost grow without limit with the number
of publications. GC must remove superseded data **without ever** exposing a partially-published
revision, deleting the active or a still-needed revision, or breaking revision-pinned reads held by
any tab/query.

## Decision

Introduce an explicit **revision lifecycle state machine** and a **bounded, interruptible,
idempotent reclaimer** that runs as part of Data Hub storage, coordinated across tabs by P06-S1.

### 1. Revision lifecycle states

Each `(scopeIdentity, datasetKey, datasetRevision)` moves through:

```
            publish (atomic flip of active pointer)
STAGING ─────────────────────────────────────────▶ COMMITTED_ACTIVE
   │                                                    │
   │ (install/delta abandoned, or crash)                │ a newer revision is published
   ▼                                                    ▼
ABANDONED ──recover()──▶ (rows reclaimed)           RETIRED
                                                        │ retention elapsed AND no live lease
                                                        ▼
                                                   RECLAIMABLE
                                                        │ reclaimer deletes (batched)
                                                        ▼
                                                    DELETED
```

| State | Meaning | `records` rows? | Manifest? | Visible to readers? |
| --- | --- | --- | --- | --- |
| `STAGING` | Manifest exists, `publicationStatus='staged'`; rows only in `staging`. | no | `staged` | **no** |
| `ABANDONED` | A staged install/delta that failed or was superseded; staged rows pending GC. | no | `abandoned` | no |
| `COMMITTED_ACTIVE` | The active pointer references this revision. | yes | `published` | **yes** |
| `RETIRED` | A newer revision is active; this one is behind its retention window. | yes | `published` | no (pinned reads only) |
| `RECLAIMABLE` | Retention elapsed **and** no live lease protects it. | yes | `retired` (transitional) | pinned reads only, protected by lease |
| `DELETED` | `records` rows and manifest removed. | no | **no** | no |

Key mapping to existing schema (no new *required* stores; one additive index/store below):

- `STAGING`/`ABANDONED`: already modelled by `manifests.publicationStatus ∈ {staged, abandoned}` +
  `staging` rows. `recover()` already reclaims `staged` staging rows; this ADR extends it.
- `COMMITTED_ACTIVE`: `meta` active pointer (`metaActiveKey`) → `manifests[manifestKey]`.
- `RETIRED`/`RECLAIMABLE`: a published manifest whose revision is **not** the active revision.
  Retirement time = `createdAt` (already on the manifest) and/or the time it ceased to be active
  (recorded additively — see §4).
- `DELETED`: manifest row removed; `records` rows for the revision removed by key range.

**Invariant NL1 (never delete non-terminal):** the reclaimer only deletes in state `RECLAIMABLE`,
which is reachable only from `RETIRED`, which is reachable only after a newer revision is
`COMMITTED_ACTIVE`. The active revision is *never* a candidate (it is excluded by revision identity
against the active pointer, re-checked inside the reclaim transaction).

### 2. Safety invariants (all enforced; each has a failure-injection test)

1. **Never delete the active revision, nor any revision its resolved view depends on.** The reclaimer
   re-reads the active pointer **inside** the deletion transaction and aborts if the target revision
   equals it (CAS-style guard, same pattern as the publish transaction's generation check).
   **Overlay-chain protection invariant (added P05-R1 completion):** under the incremental storage
   strategy (ADR-015), the active revision's *resolved view* is computed by replaying its
   base-revision chain (`resolveChain(active)`) — a delta/overlay revision reads rows from its
   ancestor revisions. The reclaimer therefore computes
   `protectedRevs = { activeRevision } ∪ resolveChain(activeRevision)` and skips **any** candidate in
   that set. Prior to this fix the reclaimer excluded only the active revision itself, so it could
   reclaim an ancestor an overlay chain still depended on, silently corrupting the active resolved
   view (partial/mixed reads). This is enforced in `reclaimRetired`
   (`packages/data-hub/src/storage/installer.ts`) and covered by the failure-injection and
   cross-browser real-IndexedDB harnesses (see §"Status").
2. **Never expose an incomplete revision.** GC only ever *removes* data for revisions that are not
   active; it never writes/converts the active revision. A reader pinned to a revision is served from
   that revision's rows until the revision is reclaimed (see lease, §3).
3. **Never delete a revision a live query/snapshot may still read.** Deletion requires that no live
   lease protects the revision (§3, cross-tab). A **live** lease (`isLeaseLive === true`) always
   protects: the revision is kept. An **unknown/unreadable** lease state is resolved by the mandatory
   retention floor, not treated as perpetual protection — see the **Clarification
   (SM-V2-ADR014-CLARIFICATION-01)** immediately below, which restates the exact rule this invariant
   now encodes (formerly this sentence said "unknown ⇒ protected," which over-promised protection
   past the retention window and contradicted the implementation; it is corrected here to match the
   code and §3).
4. **Deterministic, distinct error when a pinned read outlives its revision.** If a pinned read
   targets a revision that has become `DELETED`, it fails with **`REVISION_UNAVAILABLE`** (new code,
   §5) — never a silent empty result and never a mixed-revision read.
5. **Scope/dataset isolation.** Reclamation is bounded to one `(scopeIdentity, datasetKey)` namespace
   via `recordKeyPrefix`; a reclaimer for scope A can never touch scope B (the query is a key range
   under the exact prefix, and the active-pointer guard is per `(scope, dataset)`).
6. **Interruptible & bounded.** Reclamation deletes in **bounded key-range batches** within short
   `readwrite` transactions (default batch 512 rows), yielding between batches. A crash/suspend
   between batches leaves the revision partially reclaimed but **still not active and still
   protected from readers**; the next run resumes idempotently (deleting already-deleted keys is a
   no-op). Reclamation is **resumable**: progress is exactly "rows already gone for that revision."
7. **No long main-thread block.** Each reclaim transaction touches ≤ batch rows; GC never runs inside
   the publish transaction and never holds a transaction across `await`s outside the batch loop.
8. **Quota recovery.** If a publish fails with `STORAGE_QUOTA_EXCEEDED`, the strategy may first run a
   reclamation pass for that `(scope, dataset)` to free retired rows, then retry once. Reclamation
   itself tolerates quota errors (it only frees space) and is a no-op if there are no candidates.
9. **Idempotent.** Running reclamation concurrently or repeatedly converges to the same state;
   double-deletes are no-ops; the active revision and leases are always re-checked.

#### Clarification — retention floor vs. lease (SM-V2-ADR014-CLARIFICATION-01)

This restates the precise ordering that the implementation (`SnapshotInstaller.reclaimRetired`)
enforces; it resolves an earlier ambiguity in invariants 3 and §3 ("unknown lease ⇒ protected") that
over-stated the protection an *unreadable* lease state provides and contradicted the code. The rule,
in order:

1. **Retention window first (eligibility floor).** A retired/superseded revision is a reclamation
   candidate only after `retentionMs` has elapsed since it was retired (`retiredAt ?? createdAt`). The
   retention floor is a **mandatory minimum age**, not a guarantee that deletion happens exactly at the
   deadline: eligibility is evaluated whenever a GC pass runs, and that pass is itself scheduled by
   the post-publish path — so an idle tab with no further publications does not thereby reclaim on a
   timer (there is no heartbeat/lease-renewal subsystem; see below).
2. **A live lease always defers, regardless of age.** While `isLeaseLive(...) === true` the revision is
   kept, even if the retention window has elapsed.
3. **After the retention window elapses, an unknown/unreadable/expired lease does NOT block.** If the
   lease state is `'unknown'` (or unreadable) **and** the retention window has elapsed, the revision is
   reclaimable, subject to the structural invariants (active-pointer + ancestor-chain protection) and
   leadership authorization (§2.1, §2.3-F01). An unknown lease is therefore **not** perpetual
   protection: it is bounded by the same time-based floor as any other candidate. This is the
   fail-safe *for readers that never confirm*: a cooperative reader that wants to keep a revision
   readable must hold a **live** lease (or accept that reads past the window may surface
   `REVISION_UNAVAILABLE`).

**No new subsystem.** Nothing in this clarification introduces a heartbeat, a periodic timer, a lease
renewal daemon, or a coordination channel. The only coordination remains the persisted leader epoch
(P06-S1/S2) and the `BroadcastChannel`/Web Locks primitives already in place; lease probing is a
stateless `isLeaseLive` callback supplied by GC's caller.

### 3. Retirement retention and cross-tab lease (Policy decision)

The directive (R1-W02) requires that, **across tabs**, GC never deletes a revision another tab may
still be reading. Two policies were on the table:

- **Policy A — retained lease:** a tab that pins a revision installs a lease it must renew; GC waits
  for lease expiry.
- **Policy B — explicit invalidation:** GC invalidates pinned reads of the retired revision and they
  surface `REVISION_UNAVAILABLE`.

**Decision: B-bounded by A — a bounded retention window, plus a best-effort lease that shortens, but
never lengthens, the safety margin. Neither mechanism is *trusted alone*.**

Concretely:

- **Bounded retention (mandatory, the safety floor).** A retired revision is deleted only after a
  retention window `retentionMs` (default **30 s**, configurable) has elapsed since it ceased to be
  active. This bounds worst-case storage to "active + revisions retired within the window," which is
  the property the N=20 successive-install measurement lacked.
- **Lease (Policy A, best-effort reduction).** Active tabs publish a short-lived, per-revision lease
  (via P06-S1's `BroadcastChannel`/Web Locks coordination — see P06-S1 §W04). GC **may** delete a
  retired revision *earlier* than `retentionMs` only if it can positively confirm **no live lease**
  exists for it. Across the *mandatory* retention window, a live lease always defers deletion. Once
  the window has elapsed, a missing/unknown/expired lease state **no longer protects** the revision —
  it becomes reclaimable (subject to the structural invariants and leader authorization). See the
  **Clarification (SM-V2-ADR014-CLARIFICATION-01)** in §2: "unknown" is not perpetual protection; it
  is bounded by the same time-based floor. Readers that must keep a revision readable past the window
  must hold a live lease.
- **Explicit invalidation (Policy B).** When a retired revision is deleted, any pinned read that still
  targets it fails deterministically with `REVISION_UNAVAILABLE`, and the tab reconciles to the active
  revision (P06-S1 resume path). We do **not** promise that a frozen, crashed, or suspended tab
  releases a lease; that is exactly why the retention floor is time-based and does not depend on
  cooperation.

Rationale: a pure-Policy-A design ("wait for all leases") is unsafe across frozen/crashed tabs (the
directive forbids promising they release leases). A pure-Policy-B design ("delete immediately on
retirement") maximizes reclamation but guarantees the most `REVISION_UNAVAILABLE` churn for healthy
readers. The combination gives a **hard, time-bounded** upper limit on storage while letting
cooperative tabs keep a recently-retired revision readable for a bounded window.

**Multi-tab coordination itself is not implemented here** — it is P06-S1's job (W02/W03/W04). ADR-014
defines the *contract* GC consumes: `isLeaseLive(scope, dataset, revision): boolean | 'unknown'`, and
the `REVISION_UNAVAILABLE` outcome. Until P06-S1 lands, GC runs **time-based retention only**
(`'unknown'` lease ⇒ wait `retentionMs`), which is already correct and safe single-tab.

### 4. Manifest retirement marker (additive)

To compute the retention window and to distinguish `published`/`retired`, add **additively** to the
manifest row (no schema-version bump required; the store is keyPath-based and tolerant):

- `retiredAt?: number` — set when a newer revision becomes active (the publish transaction stamps the
  previous active revision's manifest with `retiredAt` and `publicationStatus: 'retired'`).
- `publicationStatus` is (in the current code) the TypeScript union
  `'staged' | 'published' | 'abandoned'`; this ADR **adds `'retired'`** to that union (a compile-time
  type widening on `StagedManifestRow`/`ManifestRecord`, not a storage/schema-version change — the
  stored value is a plain string and `byActive` already indexes `publicationStatus`, so existing rows
  upgrade in place).

The publish transaction, which already reads the previously-active manifest for the generation CAS,
stamps it retired in the **same transaction** that flips the active pointer — so a crash cannot leave
a revision both active and retired, nor retired-without-marker.

No new store is required. The existing `byActive` index (`[datasetKey, scopeIdentity,
publicationStatus]`) already lets `listManifests` enumerate the dataset's manifests; retired ones
(count bounded by the retention window) are found by scanning them for `publicationStatus ===
'retired'` (or by those with a `retiredAt`).

### 5. New error code

`REVISION_UNAVAILABLE` — added to `DataHubErrorCode`. Thrown when a pinned read targets a revision
that has been `DELETED`. Distinct from `RECORD_NOT_FOUND` (a missing key within a live revision) and
from `STORAGE_CORRUPT` (structural inconsistency). This is a **normal, expected** outcome under
explicit invalidation, not corruption.

### 6. Public surface (gated, additive — no breaking change)

Added to `ScopedHub` (all gate-guarded), and thin re-exports on `IdbStore`/`SnapshotInstaller`:

- `reclaimRetired(ref, opts?): Promise<ReclaimResult>` — run one bounded reclamation pass for
  `(scope, dataset)`. `opts: { retentionMs?, batchSize?, maxBatches?, signal? }`.
  `ReclaimResult: { reclaimedRevisions: DatasetRevision[]; deletedRecordRows: number; deletedNavRows:
  number; deferred: number }`. Idempotent; safe to call at bootstrap and after each publish.
- `listRevisions(ref): Promise<RevisionDescriptor[]>` — diagnostic/observability (state per revision).
- `recover(ref)` is extended to reclaim `ABANDONED` staging rows **and** stale `staging` rows for
  deleted/abandoned staging ids (already partially done), and to kick one reclamation pass.

No existing method changes signature. `getActiveManifest`, `resolveByKeys`, `readPage`,
`streamOrdered`, `readNavProjection` keep their contracts except that pinned reads of a `DELETED`
revision now throw `REVISION_UNAVAILABLE` instead of returning empty (previously they could not hit
this case because nothing was ever deleted).

### 7. Coordination with query/nav snapshot identities

- `nav` projections are revision-scoped; when a revision is `DELETED`, its projections are deleted in
  the same bounded reclamation (key range `navKeyPrefix + revision`), OR by the existing
  `gcNavProjections(db, ref, keepRevision)`. The sparse provider already pins a revision for a
  snapshot; if that revision is reclaimed, re-serving the snapshot surfaces `REVISION_UNAVAILABLE`
  and the provider rebuilds from the active revision.
- Search-index invalidation is P05-W08's concern; GC emits a `revisionsReclaimed` notification
  (P06-S1 channel) so any index pinned to a reclaimed revision is explicitly invalidated rather than
  read stale.

## Consequences

- **Bounded storage:** steady-state storage ≤ active revision + retired revisions within
  `retentionMs`. Repeated full replacements no longer grow without bound (fixes F3).
- **Bounded write amplification:** with retired rows removed, the 2.6× staging inflation (F4)
  disappears once history is reclaimed.
- **Predictable invalidation:** readers get a single, testable error (`REVISION_UNAVAILABLE`) when a
  pinned revision is gone — enabling deterministic tab reconciliation.
- **New failure-injection tests are mandatory** (the existing 317 tests are **not** evidence for GC
  correctness): crash mid-reclaim, reclaim vs concurrent publish, reclaim vs pinned read, reclaim vs
  quota error, multi-tab lease live/expired/unknown, scope isolation, idempotent double-reclaim, and
  "never delete active" under a racing publish.
- GC correctness is **independent of** the incremental-delta redesign (ADR-015): GC operates on whole
  revisions (retired ones), regardless of how the active revision is stored. The two ADRs compose but
  neither depends on the other's implementation landing first.
- P06-S1 owns the multi-tab coordination (leases, notifications, leader); ADR-014 defines only the
  storage-side contract and the time-based floor that is safe without P06.

## Alternatives considered

- **Delete immediately on retirement (pure Policy B).** Rejected: maximizes `REVISION_UNAVAILABLE`
  churn for healthy readers and gives no grace for in-flight snapshot builds.
- **Wait indefinitely for all leases (pure Policy A).** Rejected: unsafe across frozen/crashed/
  suspended tabs; the directive forbids promising such tabs release leases.
- **GC inside the publish transaction.** Rejected: would make the already-O(N) publish transaction
  even larger and longer-blocking, and couples reclamation to every publication.
- **Full-store scan/`clear()` per GC.** Rejected: unbounded main-thread block; violates bounded/
  interruptible requirements.
- **Drop-and-rebuild the DB to reclaim.** Rejected: destroys the active revision and all leases; not
  safe.

## Validation plan (R1-W02 → W04 → V2-GATE-014)

- Unit + failure-injection tests for every invariant in §2 (new file; not counted against 317).
- Multi-tab tests for lease live/expired/unknown and resumed-tab reconciliation (shared with P06-S1).
- 100k qualification (R1-W04) measures: retired-revision bytes over ≥20 consecutive publications
  (must stay bounded), reclaim throughput, interruption recovery, and that P02–P05 consistency tests
  still pass with GC active. No invented PASS thresholds — measured baselines + proposed targets for
  TL, per R1-W04.

## Status / qualification evidence (P05-R1 completion)

Engine implemented in `packages/data-hub/src/storage/` (`reclaimRetired`, `gcNavProjections`,
`recover`, resumable batched deletion). Evidence:

- **Safety + failure-injection:** `gc-failure-injection.spec.ts` (crash-after-publish, concurrent
  GC+delta, snapshot-during-flatten, revocation, repeated recovery) and `gc-adr014.spec.ts`
  (17 tests) pass.
- **Revision-identity safety + liveness (V2-GATE-014 A1):** `gc-revision-identity.spec.ts` (8
  tests) asserts *per-revision* row sets (not aggregate counts) across a 3-deep overlay chain,
  unrelated-retired reclaim + storage shrink, live-lease block-then-free, flatten→origin, superseded
  ancestors, interrupted-then-resumed reclaim, frozen-tab (unknown lease) reclaim after the time
  floor, and expired-pinned-reader `REVISION_UNAVAILABLE`.
- **Ancestor protection:** `gc-active-preserved` (reclaimed=0, view intact across a 3-deep overlay
  chain) and `gc-resumable`, `recover-staging`, `pinned-reclaimed` all pass on **real native
  IndexedDB** in Chromium 147, Firefox 148, **and WebKit 26.4** (`docs/v2/p06/evidence/cross-browser-gc/`,
  18/18 across the three engines).
- **Cross-tab:** `cross-tab-lock` (totalReclaimed=1) and `cross-tab-two-pages` (true two-tab race,
  two distinct connections, reclaimed=1) pass — GC never double-deletes or deletes a live revision.
- **100k scalability:** `docs/v2/p05/P05-R1-100K-PERFORMANCE.md` (read-path/delta) and the V2-GATE-014
  closeout benchmark `evidence/p05-r1-perf/gate014-perf-run.txt` (cold install, 20 successive
  publications with storage stabilization, compaction, GC, interrupted-GC recovery, sparse query
  during publication, main-thread blocking, memory, transaction counts).
- **Full suite:** **418 passed | 10 skipped (428)**, no P02–P05 regressions. All 10 skipped are
  `BENCH`-gated opt-in benchmarks (4 `merge-amplification`, 1 `perf-100k`, 5 `perf-100k-gate014`); no
  correctness test is silently disabled.
- **WebKit:** qualified in a version-matched Playwright container (`mcr.microsoft.com/playwright:v1.59.1-noble`,
  WebKit 26.4); the host-library gap noted earlier is closed for qualification (`evidence/cross-browser-gc/webkit-container.md`).

**Ratification (V2-GATE-014):** The Technical Lead **RATIFIED** this ADR for the bounded
GC-correctness scope at implementation baseline `f23f8b0` — see
`V2-GATE-014-TL-RATIFICATION.md`. The gate is **accepted**; the retained limitations (100k absolute
scalability, native-browser throughput SLA, idle-period reclamation liveness, DEFERRED heartbeat/lease
renewal, and the `SM-V2-P06-LC-01` async-lifecycle corrections) remain open and are not widened by
this ratification.
