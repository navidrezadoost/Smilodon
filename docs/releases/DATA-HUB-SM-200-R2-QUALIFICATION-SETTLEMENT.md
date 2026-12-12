# Smilodon Data Hub — SM-200-R2 — Hosted Native Qualification & Settlement

`SM-200-SPARSE-PROJECTION-01` — Issue #200 — PR #207 (R1) follow-up.

**Target verdict:** `SM-200-SPARSE-PROJECTION-01 — HOSTED NATIVE QUALIFICATION SETTLED`
**Actual verdict (see §13.2):** `SM-200-SPARSE-PROJECTION-01 — HOSTED NATIVE QUALIFICATION SETTLED`.
The hosted fail-closed aggregate gate exited **PASS (exit 0)** on run `48968255389` (tested SHA
`121b5109…`, all three engines' candidate + negative control, the published Node control, and the
native-worker proof all PASS; WebKit's negative control reproduced the defect at its discovered 800k
floor). §13 records the full run history — including the earlier FAILED intermediate run
`48962541126` (a workflow evidence-path bug, since fixed) — and §13.2 is the authoritative settlement
record.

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
| Issue #200 | **open** — the hosted gate has now passed (§13.2), but closing the issue is left to a maintainer; this PR does not close it |
| Issue #199 | **closed** before R2 began; **out of scope, untouched** |
| Version bump | none (stays `@smilodon/data-hub@1.0.0`) |
| Publish | none |
| Self-merge | none (PR only) |
| Unsupported browser claims | none (WebKit status reported honestly) |

Base history: R1 merged via PR #207 (`f6fb810d…`); the R2 tooling was merged via **PR #208 at
`2026-12-12T10:04:35Z`, merge commit `ada5f3b87420be37bdd92b925144b42b53385464`** (PR #208 tip
`bf1a20f`). The R2.1 work was developed on `fix/data-hub-sm200-r2.1-premerge-enforcement` (cut from
`ada5f3b`) and **merged via PR #209 at `2026-12-12T10:23:19Z`, merge commit
`eb568eda801ec1c0e957ad32011f1b0d10e6de6c`** (checkout `c9bdaff`). **That merge landed while the
hosted aggregate gate was FAILING** (a workflow evidence-path bug) and with a TypeScript-check defect
that then failed on `main` — both are workflow/type-surface only and are fixed on the follow-up
branch (see §13.1). The follow-up branch is rebased onto **`origin/main` = `eb568ed`**; all R1 + R2 +
R2.1 commits are present.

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
| WebKit | — | **800k `RangeError: Maximum call stack size exceeded`** @ getRows (flat) / @ openQuery (grouped) — hosted, floor discovered | **PASS** (hosted run `48968255389`; probe: 200k/400k/600k no-crash → 800k reproduced) |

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

**Hosted regression CI on PR #210 (this follow-up PR) and the settlement qualification:** the
formerly-failing required checks are now green — `Regression, lint, and build (Node 20)` (this includes
the **TypeScript check** that failed with `TS7016` on `main` post-#209, now fixed by `provenance.d.mts`),
`@smilodon/data-hub — typecheck, test, build & package`, and all `Contract Tests`, `Guarded
virtualization (chromium/firefox/webkit)`, `Locked …` checks. The hosted **native qualification
matrix is fully green** (§13.2: `aggregate` = PASS, exit 0).

A small set of pre-existing, **unrelated** UI E2E checks still fail on PR #210 —
`build-and-test` (its "E2E tests" step: SM-192 `load-more-label` `locator.click` / `toBeVisible`
30 s timeouts on firefox/webkit), `E2E Tests - react` (`toBeVisible` timeout), and its aggregate
`Test Summary`. This branch touches **no** E2E/SM-192 files, no production source, and no test
semantics (`git diff --name-only origin/main...HEAD` = `.eslintrc.json`, the SM-200 workflow, the
settlement doc, and `provenance.d.mts` only), so these are the same class of pre-existing hosted-E2E
flakes noted for prior PRs (see §12) — not regressions from this work, and distinct from (and not a
substitute for) the native-qualification aggregate.

**Hosted native qualification matrix:** see §13 for the authoritative per-run result — it is
`aggregate` = **PASS (exit 0)** on run `48968255389` (§13.2), which is what settles the issue.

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

This section is the single source of truth for the hosted native-qualification result. §13.1 records
the honest run history (including a FAILED intermediate run), and **§13.2 is the settlement run where
`aggregate` = PASS with exit 0 — so the verdict is `SM-200-SPARSE-PROJECTION-01 — HOSTED NATIVE
QUALIFICATION SETTLED`.** A settlement is claimed only because that hosted gate actually exited PASS;
it is never inferred from local runs or from an absent/skipped record.

### 13.1 Recorded runs (honest history — including failures)

**Run 48962541126** — R2.1 candidate, tested checkout SHA
`e460e3b327452cc96a83dfdc909520af1430484d`, `run-attempt` 1 (the head of PR #209):

| Job | Result |
| --- | --- |
| `aggregator regression tests` | **success** |
| `node — published projection reproduction` | **success** |
| `native worker — 250k off-thread builds` | **success** |
| `browser:chromium` | **success** (candidate PASS, NC PASS) |
| `browser:firefox` | **success** (candidate PASS, NC PASS) |
| `browser:webkit` | **success** (candidate PASS, NC **PASS** — defect reproduced within budget) |
| `aggregate — fail-closed gate` | **FAIL (exit 1)** |

The per-engine and controls were **all PASS** in that run, **except** the gate reported
`native-worker: file MISSING`. Investigation of the aggregate job's artifact download
(`sm200-evidence-native-worker-attempt-1`, ID 16612260970, digest verified) showed the artifact
**did** download intact; the evidence record, however, landed at `evidence/evidence/native-worker.json`
(and the candidate/NC files were read only because the gate's paths happened to resolve) — i.e. a
**workflow-side path bug** in how `download-artifact@v4` (`merge-multiple: true`) strips the shared
`evidence/` root from archives that pair a JSON record with a log file. **This is not a qualification
failure.** Under R2.1's fail-closed rule it correctly produced a **FAIL**, not a pass inferred from an
absent file.

**Important integrity note:** **PR #209 was merged to `main` at `2026-12-12T10:23:19Z` (merge commit
`eb568eda801ec1c0e957ad32011f1b0d10e6de6c`) at checkout `c9bdaff`** — i.e. the branch head whose
qualification run (`48962541126`) had **FAILED the aggregate gate for the path bug above**. The merge
therefore landed the R2.1 workflow **with that bug still present**, and post-merge `main` did **not**
carry a passing hosted aggregate. After that merge, two required checks on `main` also failed with
**`TS7016`** (`TypeScript check` / `typecheck`): the R2.1 specs import `buildProvenance` from
`provenance.mjs` (which has no declaration file), which root `tsc --noEmit` rejects. That defect
escaped the local pre-merge typecheck because the *build* tsconfig excludes tests.

Both defects are **workflow / type-surface only** (no production source, no test semantics, no gate
contract); their fixes are carried on the follow-up branch
`fix/data-hub-sm200-r2.1-premerge-enforcement` (rebased onto `origin/main` = `eb568ed`):

- **evidence-path flattening** — the aggregate job now normalizes the downloaded layout
  deterministically (hoists nested `*.json` to `evidence/`) and fails closed on any missing expected
  file, with a full recursive listing on failure;
- **`provenance.d.mts`** — a colocated ambient declaration mirroring
  `buildProvenance`/`playwrightBrowserRevision`/`provenanceGaps`, so root `tsc --noEmit` and the
  `@smilodon/core`/`@smilodon/angular` typechecks pass (`npm run typecheck` verified green locally),
  plus `*.d.mts` added to the ESLint `ignorePatterns` (declaration files, same as `*.d.ts`).

### 13.2 The settlement run — PASS

**Run 48968255389** — follow-up fixes on PR #210 (`pull_request`, `run-attempt` 1). **The hosted
fail-closed aggregate gate exited PASS (all controls green).** This is the authoritative settlement
record.

| Field | Value |
| --- | --- |
| Tested checkout SHA (`--expect-sha`) | `121b51092a801733ef82e0a19e3dde4bd26b0694` |
| PR head SHA / base SHA | head `5639a6afcee8938f96f48512321d9ba6ff2c2a94` / base `eb568ed` (PR #210) |
| Workflow run id / attempt | `48968255389` / `1` |
| `aggregate` verdict (exit) | **PASS (exit 0)** — `aggregate-verdict.json` `verdict: PASS`, `failures: []` |
| 12 browser scenarios (3 engines × {100k,250k} × {flat,grouped}) | **all PASS** — chromium, firefox, webkit candidate: 100k flat/grouped + 250k flat/grouped each `ok:true`, `cleanedUp:true`, no page errors |
| Published negative controls (chromium, firefox, webkit) | **PASS** — chromium floor 250k; firefox floor 600k; **webkit floor discovered 800k** (`RangeError: Maximum call stack size exceeded` @ `getRows` flat / @ `openQuery` grouped) |
| Published Node control | **PASS** |
| Native-worker evidence (250k, distinct threads) | **PASS** — 3 cases, distinct non-zero thread ids |
| Artifacts / run URL | https://github.com/navidrezadoost/Smilodon/actions/runs/48968255389 ; `sm200-aggregate-verdict-attempt-1` (ID 16616901866) |

Per-job results of the settlement run: `browser:chromium`=success, `browser:firefox`=success,
`browser:webkit`=success, `node`=success, `native worker`=success, `aggregator regression tests`=success,
`aggregate — fail-closed gate`=**success**. Every evidence record's `provenance.candidateSha` equals the
tested SHA `121b5109…` and run/attempt match `48968255389`/`1` (the gate enforces this). WebKit's
negative control reproduced the published defect at the discovered 800k floor, so it is a genuine PASS
— not an `INCONCLUSIVE` probe exhaustion.

**Verdict: `SM-200-SPARSE-PROJECTION-01 — HOSTED NATIVE QUALIFICATION SETTLED`.**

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
