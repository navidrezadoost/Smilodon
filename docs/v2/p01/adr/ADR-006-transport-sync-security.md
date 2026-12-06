# ADR-006 / ADR-007 — Transport, Sync & Security

**Status:** PROPOSED (P01) · **Program:** SMILODON-V2 · **Phase:** P01 Workstream 6
**Gate:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTANCE` · **Baseline:** Core 1.24.1 @ `9c43739`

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

## Open questions

- **Q1:** Delta format (JSON-patch vs custom CRDT-lite) — settle in P02 with real backend;
  spike defines the *protocol states*, not the wire format.
- **Q2:** Write-queue durability across reloads — out of scope for P01; note for P08 sync phase.

## P01 status

**Design + spike complete.** Threat model (T1–T10), transport interface, three protocol state
diagrams, offline policy, bounded-queue/backpressure and coalesced-validation semantics proven
by 9/9 tests (strict TS). Wire format and real transport deferred to P02+. No production code
changed.
