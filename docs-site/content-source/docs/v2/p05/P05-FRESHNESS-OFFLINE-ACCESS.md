# P05-W07 — Freshness, Offline and Access Handling

This workstream composes the coordinator's raw `FreshnessState` into the **decisions a consumer
needs** at read time, and makes the trigger scheduler offline-aware. All of it is pure,
framework-free and DOM-free; the host injects the clock and reports connectivity transitions.

## Freshness view (`src/sync/freshness.ts`)

`assessFreshness(input)` is a pure function over orthogonal inputs — the raw `FreshnessState`, the
clock, the **access status** (from the `AccessGate`), the **connectivity**, and the offline policy —
and returns a `FreshnessView` with a single `servability` verdict:

| servability | meaning |
|---|---|
| `fresh` | committed data is within the refresh TTL / staleness window |
| `stale-served` | stale past the TTL but `bounded-offline` still permits serving (within `maxStalenessMs`) |
| `stale-refused` | must not be served (past the window, or `strict-online` with no validation) — **never silent-stale** |
| `empty` | nothing committed yet |
| `access-blocked` | scope locked/revoked — never servable, never syncable (invariant #4) |

`ageMs` is measured from `lastSynchronizedAt` (commit or no-change). `stale = ageMs > (ttlMs ?? maxStalenessMs)`.
`canSync = access === 'authorized' && connectivity === 'online'`.

- **Access wins over freshness:** a locked/revoked scope is `access-blocked` regardless of age
  (invariant #4). `accessStatus(gate, scope)` is the single source of truth (`authorized`,
  `locked`, `revoked`).
- `FreshnessMonitor` holds connectivity state, exposes `view(state)`, and fires `onReconnect` only
  on an `offline → online` transition so the host can kick `SyncTriggerScheduler.onOnline()`.

## Offline trigger gating

`SyncTriggerScheduler` accepts an `isOnline?: () => boolean` predicate (default: always online).
When offline, `interval` / `sse` / `manual` / `initial` triggers are **dropped** (recorded as
`reason: 'offline'`, surfaced via `onSkipped`) instead of attempted, so a dead network is not
hammered. The `online` cause is always allowed through — that is the reconnect itself.

## Test map (P05-W07 — `tests/sync/freshness.spec.ts`)

| ID | Requirement | Test |
|---|---|---|
| FO-01 | fresh within TTL | assessFreshness "serves fresh…" |
| FO-02 | bounded serves within window, refuses past it | "bounded-offline serves…refuses…" |
| FO-03 | strict-online refuses stale as authoritative | "strict-online never serves…" |
| FO-04 | nothing committed → empty | "nothing committed → empty" |
| FO-05 | locked/revoked never servable/syncable | "locked/revoked is never…" |
| FO-06 | lastError surfaced | "a failed sync leaves lastError…" |
| FO-07 | accessStatus from gate | accessStatus suite |
| FO-08 | monitor over real coordinator: empty→fresh→stale-served→refused | "reports empty before…" |
| FO-09 | revoke → access-blocked → rearm → fresh | "goes access-blocked…" |
| FO-10 | connectivity + onReconnect edge | "reflects connectivity…" |
| FO-11 | offline drops triggers; reconnect passes | "drops interval/sse/manual…" |
