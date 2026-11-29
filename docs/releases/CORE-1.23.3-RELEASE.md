# Core 1.23.3 — Searchable Space Focus Containment Patch Candidate (#137)

Status: **Core source qualified; consumer verification outstanding; not published**

Status by dimension:

- **Core source-level qualification:** complete (see Qualification).
- **Original consumer verification:** incomplete — the consuming application's ancestor Space shortcut was not reproduced against the original app (see Limitations).
- **npm publication:** not performed for `1.23.3`.

Baseline: Core `1.23.2` — the corrective merge state of `main` after the release-boundary fix PR (#140), containing Issue #136 and *not* Issue #137. This candidate reapplies the Issue #137 change on top of that baseline.

## Scope and package versions

Core `1.23.3` keeps the searchable `Space` keydown inside the input so native Space editing is preserved while ancestor keyboard shortcuts no longer blur the input or close the dropdown. Core is the only package with source changes. React `1.15.0`, Vue `1.13.0`, Solid `1.13.0`, Vanilla `1.13.0`, and Svelte `2.3.0` remain unchanged; their Core peer range `^1.23.0` accepts this patch. Angular and React Native are excluded.

No new public tokens or config surface is introduced.

## Root cause

In the `keydown` handler, the searchable-Space exception (introduced by Issue #123) called `break` to preserve native editing, but let the keydown propagate out of the shadow tree. A consuming application with a global/document-level Space shortcut (for example "activate focused button" or "toggle panel") therefore received the Space keydown from the search input, blurred it, and closed the dropdown.

## Fix (Issue #137)

A single `e.stopPropagation()` is added inside the existing searchable-Space branch, before the `break;`. `preventDefault()` is intentionally **not** called: the browser must still insert the space character and emit the input event. Issue #123 behavior (native Space editing, no selection on Space) is preserved.

## Qualification

Environment: Node `20.20.2`-class local toolchain; Playwright `1.59.1` with `chromium_headless_shell-1217`.

| Gate | Result |
| --- | --- |
| Core unit suite (1.23.3 candidate) | 1098 passed, 1 skipped (1096 baseline + 2 new #137 cases) |
| Targeted browser run — `search-space-input.spec.ts` + `rtl-chip-border-visibility.spec.ts` | 30/30 passed (#123 retained; #137 ltr/rtl × single/multi + acknowledged search; 16 #136 cases) |
| Full `scenarios/` suite (1.23.3 candidate) | 148 passed, 8 failed, 5 skipped |
| Full `scenarios/` suite (corrective 1.23.2 baseline) | 143 passed, 8 failed, 5 skipped |
| Failed set (1.23.3 candidate) | Identical to baseline: basic-selection ×2, react-adapter ×5, react-remove-icon ×1. Net new failures attributable to the patch: 0. Delta vs baseline is exactly the 5 added #137 e2e cases. |
| Build — Core | passed |
| `npm pack` | `@smilodon/core@1.23.3`, 56 files |
| Negative control (baseline Core without #137) | Established during the PR #138 review: #137 unit cases and #137 e2e cases fail on the unpatched build while #123 cases pass — confirms the patch is what fixes the behavior. |

Adapter/framework builds, adapter contracts, the arrow-position spec, and ESLint/TypeScript gates were executed on the corrective 1.23.2 baseline (`f5e7aa4`) and were unaffected by the shared corrective work; the 1.23.3 delta on top of that baseline is this 9-file diff. Adapter-level re-runs are deferred to the 1.23.3 release action.

## Limitations

The original consuming application that defines an ancestor Space shortcut was not reproduced locally, so end-to-end verification against the reported scenario is outstanding. The Core-level behavior is qualified by baseline-versus-candidate comparison.

## Candidate integrity and release gate

Candidate branch `release/core-1.23.3`, rebased onto `origin/main` `c0c340fc46b8077cf9fd3e28f01ff9a99afa9538`. The candidate delta `origin/main..HEAD` is 9 files (+180/−5), diff sha256 `ea457754530bb5fa5ebe4e34a0b5529c48e849c8d2e1e7c7666420130c2f6a98` (computed over the candidate files, excluding this release record). No adapter versions or peer ranges changed.

The candidate is a development/release candidate and is not published. No Git tag or GitHub Release is created by this record. Merge, tagging, and publication remain separate release actions and require separate authorization.
