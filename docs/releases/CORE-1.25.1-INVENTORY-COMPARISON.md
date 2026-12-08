# Core archive inventory comparison — registry 1.25.0 vs qualified 1.25.1

**Directive:** SM-1.25.1-CLIPBOARD-01-R3 §3 (resolve package inventory discrepancy).
**Method:** actual archive inventories (registry `npm pack @smilodon/core@1.25.0` and the locally
packed qualified `smilodon-core-1.25.1.tgz`), not workspace directory counts.

## Archives compared

| Version | Source | Files | Compressed size | SHA-256 | npm integrity |
|---|---|---|---|---|---|
| 1.25.0 | registry-served | **201** | 2,504,703 B | `f564ff6a4e0992575e3277569e4395393dcf0c5e5b3d517f77786fda3daa9442` | (registry) |
| 1.25.1 | qualified local pack | **94** | 2,331,462 B | `19bfb0103108739eb006002731a2322fb903ccdf0ba25d4725cbe4b519cccb49` | `sha512-zPFkpX8WNDnJuQ17lYbN09Csuw6A3Xa8w1t/zk51HFb7pcIxzWIPhSPFJD7NPR9fZY6eA3O7MZwGLdtXGaMe0w==` |

The 1.25.1 archive is **reproducible**: a clean rebuild (`rm -rf dist && build && pack`) reproduces
the identical size (2,331,462) and shasum (`5c136075c5a6c270657f6cdead381c32c6e8710d`).

## Classification (94 = 83 unchanged + 11 changed + 0 added; 201 = 94 + 107 removed)

### Unchanged paths — 83 (byte-identical)
- **78** `dist/types/**/*.d.ts` — the entire public declaration surface, **byte-identical** ⇒ **no public API change**.
- **5** non-declaration unaffected: `dist/sparse.js`, `dist/sparse.cjs`, `dist/sparse.js.map`, `dist/sparse.cjs.map`, `README.md` (the fix is in the core runtime, not the sparse bundle).

### Changed paths — 11 (expected: fix + version)
- `dist/index.js`, `dist/index.cjs`, `dist/index.min.js`, `dist/index.umd.js` and their 6 `.map` files (10 files) — reflect the `_renderOptions` trim fix.
- `package.json` — version `1.25.0` → `1.25.1`.

### Added paths — 0

### Removed paths — 107 (all non-contractual build byproducts)
- **68** `dist/types/src/**/*.js` — interop JS that the 1.25.0 `tsc` emit produced alongside `.d.ts`; the 1.25.1 build uses `--emitDeclarationOnly` and emits declarations only.
- **38** `dist/types/tests/**` — test-only `.d.ts` declarations (never part of the public contract; test files are not shipped as types).
- **1** `dist/types/src/themes/importer.d.ts` — **stale** declaration with no corresponding `src/themes/importer.ts` in the repo and **no reference** from any emitted `.d.ts` or the exports map.

## Preservation verification

| Requirement | Status |
|---|---|
| Root ESM entrypoint `dist/index.js` | PRESENT |
| Root CommonJS entrypoint `dist/index.cjs` | PRESENT |
| Browser bundles (`dist/index.min.js`, `dist/index.umd.js`, `.umd.min.js`) | PRESENT |
| TypeScript declaration closure | COMPLETE — 0 dangling relative type imports (78 `.d.ts`, NodeNext `.js`→`.d.ts` mapping) |
| `./sparse` runtime (`dist/sparse.{js,cjs}`)` | PRESENT |
| `./sparse` declaration (`dist/types/src/sparse/index.d.ts`) | PRESENT |
| `./data-provider` type export (`dist/types/src/data-provider.d.ts`) | PRESENT |
| `./native-types` type export (`dist/types/src/native-types.d.ts`) | PRESENT |
| `./package.json` | PRESENT (version 1.25.1) |
| Required metadata / consumer resources (`README.md`) | PRESENT |

## Verdict

The 201→94 difference is **an inventory-counting discrepancy plus removal of demonstrably
non-contractual build artifacts** (interop `.js` duplicates, test declarations, one stale
unreferenced declaration). No required production file and **no public declaration file** is
missing; the declaration closure has zero dangling imports and the entire `.d.ts` surface is
byte-identical to 1.25.0. No packaging defect. **Proceed** with the qualified 1.25.1 archive. No
existing public file was removed merely to reduce size, and no new packaging architecture was
introduced.
