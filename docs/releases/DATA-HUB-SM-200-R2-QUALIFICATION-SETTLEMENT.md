# Smilodon Data Hub — SM-200-R2 — Hosted Native Qualification & Settlement

`SM-200-SPARSE-PROJECTION-01` — Issue #200 — PR #207 (R1) follow-up.

**Target verdict:** `SM-200-SPARSE-PROJECTION-01 — HOSTED NATIVE QUALIFICATION SETTLED`
**Actual verdict of this PR (see §12 and §13):** determined solely by the hosted aggregate gate. This
document is updated by the R2.1 candidate (PR-on-`main`) once its hosted `pull_request` run produces
`aggregate-verdict.json`; see §13 for the authoritative per-run record. **It is not claimed settled
until that hosted gate exits PASS.** Until then the verdict is
`SM-200-SPARSE-PROJECTION-01 — QUALIFICATION INCOMPLETE`, with the unmet condition listed in §13.

> Scope guard (honored): **no** production algorithm changes (`nav-build.ts`,
> `data-hub-sparse-provider.ts`, `idle-gc.ts` untouched); no WP-03; no version bump; no publish; no
> self-merge. **Issue #200 stays open** until the hosted gate passes; **Issue #199 is closed and was
> not touched by any R2/R2.1 work** (it is out of scope). This PR adds qualification tooling, one CI
> workflow, documentation, tests, and evidence only.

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
| Issue #200 | **open** (not closed until hosted gate passes) |
| Issue #199 | **closed** before R2 began; **out of scope, untouched** |
| Version bump | none (stays `@smilodon/data-hub@1.0.0`) |
| Publish | none |
| Self-merge | none (PR only) |
| Unsupported browser claims | none (WebKit status reported honestly) |

Base history: R1 merged via PR #207 (`f6fb810d…`); the R2 tooling was merged via **PR #208 at
`2026-12-12T10:04:35Z`, merge commit `ada5f3b87420be37bdd92b925144b42b53385464`** (PR #208 tip
`bf1a20f`). The R2.1 branch is cut from **exact `origin/main` = `ada5f3b87420be37bdd92b925144b42b53385464`**.
All R1 + R2 commits are present.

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
  *probes* upward within a bounded budget — pinned in the workflow env *before* execution as
  `SM200_PROBE_MAX` 1.2M, `SM200_PROBE_STEP` 200k, `SM200_PROBE_BUDGET_MS` 45 min — and reports PASS
  (floor found + reproduced) or **INCONCLUSIVE** — never a fabricated pass. In R2.1 the
  `INCONCLUSIVE` result is a settlement FAIL (see §8), not a success.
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
- **`native-worker`** — the real `node:worker_threads` 250k spec, run with `SM200_NATIVE_EVIDENCE`
  set so it emits a machine-readable `evidence/native-worker.json`, plus a hard `>=3 passed` + evidence-
  verdict-`PASS` assertion so a filtered/skipped run cannot pass. Uploaded as
  `sm200-evidence-native-worker-attempt-<n>`.
- **`aggregator-tests`** — runs the aggregator regression tests (§8) so a weakened gate is caught by CI.
- **`aggregate`** — `needs: [native-browser, node-control, native-worker, aggregator-tests]`; re-derives
  the tested checkout SHA, fails if **any** upstream job did not `succeed`, then runs the strict
  fail-closed gate with `--expect-sha`/`--expect-run-id`/`--expect-run-attempt` and `--native-worker`.

Triggers (R2.1): **`pull_request`** (`opened`/`synchronize`/`reopened`) scoped to `packages/data-hub/**`,
this workflow file, and root dependency manifests/lockfiles — so the qualification runs **on the
candidate PR before merge**, settling against the tested checkout SHA. Plus `workflow_dispatch` and a
nightly `cron` for opportunistic full-matrix runs. It deliberately uses `pull_request` (NOT
`pull_request_target`) with `permissions: contents: read`, so untrusted PR code never runs with a
write token or publication credentials.

## 8. Fail-closed aggregator (`aggregate-qualification.mjs`) — R2.1 strict semantics

The single settlement gate. Evidence is matched by explicit
`--candidate <engine>=<path>` / `--negative-control <engine>=<path>` pairs so the gate is independent
of file naming. **R2.1 removed the previous `--allow-inconclusive-negative-control` exception**; there
is now **no** acceptance of `INCONCLUSIVE` anywhere. The gate PASSes **only** when ALL of the
following hold:

- **candidate** `verdict === PASS` on **every** engine (chromium, firefox, webkit), with every
  (size ∈ `--sizes`) × (flat, grouped) stage `ok === true`, `cleanedUp === true`, no page errors,
  no duplicate/conflicting/extra stage, and **complete provenance**;
- **negative control** `verdict === PASS` on **every** engine; `FAIL`/`BLOCKED`/`INCONCLUSIVE`/
  `MISSING` ⇒ gate FAIL (an `INCONCLUSIVE` WebKit control is **not** a reproduced defect and does not
  satisfy the contract);
- **published-node** supplied and `PASS`;
- **native-worker** supplied and `PASS` (3 cases, flat + grouped-alternating + grouped-contiguous, all
  `ok`, on distinct non-zero thread ids, dataset 250k);
- **provenance consistency**: every record's `provenance.candidateSha` equals `--expect-sha` (the tested
  checkout SHA) and all records agree; run id/attempt equal `--expect-run-id`/`--expect-run-attempt`;
- every upstream job (native-browser, node-control, native-worker, aggregator-tests) reported `success`.

It writes `aggregate-verdict.json` and exits `0` (PASS) / `1` (FAIL) / `2` (usage). **A skipped
matrix leg, a failed artifact download, a failed upstream job, or any missing/malformed/contradictory/
stale/duplicate record ⇒ FAIL.** It never infers a pass from an absent record and preserves each
scenario's original verdict verbatim (it only adds the settlement verdict).

Deterministic regression tests (`tests/qualification/sm200-aggregator-gate.spec.ts`, **16/16 pass**)
prove each of the 14 required failure classes (complete-valid PASS; missing scenario; candidate
correctness fail; cleanup fail; WebKit-NC INCONCLUSIVE; NC BLOCKED; NC FAIL; missing Node; missing/
unsuccessful native-worker; mismatched SHA; mismatched run/attempt; duplicate/conflicting; missing/
malformed provenance; absent required engine) each produce a non-zero FAIL — plus a usage-error guard
and a contradicting-record guard. These run as the `aggregator-tests` CI job that `aggregate` depends on.

## 9. Native-worker off-thread proof (§6)

`tests/sparse/sm200-native-worker.spec.ts` spawns a real OS thread (`node:worker_threads`), bundles
the CURRENT builder via esbuild, and builds a 250k projection **inside the worker**, asserting
`threadId !== 0`, exact 250k option accounting (flat), `n` groups (alternating regions), and 5
contiguous groups (`totalRows = n + 5`). R2.1 makes the spec emit a machine-readable evidence record
when `SM200_NATIVE_EVIDENCE` is set (`{cases:[{shape,threadId,ok}], verdict, provenance}`), which the
hosted `native-worker` job uploads and the aggregate gate requires. Local run: **3 passed** in ~0.5s,
with distinct thread ids 1/2/3 and evidence verdict PASS. The hosted `native-worker` job fails closed
if fewer than 3 tests pass **or** the evidence verdict is not PASS.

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
| WebKit | — | probe (floor unknown) | **pending hosted** — must PASS (a reproduced defect) to count; INCONCLUSIVE ⇒ gate FAIL |

**Node control:** PASS (60k ok; 130k/250k reproduced).

### Why WebKit is BLOCKED locally and settled on the hosted runner

The local host cannot launch WebKit (`MiniBrowser: error while loading shared libraries:
libicudata.so.74`). This is an **environment blocker**, reported honestly as `BLOCKED` (not silently
skipped, not a pass). The hosted `ubuntu-24.04` runner installs WebKit's system libraries via
`npx playwright install --with-deps webkit`, which is the intended provisioning path. On the hosted
run, WebKit's crash floor (currently **unmeasured**, so `null` → probe) is discovered within the
bounded budget. **In R2.1 this is not a free pass:** the WebKit negative control must PASS (the
published defect must be reproduced at the discovered floor). If the bounded probe cannot reproduce
it, the result is `INCONCLUSIVE`, which the aggregate gate treats as **FAIL** (settlement blocked) —
it is never relayed as a success and never a fabricated pass.

## 11. Regression & quality gates

This section distinguishes layers that must **not** be conflated: local runs, the hosted
regression-CI checks, the hosted native-qualification aggregate, and overall settlement. Only the
**hosted native-qualification aggregate** (job `aggregate`, artifact
`sm200-aggregate-verdict-attempt-<n>`, exit 0) can settle the issue; a green regression-CI suite does
**not** stand in for it, and "relevant checks passing" means the **full hosted matrix gate is green**,
never a per-check cherry-pick.

**Local (R2.1 candidate):**

| Gate | Result |
| --- | --- |
| Aggregator regression tests (`sm200-aggregator-gate.spec.ts`) | **16/16 pass** |
| Native worker spec (+ evidence emission) | 3 passed; evidence verdict PASS, distinct thread ids |
| TypeScript build typecheck (`tsc --noEmit -p tsconfig.build.json`) | clean |
| ESLint on changed `.mjs` + specs | clean |
| Workflow YAML parse + `actionlint` (structural) | valid; 0 structural errors |
| Production-source diff vs `origin/main` | **none** |

**Hosted regression CI on PR #208 (the earlier R2 PR):** settlement of `E2E Tests - react`,
`build-and-test`, and `Test Summary` was **not** clean — 25 pass / **3 fail** / 1 skip, where the 3
failures are pre-existing infrastructure issues (a `packages.microsoft.com` 403 and vite
bundling/sourcemap warnings), unrelated to the data-hub sparse code. These hosted regression-CI
results are distinct from (and do not substitute for) the native-qualification aggregate.

**Hosted native qualification matrix:** see §13 for the authoritative per-run result. It must be
`aggregate` = **PASS (exit 0)**, with all required checks green, before any settlement is claimed.

## 12. Residual limitations (honest)

- **Correction of an earlier false statement.** A previous revision of this document claimed the
  hosted qualification *could only be triggered once this workflow file exists on the default branch*
  (i.e. requires merging #208 first). That was **wrong** for R2.1: the workflow now has a
  `pull_request` trigger, so the qualification runs **on the candidate PR itself, before merge**, on
  the tested checkout SHA. `workflow_dispatch`/nightly remain available but are no longer the only
  path. No settlement therefore depends on first merging #208/#this PR.
- **Hosted execution is the sole settler.** The constituent parts are locally certified (candidate
  PASS on Chromium + Firefox; negative control PASS on Chromium + Firefox; Node control PASS;
  aggregator PASS/FAIL paths verified + 16/16 regression tests; native-worker evidence PASS). The
  **hosted** run — which is what exercises WebKit and produces `aggregate-verdict.json` on CI — is
  what settles the issue (§13). A locally-green suite does **not** settle it.
- **WebKit floor is unmeasured.** The WebKit negative control probes rather than asserts, within the
  pinned finite budget (`SM200_PROBE_MAX` 1.2M, `SM200_PROBE_STEP` 200k, `SM200_PROBE_BUDGET_MS`
  45 min; documented before execution, not expanded). Its honest outcome must be PASS (floor found +
  defect reproduced) to count; `INCONCLUSIVE` (budget exhausted / artifact fixed) is a **gate FAIL**,
  surfaced, never hidden and never a pass.
- **The `build-and-test` 403 in the earlier CI** is an `ubuntu-latest` = Ubuntu 26.04 / Microsoft-apt
  issue, not a code defect. This workflow pins `ubuntu-24.04` to avoid it; the pre-existing job is
  left as-is (out of scope).
- The Node-side control drives the published **builder** directly (the actual failure site) rather than
  a pure-JS IndexedDB; the real-IndexedDB provider path is covered by the browser harness and
  `sm200-provider-e2e.spec.ts`.

## 13. Authoritative hosted run record (R2.1)

This section is the single source of truth for the hosted native-qualification result. It is filled
from the hosted `pull_request` run for the R2.1 candidate. **Until a row below shows `aggregate` =
PASS with exit 0, the verdict is `SM-200-SPARSE-PROJECTION-01 — QUALIFICATION INCOMPLETE`.**

| Field | Value |
| --- | --- |
| Tested checkout SHA (`--expect-sha`) | _populate from run_ |
| PR head SHA / base SHA | _populate from run_ |
| Workflow run id / attempt | _populate from run_ |
| `aggregate` verdict (exit) | _populate_ |
| 12 browser scenarios (3 engines × {100k,250k} × {flat,grouped}) | _populate_ |
| Published negative controls (chromium, firefox, webkit) | _populate_ |
| Published Node control | _populate_ |
| Native-worker evidence (250k, distinct threads) | _populate_ |
| Artifacts / run URL | _populate_ |

If ANY mandatory condition in §8 is unmet, the verdict is
`SM-200-SPARSE-PROJECTION-01 — QUALIFICATION INCOMPLETE`, with the exact unmet condition and its
evidence link recorded here.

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

# Native-worker evidence emission
SM200_NATIVE_EVIDENCE=evidence/native-worker.json ./node_modules/.bin/vitest run \
  --config packages/data-hub/vitest.config.ts packages/data-hub/tests/sparse/sm200-native-worker.spec.ts

# Fail-closed gate (strict R2.1 — all three engines, --expect-sha required, --native-worker required;
# there is no --allow-inconclusive-negative-control flag anymore)
node .../aggregate-qualification.mjs --sizes 100000,250000 \
  --expect-sha "$(git rev-parse HEAD)" \
  --candidate chromium=evidence/candidate-chromium.json --candidate firefox=evidence/candidate-firefox.json --candidate webkit=evidence/candidate-webkit.json \
  --negative-control chromium=evidence/negative-control-chromium.json --negative-control firefox=evidence/negative-control-firefox.json --negative-control webkit=evidence/negative-control-webkit.json \
  --published-node evidence/published-node.json --native-worker evidence/native-worker.json \
  --out aggregate-verdict.json
```

Generated with [Continue](https://continue.dev)

Co-Authored-By: Continue <noreply@continue.dev>
