# Data Hub Release Candidate — @smilodon/data-hub 1.0.0 (GA)

> **⚠️ SUPERSEDED — historical release-candidate record (head `3e798c7`).**
> The authoritative GA delivery settlement report is now
> [`docs/releases/DATA-HUB-GA-RELEASE.md`](./DATA-HUB-GA-RELEASE.md), which reflects the
> finalization branch (`release/data-hub-1.0.0-final`), the D1/C1/E1/E2/F/G1/G2 workstreams,
> current verification (608 passed / 14 skipped unit; react 22; vanilla 28), the G1 governance
> proposal for the 96 differences, and the G2 CI classification. PR #181 is **now merged**
> (`main` = `6f7f9e3`). This file is retained for provenance only; do not use its counts.

Status: **Release candidate prepared and CI-verified; PR open, NOT merged, NOT published**

PR: [#181](https://github.com/navidrezadoost/Smilodon/pull/181) — base `main`, **do not merge / do not publish** until WP H is authorized.

Branch: `release/data-hub-1.0.0`

Head at report time: `3e798c7`

## Scope

Data Hub 1.0.0 is the first GA of the `@smilodon/data-hub` family — an IndexedDB-backed,
off-thread-optional data layer for large option datasets with a hard-capable native browser
qualification at N = 100,000. This release candidate includes all work packages A–G:

- **WP A** — cross-tab coordination & leader-gated post-publish GC.
- **WP B (B1–B6)** — settlement semantics, lease liveness, idle GC, security/access fencing,
  revision identity.
- **SEC-01** — operation-authorization TOCTOU hardening (publish re-validates the captured
  authorization inside the atomic transaction).
- **WP C** — sparse navigation projection / off-thread build.
- **WP D** — native-browser 100k qualification harness.
- **WP E** — npm packaging, worker distribution, and CI workflow for the data-hub packages.
- **WP F** — adapter surface (`@smilodon/data-hub-vanilla`, `@smilodon/data-hub-react`).
- **WP G** — CI green-up: lint, root typecheck of tests/qualification, workflow parse, and
  heavy-matrix test timeouts.

## Package release plan

| Package | Candidate | Peer requirements | Action |
| --- | ---: | --- | --- |
| `@smilodon/data-hub` | `1.0.0` | — | Publish first. |
| `@smilodon/data-hub-vanilla` | `1.0.0` | `@smilodon/data-hub ^1.0.0`, `@smilodon/vanilla ^1.13.0` | Publish after data-hub. |
| `@smilodon/data-hub-react` | `1.0.0` | `@smilodon/data-hub ^1.0.0`, `@smilodon/react ^1.16.0`, `react >=16.8.0` | Publish after data-hub. |

Publish `@smilodon/data-hub` first, then the two adapters. Do not publish from an unmerged branch.

## Qualification summary (local, native Chromium)

| Metric | Result | Budget |
| --- | ---: | ---: |
| 100k bulk install | 4.98 s | < 120 s |
| First page | 8.2 ms | < 5,000 ms |
| Deep page | 3.3 ms | < 5,000 ms |
| Full ordered scan (100k) | 1.10 s | < 60 s |
| Prefix search first page | 3.9 ms | < 5,000 ms |

`qualification/verify-package.mjs`: all checks pass (artifacts, export map, CJS/ESM resolution,
worker has no `eval`/`new Function`/`new Blob`).

## Test & typecheck evidence (local)

| Suite | Result |
| --- | --- |
| `@smilodon/data-hub` unit suite | 598 passed, 14 skipped |
| `@smilodon/data-hub-vanilla` | 27 passed |
| `@smilodon/data-hub-react` | 20 passed |
| Per-package `tsc --noEmit -p tsconfig.build.json` | clean (all three) |
| Root `tsc --noEmit` (includes tests + qualification) | clean |
| `npm run build` (data-hub) | clean |
| Lint (all three data-hub packages) | clean |

## CI status

The dedicated **`Data Hub` workflow** (`@smilodon/data-hub — typecheck, test, build & package`)
is **green** on both `push` and `pull_request` events: Install → Typecheck → Unit suite →
Adapter suites → Build → Verify packaged artifacts all pass.

Two checks on the PR remain red, both **pre-existing on `main` and unrelated to data-hub**:

1. **`CI / build-and-test` → `E2E tests`** — five select-component E2E flakes (firefox/webkit)
   in `react-adapter`, `chip-removal-scroll`, `chip-enter-exit-animation` (ANIM-03), and
   `option-reopen-active-state`. The same specs fail identically on `main` runs
   (`47549425006`, `47512018147`, `47507437127`). Our WP commits touch **zero** E2E specs.
   Note that this branch *fixes* the Lint step that currently fails on `main`, so it advances
   further through CI than `main` does before reaching the same pre-existing E2E failures.
2. **`H.2G.16 — Baseline test identity and outcome comparison`** — 96 `core-unit` identities
   (`packages/core/tests/p00-*`, `p04-sparse-*`) are present in the candidate but `missing`
   from the certified baseline `c1e95d6`. These were introduced by `5702198` (P04-S1 sparse
   viewport), an ancestor of both `main` and this branch. The H.2G.16 harness inventories only
   `core-unit` / `data-loading` / `contracts` — **not data-hub**. This is a core-package
   certification-baseline drift that regressed on `main` (`47831715140`, `47845268445`), and the
   acceptance manifest is fail-closed by design: accepting new identities requires **Technical
   Lead ratification** and a digest update, which is out of scope for the data-hub GA and must
   not be auto-generated.

## WP G changes (CI green-up)

- `test(data-hub): typecheck-clean tests/qualification under root tsc` — resolved 38 root-`tsc`
  errors in data-hub tests/qualification (widened `postPublishGc` return to `Promise<unknown>`,
  `ConstructorParameters` for option overrides, `asCommitted`/`asFailed` narrowing, `DeltaOp`
  and `ManifestRecord` field fixes, `StrategyRunContext.authorization` on the test double,
  `window.__QUALIFICATION__` declaration).
- `ci(data-hub): quote job names starting with '@'` — the `data-hub.yml` `name:` values began
  with `@` (a reserved YAML indicator), so the whole workflow failed to parse with zero jobs
  since WP E.
- `test(data-hub): raise vitest test/hook timeout` — heavy MERGE/GATE/settlement matrices
  install thousands of records per test over real fake-indexeddb and exceeded the 5 s default
  under full-suite parallelism on CI; raised to 30 s.

## Held items

- **WP H (publish)** is **HELD**. Do not merge PR #181 or publish to npm until the Technical
  Lead authorizes the GA cut and the two pre-existing non-data-hub checks are dispositioned.
