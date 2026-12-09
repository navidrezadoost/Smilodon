# ADR-013 — Synchronization Coordinator

- **Status:** Accepted (P05-W01); validated by P05-W08/W09 conformance, performance and cross-engine evidence.
- **Program:** Smilodon 2.0, P05 — Synchronization, Revision Consistency and Recovery
- **Directive:** `V2-P05` (approval `V2-GATE-012`)
- **Date:** 2026-12-06
- **Module:** `packages/data-hub/src/sync/`

## Context

P02 gave Data Hub durable, atomically-published snapshots keyed by a monotonic revision and a
generation. P03 added a search runtime; P04 added a sparse viewport provider over persisted
navigation projections. All of those assume the active dataset is fixed for a given revision.

P05 must answer: **how can the locally persisted dataset change over time without corrupting its
revision identity, navigation indexes, selected records, or active queries?**

A collection of unrelated timers and HTTP requests cannot provide that. We need a genuine
synchronization state machine that guarantees revision consistency across records, navigation, and
search — and that never lets a partially applied change become the active dataset.

## Decision

Introduce a **`SyncCoordinator`** owned by Data Hub (`@smilodon/data-hub`), framework-free, DOM-free,
and zero-`@smilodon/*` dependent. It provides:

1. **A deterministic state machine** (`SyncStateMachine`).
2. **Single-flight execution** within the Hub per synchronization identity.
3. **A pluggable policy strategy** (the five P05-W02 policies).
4. **Access gating** with epoch fencing.
5. **Cancellation** and **idempotent disposal**.

### Synchronization identity

A synchronization identity is the triple:

```
ScopeIdentity + DatasetKey + DatasetDefinitionVersion
```

- Two definition versions of the same dataset/scope are **different** identities (a schema change is
  a different synchronization problem) but share the same physical storage namespace.
- Single-flight and freshness are tracked per identity (`syncIdentityKey`).

### State machine

```
idle ──check──▶ checking ──(changes)──▶ downloading ──▶ applying ──▶ publishing ──▶ idle
  │               │                         │              │             │
  │               └──(no-change/304)──▶ idle│              │             │
  │                                         └── network ─▶ backoff ──▶ checking
  └── access denied / revoked (any) ──▶ access-blocked ──(settled)──▶ idle
  (any) ──dispose──▶ disposed  (terminal)
```

Transitions are validated against an explicit **allow-list** (`TRANSITIONS`); an illegal transition
throws rather than silently corrupting the observable state. All transitions are **observable** via
`onTransition(fn)` with a monotonic sequence number and optional reason.

**Network state is separate from committed dataset state.** `checking`/`downloading` describe the
network attempt; a new revision is only *committed* when the strategy reaches `publishing` and
returns a commit outcome, at which point the coordinator advances the registry and returns
`kind: 'committed'`. A completed HTTP request alone never yields a commit.

### Handled conditions (explicit)

| Condition | Behavior |
| --- | --- |
| Successful synchronization | `committed` result after publication ack. |
| No-change validation | `no-change` result (e.g. HTTP 304). |
| Concurrent requests (same identity) | Single-flight: share one in-flight promise. |
| Cancellation (`AbortSignal`) | Settle as `failed` code `SYNC_CANCELLED`; no commit. |
| Network interruption | Retryable (`SYNC_NETWORK`/`TRANSPORT_FAILED`) → `backoff` → retry up to `maxRetries`, else `SYNC_BACKOFF_EXHAUSTED`. |
| Authorization denial | `access-blocked` state + result; no strategy run (or no commit if revoked mid-sync). |
| Invalid server response | Strategy throws `SyncProtocolError` → `failed`. |
| Revision conflict | Strategy throws `SyncRevisionConflictError` → `failed`. |
| Quota failure | Strategy surfaces `STORAGE_QUOTA_EXCEEDED` → `failed`. |
| Worker termination | Strategy surfaces `WORKER_FAILED`/retryable → retried or failed. |
| Application disposal | In-flight attempts cancelled; `sync()` rejects with `SyncDisposedError`. |

### Invariants

1. **Single-flight** within the Hub for identical synchronization identities.
2. **No concurrent publication of incompatible revisions** — publication is serialized per identity
   by single-flight + the generation CAS in the persistence layer (W04).
3. **No lost cancellation or scope revocation** — the coordinator checks the epoch before honoring
   any result and the strategy must call `checkAccess()` before staging and before publish.
4. **Idempotent disposal** — `dispose()` is safe to call many times; terminal `disposed`.
5. **Explicit separation of network vs committed state** — see above.

### Access gating & epoch fencing

- `sync()` checks `AccessGate.allows(scope)` before running any strategy.
- The authorization epoch observed at attempt start is captured; if the epoch changes (re-auth) or
  the gate is revoked before the result is honored, the coordinator reports `access-blocked` and does
  **not** advance the committed revision.
- Strategies receive `ctx.checkAccess()` which fails closed on revoke/epoch change.

### Freshness observability

`freshness(identity)` exposes the committed revision, last synchronized/validated timestamps,
`refreshInProgress`, `stale`, `lastError`, and `authorized` (P05-W07 builds on this).

### Error taxonomy additions

`SYNC_PROTOCOL`, `SYNC_REVISION_CONFLICT`, `SYNC_CHECKPOINT_INVALID`, `SYNC_GAP`, `SYNC_CANCELLED`,
`SYNC_ACCESS_BLOCKED`, `SYNC_NETWORK`, `SYNC_BACKOFF_EXHAUSTED`, `SYNC_DISPOSED` (see `errors.ts`).

## Consequences

- Synchronization logic is centralized, deterministic, and testable without real timers/network
  (strategy and `sleep` are injected).
- The five policies (W02) are strategies; the coordinator is policy-agnostic.
- P06 multi-tab leader election can layer on top: the coordinator already provides single-flight per
  Hub instance and relies on the persistence generation CAS (W04) for cross-instance fencing, so P05
  does not depend on P06's future Web Locks for current data integrity.

## Alternatives considered

- **Independent per-policy timers/requests** — rejected: no single-flight, no shared state machine,
  no epoch fencing, hard to make revision-consistent.
- **Push all policy logic into the coordinator** — rejected: conflates coordination with protocol; the
  strategy boundary keeps the five policies independently testable.
- **Rely on P06 for fencing** — rejected by directive R4; P05 must be correct immediately.

## Validation (P05-W08 / W09)

This decision is backed by acceptance-grade evidence:

- **Conformance:** `P05-CONFORMANCE-MATRIX.md` maps the four phase invariants to 24 closed criteria
  (`SYNC-01…24`) and to executable tests that assert **both** the `SyncResult` and the committed
  persistent state (`conformance.spec.ts`, `storage-integrity.spec.ts`). Sync suite 151 tests; full
  data-hub suite 317 tests, all passing.
- **Performance:** `P05-PERFORMANCE-RESULTS.md` — real browser, native IDB, D12-ack wall-clock. 5k/50k
  characterized; 100k reported as a scalability limit. Two characterized follow-up candidates: O(N)
  delta application and no old-revision GC (not fixed under P05; scheduled by TL).
- **Cross-engine:** `P05-W09-REPORT.md` §4 — Chromium 147, Firefox 148, WebKit 26.4 all pass checks
  E1–E7 (install-publish, delta-atomic, conflict, generation-fence, partial-not-active, recovery,
  tombstone), each asserting committed state.
- **Regression:** full vitest + typecheck regression green (W09).

No claim in this ADR depends on a P06 feature; the generation CAS in the W04 publish transaction
provides the required cross-instance fencing today.
