# CI Gate Audit — TL-SMILODON-PRODUCT-HARDENING-001

**Purpose:** inventory what the repository's CI actually gates on `main`, identify gaps, and state
which gaps this directive did (and did not) close. Inspected from `.github/workflows/*.yml`,
`package.json` scripts, and the scripts they call on 2026-12-19.

## 1. Workflow inventory

| Workflow | Trigger | What it gates | Notes |
|---|---|---|---|
| `ci.yml` | `push`/`pull_request` → `main` | Lint, packed RN types, build, typecheck, packed React/Solid consumers, unit+contracts, Playwright e2e (all projects), bundle size print, SM-201 controlled-selection (3 engines), certified-Chromium keyboard certification | Primary PR gate |
| `data-hub.yml` | push/PR on Data Hub paths; schedule | Data Hub unit/qualification + 100k qualification (pinned to `ubuntu-24.04`) | Path-filtered |
| `h2g16-qualification-readiness.yml` | push/PR → `main`; dispatch | Node 22 full suite, locked npm audit evidence (`--capture` + `--gate`), assertion inventory, Node 18 consumer, Svelte v5 packed consumer | Security audit gate lives here |
| `phase-4-certification.yml` | push/PR → `main` | Regression, lint, build (Node 20), browser certification | Historical phase gates |
| `phase-4-performance-benchmark.yml` | PR → `main`; dispatch; one explicit branch | Browser/core-stress benchmarks, lifecycle memory | Report-only unless asserted |
| `phase-4-endkey-replication*.yml` | PR (path) / dispatch | End-key replication aggregation | Path-filtered |
| `react-native-runtime-certification.yml` | PR (path) | Android runtime certification | Path-filtered |
| `sm200-hosted-qualification.yml` | dispatch/PR | Sparse large-projection qualification (100k/250k), published negative control | Heavy |
| `publish-github-packages.yml` | `workflow_dispatch` only | Manual publish (dry-run option) | Not auto-publish |
| `deploy-docs.yml` | push `main` on docs paths | Builds site and asserts `content/manifest.json`, `content/search.json` non-empty | Deploy only |
| `test.yml` | push/PR → `main`, `develop` | Unit tests | Older secondary workflow |

## 2. What `ci.yml` enforces (the PR gate)

The `build-and-test` job runs, in order:

1. `npm ci`
2. `npm run lint` (`eslint .`)
3. `npm run test:types:react-native` (packed RN native type consumer)
4. `npm run build` (workspace build order checked by `scripts/build-workspaces.mjs`)
5. `npm run typecheck` (root + core + angular)
6. `npm run test:types:react-solid` (packed React and Solid consumers)
7. `npm run test` (= `test:unit` + `test:contracts`; `test:unit` includes discovery checks and the
   data-loading vitest config)
8. `npx playwright install --with-deps` then `npm run test:e2e`
9. `npm run size` (prints gzipped sizes; **not a threshold gate**)

Additional jobs: `sm-201-controlled-selection-e2e` (Chromium/Firefox/WebKit, exact 57/57 matrix
validated by `scripts/sm-201/validate-qualification-evidence.mjs`, fail-closed) and
`chromium-keyboard-certification` (checksum-verified Chrome-for-Testing 156, fail-closed).

**No `continue-on-error` on any assertion step.** `continue-on-error: true` appears only on the
artifact-upload steps (`if: failure()` / diagnostics), which is correct — a missing log must not
mask a failure, and an upload failure must not turn a pass into a fail.

## 3. Security and supply-chain gates

- **Dependency audit** — `h2g16-qualification-readiness.yml` job `security-audit-evidence` runs
  `node scripts/summarize-h2g16-security-audit.mjs --capture` (full + production `npm audit --json`,
  validating the report shape) then `--gate`, which requires **zero Critical, zero unexcepted High,
  zero production findings**. It records exit-code consistency (`auditExitCodesConsistent`) so a
  malformed/empty report fails rather than passing silently.
- **SBOM** — SBOM generation is available via `npm run sbom:generate`
  (`scripts/generate-sbom.mjs`, CycloneDX 1.5). **Gap:** it is not invoked by any workflow; the
  committed `sbom.json` is updated manually.
- **Bundle size** — `ci.yml` runs `npm run size`, which only *prints* byte counts
  (`gzip -c dist/index.js | wc -c` per package). **Gap:** there is no failure threshold. The
  directive's `npm run size:measure` (`scripts/measure-bundle-sizes.mjs`) produces the
  machine-readable baseline, but it is likewise manual, not a CI gate.
- **Publish** — `publish-github-packages.yml` is `workflow_dispatch` only with a `dry_run` input;
  no workflow publishes to npm automatically.

## 4. Gaps and directives for follow-up

| # | Gap | Severity | Status under this directive |
|---|---|---|---|
| G1 | Dependency audit runs only in the `h2g16` readiness workflow, not in the primary `ci.yml` PR gate | Medium | Recorded; not changed (CI workflow edits out of scope) |
| G2 | No bundle-size threshold; `npm run size` prints only | Low | Measured baseline added (`size:measure`); no threshold enforced |
| G3 | SBOM not generated/checked in CI | Low | Generator + refreshed `sbom.json` added; CI wiring left as follow-up |
| G4 | `test.yml` overlaps `ci.yml` unit tests on `main`/`develop` (redundant) | Low | Recorded |
| G5 | `deploy-docs.yml` only asserts the manifest/search files are non-empty; it does not run the link checker (`check-content.py`) in CI | Low | Recorded; mirrored doc updates were applied to `content-source` |
| G6 | Node version differs across workflows (20 in `ci.yml`, 20.20.2 in h2g16, 22 in the Node 22 job, 18 consumer) | Informational | Intentional multi-version coverage |

None of G1–G5 blocks the hardening branch; they are recorded for a separate CI-hardening change.

## 5. Local verification performed for this directive

Run on the hardening branch (Node v24.13.1, npm 11.8.0):

- `npm run build` — passed (after the WorkerManager/Core changes).
- `packages/core` vitest: `p00-fenwick-resize.spec.ts` (10), `virtualizer.spec.ts` (55),
  `stress.spec.ts` (15) — passed.
- `packages/core/tests/worker-manager-csp.spec.ts` — 4 passed.
- `tests/e2e/worker-csp` Chromium run (6 passed) via the dedicated config
  `npm run test:e2e:worker-csp` with
  `SMILODON_CHROME_PATH=/usr/bin/google-chrome-stable`, output redirected to `/tmp` because
  `test-results/` is root-owned in this environment. The suite is self-gating: under the generic
  root `playwright test` run (no strict-CSP fixture server/base URL) it skips instead of failing.
- `node scripts/measure-bundle-sizes.mjs` — produced `bundle-sizes.json`.
- `node scripts/generate-sbom.mjs` — produced refreshed `sbom.json`.
- `docs-site` content build (`build-content.py`) was **not** run — `bs4` is not installed in this
  environment. The updated docs were synced into `docs-site/content-source/` for the next build.
