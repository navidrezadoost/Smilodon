# Core 1.23.3 — Searchable Space Focus Containment Patch Candidate (#137)

Status: **Core source qualified; consumer verification outstanding; not published**

Status by dimension:

- **Core source-level qualification:** complete (see Qualification).
- **Original consumer verification:** incomplete — the consuming application's ancestor Space shortcut was not reproduced against the original app (see Limitations).
- **npm publication:** not performed for `1.23.3`.

Baseline: `origin/main` at `c0c340fc46b8077cf9fd3e28f01ff9a99afa9538` (merge of PR #140, the Core 1.23.2 release-boundary fix). This baseline contains the Issue #136 fix and *not* Issue #137. The candidate branch `release/core-1.23.3` is this baseline plus the Issue #137 change only.

## Scope and package versions

Core `1.23.3` builds on Core `1.23.2` and adds searchable-`Space` focus containment for Issue #137. It therefore carries two distinct changes:

1. **Inherited from Core 1.23.2 (Issue #136):** in fixed-height horizontal multi-select mode the shell no longer keeps the RTL 10px block padding (or the clear-control padding) that clipped chip borders in RTL and clear-control layouts. Introduces the `--select-multi-input-horizontal-padding-block` token (default `0px`). The 1.23.2 source correction, its `rtl-chip-border-visibility.spec.ts` regression spec, the `arrow-container-position.spec.ts` contract assertion, the `STYLING-TOKENS.md` entry, and the [1.23.2 release record](./CORE-1.23.2-RELEASE.md) are inherited from `main` unchanged by this candidate.
2. **New in Core 1.23.3 (Issue #137):** the searchable-`Space` keydown stays inside the input so native Space editing is preserved while ancestor keyboard shortcuts no longer blur the input or close the dropdown.

Core is the only package with source changes. React `1.15.0`, Vue `1.13.0`, Solid `1.13.0`, Vanilla `1.13.0`, and Svelte `2.3.0` remain unchanged; their Core peer range `^1.23.0` accepts this patch. Angular and React Native are excluded.

No new public tokens or config surface is introduced by the #137 correction.

## Root cause (Issue #137)

In the `keydown` handler, the searchable-Space exception (introduced by Issue #123) called `break` to preserve native editing, but let the keydown propagate out of the shadow tree. A consuming application with a global/document-level Space shortcut (for example "activate focused button" or "toggle panel") therefore received the Space keydown from the search input, blurred it, and closed the dropdown.

## Fix (Issue #137)

A single `e.stopPropagation()` is added inside the existing searchable-Space branch, before the `break;`. `preventDefault()` is intentionally **not** called: the browser must still insert the space character and emit the input event. Issue #123 behavior (native Space editing, no selection on Space) is preserved.

## Qualification

Environment: Node `20.20.2`-class local toolchain; Playwright `1.59.1` with `chromium_headless_shell-1217`.

All gates below were run against the rebased candidate (HEAD on `origin/main` `c0c340f`).

| Gate | Result |
| --- | --- |
| Unit discovery | 4 passed |
| Core unit suite | 1098 passed, 1 skipped (1096 baseline + 2 new #137 cases) |
| Data-loading suite | 48 passed |
| Adapter contract suite (7 files, all adapters) | 73 passed, 6 skipped — 0 failed |
| Builds — Core, React, Vue, Solid, Vanilla, Svelte | All passed |
| Built Core contains #136 + #137 | Confirmed in `dist/index.js` and `dist/index.cjs` (padding token and stopPropagation comment markers) |
| ESLint | 0 errors, 6 pre-existing warnings (none in changed files) |
| TypeScript — root `tsconfig.json` | 31 diagnostics; identical set to `origin/main` baseline (modulo line/col); none in changed files |
| TypeScript — `packages/core/tsconfig.build.json` | Clean |
| E2E #137 + #136 + RTL-arrow + #123 (combined run) | 61/61 passed |
| Full `scenarios/` suite (1.23.3 candidate) | 148 passed, 8 failed, 5 skipped |
| Failed set (1.23.3 candidate) | Same known pre-existing failures as the 1.23.2 baseline: basic-selection ×2, react-adapter ×5, react-remove-icon ×1. **Net new failures: 0.** Delta vs the 1.23.2 baseline (143 passed) is exactly the 5 added #137 e2e cases. |
| `npm pack` | `@smilodon/core@1.23.3`, 56 files, intended inventory only |
| Negative control (baseline Core without #137) | Established during the PR #138 review: #137 unit cases and #137 e2e cases fail on the unpatched build while #123 cases pass — confirms the patch is what fixes the behavior. |

## Limitations

The original consuming application that defines an ancestor Space shortcut was not reproduced locally, so end-to-end verification against the reported scenario is outstanding. The Core-level behavior is qualified by baseline-versus-candidate comparison.

## Candidate integrity and release gate

Candidate branch `release/core-1.23.3`, rebased onto `origin/main` `c0c340fc46b8077cf9fd3e28f01ff9a99afa9538`. The candidate delta `origin/main..HEAD` is 9 files (+180/−5), diff sha256 `ea457754530bb5fa5ebe4e34a0b5529c48e849c8d2e1e7c7666420130c2f6a98` (computed over the candidate files, excluding this release record). No adapter versions or peer ranges changed.

The candidate is a development/release candidate and is not published. No Git tag or GitHub Release is created by this record. Merge, tagging, and publication remain separate release actions and require separate authorization.
