# Web Release Candidate — Core 1.23.0 and Adapter Updates

Status: **Candidate prepared; local combined qualification pending; PR and publication pending**

Baseline: `origin/main` at `2ce60976afee2beb20d6efdacc8003b4fddb2d1d`

Branch: `release/web-1.23.0-adapters`

## Scope

This candidate combines five reviewed Core changes:

### New styling features

- **Dropdown border customization:** independent dropdown border width/style tokens and runtime `styles.dropdown` ownership that preserves consumer declarations, external edits, and priorities. Increased-contrast focus treatment uses an outline without replacing authored border dimensions.
- **Grouped and loading-state customization:** group-header position/offset/stacking tokens, option z-index, accessible searching message and separate spinner/message parts, loader style/class forwarding, load-more Shadow Parts, and configurable manual load-more text. The automatic infinite-scroll sentinel remains invisible and functional.

### Behavioral corrections

- **Disabled-option click behavior:** disabled options stay non-selectable; `selection.disabledOptionBehavior.closeOnClick` defaults to `false` and can opt into closing after a blocked click. React, Vue, Solid, Svelte, and Vanilla expose the setting through their wrapper types.
- **Pointer reopen active state:** pointer opening no longer creates a synthetic active option or `aria-activedescendant`; keyboard activation remains unchanged.
- **Final-chip placeholder synchronization:** an animated outgoing final chip remains part of presentation until removal completes; quick reselection, reduced motion, focus restoration, and multiple outgoing chips are handled.

## Package release plan

Registry versions were checked on 2026-11-29. Existing latest published versions are Core `1.22.0`, React `1.14.0`, Vue/Solid/Vanilla `1.12.0`, and Svelte `2.2.0`. The proposed versions below were not present in the registry at that check; confirm immediately before publication.

| Package | Current published | Candidate | Action |
| --- | ---: | ---: | --- |
| `@smilodon/core` | `1.22.0` | `1.23.0` | Publish. Contains both styling features and all three behavior corrections. |
| `@smilodon/react` | `1.14.0` | `1.15.0` | Publish. Wrapper prop/type exposes disabled-option click policy; Core peer becomes `^1.23.0`. |
| `@smilodon/vue` | `1.12.0` | `1.13.0` | Publish. Wrapper type exposes the policy; Core peer becomes `^1.23.0`. |
| `@smilodon/solid` | `1.12.0` | `1.13.0` | Publish. Wrapper type exposes the policy; Core peer becomes `^1.23.0`. |
| `@smilodon/vanilla` | `1.12.0` | `1.13.0` | Publish. Helper config exposes the policy; Core peer becomes `^1.23.0`. |
| `@smilodon/svelte` | `2.2.0` | `2.3.0` | Publish. Wrapper types expose the policy; Core peer becomes `^1.23.0`. Svelte 5 only. |
| `@smilodon/angular` | `1.13.0` | Excluded | Angular support is discontinued; this candidate does not alter its source. |
| `@smilodon/react-native` | `1.10.0` | Excluded | No native source update; Android/iOS runtime qualification remains incomplete. |

The package version changes are minor releases because the candidate adds public styling and adapter configuration capabilities. Publish Core first, then the five adapters. Do not publish from an unmerged branch.

## Source provenance

Reviewed source commits were based on the release baseline and replayed in this order:

| Change | Original source commit | Integrated candidate commit |
| --- | --- | --- |
| Disabled-option click behavior | `2f569803a31b6a3dfa09abe944093711156f54f4` | `4288aef` |
| Pointer reopen active-state correction | `a837cb3cf6e975c2abad7fee3d16975a0fc42fb5` | `708daf1` |
| Final-chip placeholder correction | `9c136af5f3102bb8c22c6361c9d43d4e9d1d2aab` | `6d5f456` |
| Dropdown border styling | `7cb2b97ce92723b5ac1feca31f663b1ed77eaaa2` | `d138636` |
| Group/loading styling | `8cf095c26f90947de7039623d501a4e37f4d3598` | `bf25473` |

Conflicting `CHANGELOG.md` sections were resolved additively. The integrated implementation has not yet completed its combined qualification; passing source-branch tests are not treated as combined-candidate evidence.

## Package contents and ignored files

The npm packages use each manifest's `files` allowlist. Core publishes `dist`, `README.md`, and `package.json`; adapter packages publish their built `dist` and explicitly listed documentation files. Tests, playground fixtures, architecture/release evidence, local browser configuration, coverage, logs, `node_modules`, and local environment files are excluded. Repository `.gitignore` continues to exclude generated `dist`, test results, coverage, dependencies, and local environment files. `dist` is generated during packaging and intentionally included through package allowlists. No broad ignore-rule or `.npmignore` change is needed.

Before publication, inspect each `npm pack --dry-run --workspace ...` file list and compare it with its manifest allowlist. Publish only the six listed web tarballs; do not publish the private workspace, Angular, or React Native packages.

## Qualification record

| Gate | Status |
| --- | --- |
| Source review of isolated changes | Accepted in the respective candidate reviews |
| Clean install | Passed: `npm ci` with Node `20.20.2` / npm `10.8.2` |
| Web workspace builds | Passed: Core, React, Vue, Solid, Vanilla, and Svelte |
| Unit tests | Passed: 1,096 passed, 1 skipped |
| Data-loading tests | Passed: 48/48 |
| Adapter contracts | Passed: 73 passed, 6 skipped |
| Lint | Passed: 0 errors, 6 existing warnings |
| Packed consumer/type tests | Passed: strict React 18 and Solid 1.9 consumers in NodeNext and Bundler modes; all five adapters built and their package declarations were packed |
| Focused browser regressions | Passed: 36/36 on Chrome for Testing `156.0.8078.4`; all five candidate suites used the isolated port 5189 demo. Pinned Chromium 1217 was unavailable. |
| Firefox / WebKit | Not verified |
| Packed artifact contents | Passed: exactly six intended packages; allowlisted `dist` and README/guide files only; no tests, evidence, playground, or local files. Counts: Core 56, React 11, Vue 11, Solid 11, Vanilla 8, Svelte 10. |
| Tarball checksums | SHA-256 recorded in [WEB-1.23.0-SHA256SUMS.txt](WEB-1.23.0-SHA256SUMS.txt); tarballs preserved under `/tmp/smilodon-web-1.23-artifacts/` |
| Dependency audit | Full locked graph: 13 moderate, 0 high, 0 critical; production-only audit: 0. No dependency upgrade is included. |
| `git diff --check` | Passed |
| PR | [#134](https://github.com/navidrezadoost/Smilodon/pull/134) open at head `3cb951437bc05f7eaf2ab2384711fd33cffcd27a`, based on `2ce60976afee2beb20d6efdacc8003b4fddb2d1d` |
| npm publication | Not performed |

The user's original worktree remains untouched. No npm package, Git tag, or GitHub Release is created by this preparation. npm confirmed the candidate versions were unoccupied and `npm whoami` succeeded on 2026-11-29; recheck registry availability immediately before publication. Publish Core first, then the five adapters. Publication is deferred until the PR is merged so release artifacts can be built from the merged commit.

### Candidate archive integrity

The following values are for the final locally packed artifacts from this candidate commit. Rebuild and compare the archives after merge before publishing; publication must record the registry-reported integrity for each exact version.

| Package | Files | SHA-256 | SHA-512 integrity |
| --- | ---: | --- | --- |
| Core `1.23.0` | 56 | `02818c867034b516ccd78e71fcd773c3751635d0ca6a18468bedcded7ad91a4f` | `sha512-S/ZDsmkoZ46Ex21k10H/2eeKE0qWTy/GIm8dlBBqZ1axZp3NWicz11pHu2xitvoyKXetIMMWc6AmmNJfgoUnVQ==` |
| React `1.15.0` | 11 | `477a2272b3ecec667568ac0595b4b1f2edd3488472089a2de6580a82a5b71503` | `sha512-GY5hYmpWc4/z2xh9ZHGiHcKEmYRRJHS53URWrUI7nTNLqQ40bM7vZ0i/OkVXk2WyDSPcvyLTW7K22gDb5iBhxg==` |
| Vue `1.13.0` | 11 | `43d53852594dffeff7b7de9e5f1bcbe88bfa5222c8bb13b4213d4bc5dec98c6b` | `sha512-RFnsZyJY1Hbg/IJeQ2EAoSxs7Fdixm/yPqROjRz3BPDxEbQa+CMQOMMMIiEu27mQ8oszaySDwCRVUK7ZNJDiyg==` |
| Solid `1.13.0` | 11 | `0d4aa1b80a24f2fdcbbcb5349ed93d3a762ffb8b34045d693ec160f695eee15c` | `sha512-0HtsXGBIuBJFQw4wm8Ryf8GosytexwK/kK11aYxqddnrYHtV3ou9szIbzGGFuNQrdeJheo/nC83Zv1BfBmfYPg==` |
| Vanilla `1.13.0` | 8 | `9d7746574f0b3caa744d217326ce90da567f85fd34afc91aa1affb5e8b24ca0f` | `sha512-3PBUCu0jWbJQUS/hjNjHF1DA6IcaVmds1FPX12ei2+0kf0tVOWHvsAlRle8YmUt8oUkHgT1jDX+O9YXG2B7bWg==` |
| Svelte `2.3.0` | 10 | `e4bef9b4c9c6e3b9c65962ac566475359c7289b7d846eeebe7db748d09b311e2` | `sha512-FyV4qr7uLbGMjKxmF1X1EOl4O4JobZZVoWJ8ZsJUX7/pYLGiSWj5HDwFq6xmfzvDelF1/+aZFJAwfkB1Mv0K2A==` |
