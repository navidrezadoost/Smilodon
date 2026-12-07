# P06-S3 post-publication leader-gated GC — cross-browser qualification (incl. WebKit container)

P06-S3 requires verifying the S4 integration — a **committed snapshot publication** whose
post-publish hook runs **leader-gated GC** (`createLeaderGatedGcHook` → `runLeaderGc` →
`reclaimRetired`) — against **real** Web Locks / BroadcastChannel / IndexedDB, across two real tabs
sharing one origin, in every engine. The host cannot launch WebKit (missing `libicu74`/`libxml2`/
`libflite1`), so the matrix runs inside the version-matched official Playwright container (no host
packages modified).

## Version pin

`package-lock.json` pins `playwright@1.59.1`; the matching image is
**`mcr.microsoft.com/playwright:v1.59.1-noble`**. Observed builds:

| Engine | Version |
| --- | --- |
| Chromium | 147.0.7727.15 |
| Firefox | 148.0.2 |
| WebKit | 26.4 (`webkit-2272`) |
| Node (container) | v24.14.1 |

## Command

The harness resolves Playwright/esbuild from `SP6LD_MAIN_REPO` and reads/writes this directory.

```
docker run --rm \
  -v /home/navidrezadoost/Documents/Github/Smilodon:/main:ro \
  -v /tmp/smilodon-p00-verify:/work \
  -v /tmp/smilodon-dh-deps:/tmp/smilodon-dh-deps:ro \
  --network host -w /work \
  -e SP6LD_MAIN_REPO=/main \
  -e SP6LD_BROWSERS=chromium,firefox,webkit \
  -e SP6LD_TIMEOUT=120000 \
  -e NO_PROXY=localhost,127.0.0.1 -e no_proxy=localhost,127.0.0.1 \
  mcr.microsoft.com/playwright:v1.59.1-noble \
  node docs/v2/p06/evidence/cross-browser-pub-gc/run.mjs
```

## Cases (real tabs sharing one origin) — `entry.ts`

Only the *network strategy* is a stub: its `run()` performs a REAL `SnapshotInstaller.install`
(a genuine full-snapshot publish) and reports `committed`, so GC is proven through the real
publication boundary.

| Case | Asserts |
| --- | --- |
| `pub-then-gc` | Leader tab publishes twice (`sync` → post-publish GC). Last GC outcome `ran`; retired revisions after GC = 0; active intact and record count matches the last publish. |
| `follower-no-gc` | While tab A holds the `sm:leader` Web Lock, tab B's committed publication runs post-publish GC → last outcome `not-leader`; the retired revision is NOT reaped. |
| `handoff-pub-gc` | A acquires leadership; B **deliberately takes over** (`tryAcquireLeadership`, epoch bump) then publishes — its post-publish GC reclaims the retiree (`ran`, retired=0, active intact). A, still believing it leads, is fenced by `authorizeLeadership` (`StaleLeadershipError`, granted 1 vs current 2). *(P06-S3-R2: B now takes over explicitly — under the corrected F02 semantics a follower no longer seizes leadership merely to GC, so the handoff must be a real takeover.)* |
| `burst-coalesce` | Many committed syncs on one coordinator coalesce: `passesWhileBlocked === 1` and `passesTotal ≤ 2` (per-identity coalescing; a queued re-run after the blocked pass completes). |
| `follower-released-lock-no-acquire` *(R2/F02)* | A leads, then its acquisition Web Lock is released (leadership persists via epoch). B — a follower with no lock held — runs the post-publish hook → `not-leader`; epoch unchanged (B did NOT acquire), B not leader, retiree NOT reclaimed. |
| `disposal-cancellation` *(R3/F03 — end-to-end)* | Drives disposal THROUGH the real coordinator: a committed publication schedules the GC drainer, which passes the coordinator's OWN `gcController.signal` to the leader-gated hook → `reclaimRetired`. The pass is parked at reclaim entry (inside the drainer); `coord.dispose()` aborts the real signal; on release `reclaimRetired` observes the aborted signal and cancels (`reclaimOutcome:"cancelled"`) with **zero deletions** — the retiree `r1` survives with **all 40 rows** (`r1StillPresent:true`, `r1RowsAfter:40`, `usedCoordinatorSignal:true`, `realSignalAbortedAtEntry:true`). Previously (R2) the case hand-built an `AbortController` and called `reclaimRetired` directly. |
| `boundary-authorization` *(R3/F01 — genuine mid-mutation)* | A leader (epoch E) starts a reclaim pass; `parkAtBatch` replaces `deleteRevisionRecords` with a faithful re-implementation of the production batched delete (one bounded guarded `readwrite` txn per batch) that **parks between batches after ONE committed batch** (`deletedBeforeFence:10`, `batchSize:10`). A second coordinator then takes over (bumps E→E+1); on resume the *next* batch's in-transaction epoch guard throws `StaleLeadershipError`. The pass reports `status:"stale-leader"` (`fencedMidPass:true`), the retiree keeps its `reclaiming` marker (`markerPresent:true`) and is NOT a valid pinned read (`midReadRejected:true`); the current leader (B2) then reclaims it fully (`reclaimedByCurrent:true`, `goneAfter:true`). This fires the fence at a REAL destructive transaction boundary, not at preflight. |

## Suspension / authority-loss mechanism & limitations

The `handoff-pub-gc` case simulates **authority loss / descheduling** — tab B bumping the leader
epoch while tab A's coordinator object remains alive in a still-open page, after which A's next
leader-only action is fenced. This models a **stale leader that lost authority**, but it is **not** a
literal frozen JavaScript event loop: the harness does not suspend A's JS thread. A genuinely frozen
tab would additionally have its Web Lock released by the UA heuristic (notably WebKit), which cannot
be reproduced in-process here. The fencing guarantee this case exercises (epoch + active-pointer
re-read) is the one that matters for safety; the frozen-tab *Web Lock release* path is covered
separately by P06-S2 `frozen-tab-recovery` (`docs/v2/p06/evidence/cross-browser-leader/`).

## Outcome

- **21/21 PASS** (7 cases × 3 engines); `webLocks=true` everywhere; `consoleErrors:0`.
- Every engine: `pub-then-gc` `lastGc:"ran"`, `retiredAfterGc:0`, `activeRevision:2`,
  `liveRecords:40`; `follower-no-gc` `lastGc:"not-leader"`, `retiredPresent:2`;
  `handoff-pub-gc` B `lastGc:"ran"`, `retired:0`, A fenced `grantedEpoch:1`, `currentEpoch:2`;
  `burst-coalesce` `passesWhileBlocked:1`, `passesTotal:2`;
  `follower-released-lock-no-acquire` `lastGc:"not-leader"`, `epochAfterA:1`, `epochAfterB:1`,
  `leaderBIsLeader:false`, `retiredPresent:1`.
- *(R3 strengthened)* `disposal-cancellation` `disposed:true`, `usedCoordinatorSignal:true`,
  `realSignalAbortedAtEntry:true`, `reclaimOutcome:"cancelled"`, `r1StillPresent:true`,
  `r1RowsAfter:40` (nothing deleted, driven through the coordinator's own signal);
  `boundary-authorization` `deletedBeforeFence:10` (a real batch committed BEFORE the fence —
  genuine mid-mutation), `fencedMidPass:true`, `markerPresent:true`, `midReadRejected:true`,
  `reclaimedByCurrent:true`, `goneAfter:true`.

Full machine-readable results: `result.json` / `result.txt`.
