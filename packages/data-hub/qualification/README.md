# WP D — Native-browser 100k qualification

A **real-browser** qualification of the shipped `@smilodon/data-hub` bundle (`dist/index.mjs`)
against **real IndexedDB**, at **N = 100,000 records**. This complements the Node/fake-indexeddb
`tests/sync/perf-100k.spec.ts` (which measures percentiles offline) by proving the *distributed
artifact* performs within budget in an actual browser.

## Run

```
npm run build            # produces dist/index.mjs (the artifact under test)
npm run qualify:100k     # starts a static server, runs Playwright Chromium, stops
```

- `PLAYWRIGHT_CHROMIUM_EXECUTABLE` — optional; point at a Chromium binary. Otherwise the
  Playwright default is used.
- `PORT` — static-server port (default `5178`).
- `run.mjs` starts the static server in-process, launches Playwright via
  `node_modules/.bin/playwright`, and stops the server on exit (port is released).
- Playwright's `webServer` probing is intentionally not used; the runner owns the server lifecycle.

## Workload

| Step | What it measures |
|------|------------------|
| `installMs` | Bulk snapshot install of 100k records through `SnapshotInstaller` (1k-record chunks) |
| `firstPageMs` | First 100-record page via gated `ScopedHub.readPage` |
| `deepPageMs` | A 100-record page deep in the dataset (cursor pagination / virtualized list) |
| `fullScanMs` | Full ordered stream of every record via `streamOrdered` (nav projection / export) |
| `prefixSearchMs` | First 100-record key-prefix page (search first page) |

Completeness assertions: first/deep pages return exactly 100 rows; `fullScanCount === 100_000`.

## Budgets (ceilings, not targets — headless-Chromium CI variance)

| Step | Budget |
|------|--------|
| `installMs` | < 120,000 ms |
| `firstPageMs` | < 5,000 ms |
| `deepPageMs` | < 5,000 ms |
| `fullScanMs` | < 60,000 ms |
| `prefixSearchMs` | < 5,000 ms |

## Representative result (headless Chromium 156, local)

```
installMs=4949  firstPageMs=7   deepPageMs=4   fullScanMs=1081 (100k rows)   prefixSearchMs=4
```

The runner logs one `[PERF100K-BROWSER] {json}` line for the release report.
