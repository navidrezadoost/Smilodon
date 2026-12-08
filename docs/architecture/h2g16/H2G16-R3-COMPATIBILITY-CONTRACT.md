# H.2G.16 · SM-DH-GA-01-R3 §4 — Public compatibility contract (registry peers · Core 1.25.0 prerequisite · framework fixtures)

Status: **§4.1 PASS · §4.2 PREPARED (publication held) · §4.3 PASS (5 frameworks)**
Recorded: 2026-12-08. Directive: **SM-DH-GA-01-R3**, workstream **§4**.
Baseline `origin/main` = `5e61e3f`; branch `release/data-hub-1.0.0-settlement`.

This record establishes the **public compatibility contract** consumers can rely on when they
install the shipped Data Hub packages next to the `@smilodon/*` peers they **already have on npm**.
It is executed against the **actual published registry tarballs**, not the monorepo sources, so it
answers the real consumer question: *"will these three data-hub tarballs work with the Select
packages I have today?"*

| Sub-part | Question | Result |
| --- | --- | --- |
| **§4.1** | Do Modes A/B install, typecheck, and run against the exact published peers (Core 1.24.1, React 1.16.0, Vanilla 1.13.0)? | **PASS** — Modes A/B qualified; Mode C correctly *blocked* on published Core 1.24.1. |
| **§4.2** | What is needed to enable Mode C for consumers? | **PREPARED** — additive `@smilodon/core@1.25.0` plan; mechanical proof the packed Core ships a working `./sparse`. **Not published** (publication held / not authorized). |
| **§4.3** | Do real Selects in Vanilla, React, Vue, Svelte, Solid render Data Hub data? | **PASS** — 5 frameworks, 7 executable integration tests rendering the real built Select components. |

---

## §4.1 — Registry-tarball compatibility (Modes A/B)

Harness: `packages/data-hub/qualification/registry-compat.mjs` → `docs/architecture/h2g16/H2G16-R3-REGISTRY-COMPAT.json`.

### What it does
1. Downloads the **real registry tarballs** for the published peers and records integrity:
   | Peer | Version | SHA-256 (published dist) |
   | --- | --- | --- |
   | `@smilodon/core` | 1.24.1 | `bcb53ff4b69d75a6e5014c41802c8847b7496c4c6515ced13ae8681f731be2fd` |
   | `@smilodon/react` | 1.16.0 | `61cf01b91b8762f91362703fe98dca1f0294b76f0b7ef95e095e5f86939d2968` |
   | `@smilodon/vanilla` | 1.13.0 | `9d7746574f0b3caa744d217326ce90da567f85fd34afc91aa1affb5e8b24ca0f` |
2. `npm pack`s the three Data Hub packages from the workspace.
3. Installs the **published peers + packed data-hub tarballs** into a throwaway consumer (no
   monorepo sources visible) and asserts the resolved versions are exactly the published ones
   (Core 1.24.1, React 1.16.0, Vanilla 1.13.0, data-hub/-vanilla/-react 1.0.0).
4. Typechecks **Modes A/B** (Bundler resolution — the contract real Vite/Webpack/Next consumers use)
   and runs a Mode A runtime smoke; asserts **Mode C is blocked** (the `@smilodon/core/sparse` import
   does not resolve against published 1.24.1).

### Result
```
verdict: PASS — Modes A/B qualified against published peers; Mode C correctly blocked on published Core 1.24.1
modeA: true   modeBReact: true   modeBVanilla: true
modeCBlockedOnPublishedCore: true
```

Key structural facts this proves (and that the compatibility contract depends on):
- `@smilodon/data-hub` has **zero runtime dependencies and zero peer dependencies** — it is
  self-contained; the React/Vanilla adapters import only `@smilodon/data-hub` (React additionally
  imports `react` itself). `@smilodon/core` / `@smilodon/react` / `@smilodon/vanilla` are **host-app
  runtime peers** the adapters drive through the Select element, not module imports.
- Consequently **Modes A and B work today** against the published Select packages a consumer
  already has. No Core upgrade is required for Modes A/B.

### Mode C block — why it is expected, not a defect
Published `@smilodon/core@1.24.1` exports only `.`, `./native-types`, `./package.json`, and its
tarball contains **no `sparse` files** (verified from the downloaded dist). `DataHubSparseProvider`
implements the Core `ViewportDataSource` contract structurally, so it is *ready* for Mode C, but a
consumer cannot reach it until a Core release ships `./sparse`. That is the documented prerequisite
(see §4.2). This is called out in `DATA-HUB-CONSUMER-MODES.md` ("Minimum versions") and the README.

---

## §4.2 — `@smilodon/core@1.25.0` prerequisite (PREPARED, not published)

### Delta summary
The in-repo `packages/core` (built from `main`, where P04 landed) already ships `./sparse` (and
`./data-provider`); the published `1.24.1` does not. The delta is **purely additive**:

| Export | Published 1.24.1 | In-repo Core (main) |
| --- | --- | --- |
| `.` | ✅ | ✅ (unchanged) |
| `./native-types` | ✅ | ✅ |
| `./package.json` | ✅ | ✅ |
| `./data-provider` | ❌ | ✅ (additive) |
| `./sparse` | ❌ | ✅ (additive) |

Because `./sparse` and `./data-provider` are **new subpaths** with no change to the existing `.`
entry, this is a **SemVer-minor** release: `@smilodon/core@1.25.0`.

### Mechanical readiness (verified, this record)
- In-repo Core's `rollup.config.mjs` already emits `dist/sparse.js` + `dist/sparse.cjs` as a distinct
  input/output pair; `files: ["dist"]` means `npm pack` includes them.
- Packing the in-repo Core produces a tarball whose `exports` include `./sparse` and whose file list
  contains `dist/sparse.{js,cjs}` + `dist/types/src/sparse/*.d.ts`.
- A consumer installed against that packed tarball **typechecks and runs `@smilodon/core/sparse`**
  (Bundler resolution; runtime exposes 20 exports: `SparseViewportController`, `SparseNavigator`,
  `FixedHeightGeometry`, `FenwickGeometry`, `SparseHeightGeometry`, `SparseMeasuredGeometry`,
  `ScrollAnchorCoordinator`, `ResizeObserverMeasurementAdapter`, `clampRowRange`, `MAX_WINDOW_LIMIT`,
  `StaleSnapshotError`, `AccessDeniedError`, `ViewportAbortedError`, `InvalidRangeError`,
  `WindowLengthError`, `NavigationUnavailableError`, `isValidHeight`, `sanitizeMeasurements`,
  `assertWindowLength`, `throwIfAborted`).

### Release plan (execute only when publication is authorized)
1. **Bump** `packages/core/package.json` `version` from `1.24.1` → `1.25.0` (must not collide with the
   published `1.24.1`; the in-repo tree currently carries the old string).
2. Re-verify peers: React 1.16.0 peers `@smilodon/core ^1.24.0` and Vanilla 1.13.0 peers
   `^1.23.0`, so **1.25.0 satisfies both** with no peer bump needed.
3. Run the full Core suite + P04 sparse qualification (already accepted multi-engine under
   `V2-GATE-012` / `V2-P04 SELECT_INTEGRATION_ACCEPTED`).
4. Publish `@smilodon/core@1.25.0` (Core publication is currently **not authorized** — `V2-GATE-012`
   records "npm publication: Not authorized").
5. Then re-run `registry-compat.mjs` pinning `@smilodon/core@1.25.0`; the Mode C probe flips to
   **resolves = true** and the sparse provider can be qualified end-to-end for Mode C GA.

> **Status: PREPARED — not published.** No registry mutation is performed by this record. Mode C GA
> remains gated on that Core 1.25.0 release and a follow-up qualification (deep seek, bounded
> windows, selection identity, groups, disabled, search, revision replacement, disposal).

---

## §4.3 — Framework fixtures (5 frameworks, real Select, executable)

Harness: `tests/contracts/data-hub/` (`vitest.config.ts` + `*.integration.spec.ts`), run via
`npm run test:contracts:data-hub`. Each test builds a **real gated Data Hub** (IdbStore over
fake-indexeddb + ScopedHub), installs a 12/25-row snapshot, and renders the **real built Select
component** for that framework fed by that hub — not a synthetic array.

| Framework | File | Mode | Result |
| --- | --- | --- | --- |
| **Vanilla** | `vanilla.integration.spec.ts` | A (setItems) + **B** (`attachDataHubSelect`) | ✅ 2 tests |
| **React** | `react.integration.spec.ts` | A (items) + **B** (`useDataHubSelect` under **StrictMode**) | ✅ 2 tests |
| **Vue 3** | `vue.integration.spec.ts` | A (`:items`) | ✅ 1 test |
| **Svelte 5** | `svelte.integration.spec.ts` | A (`items`) | ✅ 1 test |
| **Solid** | `solid.integration.spec.ts` | A (`items`) | ✅ 1 test |

```
Test Files  5 passed (5)
     Tests  7 passed (7)
```

Notes / scope decisions (§4.3 rules honored):
- **No new framework npm packages are shipped.** Two dev-only toolchain plugins were added to the
  root `devDependencies` to *render* Vue/Solid in jsdom (`@vitejs/plugin-vue`, `vite-plugin-solid`);
  these are test/build tools, not published packages.
- **Vue / Svelte / Solid use Mode A.** They have no first-class data-hub adapter package — a
  deliberate scope decision (consumer `DATA-HUB-CONSUMER-MODES.md`), not a data-layer gap. They can
  also use Mode C by injecting `DataHubSparseProvider` once Core 1.25.0 ships `./sparse`.
- **React StrictMode** is retained in the React Mode B fixture (double-invoke converges on one page).
- **Angular** is out of scope (Mode A/C only, no adapter). **React Native** is out of scope
  (IndexedDB/web runtime target).
- Consumer-facing snippets live in `tests/contracts/data-hub/framework-examples.ts` (typechecked).

---

## 5. Artifacts index
- `packages/data-hub/qualification/registry-compat.mjs` — §4.1 harness.
- `docs/architecture/h2g16/H2G16-R3-REGISTRY-COMPAT.json` — §4.1 result (integrity, versions, verdict).
- `tests/contracts/data-hub/{vitest.config.ts,setup.ts,hub-fixture.ts,framework-examples.ts}` — §4.3 harness + examples.
- `tests/contracts/data-hub/{vanilla,react,vue,svelte,solid}.integration.spec.ts` — §4.3 tests.
- `package.json` — `test:contracts:data-hub` script; devDeps `@vitejs/plugin-vue`, `vite-plugin-solid`.
- This record.

## 6. Reproduce
```bash
# §4.1 (network: publish-dist download; NO_PROXY needed behind the host proxy)
NO_PROXY=registry.npmjs.org,localhost,127.0.0.1 HTTP_PROXY= HTTPS_PROXY= \
  node packages/data-hub/qualification/registry-compat.mjs

# §4.3 (real Selects in 5 frameworks)
npm run test:contracts:data-hub
```
