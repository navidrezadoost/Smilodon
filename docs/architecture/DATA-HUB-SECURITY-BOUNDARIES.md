# Data Hub Security Boundaries

**Status:** Normative boundary description for `@smilodon/data-hub`. It describes what Data Hub
enforces and — more importantly — what it does **not** enforce. It is derived from the implemented
source in `packages/data-hub/src/` and the consumer manual in `packages/data-hub/README.md` (§6, §8).

**Directive:** TL-SMILODON-PRODUCT-HARDENING-001.

The single sentence to carry away: **Data Hub is a client-side data runtime with a locked-by-default
local access gate. It is not an authorization server, not an encryption layer, and not a defense
against same-origin script.**

---

## 1. Threat model in one table

| Boundary | Enforced by Data Hub? | Who owns it | Where proven in source |
|---|---|---|---|
| Credential custody (tokens, cookies, auth headers) | **No** — never sees them | Host application | `transport/transport.ts` (`HostTransport.headers` is non-auth only) |
| Server-side authorization (per-request) | **No** | Host server + host transport | `sync/host-transport-backend.ts` (401/403 → `SyncAccessBlockedError`) |
| Client-side session drop (logout / lock / revoke / cross-scope) | **Yes** (fail-closed) | Data Hub `AccessGate` | `access/access-gate.ts` |
| Authorize-at-start, re-check-at-commit (TOCTOU) | **Yes** | Data Hub `captureAuthorization` + installer | `access/operation-authorization.ts`, `storage/installer.ts` |
| Same-origin JavaScript / XSS | **No** | Host application CSP + browser | Not a Data Hub boundary |
| Data at rest (IndexedDB) | **No** — not encrypted | Host / browser / OS | `storage/idb-store.ts` stores records as given |
| Corruption / truncation detection | **Yes** (non-cryptographic) | Data Hub integrity helpers | `storage/integrity.ts` (`fnv1a32`, `digestChunk`, `digestChunks`) |
| Tamper resistance / authenticity of bytes | **No** (digests are not signatures) | Host (TLS + server re-validation) | `storage/integrity.ts` doc comment |
| Server validator (ETag) as truth | **No** — ETag is a cache validator, not integrity proof | Host server | `packages/data-hub/README.md` §6.5 |
| Cross-tab coordination | **Advisory** (Web Locks hint + persisted epoch fence) | Data Hub `cross-tab.ts`, `sync/leader.ts` | `sync/cross-tab.ts`, `sync/leader.ts` |
| Worker code execution (CSP) | **Yes** — static ES module worker by URL, no `eval`/`Blob` | Data Hub worker packaging | `worker/worker-entry.ts`, `worker/worker-url.ts` |
| Resource bounds (queue, bytes, page sizes) | **Yes** | Data Hub transport/config | `transport/bounded-queue.ts`, `transport/stream-downloader.ts`, `config.ts` |
| Stale/freshness policy | **Yes** — never silent-stale | Data Hub coordinator/bootstrap | `sync/freshness.ts`, `bootstrap.ts` |

---

## 2. Credentials never enter Data Hub

Data Hub **never constructs auth headers and never sees credentials**.

- `HostTransport` receives a `HostRequest` whose `headers` are **non-secret** only (e.g.
  `x-dataset-definition`, `if-none-match`). The host adds `Authorization` itself, typically from a
  `CredentialProvider = () => string | null | Promise<string | null>` it owns.
- The module worker (`worker/worker-entry.ts`) **never receives credentials**. If a host permits
  worker fetches, they are bridged from the main thread through the host transport; if the host
  forbids worker fetches, the main thread streams and the worker only persists chunks.
- A `401`/`403` from the host transport is surfaced as `SyncAccessBlockedError` and the coordinator
  **fails closed** — no publication. Data Hub does not refresh tokens or retry with new creds.

> Consequence: rotating, scoping, or revoking credentials is entirely a host concern. Data Hub's
> only response is to stop serving when the host tells it access was blocked, or when the host calls
> `gate.lock()` / `gate.revoke()`.

---

## 3. The access gate is a local session-drop detector, not authorization

`AccessGate` (`access/access-gate.ts`) is **locked by default** and holds a monotonic `epoch`.

- `unlock(scopeIdentity, epoch)` must be called by the host **after its backend authorizes**, with a
  strictly increasing epoch.
- A locked, revoked, stale-epoch, or cross-scope request throws **before any storage is touched**:
  `AccessDeniedError`, `RevokedError`, `ScopeMismatchError`.
- `revoke()` (logout) makes every read fail closed; the gate cannot be unlocked again until
  `rearm(scope, greaterEpoch)`.
- `allows(identity)` is the non-throwing probe; `assertAccess(identity)` throws.

**What this does NOT do:**

- It does **not** authenticate a user. A same-origin script can call `gate.unlock(...)` itself —
  the gate is code running in the same realm as the attacker.
- It does **not** protect against same-origin JavaScript, XSS, a compromised dependency, or a
  malicious browser extension. Mitigation for those is the host's CSP, trust in bundled code, and
  the browser's origin model.
- It does **not** authorize server requests. **The server must re-authorize every request.**

The gate's job is *fail-closed behavior on session transitions*: it guarantees that after logout
or a scope change, cached data is not served until the host explicitly re-arms with a new epoch.

---

## 4. Authorize-at-start, re-check-at-commit (`SEC-01`)

Long-running publish/destructive operations capture the authorization they began under
(`captureAuthorization(gate, scopeIdentity) → OperationAuthorization`) and **re-validate it inside
the atomic transaction** at the durable-commit boundary.

- `OperationAuthorization.isCurrent()` / `assertCurrent(phase)` check that the gate is still
  unlocked for the same scope at a fresh epoch.
- If the grant was locked, revoked, replaced, expired (`maxGrantAgeMs`), or re-scoped mid-run, the
  commit **aborts** and the active revision is unchanged (reported `access-obsolete`).
- `ReclaimAuthorization` extends the same fencing to destructive GC: a stale leader epoch cannot
  reclaim, and the in-transaction active-pointer guard remains the ultimate backstop.

This closes the classic TOCTOU gap — a check made before a slow download does not authorize the
write that happens after it. It still assumes the gate itself is trustworthy (see §3).

---

## 5. Integrity digests are corruption checks, not cryptography

`storage/integrity.ts` provides:

- `fnv1a32(...)` — a 32-bit FNV-1a digest;
- `digestChunk(chunk)` / `digestChunks(chunks)` — per-chunk and aggregate digests;
- `stableStringify(...)` — deterministic serialization used for digest inputs.

**Properties and limits:**

- These detect **accidental corruption and truncation** (a bit flip, a truncated chunk, a torn
  write). They do **not** resist a deliberate attacker: FNV-1a is non-cryptographic and trivially
  forgeable.
- The aggregate digest is **not** a server validator and **not** an ETag.
- If you need authenticity, verify a cryptographic signature/hash over the server response **in
  your host transport** (e.g. SubtleCrypto SHA-256 against a trusted manifest) before handing bytes
  to Data Hub. Data Hub does not claim to do this.
- An `ETag` is a **cache validator**, not integrity proof; a weak ETag in particular says nothing
  about byte identity. See README §6.5.

---

## 6. Storage is unencrypted by default

IndexedDB stores records **as given**. Data Hub does not encrypt at rest, does not manage keys, and
does not scrub records from browser storage on `revoke()` beyond refusing to serve them through the
gate.

- At-rest encryption (if required by your threat model) is a **host/browser responsibility**.
- `revoke()` stops reads; **it does not delete cached records**. Use the retention/reclaim APIs
  (`hub.reclaimRetired(...)`) if you need to purge on logout, and understand that browser storage
  may retain deleted data until compaction.
- Scope isolation is by **key prefix** (`datasetKey + scopeIdentity`), not by a separate database or
  encryption domain. Two tenants in one browser share one IndexedDB database; the gate and key
  partitioning keep them apart at the API level, not at the storage-engine level.

---

## 7. Cross-tab coordination is advisory plus a persisted fence

Multiple tabs of the same origin share IndexedDB. Data Hub uses three cooperating mechanisms
(`sync/cross-tab.ts`, `sync/leader.ts`):

1. **`TabLocks`** — a thin wrapper over `navigator.locks` (Web Locks) for short, non-blocking
   exclusivity. The Web Lock is a **hint**; it is released immediately after a leadership decision
   and is not held across network I/O.
2. **`RevisionChannel`** — a `BroadcastChannel` wrapper emitting **advisory** hints (new revision,
   lease heartbeat). If `BroadcastChannel` is unavailable it is a no-op; resume-time reconciliation
   is the safety net.
3. **`LeaseRegistry`** — best-effort pin leases consumed by GC. `'unknown'` lease state always
   falls back to the time-based retention floor (fail-safe). A lease never lengthens retention.

The **load-bearing fence** is the persisted, monotonic **leader epoch** in `meta`. A tab must hold
the current epoch to act as leader; a frozen/suspended former leader presents a **stale epoch** and
its leader-only actions (e.g. GC) are rejected. The in-transaction active-pointer guard is the
ultimate backstop, so even a fenced-out GC cannot delete the active revision.

**Assumption:** all tabs of an origin run the same trusted code. Cross-tab channels are
*same-origin* and therefore readable/writable by any script on that origin — they are coordination
hints, not a security boundary.

---

## 8. Workers are CSP-safe

- Data Hub's module worker is a real ES module loaded **by URL** (`dist/worker.mjs`), not a `Blob`,
  and uses **no `eval` / `new Function`**. See `worker/worker-entry.ts` and `worker/worker-url.ts`.
- The worker owns IndexedDB access and (where the host permits) bridged fetches so the main thread
  never materializes full datasets.
- The worker **never receives credentials**; it receives structured-clone-safe payloads only.
- Consumers should serve `worker.mjs` from their own origin (or an allowed `worker-src` origin) and
  keep a CSP that permits `worker-src 'self'` without `unsafe-eval`.

---

## 9. Resource bounds and fail-closed reads

- **Bounded queues and byte budgets** (`transport/bounded-queue.ts`,
  `transport/stream-downloader.ts`) bound memory during streaming and support `AbortSignal`.
- **No empty-success masking**: a denied read rejects with a typed error; adapters surface it via
  `onError` and never render it as "no items". A locked/revoked tenant cannot be mistaken for an
  empty dataset.
- **Never silent-stale**: under `strict-online`, cached data is never served as authoritative
  without a network check; `offlinePolicy` / `maxStalenessMs` are explicit host choices, and
  `bootstrap` refuses (`'refused'`) rather than serving stale data silently.

---

## 10. What a host must still do

1. **Authorize every server request** — the gate is not server auth.
2. **Own credentials** — resolve them in your `HostTransport`; never pass them to Data Hub APIs or
   the worker.
3. **Adopt a CSP** — `worker-src 'self'`, no `unsafe-eval`; treat same-origin XSS as a full
   compromise of the gate and cache.
4. **Verify authenticity if needed** — use cryptographic checks in the transport; treat FNV-1a
   digests as corruption checks only.
5. **Encrypt at rest if required** — IndexedDB is unencrypted and shared per origin.
6. **Purge on logout if required** — `revoke()` stops reads, it does not erase data; use reclaim.
7. **Treat cross-tab coordination as advisory** — rely on the epoch fence and active-pointer guard,
   not on Web Locks being held.

---

## 11. Source index

| Concern | File |
|---|---|
| Access gate (lock/revoke/rearm, epoch) | `packages/data-hub/src/access/access-gate.ts` |
| Authorize-at-start, re-check-at-commit | `packages/data-hub/src/access/operation-authorization.ts` |
| Gate-enforced hub facade | `packages/data-hub/src/access/scoped-hub.ts` |
| Integrity digests (FNV-1a) | `packages/data-hub/src/storage/integrity.ts` |
| Storage transactions / schema | `packages/data-hub/src/storage/idb-store.ts`, `schema.ts` |
| Snapshot install + reclaim fencing | `packages/data-hub/src/storage/installer.ts` |
| Host transport + 401/403 fail-closed | `packages/data-hub/src/sync/host-transport-backend.ts` |
| Cross-tab locks / channel / leases | `packages/data-hub/src/sync/cross-tab.ts` |
| Leader epoch fence | `packages/data-hub/src/sync/leader.ts` |
| Worker entry / URL resolution | `packages/data-hub/src/worker/worker-entry.ts`, `worker-url.ts` |
| Bounded queue / stream download | `packages/data-hub/src/transport/bounded-queue.ts`, `stream-downloader.ts` |
| Freshness / never-silent-stale | `packages/data-hub/src/sync/freshness.ts` |

Consumer-facing manual: `packages/data-hub/README.md` §6 (transport & backend), §8.1 (access gate),
§8.11 (authorization fencing), §8.12 (known limits & host boundaries).
