# Coordinated Release Train — 1.25.4 (Core 1.25.4 and aligned adapters / Data Hub)

Status: **Published and verified** — all eleven packages are on the public npm registry (`latest`) from the merged `main` release commit `d907bb418476e81c3f34a27e82f2b8fcd97e0039` (merge of PR #250). GitHub Release: <https://github.com/navidrezadoost/Smilodon/releases/tag/v1.25.4> (published 2026-12-17).

Baseline: `origin/main` at `ac276ecd0a64c5d6c525948155b450175ddf206c` (merge of #249; after Core 1.25.3 and the SM-202 B3 proposal)

Release commit: `d907bb418476e81c3f34a27e82f2b8fcd97e0039` (branch `release/full-npm-train-2026-12-16`; the merge tree is identical to `dd69fba`)

Tags on the release commit: `v1.25.4` (core), `v1.16.1` (react), `v1.13.1-vanilla`, `v1.13.1-vue`, `v1.13.1-solid`, `v1.13.1-angular`, `svelte-v2.3.1`, `react-native-v1.10.1`, `data-hub-v1.0.1`, `data-hub-react-v1.0.1`, `data-hub-vanilla-v1.0.1`.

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

Registry latest values were checked on 2026-12-16 before preparation: Core `1.25.3`, React `1.16.0`, Vue/Solid/Vanilla `1.13.0`, Svelte `2.3.0`, Angular `1.13.0`, React Native `1.10.0`, Data Hub / Data Hub React / Data Hub Vanilla `1.0.0`. None of the target versions existed in the registry at that check. All eleven target versions were subsequently published with the `latest` dist-tag (see the artifact identity table below).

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

Publish order: Core and Data Hub first, then React, Vanilla, Vue, Svelte, Solid, Angular and React Native, then Data Hub React and Data Hub Vanilla. All packages are published from prebuilt, checked tarballs at the merged commit; no package is published from an unmerged branch. Publication was executed in that order from `d907bb418476e81c3f34a27e82f2b8fcd97e0039`.

## Published artifact identity

Each row was re-verified against the public npm registry after publication: `version`, `dist-tags.latest`, `dist.shasum` and `dist.integrity` equal the built tarball (11/11 match).

| Package | Version | Tarball | Size (bytes) | SHA-256 | shasum (SHA-1) | npm integrity (sha512) |
| --- | ---: | --- | ---: | --- | --- | --- |
| `@smilodon/core` | 1.25.4 | `smilodon-core-1.25.4.tgz` | 2422413 | `fc26688c0f248cf55c22bcaafd48aa685eba195279de1fb24ea62c501b7ba431` | `665cb9c0e762422afa9c974dd59c03c693d99d16` | `sha512-EYLb6vAvm6r7J5916EOBMK4+hTqHKmrfePjETFhX0W8Kem4MdItCeRtxvNNyFQZkEDEsAZq0SzhIBgMX2H2ICw==` |
| `@smilodon/data-hub` | 1.0.1 | `smilodon-data-hub-1.0.1.tgz` | 715274 | `7a6fb93667c6754cca65f614b8da789bb7cc731770d55328c72a2af6f99fd895` | `7133b88584501838eaabb1da9209136a28ed2343` | `sha512-Rb+WDKchUZkR/SubcHcyhA2AIMQZfY4nf9wtUsCmT1so2YopLU59bnxEkXf+iTz3VoV2MCA+NTSd3fdU1Y496A==` |
| `@smilodon/react` | 1.16.1 | `smilodon-react-1.16.1.tgz` | 137071 | `a9af4265ab057d83c20b4541d019eb1ce5209cce3bc63cb01ff21b4d56b990ac` | `ef209c953f59e5c66cfbb31282298e8d245b9597` | `sha512-eWXzl5UFq9OYRPVZJNTbg61wL6kkDV6zEfhPQVXRwaRmVLSmrrcA/Me3E3u0wyyRN9p/wELRki0C0PIPPLsyYg==` |
| `@smilodon/vanilla` | 1.13.1 | `smilodon-vanilla-1.13.1.tgz` | 28105 | `cd2a503dc926b5519563f03313fc257cfeed7830d07cb646d472defbcaf41dc9` | `8f4b333da4b747571fa1b030450269e8fb8b2a20` | `sha512-EErd6fWw/8yd6w2kqKwEQaYYftSIUoJTO2fQxZnJp5hvPHQ5xnOtp6otEqajL01nf+fYupoyuhVLcwhOMWebfA==` |
| `@smilodon/vue` | 1.13.1 | `smilodon-vue-1.13.1.tgz` | 72933 | `87666788049fce4b5dedbd849bd0f10d4ccd1b5db6c766d8360273181bf6bce0` | `e9612fdbcb63b10cf9e3897cee5a85c31c445159` | `sha512-/Lf9p6SO6QLnjXnor2hn3djPyepqi0Q8UCCCuiP8PhFKG1a9jUph7wswcK/pQy/54L4lQ080Nz3cfjUxAazf/Q==` |
| `@smilodon/svelte` | 2.3.1 | `smilodon-svelte-2.3.1.tgz` | 70307 | `2ff667b1d9cf041944acfa5e476c21ac2727f3a82b911f299a027f95c88ac201` | `c3f8a0eeeb8889eb304c9d0e9160053b6d97a075` | `sha512-atpEkkS8n/4YZHziF4irmFEA/GSZraVcB7WQerEImVpsJOjZq8EhmVYPPTqhMvebi+Tse36jQTcr1MJ5M2euew==` |
| `@smilodon/solid` | 1.13.1 | `smilodon-solid-1.13.1.tgz` | 68604 | `ca53e1ef802479cd049f22c3d6c921ba164893b4214cb48c6b806a1de030a432` | `1c600b40a51fc0c004c4d8f687c6f951b309ea83` | `sha512-f6CJ5AB4SQPe/8fz9A00AL+rwRaB+Hm5cE7StBuUKoi7Kh5sxYCL5SKQo7NxEmzyotlxfpa2+o+hdHGXM1rcsw==` |
| `@smilodon/angular` | 1.13.1 | `smilodon-angular-1.13.1.tgz` | 142810 | `c1956025cbc3106670aa8e934b25cd781c86beb6dde6115444b59d5bf0dd6b1b` | `38b860b36454b313142d563601eb407eaf79ec56` | `sha512-PusesVNStrJDosVayqydoBFUPEQrnwXjL8JuEpFLQGg4q6iov3p5DWy4kbS5YadeKLcyaz+UbV+QZUn67RZGWw==` |
| `@smilodon/react-native` | 1.10.1 | `smilodon-react-native-1.10.1.tgz` | 232609 | `d77ddbc07932cb844a0ceeb3c35198926d690839d03592e614b4d9310c3a2d3e` | `915dba08cf3566db9804400c63a5fe9d29bad723` | `sha512-ZV5SU8v9XbvQC1n0u7Dx4egiKwLtLK+wzg5ZidNl/egjB4UY5jMphMAjC+Ygq6MtyeEkRL1yTK3DYXpAX52j7g==` |
| `@smilodon/data-hub-react` | 1.0.1 | `smilodon-data-hub-react-1.0.1.tgz` | 15543 | `4b92261dd8e96568d55d6be0a2e42c14d553956c2c3ad5af9de94fda1fd87086` | `d5ade74c62ca56b60b578a429ae0a1202972673f` | `sha512-DLfMc/JD/iuCbV2bWIxxzHVPI79DCRpzB1Xm/UBIhNuue6DZz7GxrHm+oFmpD+mmkM343qZGUBmkgusgyVdZUw==` |
| `@smilodon/data-hub-vanilla` | 1.0.1 | `smilodon-data-hub-vanilla-1.0.1.tgz` | 13689 | `7b989ec773d11add14246392fde05e2eb869ca8af09726c5a52e1403dec806e2` | `90d0e56c3c1088fc08ca0f2b9be27619d656bc9a` | `sha512-slC9079xZY2nTjm0VBOSXsMQQ52zbSMHsDExRGJosRpLscBBMWVOtNV4brQwZK2Vq1lbJVojyY+5T9a5diuS3w==` |

## Verification

- Locked install (`npm ci --no-audit --no-fund`), lint, typecheck, workspace builds, unit and contract suites, relevant E2E, package hygiene, packed-consumer checks.
- H.2G.16 assertion comparison against the certified baseline (`c1e95d63…`): status PASS, differenceCount 0, commandFailures 0, accepted/expected 1174/1174.
- Manifest validator tests, export-map and declaration checks on packed artifacts, clean-consumer installs, and peer-range validation for all adapters.
- Artifact size, SHA-256, SHA-1 shasum and npm integrity are recorded in the release evidence, in the table above and in the GitHub Release `v1.25.4`.
- PR #250 CI: lock, lint, typecheck, builds, unit/contract suites, H.2G.16 comparison, package hygiene, packed and registry-installed consumers, and E2E (Chromium/Firefox) passed. One job — the React Native Android emulator run, which is marked "not certification" — failed; the same job failed on all recent pull-request runs, including the prior 1.25.3 release PR, and is an infrastructure failure outside this train.
- Post-publication registry check (2026-12-17): all 11 packages match the built tarballs (`version`, `latest`, `dist.shasum`, `dist.integrity`).

## Angular deprecation notice

The root `CHANGELOG.md` "IMPORTANT NOTICE" section states that Angular support was discontinued in December 2025 and that `@smilodon/angular` is deprecated on npm. That notice is historical and conflicts with the actual state of the repository: the package is present in source (`packages/angular`, Angular 21 standalone adapter), was qualified through the Angular Wave 2 process, and is published at `1.13.1` in this train (as it was at `1.13.0` in the web 1.23.0 release). The notice has been reconciled to say that the package remains present and published, that the earlier removal and npm deprecation did not stand, and that no renewed maintenance or support commitment is implied. Its maintenance status is unchanged and is not re-declared by this train; consumers should follow the package's documented limitations. See [the Angular consumer guide](../../packages/angular/README.md) and the [Angular Wave 2 final qualification evidence](../architecture/baseline/w1-p2/Angular-Wave2-S5Q-FINAL-QUALIFICATION-EVIDENCE.md).

## Known limitations

- Issue #202 and Issue #203 remain open (confirmed OPEN on 2026-12-17); this train does not claim they are completely resolved.
- Angular is published with its documented limitations (AOT/hydration evidence scoped to the qualified fixture). Its historical deprecation notice is reconciled above; no renewed support is implied.
- React Native Android/iOS device qualification remains incomplete.
