# P06-S1 — Cross-Tab Coordination Contracts (W01–W04)

- **Phase:** P06-S1 — Cross-Tab Coordination Foundation
- **Program:** Smilodon 2.0
- **Directive:** `V2-GATE-013` → cross-tab foundation authorized (design + contracts first; implementation
  coordinates with R1-W02/W03 via ADR-014/ADR-015).
- **Date:** 2026-12-06
- **Status:** W01–W04 contracts defined. Implementation tracks the R1 remediation (see §Execution).
- **Related:** ADR-013 (sync coordinator), ADR-014 (revision lifecycle + GC), ADR-015 (incremental
  storage), P05-R1-ROOT-CAUSE-ANALYSIS.
- **Scope note:** This file defines the **coordination contract**. It does not itself ship a running
  coordinator binary; the storage-side safety is guaranteed **without** P06 (GC's time-based retention
  floor in ADR-014), and P06 adds efficiency + correctness-of-notification on top.

## Why this exists

Multiple browser tabs (and workers) share one IndexedDB origin. When tab A publishes a new revision,
tab B must: learn about it (notification), validate it against authoritative state (not trust a
message), reconcile any pinned reads, and not fight tab A over leadership or GC. P05 already provides
**single-flight per Hub** and a **generation CAS** in the publish transaction (ADR-013 §W04); those
fence *data* integrity today. P06 adds the **coordination layer** so tabs behave as one logical client
without introducing a new data owner.

## W01 — Coordination ownership model

**The coordination layer never owns persisted data. IndexedDB remains the single source of truth.**

| Concern | Owner | Notes |
| --- | --- | --- |
| Persisted records/manifests/nav | **IndexedDB (via `IdbStore`/`SnapshotInstaller`)** | Authoritative. Never fronted by an in-memory cache that can diverge. |
| Who drives synchronization | **Elected sync leader tab** (per scope+dataset+definitionVersion identity) | Followers do not run the sync loop; they react to committed revisions. |
| Revision notifications | **`BroadcastChannel`** (advisory) + **IDB re-read** (authoritative) | A message is a *hint*; the receiver MUST verify against IDB. |
| Authorization invalidation | **`AccessGate`** locally; epochs are per-tab | A revoked tab fails closed locally; revocation is not "transmitted" as trusted state — each tab re-checks. |
| Retired-revision reclamation | **Any tab holding the GC lock** (normally the leader) | Reclamation is IDB-only and lease-gated (ADR-014 §3). |
| Tab resume / stale reconciliation | **Each tab, on `visibilitychange`/`pageshow`/`focus`** | Compares its pinned revision to the active pointer; reconciles. |
| Worker / connection lifecycle | **Owning tab** closes its `IdbStore` on unload; `versionchange` handler already closes (P02) | |

**Invariant CO-1:** any decision that affects durable state (publish, reclaim, flatten) is made by
exactly one tab at a time (the lock holder) **and** re-validated against IDB inside the persistence
operation. Coordination reduces wasted work and races; it is **never** the thing that makes data safe
— the in-transaction CAS does.

## W02 — Web Locks + publication fencing

### Locks (namespaced, per scope+dataset)

Use `navigator.locks` with names derived from the sync identity (`scopeIdentity┆datasetKey┆defVersion`):

| Lock | Mode | Held across | Purpose |
| --- | --- | --- | --- |
| `sm:leader:<identity>` | **exclusive** | the sync leader's tenure (renewed while alive) | single sync leader per identity |
| `sm:publish:<identity>` | **exclusive, short** | only the publish transaction | serialize publications across tabs |
| `sm:gc:<identity>` | **exclusive, short** | one reclamation/flatten batch window | serialize GC/flatten with publish |
| `sm:read:<identity>` | **shared** | a pinned read only if the read may outlive a lease window | lets GC know a read is in progress (advisory to the lease) |

**Rules (directive W02):**
1. **Never hold a long-lived lock across a download.** `sm:leader` is a leadership *marker* kept alive
   by periodic renewal, not an exclusive lock held during network I/O; the download runs unlocked.
   Only `sm:publish` (and `sm:gc`) are held, and only for the **duration of one bounded persistence
   operation** (the publish transaction / one reclaim batch).
2. **Release on cancel/dispose.** Every lock acquisition uses `{ signal }` and is released in a
   `finally`; `dispose()`/`AbortSignal` aborts the acquisition or pending operation (no orphaned lock).
3. **Stale-generation protection.** Acquiring `sm:publish` is **not** authorization to publish. Inside
   the publish transaction the code re-reads the active pointer and applies the existing **generation
   CAS** (`StaleGenerationError`) and, for deltas, the **baseRevision CAS**
   (`SyncRevisionConflictError`). An **expired leader cannot overwrite a successor's publication**:
   even if it somehow acquires the lock late, the committed-generation guard rejects the stale write.
4. **Recovery after tab close / suspend / worker terminate.** Web Locks are released automatically by
   the browser when a holding tab closes or is terminated (this is the browser's guarantee, and the
   reason we prefer Web Locks over hand-rolled lease tables for *leadership*). After a leader is lost,
   followers race for `sm:leader`; the winner **must** re-validate against IDB (re-read active manifest)
   before assuming it is current — it may have missed publications.
5. **Explicit behavior without Web Locks.** If `navigator.locks` is unavailable, coordination degrades
   to: **no extra serialization beyond the in-transaction CAS**. This remains **correct** (single-
   writer-per-committed-revision is enforced by the CAS) but less efficient (possible duplicate sync
   attempts). The feature-detection result is exposed (`coordination: 'web-locks' | 'degraded'`) so the
   host can surface it. **Web Locks is never required for data integrity.**
6. **A lock alone is insufficient.** Explicitly: acquiring `sm:publish`/`sm:gc` never substitutes for
   validating the expected active-manifest **generation** and the **auth epoch** *inside* the
   persistence op before publishing/reclaiming. GC additionally treats the lease as advisory (ADR-014).

### Publication fencing (the load-bearing guarantee)

```
withLock('sm:publish', identity, { signal }, async () => {
  // inside ONE IDB transaction:
  //   assert activeGeneration === expected   (StaleGenerationError)
  //   assert baseRevision === active (delta) (SyncRevisionConflictError)
  //   assert gate.allows(scope) && epoch unchanged   (else abort; no commit)
  //   write changed rows + manifest + active pointer + generation
});
```
- The lock **reduces** contention; the **CAS inside the transaction is what prevents a stale leader
  from overwriting a successor**. Both are present.
- Epoch check: if the tab's auth epoch changed or was revoked while waiting for the lock, the
  transaction is **not** performed (fail closed → `access-blocked`).

## W03 — BroadcastChannel notification (advisory, verified)

Channel name: `sm:revisions:<originScope>` (one per scope; messages carry `datasetKey`).

Message shapes (all **advisory hints**, never authority):

```
{ type: 'revision-committed', datasetKey, revision, generation, originTabId, at }
{ type: 'revisions-reclaimed', datasetKey, revisions: number[], at }
{ type: 'leader-changed',     datasetKey, leaderTabId, at }
{ type: 'access-invalidated', scopeIdentity, epoch, at }   // hint only; each tab re-checks gate
```

**Rules (directive W03):**
1. **Verify before use.** On `revision-committed`, the receiver does **not** trust `revision`; it
   **re-reads the active manifest from IDB** and only then updates query state. If the IDB active
   revision differs from the message, IDB wins.
2. **Reconcile on resume.** On `pageshow`/`visibilitychange(visible)`/`focus`, every tab compares its
   pinned revision(s) to the IDB active pointer and reconciles (follows the active revision, or
   surfaces `REVISION_UNAVAILABLE` for a reclaimed pinned revision and rebuilds).
3. **Do not assume frozen tabs receive messages.** A frozen//suspended tab may miss all
   notifications; **resume-time reconciliation (rule 2) is the safety net**, not message delivery.
4. **BroadcastChannel is not authoritative commit evidence.** A message never *proves* a commit; only
   the committed IDB state does. (This mirrors "a completed HTTP request never yields a commit" in
   ADR-013.)

Required tests (W03):
- 2 tabs syncing simultaneously (CAS + publish lock → no duplicate/lost commit).
- Leader crashes during download (lock auto-released; follower takes over; re-validates).
- Leader terminates *before* publish (no commit; new leader starts clean).
- New leader takeover (stale leader cannot overwrite; generation CAS rejects).
- Follower misses a message (resume reconciliation still converges).
- Old tab holds a stale `QuerySnapshot` pinned to a reclaimed revision → `REVISION_UNAVAILABLE` +
  rebuild to active.
- Concurrent GC + old-revision access (lease/retention protects; deterministic outcome).
- Logout invalidates scope (gate revoke; fail closed; no sync under revoked scope).
- Scope change while suspended (resume detects scope mismatch → does not read old scope's data).
- Repeated leader turnover → **no duplicate publish** (each publish fenced by CAS).

## W04 — Coordination with GC (single retention + invalidation contract)

The single contract shared by GC (ADR-014) and the coordinator:

| Element | Contract |
| --- | --- |
| Lease | `isLeaseLive(scope, dataset, revision): boolean \| 'unknown'`. A live lease **protects** a retired revision from early deletion. `'unknown'`/throwing ⇒ **treated as protected** (wait the retention floor). |
| Retention floor | Time-based (`retentionMs`, ADR-014). GC deletes a retired revision only when `now - retiredAt ≥ retentionMs` **and** lease is not live. |
| Invalidation | Deleting a retired revision publishes `revisions-reclaimed`; any tab pinned to it gets `REVISION_UNAVAILABLE` on next access and reconciles. |
| Lock | GC runs under `sm:gc` (exclusive) so concurrent GC passes and flattens don't collide; GC never runs inside `sm:publish`. |

**Rules (directive W04):**
1. **One retention/invalidation contract** — both GC and the coordinator use the same
   `isLeaseLive` + `retentionMs` + `revisions-reclaimed` definitions (no divergent policy).
2. **No unsafe deletion on a missing advisory.** If the lease/notification channel is unavailable,
   GC **must not** delete based on absence of a message; it waits the retention floor. (Absence of
   evidence is not evidence of absence.)
3. **No dependence on an indefinitely responsive tab.** GC never blocks on a tab that may be frozen/
   crashed; the retention floor is the bound.
4. **No hidden retention of all revisions.** GC does not keep every revision "just in case"; it keeps
   active + within-window retired only.
5. **Deterministic `REVISION_UNAVAILABLE`** — the only outcome for a reclaimed pinned revision.
6. **Atomic active-manifest protection** — the active revision is protected by the in-transaction
   active-pointer re-read (ADR-014 INV-1); coordination merely schedules GC, it never authorizes
   deleting the active revision.
7. **Explicit resumed-tab recovery** — a resumed tab that finds its pinned revision reclaimed rebuilds
   to the active revision (W03 rule 2/3).
8. **Dependency honesty.** If full multi-tab GC qualification depends on later P06 work, this document
   **records that dependency** and reclamation stays **conservative** (time-based floor, lease treated
   as advisory) until the P06 implementation lands. It does not over-claim.

## Execution / dependency (honest status)

- **Available now (P05-R1), no P06 needed:** storage-side safety — time-based retention floor,
  in-transaction active-pointer guard, generation + base CAS, `REVISION_UNAVAILABLE`. GC implemented
  under ADR-014 runs correctly **single-tab** and **safely (conservatively) multi-tab** without Web
  Locks or BroadcastChannel.
- **P06-S1 adds (after its implementation):** leader election (avoids duplicate sync work), publish/GC
  lock serialization (less contention), and the notification channel (faster follower reaction).
- **Qualification tie-in:** R1-W04's "multi-tab shared 100k" workload depends on P06-S1 implementation;
  until then, GC qualification uses the conservative single-tab + conservative multi-tab path and
  records the dependency rather than claiming full multi-tab evidence.

## Out of scope / non-goals

- The coordination layer does not own or cache persisted data (CO-1).
- No promise that frozen/crashed/suspended tabs release leases (ADR-014 §3).
- No dependence on `BroadcastChannel` delivery for correctness.
- Web Locks is optional for data integrity (degraded mode is correct).
