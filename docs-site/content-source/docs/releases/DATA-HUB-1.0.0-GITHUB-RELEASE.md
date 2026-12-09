# Smilodon Data Hub 1.0.0 — General Availability

**Published:** three independent packages on the public npm registry (`https://registry.npmjs.org/`).
**Tag:** `data-hub-v1.0.0` · **Source (merge) SHA:** `4f19b3b9d3c347ed1f3edee8857bcb090ffa41ef`
**Publication date:** 2026-12-08 (UTC)

The Smilodon Data Hub is an optional, **framework-free** persistence / lazy-search / streaming /
sparse-viewport / access-gate layer for Smilodon Select. It is delivered as three independent,
standalone npm packages plus a compatible Core release.

## npm packages

| Package | Version | npm |
| --- | --- | --- |
| `@smilodon/data-hub` | `1.0.0` | https://www.npmjs.com/package/@smilodon/data-hub/v/1.0.0 |
| `@smilodon/data-hub-vanilla` | `1.0.0` | https://www.npmjs.com/package/@smilodon/data-hub-vanilla/v/1.0.0 |
| `@smilodon/data-hub-react` | `1.0.0` | https://www.npmjs.com/package/@smilodon/data-hub-react/v/1.0.0 |
| `@smilodon/core` (required companion) | `1.25.0` | https://www.npmjs.com/package/@smilodon/core/v/1.25.0 |

All four are `latest` on their respective packages. `@smilodon/data-hub` has **no runtime
dependencies** — it installs standalone (Core is only needed for sparse-compatible Select rendering).

## Artifact identity

| Package | SHA-256 | npm integrity |
| --- | --- | --- |
| `@smilodon/data-hub@1.0.0` | `0f3102147b42a222e8ae40f83b1439360ef9f03e3cd4d4fa6fd3ca742be66fc7` | `sha512-iZR6XPAZjsMGhseQL1V9QtfLX5P/l6yGMmNLtYwVJ5HYHW5OMCuFADj7P9b6F3Ift+bMqy/PWVYlsBKNmLr9Tg==` |
| `@smilodon/data-hub-vanilla@1.0.0` | `7553f3a2a843bd8dca59f232c06ad0fb2e2d63d00a2bbf40775b808a0bbff689` | `sha512-7nn2taKh5IGq8if5W0mohsnvNFavuqwEXUdrTrdurmKxUPZexXz5GIhmhCmKWxV+9nucS5wIO2HpR/KgsJ8tdA==` |
| `@smilodon/data-hub-react@1.0.0` | `d21578703991a3496d7610a09915e758a985331cacd2a46912ea0ced5a383314` | `sha512-1FZSQcsGN9ZZzj5/mgBZlmtu65m1UeRFxOD2OQ3Y0MruMW6UJXZFBjnE9Rp32sVdudo0kEoKKEXOksIlrXW+8A==` |
| `@smilodon/core@1.25.0` | `f564ff6a4e0992575e3277569e4395393dcf0c5e5b3d517f77786fda3daa9442` | `sha512-6tEuqt7sPt2iT8O6eln8UahQPCUG+g/6YQk1R6RsK0sTYxwcoa7c9nxtuHTVCMVdQKnIH/+HBcHLmZfmH/XF1Q==` |

## Installation

```sh
# Core framework binding (choose one)
npm install @smilodon/data-hub @smilodon/data-hub-vanilla @smilodon/vanilla
npm install @smilodon/data-hub @smilodon/data-hub-react   @smilodon/react react

# Sparse-compatible Select rendering
npm install @smilodon/core@1.25.0
```

The Data Hub package exports `.`, `./worker` (the packaged module Worker) and `./package.json`.
Vanilla/React are thin bindings over `@smilodon/data-hub`.

## Canonical documentation

The full, typechecked manual ships as the package `README.md` and is rendered on the npm page:
https://www.npmjs.com/package/@smilodon/data-hub — sections cover quick start, access gating,
snapshots, sync/policies, idle GC, sparse provider, worker, and **§10.2 framework integration**
(complete Vanilla / React / Vue / Svelte / Solid apps).

## Compatibility matrix

| Consumer | Core | Bindings | Notes |
| --- | --- | --- | --- |
| Vanilla | `@smilodon/core@1.25.0` **or** legacy paged | `@smilodon/data-hub-vanilla`, `@smilodon/vanilla ^1.13.0` | standalone + legacy paged + sparse |
| React | `@smilodon/core@1.25.0` | `@smilodon/data-hub-react`, `@smilodon/react ^1.16.0`, `react >=16.8` | hook `useDataHubSelect` |
| Sparse viewport | `@smilodon/core@1.25.0` (`./sparse`) | — | `DataHubSparseProvider` |
| Standalone hub | none required (`dependencies: {}`) | — | ESM + CJS, worker |

## Qualified browser & integration scope

- Typecheck (NodeNext + Bundler), unit and contract suites, E2E per-framework (React/Vue/Svelte/Vanilla).
- Two-matrix **packed-consumer** qualification (Vite + Webpack worker strategies) against the real
  tarballs, including the packaged module Worker executed in Chromium (`ping`→`pong`, scan query).
- **Packed sparse-browser** qualification (Mode C) against the packed archives (21/21).
- **Fresh registry-consumer verification** (isolated project, install from public registry):
  ESM + CJS imports, TypeScript declaration resolution, gated dataset install + read, gate-denial
  (`RevokedError`), worker startup + request in Chromium, cursor paging (250 rows / 3 pages),
  Vanilla/React exports, and sparse compatibility with Core 1.25.0.

## Relationship to existing Select adapters (important)

Distinguish two integration modes:

- **Application-owned sparse rendering** — the application owns the sparse rendering host and wires
  `DataHubSparseProvider` + `@smilodon/core/sparse` into its own Select. This is fully qualified.
- **Drop-in integration with existing Select adapters** — using the Data Hub with an existing
  adapter/component you already ship is supported through the vanilla/react bindings, but is *your*
  integration; the published bindings are thin and do not replace a custom adapter.

## Known limitations

- **Legacy WebKit E5 keyboard-reopening** — `tests/e2e/scenarios/option-reopen-active-state.spec.ts`
  (“keyboard reopening intentionally restores the selected active option”) has a known historical
  WebKit failure (`ariaActiveDescendant` null after reopen). This is retained as a documented
  limitation; it is not claimed fixed. Legacy E2E determinism is tracked separately from Data Hub GA.
- **Provisional APIs** — any API marked experimental follows a separate stability policy and may
  change without a semver-major bump; treat those as unstable.

## Shared-initialization ownership (StrictMode)

The §10.2 examples that share one initialization (`createDataHub`) demonstrate an **ownership
pattern**, not a lifecycle-free helper:

- **Application-owned storage and background resources require explicit cleanup** — dispose the hub,
  close the store, terminate workers and stop schedulers on unmount.
- **React StrictMode requires lifecycle-safe ownership** — do not unconditionally reuse a *revoked*
  access gate across StrictMode’s double-invoke; create/relock per effect cycle or own it above the
  effect so a revoked gate is never resumed.

## Notes

- No universal browser-throughput guarantee is claimed.
- Runtime verification covers the bounded qualified paths above; not every README example is executed
  at runtime (examples are typechecked/compiled; high-risk paths have separate packed qualifications).
- Artifacts are the exact qualified archives; provenance `gitSha` in `FINAL-MANIFEST.json` records the
  pack-time tree SHA (the archive was packed from source identical to the merge SHA for all code/API
  inputs; only a documentation-prose edit to README §11.7 post-dates packing).
