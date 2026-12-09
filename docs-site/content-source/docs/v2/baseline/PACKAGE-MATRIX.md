# P00 — Package & Registry Matrix

**Baseline SHA:** `9c437394886f6b9b6a8eb38b80aadc5c2ad23d0b` · **Captured:** 2026-12-06

Legend for **Registry**: `PUBLISHED ✓` = `npm view <pkg> version` returns the same
version as the local manifest, so the local source version is *available* on the
registry. It does **not** prove byte-identity between local `dist` and the published
tarball (see caveat). All eight packages resolved successfully against
`https://registry.npmjs.org/`.

## Workspace packages

| Package | Local ver | Registry `latest` | Published | Peer deps | Entry (`main`/`module`) | `exports` |
|---|---|---|---|---|---|---|
| `@smilodon/core` | 1.24.1 | 1.24.1 | PUBLISHED ✓ | *(none)* | `./dist/index.cjs` / `./dist/index.js` | `.`, `./native-types`, `./package.json` |
| `@smilodon/react` | 1.16.0 | 1.16.0 | PUBLISHED ✓ | core `^1.24.0`, react `>=16.8`, react-dom `>=16.8` | `./dist/index.cjs` / `./dist/index.js` | `.` |
| `@smilodon/vue` | 1.13.0 | 1.13.0 | PUBLISHED ✓ | core `^1.23.0`, vue `^3.0.0` | `./dist/index.cjs` / `./dist/index.js` | `.` |
| `@smilodon/solid` | 1.13.0 | 1.13.0 | PUBLISHED ✓ | core `^1.23.0`, solid-js `^1.9.0` | `./dist/index.cjs` / `./dist/index.js` | `.` |
| `@smilodon/svelte` | **2.3.0** | 2.3.0 | PUBLISHED ✓ | core `^1.23.0`, svelte `^5.0.0` | `./dist/index.cjs` / `./dist/index.mjs` | `.` |
| `@smilodon/vanilla` | 1.13.0 | 1.13.0 | PUBLISHED ✓ | core `^1.23.0` | `./dist/index.cjs` / `./dist/index.mjs` | `.` |
| `@smilodon/angular` | 1.13.0 | 1.13.0 | PUBLISHED ✓ | `@angular/core` `>=21<22`, `@angular/forms` `>=21<22`, core `^1.13.0` | ESM `./dist/fesm2022/smilodon-angular.mjs` | `.`, `./package.json` |
| `@smilodon/react-native` | 1.10.0 | 1.10.0 | PUBLISHED ✓ | core `^1.10.0`, react `>=18.2`, react-native `>=0.74`, react-native-webview `>=13.12` | `./dist/index.js` (CJS+module) | `.` |

Root `@smilodon/monorepo` is `private: true`, version `1.24.1`, **not** published.

## Registry `dist.integrity` (tarball hashes at `latest`)

| Package | `dist.integrity` (sha512) |
|---|---|
| `@smilodon/core` | `I0PPK3KRKJdiyuWQK9L4crjnZrLp5ivYwsNpFgUg8H0AYXecHZzheHI6ENCWZ/6UyZbRccqqm7DqVGFWUesJlg==` |
| `@smilodon/react` | `gp7leUpi+hwN+QZi6JHuF7GeNYXzoWDpXytl6Z/zSdSgfoyRoqHYE4ge6vBJ6rK4yGGy+23T0IT9KUQvxwSqpw==` |
| `@smilodon/vue` | `RFnsZyJY1Hbg/IJeQ2EAoSxs7Fdixm/yPqROjRz3BPDxEbQa+CMQOMMMIiEu27mQ8oszaySDwCRVUK7ZNJDiyg==` |
| `@smilodon/svelte` | `FyV4qr7uLbGMjKxmF1X1EOl4O4JobZZVoWJ8ZsJUX7/pYLGiSWj5HDwFq6xmfzvDelF1/+aZFJAwfkB1Mv0K2A==` |
| `@smilodon/solid` | `0HtsXGBIuBJFQw4wm8Ryf8GosytexwK/kK11aYxqddnrYHtV3ou9szIbzGGFuNQrdeJheo/nC83Zv1BfBmfYPg==` |
| `@smilodon/vanilla` | `3PBUCu0jWbJQUS/hjNjHF1DA6IcaVmds1FPX12ei2+0kf0tVOWHvsAlRle8YmUt8oUkHgT1jDX+O9YXG2B7bWg==` |
| `@smilodon/angular` | `umsobtsnZY35eOWYkawutYXAkxNM+8Wuv4qk+5NwMF6/V0j3m/B7xcR6VuYkqjGU8iFT+Op9YMYu+H/c7insFA==` |
| `@smilodon/react-native` | `hX862b8e2kDmS6AiPVL6IkXEaz+7IC9eHV60cxp3boOs3gcummnwKZ2zdCe1NVzBuGh80oQ61mOzn+/B86sm7g==` |

`dist-tags` for all eight: `latest` = local version; `debug` = `1.9.1-debug.0` (legacy).

Locally packed `@smilodon/solid@1.13.0` produced integrity
`sha512-0HtsXGBIuBJFQw4wm8Ryf8GosytexwK/kK11aYxqddnrYHtV3ou9szIbzGGFuNQrdeJheo/nC83Zv1BfBmfYPg==`
(matches registry `dist.integrity`). `@smilodon/react-native@1.10.0` packed and installed
cleanly. React-Native `dist.integrity` also matches.

## Versioning observations (informational, no change in P00)

- **Svelte is `2.3.0`, i.e. already major ≥ 2.** The charter (§2.3) explicitly warns:
  "platform milestone 2.0 is **not** a request to reset its version number." P10 must
  keep Svelte on its own `2.x` line.
- Version axis is split: core `1.24.x`, react `1.16.x`, most adapters `1.13.x`,
  react-native `1.10.x`, svelte `2.3.x`. **There is no uniform SemVer** across the
  workspace — a per-package release matrix is required (ADR-012).
- Peer ranges are **not uniform**: `@smilodon/react` peers core `^1.24.0`,
  `@smilodon/angular` and `@smilodon/react-native` peer older core (`^1.13.0` /
  `^1.10.0`), while vue/solid/svelte/vanilla peer `^1.23.0`. Data Hub must not assume a
  single core peer range.

## Package → Data Hub relevance (v2 planning)

| Package | v2 role | Data Hub dependency direction |
|---|---|---|
| `@smilodon/core` | Opt-in `ViewportDataSource` seam (C01, C10) | **must NOT runtime-import** `@smilodon/data-hub` (INV-01/11) |
| `@smilodon/data-hub` | storage/sync/query engine (new) | framework-free |
| `@smilodon/data-hub-minisearch` / `-flexsearch` | optional engines | `@smilodon/data-hub` SPI + engine |
| `@smilodon/data-hub-react` etc. | bindings | `@smilodon/data-hub` + public adapter |
| `@smilodon/react-native` | deferred (ADR-012 / OD-12) | excluded initially |
