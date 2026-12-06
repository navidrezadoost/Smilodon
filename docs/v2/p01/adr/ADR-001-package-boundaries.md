# ADR-001 — Package & Dependency Boundaries for `@smilodon/data-hub`

**Status:** PROPOSED (P01) · **Program:** SMILODON-V2 · **Phase:** P01 Workstream 1
**Gate:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTANCE` · **Baseline:** Core 1.24.1 @ `9c43739`

## Context

Smilodon 2.0 introduces an **optional** persistence / lazy-search / sync layer,
`@smilodon/data-hub`. The overriding constraint (program charter) is:

- **Data Hub must be framework-free** (no React/Vue/Svelte/Solid/Angular imports).
- **Core consumers must not require Data Hub** — a project using only `@smilodon/core`
  (or only an adapter) must build, typecheck, and run exactly as at Core 1.24.1.
- **Adapters and Core must not take a mandatory build/runtime edge onto Data Hub.**
- No circular dependencies in the package graph.

### Observed baseline facts (evidence-backed, no production change)

| Fact | Evidence |
|---|---|
| `@smilodon/core` has **zero runtime `dependencies`**; only `devDependencies` | `packages/core/package.json` |
| Core is `"type": "module"` with dual build (ESM `dist/index.js`, CJS `dist/index.cjs`) | `packages/core/package.json#main/module/exports` |
| Core public subpaths today: `.` and `./native-types` and `./package.json` | `packages/core/package.json#exports` |
| Every adapter imports `@smilodon/core` (`angular, react, react-native, solid, svelte, vanilla, vue`) | `grep -rl @smilodon/core packages/*/src` |
| Adapters' only non-core runtime deps are their own frameworks | `packages/*/package.json` dep scan |
| Core already ships async data-loading types (`protocol: 'legacy'\|'acknowledged'`, `searchMode: local\|remote\|hybrid`) | `packages/core/src/data-loading/public-types.ts` |
| Core `utils/data-source.ts` uses `window.location.origin` and `window.setTimeout` (browser-only, not SSR-safe) | `packages/core/src/utils/data-source.ts` |
| `worker-manager.ts` uses `Blob` + `new Function` (CSP-unsafe; must NOT be copied by Data Hub) | P00 VIRTUALIZATION-BASELINE §7 |

## Decision

### D1 — Data Hub is a new, framework-free, no-framework-dependency package

`@smilodon/data-hub` is a new workspace package whose **runtime `dependencies`** may
contain only: standard Web platform APIs (IndexedDB, `fetch`, `Worker`, `AbortController`,
`structuredClone`) and *optionally* a pure-JS search engine (`minisearch` / `flexsearch`)
declared as a **peer/optional dependency** (see D6). It MUST NOT declare
`react`, `react-dom`, `vue`, `svelte`, `solid-js`, `@angular/*` or any `@smilodon/*`
runtime dependency, with the single permitted exception of an **optional peer** on
`@smilodon/core` used *only for type re-use*, never for runtime import (see D2).

### D2 — Dependency direction is strictly `adapter → core` and `app → (core, data-hub)`

```
                 ┌───────────────┐
                 │  @smilodon/    │   framework-free, 0 runtime deps
                 │  core          │◄──────────────────┐
                 └──────┬────────┘                    │  (optional, TYPE-ONLY peer)
                        │ adapter → core               │
   ┌────────┬────────┬──┴───┬─────────┬────────┬────────┐
   ▼        ▼        ▼      ▼         ▼        ▼        ▼
 react   svelte   vue   solid    vanilla  angular  react-native
   ▲        ▲        ▲      ▲         ▲        ▲        ▲
   └────────┴────────┴──────┴─────────┴────────┴────────┘
             │  app composes (OPTIONAL)               @smilodon/data-hub
             ▼                                        (framework-free browser lib)
   @smilodon/data-hub  ──(optional TYPE-only peer →)──┘
```

**Rules:**
- `core` MUST NOT import `@smilodon/data-hub` at runtime **or** in types.
- Each adapter MUST NOT import `@smilodon/data-hub` at runtime **or** in types.
- `@smilodon/data-hub` MUST NOT import any framework.
- `@smilodon/data-hub` MAY use `import type` from `@smilodon/core` **only** if that path is
  declared an **optional peer** and the type import is fully erased at build (verify no
  `@smilodon/core` in the emitted `data-hub` bundle). *Open question Q1 below.*
- The **application** (not the library) wires Core and Data Hub together, optionally.

### D3 — Core consumes Data Hub only through a structural, provider-supplied interface

Where Core needs a "data provider" (viewport rows, query results), it accepts a
**structural TypeScript interface** (`ViewportDataSource`, ADR-002) as config. Core never
imports the concrete `@smilodon/data-hub` class. This is the *dependency-inversion* seam:
the interface lives in Core (or in a `@smilodon/core` types subpath); the implementation
lives in Data Hub; the app injects it. Result: **Core has zero knowledge of Data Hub.**

### D4 — Engines are independently installable

A consumer may install **any** of:
- `@smilodon/core` alone (unchanged from 1.24.1),
- `@smilodon/core` + one adapter alone (unchanged),
- `@smilodon/core` + `@smilodon/data-hub` (optional enhancement),
- `@smilodon/data-hub` technically standalone (it is framework-free and usable as a
  generic browser data layer), though its primary role is Core's viewport backend.

`npm install @smilodon/core` MUST NOT pull in `@smilodon/data-hub`, and
`npm install @smilodon/data-hub` MUST NOT pull in any framework.

### D5 — No circular dependencies (enforced)

The build must fail if any dependency cycle exists. Enforced by an automated
**boundary test** (see §Verification) that parses each package's `dependencies` +
`peerDependencies` and top-level `import` statements, then asserts the DAG in D2.

### D6 — Optional search engine as peer/optional, never a hard runtime dep

If `minisearch`/`flexsearch` is used, it is declared under `peerDependencies` with
`peerDependenciesMeta: { optional: true }` and imported via dynamic `import()` behind a
capability check (ADR-005 SPI). Data Hub must function (degraded: exact/prefix only) with
the engine absent. No silent fallback that changes result semantics without notification
(WS5 DoD).

## Export proposal

### `@smilodon/core` (minimal additions — *types only*, no runtime, no behavior change)

Add an **optional** subpath export for provider/contract *types* so Data Hub and apps can be
typed against Core without a runtime edge:

```jsonc
// packages/core/package.json#exports  (PROPOSED, additive)
"./data-provider": {
  "types": "./dist/types/src/data-loading/data-provider.d.ts"
}
```

This subpath exports **only** `type` declarations (e.g. `ViewportDataSource`,
`ViewportRow`, `QuerySnapshot`, revision/identity types from ADR-002). It emits **no JS**
(`"import": null` omitted; types-only). Core remains runtime-unchanged; the `sideEffects`
and dual-build are unaffected. **This addition is deferred to a later authorized phase and
is NOT applied in P01** — P01 only validates the *concept* compiles against a spike copy.

### `@smilodon/data-hub` (new package skeleton — P01 candidate only)

```jsonc
{
  "name": "@smilodon/data-hub",
  "version": "0.0.0-experimental",          // never published in P01
  "type": "module",
  "sideEffects": false,
  "exports": {
    ".":            { "types": "./dist/types/index.d.ts", "import": "./dist/index.js" },
    "./search":     { "types": "./dist/types/search.d.ts", "import": "./dist/search.js" },
    "./storage":    { "types": "./dist/types/storage.d.ts", "import": "./dist/storage.js" },
    "./package.json": "./package.json"
  },
  "dependencies": {},                        // framework-free; engines are peers
  "peerDependencies": {
    "@smilodon/core": ">=1.24.0",            // TYPE-ONLY, optional
    "minisearch": ">=6",                     // optional engine
    "flexsearch": ">=0.7"                    // optional engine (alternative)
  },
  "peerDependenciesMeta": {
    "@smilodon/core": { "optional": true },
    "minisearch":     { "optional": true },
    "flexsearch":     { "optional": true }
  }
}
```

## Verification — boundary tests (P01 design; automatable)

A Vitest boundary suite (`tests/boundary/package-boundaries.spec.ts`, prototype in P01
spike dir, not wired into the committed CI in P01) that:

1. **Parses the dependency DAG** from every `packages/*/package.json` and asserts every
   edge is one of `{adapter → core}`, `{"*" → "@smilodon/data-hub" (optional peer/top-level)}`
   with **no** `core → data-hub` and **no** `data-hub → framework`.
2. **Static import scan:** greps `packages/core/src` and `packages/*/src` for
   `@smilodon/data-hub` and fails if found (runtime or type). Greps
   `packages/data-hub/src` for framework package names and fails if found.
3. **Cycle check:** topologically sorts the graph; fails on any cycle.
4. **Type-erasure check (bundle):** after building the data-hub spike, asserts the emitted
   JS/`.d.ts` contains **no** `@smilodon/core` runtime import (types erased).
5. **Independent-install check (packed):** `npm pack` Core alone → install into a scratch
   dir with **no network** → `tsc --noEmit` a minimal consumer → succeeds without Data Hub
   present. Mirrors existing `test:types:react-solid`.

## Failure cases (must be explicitly handled, with tests)

| # | Failure | Required behavior |
|---|---|---|
| F1 | Someone adds `import '@smilodon/data-hub'` inside Core | boundary test **fails CI**; design forbids it (D2) |
| F2 | Someone adds a framework import inside Data Hub | boundary test **fails CI** (D1) |
| F3 | Data Hub imports Core types without declaring optional peer | `npm pack` + install fails typecheck in a Core-free consumer; boundary test F5 catches |
| F4 | A dependency cycle is introduced (e.g. Data Hub → Core runtime) | cycle check fails (D5) |
| F5 | Core-free consumer accidentally gets Data Hub pulled in | packed-install test (V5) fails if `@smilodon/data-hub` appears in the tree |
| F6 | Search engine absent at runtime | Data Hub degrades per capability declaration; emits a diagnostic; no silent semantic change (WS5) |
| F7 | SSR / Node import of Core (`window` absent) | Core must remain importable in Node without touching `window` at module-eval time; existing `data-source.ts` browser assumptions are documented as a pre-existing constraint, and Data Hub must guard `typeof indexedDB`/`typeof window` before use (WS5) |

## Open questions for P01 review

- **Q1:** Is the optional *type-only* peer on `@smilodon/core` (for sharing identity/
  revision types) acceptable, or must Data Hub declare its **own** copy of these types to
  achieve a literal zero-`@smilodon/*` dependency? Trade-off: duplication vs. a
  (type-only, erased) coupling. *Recommendation:* duplicate the minimal type surface into
  Data Hub to keep the dependency story trivially clean — decide at gate.
- **Q2:** Should the Core-side provider types live in Core (`./data-provider` subpath) or
  in a tiny separate `@smilodon/core-contracts` package? *Recommendation:* keep in Core to
  avoid a new package; validate with a spike that types-only subpath emits no JS.

## Consequences

- **Positive:** Data Hub is truly optional and framework-free; Core's published contract is
  untouched in P01; the dependency graph stays a DAG; consumers choose weight.
- **Negative:** Core-side provider interface (ADR-002) must be authored in Core's type
  surface in a later authorized phase (small, types-only).
- **Neutral:** Non-uniform adapter version axis (P00) is unaffected; Data Hub starts at
  `0.0.0-experimental` and is **never published** until a later gate.

## Rejected alternatives

| Alternative | Why rejected |
|---|---|
| Put Data Hub inside `@smilodon/core` | Violates "Core consumers must not require Data Hub"; bloats Core bundle; breaks framework-free/optional principle |
| Make each adapter depend on Data Hub | Violates "adapters must not take a build edge"; forces weight on all adapter users |
| Data Hub imports Core runtime helpers (Fenwick, etc.) | Creates `data-hub → core` runtime edge; risks cycles; Core becomes non-removable |
| Data Hub ships its own framework-bound wrappers | Violates framework-free rule; wrappers belong to each adapter package (later phase), not Data Hub |
| Hard-depend on `minisearch` | Increases install weight for users who only need persistence; violates optional-engine principle (WS5) |

## P01 status

**Design complete. No production change made.** Candidate `package.json` skeletons and the
boundary-test prototype live under `docs/v2/p01/spikes/ws1-boundaries/` for gate review.
