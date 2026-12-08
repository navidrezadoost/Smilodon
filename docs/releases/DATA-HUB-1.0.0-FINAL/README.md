# Data Hub 1.0.0 GA — final publication artifacts (R4 §5)

These are the **final** `npm pack` tarballs produced from the current source at the git SHA recorded
in [`FINAL-MANIFEST.json`](./FINAL-MANIFEST.json). They are the artifacts a consumer would install,
and the exact artifacts the publication plan publishes (in the order below).

| Package | Version | Tier | Notes |
| --- | --- | --- | --- |
| `@smilodon/core` | `1.25.0` | **candidate** (unpublished) | Additive `./sparse` + `./data-provider` subpaths; root `.` export byte-identical to `1.24.1`. |
| `@smilodon/data-hub` | `1.0.0` | GA (first publish) | `./worker` subpath. |
| `@smilodon/data-hub-vanilla` | `1.0.0` | GA (first publish) | Standalone adapter. |
| `@smilodon/data-hub-react` | `1.0.0` | GA (first publish) | Standalone adapter. |

**Publish order** (after the release owner merges + authorizes): Core `1.25.0` → `data-hub` `1.0.0` →
`data-hub-vanilla` `1.0.0` → `data-hub-react` `1.0.0`.

## Files

- `FINAL-MANIFEST.json` — per-artifact inventory, byte size, `sha256`, `sha512`, npm `integrity`,
  exports, and provenance (git SHA, node, npm version, timestamp).
- `smilodon-core-1.25.0.tgz`, `smilodon-data-hub-1.0.0.tgz`,
  `smilodon-data-hub-vanilla-1.0.0.tgz`, `smilodon-data-hub-react-1.0.0.tgz` — the tarballs.
- `PUBLIC-REGISTRY-DRY-RUN.log` — `npm publish --dry-run --access public` for all four (all exit 0).

> **Candidate, not published.** `@smilodon/core@1.25.0` is a *release candidate*. Its packed archive
> is byte-identical to the one already qualified in `../DATA-HUB-1.0.0-CANDIDATES/`
> (`sha256 = f564ff6a…`), confirming build reproducibility from the current source.

## R6 regeneration (authoritative README)

This archive was regenerated once for R6 to ship the **authoritative, typechecked README** inside
`@smilodon/data-hub` (the only artifact whose bytes changed):

| Package | sha256 (R5 → R6) | Changed? |
| --- | --- | --- |
| `@smilodon/core@1.25.0` | `f564ff6a…` → `f564ff6a…` | No — byte-identical |
| `@smilodon/data-hub@1.0.0` | `de8e102e…` → `0f310214…` | **Yes** (README + one dev-only script entry) |
| `@smilodon/data-hub-vanilla@1.0.0` | `7553f3a2…` → `7553f3a2…` | No — byte-identical |
| `@smilodon/data-hub-react@1.0.0` | `d2157870…` → `d2157870…` | No — byte-identical |

The `data-hub` tarball's file inventory is unchanged; only `README.md` content changed (verified
identical to the workspace README) plus one maintainer-only `package.json` script entry
(`docs:verify-examples`, which — like the pre-existing `build`/`test`/`qualify`/`verify:packed`
scripts — references repo-only files and is inert in the published tarball). The `gitSha` in
`FINAL-MANIFEST.json` records the pack-time tree SHA; the publication candidate SHA is the commit
that introduces this regenerated archive.

The `PUBLIC-REGISTRY-DRY-RUN.log` has been **regenerated for R6** against the current head: all four
`npm publish --dry-run --access public` runs exit `0`, the data-hub section reflects the regenerated
tarball (686.8 kB), and the preflight confirms each target version is available at `registry.npmjs.org`
(E404 = unpublished) and that the authenticated publisher (`navid_rezadoost`) owns the `@smilodon`
scope. A real publish still requires the release owner's explicit authorization.

Regenerate with:

```sh
npm run build -w @smilodon/core
npm run build -w @smilodon/data-hub
npm run build -w @smilodon/data-hub-vanilla
npm run build -w @smilodon/data-hub-react
node packages/data-hub/qualification/final-pack.mjs
```
