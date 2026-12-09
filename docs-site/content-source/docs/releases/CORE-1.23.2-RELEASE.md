# Core 1.23.2 — Unpublished Intermediate (RTL Horizontal Chip Clipping, #136)

> **Superseded — never published.** Core `1.23.2` was an intermediate source version that was retained only as the base for Core `1.23.3`. It was never published to npm. Its #136 correction ships in [Core 1.23.3](./CORE-1.23.3-RELEASE.md), which is the release users should install. This record is kept for traceability.

Status: **Unpublished intermediate; superseded by Core 1.23.3**

Status by dimension:

- **Core source-level qualification:** complete (see Qualification).
- **Original consumer verification:** incomplete — the Persian/RTL consuming application is unavailable locally (see Limitations).
- **npm publication:** never performed for `1.23.2`; confirmed absent from the registry (`npm view @smilodon/core@1.23.2` → E404).

Baseline: `0e3a01cec30e121e85bc0b0940cf169183319883` (`origin/main`, post-PR #135).

Documentation note: the previous Core `1.23.1` changelog entry was recorded as `Unreleased`; it is published on npm (`latest`, 2026-11-29) and has been reconciled to `[1.23.1] - 2026-11-29` in this candidate. That is a documentation-only change separate from the Issue #136 code fix.

## Scope and package versions

Core `1.23.2` fixes vertical clipping of multi-select chips in fixed-height horizontal chip-scroll mode when the shell is RTL or shows a clear control. Core is the only package with source changes. React `1.15.0`, Vue `1.13.0`, Solid `1.13.0`, Vanilla `1.13.0`, and Svelte `2.3.0` remain unchanged; their Core peer range `^1.23.0` accepts this patch. Angular and React Native are excluded.

A new public token is documented:

- `--select-multi-input-horizontal-padding-block` (default `0px`)

It controls block padding of the shell in horizontal chip-scroll mode, independent of the RTL/LTR arrow and clear-control inline offsets. The absolute/flow arrow inline reservations are unchanged.

## Root cause

`packages/core/src/components/enhanced-select.ts` applies a `10px 14px 10px 52px` RTL input-shell padding (and `84px` with a visible clear control) intended for the ordinary single-line input. The pre-existing flow-arrow rules from PR #135 retained the 10px **block** padding. In horizontal mode the shell height is pinned (48px default, overridable to 40px) with `overflow: hidden`, and `.selection-badge { min-height: 26px }`. The result at 40px (RTL, or LTR with clear) is shell block padding 10/10 → viewport `40 − 2(border) − 20 = 18px` against a 26px chip, clipping the chip 4px top and 4px bottom.

## Fix

A single rule adds `padding-block: var(--select-multi-input-horizontal-padding-block, 0px)` scoped to horizontal multi-select in both directions, including the `.has-clear-control` variant, so the chip gets the available block size while arrow/clear-control inline reservations are preserved. These selectors are placed before the PR #135 flow-arrow rules and win via the class + attribute specificity. The token allows consumers to opt back into explicit block padding; raising `--select-multi-input-horizontal-height` provides room for custom taller badges.

## Sizing contract

A chip is fully contained iff `chipHeight ≤ controlHeight − 2px(border)`. With the default 26px badge the default heights are safe (36→34, 40→38, 48→46, 56→54 viewports). A 40px chip in a 38px viewport clips 2px; 44px in 38px clips 6px; 50px in 46px clips 4px. Consumers needing taller badges must raise the height token or accept documented clipping.

## Qualification

Environment: Node `20.20.2`-class local toolchain; Playwright `1.59.1` with `chromium_headless_shell-1217`.

| Gate | Result |
| --- | --- |
| Issue #136 browser regression spec (16 cases) — baseline Core | 16 failed |
| Issue #136 browser regression spec (16 cases) — candidate Core | 16 passed |
| Arrow-position browser regression spec | 31/31 passed |
| Full `scenarios/` suite — baseline Core | 126 passed, 9 failed, 5 skipped |
| Full `scenarios/` suite — candidate Core | 142 passed, 9 failed, 5 skipped |
| Shared pre-existing failures (both builds) | 8 (basic-selection, react-adapter, react-remove-icon); none padding-related |
| One-sided flaky specs (`custom-arrow`, `option-hover-geometry`) | 3/3 pass in isolation on both builds; not patch regressions |
| Net new failures attributable to the patch | 0 |
| Core unit suite | 1096 passed, 1 skipped |
| Data-loading tests | 48 passed |
| Adapter contracts | 9 failed / 52 passed / 6 skipped — identical to clean baseline |
| Core, React, Vue, Solid, Vanilla, Svelte builds | All passed |
| ESLint | 0 errors, 6 existing warnings |
| TypeScript (repo root) | 31 diagnostics, identical distribution to baseline; changed source and new spec clean |
| `tsc -p packages/core/tsconfig.build.json` | Passed |

The patch content (docs and `enhanced-select.ts`) is byte-identical to the previously qualified handoff patch (`sha256 c0c1d58ec742e2984c2d691c76590416ed7e8d12fb3190f86c5fbb3814821cbe`; added/removed lines match). The corrected `arrow-container-position.spec.ts` RTL padding assertion previously hard-coded `10px 14px 10px 10px`; it now asserts the contract (inline 14/10 always; block 0 for horizontal, 10 for wrap/vertical) and retains the arrow geometry assertions.

## Limitations

The exact Persian/RTL consuming application named in Issue #136 (`MultiSelectMolecule`) was not located in any available repository, so end-to-end consumer verification of the original defect is outstanding. The Core-level correction is qualified by the baseline-versus-candidate browser comparison above. The original consumer's defect should not be recorded as resolved until that application is reproduced or the limitation is explicitly accepted.

## Candidate integrity and release gate

`@smilodon/core@1.23.2` returned npm `E404` at candidate preparation; the latest published Core is `1.23.1`. Registry availability must be rechecked immediately before any future publication. No adapter versions or peer ranges changed.

This version is not published and will not be published. No Git tag or GitHub Release is created for `1.23.2`. The #136 correction, together with the #137 correction, is published as Core `1.23.3`; see [the Core 1.23.3 release record](./CORE-1.23.3-RELEASE.md).
