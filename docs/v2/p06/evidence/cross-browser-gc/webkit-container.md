# WebKit qualification — version-matched Playwright container

P05-R1 A3 requires running the real-IndexedDB GC matrix on WebKit **without modifying host
system packages**. The host cannot launch WebKit (missing `libicu74`/`libxml2`/`libflite1`), so we
run inside the official Playwright container whose image version matches the installed package.

## Version pin (from lockfile)

`package-lock.json` pins `@playwright/test → playwright@1.59.1` (exact). Installed
`playwright-core` is `1.59.1`. The matching official image is therefore
**`mcr.microsoft.com/playwright:v1.59.1-noble`** (Ubuntu 24.04.4 LTS).

## Exact versions observed

| Item | Value |
| --- | --- |
| Playwright package | 1.59.1 |
| Container image | `mcr.microsoft.com/playwright:v1.59.1-noble` |
| Base OS (image) | Ubuntu 24.04.4 LTS |
| WebKit build (Playwright) | `webkit-2272` → reported version **26.4** |
| Chromium (in same run) | 147.0.7727.15 |
| Firefox (in same run) | 148.0.2 |
| Node (container) | v24.14.1 |

## Command

The harness (`run.mjs`) resolves Playwright/esbuild from `SP5GC_MAIN_REPO` and reads/writes the
worktree evidence. Mounted into the container it produces a full three-engine run:

```
docker run --rm \
  -v /home/navidrezadoost/Documents/Github/Smilodon:/main:ro \
  -v /tmp/smilodon-p00-verify:/work \
  -v /tmp/smilodon-dh-deps:/tmp/smilodon-dh-deps:ro \
  --network host -w /work \
  -e SP5GC_MAIN_REPO=/main \
  -e SP5GC_BROWSERS=chromium,firefox,webkit \
  -e SP5GC_TIMEOUT=120000 \
  mcr.microsoft.com/playwright:v1.59.1-noble \
  node docs/v2/p06/evidence/cross-browser-gc/run.mjs
```

## Outcome

- **18/18 PASS** (6 cases × 3 engines). Results in `result.json` / `result.txt`.
- WebKit: **6/6 PASS**, `webLocks=true` for every case (Web Locks API supported in WebKit 26.4).
- `gc-active-preserved` on WebKit: `protectedAncestorsRetained:true`, `activeRows:403`,
  `viewIntact:true`, `reclaimed:0`.
- `cross-tab-two-pages` on WebKit: two distinct commands, `reclaimed:1`, active resolves untouched.
- `consoleErrors:0`; failures: none; no traces to attach.

No host packages were modified. WebKit fallback not required (all scenarios supported natively).
