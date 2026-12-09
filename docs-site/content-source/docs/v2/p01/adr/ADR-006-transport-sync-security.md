# ADR-006 / ADR-007 — Transport, Sync & Security

**Status:** ACCEPTED-WITH-CHANGES (P01, ratified `V2-GATE-002`) · **Program:** SMILODON-V2 · **Phase:** P01 Workstream 6
**Gate:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTED_WITH_CHANGES` · **Baseline:** Core 1.24.1 @ `9c43739`

> Covers WS6: host-authenticated transport, Worker Fetch + main-thread streaming, bounded
> queues/backpressure, snapshot-only/ETag/TTL/versioned-delta sync, scope-aware cache,
> coalesced session validation, strict-online vs bounded-offline, and the app rendering
> boundary.

## Context

Data Hub optionally syncs data from a host backend. The transport and sync design must be
secure (no credential leakage, CSP-safe worker), bounded (no unbounded queues), and explicit
about offline behavior. The app (not the library) owns rendering and authorization UI.

## 1. Threat model

| # | Threat | Vector | Mitigation |
|---|---|---|---|
| T1 | **Credential exfiltration** by Data Hub code | Data Hub reading/persisting tokens | **Data Hub never sees credentials.** Host provides an authenticated `fetch`-like transport; Data Hub calls it opaquely. |
| T2 | **XSS via injected content** | Malicious option/label HTML | Data Hub returns **data only**; rendering + sanitization stay in the app/Core (existing `HTMLSanitizer`, P00 ledger). Data Hub never injects DOM. |
| T3 | **CSP bypass / code injection** | `eval`, `new Function`, Blob code in worker | Module worker only; no `eval`/`new Function`/Blob-generated code (avoids P00 `worker-manager.ts` anti-pattern). |
| T4 | **Cross-scope data leak** | Shared cache between tenants/scopes | **Scope-aware cache**: cache keys include scope id; a scope never reads another's entries; scope change flushes or partitions. |
| T5 | **Replay / stale token** | Reused expired session | Host-authenticated transport; **coalesced session validation** with TTL; on invalidation, in-flight requests fail closed. |
| T6 | **DoS via unbounded memory** | Flood of requests/results | **Bounded queues** with explicit backpressure; bounded result pages; cache budgets (ADR-003 D7). |
| T7 | **Tampered sync payload** | MITM / corrupt delta | Transport is host-authenticated (TLS + auth); payload validation on apply (schema + revision monotonicity); ETag confirms identity. |
| T8 | **Silent data loss on offline** | Strict-online misconfigured | Explicit `OfflinePolicy`; bounded-offline refuses reads beyond max staleness (no silent stale serving). |
| T9 | **Main-thread stall** | Heavy fetch/parse on UI thread | **Worker Fetch**; results streamed to main thread in bounded batches. |
| T10 | **Authorization bypass via UI** | App trusts Data Hub to gate | Access gating is app/host responsibility; Data Hub exposes capabilities, never renders or authorizes UI. |

## 2. Transport interface (host-authenticated)

```ts
interface HostTransport {
  /**
   * Authenticated fetch. The host injects credentials; Data Hub never constructs
   * auth headers. Returns opaque bytes/JSON with ETag + status.
   */
  request(req: {
    url: string;
    method: 'GET' | 'POST';
    headers?: Record<string, string>;   // non-auth headers only
    body?: string;
    signal?: AbortSignal;
  }): Promise<{
    ok: boolean;
    status: number;
    etag?: string;
    body: unknown;
  }>;
}
```

- **Worker-side fetch** executes `HostTransport.request` (structured-clone bridge to worker).
- **Main-thread streaming**: worker pushes results in bounded batches (`BoundedQueue`) to the main
  thread; main thread never blocks on full payloads.

## 3. Sync protocol — state diagram

Three supported strategies; selection is per-source.

### 3.1 Snapshot-only (simplest)

```
IDLE ──beginSnapshot──▶ FETCHING ──ok──▶ VALIDATING ──ok──▶ PUBLISHED ──▶ IDLE
                                   └─fail─▶ ERROR ──retry(backoff)──▶ FETCHING
```

### 3.2 ETag / TTL (conditional refresh)

```
IDLE ──refresh──▶ CONDITIONAL(GET If-None-Match:etag)
        ├─ 304 Not Modified ─▶ IDLE (cache still valid; update TTL)
        └─ 200 OK (new etag) ─▶ VALIDATING ──ok──▶ PUBLISHED ──▶ IDLE
```

### 3.3 Versioned delta (incremental)

```
IDLE ──sync──▶ HEAD(baseVersion)
   ├─ serverVersion == baseVersion ─▶ IDLE
   └─ serverVersion >  baseVersion ─▶ FETCH_DELTA(since=baseVersion)
          ├─ ok ─▶ APPLY(monotonic) ─▶ VALIDATE ─▶ PUBLISHED(newRevision) ─▶ IDLE
          └─ gap/mismatch ─▶ FALLBACK_SNAPSHOT (full) ─▶ ...
```

**Invariants:** a delta is applied only if `serverVersion == baseVersion + 1..N` with no gaps;
otherwise fall back to a full snapshot. Applied deltas always produce a **new monotonic
revision** (ADR-002 D3). A failed validation never publishes.

## 4. Offline policy

| Policy | Reads | Writes |
|---|---|---|
| **strict-online** | always live; never serve cache | fail fast when offline |
| **bounded-offline** | serve cache within `maxStalenessMs`, else refuse | queue (bounded) or fail per config |

`mayServeFromCache` (spike) implements the read side; refusal always carries a reason (never
silent staleness).

## 5. Bounded queues / backpressure

- Every queue (result batches, write queue) is `BoundedQueue` with an explicit capacity.
- On full: `backpressure` (caller awaits) for correctness-critical paths; `drop-oldest` only for
  transient telemetry/non-authoritative signals.
- No silent unbounded growth anywhere (T6).

## 6. Scope-aware cache

- Cache keys include `scopeId`; entries never cross scopes.
- On scope change: partition switch (or flush) — no leakage (T4).
- Session validation is coalesced per token with TTL (spike `CoalescedValidator`), so a burst
  does not re-authenticate per request (T5, and avoids thundering herd).

## 7. App rendering boundary

- Data Hub returns **plain data** (records, rows, hits). **The app/Core renders and sanitizes**;
  Data Hub never produces DOM/HTML (T2).
- Access gating and auth UI are the app's responsibility; Data Hub exposes capability/state,
  not authorization decisions (T10).

## Verification — spike (`docs/v2/p01/spikes/ws6-transport/`)

- **BoundedQueue**: capacity honored, `backpressured` on full, `drop-oldest` bounded, drain.
- **CoalescedValidator**: 3 concurrent same-token → 1 validation call; TTL cache hit; re-validate
  after expiry; independent tokens independent.
- **Offline policy**: strict-online never serves cache; bounded-offline within/refuses beyond.
- All compile `tsc --strict` (exit 0); 9/9 tests pass.

## Failure-mode matrix

| Failure | Detection | Response |
|---|---|---|
| Transport auth fails (401/403) | status | fail closed; surface to app; no cache write |
| Network offline | `request` rejects | policy-dependent (strict fail / bounded serve-if-fresh) |
| Delta gap / version mismatch | serverVersion gap | full-snapshot fallback |
| Corrupt payload | schema validation | discard; keep last good revision; error surfaced |
| Session invalidated mid-sync | 401 on a request | abort in-flight, flush token cache, fail closed |
| Queue full (writes) | `isFull` | backpressure (await) or reject with reason |
| Stale cache beyond max staleness | `mayServeFromCache` | refuse read with reason |

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| Data Hub stores/handles auth tokens | T1 credential exfiltration risk; host must own credentials |
| Data Hub renders HTML/DOM | T2 XSS; rendering stays in app/Core with sanitizer |
| Unbounded result queues | T6 DoS / OOM |
| Serve stale cache silently | Violates explicit offline policy; hides staleness |
| Shared global cache across scopes | T4 cross-scope leak |
| Main-thread fetch of full payloads | T9 UI stall; worker fetch + bounded streaming |
| `new Function`/Blob worker | T3 CSP bypass (P00 anti-pattern) |

## Open questions (resolved at gate)

- **Q1 (delta wire format):** **SPLIT (D11, amended).** The full Delta transport envelope
  (JSON-patch vs custom CRDT-lite) is deferred to **P05**. **P02 MUST** establish a durable
  revision and snapshot metadata model so later sync needs no destructive migration. The persisted
  **DatasetManifest** carries: `datasetKey`, `scopeIdentity`, `schemaVersion`, `datasetRevision`,
  `snapshotGeneration`, `integrityMetadata`, `publicationStatus`, and optional opaque
  sync-checkpoint metadata. See §8.
- **Q2 (write-queue durability):** **REJECTED deferral (D12, amended) → MANDATORY P02.** Write-queue
  transactional durability and crash recovery are P02 requirements, not P08. See §8. The in-memory
  queue may be transient (need not persist every in-flight op) but its **recovery semantics** are
  mandatory (ack-after-commit, staged-vs-published split, recovery after worker/tab crash, safe
  abort handling, atomic active-manifest swap, obsolete-generation publish prevention).

## 8. Persisted dataset revision & durability model (P02 requirement — D11 + D12)

This section records what P02 **must** persist and guarantee so that later sync (P05) and
durability acceptance (`V2-P02 — PERSISTENCE_ACCEPTANCE`) are not blocked by schema surgery.

### 8.1 Durable revision identity (from D11)

Every dataset revision is a first-class, persisted, monotonic identity. The atomic unit of
publication is a **DatasetManifest record**, which persists at minimum:

| Field | Meaning |
|---|---|
| `datasetKey` | Logical dataset name (stable across revisions) |
| `scopeIdentity` | Tenant/scope that owns the data (isolation boundary, T4) |
| `schemaVersion` | Integer schema version of the record layout |
| `datasetRevision` | Monotonic integer revision (ADR-002 D3 pinning unit) |
| `snapshotGeneration` | Generation counter used to invalidate obsolete publishes (D12) |
| `integrityMetadata` | Per-chunk + whole-snapshot content hashes, record counts |
| `publicationStatus` | `staged` → `published` (see 8.2) |
| `checkpoint?` | Optional **opaque** sync checkpoint (reserved for P05; stored, not interpreted) |

The schema is designed so P05 can attach delta metadata **additively** (no destructive migration).

### 8.2 Staged vs published & atomic transition (from D12)

- Data is ingested into a **staging area** tagged with a `stagingId`/`snapshotGeneration`.
  Staged rows are NEVER visible to readers.
- Publication is a **single IndexedDB transaction** that flips the active-manifest pointer from
  the previous `datasetRevision` to the newly validated `datasetRevision` and marks the manifest
  `published`. Either the whole transition commits or none of it does — **no partial dataset is
  ever visible.**
- **Acknowledgment rule:** a publication/injest write is acknowledged to the caller **only after**
  the underlying IDB `transaction.oncomplete` fires. Never on `onerror`/`onabort`, never optimistically.
- **Obsolete-generation guard:** if a newer `snapshotGeneration` for the same `(datasetKey,
  scopeIdentity)` has begun publishing, an older generation's commit is rejected (compare-and-swap
  on the active-manifest generation) so a slow/stale writer cannot clobber newer data.

### 8.3 Crash / interruption recovery (from D12)

- On open, any manifest in `staged` whose transaction did not reach `published` is **abandoned**
  and its staged rows garbage-collected (the previous published revision stays active).
- Recovery is deterministic after: worker termination mid-stream, tab crash, failed/aborted IDB
  transactions, and storage-quota errors mid-ingest.
- A queue need not survive reload; but **after reload the store must be in a consistent state**
  (last good published revision, no leaked partial data, no orphaned pinned readers).

### 8.4 Failure-mode matrix (durability)

| Failure | Detection | Response |
|---|---|---|
| IDB transaction aborted mid-publish | `onabort` | roll back; previous revision stays active; ack never sent |
| Worker terminated mid-ingest | staged manifest not `published` at next open | abandon staged + GC; keep last good |
| Tab crash mid-publish | staged manifest remains | same as above |
| Storage quota exceeded mid-ingest | `QuotaExceededError` | abort staged tx; surface `StorageQuotaError`; published data intact |
| Obsolete generation tries to publish | manifest generation CAS fails | reject stale publish; newer wins |
| Malformed record during validation | integrity mismatch | reject snapshot; nothing published |

## P01 status

**Design + spike complete.** Threat model (T1–T10), transport interface, three protocol state
diagrams, offline policy, bounded-queue/backpressure and coalesced-validation semantics proven
by 9/9 tests (strict TS). Wire format **deferred to P05** (delta envelope); **durable revision &
snapshot metadata model and transactional durability/crash-recovery are MANDATORY in P02** (§8).
No production code changed.
