# D1 — Integrated multi-browser lifecycle qualification

A **real-browser** qualification of the shipped `@smilodon/data-hub` bundle (`dist/index.mjs`)
against **real IndexedDB**, **real Web Locks** (`navigator.locks`) and **real `BroadcastChannel`**
— not `fake-indexeddb`/fakes — at **N = 100,000 records**. It drives the full **sync → GC →
leadership** lifecycle and **asserts correctness at every stage** (not merely that the workload
completes). It runs on **Chromium, Firefox and WebKit** so a genuine cross-engine result is the norm.

## Run

```
npm run build            # produces dist/index.mjs (the artifact under test)
npm run qualify:100k     # starts a static server, runs Playwright, stops
```

Select engines with `QUALIFICATION_BROWSERS` (default: all three):

```
QUALIFICATION_BROWSERS=chromium node qualification/run.mjs
QUALIFICATION_BROWSERS=chromium,firefox,webkit node qualification/run.mjs
```

- `PLAYWRIGHT_{CHROMIUM,FIREFOX,WEBKIT}_EXECUTABLE` — optional per-engine binary overrides.
- `PORT` — static-server port (default `5178`).
- `run.mjs` starts the static server in-process, launches Playwright via
  `node_modules/.bin/playwright`, and stops the server on exit (port is released). Playwright's
  `webServer` probing is intentionally not used; the runner owns the server lifecycle.
- Require the matching engine binaries: `npx playwright install --with-deps chromium firefox webkit`.

Each engine runs as its own Playwright project (serial, `workers: 1`) so timings are not
contaminated by cross-engine contention. A per-engine record is written to
`test-results/qualification-<project>.json` for the release report.

## Stages (each asserts correctness, not just completion)

| # | Stage | What it does and asserts |
|---|-------|--------------------------|
| 1 | `coldInstall` | Publish a 100k snapshot; verify integrity `recordCount === N` and the active pointer. |
| 2 | `pageAccess` | First 100-record page + random deep cursor seeks resolve the **exact** expected keys. |
| 3 | `navIndexConstruction` | Build + persist a 100k nav projection; verify `totalOptions`/`eligibleOptions`/`keysByOrdinal`/`groupCount`, and that the off-thread build equals the sync build. |
| 4 | `successivePublications` | 6 overlay deltas (net −6 records) then a **full republish** of the live state; verify the active pointer advances monotonically and the whole old chain (1 base + 6 overlays = **7**) is retired. The full republish is what makes the retired chain genuinely reclaimable — after deltas alone every retired revision is an *ancestor* of the active revision and is correctly protected by the overlay-chain rule. |
| 5 | `heartbeatLease` | A lease written by tab A is observed live by peer tab B, then lapses after the silence window. |
| 6 | `idleGc` | Leader-gated reclaim past the retention floor; verify **exactly 7 retired revisions** are reclaimed, **0 deferred**, the active revision is intact, and retained records `=== N − 6`. |
| 7 | `transactionBoundaryAuth` | Drain, build 3 reclaimable retired revisions, capture authorization, then **revoke mid-pass** via `isLeaseLive`; verify the pass stops as **`access-obsolete`** and the active revision is unchanged. |
| 8 | `navConsistency` | Post-GC, rebuild the nav projection for the active revision; verify it equals the live record count and has no dangling ordinal keys. |
| 9 | `leaderHandoff` | Tab B takes over leadership (epoch strictly advances); the former leader A is **fenced** (`authorizeLeadership` rejects as stale), including after A relinquishes + disposes. |

## Leadership semantics asserted

Leadership is a **persisted fencing epoch** plus a *brief* (`ifAvailable`) Web Lock probe — the
lock is **not** held across the leader term (see `src/sync/leader.ts`). The cross-tab guarantee is
therefore "a takeover bumps the epoch and the previous leader is then fenced", **not** "a second
tab is blocked from acquiring while another leads". Stage 9 asserts exactly that guarantee.

## Budgets / expected ranges

These are **this host's** observed numbers across the three engines (headless), not a universal
throughput claim. They are recorded per-engine rather than enforced as ceilings so the report can
cite real figures; guard against gross regressions.

| Stage | Chromium | Firefox | WebKit |
|-------|----------|---------|--------|
| cold install (100k) | ~6.0 s | ~8.2 s | ~10.0 s |
| first page / deep seek | ~8 ms / ~3 ms | ~52 ms / ~40 ms | ~109 ms / ~107 ms |
| nav build | ~0.2 s | ~0.2 s | ~0.3 s |
| delta avg / full republish | ~2 ms / ~5–6 s | ~4 ms / ~8.2 s | ~19 ms / ~10.6 s |
| idle GC (reclaim 7 / delete rows) | ~3–4.6 s | ~2.4 s | ~5.6 s |
| boundary auth | `access-obsolete` | `access-obsolete` | `access-obsolete` |

The runner logs one `[INTEGRATED-100K] {json}` line per engine for the release report.
