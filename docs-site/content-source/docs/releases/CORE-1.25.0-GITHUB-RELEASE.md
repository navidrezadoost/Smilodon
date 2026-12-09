# Smilodon Core 1.25.0 — Sparse Viewport Compatibility

**Published:** `@smilodon/core@1.25.0` on the public npm registry (`https://registry.npmjs.org/`).
**Tag:** `v1.25.0` · **Source (merge) SHA:** `4f19b3b9d3c347ed1f3edee8857bcb090ffa41ef`

## npm package

- https://www.npmjs.com/package/@smilodon/core/v/1.25.0
- dist-tag `latest` → `1.25.0`

## What changed

Core 1.25.0 is an **additive** release enabling sparse-viewport compatibility for the Data Hub:

- New `@smilodon/core/sparse` subpath — sparse geometry (`FixedHeightGeometry`, `FenwickGeometry`,
  `SparseHeightGeometry`, `SparseMeasuredGeometry`), `SparseNavigator`, `SparseViewportController`,
  `ScrollAnchorCoordinator`, `ResizeObserverMeasurementAdapter`, and sparse range helpers.
- New `@smilodon/core/data-provider` subpath and `@smilodon/core/native-types` type subpath.
- The root `@smilodon/core` (`.`) export is **byte-identical to 1.24.1** — this is a purely additive
  version bump; existing consumers are unaffected.

## Artifact identity

| Field | Value |
| --- | --- |
| Archive | `smilodon-core-1.25.0.tgz` (via `npm pack`) |
| SHA-256 | `f564ff6a4e0992575e3277569e4395393dcf0c5e5b3d517f77786fda3daa9442` |
| npm integrity | `sha512-6tEuqt7sPt2iT8O6eln8UahQPCUG+g/6YQk1R6RsK0sTYxwcoa7c9nxtuHTVCMVdQKnIH/+HBcHLmZfmH/XF1Q==` |
| Entry count | 201 files |

## Compatibility

- Drop-in additive replacement for `1.24.x`; root export unchanged.
- Required by `@smilodon/data-hub` sparse mode (Core `./sparse`).

## Installation

```sh
npm install @smilodon/core@1.25.0
```

## Scope & caveats

- Verified by typecheck, unit/contract suites, packed-consumer matrices and the packed
  sparse-browser qualification (see the Data Hub 1.0.0 release for integration scope).
- No universal browser-throughput claim is made. Runtime behavior of high-risk paths is covered by
  the bounded packed-consumer/sparse-browser qualifications, not by every possible consumer app.
