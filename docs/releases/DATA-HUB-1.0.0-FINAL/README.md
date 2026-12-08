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

Regenerate with:

```sh
npm run build -w @smilodon/core
npm run build -w @smilodon/data-hub
npm run build -w @smilodon/data-hub-vanilla
npm run build -w @smilodon/data-hub-react
node packages/data-hub/qualification/final-pack.mjs
```
