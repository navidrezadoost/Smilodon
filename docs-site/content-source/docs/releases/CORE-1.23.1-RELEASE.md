# Core 1.23.1 — RTL Arrow Spacing Patch Candidate

Status: **Locally qualified; PR review pending; not published**

Baseline: `25d5ccf2565628d44d4e8695bcb657b6199751bf` (`origin/main` at recovery)

## Scope and package versions

Core `1.23.1` corrects RTL input-shell spacing when the public arrow-position token is `static` or `relative`. Core is the only package with source changes. React `1.15.0`, Vue `1.13.0`, Solid `1.13.0`, Vanilla `1.13.0`, and Svelte `2.3.0` remain unchanged; their Core peer range `^1.23.0` accepts this patch. Angular and React Native are excluded.

The public token `--select-arrow-container-position` and the absolute-position default remain unchanged. Two RTL flow-spacing tokens are documented:

- `--select-input-padding-rtl-flow`
- `--select-input-padding-with-clear-rtl-flow`

Both preserve their existing RTL padding token as a fallback. Runtime changes to an inherited arrow-position token are synchronized while the component remains connected.

## Source recovery and root cause

The previously qualified correction was recovered as an uncommitted diff in `/tmp/smilodon-rtl-arrow`, based at `2ce60976afee2beb20d6efdacc8003b4fddb2d1d`. It had no source commit. The recovered five-file patch SHA-256 is `92314266edda1b593c28d48642be598dbaca87246707dbc4d2f2ffef4e0d1950`.

The released Core `1.23.0` package already supports the arrow position token. However, its RTL input shell continues to reserve `52px` for an absolute arrow (`84px` with a visible clear control) when the arrow participates in flex flow. The arrow therefore occupies layout space while the shell reserves that action space again. The flow-aware marker and padding correction were not in the merged PR #134 tree or its release provenance.

The published Core `1.23.0` package was downloaded from npm. Its SHA-256 is `02818c867034b516ccd78e71fcd773c3751635d0ca6a18468bedcded7ad91a4f`, matching the published archive record.

Candidate testing also found an overlap for a populated RTL single-select with a visible clear control. The integrated correction reserves the clear action width in the single-select flow while retaining the clear button's overlay behavior.

## Browser reproduction evidence

Chrome `133.0.6943.126`, using real bounding boxes and computed CSS:

| State | RTL left padding | Arrow left from shell edge | Arrow-to-input gap |
| --- | ---: | ---: | ---: |
| Published Core `1.23.0`, static arrow, empty single-select | `52px` | `53px` | `6px` |
| Candidate Core `1.23.1`, static arrow, empty single-select | `10px` | `11px` | `6px` |

The flow arrow moves 42px toward the RTL content edge while retaining the existing input gap. The candidate also keeps its arrow clear of the clear button in populated single-select and multi-select states. Closed/open geometry remains stable, and runtime direction changes are covered.

## Qualification

Environment: Node `20.20.2`, npm `10.8.2`.

| Gate | Result |
| --- | --- |
| Clean `npm ci` | Passed; existing deprecation and blocked-install-script notices remain |
| Core unit suite | 1,096 passed, 1 skipped |
| Data-loading tests | 48 passed |
| Adapter contracts | 73 passed, 6 skipped |
| Core, React, Vue, Solid, Vanilla, Svelte builds | All passed |
| Core package dry-run | Passed: `@smilodon/core@1.23.1`, 56 allowlisted files |
| ESLint | 0 errors, 6 existing warnings |
| Arrow-position browser regressions, Chrome | 31/31 passed on system Chrome `133.0.6943.126` |
| Arrow-position browser regressions, Firefox | 31/31 passed on Firefox `148.0.2` |
| `git diff --check` | Passed |

The repository-pinned Playwright Chromium executable was unavailable; the Chrome suite used system Chrome 133. WebKit was not installed and remains unverified. The local browser test used port 5199 because another worktree already had a server listening on port 5173. The committed Playwright fixture continues to use its normal port/configuration.

## Candidate integrity and release gate

`@smilodon/core@1.23.1` returned npm `E404` at candidate preparation; the latest published Core remains `1.23.0`. Registry availability must be rechecked immediately before any future publication. No adapter versions or peer ranges changed.

The candidate is not published. No Git tag or GitHub Release is created by this record. Merge, tagging, and publication remain separate release actions.
