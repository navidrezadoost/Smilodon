# P06-S1 — Cross-Tab Coordination Report

- **Directive:** `SMILODON-V2 — P05-R1 …` (Task 3 / `P06_S1_CONTINUE`), building on
  `docs/v2/p06/P06-S1-COORDINATION-CONTRACTS.md`
- **Date:** 2026-12-06
- **Module:** `packages/data-hub/src/sync/cross-tab.ts` (new), `src/access/scoped-hub.ts`
- **Status:** Foundation delivered and qualified. V2-GATE-014 remains **OPEN**.

---

## 1. Scope delivered

`P06-S1-COORDINATION-CONTRACTS.md` defined the contracts but was not implemented. This work delivers
the **coordination foundation** with every dependency injectable (so it is deterministic in tests and
degrades cleanly where a browser lacks an API), and qualifies the lifecycle-critical cross-tab paths.

| Primitive | Purpose | Fallback |
| --- | --- | --- |
| `TabLocks` | Web Locks wrapper: `exclusive` / `shared` / `withLeadership`, non-blocking via `ifAvailable` | pass-through (runs the critical section immediately) when `navigator.locks` is absent |
| `RevisionChannel` | advisory `BroadcastChannel` wrapper: `subscribe` / emit (revision published/retired/reclaimed notifications) | no-op when the factory is null |
| `LeaseRegistry` | local reader leases: `acquire` → release fn, `isLeaseLive(scope, dataset, revision)`, `snapshot` | n/a (in-process) |
| `CrossTabCoordinator` | facade tying the three together | — |
| `createCrossTab` | capability detection returning a coordinator or a degraded one | — |

Exported from `src/sync/index.ts` (and therefore the top-level package via `export * from './sync'`).

### Storage-side gating (`ScopedHub`)

Added gate-guarded, additive methods (ADR-014 §6):

- `reclaimRetired(ref, opts?) : Promise<ReclaimResult>` — gated reclamation pass.
- `listRevisions(ref) : Promise<RevisionDescriptor[]>` — observability.
- `readPageWithStats(ref, rev, {limit, afterKey?, prefix?, scanBudget?, onStats?})` — page read with
  work metrics surfaced.

No existing signature changed.

---

## 2. Tests

### 2.1 Unit — `tests/sync/cross-tab.spec.ts` (15 tests, all pass)

Uses a **fake lock manager** (in-memory mutex per name) and a **fake BroadcastChannel bus** (one
listener list per channel name) so behaviour is deterministic:

- `TabLocks`: exclusive serialization across concurrent callers; `ifAvailable` non-blocking skip;
  `withLeadership` runs the leader body and reports; pass-through degradation when `locks === null`.
- `RevisionChannel`: advisory delivery to subscribers; unsubscribe stops delivery; no-op when the
  factory is null.
- `LeaseRegistry`: live lease reported live; expired lease (injected clock) reported not-live;
  unknown revision fails safe.
- `createCrossTab`: capability detection (locks/channel present or absent).
- Gated `reclaimRetired` / `listRevisions`: locked gate → `AccessDenied`; cross-scope / revoked denied;
  a real reclaim under a live gate preserves the active revision.

### 2.2 Real-browser — cross-tab serialization and two-tab race

Part of `docs/v2/p06/evidence/cross-browser-gc/` (real native IndexedDB, Playwright). Two cases:

- **`cross-tab-lock`**: two reclaimers launched concurrently under the same Web Locks name → only one
  reclaims (`totalReclaimed = 1`), active revision is `r2` and still resolves. PASS on Chromium 147
  and Firefox 148.
- **`cross-tab-two-pages`**: page A seeds r1→r2 (r2 active) in a shared context; page **B (a second
  page, own IndexedDB connection)** performs the reclaim under the lock while page A verifies the
  active view. Result: `reclaimed = 1`, `active = 2`, active still resolves every untouched key,
  `twoDistinctConnections = true`. PASS on Chromium 147 and Firefox 148.

---

## 3. Design notes / safety relationship to ADR-014

- **The time-based retention floor is the cross-tab safety guarantee**, not page cooperation
  (ADR-014 §3): a frozen/crashed/suspended tab cannot be relied on to release a lease, so GC waits a
  bounded `retentionMs` regardless. `LeaseRegistry.isLeaseLive` is the `isLeaseLive` probe ADR-014
  consults; `'unknown'` (no local lease info from another tab) falls back to the time floor — never
  "delete early".
- **Web Locks serialize reclaimers** so two tabs cannot delete overlapping rows concurrently; the
  in-transaction active-pointer guard remains the backstop where Web Locks is unavailable.
- **`BroadcastChannel`** carries advisory revision notifications (published/retired/reclaimed) so a
  tab can proactively drop pins; it is advisory only and never a correctness dependency.

---

## 4. Remaining work (explicit follow-ons, not done here)

1. **Cross-tab lease liveness** via `BroadcastChannel` heartbeats (the `LeaseRegistry` is currently
   local/single-page; cross-tab liveness is the next increment). Safety does not depend on it today.
2. **Wire `reclaimRetired` into the sync coordinator** so a reclaim pass runs after each publish
   (engine + gating + safety are done; scheduling is a wiring task).
3. **Leader election** (`withLeadership` exists; the coordinator does not yet elect a reclamation
   leader across tabs beyond the Web Locks serialization already proven).
4. **WebKit** cross-browser run pending host libs (see main report §6).
