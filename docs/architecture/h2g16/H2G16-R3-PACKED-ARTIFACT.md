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
- `DATA-HUB-1.0.0-ARTIFACTS/{ARTIFACTS.json,SHA256SUMS.txt,REGISTRY-DRY-RUN.log}` regenerated for
  the three data-hub tarballs whose bytes changed (they now carry normalised `.d.ts`). Core 1.24.1 /
  React 1.16.0 / Vanilla 1.13.0 registry tarballs unchanged.

## Note on final freeze

These artifacts are interim. Per §5 the archive must be integrity-recorded **after inputs are
frozen** (i.e. after §6 README). The final freeze re-packs once and overwrites this evidence with
the single canonical hash set; historical hashes are not reused.
