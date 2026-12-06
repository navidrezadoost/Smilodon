# P00 — Source Provenance

**Program:** SMILODON-V2 · **Phase:** P00 · **Generated:** 2026-12-06 (UTC)
**Status:** baseline capture — documentation/evidence only; **no production code changed.**

## 1. Authoritative repository state

| Field | Value |
|---|---|
| Repository root | `Smilodon` (git) |
| Remote | `origin` → `https://github.com/navidrezadoost/Smilodon.git` |
| **Base commit (P00 baseline SHA)** | `9c437394886f6b9b6a8eb38b80aadc5c2ad23d0b` |
| Commit subject | `release(core): prepare @smilodon/core 1.24.1 patch` (2026-12-05T20:46:28+03:30) |
| Working tree at capture | **clean** (`git status --porcelain=v1` empty) |
| Current branch at capture | `fix/single-select-arrow-reopen` |
| `git describe --tags` | `v1.16.0-5-g9c43739` |
| Tags pointing at HEAD | none (HEAD is untagged) |
| Isolated P00 worktree | `/tmp/smilodon-p00` on new branch `v2/p00-baseline` @ `9c43739` |

> The baseline commit is the same tree the developer had checked out. P00 work is
> performed in a **separate worktree/branch** so the primary worktree is untouched.

### Recent history (8 commits)

```
9c437394 release(core): prepare @smilodon/core 1.24.1 patch
9389d0fe test(e2e): make arrow-reopen stability observation rAF-cadence independent
32ad1f65 fix(core): prevent single-select arrow reopen from closing popup (SM-ARROW-REOPEN-01)
3f6d9d86 Merge pull request #177 from navidrezadoost/docs/r5-release-closure
8440d3c7 docs(release): record Web 1.24.0 published status and closure
8282154b Merge pull request #176 from navidrezadoost/fix/release-lifecycle-certification
9bec934b test(certification): align lifecycle probes with current resource ownership
27d2db5b Merge pull request #175 from navidrezadoost/release/web-1.24.0
```

### Tags (version-sorted, descending)

`v1.24.1, v1.24.0, v1.23.3, v1.16.0, v1.10.1, v1.9.3, v1.9.2, v1.9.1, v1.6.0, v1.5.3, v1.5.2, v1.4.4, v1.4.0, core-v1.5.0, adapters-v1.8.0`

### Pre-existing worktrees (preserved, not modified, not cleaned)

The following stale worktrees from prior issues/investigations exist on disk and are
marked `prunable` by git (their directories are gone). They are **preserved and
untouched** per P00 Step 1/6 (no `git worktree prune`, no cleanup):

```
/home/navidrezadoost/Documents/Github/smilodon-r18d   [ci/w1-r18d-assertion-integrity]
/tmp/smilodon-144-final                               [fix/144-final-data-contract]
/tmp/smilodon-144-settle                              [fix/144-refresh-settlement]
/tmp/smilodon-arrow-1233                              [detached]
/tmp/smilodon-arrow-reopen-01                         [detached]
/tmp/smilodon-cert                                    [docs/r5-release-closure]
/tmp/smilodon-gate                                    [detached]
/tmp/smilodon-pkg-b                                   [fix/143-169-browser-stability]
/tmp/smilodon-release                                 [release/web-1.24.0]
```

None of the Issue #117 / prior-investigation uncommitted diagnostics were found in the
baseline tree (working tree was clean). They remain intact in their own locations.

## 2. Toolchain

| Tool | Version |
|---|---|
| Node | `v24.13.1` |
| npm | `11.8.0` |
| TypeScript | `5.9.3` (via `npx tsc --version`) |
| Playwright | `1.59.1` |
| Vitest | `4.1.12` |
| OS | Manjaro Linux, kernel `6.12.112-1-MANJARO` x86_64 |
| CPU | AMD Ryzen 9 7845HX (24 threads) |
| RAM | 30 GiB |

## 3. Lockfile / dependency integrity

| Artifact | SHA-256 |
|---|---|
| `package-lock.json` | `74f236980e14b7e4046a0c34ac1a3212874ccf86b3aef1d7e75eacafc234e7b1` |
| `yarn.lock` | present in tree (legacy); not used by CI scripts (npm workspaces) |

Package manager: npm workspaces (`packages/*`, `playground`). No `packageManager`
field; no `.yarn/releases` output (the root `.yarn/`/`.pnp*` files are legacy and not
referenced by any script in `package.json`).

## 4. Historical archive reconciliation

| Source | Claimed version | Relationship to live baseline |
|---|---|---|
| Supplied historical `Smilodon.zip` | `@smilodon/core` `1.10.0` | **Historical only.** Not the live baseline. Live core is `1.24.1`. |
| Live repo `packages/core` | `1.24.1` | Authoritative source; registry `latest` matches (see PACKAGE-MATRIX). |
| Tag `v1.10.1` | `1.10.x` | Older release tag, present in history. |
| Tag `v1.24.1` | `1.24.1` | Matches HEAD package version (tag not on HEAD, but same version). |

**Discrepancy note:** the historical ZIP (`1.10.0`) and older fetched manifests do not
reflect the live tree. Per the charter, P00 (this document) is the single authority.
The live baseline is `@smilodon/core@1.24.1` at SHA `9c43739`.

## 5. Environment blockers observed

- **WebKit E2E not executable on this host.** Playwright WebKit `2272` requires
  library sonames absent on Manjaro rolling: `libicu*.so.74` (host has `78`),
  `libxml2.so.2` (host has `16`), `libflite_*.so.1`, `libjxl.so.0.8`.
  WebKit is therefore **NOT RUN**, not "passed". The `test:e2e:preflight` step fails
  for this reason. Installing these (via distro packages or `playwright install-deps`)
  requires system changes / root and is **out of scope for P00** (deferred to P09 via
  the documented Docker `mcr.microsoft.com/playwright` container path).
- **Outbound HTTP(S) proxy** (`http_proxy=127.0.0.1:8080`) intercepts localhost and
  returns `503`, breaking local Vite Playwright `webServer` readiness. E2E was run with
  `NO_PROXY=localhost,127.0.0.1` and Vite bound to `127.0.0.1`. This mirrors the note in
  `docs/architecture/SELECTED-OPTIONS-PROJECTION.md` ("localhost proxy bypass").
