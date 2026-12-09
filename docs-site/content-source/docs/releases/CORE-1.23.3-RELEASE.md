# Core 1.23.3 — Consolidated Patch: RTL Chip Clipping (#136) + Searchable Space Focus (#137)

Status: **Core source qualified; consumer verification outstanding; release pending**

Status by dimension:

- **Core source-level qualification:** complete (see Qualification).
- **Original consumer verification:** incomplete — neither the Persian/RTL consuming application (#136) nor the app defining an ancestor Space shortcut (#137) was available to reproduce end-to-end (see Limitations).
- **npm publication:** performed only as part of the Core `1.23.3` release action; this record does not itself publish.

## Release strategy (consolidated)

Core `1.23.3` is a **consolidated** release that ships both Issue #136 and Issue #137 corrections together. It supersedes the earlier plan to publish a standalone Core `1.23.2`.

- Core `1.23.2` was an intermediate source version containing only the #136 correction. **It was never published** (`npm view @smilodon/core@1.23.2` → E404) and will not be published. Its source, regression tests, and documentation are inherited unchanged by this release; see [the 1.23.2 record](./CORE-1.23.2-RELEASE.md) (marked superseded).
- Core `1.23.3` is `origin/main` `c0c340fc46b8077cf9fd3e28f01ff9a99afa9538` (which contains the merged #136/1.23.2 source) **plus** the #137 change, shipped as a single package.

Baseline: `origin/main` at `c0c340fc46b8077cf9fd3e28f01ff9a99afa9538` (merge of PR #140). The release branch is this baseline plus the Issue #137 change only.

## Scope and package versions

Core `1.23.3` carries two corrections:

1. **Inherited from the intermediate Core 1.23.2 source (Issue #136):** in fixed-height horizontal multi-select mode the shell no longer keeps the RTL 10px block padding (or the clear-control padding) that clipped chip borders in RTL and clear-control layouts. Introduces the `--select-multi-input-horizontal-padding-block` token (default `0px`). The source correction, its `rtl-chip-border-visibility.spec.ts` regression spec, the `arrow-container-position.spec.ts` contract assertion, and the `STYLING-TOKENS.md` entry are inherited from `main` unchanged.
2. **New in 1.23.3 (Issue #137):** the searchable-`Space` keydown stays inside the input so native Space editing is preserved while ancestor keyboard shortcuts no longer blur the input or close the dropdown.

Core is the only package with source changes. React `1.15.0`, Vue `1.13.0`, Solid `1.13.0`, Vanilla `1.13.0`, and Svelte `2.3.0` remain unchanged; their Core peer range `^1.23.0` accepts this patch, so `@smilodon/react@1.15.0` remains compatible with `@smilodon/core@1.23.3`. Angular and React Native are excluded.

No new public tokens or config surface is introduced by the #137 correction.

## Root cause and fix (Issue #137)

In the `keydown` handler, the searchable-Space exception (introduced by Issue #123) called `break` to preserve native editing, but let the keydown propagate out of the shadow tree. A consuming application with a global/document-level Space shortcut could therefore receive the keydown from the search input, blur it, and close the dropdown.

The fix adds a single `e.stopPropagation()` inside the existing searchable-Space branch, before the `break;`. `preventDefault()` is intentionally **not** called: the browser must still insert the space character and emit the input event. Issue #123 behavior (native Space editing, no selection on Space) is preserved. The #136 root cause and fix are described in the [1.23.2 record](./CORE-1.23.2-RELEASE.md).

## Qualification

Environment: Node `20.20.2`-class local toolchain; Playwright `1.59.1` with `chromium_headless_shell-1217`.

All gates below were run against the rebased release candidate (release branch on `origin/main` `c0c340f`).

| Gate | Result |
| --- | --- |
| Unit discovery | 4 passed |
| Core unit suite | 1098 passed, 1 skipped (1096 baseline + 2 new #137 cases) |
| Data-loading suite | 48 passed |
| Adapter contract suite (7 files, all adapters) | 73 passed, 6 skipped — 0 failed |
| Builds — Core, React, Vue, Solid, Vanilla, Svelte | All passed |
| Built Core contains #136 + #137 | Confirmed in `dist/index.js` and `dist/index.cjs` (padding token and stopPropagation markers) |
| ESLint | 0 errors, 6 pre-existing warnings (none in changed files) |
| TypeScript — root `tsconfig.json` | 31 diagnostics; identical set to the `origin/main` baseline (modulo line/col); none in changed files |
| TypeScript — `packages/core/tsconfig.build.json` | Clean |
| E2E #137 + #136 + RTL-arrow + #123 (combined run) | 61/61 passed |
| Full `scenarios/` suite | 148 passed, 8 failed, 5 skipped |
| `npm pack` | `@smilodon/core@1.23.3`, 56 files, intended inventory only |
| Negative control (build without #137) | Established during the PR #138 review: #137 unit + e2e cases fail on the unpatched build while #123 cases pass — confirms the patch fixes the behavior |

### Known pre-existing failures (not caused by this release)

The full browser `scenarios/` suite reports **8 failures** that are identical to the `origin/main` baseline and are not attributable to this release (**net new failures: 0**):

- `basic-selection.spec.ts` ×2 — "should close dropdown after selection", "should navigate with keyboard"
- `react-adapter.spec.ts` ×5 — nested custom arrow toggle (#119), stale custom active classes, React busy slots projection, acknowledged pages through fresh props
- `react-remove-icon.spec.ts` ×1 — React chip portals

The 5 additional passing tests vs the 1.23.2 baseline are exactly the added #137 e2e cases.

## Limitations

Neither the Persian/RTL consuming application named in #136 (`MultiSelectMolecule`) nor the application defining an ancestor Space shortcut for #137 was available locally, so end-to-end verification against the original reports is outstanding. Both corrections are qualified at the Core level by baseline-versus-candidate comparison. These limitations should be revisited during consumer acceptance testing.

## Release gate

Release candidate branch `release/core-1.23.3`, based on `origin/main` `c0c340fc46b8077cf9fd3e28f01ff9a99afa9538`. No adapter versions or peer ranges changed. No Git history was rewritten. The #136 and #137 issues remain tracked separately and are closed only after publication and consumer acceptance.
