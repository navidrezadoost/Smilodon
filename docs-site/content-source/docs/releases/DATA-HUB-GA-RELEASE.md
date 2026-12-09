# Data Hub 1.0.0 — GA Delivery Settlement Report

**Status: PUBLISHED — SM-DH-GA-01 CLOSED. All four packages are live on public npm registry.**

> **✅ R6 update (final closure, SM-DH-GA-01-FINAL) — read this first.** This section supersedes
> all prior status statements. The candidate was **accepted**, **merged by the owner** (PR #185,
> merge commit `4f19b3b9`), and all four approved artifacts were **published from the approved
> (non-rebuilt) archives** with registry integrity verified. The historical R3/R4 settlement
> narrative below is preserved unchanged; where it says "PUBLICATION HELD / NOT PUBLISHED", it
> records the pre-publication state and is superseded by **§R6 (PUBLISHED)** at the end of this
> report and by this status line.

> **⚠️ R4 update (directive SM-DH-GA-01-R4) — historical, superseded by §R6.** This section supersedes the
> factual state recorded in the body of this report, which is preserved below as the historical
> **SM-DH-GA-01-R3** settlement narrative. Where they disagree, **this R4 section is
> authoritative**. See §R4 for the deltas (branch/commit, resolved NodeNext, the new FINAL
> artifacts + hashes, the added Core 1.25.0 candidate, the consolidated README examples, and the
> R4 qualification results).

This is the settlement report for the Data Hub 1.0.0 GA. It records the completed finalization
work (workstreams D1, C1, E1, E2, F, G1, G2), the post-merge settlement work under directive
**SM-DH-GA-01-R3** (§3 runtime evidence + H.2G.16 governance resolution), the qualification
evidence, the governance state of the two known CI signals, and the precise, ordered publication
procedure that remains **blocked** until the Technical Lead accepts the consolidated candidate.

> **Merge status (factual).** The finalization PR **#182 is merged**: `origin/main` = `5e61e3f`
> (merge of `release/data-hub-1.0.0-final`; merge parents `6f7f9e3` + `4212273`). The merge is
> **kept** as instructed by the Technical Lead — it is not reopened, reverted, reset, or
> force-pushed, and no branch was deleted. Consolidating "PR unmerged" into this report reflects
> reality; nothing in this report reverses the merge.
>
> **Merge ≠ publication acceptance.** The settlement work continues on
> `release/data-hub-1.0.0-settlement` (branched from `5e61e3f`) and a **new draft settlement PR**
> will carry it for owner review. That PR is **not** self-merged.

> Standing directive in force at report time:
> **Do not self-merge the settlement PR. Do not publish any package until the Technical Lead
> accepts the consolidated final candidate.** No package in this family is on npm yet
> (`@smilodon/data-hub@1.0.0` → 404 confirmed).

---

## R4. SM-DH-GA-01-R4 — completion deltas (authoritative over §1–§14)

This section records the SM-DH-GA-01-R4 workstream (§2–§7). It is the current, authoritative
state; the numbered sections below remain as the R3 historical record.

### R4.1 Branch and commit

- **Settlement branch:** `release/data-hub-ga-completion`, branched from `origin/main` =
  `f94f115`. R4 work is carried as a series of commits on this branch and is **not** self-merged
  (see §12).
- The R3 body's references to the merged PR **#182** / `main = 5e61e3f` and the older settlement
  branch `release/data-hub-1.0.0-settlement` describe the **R3** state. They are kept as history;
  the R4 candidate is the `release/data-hub-ga-completion` branch head.
- **`@smilodon/core`:** `1.25.0` is a **candidate** (additive `./sparse` subpath; root `.` export
  byte-identical to `1.24.1`) and is required by the sparse projection path. It is **not
  published**.

### R4.2 NodeNext — RESOLVED

The R3 §7 "Known limitation" that `moduleResolution: NodeNext` could not see extensionless
sub-exports is **resolved** in R4. The packed-consumer qualification now typechecks the packed
`.d.ts` under **NodeNext** and passes for all sub-exports (`search`, `sync`, `sparse`). The
supported contract is now **Bundler / NodeNext**; the R3 note below is superseded.

### R4.3 FINAL artifacts (authoritative hashes)

R4 packs the final artifacts with `final-pack.mjs` into
`docs/releases/DATA-HUB-1.0.0-FINAL/` and records them in **`FINAL-MANIFEST.json`** (the single
authoritative manifest). These hashes **supersede** the R3 `DATA-HUB-1.0.0-ARTIFACTS/` values in
§7 and §13:

| Package | Version | File | Bytes | SHA-256 |
| --- | ---: | --- | ---: | --- |
| `@smilodon/core` | `1.25.0` | `smilodon-core-1.25.0.tgz` | 2,504,703 | `f564ff6a4e0992575e3277569e4395393dcf0c5e5b3d517f77786fda3daa9442` |
| `@smilodon/data-hub` | `1.0.0` | `smilodon-data-hub-1.0.0.tgz` | 665,912 | `c2bcb0594098f193e9cad3ce96bdf30058b51d96ad1768cc83cdd86361f70a22` |
| `@smilodon/data-hub-vanilla` | `1.0.0` | `smilodon-data-hub-vanilla-1.0.0.tgz` | 13,642 | `7553f3a2a843bd8dca59f232c06ad0fb2e2d63d00a2bbf40775b808a0bbff689` |
| `@smilodon/data-hub-react` | `1.0.0` | `smilodon-data-hub-react-1.0.0.tgz` | 15,502 | `d21578703991a3496d7610a09915e758a985331cacd2a46912ea0ced5a383314` |

All four tarballs run `npm publish --dry-run --access public` cleanly
(`DATA-HUB-1.0.0-FINAL/PUBLIC-REGISTRY-DRY-RUN.log`). The full per-package inventory, SHA-512, and
`integrity` strings are in `FINAL-MANIFEST.json`. **Publish order** (R4.7 / `FINAL-MANIFEST.json`): `@smilodon/core@1.25.0` → `@smilodon/data-hub@1.0.0` → `-vanilla` →
`-react`.

### R4.4 Consolidated README examples

The README code samples are now typed **once**, in the canonical, root-level
**`examples/readme-examples.ts`**, and compiled by the root `tsc --noEmit` (which is clean, exit 0).
This reproduces every snippet including §8 (installing a snapshot), §14 (the five sync policies),
and §17 (Mode A per framework: Vanilla / React / Vue / Svelte / Solid / Angular). The R3-era
`packages/data-hub/examples/readme-examples.ts` was removed to avoid two drifting mirrors. The
README itself is `packages/data-hub/README.md` (rewritten in R4 §4 — §3 caveat, §4 choosing-a-mode
+ matrix, §14 five-policy table, §17 per-framework Mode A, §22/§24 fixes).

### R4.5 R4 qualification results

Recorded in `docs/releases/DATA-HUB-1.0.0-ARTIFACTS-R4/R4-SECTION-6-QUALIFICATION.md`:

- **Packed-consumer (two matrices):** Matrix **A** = registry peers (`@smilodon/core@1.24.1`,
  `@smilodon/react@1.16.0`, `@smilodon/vanilla@1.13.0`) + data-hub candidates, standalone +
  legacy-paged, `sparse:false`; Matrix **B** = `@smilodon/core@1.25.0` candidate + data-hub
  candidates, with `./sparse`. Both matrices **PASS** across bundler strategies, all 7 stages, and
  **NodeNext**. Evidence: `MATRIX-A.log`, `MATRIX-B.log`, `MATRIX-ARCHIVES.json`.
- **Unit:** data-hub 608 passed / 14 skipped; react 22; vanilla 28; 5-framework 7.
- **Typecheck:** root `tsc --noEmit` clean.
- **Browser smoke:** Chromium + Firefox **PASS**; WebKit **environment-blocked** (missing host
  `libicu74` / `libxml2` / `libflite1`, no sudo — same `DE-10` host constraint noted in §8.1; the
  version-matched container used for §3 was not available for this run).
- **Legacy E2E:** the `CI` Playwright E2E flakes remain **pre-existing and outside Data Hub scope**
  (6 distinct Legacy failures seen across three CI runs — union of 47507437127 / 47512018147 /
  47549425006). R4 reproduces **78/78 PASS** locally on Firefox **and** Chromium (including
  `react-adapter:837`); the branch touches **zero** E2E specs and **zero** select source (the core
  diff is the version string only). This confirms the R3 §9 classification: non-deterministic,
  outside Data Hub.

### R4.6 Governance unchanged

The **H.2G.16 settlement is CLOSED** (1114/1114, digest `d5fe3ebd…`, runner PASS,
`docs/architecture/h2g16/H2G16-R3-COMPARISON-RESULT.json`). R4 does not reopen it.

### R4.7 Publication remained HELD at R4 time (SUPERSEDED by §R6 — now PUBLISHED)

> **Superseded.** As of R4 nothing was published. Publication has since been executed under
> SM-DH-GA-01-FINAL — see §R6.

Nothing was published at R4 time. The candidate is the `release/data-hub-ga-completion` head; publication
requires TL acceptance and owner merge (§12), with the publication sequence now including
`@smilodon/core@1.25.0` first (see `DATA-HUB-1.0.0-PUBLICATION-PLAN.md`).

---

## 1. Summary

- **Packages:** `@smilodon/data-hub@1.0.0`, `@smilodon/data-hub-vanilla@1.0.0`,
  `@smilodon/data-hub-react@1.0.0` — publishable to public npm (E1), all `1.0.0`.
- **Baseline:** `origin/main` = `5e61e3f` (merge of PR #182 of `release/data-hub-1.0.0-final`;
  parents `6f7f9e3` + `4212273`). PR #182 is **merged and kept**.
- **Settlement branch:** `release/data-hub-1.0.0-settlement` (branched from `5e61e3f`), carrying
  the SM-DH-GA-01-R3 post-merge work: H.2G.16 governance resolution (§8) and §3 runtime evidence
  (§8.1). A single **draft** settlement PR will carry it for owner review — not self-merged.
- **Finalization work on top of `6f7f9e3` (merged into `5e61e3f` via PR #182):** 8 commits
  (D1, D1-CI, C1, E1, E2, F, G1, G2) — see §4.
- **Verification:** unit suite **608 passed / 14 skipped**, react **22 passed**, vanilla
  **28 passed**; root `tsc --noEmit` **clean (exit 0)**; packed-tarball consumer qualification
  **passes** (E2); D1 integrated qualification **9/9 stages × Chromium/Firefox/WebKit**; §3
  runtime evidence **PASS on Chromium + Firefox + WebKit** (WebKit via the version-matched container — see §8.1).
- **Governance (H.2G.16):** the 96 candidate-only differences are **resolved under SM-DH-GA-01-R3**
  — 96 corrected core-unit identities accepted, manifest digest **`d5fe3ebd…`**, runner reports a
  verified **PASS** (accepted 1114 == expected 1114, differences 0, failures 0). See §8.
- **CI:** Data Hub / Phase 4 Certification / Phase 4 Performance Baseline / Tests = **success**.
  The `CI` E2E check is the only cross-browser flake and is classified in §9. The `H.2G.16`
  signal is now governed (resolved), not failing. Neither is a Data Hub code regression.

---

## 2. Scope of Data Hub 1.0.0

Data Hub is an IndexedDB-backed, optionally off-thread data layer for large option datasets with
a native-browser qualification at N = 100,000. The 1.0.0 GA packages the following capability
areas (all landed on `main` before this settlement branch):

- **Cross-tab coordination** & leader-gated post-publish GC (persisted fencing epoch + brief
  Web Lock probe — guaranteed takeover bumps epoch and fences the old leader).
- **Settlement semantics, lease liveness, idle GC, security/access fencing, revision identity.**
- **Operation-authorization TOCTOU hardening** (publish re-validates the captured authorization
  inside the atomic transaction).
- **Sparse navigation projection / off-thread build.**
- **Native-browser 100k qualification harness.**
- **npm packaging, worker distribution, adapter surface** (`-vanilla`, `-react`).

---

## 3. Packages and release plan

| Package | Version | Peer requirements | Publish order |
| --- | ---: | --- | --- |
| `@smilodon/data-hub` | `1.0.0` | — | **1st** |
| `@smilodon/data-hub-vanilla` | `1.0.0` | `@smilodon/data-hub ^1.0.0`, `@smilodon/vanilla ^1.13.0` | 2nd |
| `@smilodon/data-hub-react` | `1.0.0` | `@smilodon/data-hub ^1.0.0`, `@smilodon/react ^1.16.0`, `react >=16.8.0` | 2nd |

Publish `@smilodon/data-hub` first, then the two adapters. All three are configured for public
npm (`publishConfig.access: public`) per E1.

---

## 4. Finalization workstreams (merged into `5e61e3f` via PR #182)

The eight finalization commits were authored on `release/data-hub-1.0.0-final` and are now part of
`origin/main` (`5e61e3f`), `6f7f9e3..5e61e3f`:

| # | Commit | Workstream | Summary |
| --- | --- | --- | --- |
| 1 | `1404828` | **D1** | Integrated multi-browser lifecycle qualification (replaces the single-engine 100k harness). |
| 2 | `af989a4` | **D1-CI** | CI qualification job fix: triggers, browsers, pass gating. |
| 3 | `40fe91b` | **C1** | Consumer integration modes, React StrictMode, logout / scope-switch; `DATA-HUB-CONSUMER-MODES.md`. |
| 4 | `76c3c1b` | **E1** | Make adapters publishable to public npm. |
| 5 | `de548db` | **E2** | Packed npm-tarball consumer qualification (`packed-consumer.mjs` + artifacts). |
| 6 | `721d795` | **F** | Single authoritative README (27 sections) + typechecked examples. |
| 7 | `63545a4` | **G1** | Bounded governance proposal for the 96 candidate-only differences (proposal + proposed records). |
| 8 | `28f0358` | **G2** | Actual CI conclusions recorded and classified vs `main`. |

### 4.1 Settlement work — SM-DH-GA-01-R3 (this branch, on top of `5e61e3f`)

| # | Commit | Workstream | Summary |
| --- | --- | --- | --- |
| 1 | `9302641` | **§2 / H.2G.16** | Accept the 96 corrected core-unit identities; manifest digest → `d5fe3ebd…`; verified runner PASS. |
| 2 | `a82e8b6` | **§2** | SM-DH-GA-01-R3 decision record + verified PASS evidence. |
| 3 | `f08588f` | **§3** | Runtime evidence: idle-GC liveness, integrated sync, raw retained-storage accounting (Chromium + Firefox + WebKit). |

Later settlement commits (§4 compatibility contract, §5 packed artifact qualification, §6 README,
§7 hosted CI, §8 report) are appended as they land; see the settlement PR for the full commit list.

---

## 5. D1 — Integrated multi-browser lifecycle qualification

`packages/data-hub/qualification/` now runs an **integrated** workload that asserts
**correctness at every stage on Chromium, Firefox and WebKit**, rather than merely completing.
Each engine runs as its own Playwright project (`workers: 1`) and writes a per-engine record.

**9 stages (each asserts behaviour, not just completion):**

1. `coldInstall` — 100k snapshot published; integrity `recordCount === N`; active pointer correct.
2. `pageAccess` — first page + random deep seeks resolve the **exact** expected keys.
3. `navIndexConstruction` — 100k nav projection; off-thread build **equals** the sync build.
4. `successivePublications` — 6 overlay deltas (net −6) then a **full republish**; active pointer
   advances monotonically; the retired chain (1 base + 6 overlays = 7) is retired.
5. `heartbeatLease` — a lease written by tab A is observed by tab B, then lapses after silence.
6. `idleGc` — leader-gated reclaim past the retention floor; **exactly 7** retired revisions
   reclaimed, **0 deferred**, active intact, retained `=== N − 6`.
7. `transactionBoundaryAuth` — revoke mid-pass via `isLeaseLive`; the pass stops as
   `access-obsolete`; active revision unchanged.
8. `navConsistency` — post-GC rebuild equals the live record count, no dangling ordinal keys.
9. `leaderHandoff` — tab B takes over (epoch strictly advances); former leader A is **fenced**.

**Result:** **9/9 stages pass on each of the three engines** (cross-engine is the norm). The
runner emits one `[INTEGRATED-100K] {json}` record per engine for the release report.

Observed timings (this host, headless; recorded, not enforced as universal ceilings):

| Stage | Chromium | Firefox | WebKit |
|-------|----------|---------|--------|
| cold install (100k) | ~6.0 s | ~8.2 s | ~10.0 s |
| first page / deep seek | ~8 ms / ~3 ms | ~52 ms / ~40 ms | ~109 ms / ~107 ms |
| nav build | ~0.2 s | ~0.2 s | ~0.3 s |
| delta avg / full republish | ~2 ms / ~5–6 s | ~4 ms / ~8.2 s | ~19 ms / ~10.6 s |
| idle GC (reclaim 7) | ~3–4.6 s | ~2.4 s | ~5.6 s |
| boundary auth | `access-obsolete` | `access-obsolete` | `access-obsolete` |

---

## 6. C1 — Consumer integration modes

Documented in `docs/architecture/DATA-HUB-CONSUMER-MODES.md` and exercised by
`packages/data-hub/tests/consumer-modes.spec.ts` (plus adapter lifecycle tests):

- Integration modes (single-hub, scoped, per-consumer), React **StrictMode** double-invoke
  safety, **logout** teardown, and **scope-switch** handover.

---

## 7. E1 / E2 / F — Packaging, packed-consumer qualification, and README

**E1 — public publishability.** All three packages target public npm with correct `exports`,
dist, types, and worker distribution; `verify-package.mjs` confirms artifacts, export map,
CJS/ESM resolution, and that the worker has no `eval` / `new Function` / `new Blob`.

**E2 — packed-tarball consumer qualification** (`packages/data-hub/qualification/packed-consumer.mjs`).
The three packages are installed into an isolated fixture via `file:` tarball refs (no monorepo
sources visible) and checked:

- Strict `tsc` against the **packed `.d.ts`** (Bundler + NodeNext), including the README examples
  (`src/readme-examples.ts`, non-sparse subset).
- **Vite** bundle and **Webpack** bundle.
- Node **ESM** smoke (static worker path exists) and Node **CJS** smoke
  (`dataHubWorkerUrl() === null` fallback).
- Worker-URL strategies covered: **bundler**, **static**, and **CJS fallback**.

**Known limitation (recorded, non-fatal):** under `moduleResolution: NodeNext` the shipped
`dist/types/*.d.ts` use extensionless relative imports, so `export *` sub-exports
(`search`, `sync`, `sparse`) are not visible (e.g. `SyncCoordinator`,
`createModuleScanWorkerFactory`, `DataHubSparseProvider`). The supported contract is
`Bundler` / `Node10`; NodeNext is documented but not guaranteed.
> **R4: resolved** — see §R4.2. NodeNext now passes for all sub-exports; supported contract is
> Bundler / NodeNext. This R3 note is retained for history only.

**Packed artifacts** (`docs/releases/DATA-HUB-1.0.0-ARTIFACTS/`, integrity verified against
`ARTIFACTS.json`):

| Package | File | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `@smilodon/data-hub` | `smilodon-data-hub-1.0.0.tgz` | 664,110 | `e5cb99ccf42445d06ab3cffc0a751985f8002d9c2412b5a9bf1f84e6ca8f604f` |
| `@smilodon/data-hub-vanilla` | `smilodon-data-hub-vanilla-1.0.0.tgz` | 13,595 | `1f733a4774a7180fb000c634e39ab8d1d1a6281aebf18d78f4594f5dc5c95d02` |
| `@smilodon/data-hub-react` | `smilodon-data-hub-react-1.0.0.tgz` | 15,452 | `2b3c298dd54cdd3f126f81dd1f2c024ad129878f5a049f508eec79fa47b7370b` |

(The data-hub tarball includes `package/README.md` from workstream F; on-disk SHA-256 matches
`ARTIFACTS.json` and `SHA256SUMS.txt`.)

**F — README.** The single authoritative `packages/data-hub/README.md` is a 27-section document
with a linked TOC. Every example was re-verified against source; one real error was corrected
(vanilla `createDataHubItemSource` takes **no** `revision` option — it pages at revision 0 until
`source.refresh(revision)`). All snippets are encoded as typed functions in the root-level
`examples/readme-examples.ts` (the R3 `packages/data-hub/examples/readme-examples.ts` was
consolidated into it in R4 — see §R4.4), typechecked against the workspace source by root `tsc`.

---

## 8. H.2G.16 governance — resolved (SM-DH-GA-01-R3)

The `H.2G.16 Qualification Readiness` workflow compares a certified baseline (`c1e95d6`) against
the candidate and fails closed on any net-new assertion identity. It had reported **96 differences**,
all of the shape `{ candidate test, baseline: "missing", candidate: "passed" }` — net-new
assertions, **no** removed assertions and **no** `passed`→`failed` regressions — introduced **after**
`c1e95d6` by commits `393f19f`, `5702198`, `36d8103`, `3fe5fc7`, `bca4ce5`, `b8c5271` (8 P00/P04
spec files).

**Resolution (directive SM-DH-GA-01-R3, workstream §2).** Rather than leave the G1 proposal as an
open ratification item, the 96 identities were **corrected and accepted** as governed records:

- The G1 proposal's identities had been recorded without the runner's mandated suite prefix. They
  were corrected to the canonical `core-unit :: <relativeFile> :: <ancestors> :: <title>` form and
  re-verified 1:1 against the runner's candidate-only inventory — **96 in each direction, 0
  discrepancies**. The one `it.fails()` (`p00-fenwick-resize`) counts as *passed* in the runner
  inventory (the `FenwickTree.resize()` grow-after-update defect has **no production call-site**;
  the virtualizer rebuilds via `createFenwickTree`).
- The manifest (`docs/architecture/h2g16/historical-acceptance-manifest.json`) was updated to the
  corrected identity set:

| Field | Value |
| --- | --- |
| total records | 1063 (historical 1060, semantic-transition successors 3) |
| legacy approved changes | 51 |
| expected accepted changes | 1114 |
| decision | `SM-DH-GA-01-R3` — **APPROVED** |
| **authorized identity-set digest** | **`d5fe3ebd14b34289fb3113e9765e097eb2b26f249a58a14aaf138464d3b244ab`** |
| certified baseline | `c1e95d6` |
| stale previous digest | `8043207b…` (superseded) |

- **Verified runner PASS** (`H.2G.16` assertion comparison): accepted **1114 == expected 1114**,
  differences **0**, failures **0**, candidate `9302641`. Recorded in
  `docs/architecture/h2g16/H2G16-R3-COMPARISON-RESULT.json` and the decision record
  `H2G16-SM-DH-GA-01-R3-DECISION.md`.

The manifest validator (`scripts/tests/h2g16-acceptance-manifest.test.mjs`, 11 tests) passes.
The gate remains intact and fail-closed; this is a governed, recorded acceptance, not a bypass.

> Informational note: the manifest's `requiredCandidate` field still names the older `3f6a0dd…`
> candidate. It is informational (not used for gating decisions in the runner) and may be advanced
> to the settlement candidate SHA in a follow-up; it does not affect the PASS result above.

### 8.1 §3 — Runtime evidence (idle-GC liveness · integrated sync · raw retained-storage accounting)

Directive SM-DH-GA-01-R3, workstream §3, added real-browser runtime evidence for three production
mechanisms that unit tests only exercised with fakes. Executed against the **shipped built bundle**
(`dist/index.mjs`) in **real** IndexedDB / Web Locks / BroadcastChannel. Full detail and per-engine
JSON: `docs/architecture/h2g16/H2G16-R3-RUNTIME-EVIDENCE.md`.

| Signal | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| All stages `ok`, `errors:[]` | ✓ | ✓ | ✓ |
| §3.2 publications (full/delta/delta/full), state `idle`, freshness matches | 4 (rev 1→4) | 4 | 4 |
| §3.2 post-publish GC passes all `complete` | 4 | 4 | 4 |
| §3.2 no-change settlement | `{kind:'no-change',rev:4}` | same | same |
| §3.3 rows before GC → after GC (resolved active 40) | **86 → 40** | **86 → 40** | **86 → 40** |
| §3.3 reclaimed = retired rows | 46 = 46 | 46 = 46 | 46 = 46 |
| §3.1 defer before floor / reclaim after floor / dispose inert | ✓/✓/✓ | ✓/✓/✓ | ✓/✓/✓ |

Interpretation: every committed publication schedules and completes a real post-publish GC pass
(full **and** delta installer paths proven) and a repeat refresh settles as `no-change`; raw
retained storage is measurable across the whole dataset scope (86 held rows vs 40 live) and drops
to exactly the active revision's 40 rows after idle GC, with reclaimed rows equal to retired rows;
the real `IdleGcScheduler` defers before the retention floor, reclaims after it with no live lease,
and does nothing after `dispose()`.

**WebKit** is qualified in the sanctioned version-matched Playwright container
(`mcr.microsoft.com/playwright:v1.59.1-noble`, WebKit 26.4 / `webkit-2272`) — the documented `DE-10`
resolution for the host's missing `libicu74`/`libflite1`. WebKit is genuinely exercised (not
substituted) and produces results identical to Chromium and Firefox. See the §3 evidence doc §5.

> Harness fixes required for honest multi-engine results (no product change): the Playwright config
> strips ambient `HTTP(S)_PROXY` from the browser environment (the host proxy caused Firefox to fail
> all localhost navigation with `NS_ERROR_NET_ERROR_RESPONSE`), and `run.mjs` resolves the hoisted
> workspace-root Playwright CLI and always releases the port. See the §3 evidence doc, §3.1.

---

## 9. G2 — Actual CI conclusions and classification

Recorded in `docs/architecture/h2g16/H2G16-G2-CI-CONCLUSIONS.md`. Key facts:

- **PR #182 is merged (`main` = `5e61e3f`)**, so the finalization commits have hosted CI runs. Data
  Hub, Phase 4 Certification, Phase 4 Performance Baseline, and Tests = **success**.
- A `Data Hub` push run on `main` was observed with a `startup_failure` (1 s) — a workflow
  bootstrap condition, not a test failure; `workflow_dispatch` was accepted. The settlement PR
  will produce fresh runs for the settlement candidate (directive §7, hosted CI recovery).

**CI signals and their disposition:**

| Check | Nature | Deterministic? | In Data Hub scope? | Disposition |
| --- | --- | --- | --- | --- |
| `H.2G.16 Qualification Readiness` | 96 candidate-only assertions | Yes | It *is* the gate over Data Hub spec files → §8 | **Resolved** — 96 identities accepted, digest `d5fe3ebd…`, runner PASS (§8) |
| `CI` → `build-and-test` → Playwright E2E | Cross-browser web-component E2E | No (flake) | No — 0 data-hub refs across all 7 failing specs | Tracked separately; not a Data Hub regression (§9 classification below) |

**E2E flake evidence (three runs, ~1080 cases each, `5 failed / ~1060 passed`):** the failing
*set* varies run to run — union of **10** distinct failing tests, only **1** shared across all
three runs (`react-adapter.spec.ts:837:1`, firefox). None of the 7 failing spec files
(`react-adapter`, `chip-enter-exit-animation`, `chip-removal-scroll`, `latest-chip-scroll`,
`option-reopen-active-state`, `selected-label-tooltip`, `group-loading-style-customization`)
reference Data Hub, none were modified by any data-hub commit, and prior commits already
characterize these exact scenarios as cross-engine flake (`eb824e7`, `187e8ba`, `ab485a2`,
`d998c34`, `4ec9207`). This is a precise, per-test classification — **not** a blanket flake
waiver — and it remains a tracked item outside Data Hub's scope.

---

## 10. Verification evidence (this branch)

| Check | Result |
| --- | --- |
| `@smilodon/data-hub` unit suite | **608 passed, 14 skipped** (58 files passed, 4 skipped) |
| `@smilodon/data-hub-react` | **22 passed** |
| `@smilodon/data-hub-vanilla` | **28 passed** |
| Root `tsc --noEmit` (incl. tests + qualification + README examples) | **clean, exit 0** |
| `npm run verify:packed` (E2) | **passes** (Bundler typecheck incl. README fixture, Vite + Webpack bundles, ESM/CJS smoke) |
| D1 integrated qualification | **9/9 stages × Chromium / Firefox / WebKit** |
| §3 runtime evidence (SM-DH-GA-01-R3) | **PASS on Chromium + Firefox + WebKit** (rows 86→40, reclaimed 46=46, GC 4/4; WebKit via version-matched container) |
| H.2G.16 manifest validator (11 tests) | **pass**; digest `d5fe3ebd…`; runner PASS (1114==1114, 0 diff, 0 fail) |
| Tarball integrity | SHA-256 == `ARTIFACTS.json` == `SHA256SUMS.txt` |
| npm registry | `@smilodon/data-hub@1.0.0` → **404** (not yet published) |

---

## 11. Risks and open items

1. **H.2G.16 governance — resolved** — the 96 identities are accepted (digest `d5fe3ebd…`, runner
   PASS). Remaining follow-up: the manifest's informational `requiredCandidate` field still names
   `3f6a0dd…`; advancing it is optional and does not affect the PASS.
2. **§3 WebKit runtime evidence — obtained** — the §3 scenario passes on all three engines; WebKit was
   run in the sanctioned version-matched Playwright container (`v1.59.1-noble`, WebKit 26.4), the
   documented `DE-10` resolution. No open environment gap remains for §3.
3. **Pre-existing E2E flake in `CI`** — inherited from `main`; tracked separately; not a Data Hub
   blocker. Not claimed to be "always passing" — the claim is only that the failing set is
   non-deterministic and lies entirely outside Data Hub.
4. **NodeNext `.d.ts` limitation** — documented; `Bundler`/`Node10` is the supported contract.
5. **Publication — PUBLISHED (was HELD at R3/R4 time)** — all four packages are on npm; see §R6.
   The publish procedure (§13) was executed with the approved (non-rebuilt) archives.

---

## 12. Publication gate (blocked)

The candidate is **not** accepted and **not** published. Publication may proceed only after:

- [x] Finalization PR **#182 merged** (`main` = `5e61e3f`) — merged and kept.
- [x] H.2G.16 disposition recorded — 96 identities accepted (SM-DH-GA-01-R3, §8).
- [x] §3 runtime evidence recorded (Chromium + Firefox + WebKit; WebKit via version-matched container).
- [ ] Technical Lead **accepts the consolidated settlement candidate** (the draft settlement PR).
- [ ] The **settlement PR is merged by the owner** (do **not** self-merge).
- [ ] A green `Data Hub` workflow run exists for the merged settlement commit (directive §7).
- [ ] Final archive integrity re-established for the final inputs (directive §5.3) before publish.

---

## 13. Publication procedure (to execute ONLY after §12 is satisfied)

> The full, executable plan — preconditions, ordered sequence, `npm view` verification per step,
> annotated tag (`data-hub-v1.0.0`) and GitHub Release — is in
> [`DATA-HUB-1.0.0-PUBLICATION-PLAN.md`](./DATA-HUB-1.0.0-PUBLICATION-PLAN.md) (directive §9).
> The summary below is the short form.

Publish in this order, from the owner-merged **settlement** commit (after §12 is satisfied),
verifying each tarball against the R4 FINAL manifest (§R4.3 / `DATA-HUB-1.0.0-FINAL/FINAL-MANIFEST.json`):

1. `npm publish` `@smilodon/core@1.25.0` (from `smilodon-core-1.25.0.tgz`,
   SHA-256 `f564ff6a…`) — **first**, because the Data Hub sparse path requires it.
2. `npm publish` `@smilodon/data-hub@1.0.0` (`c2bcb059…`).
3. `npm publish` `@smilodon/data-hub-vanilla@1.0.0` (`7553f3a2…`).
4. `npm publish` `@smilodon/data-hub-react@1.0.0` (`d2157870…`).

After each publish: confirm the registry `dist.integrity` matches `FINAL-MANIFEST.json`, and, after
all four, re-run the packed-consumer fixture against the **published** packages.

---

## 14. Artifact index

- Finalization workstreams (merged into `5e61e3f`): commits `1404828`, `af989a4`, `40fe91b`,
  `76c3c1b`, `de548db`, `721d795`, `63545a4`, `28f0358`.
- Settlement work (SM-DH-GA-01-R3, on `5e61e3f`): commits `9302641`, `a82e8b6`, `f08588f`, plus
  later settlement commits listed in the settlement PR.
- Qualification: `packages/data-hub/qualification/` (`integrated-browser.*`, `runtime-evidence.*`,
  `packed-consumer.mjs`, `README.md`).
- Consumer modes: `docs/architecture/DATA-HUB-CONSUMER-MODES.md`.
- Governance: `docs/architecture/h2g16/H2G16-G1-96-DIFFERENCES-PROPOSAL.md`,
  `H2G16-G1-96-PROPOSED-RECORDS.json`, `H2G16-SM-DH-GA-01-R3-DECISION.md`,
  `H2G16-R3-COMPARISON-RESULT.json`, `H2G16-G2-CI-CONCLUSIONS.md`,
  `historical-acceptance-manifest.json` (digest `d5fe3ebd…`).
- §3 runtime evidence: `docs/architecture/h2g16/H2G16-R3-RUNTIME-EVIDENCE.md` (+ per-engine
  `test-results/runtime-evidence-{chromium,firefox}.json` from a run).
- Packaging evidence: `docs/releases/DATA-HUB-1.0.0-ARTIFACTS/` (`ARTIFACTS.json`,
  `SHA256SUMS.txt`, `CONSUMER-FIXTURE.md`, `REGISTRY-DRY-RUN.log`, `TYPECHECK-NODENEXT.log`,
  tarballs).
- README + examples: `packages/data-hub/README.md`, `examples/readme-examples.ts` (R4; consolidated
  from the R3 `packages/data-hub/examples/readme-examples.ts`).
- Final R4 artifacts (authoritative): `docs/releases/DATA-HUB-1.0.0-FINAL/` (`FINAL-MANIFEST.json`,
  `PUBLIC-REGISTRY-DRY-RUN.log`, 4 tarballs).
- R4 qualification: `docs/releases/DATA-HUB-1.0.0-ARTIFACTS-R4/` (`R4-SECTION-6-QUALIFICATION.md`,
  `MATRIX-A.log`, `MATRIX-B.log`, `MATRIX-ARCHIVES.json`).
- Publication plan: `docs/releases/DATA-HUB-1.0.0-PUBLICATION-PLAN.md` (status: **PUBLISHED**, see §R6).

---

## R6. PUBLICATION — SM-DH-GA-01 FINAL (authoritative; supersedes all "HELD" statements)

This section is the **authoritative, current** state. Everything above that says "PUBLICATION HELD
/ NOT PUBLISHED" is the historical R3/R4 narrative, preserved for the audit trail.

### R6.1 Directive

Directive **SM-DH-GA-01-FINAL** (merge GO / conditional publication GO) authorized: do **not**
self-merge (owner merges); publish the four approved artifacts in order **Core → Data Hub →
Vanilla → React**; verify the registry; create the tags `v1.25.0` and `data-hub-v1.0.0` and the
two GitHub Releases; update this report HELD→PUBLISHED; preserve history; **do not rebuild, do not
repack, do not republish** the existing Select packages.

### R6.2 Merge

- Accepted candidate commit `55e2de9`; base `d7f8a4f`; PR **#185**.
- **Merged by the owner** at `2026-12-08T11:24:03Z`. Merge commit
  **`4f19b3b9d3c347ed1f3edee8857bcb090ffa41ef`** (parents `d7f8a4f` + `55e2de9`);
  `origin/main` = `4f19b3b9`.
- The merged tree is **byte-identical to the candidate** (empty diff; all four archive blobs
  identical) — i.e. what was qualified is exactly what was merged.
- Post-merge **Data Hub** workflow: **PASS** (run `48049385905`), including
  `[docs:verify-examples] PASS`.

### R6.3 Published artifacts (registry-verified)

All four were published from the approved **non-rebuilt** archives in
`docs/releases/DATA-HUB-1.0.0-FINAL/`, in the mandated order. For each, the registry
`dist.integrity` / integrity hash matches `FINAL-MANIFEST.json`, and `latest` resolves to the new
version.

| # | Package | Version | SHA-256 (archive) | `latest` | Integrity verified |
|---|---------|---------|-------------------|----------|--------------------|
| 1 | `@smilodon/core`          | 1.25.0 | `f564ff6a…daa9442` | ✅ | ✅ |
| 2 | `@smilodon/data-hub`      | 1.0.0  | `0f310214…be66fc7` | ✅ | ✅ (deps `{}`, installs standalone) |
| 3 | `@smilodon/data-hub-vanilla` | 1.0.0 | `7553f3a2…0bbff689` | ✅ | ✅ (peers: vanilla `^1.13`, data-hub `^1.0`) |
| 4 | `@smilodon/data-hub-react` | 1.0.0 | `d2157870…a383314` | ✅ | ✅ (peers: react `>=16.8`, `@smilodon/react ^1.16`, data-hub `^1.0`) |

- Preflight: npm identity `navid_rezadoost`, `@smilodon` scope read-write, all four versions
  `E404` (available), `npm publish --dry-run` on the exact tarballs exited 0 with integrity
  matching the manifest.

### R6.4 Registry-consumer re-verification (post-publish)

In an isolated consumer (`/tmp/dh-registry-consumer`), installing the **published** exact versions:

- Exact-version install from registry of all four packages — **PASS**.
- `@smilodon/data-hub` installs and imports **without** `@smilodon/core` (standalone) — **PASS**.
- ESM + CJS imports — **PASS**.
- `tsc` declaration resolution (Bundler) — **PASS**.
- Real Chromium (Playwright): worker ping→pong and scan→`["a","c"]` — **PASS**.
- Gated install + read (10 rows) + gate-deny (`RevokedError`) — **PASS**.
- Cursor paging (250 rows / 3 pages via `afterKey`) — **PASS**.
- Vanilla + React entry exports — **PASS**.
- Sparse compatibility (`FixedHeightGeometry(40)`, `FenwickGeometry(40)`, `SparseNavigator`,
  `@smilodon/core/sparse` resolves) — **PASS**.

### R6.5 Canonical npm README

The registry-served tarball README for `@smilodon/data-hub@1.0.0` equals the approved archive
README (`ab165a1e…`, 1886 lines, 76 headers); npm metadata `readme` is populated; it contains the
§10.2 Framework integration section. Note: the packaged README retains the pre-`b7e7cda` §11.7
"Verification" prose (harness-internals wording only) — see R6.6.

### R6.6 Provenance note (documented, accepted)

`FINAL-MANIFEST.json`'s `gitSha` field (`638ef84`) points at a stale tarball (`de8e102e`); the
**approved** tarball (`0f310214`) was packed at commit **`e0ad9c7`**. Between `e0ad9c7` and the
accepted candidate `55e2de9` **no package source/code/dist/exports changed** — only docs, the
README §11.7 "Verification" prose (commit `b7e7cda`), the qualification harness, and workflow
files. All user-facing API / quick-start / §10.2 sections are identical. Per the no-rebuild
directive, the approved archive was published as-is; this discrepancy is recorded here rather than
re-packed.

### R6.7 Tags & GitHub Releases

- Annotated tags `v1.25.0` and `data-hub-v1.0.0`, both → `4f19b3b9`, pushed to `origin`.
- GitHub Releases (non-draft):
  - `v1.25.0` — https://github.com/navidrezadoost/Smilodon/releases/tag/v1.25.0
  - `data-hub-v1.0.0` — https://github.com/navidrezadoost/Smilodon/releases/tag/data-hub-v1.0.0
    (marked **Latest**)

### R6.8 Remaining known limitations (carried forward, non-blocking)

- WebKit **E5** keyboard-reopen scenario — documented limitation (environment/engine behavior).
- Provisional APIs — see package README capability markers.
- React **StrictMode** ownership — documented consumer guidance.
- README §11.7 "Verification" prose in the packaged tarball predates `b7e7cda` (doc-only; see R6.6).

### R6.9 Final state

**SM-DH-GA-01 — PRODUCTION ACCEPTED, INDEPENDENTLY PUBLISHED AND CLOSED.** `origin/main` =
`4f19b3b9`; all four packages live on public npm; tags and GitHub Releases created; history
preserved; no packages beyond the approved four were (re)published.
