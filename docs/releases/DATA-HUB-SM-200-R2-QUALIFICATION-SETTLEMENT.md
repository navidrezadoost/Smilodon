# Smilodon Data Hub — SM-200-R2 — Hosted Native Qualification & Settlement

`SM-200-SPARSE-PROJECTION-01` — Issue #200 — PR #207 (R1) follow-up.

**Target verdict:** `SM-200-SPARSE-PROJECTION-01 — HOSTED NATIVE QUALIFICATION SETTLED`
**Actual verdict of this PR (see §10):** `SM-200-SPARSE-PROJECTION-01 — HOSTED NATIVE QUALIFICATION
PIPELINE COMPLETE AND LOCALLY CERTIFIED; HOSTED RUN PENDING CI EXECUTION.`

> Scope guard (honored): **no** production algorithm changes (`nav-build.ts`,
> `data-hub-sparse-provider.ts`, `idle-gc.ts` untouched); no WP-03; Issues #199/#200 are **not**
> closed; no version bump; no publish; no self-merge. This PR adds qualification tooling, one CI
> workflow, documentation, and evidence only.

---

## 1. Objective

R1 (PR #207, merge `f6fb810d`) corrected the root cause of the unbounded-spread `RangeError` and
qualified native scalability **on a developer machine** (real Chromium + Firefox + Node, WebKit
blocked by missing host libraries). R2 turns that into a **hosted, fail-closed qualification** that
can settle the issue on real CI runners:

1. a reproducible hosted workflow that runs the candidate acceptance and the published negative
   control on **real** Chromium, Firefox, and WebKit;
2. a Node-side reproduction of the published defect;
3. a **native `worker_threads`** off-thread proof;
4. a **fail-closed aggregator** that refuses to declare PASS on any missing, partial, BLOCKED, or
   skipped evidence;
5. per-record **provenance** so a hosted result traces to a commit, run, and browser revision.

## 2. Scope and guardrails

| Item | Status |
| --- | --- |
| Production source (`nav-build.ts`, `data-hub-sparse-provider.ts`, `idle-gc.ts`) | **untouched** |
| WP-03 | not started |
| Issues #199 / #200 | open (not closed) |
| Version bump | none (stays `@smilodon/data-hub@1.0.0`) |
| Publish | none |
| Self-merge | none (PR only) |
| Unsupported browser claims | none (WebKit status reported honestly) |

Base: this branch is cut from **exact `origin/main` = `f6fb810df7d15c44dce2a44aa19804c086a3fd18`**
(the PR #207 merge). All R1 commits are present.

## 3. What R2 adds (by file)

| File | Kind | Purpose |
| --- | --- | --- |
| `qualification/sm200-published-projection/provenance.mjs` | new | Shared evidence provenance + `provenanceGaps()` validation |
| `qualification/sm200-published-projection/run-large-projection.mjs` | modified | Strict `negative-control` mode, `--evidence-path`, verdict exit codes, floor-aware strict check |
| `qualification/sm200-published-projection/published-node-control.mjs` | new | Published-archive Node-side reproduction of the defect |
| `qualification/sm200-published-projection/aggregate-qualification.mjs` | new | Fail-closed aggregation gate |
| `.github/workflows/sm200-hosted-qualification.yml` | new | Hosted matrix: candidate + negative control per engine, node control, native worker, aggregate gate |
| `qualification/sm200-published-projection/README.md` | modified | R2 documentation section |
| `qualification/sm200-published-projection/evidence/*.json` | new/modified | Fresh local R2 evidence (provenance-stamped) |

## 4. Provenance (`provenance.mjs`)

Every evidence record stamps a `provenance` block built from `buildProvenance(engine)`:

- `candidateSha` — `git rev-parse HEAD` (falls back to `GITHUB_SHA`);
- `workflow` — `provider`, `workflow`, `runId`, `runAttempt`, `runUrl`, `job`, `matrixEngine`
  (from `GITHUB_*`);
- `runtime` — `node`, `platform`, `arch`, `osRelease`, `runnerImage` (`ImageOS`), `runnerLabels`;
- `resources` — `cpuCount`, `cpuModel`, `totalMemBytes/Gb`, `freeMemBytes`;
- `playwright` — `version` (resolved from `node_modules/playwright/package.json`), `browser`,
  `revision`, `browserVersion` (from `playwright-core/browsers.json`).

`provenanceGaps(prov)` returns the missing required paths; the aggregator **rejects** any record with
an incomplete provenance block. This is why stale R1 evidence (which predates provenance) is
correctly refused by the gate (§8).

## 5. Harness changes (`run-large-projection.mjs`)

- **`--mode negative-control`** (strict): the published archive MUST reproduce the unbounded-spread
  `RangeError` at/above the engine's crash floor. On an engine with a **known** floor (chromium 250k,
  firefox 600k) a no-crash at the floor is a **FAIL**. On WebKit the floor is **unknown**, so the run
  *probes* upward within a bounded budget (`SM200_PROBE_MAX` 1.2M, `SM200_PROBE_STEP` 200k,
  `SM200_PROBE_BUDGET_MS` 45 min) and reports PASS (floor found + reproduced) or **INCONCLUSIVE** —
  never a fabricated pass.
- **`--evidence-path <file>`**: each engine/attempt writes its own evidence file — no overwrites.
- **Verdict-driven exit codes**: `PASS=0, FAIL=1, BLOCKED=3, INCONCLUSIVE=4`.
- **Fail-open gap fixed**: the strict floor check now fails closed if the floor size was **not
  exercised** (i.e. `--sizes` omitted the engine's floor). Previously a run whose sizes didn't include
  the floor would pass vacuously. This is a correctness fix in the qualification harness only; there
  is no product impact.

## 6. Node-side control (`published-node-control.mjs`)

Verifies the EXACT published `@smilodon/data-hub@1.0.0` archive (version + `sha512` integrity) and
reproduces the defect by driving the published `runBuildNavProjectionRequest` directly — the actual
`stepOrder`/`flushGroup` spread site — at 60k (ok), 130k (floor, `RangeError`), 250k (`RangeError`),
flat and grouped. Reproduction is strict: only a `RangeError` with the argument-limit signature thrown
at build counts; a timeout, OOM, or unrelated error does **not**.

Recorded (`evidence/published-node-fail-before.json`, integrity verified = `true`):

| N | flat | grouped |
| --- | --- | --- |
| 60,000 | ok | ok |
| 130,000 (floor) | `RangeError: Maximum call stack size exceeded` @build | reproduced |
| 250,000 | reproduced | reproduced |

## 7. Hosted workflow (`.github/workflows/sm200-hosted-qualification.yml`)

- **Runner image:** `ubuntu-24.04` (GA). Deliberately **not** `ubuntu-latest`: it now resolves to
  Ubuntu 26.04, whose `packages.microsoft.com` apt feed is absent, which breaks
  `playwright install --with-deps` (this is the infra root cause behind the R1 `build-and-test` 403,
  which is not a code defect).
- **`native-browser`** — `matrix.engine: [chromium, firefox, webkit]`, `fail-fast: false`. Per engine:
  install **only** that engine (`npx playwright install --with-deps <engine>`); run candidate
  (`--mode candidate --sizes 100000,250000`); run negative control with **floor-aware sizes**
  (chromium `100000,250000`; firefox `250000,600000`; webkit probes); upload per-engine evidence
  (`sm200-evidence-<engine>-attempt-<n>`).
- **`node-control`** — the published Node-side reproduction.
- **`native-worker`** — the real `node:worker_threads` 250k spec, with a hard `>=3 passed` assertion so
  a filtered/skipped run cannot pass.
- **`aggregate`** — `needs: [native-browser, node-control, native-worker]`; downloads all evidence for
  the attempt, fails if an upstream job failed, then runs the fail-closed gate.

Triggers: `workflow_dispatch` and nightly `cron`. Not on every PR (heavy multi-engine native run).

## 8. Fail-closed aggregator (`aggregate-qualification.mjs`)

The single settlement gate. Evidence is matched by explicit
`--candidate <engine>=<path>` / `--negative-control <engine>=<path>` pairs so the gate is independent
of file naming. It requires:

- **candidate** `verdict === PASS` on **every** engine, with every (size ∈ `--sizes`) × (flat, grouped)
  stage `ok === true`, `cleanedUp === true`, no page errors, and **complete provenance**;
- **negative control** `verdict === PASS`, OR `INCONCLUSIVE` **only** when the engine is named in
  `--allow-inconclusive-negative-control` (e.g. `webkit`); `FAIL`/`BLOCKED`/`MISSING` ⇒ gate FAIL;
- **Node control** `PASS` when supplied.

It writes `aggregate-verdict.json` and exits `0` (PASS) / `1` (FAIL) / `3` (only an allowed
INCONCLUSIVE remains). **A skipped matrix leg or failed artifact download ⇒ a MISSING candidate file ⇒
gate FAIL.** It never infers a pass from an absent record.

Local validation of the gate (real R2 evidence):

| Input | Result |
| --- | --- |
| chromium + firefox (both PASS) + node PASS | **PASS** (exit 0) |
| + webkit **BLOCKED** (host libs absent locally) | **FAIL** (exit 1) — webkit candidate not PASS / negative-control MISSING |
| stale R1 evidence (no provenance) | **FAIL** (exit 1) — incomplete provenance |

## 9. Native-worker off-thread proof (§6)

`tests/sparse/sm200-native-worker.spec.ts` spawns a real OS thread (`node:worker_threads`), bundles
the CURRENT builder via esbuild, and builds a 250k projection **inside the worker**, asserting
`threadId !== 0`, exact 250k option accounting (flat), `n` groups (alternating regions), and 5
contiguous groups (`totalRows = n + 5`). Local run: **3 passed** in ~0.5s. The hosted `native-worker`
job runs this spec and fails closed if fewer than 3 tests pass.

## 10. Evidence recorded

All R2 records below are provenance-stamped (candidate sha `f6fb810d`, Playwright `1.59.1`, Node
`v24.13.1`, real browser revisions: chromium 1217 / firefox 1511 / webkit 2272).

**Candidate acceptance** (local build, real native IndexedDB):

| Engine | 100k flat | 100k grouped | 250k flat | 250k grouped | Verdict |
| --- | --- | --- | --- | --- | --- |
| Chromium | PASS | PASS | PASS | PASS | **PASS** |
| Firefox | PASS | PASS | PASS | PASS | **PASS** |
| WebKit | — | — | — | — | **BLOCKED** (host: `libicudata.so.74` missing; needs root/`--with-deps`) |

**Published negative control** (published `1.0.0`, integrity verified):

| Engine | below floor | at floor | Verdict |
| --- | --- | --- | --- |
| Chromium | 100k ok (flat+grouped) | 250k `RangeError` @ getRows / @ openQuery | **PASS** |
| Firefox | 250k ok (flat+grouped) | 600k `RangeError: too many function arguments` @ getRows / @ openQuery | **PASS** |
| WebKit | — | probe (floor unknown) | pending hosted |

**Node control:** PASS (60k ok; 130k/250k reproduced).

### Why WebKit is BLOCKED locally and settled on the hosted runner

The local host cannot launch WebKit (`MiniBrowser: error while loading shared libraries:
libicudata.so.74`). This is an **environment blocker**, reported honestly as `BLOCKED` (not silently
skipped, not a pass). The hosted `ubuntu-24.04` runner installs WebKit's system libraries via
`npx playwright install --with-deps webkit`, which is the intended provisioning path. On the hosted
run, WebKit's crash floor (currently **unmeasured**, so `null` → probe) is discovered within the
bounded budget and the aggregator relays WebKit as PASS (floor found) or an explicitly-permitted
INCONCLUSIVE — never a fabricated pass.

## 11. Regression & quality gates

| Gate | Result |
| --- | --- |
| Full data-hub suite (`vitest run`) | **680 passed / 15 skipped / 0 failed** (matches R1 baseline exactly) |
| Native worker spec | 3 passed |
| Node control | PASS |
| TypeScript build typecheck (`tsc --noEmit -p tsconfig.build.json`) | clean |
| ESLint on all R2 `.mjs` | clean |
| Workflow YAML parse | valid (4 jobs, matrix, needs validated) |
| Production-source diff vs `origin/main` | **none** |
| Hosted CI on PR #208 — `@smilodon/data-hub — typecheck, test, build & package` | **pass** |
| Hosted CI on PR #208 — `Unit Tests` | **pass** |
| Hosted CI on PR #208 — `Regression, lint, and build (Node 20)` | **pass** |
| Hosted CI on PR #208 — `Core stress targets (Node 20)` | **pass** |
| Hosted CI on PR #208 — `Reproduce pinned baseline analysis (report-only)` | **pass** |
| Hosted CI on PR #208 — `D1 integrated multi-browser 100k qualification` | skipped (manual/nightly only; expected) |

## 12. Residual limitations (honest)

- **Hosted execution is not yet recorded in this PR.** The workflow is authored, YAML-validated, and
  its constituent parts are locally certified (candidate PASS on Chromium + Firefox, negative control
  PASS on Chromium + Firefox, Node control PASS, aggregator PASS/FAIL paths verified). The **hosted**
  run (which is what settles WebKit and produces `aggregate-verdict.json` on CI) can only be triggered
  once this workflow file exists on the default branch: GitHub requires a `workflow_dispatch` workflow
  to be present on the default branch before `gh workflow run` can find it (dispatching against this
  feature branch returns HTTP 404). Therefore, after this PR is merged (by a human, not self-merged), a
  maintainer dispatches **SM-200 Hosted Native Qualification**; until that run is green, the issue is
  **not** settled. This PR therefore claims
  `HOSTED NATIVE QUALIFICATION PIPELINE COMPLETE AND LOCALLY CERTIFIED; HOSTED RUN PENDING`, not a
  hosted PASS.

  To settle on the hosted runner (after merge):

  ```bash
  gh workflow run sm200-hosted-qualification.yml    # from main
  gh run watch                                     # then inspect sm200-aggregate-verdict-attempt-<n>
  ```
- **WebKit floor is unmeasured.** The WebKit negative control probes rather than asserts; its honest
  outcome may be PASS (floor found) or INCONCLUSIVE (bounded budget). This is by design and is
  surfaced, not hidden.
- **The `build-and-test` 403 in R1 CI** is an `ubuntu-latest` = Ubuntu 26.04 / Microsoft-apt issue,
  not a code defect. This workflow pins `ubuntu-24.04` to avoid it; the pre-existing job is left as-is
  (out of R2 scope).
- The Node-side control drives the published **builder** directly (the actual failure site) rather than
  a pure-JS IndexedDB; the real-IndexedDB provider path is covered by the browser harness and
  `sm200-provider-e2e.spec.ts`.

## Appendix — reproduction commands

```bash
# Candidate acceptance (real engine); repeat with --browser firefox
node packages/data-hub/qualification/sm200-published-projection/run-large-projection.mjs \
  --mode candidate --browser chromium --sizes 100000,250000 \
  --evidence-path evidence/candidate-chromium.json

# Published negative control (floor-aware sizes; webkit probes)
node .../run-large-projection.mjs --mode negative-control --browser chromium --sizes 100000,250000 \
  --evidence-path evidence/negative-control-chromium.json

# Node-side published reproduction
node .../published-node-control.mjs --evidence-path evidence/published-node.json

# Fail-closed gate
node .../aggregate-qualification.mjs --sizes 100000,250000 \
  --candidate chromium=evidence/candidate-chromium.json --candidate firefox=evidence/candidate-firefox.json \
  --negative-control chromium=evidence/negative-control-chromium.json \
  --negative-control firefox=evidence/negative-control-firefox.json \
  --allow-inconclusive-negative-control webkit \
  --published-node evidence/published-node.json --out aggregate-verdict.json
```

Generated with [Continue](https://continue.dev)

Co-Authored-By: Continue <noreply@continue.dev>
