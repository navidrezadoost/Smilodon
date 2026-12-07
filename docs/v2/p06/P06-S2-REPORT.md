# P06-S2 — Leader Failover & Frozen-Tab Recovery Report

- **Directive:** `SMILODON-V2` — Part B `P06-S2_GO`, building on the P06-S1 cross-tab foundation
  (`docs/v2/p06/P06-S1-REPORT.md`, `src/sync/cross-tab.ts`).
- **Date:** 2026-12-07
- **Module:** `packages/data-hub/src/sync/leader.ts` (new), `src/sync/index.ts`,
  `src/storage/schema.ts` (additive `metaLeaderKey`)
- **Status:** Delivered and qualified (unit + real-browser incl. WebKit). V2-GATE-014 remains
  **OPEN** — this report is *implementation validation*, not TL ratification; it does not accept
  the gate.
- **No push / merge / publish performed.** Legacy Core untouched.

---

## 1. Scope delivered

P06-S1 proved short, non-blocking exclusivity (`TabLocks.withLeadership` is a one-shot `ifAvailable`
probe) and left two explicit follow-ons: *leader election* and *GC wiring*. P06-S2 delivers both, and
adds the failure mode P06-S1 did not address: **a frozen tab that still believes it is the leader**.

**No second coordination subsystem is introduced.** P06-S2 reuses the exact P06-S1
`TabLocks` / `RevisionChannel` instances (via `createLeaderCoordinator`) and adds only a lifecycle +
persisted fence on top. Contract CO-1 (coordination never owns persisted data) is preserved: the
persisted fence lives in `meta` and is re-read inside a short transaction; **ADR-014's in-transaction
active-pointer guard remains the ultimate backstop.**

| Component | Purpose |
| --- | --- |
| `LeaderStateMachine` | Explicit lifecycle `follower → candidate → leader → relinquishing → suspended → disposed`, with validated transitions (`LeaderStateError` on illegal moves). Removes the ambiguous "am I the leader?" question. |
| `LeaderEpoch` | Persisted monotonic fencing generation in `meta` (`metaLeaderKey`, additive — **no schema bump**). `read` / atomic read-modify-write `bump` / `validate`. |
| `LeaderCoordinator` | Ties the state machine, the Web Lock, the persisted epoch, the auth epoch (`AccessGate`), and the advisory channel into one lifecycle: `tryAcquireLeadership`, `validate`, `authorizeLeadership`, `relinquish`, `suspend`, `resumeLeadership`, `dispose`. |
| `runLeaderGc` | Leader-gated GC integration point (see §4). |
| `createLeaderCoordinator` | Builds a coordinator from an existing P06-S1 `CrossTabCoordinator` (shares its locks + channel). |

Exported from `src/sync/index.ts` (hence the top-level package via `export * from './sync'`).

---

## 2. Safety model — why a stale leader is harmless

The crux of P06-S2. Browsers may **silently release a Web Lock held by a frozen/backgrounded page**.
P06-S1 treated the `sm:leader` lock as the leader marker; if that lock evaporates while the page is
frozen, the recovering page could believe it still leads and corrupt state.

P06-S2 makes the Web Lock a **hint** and the **persisted epoch the load-bearing fence**:

1. `tryAcquireLeadership` takes the `sm:leader` lock **briefly** (`ifAvailable` probe) and, inside it,
   **atomically bumps the persisted epoch** and records a grant `{tabId, leaderEpoch, authEpoch}`.
   The lock is released immediately — never held across the leader term (P06-S1 W02 rule 1).
2. Every leader-only action must pass `authorizeLeadership()`, which **re-reads the persisted epoch in
   a short transaction** and rejects (`StaleLeadershipError`) if it differs from the granted epoch, or
   if the auth epoch changed (app re-locked → `StaleLeadershipError`); `NotLeaderError` if the state
   machine is not `leader`.
3. A newer leader's takeover bumped the epoch, so the frozen former leader's epoch is **stale** — its
   action is rejected *before* it touches any revision, even if its Web Lock was lost.
4. `suspend()` marks `suspended` (a suspended tab cannot authorize — state machine no longer `leader`);
   `resumeLeadership()` re-validates: epoch still current → back to `leader` (true); epoch advanced or
   auth changed while frozen → `follower` (false), i.e. **fenced**.
5. `relinquish()` bumps the epoch one final time and broadcasts `leader-changed` with an empty leader
   id, so a successor is never confused by a departing leader's stale epoch.
6. Even a fenced-out GC cannot delete the active revision: ADR-014's in-transaction active-pointer
   guard is the final backstop.

Degraded mode (no Web Locks): `TabLocks` degrades to pass-through, but the **persisted epoch still
enforces correctness** (single-tab semantics; two tabs cannot both hold a current epoch).

---

## 3. Unit tests (Node, fake-indexeddb + shared fakes)

Shared coordination fakes (`fakeLockManager`, `fakeChannelBus`, `structuredCloneFallback`) were
promoted into `tests/helpers.ts` and reused.

### 3.1 `tests/sync/leader.spec.ts` — 21 tests, all pass

- **State machine**: legal acquire path; illegal `follower → leader` throws; idempotent same-state;
  `disposed` terminal; transition listener `(next, prev)`.
- **Epoch**: `0` before any bump then strictly monotonic; `validate` true only for the current non-zero
  value; **three concurrent bumpers serialize to distinct increasing values `[1,2,3]`**.
- **Lifecycle**: acquire when free records a grant; a second tab cannot acquire while the marker is
  held (`null`, stays `follower`); `validate` tied to both managed epochs; `authorizeLeadership`
  throws `NotLeaderError` when not leader; `relinquish` bumps epoch, clears grant, announces vacancy
  (observed via a separate channel); `createLeaderCoordinator` shares existing locks + channel.
- **Frozen-tab recovery (core)**: a suspended former leader is fenced out after another tab takes over
  (`resumeLeadership` false, `follower`, grant cleared); a frozen leader whose epoch is unchanged
  resumes to `leader`; **`authorizeLeadership` surfaces `StaleLeadershipError` (`grantedEpoch <
  currentEpoch`) for a lagging leader that still thinks it leads** (missed `leader-changed`); a
  suspended leader `validate()` is false before resume; an auth-epoch change while frozen fences the
  resume.
- **Degraded mode**: leadership correctness via the persisted epoch with `locks: null`; `AccessGate`
  epoch feeds the auth guard (revoke → `validate` false).

### 3.2 `tests/sync/leader-gc.spec.ts` — 5 tests, all pass

Uses a **real** `ScopedHub` / `SnapshotInstaller` (gate unlocked, two publications → first retired):

- Leader runs reclamation; retired revision reclaimed, active preserved.
- Second tab does **not** run GC while another tab leads (`outcome:'not-leader'`, reclaim callback not
  invoked).
- **A frozen former leader whose grant is stale is fenced out of GC** (`outcome:'fenced'`, reclaim
  **never called**, retired revision still present).
- The authorized takeover leader runs GC successfully (reclaims the retired revision).
- Re-lock (auth-epoch change) fences GC.

---

## 4. GC coordination integration (`runLeaderGc`)

`runLeaderGc(coordinator, { reclaim, requireExistingLeadership? })` is the wiring for P06-S1 follow-on
#2. It:

1. acquires leadership if the tab is not already leader (non-blocking; if another tab leads → skip),
2. **fences** via `authorizeLeadership()` (re-reads the persisted epoch + auth epoch),
3. runs `reclaim()` (e.g. `() => hub.reclaimRetired(ref, {retentionMs, isLeaseLive})`),

and returns `{ ran, outcome: 'ran' | 'not-leader' | 'fenced', result? }`. A stale (frozen,
silently-displaced) leader's `reclaim` is **never invoked**. This is the leader half of P06-S1
follow-on #3 (leader election) plus the GC scheduling hook of #2 — without a second subsystem.

---

## 5. Cross-browser qualification (real IndexedDB + Web Locks + BroadcastChannel)

`docs/v2/p06/evidence/cross-browser-leader/` — two **real tabs** sharing one origin, per-case fresh
origin storage, in the version-matched Playwright container (WebKit 26.4, Chromium 147, Firefox 148).

| Case | Asserts |
| --- | --- |
| `leader-acquire` | Persisted epoch ≥ 1 + `validate()` true. |
| `leader-contended` | Second tab blocked by the held `sm:leader` Web Lock (non-blocking probe → `null`). |
| `stale-leader-fenced` | A acquires → B takes over (epoch 1→2) + GC → A fenced (`StaleLeadershipError`, granted 1 vs current 2); B reclaimed exactly the retired rev and preserved active. |
| `frozen-tab-recovery` | A `suspend()` → B takes over → A `resumeLeadership()` false and `state=follower`; A cannot authorize. |

**Result: 12/12 PASS** (4 cases × 3 engines); `webLocks=true` everywhere; `consoleErrors:0`.
WebKit `stale-leader-fenced`: `gcOutcome:"ran"`, `reclaimed:[1]`, `activeRevision:2`,
`activeIntact:true`, `aAttemptsAction.fenced:true` (`grantedEpoch:1`, `currentEpoch:2`).
Machine-readable: `result.json` / `result.txt`; run recipe: `webkit-container.md`.

---

## 6. Full-suite status (Node)

`vitest run` (BENCH off): **444 passed | 10 skipped (454)**, **0 failed** (37 files; 2 skipped files
are BENCH-gated). The 10 skips are the same BENCH-gated opt-ins as V2-GATE-014 closeout (4
merge-amplification + 1 perf-100k + 5 perf-100k-gate014). Delta from P06-S2: **+26** (21 leader +
5 leader-gc).

Typecheck: `tsc --noEmit -p tsconfig.build.json` exits 0.

---

## 7. Commits

| Commit | Contents |
| --- | --- |
| `ffffb2e` | Leader state machine, fencing epoch, coordinator, unit tests; shared fakes; exports. |
| `0cc89c9` | `runLeaderGc` leader-gated GC integration + integration tests. |
| `7d4ed6a` | Cross-browser leader-failover qualification (chromium/firefox/webkit). |

---

## 8. Relationship to V2-GATE-014 / ADR-014 — status

- This work **strengthens** ADR-014's GC safety with explicit leadership: GC passes now require a
  current leadership grant, so a frozen former leader cannot run GC even if its Web Lock was lost.
- **Implementation validation only.** V2-GATE-014 remains **OPEN / PHASE_GATE_PENDING**; acceptance is
  a Tech-Lead ratification decision, not asserted here.
- **Not authorized:** push, merge, publish. Legacy Core frozen; no Legacy Core changes.

## 9. Explicit remaining follow-ons (not done here)

1. **Wire `runLeaderGc` into `SyncCoordinator`'s post-publish hook** (the leader-gated callable is
   done; wiring into the coordinator's publish path is consumers' scheduling).
2. **Cross-tab lease liveness via `BroadcastChannel` heartbeats** (carried over from P06-S1; safety
   does not depend on it — the time-based retention floor remains the guarantee).
3. **TL ratification of V2-GATE-014** (out of scope for an implementation increment).
