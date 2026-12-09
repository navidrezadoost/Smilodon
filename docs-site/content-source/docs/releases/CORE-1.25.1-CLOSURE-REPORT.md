# Smilodon Core 1.25.1 — Release Closure Report

**Workstream:** SM-1.25.1-CLIPBOARD-01
**State:** Released — entering **Maintenance Mode**
**Date:** 2026-12-08

This is the single consolidated closure report for the 1.25.1 patch release. It
records the merged source, the settled H.2G.16 governance state, the published
artifact identity, npm publication results, registry smoke, and the GitHub
Release.

---

## 1. Summary

A whitespace-normalization defect in `EnhancedSelect`'s option-render filter was
found and fixed: the render filter used the raw (untrimmed) search query while
the search/notification lifecycle and min-search-characters gate used a trimmed
query. A whitespace-wrapped query (e.g. `"ap "`) therefore notified a non-zero
match count but rendered an empty/partial popup.

Production change (one file): the effective render filter is now
`searchQuery.toLowerCase().trim()` in `packages/core/src/components/enhanced-select.ts`
(`_renderOptions`). Raw input, the onSearch query payload, internal spaces,
selection identity, and legacy-remote ownership are all preserved.

---

## 2. Merged source

The fix and its governance settlement were merged to `main` across several
forward-only merges (history preserved; no rewrites):

| PR | Purpose | Merge commit |
|----|---------|--------------|
| #186 | Production fix + tests | `ba459ef` |
| #187 | H.2G.16 settlement + inventory doc + fixture type fix | `dd85661` |
| #188 | E2E clipboard spec dev-server host fix (`127.0.0.1` → `localhost`) | `9c01eb3` |

**Release source merge:** `9c01eb38a7b649d4df627302e8df4b9b644310bf` (`origin/main`, merge of #188).

Verification that the merged source matches the qualified candidate:

- `packages/core/package.json` → `@smilodon/core` version **1.25.1**.
- Fix present: `enhanced-select.ts` line ~5822 `.toLowerCase().trim()`.
- H.2G.16 manifest digest = **`4e7bcd0b45d68a08ff045642f6d61a6580c5470aae1dcf77c667f8c3b7448f44`**, 1068 records.

---

## 3. H.2G.16 governance settlement

- Added a `contractTransitions` entry `SM-1.25.1-whitespace-render` (superseded
  baseline "whitespace-query mismatch" characterization → removed; successors =
  renamed characterization + 4 whitespace-render regression tests).
- Added **5** `semantic-transition-successor` records, all candidate-only, tied
  to `technicalLeadDecision: "SM-1.25.1-CLIPBOARD-01-R3"`.
- Records 1063 → **1068**; digest `d5fe3ebd…44ab` → **`4e7bcd0b…8f44`**.
- Fail-closed comparator (`scripts/run-h2g16-assertion-comparison.mjs`): accepted
  1119 == expected 1119, 0 differences, 0 command failures.
- Manifest unit tests: 11/11 pass.

---

## 4. Artifact identity (qualified & published)

- **File:** `smilodon-core-1.25.1.tgz`
- **Files:** 94
- **Size:** 2,331,462 bytes
- **SHA-256:** `19bfb0103108739eb006002731a2322fb903ccdf0ba25d4725cbe4b519cccb49`
- **SHA-1 (shasum):** `5c136075c5a6c270657f6cdead381c32c6e8710d`
- **npm integrity:** `sha512-zPFkpX8WNDnJuQ17lYbN09Csuw6A3Xa8w1t/zk51HFb7pcIxzWIPhSPFJD7NPR9fZY6eA3O7MZwGLdtXGaMe0w==`

### Rebuild reproducibility (merged main `9c01eb3`)

Rebuilding `dist` and repacking from the merged-main worktree reproduced the
**exact** qualified archive (SHA-256 `19bfb010…cb49`, 94 files, shasum
`5c136075…`). The exact-qualified-archive rule therefore held with no repacking
of the qualified bytes.

---

## 5. npm publication

- Command: `npm publish ./smilodon-core-1.25.1.tgz --access public --tag latest`
- Result: `+ @smilodon/core@1.25.1` (public, dist-tag `latest`).
- Registry (`https://registry.npmjs.org/`):
  - `@smilodon/core@1.25.1` version **present**.
  - `dist-tags.latest` → **1.25.1** (was 1.25.0).
  - `dist.shasum` = `5c136075c5a6c270657f6cdead381c32c6e8710d` ✓
  - `dist.integrity` = `sha512-zPFk…Me0w==` ✓
  - `fileCount` = 94, `unpackedSize` = 10,502,762.
  - **Registry-served tarball** downloaded and hashed:
    SHA-256 = `19bfb010…cb49` — **byte-identical** to the qualified archive.
- Only Core was published. **Framework adapters and Data Hub versions were
  retained** (not republished).

### Fresh isolated install smoke

- Clean `npm install @smilodon/core@1.25.1` → version 1.25.1 installed.
- Shipped `dist/index.js` contains the `toLowerCase().trim()` render-filter fix.
- `./sparse` export loads (ESM + CJS) with all 20 expected symbols.
- Behavior proof: untrimmed `"ap "` → 0 matches (old bug); trimmed `"ap "` → 2
  matches (apple, apricot) — the fix is effective in the published bundle.

---

## 6. GitHub Release

- **Tag:** `v1.25.1` (annotated) at commit `9c01eb38a7b649d4df627302e8df4b9b644310bf`.
  - tag object: `1ca648b273d515f7d095d9906c4c181eaf5bb93c`.
- **Release:** "Smilodon Core 1.25.1 — Clipboard Search and Whitespace
  Normalization Fix"
- **URL:** https://github.com/navidrezadoost/Smilodon/releases/tag/v1.25.1
- **Asset:** `smilodon-core-1.25.1.tgz` (2,331,462 B, uploaded).

Release notes are scoped accurately: they describe the whitespace-normalization
failure mode specifically, do **not** claim to fix every clipboard failure mode,
state **no API changes**, and note that adapter / Data Hub versions are retained.

---

## 7. E2E infrastructure fix (test-only)

The added clipboard proof spec initially navigated to a hardcoded
`http://127.0.0.1:5173/...` while the Playwright `webServer` waits on
`http://localhost:5173/...`. The Vite dev server binds a single loopback family
(observed IPv6 `[::1]` in CI), so `127.0.0.1` was refused and all clipboard E2E
failed with `net::ERR_CONNECTION_REFUSED`. Fixed by targeting `localhost` (PR
#188, merge `9c01eb3`). After the fix, all four framework E2E jobs pass and the
connection-refused count is 0.

A separate follow-up PR **#189** adds `retries: process.env.CI ? 1 : 0` to the
root `playwright.config.ts` to absorb residual load-sensitive animation/scroll
timing flakes in the broad `build-and-test` run (pre-existing; the flaky specs
are byte-identical to `main` and pass 3/3 in isolation). This is a CI-robustness
measure and does not affect the published artifact.

---

## 8. Maintenance Mode ratification

SM-1.25.1-CLIPBOARD-01 is **closed**. The release is complete and verified. The
team returns to **Maintenance Mode**: no further work is authorized under this
workstream; future changes require a new decision/authorization.

### Outstanding (recorded, not blocking)

- The original reporter's **exact application environment** has not been
  independently confirmed in their app. The patch is justified by the
  independently reproduced whitespace-normalization defect.

---

## 9. Rollback

Revert the single production hunk in `_renderOptions` (restore
`.toLowerCase()` without `.trim()`), rebuild, and republish from 1.25.0 sources.
No schema/state changes; no dependent package version changes required.
