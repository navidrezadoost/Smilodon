# SM-202 Select Performance Harness

Benchmarking / diagnostic / profiling infrastructure for
**SM-202-PERFORMANCE-01-A** (Phase A: baseline + causal attribution — *no
production optimization*). This directory is qualification tooling only; it does
not touch production code, dependencies, or published packages.

## What it does

Measures render/open/selection performance of the Smilodon Select against:

- **native Core** (`<enhanced-select>` from `@smilodon/core`), and
- the **React adapter** (`@smilodon/react` `Select`),

for both the **published** package pair and the **current-upstream** (packed)
pair, across a fixed dataset-size matrix, with real User-Timing / Long-Task /
Event-Timing / Layout-Shift / CPU-profile evidence.

## Layout

```
harness/
  dataset.mjs          deterministic option fixtures (value/label/disabled)
  instrumentation.mjs  long-task, event-timing, layout-shift, DOM-count,
                       quiescence + first-row readiness primitives
  app.js               native Core benchmark driver (window.__sm202)
  react-app.js         React adapter benchmark driver (window.__sm202)
  index.html           native entry
  react-index.html     React entry
  vite.config.mjs      bundles the harness against the installed package
scenarios/matrix.mjs   the fixed scenario inventory + sampling discipline
fixtures/stats.mjs     median / p95 / min / max / count / invalid
run-benchmark.mjs      end-to-end runner (install → build → serve → drive)
results/               generated JSON (gitignored; latest kept in the report)
```

## Targets

- `--target published` — installs `@smilodon/core@1.25.2` + `@smilodon/react@1.16.0`
  from the registry into an isolated consumer.
- `--target upstream`  — `npm pack`s the workspace packages (after building) and
  installs the tarballs into an isolated consumer.

Both use the **same harness source**; only the installed package in the
consumer's `node_modules` differs, so there is no workspace aliasing.

## Isolation & provenance

Each run creates a fresh `.sm202-consumer/<target>/` with its own
`node_modules`. Provenance (git SHA, Node version, installed package versions,
and an `operationId` marker that distinguishes the upstream SM-201 R1 build
from the published 1.25.2 build) is recorded in every result JSON.

## Usage

```bash
# Primary matrix, Chromium
node qualification/sm202-select-performance/run-benchmark.mjs \
  --target published --browsers chromium

# Include secondary scenarios (legacy-full, controlled React)
node qualification/sm202-select-performance/run-benchmark.mjs \
  --target upstream --browsers chromium,firefox,webkit --secondary
```

`SM202_ONLY=<substring,...>` restricts scenarios (infrastructure smoke only; not
used for the report).

## Measurement boundaries

| workload   | primary metric            | boundary                                                    |
|------------|---------------------------|-------------------------------------------------------------|
| mount      | `setItemsMs` / `renderMs` | dataset handoff → options ingested                           |
| coldOpen   | `settledMs`               | `open()` → options container quiescent                       |
| warmReopen | `settledMs`               | `close()`+`open()` → quiescent                               |
| select     | `selectMs`                | pointer click → selection converged + one `change`           |
| keyboard   | `keyboardMs`              | focus+Arrow+Enter → selection converged                      |
| remove     | `removeMs`                | chip remove click → selection shrinks → quiescent            |
| domGrowth  | rows/node counts          | before open / first paint / settle / close / reopen snapshot |

## Host prerequisites

- **Chromium / Firefox** run out of the box (Playwright browsers installed).
- **WebKit** requires host libraries Playwright bundles against
  (`libicu74`, `libxml2`, `libflite1`). On hosts whose ICU is newer (e.g. Manjaro
  ships `libicuuc.so.78`) WebKit cannot launch; the runner records this as
  `capabilities.<browser>.launchError` rather than emitting fabricated metrics.
- **Proxy:** the runner launches every browser with `http(s)_proxy`/`all_proxy`
  stripped and `no_proxy=*`, and serves on `127.0.0.1`, so loopback is reached
  directly even when the host exports an HTTP proxy (otherwise Firefox fails with
  `NS_ERROR_NET_ERROR_RESPONSE`).

## Results

The Phase A report and committed evidence snapshots live in
`docs/releases/SM-202-PERFORMANCE-ATTRIBUTION-REPORT.md` and
`docs/releases/SM-202-EVIDENCE/`. Raw per-run JSON is written to `results/`
(gitignored).
