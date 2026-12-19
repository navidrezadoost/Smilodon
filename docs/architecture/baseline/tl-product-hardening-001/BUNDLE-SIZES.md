# Bundle-size report — TL-SMILODON-PRODUCT-HARDENING-001

Generated from the built workspace `packages/*/dist` runtime artifacts.

- **Machine-readable source**: [`bundle-sizes.json`](./bundle-sizes.json) (produced by `node scripts/measure-bundle-sizes.mjs`).
- **Command**: `npm run build && node scripts/measure-bundle-sizes.mjs`
- **Methodology**: gzip = `zlib.gzipSync(level=9)`; brotli = `zlib.brotliCompressSync(default quality)`.
  Both are computed over the exact on-disk bytes of each runtime dist file
  (`.js`, `.mjs`, `.cjs`, `.css`, `.json`). Source maps are listed in the JSON
  but excluded from the summary tables below. Type-declaration trees
  (`dist/types/**`) are not counted.
- **Scope**: all workspace packages that ship built runtime files. These are
  unminified builds unless the file name says `.min`.
- **Caveat**: these are *workspace build* numbers, not a tree-shaken
  application-bundle measurement. Real application bundles will be smaller
  after tree-shaking/minification. Always measure in your own bundler.

## Headline numbers (gzip, level 9)

| Package | Main browser entry | Raw | gzip | brotli |
| --- | --- | ---: | ---: | ---: |
| `@smilodon/core` | `dist/index.js` (ESM) | 800,841 | **169,356** | 132,394 |
| `@smilodon/core` | `dist/index.min.js` (minified ESM) | 402,635 | **88,728** | 71,308 |
| `@smilodon/core` | `dist/sparse.js` (ESM subpath) | 48,118 | **12,541** | 10,877 |
| `@smilodon/core` | `dist/worker-entry.js` (static Module Worker) | 3,400 | **1,373** | 1,154 |
| `@smilodon/react` | `dist/index.js` | 50,126 | **10,113** | 8,856 |
| `@smilodon/vue` | `dist/index.js` | 23,228 | **4,775** | 4,186 |
| `@smilodon/svelte` | `dist/index.mjs` | 31,881 | **5,414** | 4,600 |
| `@smilodon/solid` | `dist/index.js` | 20,853 | **4,272** | 3,717 |
| `@smilodon/vanilla` | `dist/index.mjs` | 9,258 | **1,959** | 1,684 |
| `@smilodon/angular` | `dist/fesm2022/smilodon-angular.mjs` | 66,991 | **19,870** | 16,868 |
| `@smilodon/react-native` | `dist/Select.js` (native) | 13,388 | **3,269** | 2,743 |
| `@smilodon/react-native` | `dist/generated/coreBundle.js` (embedded core) | 412,450 | **89,974** | 72,245 |
| `@smilodon/data-hub` | `dist/index.mjs` | 269,817 | **65,067** | 53,901 |
| `@smilodon/data-hub` | `dist/worker.mjs` | 98,253 | **23,411** | 20,067 |
| `@smilodon/data-hub-react` | `dist/index.mjs` | 6,871 | **2,031** | 1,825 |
| `@smilodon/data-hub-vanilla` | `dist/index.mjs` | 4,902 | **1,529** | 1,382 |

## What this says about the old "6.6 KB gzipped" claim

The previously published claim that `@smilodon/core` is **6.6 KB gzipped** does
not describe the current build. Measured output:

- `@smilodon/core` `dist/index.js`: **169 KB gzip** (≈26× larger than claimed).
- `@smilodon/core` `dist/index.min.js`: **89 KB gzip** (≈13× larger).
- The separate `sparse` subpath is **≈12.5 KB gzip**.

The 6.6 KB figure has been removed or explicitly qualified from the product
docs (`docs/PERFORMANCE.md`, `docs/MIGRATION.md`, `docs/ALGORITHMS.md`,
`ARCHITECTURE.md`). Re-baseline any size budget against the numbers above or,
better, against your own app bundle.

## Full per-file detail

See [`bundle-sizes.json`](./bundle-sizes.json) for every runtime file including
`solid`/`svelte`/`vue` CSS files, CJS builds, UMD builds, and `.map` files.

## Reproduce

```bash
npm run build
node scripts/measure-bundle-sizes.mjs
# writes docs/architecture/baseline/tl-product-hardening-001/bundle-sizes.json
```
