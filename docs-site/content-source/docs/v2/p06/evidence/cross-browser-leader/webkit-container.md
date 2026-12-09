# P06-S2 leader failover — cross-browser qualification (incl. WebKit container)

P06-S2 requires verifying leader failover & frozen-tab recovery against **real** Web Locks /
BroadcastChannel / IndexedDB, not just the Node fakes. The host cannot launch WebKit (missing
`libicu74`/`libxml2`/`libflite1`), so the matrix runs inside the version-matched official Playwright
container (no host packages modified).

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
  node docs/v2/p06/evidence/cross-browser-leader/run.mjs
```

## Cases (two real tabs sharing one origin) — `entry.ts`

| Case | Asserts |
| --- | --- |
| `leader-acquire` | A acquires leadership; persisted epoch ≥ 1; `validate()` true. |
| `leader-contended` | While A holds the `sm:leader` Web Lock, B's non-blocking probe returns `null`; B stays `follower`. |
| `stale-leader-fenced` | A acquires → B takes over (epoch 1→2) + runs GC → A, still believing it leads, is fenced by `authorizeLeadership` (`StaleLeadershipError`, granted 1 vs current 2). B's GC reclaimed exactly the retired revision and preserved the active one. |
| `frozen-tab-recovery` | A acquires → `suspend()` (frozen) → B takes over → A `resumeLeadership()` returns **false** (fenced) and `state=follower`; A can no longer authorize. |

## Outcome

- **12/12 PASS** (4 cases × 3 engines); `webLocks=true` everywhere; `consoleErrors:0`.
- WebKit `stale-leader-fenced`: `gcOutcome:"ran"`, `reclaimed:[1]`, `activeRevision:2`,
  `activeIntact:true`, `aAttemptsAction.fenced:true` (`grantedEpoch:1`, `currentEpoch:2`).
- WebKit `frozen-tab-recovery`: `aEpoch:1`, `bEpoch:2`, `aResumed:false`, `aState:"follower"`.

Full machine-readable results: `result.json` / `result.txt`.
