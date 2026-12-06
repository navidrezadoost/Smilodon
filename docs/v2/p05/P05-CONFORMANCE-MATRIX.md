# P05 — Synchronization Conformance Matrix (P05-CONFORMANCE-MATRIX)

**Status:** normative for P05-W08 conformance evidence.
**Related:** P05-SYNC-PROTOCOL (§A–§J), ADR-013, P05-FRESHNESS-OFFLINE-ACCESS.

This document is the traceability spine for P05. It does three things:

1. Restates the **four P05 phase invariants** and maps each to the module(s) that enforce it and the
   conformance test(s) that prove it, asserting **both** the public `SyncResult` **and** the committed
   persistent state.
2. Enumerates a stable, closed set of **24 conformance criteria (`SYNC-01` … `SYNC-24`)**. Each ID is
   anchored to a normative `MUST` in `P05-SYNC-PROTOCOL.md` (§A–§J), an ADR-013 invariant, or a
   `WP-*`/`TR-*` contract row — none are invented ad hoc. Each row names the implementing module and
   at least one executable test.
3. Records the **mandatory W08.1 contract check**: the incremental-since policy treats
   `changes` (upserts + tombstones) distinctly from a full `snapshot` and never applies a page as a
   replacement (see §5).

> **Assertion rule (W08.2).** A conformance test MUST NOT pass on "returned success" alone. Every
> scenario asserts the public `SyncResult` (`kind`, `via`, counts) **and** independently inspects the
> committed persistent state (`store.getActiveManifest`, `streamOrdered`, nav projections). A returned
> `committed` whose rows did not land is a failure, not a pass.

---

## 1. The four P05 phase invariants

| Inv | Statement | Enforced by | Conformance tests |
|---|---|---|---|
| **#1** | No partially-applied sync becomes the active dataset. | `SnapshotInstaller.install` / `applyDelta` → single atomic `publishDelta`; `IncrementalSincePolicy` accumulates the whole interval and applies once on the terminal page. | `delta-apply.spec.ts`, `conformance.spec.ts` (SYNC-05, 07, 13, 14, 20) |
| **#2** | No active query silently combines records/nav/search from incompatible revisions. | `RevisionTracker` / `IncompatibleRevisionError` / `assertConsistentRevisions`; `RevisionChangedSignal` invalidation. | `revision-consistency.spec.ts`, `conformance.spec.ts` (SYNC-16, 17, 18, 21, 22) |
| **#3** | No deletion disappears (tombstones + checkpoint ordering). | `op: "delete"` tombstones; `applyDelta` delete set; committed checkpoint only on terminal page. | `delta-apply.spec.ts`, `policies.spec.ts`, `conformance.spec.ts` (SYNC-08, 09, 12, 15) |
| **#4** | No sync task publishes protected data after the authorization scope is invalidated. | `AccessGate` epoch + `checkAccess()` pre-publish; coordinator epoch fence; SSE gate-filtered delivery; scheduler access pre-filter. | `policies.spec.ts`, `coordinator` (access-blocked), `triggers.spec.ts`, `conformance.spec.ts` (SYNC-02, 03, 19, 23, 24) |

---

## 2. Conformance criteria `SYNC-01` … `SYNC-24`

Grouped by invariant; each row cites its normative source.

### Invariant #1 — atomicity (no partial apply)

| ID | Criterion | Source | Module | Test |
|---|---|---|---|---|
| SYNC-01 | A full snapshot install is atomic: a crash/interruption mid-stream leaves the previous committed revision active and zero new rows. | ADR-013 inv #2; PROTOCOL §D snapshot | `storage/installer.ts` (`install`) | `delta-apply.spec.ts` crash suite; `conformance.spec.ts` SYNC-01 |
| SYNC-05 | A `changes` interval is applied in **one** `applyDelta` and produces exactly **one** new revision, regardless of page count. | PROTOCOL §E.4 | `policies` (`IncrementalSincePolicy`) | `policies.spec.ts`; `conformance.spec.ts` SYNC-05 |
| SYNC-07 | The checkpoint advances to the terminal `toCursor` **only after** the interval publishes; a failed/atypical interval advances no checkpoint. | PROTOCOL §E.4/§E.5 | `policies`, `installer.applyDelta` | `conformance.spec.ts` SYNC-07 |
| SYNC-13 | An `applyDelta` whose `baseRevision` ≠ active revision is rejected (`SyncRevisionConflictError`) and changes nothing. | PROTOCOL §D (delta) | `storage/installer.ts` (`applyDelta`) | `delta-apply.spec.ts`; `conformance.spec.ts` SYNC-13 |
| SYNC-14 | A response-kind switch mid-interval (changes→snapshot), missing required cursor, or malformed page recovers via a **full snapshot** (never a partial apply). | PROTOCOL §E.5, §F | `policies` | `conformance.spec.ts` SYNC-14 |
| SYNC-20 | Interrupted/truncated response leaves committed data byte-for-byte unchanged and revision unadvanced. | PROTOCOL §I WP-13 | `mock-backend`, `installer` | `conformance.spec.ts` SYNC-20 |

### Invariant #2 — revision consistency (no mixed-revision reads)

| ID | Criterion | Source | Module | Test |
|---|---|---|---|---|
| SYNC-16 | A record/nav/search read tagged with a revision ≠ active throws `IncompatibleRevisionError` (no silent mix). | PROTOCOL §A; ADR-013 inv #5 | `sync/revision-consistency.ts` | `revision-consistency.spec.ts`; `conformance.spec.ts` SYNC-16 |
| SYNC-17 | `assertConsistentRevisions` rejects a set of observations that span more than one active revision. | ADR-013 inv #5 | `sync/revision-consistency.ts` | `revision-consistency.spec.ts`; `conformance.spec.ts` SYNC-17 |
| SYNC-18 | On commit, `RevisionChangedSignal`/`observeRevisionOnCommit` fires exactly once per advance; a `no-change` poll fires nothing. | PROTOCOL §J.2 | `sync/triggers.ts`, `revision-consistency.ts` | `triggers.spec.ts`; `conformance.spec.ts` SYNC-18 |
| SYNC-21 | Search and navigation projections built at revision R remain tagged R and are not served as active after the active revision advances past R. | PROTOCOL §A; ADR-010 | `hub` nav/search projections + `RevisionTracker` | `conformance.spec.ts` SYNC-21 |
| SYNC-22 | Two definition versions of one dataset are distinct sync identities sharing one storage namespace without cross-contamination. | PROTOCOL §A (identity triple) | `sync/types.ts` (`syncIdentityKey`, `refSyncIdentityKey`) | `conformance.spec.ts` SYNC-22 |

### Invariant #3 — deletions never disappear

| ID | Criterion | Source | Module | Test |
|---|---|---|---|---|
| SYNC-08 | `op: "delete"` is an explicit tombstone; the row is removed from the committed revision (not "absent by omission"). | PROTOCOL §D changes | `installer.applyDelta` | `policies.spec.ts`; `conformance.spec.ts` SYNC-08 |
| SYNC-09 | Upserts and tombstones in one interval are both reflected: upserted keys present with new value, deleted keys unresolvable. | PROTOCOL §D changes | `policies`, `installer` | `conformance.spec.ts` SYNC-09 |
| SYNC-12 | Duplicate/redelivered incremental delivery is deterministic (re-applying an already-committed interval is a no-op or idempotent, never a divergence). | PROTOCOL §I WP-06 | `mock-backend`, `policies` | `mock-backend.spec.ts`; `conformance.spec.ts` SYNC-12 |
| SYNC-15 | A "no-change" incremental outcome (`200 {type:"no-change"}`) is distinct from `304` and neither advances the revision nor drops pending deletions. | PROTOCOL §C, §D no-change | `policies`, `host-transport-backend` | `policies.spec.ts`; `conformance.spec.ts` SYNC-15 |

### Invariant #4 — access-scope fencing (no post-revocation publish)

| ID | Criterion | Source | Module | Test |
|---|---|---|---|---|
| SYNC-02 | A revoked/locked scope yields `access-blocked` and publishes nothing, even if the backend would succeed. | ADR-013 (access gating); PROTOCOL §G | `coordinator`, `AccessGate` | `policies.spec.ts`; `conformance.spec.ts` SYNC-02 |
| SYNC-03 | An epoch change (re-auth) between attempt start and honour prevents publication (`access-blocked`), committed revision unadvanced. | ADR-013 (epoch fence) | `coordinator` | `coordinator`/`conformance.spec.ts` SYNC-03 |
| SYNC-19 | A scope invalidated **mid-flight** (after a successful `200`, before publish) fails closed at the pre-publish `checkAccess()` and publishes nothing. | PROTOCOL §G (§W12) | `policies` (`checkAccess`) | `policies.spec.ts`; `conformance.spec.ts` SYNC-19 |
| SYNC-23 | An SSE push for a non-authorized scope is dropped before delivery (invariant #4); a malformed push is counted `malformed`, never forwarded. | PROTOCOL §J.1 | `sync/sse-notifications.ts` | `triggers.spec.ts`; `conformance.spec.ts` SYNC-23 |
| SYNC-24 | The trigger scheduler starts **no** sync for a revoked/locked/offline scope (`onSkipped`), and a burst collapses to one in-flight sync. | PROTOCOL §J.2 | `sync/triggers.ts` | `triggers.spec.ts`; `conformance.spec.ts` SYNC-24 |

### Cross-cutting correctness

| ID | Criterion | Source | Module | Test |
|---|---|---|---|---|
| SYNC-04 | Every response is validated against its shape; malformed/ambiguous responses throw `SyncProtocolError` and are never treated as success. | PROTOCOL §F | `sync/protocol.ts`, `host-transport-backend` | `protocol.spec.ts`; `conformance.spec.ts` SYNC-04 |
| SYNC-06 | Conditional-GET `304` → `no-change` (no install); `304` without a locally-usable representation recovers via full snapshot. | PROTOCOL §C, §F | `policies` (`ConditionalSnapshotPolicy`) | `policies.spec.ts`; `conformance.spec.ts` SYNC-06 |
| SYNC-10 | `HostTransportBackend` and `MockSyncBackend` satisfy the same `SyncBackend` contract (WP-14 equivalence). | PROTOCOL §H | `host-transport-backend`, `mock-backend` | `mock-backend.spec.ts`; `conformance.spec.ts` SYNC-10 |
| SYNC-11 | HTTP status mapping: `401`/`403` → `SyncAccessBlockedError` (fail closed, never bypassed); `409` → `resync-required`; other non-2xx → `SyncProtocolError`. | PROTOCOL §C | `host-transport-backend` | `host-transport-backend.spec.ts`; `conformance.spec.ts` SYNC-11 |

---

## 3. ADR-013 coordinator invariants

| ADR inv | Statement | Test |
|---|---|---|
| #1 | Single-flight within the Hub for identical identities. | `coordinator` single-flight suite |
| #2 | No concurrent publication of incompatible revisions (single-flight + generation CAS). | `delta-apply.spec.ts`, `conformance.spec.ts` SYNC-01/13 |
| #3 | No lost cancellation or scope revocation (epoch checked before honour; `checkAccess()` before stage/publish). | `conformance.spec.ts` SYNC-03/19 |
| #4 | Idempotent disposal. | `coordinator` dispose suite |
| #5 | Explicit separation of network vs committed state (result reports both). | `conformance.spec.ts` — every scenario asserts both |

---

## 4. Error taxonomy coverage

`SYNC_PROTOCOL`, `SYNC_REVISION_CONFLICT`, `SYNC_CHECKPOINT_INVALID`, `SYNC_GAP`, `SYNC_CANCELLED`,
`SYNC_ACCESS_BLOCKED`, `SYNC_NETWORK`, `SYNC_BACKOFF_EXHAUSTED`, `SYNC_DISPOSED` (`src/errors.ts`).
Each is raised by at least one conformance test and surfaces as a `failed`/`access-blocked`
`SyncResult` (or a typed rejection) — never silently swallowed.

---

## 5. Mandatory W08.1 contract check — `changes` vs `snapshot`

**Confirmed against `IncrementalSincePolicy.applyChangeInterval`:**

- `changes` responses (upserts **and** deletes/tombstones) are treated as a **delta**, applied via
  `applyDelta` onto the current committed revision — **never** as a full replacement.
- A full `snapshot` response mid-interval is a distinct kind; the policy recovers onto the snapshot
  path rather than splicing it into the delta.
- Page consistency is enforced: every page of an interval must share `intervalId` and
  `fromCheckpoint`; a mismatch triggers full-snapshot recovery.
- The whole interval is accumulated and applied **atomically** in one `applyDelta` at the terminal
  page; `toCheckpoint` is committed only after that publish succeeds.

This is exercised directly by `conformance.spec.ts` SYNC-05/07/08/09/14, each asserting the
`via: 'delta'` result **and** the committed rows/checkpoint.
