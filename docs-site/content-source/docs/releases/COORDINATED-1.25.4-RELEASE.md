# Coordinated Release Train — 1.25.4 (Core 1.25.4 and aligned adapters / Data Hub)

Status: **Prepared on the release branch; PR review and owner merge required before publication**

Baseline: `origin/main` at `ac276ecd0a64c5d6c525948155b450175ddf206c` (merge of #249; after Core 1.25.3 and the SM-202 B3 proposal)

Branch: `release/full-npm-train-2026-12-16`

## Scope

This train publishes all eleven public packages from one verified `main` commit. It contains:

### Core production change (new in 1.25.4)

- **SM-202 B3 — redundant ARIA DOM-write elimination** (`packages/core/src/platform/web/accessibility-effects.ts`). The web accessibility-effects pass previously called `setAttribute`/`removeAttribute` for every mounted option, the combobox, the listbox and the live region on every apply even when the live DOM already held the target value. Each write is now conditioned on the element's actual live attribute value (`getAttribute`/`hasAttribute`), never on a cached mirror, so externally drifted rows are still re-normalised and the final DOM state is unchanged. Option/combobox/listbox ARIA attributes that already hold the target value are not re-written; the live-region text is written only when the announcement changes. Covered by `packages/core/tests/web-accessibility-effects.spec.ts`.

### Already released in Core 1.25.3 (repeated for train continuity only)

Core `1.25.3` (2026-12-16) shipped SM-201 / SM-201 R1 selection-change provenance and React controlled-ownership reconciliation, SM-202 B1 warm-reopen flat-list row reuse, SM-202 B2 incremental option ARIA sync, the #243 shadow focus/blur lifecycle correction, and the #244 chip-removal scroll correction. Those changes are not new in `1.25.4`.

### Test-only changes (included in the train)

E2E lifecycle and loading reliability: per-frame lifecycle observation in the React adapter and multi-select final-chip placeholder specs (PR #247), and the group-loading popup close race removal (PR #246). These touch `tests/e2e/` only; no package runtime code changed.

### Adapter, Data Hub and binding packages

Source for `@smilodon/react`, `@smilodon/vue`, `@smilodon/solid`, `@smilodon/angular`, `@smilodon/svelte`, `@smilodon/vanilla`, `@smilodon/react-native`, `@smilodon/data-hub`, `@smilodon/data-hub-react` and `@smilodon/data-hub-vanilla` is unchanged since their last published releases. Their patches in this train are coordinated compatibility/version alignment; no new runtime behavior is claimed. `@smilodon/data-hub` now declares the public npm registry destination in `publishConfig`, matching the other published packages.

## Governance (H.2G.16)

The release branch carries the ratified SM-202 B3 governance commit separately from the release commit, followed by one small CI-unblock commit: the Data Hub WP E smoke check (`packages/data-hub/qualification/verify-package.mjs`) now asserts a concrete semver version instead of the literal `1.0.0`, and the `docs-site/content-source/README.md` mirror keeps its committed EOF shape (no extra trailing blank line). Neither changes runtime behaviour or a published artifact.

- Decision `TL-H2G16-SM202-B3-ARIA-WRITE-EFFICIENCY-001` (governance commit): the five PR #248 acceptance identities are added to the historical acceptance manifest.
- Manifest: 1118 → **1123** records (historical additions 1110 → **1115**; legacy 51; semantic-transition successors 3; contract transitions 1); accepted/expected **1174/1174**; differences **0**; authorized identity-set digest **`9ef5e9521ee6dd9ed87d37da277a4cf83ca8443dfaaa6799fec39cd4b598287e`**.
- Record: [H2G16-SM-202-B3-ARIA-WRITE-EFFICIENCY-DECISION.md](../architecture/h2g16/H2G16-SM-202-B3-ARIA-WRITE-EFFICIENCY-DECISION.md).

## Package release plan

Registry latest values were checked on 2026-12-16 before preparation: Core `1.25.3`, React `1.16.0`, Vue/Solid/Vanilla `1.13.0`, Svelte `2.3.0`, Angular `1.13.0`, React Native `1.10.0`, Data Hub / Data Hub React / Data Hub Vanilla `1.0.0`. None of the target versions existed in the registry at that check.

| Package | Previously published | Train version | Action |
| --- | ---: | ---: | --- |
| `@smilodon/core` | `1.25.3` | `1.25.4` | Publish. Contains SM-202 B3. |
| `@smilodon/react` | `1.16.0` | `1.16.1` | Publish. Coordinated version alignment; Core peer `^1.24.0` accepts `1.25.4`. |
| `@smilodon/vanilla` | `1.13.0` | `1.13.1` | Publish. Coordinated version alignment; Core peer `^1.23.0` accepts `1.25.4`. |
| `@smilodon/vue` | `1.13.0` | `1.13.1` | Publish. Coordinated version alignment; Core peer `^1.23.0` accepts `1.25.4`. |
| `@smilodon/solid` | `1.13.0` | `1.13.1` | Publish. Coordinated version alignment; Core peer `^1.23.0` accepts `1.25.4`. |
| `@smilodon/angular` | `1.13.0` | `1.13.1` | Publish. Coordinated version alignment; Core peer `^1.13.0` accepts `1.25.4`. |
| `@smilodon/svelte` | `2.3.0` | `2.3.1` | Publish. Coordinated version alignment; Core peer `^1.23.0` accepts `1.25.4`; Svelte 5 only. |
| `@smilodon/react-native` | `1.10.0` | `1.10.1` | Publish. Coordinated version alignment; Core peer `^1.10.0` accepts `1.25.4`. Native device qualification remains incomplete. |
| `@smilodon/data-hub` | `1.0.0` | `1.0.1` | Publish. Coordinated version alignment; public npm `publishConfig` declared. |
| `@smilodon/data-hub-react` | `1.0.0` | `1.0.1` | Publish. Coordinated version alignment; peers unchanged. |
| `@smilodon/data-hub-vanilla` | `1.0.0` | `1.0.1` | Publish. Coordinated version alignment; peers unchanged. |

Publish order: Core and Data Hub first, then React, Vanilla, Vue, Svelte, Solid, Angular and React Native, then Data Hub React and Data Hub Vanilla. All packages are published from prebuilt, checked tarballs at the merged commit; no package is published from an unmerged branch.

## Verification

- Locked install (`npm ci --no-audit --no-fund`), lint, typecheck, workspace builds, unit and contract suites, relevant E2E, package hygiene, packed-consumer checks.
- H.2G.16 assertion comparison against the certified baseline (`c1e95d63…`): status PASS, differenceCount 0, commandFailures 0, accepted/expected 1174/1174.
- Manifest validator tests, export-map and declaration checks on packed artifacts, clean-consumer installs, and peer-range validation for all adapters.
- Artifact size, SHA-256, SHA-1 shasum and npm integrity are recorded in the release evidence and GitHub Release.

## Known limitations

- Issue #202 and Issue #203 remain open; this train does not claim they are completely resolved.
- Angular is published with its documented limitations (AOT/hydration evidence scoped to the qualified fixture).
- React Native Android/iOS device qualification remains incomplete.
