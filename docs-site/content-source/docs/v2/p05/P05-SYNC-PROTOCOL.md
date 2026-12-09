# P05 — Synchronization Wire Protocol (P05-SYNC-PROTOCOL)

**Status:** normative for `@smilodon/data-hub` sync (P05-W03).
**Related:** ADR-013 (SyncCoordinator), ADR-006 (host-owned auth / transport), ADR-010.

This document specifies the versioned JSON wire contracts exchanged between Data Hub and a
synchronization server, the HTTP status semantics, the pagination/checkpoint invariants, and the
validation rules that guarantee the P05 invariants. It is implemented by:

- `src/sync/protocol.ts` — constants, wire shapes, validators;
- `src/sync/host-transport-backend.ts` — `HostTransportBackend` (HTTP status → domain mapping);
- `src/sync/mock-backend.ts` — deterministic `MockSyncBackend` (testing entrypoint `sync/testing.ts`).

---

## §A — Identity separation

These five values are **distinct** and MUST NOT be conflated or assumed equal:

| Value | Owner | Meaning |
|---|---|---|
| `protocolVersion` | wire | Schema version of the payload (`PROTOCOL_VERSION = 1`). |
| `datasetRevision` | server | Authoritative monotonic dataset revision. Advances a published revision. |
| `snapshotGeneration` | server | Snapshot generation for fencing/GC; independent of `datasetRevision`. |
| `cursor` (checkpoint) | server | Opaque incremental cursor; round-tripped verbatim by the client. |
| `etag` | server | HTTP representation validator (possibly **weak**). |

**ETag is not an integrity proof.** An ETag matching never proves the bytes are uncorrupted and
never substitutes for comparing `datasetRevision`. Integrity is established separately by the
installer's digest metadata at publish time.

Sync identity is the triple `ScopeIdentity + DatasetKey + DatasetDefinitionVersion`; two definition
versions of the same dataset are different synchronization problems sharing one storage namespace.

---

## §B — Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/datasets/{scope}/{dataset}/snapshot` | Full snapshot (also used for conditional GET). |
| GET | `/datasets/{scope}/{dataset}/changes` | Incremental change interval (paginated). |
| GET | `/datasets/{scope}/{dataset}/delta` | Versioned delta since a base revision. |

`{scope}` and `{dataset}` are URL-encoded. The host supplies the base URL and **all**
authentication; Data Hub never constructs auth headers or sees credentials (ADR-006 T1/T10).

### Request headers (non-auth)

- `x-dataset-definition` — the dataset definition version (readiness/identity).
- `x-sync-since` — the checkpoint cursor to fetch changes from.
- `x-sync-cursor` — the page cursor when continuing a paginated interval.
- `if-none-match` — conditional GET validator (conditional-snapshot only).
- `x-dataset-revision` — the local base revision (versioned-delta).

---

## §C — HTTP status semantics

| Status | Meaning | Backend result |
|---|---|---|
| `200` | A body (snapshot / changes page / delta / no-change). | Parsed per `type` discriminator. |
| `304` | **Not Modified** — only for a conditional GET. | `ConditionalResponse.not-modified`. |
| `401` | Authorization required/invalid. Host authenticates. | Throws `SyncAccessBlockedError` (never bypassed). |
| `403` | Forbidden. | Throws `SyncAccessBlockedError` (fails closed). |
| `409` | Conflict / gap. | `resync-required`. |
| other non‑2xx | Protocol/network failure. | Throws `SyncProtocolError`. |

**304 is never "no change" for an incremental endpoint.** An incremental endpoint signals
"nothing since this checkpoint" with a `200` + `{ "type": "no-change" }` body (an
**application-level** outcome). The two are distinct response kinds (`not-modified` vs `no-change`).

---

## §D — Response bodies (all carry `protocolVersion` + `type`)

### Snapshot — `type: "snapshot"` (FULL replacement)

```json
{
  "protocolVersion": 1,
  "type": "snapshot",
  "datasetRevision": 42,
  "chunks": [{ "index": 0, "records": [{ "key": "a", "value": { } }] }],
  "toCursor": "opaque-checkpoint"
}
```

Installing a snapshot **replaces all** rows for the dataset. `datasetRevision`, `chunks`, and each
record `key` are required; a malformed snapshot is a `SyncProtocolError`.

### Incremental changes — `type: "changes"` (NOT a snapshot)

```json
{
  "protocolVersion": 1,
  "type": "changes",
  "intervalId": "iv-7",
  "fromCursor": "c-42",
  "targetRevision": 43,
  "ops": [
    { "op": "upsert", "key": "a", "value": { }, "opId": "o1" },
    { "op": "delete", "key": "b", "opId": "o2" }
  ],
  "hasMore": false,
  "toCursor": "c-43"
}
```

- `op: "delete"` is an **explicit tombstone** — deletions never "disappear" by absence.
- A non-terminal page (`hasMore: true`) MUST carry `nextCursor`.
- A terminal page (`hasMore: false`) MUST carry `toCursor` (the checkpoint it commits as).
- `intervalId` and `fromCursor` MUST be identical across every page of one interval.

Applied as a **delta** (`applyDelta`) onto the current committed revision, never as a replacement.

### No-change — `type: "no-change"` (application-level; NOT 304)

```json
{ "protocolVersion": 1, "type": "no-change", "toCursor": "c-42" }
```

### Resync — `type: "resync-required"`

```json
{ "protocolVersion": 1, "type": "resync-required", "reason": "checkpoint too old" }
```

The caller must fall back to a full snapshot.

### Versioned delta — `type: "delta"`

```json
{
  "protocolVersion": 1,
  "type": "delta",
  "baseRevision": 42,
  "targetRevision": 43,
  "ops": [{ "op": "upsert", "key": "a", "value": { } }],
  "toCursor": "c-43"
}
```

`baseRevision` MUST equal the local committed revision or the caller resyncs.

---

## §E — Pagination & checkpoint consistency

1. The first request sends `x-sync-since: <committed cursor>` and **no** `x-sync-cursor`.
2. Each subsequent request sends `x-sync-cursor: <nextCursor>` from the prior page.
3. Every page of an interval MUST share the same `intervalId` and `fromCursor`; the client verifies
   this and, on a mismatch, recovers via a full snapshot.
4. **A page is never a commit.** The client accumulates all pages and applies the whole interval in
   **one** atomic `applyDelta`. The checkpoint advances to the terminal `toCursor` **only** after the
   interval publishes successfully.
5. If the server switches response kind mid-interval, omits a required cursor, or exceeds the client
   page bound, the client recovers via a full snapshot (never a partial apply).

---

## §F — Validation (fail explicitly)

Every response is validated against its shape. Malformed/ambiguous responses throw
`SyncProtocolError` and are **never** interpreted as a successful synchronization:

- wrong/missing `protocolVersion` → `SyncProtocolError`;
- missing discriminator → `SyncProtocolError`;
- missing required fields (`datasetRevision`, `intervalId`, `fromCursor`, `reason`, …) → `SyncProtocolError`;
- invalid op discriminators → `SyncProtocolError`;
- non-terminal page without `nextCursor`; terminal page without `toCursor` → `SyncProtocolError`;
- a 304 without a locally-usable representation → treated as recovery (full snapshot), not success.

---

## §G — HostTransportBackend

`HostTransportBackend` adapts the host `HostTransport` to the protocol-agnostic `SyncBackend`:

- Preserves host-owned authentication (no token refresh, no auth headers).
- Propagates the `AbortSignal` to every request; rejects immediately if already aborted.
- Maps statuses per §C and parses bodies per §D, surfacing structured domain errors.
- Does **not** run a state machine — the `SyncCoordinator` owns lifecycle (ADR-013).

Scope revocation (§W12): a `403` fails closed; and even after a successful `200`, the policies
re-check `checkAccess()` immediately before the atomic publish, so a scope invalidated mid-sync
prevents publication.

## §H — MockSyncBackend

Deterministic (no real clock/timers), scriptable per method/pages, records call history, honors
cancellation. Exposed only via `sync/testing.ts`. It satisfies the same `SyncBackend` contract as
`HostTransportBackend` (verified by the WP-14 equivalence tests).

---

## §I — Contract test map (P05-W03)

| ID | Requirement | Test |
|---|---|---|
| WP-01 | Snapshot schema validated | `protocol.spec.ts` snapshot suite |
| WP-02 | Conditional 304 → not-modified | `host-transport-backend.spec.ts` |
| WP-03 | 304 without local representation | `policies.spec.ts` conditional-snapshot |
| WP-04 | Changes expose upserts + tombstones | `protocol` + `host-transport-backend` |
| WP-05 | Paginated interval cursor consistency | `protocol` + `host-transport-backend` + `policies` |
| WP-06 | Duplicate incremental delivery deterministic | `mock-backend.spec.ts` |
| WP-07 | Version gap / version mismatch fails | `protocol` + `host-transport-backend` |
| WP-08 | Missing/malformed metadata fails explicitly | `protocol` + `host-transport-backend` |
| WP-09 | Invalid page cannot advance checkpoint | `protocol` changes suite |
| WP-10 | Cancellation terminates stream consumption | `mock-backend.spec.ts` |
| WP-11 | 401 delegates to host auth | `host-transport-backend.spec.ts` |
| WP-12 | Scope revocation prevents publication | `mock-backend.spec.ts` + `policies.spec.ts` |
| WP-13 | Interrupted response leaves committed data unchanged | `mock-backend.spec.ts` |
| WP-14 | Mock & transport-backed satisfy equivalent contracts | `mock-backend.spec.ts` |

---

## §J — Change notifications (SSE) and triggers (P05-W06)

A server MAY push a change notification over Server-Sent-Events so the client reconciles sooner
than its polling interval. **A push is a hint, never the data.** The authoritative revision always
arrives via the sync protocol (§A–§F) and is only committed through the `SyncCoordinator`.

### §J.1 Event stream

- Event name: `dataset-change`.
- `data:` is a JSON object:

  ```json
  { "event": "revision-changed" | "deleted",
    "scopeIdentity": "tenant-a",
    "datasetKey": "customers",
    "revision": 42 }
  ```

- `parseChangeNotification(raw)` validates fail-closed: any malformed JSON, unknown `event`,
  missing field, non-integer/negative `revision` throws `SyncProtocolError`. A bad push is dropped
  (counted as `malformed`), never forwarded to a trigger.
- `ServerSentNotifications` wraps a host-injected `EventSourceLike` (data-hub is DOM-free; the host
  supplies the browser `EventSource` or a Node polyfill). It filters each push against the
  `AccessGate` **before** delivery: a push for a scope that is not currently authorized is dropped
  (invariant #4). `close()` is idempotent.

### §J.2 Trigger scheduler

`SyncTriggerScheduler` decides *when* to call `coordinator.sync(identity)`:

- **Causes:** `manual`, `interval`, `online`, `sse`, `initial` (`syncOnStart`).
- **Single-flight:** all causes funnel through the coordinator's single-flight map, so a burst of
  pushes/interval/manual/online triggers collapses into one in-flight sync (no burst download).
- **Access pre-filter:** before requesting sync the scheduler checks the `AccessGate`; a trigger
  for a revoked/locked scope is dropped (`onSkipped('access-blocked')`), never sent (invariant #4).
- **No eager work:** a trigger never rebuilds search/nav; it only reconciles. Consumers subscribe to
  `RevisionChangedSignal` (see `observeRevisionOnCommit`) and invalidate lazily when the active
  revision advances — a `no-change` poll fires nothing.
- **Deterministic:** the timer is injected (`schedule`/`cancel`, default `setTimeout`); tests drive
  the clock and await `scheduler.settled()`.

### §J.3 Contract test map (P05-W06)

| ID | Requirement | Test (`triggers.spec.ts`) |
|---|---|---|
| TR-01 | Notification payload validated fail-closed | SSE parsing suite |
| TR-02 | Authorized push delivered; revoked-scope push filtered | SSE delivery suite |
| TR-03 | Malformed/non-string push dropped | "reports malformed pushes…" |
| TR-04 | Burst of triggers → one in-flight sync | "collapses a burst…" |
| TR-05 | Unauthorized trigger starts no sync | "drops triggers…" |
| TR-06 | Stale-after-revoke push starts no sync | "drops a stale-after-revoke…" |
| TR-07 | Unknown-dataset push is a recorded no-op | "a push for an unknown dataset…" |
| TR-08 | Interval polls only `auto` targets on injected clock | "fires on the injected clock…" |
| TR-09 | Push → real delta commit → `RevisionChangedSignal` fires once; no-change re-poll is inert | "an SSE push drives a real delta sync…" |
| TR-10 | Revocation mid-flight → no publish (invariant #4) | "a push whose scope is revoked mid-flight…" |
