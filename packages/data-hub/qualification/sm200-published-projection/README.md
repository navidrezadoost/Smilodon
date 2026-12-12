# SM-200 — Large sparse projection qualification

Native-IndexedDB, real-Chromium reproduction and acceptance for
`SM-200-SPARSE-PROJECTION-01` (Issue #200):

> `DataHubSparseProvider` threw `RangeError: Maximum call stack size exceeded` from the navigation
> projection ordering phase for sufficiently large datasets — an unbounded array spread
> (`this.orderSourceIdx.push(...sel, ...rest)`).

This harness is **Data Hub only**: no React, no Core sparse viewport controller, no ERP code. It
installs a flat, deterministic dataset into real browser IndexedDB and asks
`DataHubSparseProvider.getRows()` for the first / middle / final windows — the exact consumer
pattern from the issue.

Every size is exercised under **two scenarios**, and the verdict is reported **per (size, scenario)**,
never aggregated:

- **flat** (ungrouped) — first / middle / final windows must be exact contiguous business keys.
- **grouped** (a single header interleaved) — exactly one header precedes the options; `totalRows =
  n + 1`, `totalOptions = n`; the options after the header are exact and contiguous.

The harness also enforces a **fail-closed cleanup**: each scenario's database delete must reach a
terminal `success` event **and** be verified-gone (a re-open must create a fresh empty store), and a
**scenario-inventory** check fails the run if any (size, scenario) is missing.

> The Chromium profile is pinned to a directory on the repo disk (`evidence/.profile/`, gitignored),
> not the OS `tmpfs`. A tmpfs profile yields a small/volatile IndexedDB quota (spurious
> `StorageQuotaError` at 250k) and pathologically slow installs; moving it to real disk is what makes
> the 250k install ~30s instead of minutes.

## Run

```bash
# Prove the CANDIDATE (local build) passes 100k AND 250k, flat AND grouped, exact windows.
PLAYWRIGHT_CHROMIUM_EXECUTABLE=$(...) \
  node qualification/sm200-published-projection/run-large-projection.mjs --mode candidate

# Prove the PUBLISHED 1.0.0 reproduces the RangeError (integrity verified against the npm archive).
PLAYWRIGHT_CHROMIUM_EXECUTABLE=$(...) \
  node qualification/sm200-published-projection/run-large-projection.mjs --mode published

# Cross-engine: same scenarios in Firefox (candidate and published).
PLAYWRIGHT_FIREFOX_EXECUTABLE=$(...) \
  node qualification/sm200-published-projection/run-large-projection.mjs --mode candidate --browser firefox
```

Each run writes JSON evidence to `evidence/`:

- `large-projection-candidate.json` — candidate stage ledger + exact windows, per (size, scenario).
- `large-projection-published.json` — published-archive reproduction (per scenario).
- `large-projection-<mode>-<engine>.json` — the same for non-Chromium engines (e.g.
  `...-candidate-firefox.json`; WebKit records a `BLOCKED` verdict here when libs are missing).
- `published-node-fail-before.json` — Node-only reproduction of the defect (60k ok; 130k/250k fail).

`--sizes 100000,250000` (default) overrides the dataset sizes. The 250k native-IDB install is
**heavy**; use a smaller `--sizes` for a quick smoke test (e.g. `--sizes 2000`).

### The published crash floor (engine-specific)

The unbounded-spread defect (`this.orderSourceIdx.push(...sel, ...rest)`) overflows the JS call
stack once the spread exceeds the engine's **max-arguments** limit. That limit — and therefore the
size at which published 1.0.0 crashes — is **engine-specific** (measured with this harness):

| Engine | 100k | 250k | 400k | 600k | Crashing message |
| --- | --- | --- | --- | --- | --- |
| Node 24 (default stack) | ok | `RangeError` (~130k+) | — | — | `Maximum call stack size exceeded` |
| Chromium (V8) | ok | `RangeError` | — | — | `Maximum call stack size exceeded` |
| Firefox (SpiderMonkey) | ok | ok | ok | `RangeError` | `too many function arguments` |

The negative control therefore only requires a `RangeError` **at/above the engine's floor**
(`chromium` 250k, `firefox` 600k), recorded in `PUBLISHED_CRASH_FLOORS` and overridable with
`SM200_PUBLISHED_FLOOR`. Below the floor, success is the honest expected result. The defect is the
same in every engine; only the size at which the argument limit is crossed differs.

## Cross-engine (Step 9)

The harness drives a real browser of your choice with `--browser chromium|firefox|webkit`:

| Engine | Candidate 100k/250k (flat+grouped) | Notes |
| --- | --- | --- |
| Chromium | **PASS** | primary acceptance engine |
| Firefox | **PASS** | cross-engine acceptance (`evidence/large-projection-candidate-firefox.json`) |
| WebKit | **BLOCKED** | host is missing `libicu74`/`libxml2`/`libflite1` (need root); recorded as `BLOCKED`, not silently skipped (`evidence/large-projection-candidate-webkit.json`) |

### Why request interception instead of a loopback server

Files are served via Playwright **request interception** (`context.route`) on a synthetic-but-real
`http://sm200.local` origin rather than a loopback TCP server. Some sandboxed Firefox builds in CI
refuse loopback HTTP (`NS_ERROR_NET_ERROR_RESPONSE`) even though the socket is reachable; routed
requests are fulfilled locally and still give the page a real `http:` origin, so native IndexedDB
works identically across engines. Chromium accepts both paths, so the switch is behavior-preserving.

## Result (recorded)

| Mode | Size | Scenario | Engine | Outcome |
| --- | --- | --- | --- | --- |
| published 1.0.0 | 100,000 | flat | Chromium (native IDB) | OK — below crash floor (no RangeError) |
| published 1.0.0 | 100,000 | grouped | Chromium (native IDB) | OK — below crash floor (no RangeError) |
| published 1.0.0 | 250,000 | flat | Chromium (native IDB) | `RangeError` @ getRows (projection build) |
| published 1.0.0 | 250,000 | grouped | Chromium (native IDB) | `RangeError` @ openQuery (counts build) |
| published 1.0.0 | 250,000 | flat + grouped | Firefox (native IDB) | OK — below Firefox's 600k floor |
| published 1.0.0 | 600,000 | flat + grouped | Firefox (native IDB) | `RangeError: too many function arguments` |
| published 1.0.0 | 60k / 130k / 250k | flat + grouped | Node 24 | 60k ok; 130k/250k `RangeError` (see `evidence/published-node-fail-before.json`) |
| candidate | 100,000 | flat | Chromium (native IDB) | PASS — exact first/mid/final windows |
| candidate | 100,000 | grouped | Chromium (native IDB) | PASS — one header, exact counts + options |
| candidate | 250,000 | flat | Chromium (native IDB) | PASS — exact first/mid/final windows |
| candidate | 250,000 | grouped | Chromium (native IDB) | PASS — one header, exact counts + options |
| candidate | 100,000 | flat + grouped | Firefox (native IDB) | PASS — exact windows / counts |
| candidate | 250,000 | flat + grouped | Firefox (native IDB) | PASS — exact windows / counts |
| candidate | any | — | WebKit | BLOCKED — missing host system libraries |

### Stage-separated timing (candidate, Chromium, native IDB)

Recorded per scenario — the install (snapshot write) and the projection materialization
(`openQuery`/`firstRows`) are measured **separately**, so the cost of each phase is visible rather
than hidden in one number:

| Size | Scenario | install | openQuery | firstRows |
| --- | --- | --- | --- | --- |
| 100,000 | flat | ~11 s | ~4 ms | ~4.6 s |
| 100,000 | grouped | ~12 s | ~4.8 s | ~0.08 s |
| 250,000 | flat | ~31 s | ~0.8 ms | ~24 s |
| 250,000 | grouped | ~31 s | ~24 s | ~0.19 s |

(Flat defers the projection build to the first `getRows`, so `firstRows` carries the build cost;
grouped builds during `openQuery`'s counts pass, so `openQuery` carries it. Exact numbers per run
are in `evidence/large-projection-candidate.json`.)

## See also

Fast, no-IndexedDB regression coverage lives in the unit suite:

- `tests/sparse/sm200-large-projection.spec.ts` — 130k/250k structural correctness vs. an
  independent reference, selected-first, disabled, grouping, filter, windows, phased build.
- `tests/sparse/sm200-bounded-ordering.spec.ts` — bounded/resumable `stepOrder` produces
  byte-identical output to the pre-fix builder across flat, grouped, selected-first, and disabled
  shapes (the root-cause correction).
- `tests/sparse/sm200-native-worker.spec.ts` — a **real** `node:worker_threads` worker (different
  threadId) builds a 250k projection (flat and grouped) off the main thread, exactly.
- `tests/sparse/sm200-lifecycle.spec.ts` — mutations during construction (revision advance, release,
  revoke, abort) reject with the right error and never leak a half-built snapshot.
- `tests/sparse/sm200-offthread-scale.spec.ts` — routing/cooperative-path compatibility at 130k. The
  worker here is a **fake** (runs on the main thread); it validates routing, not real off-thread
  execution — the real off-thread proof is `sm200-native-worker.spec.ts`.
- `tests/sparse/sm200-provider-e2e.spec.ts` — real provider first/mid/final windows, revision
  invalidation, cancellation.

## R2 — hosted native qualification & settlement

R2 turns the local harness into a **hosted, fail-closed qualification** that can settle the issue on
real CI runners (not just a developer machine). It changes no product code — only this qualification
tooling.

### New modes on `run-large-projection.mjs`

- `--mode negative-control` — **strict** published-artifact reproduction. The published archive MUST
  reproduce the unbounded-spread `RangeError` at/above the engine's crash floor. On an engine whose
  floor is KNOWN (chromium 250k, firefox 600k) no-crash at the floor is a **FAIL**. On WebKit the
  floor is **UNKNOWN**, so the run *probes* upward (bounded by `SM200_PROBE_MAX` default 1.2M,
  `SM200_PROBE_STEP` default 200k, `SM200_PROBE_BUDGET_MS` default 45 min) and reports PASS (floor
  found + reproduced) or **INCONCLUSIVE** (budget exhausted / artifact appears fixed) — never a
  fabricated pass.
- `--evidence-path <file>` — write evidence to an explicit path so distinct engines / attempts never
  overwrite each other.
- Exit codes are verdict-driven: `PASS=0, FAIL=1, BLOCKED=3, INCONCLUSIVE=4`.

### Provenance (`provenance.mjs`)

Every record stamps `candidateSha`, the workflow run/attempt (`GITHUB_*`), Node/platform/arch, runner
image, CPU/memory, and the resolved Playwright version + browser revision/version. The aggregator
rejects any record whose provenance block is incomplete.

### Node-side control (`published-node-control.mjs`)

Verifies the published archive (version + sha512) and reproduces the defect by driving the published
`runBuildNavProjectionRequest` directly at 60k (ok) / floor (130k, RangeError) / 250k (RangeError) —
fast and engine-agnostic. This is Node evidence, distinct from the native `worker_threads` off-thread
proof (`sm200-native-worker.spec.ts`).

### Fail-closed aggregator (`aggregate-qualification.mjs`)

The single settlement gate (R2.1 strict). It reads one evidence record per engine per phase (matched
by explicit `--candidate <engine>=<path>` / `--negative-control <engine>=<path>` pairs), requires:

- candidate PASS on **every** engine × size × scenario, with verified cleanup, no page errors, no
  duplicate/conflicting stages, and complete provenance;
- negative control PASS on **every** engine — **there is no `INCONCLUSIVE` exception** (R2.1 removed
  `--allow-inconclusive-negative-control`; a WebKit `INCONCLUSIVE` is a **FAIL**);
- the Node control and the native-worker evidence both supplied and PASS;
- `--expect-sha` (the tested checkout SHA) matches every record, run id/attempt match, and every
  upstream job succeeded.

A missing / BLOCKED / INCONCLUSIVE / malformed / contradictory / stale / duplicate / skipped record is
a **FAIL** — the gate never infers a pass from an absent file. It writes `aggregate-verdict.json` and
exits `0` (PASS) / `1` (FAIL) / `2` (usage). The 14 required failure classes are covered by
`tests/qualification/sm200-aggregator-gate.spec.ts`.

### Hosted workflow (`.github/workflows/sm200-hosted-qualification.yml`)

Runs on **`pull_request`** (`opened`/`synchronize`/`reopened`, path-scoped to data-hub + this workflow
+ root manifests/lockfiles) so it qualifies the candidate **before merge**, plus `workflow_dispatch`
and nightly. Pinned to **`ubuntu-24.04`** (GA) — *not* `ubuntu-latest`, which now resolves to Ubuntu
26.04 and breaks `playwright install --with-deps` (its `packages.microsoft.com` apt feed is absent).
Uses `pull_request` (not `_target`) with `permissions: contents: read`. Jobs:

- `native-browser` — matrix `[chromium, firefox, webkit]`, `fail-fast: false`; per engine installs
  only that engine (`npx playwright install --with-deps <engine>`), runs candidate then negative
  control, uploads per-engine evidence (`...-attempt-<n>`).
- `node-control` — published Node-side reproduction.
- `native-worker` — the real `node:worker_threads` 250k off-thread spec, with `SM200_NATIVE_EVIDENCE`
  set (machine-readable evidence) plus a hard `>=3 passed` + evidence-verdict-PASS assertion.
- `aggregator-tests` — the aggregator regression tests, so a weakened gate is caught by CI.
- `aggregate` — `needs: [native-browser, node-control, native-worker, aggregator-tests]`, downloads
  all evidence for this attempt, fails if any upstream job did not succeed, then runs the strict gate
  with `--expect-sha`/`--expect-run-id`/`--expect-run-attempt` and `--native-worker`.

```bash
# local dry run of the strict gate against per-engine evidence files:
node qualification/sm200-published-projection/aggregate-qualification.mjs \
  --sizes 100000,250000 \
  --expect-sha "$(git rev-parse HEAD)" \
  --candidate chromium=evidence/candidate-chromium.json --candidate firefox=evidence/candidate-firefox.json --candidate webkit=evidence/candidate-webkit.json \
  --negative-control chromium=evidence/negative-control-chromium.json --negative-control firefox=evidence/negative-control-firefox.json --negative-control webkit=evidence/negative-control-webkit.json \
  --published-node evidence/published-node.json --native-worker evidence/native-worker.json \
  --out aggregate-verdict.json
```
