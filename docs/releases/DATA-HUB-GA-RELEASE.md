# Data Hub 1.0.0 — GA Delivery Settlement Report

**Status: FINALIZATION CANDIDATE — PUBLICATION HELD. NOT MERGED. NOT PUBLISHED.**

This is the Section 10 settlement report for the Data Hub 1.0.0 GA. It records the completed
finalization work (workstreams D1, C1, E1, E2, F, G1, G2), the qualification evidence, the
governance state of the two known CI signals, and the precise, ordered publication procedure
that remains **blocked** until the Technical Lead accepts the consolidated candidate.

> Standing directive in force at report time:
> **Do not self-merge the finalization PR. Do not publish any package until the Technical Lead
> accepts the consolidated final candidate.** No package in this family is on npm yet
> (`@smilodon/data-hub@1.0.0` → 404 confirmed).

---

## 1. Summary

- **Packages:** `@smilodon/data-hub@1.0.0`, `@smilodon/data-hub-vanilla@1.0.0`,
  `@smilodon/data-hub-react@1.0.0` — publishable to public npm (E1), all `1.0.0`.
- **Branch:** `release/data-hub-1.0.0-final`, based on the verified merged `main` `6f7f9e3`
  (merge of PR #181). PR #181 is **already merged** and is neither reopened nor reverted.
- **Finalization work on top of `6f7f9e3`:** 8 commits (D1, D1-CI, C1, E1, E2, F, G1, G2) —
  see §4.
- **Verification:** unit suite **608 passed / 14 skipped**, react **22 passed**, vanilla
  **28 passed**; root `tsc --noEmit` **clean (exit 0)**; packed-tarball consumer qualification
  **passes** (E2); D1 integrated qualification **9/9 stages × Chromium/Firefox/WebKit**.
- **CI:** Data Hub / Phase 4 Certification / Phase 4 Performance Baseline / Tests = **success**.
  The only red checks (`H.2G.16`, `CI` E2E) are **inherited from `main`** and classified in §8
  and §9. Neither is a Data Hub code regression.
- **Governance:** the `H.2G.16` 96-difference failure is documented as a **96-record governance
  proposal (G1)** awaiting Technical Lead ratification. The gate is intact and fail-closed.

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

## 4. Finalization workstreams (this branch)

All commits are on `release/data-hub-1.0.0-final`, `6f7f9e3..HEAD`:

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
`source.refresh(revision)`). All snippets are encoded as typed functions in
`packages/data-hub/examples/readme-examples.ts`, typechecked against the workspace source by
root `tsc`.

---

## 8. G1 — H.2G.16 governance proposal (the 96 differences)

The `H.2G.16 Qualification Readiness` workflow compares a certified baseline
(`c1e95d6`) against the candidate and fails closed on any net-new assertion identity. It reports
**96 differences**, all of the shape `{ candidate test, baseline: "missing", candidate: "passed" }`
— net-new assertions, **no** removed assertions and **no** `passed`→`failed` regressions.

- The 96 are ancestors of HEAD, introduced **after** `c1e95d6` by commits `393f19f`, `5702198`,
  `36d8103`, `3fe5fc7`, `bca4ce5`, `b8c5271` (8 P00/P04 spec files).
- Status: **95 passed + 1 `it.fails()`** expected-fail (`p00-fenwick-resize` — "DEFECT (expected
  fail): add into a grown slot after resize is lost"). The expected-fail documents a live
  `FenwickTree.resize()` grow-after-update defect with no production call-site (pending ADR-010);
  it is flagged because it will flip when the defect is fixed and will then require a transition.

**The proposal (`docs/architecture/h2g16/H2G16-G1-96-DIFFERENCES-PROPOSAL.md` +
`H2G16-G1-96-PROPOSED-RECORDS.json`)** supplies all 96 literal records and a combined digest.
The merge was verified to pass `validateManifest` (1060 historical-additions + 3 successors):

| Digest | Value |
| --- | --- |
| existing manifest (967 records) | `3b186209…` (valid) |
| 96-only | `70f4c1d9…` |
| **combined (967 + 96 = 1063)** | `8043207b637052e43e8c491c3553571e42dd2bdad872a75a84246685e6b6d570` |

**This is a Technical Lead decision** — accept-as-is (include the expected-fail record) or
exclude it. The proposal does **not** modify the manifest and does **not** weaken the gate.

---

## 9. G2 — Actual CI conclusions and classification

Recorded in `docs/architecture/h2g16/H2G16-G2-CI-CONCLUSIONS.md`. Key facts:

- **This branch (`63545a4`) is unpushed → no CI runs exist for it yet.** The finalization PR
  will produce the first runs.
- **PR #181 head (`a46f0e3`) and `main` (`6f7f9e3`) DO have runs.** Data Hub, Phase 4
  Certification, Phase 4 Performance Baseline, and Tests = **success** in every run.

**The two failing checks, both inherited from `main` and not Data Hub regressions:**

| Check | Nature | Deterministic? | In Data Hub scope? |
| --- | --- | --- | --- |
| `H.2G.16 Qualification Readiness` | 96 candidate-only assertions | Yes | It *is* the gate over Data Hub spec files → G1 (§8) |
| `CI` → `build-and-test` → Playwright E2E | Cross-browser web-component E2E | No (flake) | No — 0 data-hub refs across all 7 failing specs |

**E2E flake evidence (three runs, ~1080 cases each, `5 failed / ~1060 passed`):** the failing
*set* varies run to run — union of **10** distinct failing tests, only **1** shared across all
three runs (`react-adapter.spec.ts:837:1`, firefox). None of the 7 failing spec files
(`react-adapter`, `chip-enter-exit-animation`, `chip-removal-scroll`, `latest-chip-scroll`,
`option-reopen-active-state`, `selected-label-tooltip`, `group-loading-style-customization`)
reference Data Hub, none were modified by any data-hub commit (`git log 6f7f9e3..HEAD --
tests/e2e/scenarios/` is empty), and prior commits already characterize these exact scenarios
as cross-engine flake (`eb824e7`, `187e8ba`, `ab485a2`, `d998c34`, `4ec9207`).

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
| Tarball integrity | SHA-256 == `ARTIFACTS.json` == `SHA256SUMS.txt` |
| npm registry | `@smilodon/data-hub@1.0.0` → **404** (not yet published) |

---

## 11. Risks and open items

1. **G1 ratification pending** — the `H.2G.16` failure persists until the Technical Lead decides
   accept-as-is vs exclude the expected-fail record, and a separate reviewed change updates the
   manifest digest.
2. **Pre-existing E2E flake in `CI`** — inherited from `main`; tracked separately; not a Data Hub
   blocker. Not claimed to be "always passing" — the claim is only that the failing set is
   non-deterministic and lies entirely outside Data Hub.
3. **NodeNext `.d.ts` limitation** — documented; `Bundler`/`Node10` is the supported contract.
4. **Publication remains HELD** — nothing is on npm; the publish procedure (§13) is not run.

---

## 12. Publication gate (blocked)

The candidate is **not** accepted and **not** published. Publication may proceed only after:

- [ ] Technical Lead accepts the consolidated final candidate.
- [ ] The finalization PR is merged (do **not** self-merge).
- [ ] G1 disposition recorded for `H.2G.16`.
- [ ] A green `Data Hub` workflow run exists for the merged finalization commit.

---

## 13. Publication procedure (to execute ONLY after §12 is satisfied)

Publish in this order, from the merged finalization commit, verifying each tarball against §7:

1. `npm publish` `@smilodon/data-hub@1.0.0` (from `smilodon-data-hub-1.0.0.tgz`,
   SHA-256 `e5cb99cc…`).
2. `npm publish` `@smilodon/data-hub-vanilla@1.0.0` (`1f733a47…`).
3. `npm publish` `@smilodon/data-hub-react@1.0.0` (`2b3c298d…`).

After each publish: confirm the registry `dist.integrity` matches §7, and, after all three,
re-run the packed-consumer fixture against the **published** packages.

---

## 14. Artifact index

- Workstreams: commits `1404828`, `af989a4`, `40fe91b`, `76c3c1b`, `de548db`, `721d795`,
  `63545a4`, `28f0358` (on `6f7f9e3`).
- Qualification: `packages/data-hub/qualification/` (`integrated-browser.*`, `packed-consumer.mjs`,
  `README.md`).
- Consumer modes: `docs/architecture/DATA-HUB-CONSUMER-MODES.md`.
- Governance: `docs/architecture/h2g16/H2G16-G1-96-DIFFERENCES-PROPOSAL.md`,
  `H2G16-G1-96-PROPOSED-RECORDS.json`, `H2G16-G2-CI-CONCLUSIONS.md`,
  `historical-acceptance-manifest.json`.
- Packaging evidence: `docs/releases/DATA-HUB-1.0.0-ARTIFACTS/` (`ARTIFACTS.json`,
  `SHA256SUMS.txt`, `CONSUMER-FIXTURE.md`, `REGISTRY-DRY-RUN.log`, `TYPECHECK-NODENEXT.log`,
  tarballs).
- README + examples: `packages/data-hub/README.md`, `packages/data-hub/examples/readme-examples.ts`.
