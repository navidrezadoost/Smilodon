# H.2G.16 R3 — §5 Packed-Artifact Qualification

Scope: prove the three `@smilodon/data-hub*@1.0.0` packages work **from their production
tarballs** (not source, not workspace links) in a throwaway consumer, and harden the one defect
surfaced by that check — NodeNext `.d.ts` resolution — with a **minimal, non-suppressing** fix.

## Scripts

- `packages/data-hub/qualification/packed-consumer.mjs` — `npm run verify:packed` (E2 harness). It
  packs the three data-hub packages plus the published Core/React/Vanilla tarballs, installs them
  into a scratch consumer, then runs: Bundler typecheck (primary gate), **NodeNext typecheck (now
  a real gate)**, Vite bundle, Webpack bundle, Node ESM smoke, Node CJS smoke.
- `packages/data-hub/qualification/fix-dts-extensions.mjs` — post-build normaliser. `tsc` copies
  source's extensionless relative import specifiers verbatim into `dist/types/*.d.ts`; under
  `moduleResolution: NodeNext` a relative specifier in a declaration file must carry an extension,
  so a deep sub-export re-exported via `export *` (e.g. `DataHubSparseProvider` through `./sparse`)
  was not traversable. The script rewrites every relative `.d.ts` import/export specifier to its
  matching `.js` file (dir-aware: `./sparse` → `./sparse/index.js`). It is declaration-only,
  idempotent, and wired into each package's `build`. `--check` is available as a CI gate
  (`npm run check:dts -w @smilodon/data-hub`).

## Wired into build (all three packages)

| package | build append |
| --- | --- |
| `@smilodon/data-hub` | `&& node qualification/fix-dts-extensions.mjs` |
| `@smilodon/data-hub-vanilla` | `&& node ../data-hub/qualification/fix-dts-extensions.mjs --types-dir dist/types` |
| `@smilodon/data-hub-react` | `&& node ../data-hub/qualification/fix-dts-extensions.mjs --types-dir dist/types` |

The defect was not limited to data-hub: `@smilodon/data-hub-vanilla` and `-react` also shipped
extensionless relative specifiers (`./item-source`, `./select-context`, …). Under NodeNext the
vanilla `createDataHubItemSource` export was therefore untyped, cascading to an implicit-`any`
(TS7006) in the readme example. Normalising all three trees fixes the whole chain.

## Evidence (this pass)

- `DATA-HUB-1.0.0-ARTIFACTS/TYPECHECK-NODENEXT.log` → `NodeNext typecheck PASSED (.d.ts relative specifiers carry .js extensions).`
- `npm run verify:packed -w @smilodon/data-hub` → **E2 — packed-consumer qualification PASSED**
  (Bundler, **NodeNext**, Vite, Webpack, ESM/CJS smokes all pass).
- `DATA-HUB-1.0.0-ARTIFACTS/{ARTIFACTS.json,SHA256SUMS.txt,REGISTRY-DRY-RUN.log}` regenerated with
  the final hashes. Core 1.24.1 / React 1.16.0 / Vanilla 1.13.0 registry tarballs unchanged.

## Final freeze (build once / pack once, after inputs frozen)

Inputs frozen = code (NodeNext fix) + README (§6) committed. dist rebuilt clean for all three
packages, then `verify:packed` run once. Canonical set (`DATA-HUB-1.0.0-ARTIFACTS/`, all verified
with `sha256sum -c`):

| tarball | sha256 |
| --- | --- |
| smilodon-data-hub-1.0.0.tgz | `449f53e043f1c4ce6a6ddc294f7ee9a96b85271fa96a15650b3664bdece79776` |
| smilodon-data-hub-vanilla-1.0.0.tgz | `7553f3a2a843bd8dca59f232c06ad0fb2e2d63d00a2bbf40775b808a0bbff689` |
| smilodon-data-hub-react-1.0.0.tgz | `d21578703991a3496d7610a09915e758a985331cacd2a46912ea0ced5a383314` |
| smilodon-core-1.24.1.tgz | `083454934d93d97ebd4a07df20e6841a0a377af2cdf009a3384b494b3c4eada1` |
| smilodon-react-1.16.0.tgz | `61cf01b91b8762f91362703fe98dca1f0294b76f0b7ef95e095e5f86939d2968` |
| smilodon-vanilla-1.13.0.tgz | `58fab8cf6f482a54b39429f1602bdcc9cf8c79e1f3cb7525f8948fcc1e21aebf` |

The vanilla/react data-hub adapter tarballs are byte-identical to the earlier NodeNext-fix pass
(their READMEs were untouched). The **data-hub** tarball hash differs from that pass only because it
bundles the finalised `README.md` (`files` includes it); its `.d.ts` trees were unchanged. Core/React/
Vanilla registry tarballs are hash-stable. Final `verify:packed` → **PASSED**, `NodeNext PASSED`,
dry-run shows `bundled: []` for all three data-hub targets. No publication occurred (held).
