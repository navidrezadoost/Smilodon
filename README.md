<div align="center">
  <picture>
    <img src="./.github/smilodon-banner.svg" alt="Smilodon — one select runtime, many ecosystems" width="100%" />
  </picture>
  <h1>Smilodon</h1>
  <p><strong>A framework-independent select engine, typed application adapters, and opt-in data infrastructure.</strong></p>
  <p>Build consistent selection experiences across applications, from a small local list to a revision-pinned sparse viewport.</p>
  <p>
    <a href="https://www.npmjs.com/package/@smilodon/core"><img alt="Core npm version" src="https://img.shields.io/npm/v/@smilodon/core?label=Core&color=168b75" /></a>
    <a href="https://www.npmjs.com/package/@smilodon/react"><img alt="React npm version" src="https://img.shields.io/npm/v/@smilodon/react?label=React" /></a>
    <a href="https://www.npmjs.com/package/@smilodon/data-hub"><img alt="Data Hub npm version" src="https://img.shields.io/npm/v/@smilodon/data-hub?label=Data%20Hub&color=168b75" /></a>
    <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue" /></a>
    <a href="https://github.com/navidrezadoost/Smilodon/issues"><img alt="GitHub issues" src="https://img.shields.io/github/issues/navidrezadoost/Smilodon" /></a>
  </p>
  <p><a href="https://navidrezadoost.github.io/Smilodon/"><strong>Documentation &amp; live examples</strong></a> · <a href="#03-installation-and-first-select">Quick start</a> · <a href="#06-framework-adapters">Frameworks</a> · <a href="#10-data-hub">Data Hub</a> · <a href="#19-support-and-contributing">Support</a></p>
</div>

> **Documentation baseline:** supplied source snapshot and repository release records through the coordinated 1.25.4 release train dated 2026-12-16 (Core `1.25.4`; adapters and Data Hub aligned). Core source is 1.25.4. Dynamic badges display registry data independently of this document. The source version is not a claim that a version is published; the documented qualification of a historical artifact is not a new certification of this snapshot.

## Contents

- [01 Concept and design philosophy](#01-concept-and-design-philosophy)
- [02 Ecosystem and release status](#02-ecosystem-and-release-status)
- [03 Installation and first select](#03-installation-and-first-select)
- [04 Architecture and runtime internals](#04-architecture-and-runtime-internals)
- [05 Core capabilities and implementation recipes](#05-core-capabilities-and-implementation-recipes)
- [06 Framework adapters](#06-framework-adapters)
- [07 Asynchronous data loading and presentation consistency](#07-asynchronous-data-loading-and-presentation-consistency)
- [08 Styling and design-system engineering](#08-styling-and-design-system-engineering)
- [09 Algorithms and performance engineering](#09-algorithms-and-performance-engineering)
- [10 Data Hub](#10-data-hub)
- [11 Sparse viewport architecture and reference](#11-sparse-viewport-architecture-and-reference)
- [12 Public API and TypeScript contracts](#12-public-api-and-typescript-contracts)
- [13 Diagnostics, errors and operational control](#13-diagnostics-errors-and-operational-control)
- [14 Accessibility and internationalization](#14-accessibility-and-internationalization)
- [15 Security and privacy architecture](#15-security-and-privacy-architecture)
- [16 Testing, release evidence and support matrix](#16-testing-release-evidence-and-support-matrix)
- [17 Production integration playbook](#17-production-integration-playbook)
- [18 Repository and documentation atlas](#18-repository-and-documentation-atlas)
- [19 Support and contributing](#19-support-and-contributing)
- [20 License and acknowledgments](#20-license-and-acknowledgments)

### Start here by objective

| If you are… | Start with |
| --- | --- |
| Evaluating Smilodon | [Concept](#01-concept-and-design-philosophy) · [Package map](#02-ecosystem-and-release-status) · [Performance](#09-algorithms-and-performance-engineering) |
| Building an application | [Installation](#03-installation-and-first-select) · [Framework adapters](#06-framework-adapters) · [Core recipes](#05-core-capabilities-and-implementation-recipes) |
| Designing a component library | [Architecture](#04-architecture-and-runtime-internals) · [Styling](#08-styling-and-design-system-engineering) · [Accessibility](#14-accessibility-and-internationalization) |
| Managing asynchronous records | [Acknowledged loading](#07-asynchronous-data-loading-and-presentation-consistency) · [Data Hub](#10-data-hub) |
| Building a logical windowed list | [Algorithms](#09-algorithms-and-performance-engineering) · [Sparse viewport](#11-sparse-viewport-architecture-and-reference) |
| Looking up an exact contract | [TypeScript contracts](#12-public-api-and-typescript-contracts) · [Diagnostics](#13-diagnostics-errors-and-operational-control) |
| Preparing a release | [Security](#15-security-and-privacy-architecture) · [Testing](#16-testing-release-evidence-and-support-matrix) · [Production playbook](#17-production-integration-playbook) |

---

## 01 Concept and design philosophy

Smilodon separates the selection problem from the framework that hosts it. A dropdown is not simply a list of labels: it coordinates stable identities, keyboard and pointer input, selection constraints, presentation order, popup geometry, asynchronous requests, selected-value reconciliation, and accessible state. The repository concentrates these concerns in a shared browser runtime rather than implementing a separate engine for every UI framework.

The optional Data Hub is a different layer. It is responsible for a gated, revision-aware local dataset and host-injected transport. It is not a replacement for the selection engine and does not change Core just by being installed. The independent sparse subpath provides a third architectural surface for apps that need to materialize only a logical window.

### Why these boundaries matter

| Problem | Smilodon boundary | Application responsibility |
| --- | --- | --- |
| Consistent interaction across frameworks | Core selection, popup, event and rendering behavior | Integrate the correct adapter and test the actual host |
| Stable value identity during UI changes | Value registry, selection rules, presentation projection | Define durable IDs and consistent value types |
| Brand-specific design | CSS tokens, parts, style objects and renderer hooks | Design tokens, contrast, layout and custom content |
| Remote results arriving out of order | Acknowledged request/generation coordination in Core and React | Network, abort, auth, retries and completion |
| Large reusable datasets | Data Hub persistence, gate, revision and synchronization APIs | Backend authorization, storage policy, transport and lifecycle |
| Deep navigation without a complete DOM list | Independent sparse controller and data provider | Window renderer, geometry, focus and accessibility integration |
| Production confidence | Diagnostics, package contracts and recorded evidence | Consumer-specific testing and operational monitoring |

### Design principles

1. **Identity precedes presentation.** A stable option value is not its visible label or row index. Reordering, localization and filtering must not silently change the meaning of a selection.
2. **State and effects are distinct.** Core's engine describes transitions and effects; the web bridge realizes them against the browser. Framework adapters synchronize their own lifecycle and values with that runtime.
3. **Transport is owned by the host.** The default select is not an HTTP client. Even with Data Hub, authentication and endpoint behavior remain application-owned.
4. **Scale must be explicit.** Incremental DOM creation, paging, IndexedDB persistence and logical viewport virtualization solve different problems. Choose them independently.
5. **Compatibility is evidence, not a slogan.** A declared prop, a passing contract test and full platform qualification are separate levels of assurance.
6. **Progressive adoption.** Start with `@smilodon/core` or one adapter, add advanced config when necessary, and adopt Data Hub only if the data lifecycle warrants it.

### What you can build

| Application | Typical design | Further reading |
| --- | --- | --- |
| Admin form | Controlled selection, required state, error messages, grouped lookup | [Framework integration](docs/FRAMEWORK-INTEGRATION.md) |
| Analytics dashboard | Multi-select chips, local search, selected-first grouping | [Selected options projection](docs/architecture/SELECTED-OPTIONS-PROJECTION.md) |
| Product catalog | Remote search, cursor pagination, busy/empty/error states | [Acknowledged pagination](docs/ACKNOWLEDGED-PAGINATION.md) |
| Multilingual CRM | Stable identifiers, locale-specific labels, RTL, label refresh | [Styling](docs/STYLING.md) |
| Offline-tolerant lookup | Data Hub scope, revisions, host-defined cache policy | [Data Hub](packages/data-hub/README.md) |
| Huge data navigator | Logical row geometry, sparse windows, stable anchors | [Sparse consumer modes](docs/architecture/DATA-HUB-CONSUMER-MODES.md) |
| Cross-framework design system | Shared CSS variables, adapter-specific rendering | [CSS compatibility](docs/CSS-FRAMEWORK-COMPATIBILITY.md) |
| Mobile app | WebView-native bridge or React Native Web browser path | [React Native](packages/react-native/README.md) |

### What Smilodon does not promise

It is not a backend, a database server, an authentication system, an automatic WCAG certification, an OS-native picker, or a framework-independent SSR implementation of the interactive select. It does not imply fixed frame rates or memory budgets at arbitrary dataset sizes. The default select's `virtualized` adapter prop does not activate the new sparse runtime. A browser IndexedDB gate is a software access boundary, not a substitute for server authorization or protection against malicious same-origin code.

## 02 Ecosystem and release status

### Package map

The supplied workspace contains **11 packages**: one Core, seven UI adapters/helpers (including Angular and React Native), the independent Data Hub, and two Data Hub bindings. Choose only the packages needed by your application. Versions are intentionally independent.


| Package / manual | Source version | Role | Publication evidence |
| --- | ---: | --- | --- |
| [`@smilodon/core`](packages/core/README.md) | `1.25.4` | Shared browser runtime + optional sparse subpath | 1.25.4 published (coordinated 1.25.4 train); 1.25.3 published; 1.25.1 published in closure report |
| [`@smilodon/react`](packages/react/README.md) | `1.16.1` | React component and imperative handle | 1.16.1 published (coordinated 1.25.4 train); 1.16.0 published in web 1.24 release |
| [`@smilodon/vue`](packages/vue/README.md) | `1.13.1` | Vue 3 component and v-model binding | 1.13.1 published (coordinated 1.25.4 train); 1.13.0 published in web 1.23 release |
| [`@smilodon/svelte`](packages/svelte/README.md) | `2.3.1` | Svelte 5 component and snippets | 2.3.1 published (coordinated 1.25.4 train); 2.3.0 published in web 1.23 release; Svelte 5 only |
| [`@smilodon/solid`](packages/solid/README.md) | `1.13.1` | Solid signal/JSX adapter | 1.13.1 published (coordinated 1.25.4 train); 1.13.0 published in web 1.23 release |
| [`@smilodon/angular`](packages/angular/README.md) | `1.13.1` | Angular 21 standalone component and forms bridge | 1.13.1 published (coordinated 1.25.4 train); 1.13.0 publication-ready with limitations; supplied preflight did not publish |
| [`@smilodon/vanilla`](packages/vanilla/README.md) | `1.13.1` | Direct-DOM helper API | 1.13.1 published (coordinated 1.25.4 train); 1.13.0 published in web 1.23 release |
| [`@smilodon/react-native`](packages/react-native/README.md) | `1.10.1` | WebView/native bridge and separate browser path | 1.10.1 published (coordinated 1.25.4 train); 1.10.0 recorded; native device qualification incomplete |
| [`@smilodon/data-hub`](packages/data-hub/README.md) | `1.0.1` | Gated IndexedDB, search, transport, sync and sparse data provider | 1.0.1 published (coordinated 1.25.4 train); 1.0.0 GA publication recorded |
| [`@smilodon/data-hub-react`](packages/data-hub-react/README.md) | `1.0.1` | React legacy paged hook | 1.0.1 published (coordinated 1.25.4 train); 1.0.0 GA publication recorded |
| [`@smilodon/data-hub-vanilla`](packages/data-hub-vanilla/README.md) | `1.0.1` | Vanilla legacy paged binding | 1.0.1 published (coordinated 1.25.4 train); 1.0.0 GA publication recorded |


### Release chronology and how to read it

| Evidence | Change / scope |
| --- | --- |
| [Core 1.12.0](docs/releases/CORE-1.12.0-RELEASE.md) | Dropdown exit animation workstream |
| [Web 1.17.0](docs/releases/WEB-1.17.0-RELEASE.md) | Horizontal chip auto-scroll, web package records |
| [React 1.12.1](docs/releases/REACT-1.12.1-RELEASE.md) | Equivalent-prop synchronization correction (#107) |
| [Web 1.19.0](docs/releases/WEB-1.19.0-RELEASE.md) | Acknowledged loading Core/React and minimum remote search length |
| [Web 1.20.0](docs/releases/WEB-1.20.0-RELEASE.md) | Selected-first projection and scroll-to-selected |
| [Web 1.23.0](docs/releases/WEB-1.23.0-RELEASE.md) | Disabled option policies, styling and web adapter versions |
| [Core 1.23.3](docs/releases/CORE-1.23.3-RELEASE.md) | RTL chip clipping and searchable Space focus work |
| [Web 1.24.0](docs/releases/WEB-1.24.0-RELEASE.md) | Item presentation refresh, atomic replacement, pointer focus race fixes; React 1.16.0 |
| [Core 1.25.0](docs/releases/CORE-1.25.0-GITHUB-RELEASE.md) | Additive sparse/data-provider/native-types subpaths |
| [Data Hub 1.0.0 GA](docs/releases/DATA-HUB-1.0.0-GA-RELEASE.md) | Published GA artifacts; consult final publication status, not superseded prepublication text |
| [Core 1.25.1 closure](docs/releases/CORE-1.25.1-CLOSURE-REPORT.md) | Trim whitespace consistently for option-render filtering; release artifact identity |
| [Coordinated 1.25.4 train](docs/releases/COORDINATED-1.25.4-RELEASE.md) | SM-202 B3 redundant ARIA DOM-write elimination (Core 1.25.4); coordinated adapter/Data Hub version alignment; release artifact identity |
| [Core source API](docs/API-REFERENCE.md) | Source 1.25.4: acknowledged clear-search semantics and load-more label controls; the 1.25.4 train record is the publication record |
| [Angular packed preflight](docs/architecture/baseline/w1-p2/Angular-Wave2-S5P2-PUBLICATION-PREFLIGHT.md) | Conditional go for Angular 1.13.0; publish decision distinct |

The original root README described Angular as unsupported and sparse windowing as unavailable publicly. Those statements need qualification: an Angular adapter exists in the source with a documented publication-readiness process, and `@smilodon/core/sparse` is a released independent entry point. The legacy `EnhancedSelect` viewport path is still not the new sparse path.

### Peer dependencies and package exports

The following inventory is generated from the supplied package manifests. It describes the actual package contracts, not an assertion that all version combinations have been run in browsers.


#### `@smilodon/core` manifest

- **Source:** `1.25.4`
- **Engines:** `node: >=18`, `npm: >=9`
- **Peers:** None declared
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "types": "./dist/types/src/index.d.ts",
    "import": "./dist/index.js",
    "require": "./dist/index.cjs"
  },
  "./native-types": {
    "types": "./dist/types/src/native-types.d.ts"
  },
  "./data-provider": {
    "types": "./dist/types/src/data-provider.d.ts"
  },
  "./sparse": {
    "types": "./dist/types/src/sparse/index.d.ts",
    "import": "./dist/sparse.js",
    "require": "./dist/sparse.cjs"
  },
  "./package.json": "./package.json"
}
```

[Manifest](packages/core/package.json) · [Consumer guide](packages/core/README.md)


#### `@smilodon/react` manifest

- **Source:** `1.16.1`
- **Engines:** 
- **Peers:** `@smilodon/core: ^1.24.0`, `react: >=16.8.0`, `react-dom: >=16.8.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "import": "./dist/index.js",
    "require": "./dist/index.cjs",
    "types": "./dist/types/index.d.ts",
    "default": "./dist/index.js"
  }
}
```

[Manifest](packages/react/package.json) · [Consumer guide](packages/react/README.md)


#### `@smilodon/vue` manifest

- **Source:** `1.13.1`
- **Engines:** `node: >=18`, `npm: >=9`
- **Peers:** `@smilodon/core: ^1.23.0`, `vue: ^3.0.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "import": "./dist/index.js",
    "require": "./dist/index.cjs",
    "types": "./dist/types/index.d.ts"
  }
}
```

[Manifest](packages/vue/package.json) · [Consumer guide](packages/vue/README.md)


#### `@smilodon/svelte` manifest

- **Source:** `2.3.1`
- **Engines:** `node: >=18`, `npm: >=9`
- **Peers:** `@smilodon/core: ^1.23.0`, `svelte: ^5.0.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "svelte": "./dist/index.mjs",
    "types": "./dist/types/index.d.ts",
    "import": "./dist/index.mjs",
    "require": "./dist/index.cjs"
  }
}
```

[Manifest](packages/svelte/package.json) · [Consumer guide](packages/svelte/README.md)


#### `@smilodon/solid` manifest

- **Source:** `1.13.1`
- **Engines:** 
- **Peers:** `@smilodon/core: ^1.23.0`, `solid-js: ^1.9.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "import": "./dist/index.js",
    "require": "./dist/index.cjs",
    "types": "./dist/types/index.d.ts"
  }
}
```

[Manifest](packages/solid/package.json) · [Consumer guide](packages/solid/README.md)


#### `@smilodon/angular` manifest

- **Source:** `1.13.1`
- **Engines:** `node: ^20.19.0 || ^22.12.0 || ^24.0.0`, `npm: >=9`
- **Peers:** `@angular/core: >=21.0.0 <22.0.0`, `@angular/forms: >=21.0.0 <22.0.0`, `@smilodon/core: ^1.13.0`
- **Runtime dependencies:** `tslib: ^2.3.0`

```json
{
  ".": {
    "types": "./dist/types/smilodon-angular.d.ts",
    "import": "./dist/fesm2022/smilodon-angular.mjs",
    "default": "./dist/fesm2022/smilodon-angular.mjs"
  },
  "./package.json": {
    "default": "./package.json"
  }
}
```

[Manifest](packages/angular/package.json) · [Consumer guide](packages/angular/README.md)


#### `@smilodon/vanilla` manifest

- **Source:** `1.13.1`
- **Engines:** `node: >=18`, `npm: >=9`
- **Peers:** `@smilodon/core: ^1.23.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "types": "./dist/types/index.d.ts",
    "import": "./dist/index.mjs",
    "require": "./dist/index.cjs"
  }
}
```

[Manifest](packages/vanilla/package.json) · [Consumer guide](packages/vanilla/README.md)


#### `@smilodon/react-native` manifest

- **Source:** `1.10.1`
- **Engines:** 
- **Peers:** `@smilodon/core: ^1.10.0`, `react: >=18.2.0`, `react-native: >=0.74.0`, `react-native-webview: >=13.12.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "react-native": "./dist/index.native.js",
    "import": "./dist/index.js",
    "types": "./dist/index.d.ts",
    "default": "./dist/index.js"
  }
}
```

[Manifest](packages/react-native/package.json) · [Consumer guide](packages/react-native/README.md)


#### `@smilodon/data-hub` manifest

- **Source:** `1.0.1`
- **Engines:** `node: >=18`
- **Peers:** None declared
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "types": "./dist/types/index.d.ts",
    "import": "./dist/index.mjs",
    "require": "./dist/index.cjs"
  },
  "./worker": {
    "import": "./dist/worker.mjs",
    "default": "./dist/worker.mjs"
  },
  "./package.json": "./package.json"
}
```

[Manifest](packages/data-hub/package.json) · [Consumer guide](packages/data-hub/README.md)


#### `@smilodon/data-hub-react` manifest

- **Source:** `1.0.1`
- **Engines:** `node: >=18`
- **Peers:** `@smilodon/data-hub: ^1.0.0`, `@smilodon/react: ^1.16.0`, `react: >=16.8.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "types": "./dist/types/index.d.ts",
    "import": "./dist/index.mjs",
    "require": "./dist/index.cjs"
  }
}
```

[Manifest](packages/data-hub-react/package.json) · [Consumer guide](packages/data-hub-react/README.md)


#### `@smilodon/data-hub-vanilla` manifest

- **Source:** `1.0.1`
- **Engines:** `node: >=18`
- **Peers:** `@smilodon/data-hub: ^1.0.0`, `@smilodon/vanilla: ^1.13.0`
- **Runtime dependencies:** None declared

```json
{
  ".": {
    "types": "./dist/types/index.d.ts",
    "import": "./dist/index.mjs",
    "require": "./dist/index.cjs"
  }
}
```

[Manifest](packages/data-hub-vanilla/package.json) · [Consumer guide](packages/data-hub-vanilla/README.md)


### Special compatibility notes

- React's declared peer range allows React 16.8, but the supplied adapter imports `react-dom/client`. Prefer React 18+ with matching React DOM for the actual runtime; older peer claims need separate validation.
- Angular is ESM-only; use Angular 21, the manifest's Node range, and a packed artifact until publication is verified. AOT and hydration evidence are scoped to the qualified fixture.
- Svelte 2.3.1 targets Svelte 5; runtime props and shipped TypeScript declarations are not identical for every advanced setting.
- React Native web and native entry points are different. Do not import browser-only APIs into a native bundle. Native Android/iOS device qualification remains incomplete.
- Core's `/native-types` and `/data-provider` exports are type-only. Do not treat them as runtime imports.
- Data Hub uses browser IndexedDB; Node tooling tests use a substitute and are not an equivalent production storage environment.

## 03 Installation and first select

Install in an existing framework project whose peers are already satisfied. The examples below use package names rather than pinning an unpublished candidate. For reproducible deployments pin the qualified versions, retain the lockfile, and test the resolved package graph.

```sh
# Pick ONE UI path (plus the required peers for that path)
npm install @smilodon/core
npm install @smilodon/react @smilodon/core
npm install @smilodon/vue @smilodon/core
npm install @smilodon/svelte @smilodon/core
npm install @smilodon/solid @smilodon/core solid-js
npm install @smilodon/vanilla @smilodon/core
npm install @smilodon/react-native react-native-webview

# Optional independent data layer
npm install @smilodon/data-hub
# Optional bindings; only if using the corresponding adapter
npm install @smilodon/data-hub-react
npm install @smilodon/data-hub-vanilla
```

For Angular, install `@smilodon/angular` with the Angular 21 peers, or obtain the approved `smilodon-angular-1.13.1.tgz` from your build/release process and install it locally. The 1.13.1 patch is published to npm in the coordinated 1.25.4 train; the earlier 1.13.0 preflight candidate was not published. AOT and hydration evidence are scoped to the qualified fixture.

```sh
# Example: local artifact from your build/release process
npm install ./smilodon-angular-1.13.1.tgz @smilodon/core
```

### Your first browser select

```html
<enhanced-select id="fruit" aria-label="Fruit"></enhanced-select>
<script type="module" src="/src/main.ts"></script>
```

```ts
import '@smilodon/core';
import type { EnhancedSelect } from '@smilodon/core';

await customElements.whenDefined('enhanced-select');
const select = document.querySelector<EnhancedSelect>('#fruit');
if (!select) throw new Error('Missing fruit field');
select.updateConfig({ searchable: true, placeholder: 'Choose a fruit' });
select.setItems([
  { value: 'apple', label: 'Apple' },
  { value: 'pear', label: 'Pear' },
  { value: 'plum', label: 'Plum', disabled: true },
]);
select.addEventListener('change', event => {
  console.log((event as CustomEvent).detail.selectedValues);
});
await select.setSelectedValues(['pear']);
```

Expected behavior: Pear starts selected; filtering changes presentation without changing identity; Plum is blocked under the default disabled policy. Inspect `getSelectedValues()` to confirm the actual selection. When this example is inside a route or component, remove application-owned listeners on teardown.

### Choosing a framework integration

The same domain records can be fed into each adapter, but event signatures and ownership differ. Use the complete examples in [framework adapters](#06-framework-adapters) and the adapter manual rather than copying the React API into another framework.

## 04 Architecture and runtime internals

### Layered system

```mermaid
flowchart TD
  A[Host application: values, auth, network] --> B[Web adapter or direct DOM]
  B --> C[EnhancedSelect browser runtime]
  C --> E[Selection engine and item registry]
  E --> F[Transition and effects]
  F --> G[Web bridge and renderer]
  G --> H[Shadow DOM and accessibility state]
  A -. optional .-> I[ScopedHub and AccessGate]
  I --> J[IndexedDB revision storage]
  I --> K[Sync coordinator and host transport]
  I --> L[DataHubSparseProvider]
  L --> M[Independent Core sparse viewport controller]
  M --> N[App-owned window renderer]
```

The dotted path is optional. Data Hub does not import Core internals; the sparse provider implements the structural data-source contract. The two DOM render paths are deliberately separate. Native WebView integration uses its own serialized command/event boundary rather than a direct framework DOM wrapper.

### Runtime flow

```mermaid
sequenceDiagram
  participant UI as User or host
  participant Adapter as Framework adapter
  participant Core as EnhancedSelect
  participant Engine as Selection engine
  participant DOM as Web effect runner
  UI->>Adapter: Value or interaction
  Adapter->>Core: Imperative configuration / value synchronization
  Core->>Engine: Semantic event
  Engine-->>Core: Next state and effects
  Core->>DOM: Realize effects and presentation
  DOM-->>UI: Updated control and accessible state
  Core-->>Adapter: Change / select / lifecycle event
```

This diagram describes logical responsibility, not a promise that every legacy branch goes through a single reducer. Compatibility paths and DOM scheduling still exist. Read the actual engine and bridge before modifying behavioral invariants.

### Source responsibilities

| Source area | Responsibility | Engineering question |
| --- | --- | --- |
| [select-machine.ts](packages/core/src/engine/select-machine.ts) | State transitions and emitted effects | Can a disabled/disconnected instance open? |
| [selection-policy.ts](packages/core/src/engine/selection-policy.ts) | Selection requests and constraints | Can this item be selected or removed? |
| [item-registry.ts](packages/core/src/engine/item-registry.ts) | Canonical item keys | Does a refreshed label preserve identity? |
| [select-state.ts](packages/core/src/engine/select-state.ts) | State model | Which state belongs to the engine? |
| [select-effect-runner.ts](packages/core/src/platform/web/select-effect-runner.ts) | Browser side-effect execution | How does an effect reach the DOM? |
| [enhanced-select.ts](packages/core/src/components/enhanced-select.ts) | Main component integration | How do data, rendering and events converge? |
| [render-planning.ts](packages/core/src/components/enhanced/render-planning.ts) | Presentation strategy | Which rows are planned for realization? |
| [acknowledged-request-controller.ts](packages/core/src/components/enhanced/acknowledged-request-controller.ts) | Request integration | Is a completion current? |
| [request-coordinator.ts](packages/core/src/data-loading/request-coordinator.ts) | Request identity and pagination settlement | Can this request alter accepted data? |
| [global-config.ts](packages/core/src/config/global-config.ts) | Defaults and public config | Which settings apply at global vs instance scope? |
| [sparse-viewport-controller.ts](packages/core/src/sparse/sparse-viewport-controller.ts) | Independent logical window | How are old windows discarded? |
| [scoped-hub.ts](packages/data-hub/src/access/scoped-hub.ts) | Gated data access | Is the scope and epoch still authorized? |
| [installer.ts](packages/data-hub/src/storage/installer.ts) | Snapshot publication | Are incomplete revisions visible? |
| [coordinator.ts](packages/data-hub/src/sync/coordinator.ts) | Synchronization lifecycle | When is a newer revision acquired? |

### Selection state versus presentation state

A value can be selected without being in the filtered visible list. An option can be active without being selected. A group header can occupy a visual row without being a selectable value. A disabled item can be visible while default navigation skips it. Use stable keys, not indexes, to track application selection.

Consider this data:

```ts
const items = [
  { value: 'account-14', label: 'North region' },
  { value: 'account-91', label: 'South region' },
  { value: 'account-27', label: 'Archived region', disabled: true },
];
```

If the first account becomes selected and `selectedOptions.placement` changes, only its projected order changes. If its label changes language, the host still sends `account-14` as the selected value. If it disappears from the current query, do not convert the selected value to a row index. Selection authority belongs to the intended controlled or uncontrolled model, not to mounted rows.

### Lifecycle ownership

| Lifecycle stage | Host action | Runtime boundary |
| --- | --- | --- |
| Bootstrap | Register or load Core safely in a browser | Custom element upgrade |
| Configure | Apply items, selection settings, styling | Component config and registry |
| Interact | Observe events; update controlled values | Transition/effects and DOM |
| Request | Start host-owned I/O | Legacy event or acknowledged request |
| Complete | Apply current result with correct protocol | Accepted data/projection or replacement |
| Dispose | Unsubscribe, abort and release host resources | Adapter/element teardown |

When a reusable dataset outlives a component, teardown must distinguish component-owned bindings from application-owned storage and authorization. A Data Hub hook unmount does not authorize destroying a shared hub.

## 05 Core capabilities and implementation recipes

This chapter describes the shared browser runtime. All recipes are alternatives: a config fragment modifies the existing instance and must be applied in a compatible lifecycle, not concatenated into one giant configuration object. Start from the first browser example or the Core package guide.


### Selection and interaction recipes


Each recipe states a business requirement, a focused configuration example and an acceptance check. The checks are recommended tests, not claims that a new runtime test was executed.

#### Single choice with explicit deselection


A filter can be cleared by selecting its current option again.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "mode": "single",
    "allowDeselect": true,
    "closeOnSelect": true
  },
  "clearControl": {
    "enabled": true
  }
});
```


**Acceptance check:** Choose Alpha, reopen, choose Alpha again; check the resulting selection rather than assuming a null payload.


#### Multi-select with an upper bound


An assignment form permits at most two tags.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "mode": "multi",
    "maxSelections": 2,
    "showRemoveButton": true
  }
});
```


**Acceptance check:** Select three distinct values; the third must not exceed the limit. Remove one and select the third again.


#### Wrap selected chips


A wide desktop form should grow vertically as chips are added.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "mode": "multi"
  },
  "multiSelectDisplay": {
    "mode": "wrap"
  }
});
```


**Acceptance check:** Resize the container; chips should wrap, and long labels must not break the surrounding form.


#### Vertically scrolling chips


A fixed-height panel should not grow without limit.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "mode": "multi"
  },
  "multiSelectDisplay": {
    "mode": "vertical",
    "maxHeight": "88px",
    "overflowY": "auto"
  }
});
```


**Acceptance check:** Select enough options to overflow the chip region; confirm that keyboard focus remains visible.


#### Horizontally scrolling chips


A toolbar needs a single row of selected items.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "mode": "multi"
  },
  "multiSelectDisplay": {
    "mode": "horizontal",
    "maxHeight": "44px",
    "overflowX": "auto",
    "dragScroll": true,
    "scrollToLatestChip": true,
    "scrollToLatestChipBehavior": "smooth",
    "scrollOnChipRemovalBehavior": "smooth"
  }
});
```


**Acceptance check:** Select several options, scroll to the end, remove a chip and verify the offset remains valid. Check reduced-motion.


#### Selected-first ordering


A user editing a long list should find previously selected items near the top.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": { "mode": "multi" },
  "selectedOptions": {
    "placement": "selected-first",
    "groupedPlacement": "within-group"
  },
  "scrollToSelected": {
    "enabled": true,
    "multiSelectTarget": "last",
    "onOpen": "align",
    "behavior": "auto",
    "block": "center"
  }
});
```


**Acceptance check:** Open after selecting items; only presentation order changes. Group membership and original source order stay intact.


#### Preserve the scroll position


A repeated editing workflow should keep the prior viewport instead of jumping to a selection.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "scrollToSelected": {
    "enabled": true,
    "onOpen": "preserve"
  }
});
```


**Acceptance check:** Scroll, close, reopen and inspect the resulting position; repeat after a dataset change.


#### Reveal the first selected option


The selected row should be visible without unnecessary alignment.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "scrollToSelected": {
    "enabled": true,
    "multiSelectTarget": "first",
    "onOpen": "reveal",
    "block": "nearest"
  }
});
```


**Acceptance check:** Open with a selected row outside the view; verify the row becomes visible.


#### Disabled means non-interactive


Inventory unavailable to the user should be visible but not selectable.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "disabledOptionBehavior": {
      "selectable": false,
      "hoverable": false,
      "focusable": false,
      "closeOnClick": false
    }
  }
});
```


**Acceptance check:** Click the disabled Gamma option and use arrow navigation. No selection change should originate from it.


#### Dimmed but deliberately selectable


An informationally dimmed item is not an authorization boundary.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "disabledOptionBehavior": {
      "selectable": true,
      "hoverable": true,
      "focusable": true
    }
  }
});
```


**Acceptance check:** Test pointer and keyboard separately. Never use visual dimming as a security or permission mechanism.


#### Clear search only


The chosen values must survive a query reset.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "searchable": true,
  "clearControl": {
    "enabled": true,
    "clearSelection": false,
    "clearSearch": true,
    "hideWhenEmpty": true,
    "ariaLabel": "Clear search",
    "icon": "×"
  }
});
```


**Acceptance check:** Select Alpha, type a query, clear it; selected identity remains.


#### Clear selection and search


A form reset action should reset both visual states.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "searchable": true,
  "clearControl": {
    "enabled": true,
    "clearSelection": true,
    "clearSearch": true,
    "hideWhenEmpty": true,
    "ariaLabel": "Clear selection and search"
  }
});
```


**Acceptance check:** Fill both targets, use the button, confirm state is cleared and the clear affordance no longer occupies space.


#### Right-to-left layout


A Persian or Arabic locale needs direction-aware alignment.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "direction": "rtl",
  "styles": {
    "input": {
      "textAlign": "start"
    },
    "option": {
      "textAlign": "start"
    },
    "groupHeader": {
      "textAlign": "start"
    }
  }
});
```


**Acceptance check:** Inspect arrow and chip-remove order, caret placement, and selected indicator on both pointer and keyboard paths.


#### Auto popup placement


A select near a viewport boundary should use available space.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "dropdownPlacement": {
    "mode": "auto"
  }
});
```


**Acceptance check:** Open near the top and near the bottom; test overflow and transformed ancestors separately.


#### Expandable results panel


Let a user choose whether to see a taller dropdown.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "expandable": {
    "enabled": true,
    "collapsedHeight": "220px",
    "expandedHeight": "420px",
    "expandLabel": "Show more space",
    "collapseLabel": "Show less space"
  }
});
```


**Acceptance check:** Toggle the expand control, scroll, close and reopen. Check a narrow viewport.


#### Local load-more increment


A large already-loaded array can be progressively presented.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "loadMore": {
    "enabled": true,
    "itemsPerLoad": 20,
    "threshold": 60,
    "showLoader": true,
    "label": "Show more entries"
  }
});
```


**Acceptance check:** Supply 60 rows, inspect initial and subsequent increments. Do not equate chunking with viewport virtualization.


#### Legacy host pagination


A host fetches the next page when requested; it owns the full accumulated array.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "infiniteScroll": {
    "enabled": true,
    "pageSize": 20,
    "initialPage": 1,
    "cachePages": false
  }
});
```


**Acceptance check:** Trigger load-more twice while a request is pending; host deduplicates in-flight work and ignores stale pages.


#### Busy indicator configuration


A slow host request needs clear visual feedback.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "busyBucket": {
    "enabled": true,
    "showSpinner": true,
    "showMessage": true,
    "message": "Retrieving records…",
    "minDisplayTime": 150,
    "contentMode": "append"
  }
});
```


**Acceptance check:** Trigger a real pending operation; the configuration alone is not a request. Verify the spinner clears after settlement.


#### Hide the selected indicator


The design uses selected background instead of the indicator stripe.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "selection": {
    "showSelectedIndicator": false
  },
  "styles": {
    "selectedOption": {
      "backgroundColor": "#dbeafe",
      "color": "#172554"
    }
  }
});
```


**Acceptance check:** Choose an item and verify selection is still distinguishable without the stripe.


#### Compact and dense style objects


A table filter needs smaller padding and explicit state colors.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "styles": {
    "container": {
      "minHeight": "34px"
    },
    "dropdown": {
      "border": "1px solid #94a3b8"
    },
    "option": {
      "padding": "6px 10px"
    },
    "hoverOption": {
      "backgroundColor": "#f1f5f9"
    },
    "activeOption": {
      "backgroundColor": "#dbeafe"
    },
    "disabledOption": {
      "opacity": "0.5"
    },
    "groupHeader": {
      "fontWeight": "600"
    }
  }
});
```


**Acceptance check:** Inspect normal, hovered, active, selected and disabled rows; verify focus remains visible.


#### Diagnostic investigation


A developer wants bounded visibility into runtime behavior.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "tracking": {
    "enabled": true,
    "events": true,
    "styling": true,
    "limitations": true,
    "emitDiagnostics": true,
    "maxEntries": 50
  }
});
```


**Acceptance check:** Open, select, clear and close; inspect the diagnostic stream. Keep logs free of sensitive record labels.


#### Mode migration policy


A page changes from a single filter to multi-select.


```ts
// In a browser module, after the element is mounted.
select.setItems(items);
select.updateConfig({
  "limitations": {
    "autoMitigateRuntimeModeSwitch": true,
    "policies": {
      "runtimeModeSwitching": {
        "mode": "default"
      }
    }
  }
});
```


**Acceptance check:** Treat the switch as a reset boundary; clear or reinitialize host selection as well. Inspect runtime limitation state.


### Grouping and stable identity

A group is not an option. Avoid duplicate values across groups, even if labels differ. Selected-first ordering remains within each group. Start with this data structure in your component or browser module.

```ts
const groups = [
  { label: 'Engineering', options: [
    { value: 'eng-platform', label: 'Platform' },
    { value: 'eng-data', label: 'Data' },
  ] },
  { label: 'Operations', options: [
    { value: 'ops-eu', label: 'Europe' },
    { value: 'ops-apac', label: 'Asia Pacific', disabled: true },
  ] },
];
```

```ts
select.setGroupedItems(groups);
select.updateConfig({ selection: { mode: 'multi' }, selectedOptions: { placement: 'selected-first' } });
```

#### Identity exercises

1. Select the Platform item; update its label to “Platform Engineering” without changing its value. Check the selection ID separately from its displayed label.
2. Replace the list with a reordered array. Selection should follow stable identity, not the original position.
3. Test two records that share a label but have distinct values. The IDs must not collide.
4. Test disabled option click and keyboard navigation. A disabled style is not access control.
5. Clear the query without clearing selection. Verify the app's value state remains authoritative.

`groupedItems` and `items` are alternative source modes; do not update both in different effects and expect Core to merge them. Use the actual adapter precedence, or pass only one.


### Host-owned legacy search and pagination

In the default legacy protocol the widget is not an HTTP client. The host owns transport, current query, cancellation, pagination, errors, and accumulation. The following simulation is local and deterministic, so you can test race conditions without a real endpoint. Adapt the transport to your API; never expose secrets in frontend code.

#### Shared mock transport

Save as `catalog-source.ts`. The page numbering in this simulation starts at 1; match your backend's actual numbering. Page results are deltas; the host emits a fresh accumulated array to Select.

```ts
export type CatalogItem = { value: string; label: string; disabled?: boolean };
const records: CatalogItem[] = Array.from({ length: 240 }, (_, i) => ({
  value: `p-${i + 1}`,
  label: `Product ${i + 1}`,
  disabled: i % 17 === 0,
}));

export async function fetchPage(query: string, page: number, limit: number, signal: AbortSignal) {
  // Artificial latency: a short query is intentionally slower.
  await new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new Error('Aborted')); return; }
    const onAbort = () => { clearTimeout(timer); reject(new Error('Aborted')); };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, query.length < 2 ? 300 : 80);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  if (signal.aborted) throw new Error('Aborted');
  if (query.trim() === 'simulate-error') throw new Error('Simulated service failure');
  const filtered = records.filter(record => record.label.toLowerCase().includes(query.trim().toLowerCase()));
  const start = (page - 1) * limit;
  return { items: filtered.slice(start, start + limit), hasMore: start + limit < filtered.length };
}

export function createCatalogSource(publish: (rows: CatalogItem[]) => void, report: (message: string) => void) {
  let currentQuery = '';
  let generation = 0;
  let page = 0;
  let more = true;
  let rows: CatalogItem[] = [];
  let request: AbortController | undefined;
  let disposed = false;
  const size = 20;

  async function next() {
    if (disposed || request || !more) return;
    const id = generation;
    const controller = new AbortController();
    request = controller;
    try {
      const result = await fetchPage(currentQuery, page + 1, size, controller.signal);
      if (disposed || id !== generation || controller.signal.aborted) return;
      const byId = new Map(rows.map(row => [row.value, row]));
      for (const row of result.items) byId.set(row.value, row);
      rows = [...byId.values()];
      page += 1;
      more = result.hasMore;
      publish(rows);
      report('');
    } catch (error) {
      if (!disposed && id === generation && !controller.signal.aborted) {
        report(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (request === controller) request = undefined;
    }
  }
  function search(query: string) {
    generation += 1;
    request?.abort();
    request = undefined;
    currentQuery = query;
    rows = [];
    page = 0;
    more = true;
    publish([]);
    void next();
  }
  function dispose() {
    disposed = true;
    generation += 1;
    request?.abort();
    request = undefined;
  }
  return { search, next, dispose };
}
```

#### Wiring the simulation

To exercise the deterministic failure branch, search for `simulate-error`. To recover, search for a different term; the fixture resets its generation and page cursor.

The mock's `next()` owns its page counter. A widget page event is a demand signal; do not increment the same counter twice. The fixture uses an explicit “More” button as a recovery path if the component's legacy infinite-scroll heuristics do not emit on a short page. Local filtering can still affect visible results; do not promise authoritative remote-only search on the legacy API.

```ts
import { createCatalogSource } from './catalog-source';
// `select` is the mounted EnhancedSelect from Quick start.
const source = createCatalogSource(rows => select.setItems(rows), message => console.log(message));
select.updateConfig({ searchable: true, infiniteScroll: { enabled: true, pageSize: 20 } });
const search = (event: Event) => source.search((event as CustomEvent<{ query: string }>).detail.query);
const more = () => { void source.next(); };
select.addEventListener('search', search);
select.addEventListener('loadMore', more);
source.search('');
// Cleanup when the owning view is removed:
function cleanup() {
  select.removeEventListener('search', search);
  select.removeEventListener('loadMore', more);
  source.dispose();
}
```

#### Race and failure simulation

| Action | Acceptance criterion |
| --- | --- |
| Type `p`, then quickly `Product 12` | Only the last generation is published. |
| Trigger two concurrent More actions | At most one page is in flight. |
| Clear a query while a request is pending | The previous result cannot reappear. |
| Search for an absent label | Empty state is distinct from transport error. |
| Repeated pages include a duplicate ID | Map accumulation keeps a single row per identity. |
| Simulate a network failure | Report failure; retain valid accumulated data; permit an explicit retry. |
| Destroy while a timer is running | Abort and prevent publication to the destroyed view. |

**Selection:** for remote pages that do not contain the selected record, retain the authoritative selected ID in the host. Fetch selected labels separately when needed; do not silently select the first item of a new page. Core's `serverSide` selected-item resolver is a different feature from HTTP pagination. Native serialized config cannot transport resolver functions.


### Browser entry points and element contracts

The browser root registers Core custom elements. Prefer `<enhanced-select>` for the complete rich-select API. `<smilodon-select>` is a different `NativeSelectElement` contract; the native name does not imply a native mobile control. Use type-only subpaths for DOM-free compile targets. Do not assume the browser root can be statically evaluated during SSR. Initialize the rich element in a browser module after it exists.

#### Lightweight native element

```html
<smilodon-select id="simple"></smilodon-select>
```

```ts
import '@smilodon/core';
import type { NativeSelectElement } from '@smilodon/core';
const simple = document.querySelector<NativeSelectElement>('#simple');
if (!simple) throw new Error('Missing simple');
simple.setItems([{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }]);
simple.multi = true;
simple.setValue('a');
console.log(simple.getValue());
```

Do not use `EnhancedSelect.updateConfig` or `completeDataRequest` on this different element.

#### Core engine versus platform

The engine modules implement selection, event/effect contracts, registry identity and accessibility state without the adapter owning a second source of truth. The browser bridge executes effects against DOM. Public engine exports are lower-level building blocks, not alternative ways to mutate a mounted `EnhancedSelect` selection behind its back. Use the element API for application integrations.

#### Safe option renderer

```ts
select.optionRenderer = (item) => {
  const node = document.createElement('span');
  const record = item as { label?: unknown };
  node.textContent = String(record.label ?? item);
  return node;
};
```

Use DOM text APIs for labels. Do not construct HTML with an untrusted label or value. Preserve row semantics and avoid focusable descendants unless the renderer contract and keyboard behavior are explicitly tested.

#### Configuration validation

```ts
import { validateSelectedOptionsConfig, validateScrollToSelectedConfig, validateDataLoadingConfig } from '@smilodon/core';
const selected = validateSelectedOptionsConfig({ placement: 'selected-first' });
const scroll = validateScrollToSelectedConfig({ onOpen: 'align', block: 'center' });
const loading = validateDataLoadingConfig({ protocol: 'acknowledged', searchMode: 'remote' });
for (const result of [selected, scroll, loading]) {
  if (!result.valid) console.error(result.issues);
}
```

The validators validate specific configuration sections, not arbitrary business data. Handle invalid input before passing it to a live component. Inspect the result shape in the API reference.


### Selected-option presentation and opening scroll

The opt-in `selectedOptions.placement: 'selected-first'` setting stably promotes selected options for each dropdown opening. Grouped options remain within their original groups. `scrollToSelected` controls whether the selected target is preserved, revealed, or aligned when opening; the defaults remain original option order and the existing reveal behavior. Both settings are available through `updateConfig()` and accept partial nested updates that preserve sibling values. See the [selected-options projection and adapter qualification record](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/SELECTED-OPTIONS-PROJECTION.md) for lifecycle, keyboard, virtualization, and qualification boundaries.

This configuration is available in `@smilodon/core@1.20.0`. The release browser and native-platform limits are recorded in the [release qualification](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/WEB-1.20.0-RELEASE.md).

```ts
select.updateConfig({
  selectedOptions: { placement: 'selected-first' },
  scrollToSelected: { onOpen: 'align', block: 'center' },
})
```

### Active option state on open

Pointer-opening or reopening the dropdown preserves selected styling without assigning the selected option as the keyboard-active option. Active identity and `aria-activedescendant` are cleared for pointer opens; actual pointer hover remains native. Keyboard navigation establishes an active option, and keyboard focus/open continues to expose the selected active option where applicable. This keeps selection, hover, and keyboard navigation as separate states.

#### Pointer selection in multi-select (Issue #143)

In multi-select mode the dropdown stays open after a selection, so the clicked option must not keep a persistent Core-managed active highlight once the pointer leaves it. Pointer-driven selection or deselection clears the engine's active key through normal engine dispatch, so `activeIndex` projects `-1`, `aria-activedescendant` is absent, and built-in and custom options render without the active class or `data-sm-state` active token. Selections, the `change`/`select`/`remove` events, disabled/required/max policies, search, and single-select close-on-select are unaffected.

Keyboard and programmatic activation still establish the active option so keyboard navigation keeps a visible target. No class is edited directly; if you register active movement with `classMap.active`, the class is removed through the same engine-driven reconciliation when the active key clears. This requires no consumer migration.

### Selected-label tooltip

Core displays the full selected display label in a shared tooltip when the closed single-select value or a multi-select chip is visually truncated. The tooltip appears on pointer hover or keyboard focus; a label that fits does not open one. It uses the same configured item-label resolver as the visible selection, so custom `serverSide.getLabelFromItem` labels are reflected. Search queries are not treated as selected values. Multi-select chip labels become tab stops only while truncated, and Escape dismisses the tooltip without moving focus. This behavior covers selected values and chips, not custom option content in the dropdown.

#### Truncated search queries (Issue #129)

When a searchable input's current query is wider than the visible input area, Core uses the same tooltip to expose the full query on hover or keyboard focus. Search content remains a query, never a selected label; pending acknowledged input is considered while its update is in flight. The tooltip follows edits, query clearing, resize, and direction changes without changing the input value, caret, selection, or scroll position. Escape dismisses the tooltip, and a later edit can show it again. This behavior is included in Core `1.22.0`.

### Custom busy bucket (Core 1.13.0)

Introduced in `@smilodon/core@1.13.0` (Issue #90), the busy bucket keeps request state in Core and lets the host customize its presentation. Use the native slots with the Web Component or Vanilla API:

```html
<enhanced-select>
  <span slot="loading-icon" aria-hidden="true">⏳</span>
  <div slot="loading-content">
    <strong>Loading more products…</strong>
    <span>Please wait.</span>
  </div>
</enhanced-select>
```

```ts
select.updateConfig({
  busyBucket: {
    enabled: true,
    showSpinner: false,
    showMessage: true,
    message: 'Loading…',
    minDisplayTime: 200,
    contentMode: 'append', // or 'replace'
  },
})
```

`append` keeps the built-in spinner/message with custom slot content. `replace` shows only accessible custom content and hides the icon and message regions; if no accessible replacement is supplied, Core keeps a “Loading…” fallback. `showSpinner` affects only the built-in spinner, so a supplied `loading-icon` remains visible in append mode when the fallback spinner is disabled. The existing `Searching...` state remains separate from the busy bucket.

The bucket exposes `::part(loading)`, `::part(loading-icon)`, `::part(loading-spinner)`, `::part(loading-message)`, and `::part(loading-content)`. Layout can be adjusted with `--select-busy-gap`, `--select-busy-padding`, `--select-busy-color`, `--select-busy-bg`, and the existing `--select-spinner-size` token. `minDisplayTime` is a visual minimum after request completion; it does not delay acceptance, pagination, or `aria-busy` updates.

#### Group, option, and loading presentation hooks

Sticky group headers keep their current defaults and can be adjusted with `--select-group-header-position`, `--select-group-header-top`, and `--select-group-header-z-index`. The same properties can be set at runtime with `styles.groupHeader.position`, `.top`, and `.zIndex`. Group headers expose `::part(group-header)`.

The individual option stacking token is `--select-option-z-index` (default `auto`). It applies to built-in option hosts and custom-rendered option roots. A positioned option with a raised z-index can overlap a sticky header; a child cannot escape its dropdown or another ancestor stacking/clipping context.

The separate searching state now exposes `::part(searching)`, `::part(searching-spinner)`, and `::part(searching-message)` while retaining the legacy `::part(loading)` hook. Set its accessible status text through the Core instance config:

```ts
select.updateConfig({ searchingMessage: 'Searching the catalog…' });
```

`loadMore.label` customizes the keyboard-accessible manual action, and its container and button expose `::part(load-more-container)` and `::part(load-more-button)`:

```ts
select.updateConfig({ loadMore: { enabled: true, label: 'Show more products' } });
```

`styles.loader` provides shared `gap`, `padding`, `color`, `background`, `fontSize`, `textAlign`, `alignItems`, and `justifyContent` styling for busy and searching containers. `styles.classNames.loader` is applied to both and updated when configuration changes. These settings complement the existing busy bucket slots and do not style or replace the infinite-scroll sentinel; the sentinel remains visually transparent and continues to drive observation.


### Supplying options and custom rendering

Use the declared `setItems()` method to provide options. The public `virtualize` setting can chunk large-list rendering, but the final option DOM is not guaranteed to stay bounded by the viewport.

```typescript
import type { EnhancedSelect, SelectItem } from '@smilodon/core';

const select = document.querySelector('enhanced-select') as EnhancedSelect | null;
if (!select) throw new Error('EnhancedSelect element not found');

const items: SelectItem[] = [
  { value: 'js', label: 'JavaScript' },
  { value: 'py', label: 'Python' },
];
select.setItems(items);
```

For custom option content, assign `optionRenderer`. It returns an `HTMLElement`; this example uses `textContent` so item text is not parsed as HTML.

```typescript
select.optionRenderer = (item, index) => {
  const option = item as SelectItem;
  const row = document.createElement('div');
  row.className = 'language-option';
  row.textContent = `${index + 1}. ${option.label}`;
  return row;
};
```

`optionRenderer` is the maintained `EnhancedSelect` API. The legacy `NativeSelectElement` has a separate compatibility surface; do not copy its `optionTemplate` examples into `enhanced-select` integrations.

#### Active state on custom option roots

For custom-rendered options, `classMap.active` names the class or classes applied to the active option root. This fixes [Issue #82](https://github.com/navidrezadoost/Smilodon/issues/82) in the Core source (merged prior to this release). Core removes its built-in active aliases and previously configured active classes when another option becomes active, when the option is rendered again, or when `classMap` changes. The active `data-sm-state` token is reconciled with those classes, so an inactive option does not retain stale active styling.

The same reconciliation clears custom active classes when a pointer-driven multi-select selection or deselection clears the active key ([Issue #143](https://github.com/navidrezadoost/Smilodon/issues/143)). You do not need to remove the class yourself; the engine-dispatch path that clears the active key also reconciles this class.

```typescript
select.classMap = { active: 'is-active keyboard-focus' };
```

Style the returned option root using the configured class. If the active class map changes, Core removes classes from the prior map before applying the current active state.

---

#### Events

```typescript
// Selection changed
select.addEventListener('change', (event: CustomEvent) => {
  console.log(event.detail); // { value, label }
});

// Dropdown opened
select.addEventListener('open', () => {
  console.log('Dropdown opened');
});

// Dropdown closed
select.addEventListener('close', () => {
  console.log('Dropdown closed');
});

// Search query changed
select.addEventListener('search', (event: CustomEvent) => {
  console.log(event.detail.query);
});
```

#### Methods

```typescript
// Programmatically open/close
select.open();
select.close();

// Clear selection
select.clear();

// Focus the select
select.focus();

// Read selected items through the declared API
const selectedItems = select.getSelectedItems();
```


## 06 Framework adapters

The adapter-specific samples below demonstrate the idioms for values, events, references and host lifecycle. The direct Core engine remains the behavioral basis; do not infer equal typed surfaces, runtime capability, or browser/device qualification merely from a common feature name.

### React and Next.js

Install `@smilodon/react` with a compatible Core and React DOM. Use a client boundary in Next.js; if a consuming environment evaluates a browser-only path during server rendering, use a client-only dynamic wrapper. The declared peer range is broader than the effective `react-dom/client` import requirement.


#### React quick start


```tsx
'use client';
import { useState } from 'react';
import { Select } from '@smilodon/react';
import type { SelectItem } from '@smilodon/react';

const items: SelectItem[] = [
  {
    "value": "a",
    "label": "Alpha"
  },
  {
    "value": "b",
    "label": "Beta"
  },
  {
    "value": "c",
    "label": "Gamma (unavailable)",
    "disabled": true
  },
  {
    "value": "d",
    "label": "Delta"
  },
  {
    "value": "e",
    "label": "Epsilon"
  }
];
export default function Catalog() {
  const [value, setValue] = useState<string | number | (string | number)[]>('a');
  return <Select items={items} value={value}
    onChange={setValue} searchable clearable
    placeholder="Choose a record" />;
}
```


#### React-specific production integration

##### Source ownership and stable references

Use `useMemo` for large derived arrays and `useCallback` for expensive renderers where dependencies are meaningful. Do not remount Select to apply every value change. In controlled mode the parent owns the selected value; preserve its scalar/array shape. Use stable IDs as value fields and do not infer selection from option indices.

##### Validation with a host form

```tsx
import { useRef, useState } from 'react';
import { Select, type SelectHandle } from '@smilodon/react';
const items = [{ value: 'a', label: 'Alpha' }];
export function RequiredField() {
  const ref = useRef<SelectHandle>(null);
  const [value, setValue] = useState<string | number | (string | number)[]>([]);
  return <form onSubmit={event => {
    event.preventDefault();
    if (!ref.current?.validate()) return;
    console.log(value);
  }}>
    <Select ref={ref} items={items} value={value} onChange={setValue} required clearable />
    <button type="submit">Save</button>
  </form>;
}
```

##### Custom state content and arrow

```tsx
import { Select } from '@smilodon/react';
const items = [{ value: 'a', label: 'Alpha' }];
export function StateField() {
  return <Select items={items} searchable clearable
    arrowIcon={<span aria-hidden="true">⌄</span>}
    loadingIcon={<span aria-hidden="true">…</span>}
    loadingContent={<span>Retrieving catalog</span>}
    emptyStateRenderer={context => <span>{context.reason === 'no-results' ? 'No matching records' : 'No records available'}</span>}
    config={{ busyBucket: { contentMode: 'replace' } }} />;
}
```

React-created content remains React-owned. Keep option renderers pure and avoid reparenting React roots manually. Do not attach application actions to decorative arrow or loading icon content.

##### Next.js App Router

Keep the consumer in a client component. If a runtime/SSR issue occurs in your framework build, isolate the widget behind a client-only dynamic boundary. Use `import type` in server modules. The server rendering boundary is not interchangeable with Angular's guarded dynamic loader.


**Read further:** [full React consumer guide](packages/react/README.md).


### Vue 3 and Nuxt

**Package:** [`@smilodon/vue`](packages/vue/README.md). 1.13.1 published in the coordinated 1.25.4 train; 1.13.0 published in web 1.23 release.


#### Vue quick start


```vue
<script setup lang="ts">
import { ref } from 'vue';
import { Select } from '@smilodon/vue';
import type { SelectItem } from '@smilodon/vue';
const items: SelectItem[] = [
  {
    "value": "a",
    "label": "Alpha"
  },
  {
    "value": "b",
    "label": "Beta"
  },
  {
    "value": "c",
    "label": "Gamma (unavailable)",
    "disabled": true
  },
  {
    "value": "d",
    "label": "Delta"
  },
  {
    "value": "e",
    "label": "Epsilon"
  }
];
const value = ref<string | number | (string | number)[]>('a');
</script>

<template>
  <Select :items="items" v-model="value" searchable clearable
    placeholder="Choose a record" />
</template>
```


#### Vue application architecture

##### Composition API and template refs

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { Select } from '@smilodon/vue';
const select = ref<InstanceType<typeof Select> | null>(null);
const items = [{ value: 'a', label: 'Alpha' }];
</script>
<template>
  <Select ref="select" :items="items" />
  <button @click="select?.open()">Open</button>
  <button @click="select?.clearSearch()">Reset query</button>
</template>
```

##### Custom loading and empty state slots

```vue
<script setup lang="ts">
import { Select } from '@smilodon/vue';
const items = [{ value: 'a', label: 'Alpha' }];
</script>
<template>
  <Select :items="items" searchable :config="{ busyBucket: { contentMode: 'replace' } }">
    <template #loadingIcon><span aria-hidden="true">…</span></template>
    <template #loadingContent><span>Retrieving records</span></template>
    <template #emptyState="context">
      <span>{{ context.reason === 'no-results' ? 'No matching records' : 'No records available' }}</span>
    </template>
  </Select>
</template>
```

The slot changes presentation only; it does not own request or selection state. Keep VNodes/render functions stable where practical. In Nuxt, mount browser-dependent code in an appropriate client boundary. Do not statically import the browser Core runtime in a server-only module.


**Read further:** [full Vue 3 and Nuxt consumer guide](packages/vue/README.md).


### Angular 21

**Package:** [`@smilodon/angular`](packages/angular/README.md). 1.13.1 published in the coordinated 1.25.4 train; 1.13.0 publication-ready with limitations (supplied preflight did not publish).


#### Angular quick start


```ts
import { Component } from '@angular/core';
import { ReactiveFormsModule, FormControl } from '@angular/forms';
import { SmilodonSelectComponent, type SmilodonSelectItem } from '@smilodon/angular';
@Component({
  selector: 'app-catalog',
  standalone: true,
  imports: [SmilodonSelectComponent, ReactiveFormsModule],
  template: `
    <smilodon-angular-select [items]="items" [formControl]="control"
      [searchable]="true" placeholder="Choose a record" />
  `,
})
export class CatalogComponent {
  readonly items: SmilodonSelectItem[] = [
  {
    "value": "a",
    "label": "Alpha"
  },
  {
    "value": "b",
    "label": "Beta"
  },
  {
    "value": "c",
    "label": "Gamma (unavailable)",
    "disabled": true
  },
  {
    "value": "d",
    "label": "Delta"
  },
  {
    "value": "e",
    "label": "Epsilon"
  }
];
  readonly control = new FormControl<string | number | null>('a');
}
```


#### Angular application patterns

##### Form ownership: reactive forms

The public `[value]` input is array/null/undefined, but a **single-select form control** uses a scalar or null. Do not bind both `[value]` and `[formControl]` as independent authorities.

```ts
import { Component } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { SmilodonSelectComponent } from '@smilodon/angular';
@Component({
  standalone: true,
  selector: 'app-permissions',
  imports: [SmilodonSelectComponent, ReactiveFormsModule],
  template: `
    <form [formGroup]="form" (ngSubmit)="save()">
      <smilodon-angular-select [items]="roles" formControlName="role"
        [required]="true" [error]="form.controls.role.touched && form.controls.role.invalid ? 'Choose a role' : null" />
      <smilodon-angular-select [items]="roles" formControlName="reviewers"
        [multiple]="true" [searchable]="true" />
      <button type="submit" [disabled]="form.invalid">Save</button>
      <button type="button" (click)="form.reset()">Reset</button>
    </form>
  `,
})
export class PermissionsComponent {
  readonly roles = [{ value: 'r', label: 'Reader' }, { value: 'e', label: 'Editor' }];
  readonly form = new FormGroup({
    role: new FormControl<string | number | null>(null, Validators.required),
    reviewers: new FormControl<Array<string | number>>([], { nonNullable: true }),
  });
  save() { if (this.form.valid) console.log(this.form.getRawValue()); }
}
```

`required` configures the widget; the Angular validator remains the application form validity authority. `reset()` is programmatic and must not echo through CVA. Raw `(change)` outputs still forward Core events, including programmatic events.

##### Template-driven form

```ts
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SmilodonSelectComponent } from '@smilodon/angular';
@Component({
  standalone: true,
  selector: 'app-template-form',
  imports: [FormsModule, SmilodonSelectComponent],
  template: `
    <form>
      <smilodon-angular-select name="country" [items]="countries"
        [(ngModel)]="country" [searchable]="true" />
    </form>
  `,
})
export class TemplateFormComponent {
  countries = [{ value: 'de', label: 'Germany' }, { value: 'ir', label: 'Iran' }];
  country: string | number | null = 'de';
}
```

##### Standalone controlled array

```ts
import { Component } from '@angular/core';
import { SmilodonSelectComponent, type ChangeEventDetail } from '@smilodon/angular';
@Component({
  standalone: true,
  selector: 'app-controlled',
  imports: [SmilodonSelectComponent],
  template: `
    <smilodon-angular-select [items]="items" [value]="value"
      [multiple]="true" (change)="observe($event)" />
    <button (click)="value = []">Clear</button>
  `,
})
export class ControlledComponent {
  items = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }];
  value: Array<string | number> = ['a'];
  observe(detail: ChangeEventDetail) { console.log(detail.selectedValues); }
}
```

The raw output can be emitted during initialization or programmatic writes; do not blindly write it back on every event. If Angular forms are attached, use the form model instead.

##### Grouped dataset

```ts
import type { GroupedItem } from '@smilodon/angular';
readonly groups: GroupedItem[] = [
  { label: 'Engineering', options: [{ value: 'e1', label: 'Platform' }] },
  { label: 'Design', options: [{ value: 'd1', label: 'Product' }] },
];
```

```html
<smilodon-angular-select [groupedItems]="groups" [multiple]="true" />
```

##### Browser loading and SSR

Use the standalone component in a server-rendered Angular application. Do not statically value-import Core from a server entry simply to obtain configuration types. The adapter loads it after browser view initialization. Use `import type` for Core types. The distinct host tag `smilodon-angular-select` must not be changed to Core's `smilodon-select` custom element.

##### Form validation acceptance scenarios

| Scenario | Expected model behavior |
| --- | --- |
| Initial `writeValue('a')` | The selection is set; no CVA change callback echo. |
| User clicks a different option | User change is delivered to the form model. |
| Move focus between input and chip | Not touched solely by internal movement. |
| Leave the whole widget | Mark touched once in that focus session. |
| Programmatic disable/enable | No selection change echo. |
| Async selected-item fetch races user edit | Disclosed provenance limitation: user edit can be dropped from form reporting. |
| Destroy while Core import is pending | Stale initialization must not mount or write. |
| Multi initial empty `change` | Raw output may occur; no CVA model write. |

##### Adapter boundaries

Angular does not publish React-like `SelectHandle`, renderer inputs or loading snippet/slot props. Use the supported `[config]` style and behavior surface, CSS tokens, and the typed outputs. Do not call private lifecycle/provenance methods, access underscored Core state, or assume passing a callback in config establishes acknowledged protocol support. For an advanced Core-only integration, deliberately own a separate direct Core element in a browser-only component instead of modifying the adapter internals.


**Read further:** [full Angular 21 consumer guide](packages/angular/README.md).


### Svelte 5 and SvelteKit

**Package:** [`@smilodon/svelte`](packages/svelte/README.md). 2.3.1 published in the coordinated 1.25.4 train; 2.3.0 published in web 1.23 release; Svelte 5 only.


#### Svelte quick start


```svelte
<script lang="ts">
  import { Select, type SelectItem } from '@smilodon/svelte';
  const items: SelectItem[] = [
  {
    "value": "a",
    "label": "Alpha"
  },
  {
    "value": "b",
    "label": "Beta"
  },
  {
    "value": "c",
    "label": "Gamma (unavailable)",
    "disabled": true
  },
  {
    "value": "d",
    "label": "Delta"
  },
  {
    "value": "e",
    "label": "Epsilon"
  }
];
  let value: string | number | (string | number)[] = 'a';
</script>

<Select {items} bind:value searchable
  placeholder="Choose a record" />
```


#### Svelte 5 implementation details

The published peer is `^5.0.0`. Svelte 3 and 4 are outside this build contract (ADR 179). The component exposes legacy component events (`on:change`, `on:search`, etc.) even when used in a Svelte 5 app. `updateCoreConfig` and `setRequiredState` are the actual exported method names.

##### Source versus declaration discrepancy

The supplied `src/Select.svelte` declares `clearable`, `clearSelectionOnClear`, `clearSearchOnClear`, `clearAriaLabel`, `clearIcon` and `optionRenderer`, but the supplied `dist/types/Select.svelte.d.ts` omits those props. This is a package declaration gap, not evidence that the props are absent at runtime. Prefer typed `config.clearControl` for clear controls in strict TypeScript consumers until declarations are reconciled. Use a typed package fix rather than forcing `any` across the whole application.

##### Svelte snippets for loading and terminal empty state

```svelte
<script lang="ts">
  import { Select } from '@smilodon/svelte';
  const items = [{ value: 'a', label: 'Alpha' }];
</script>

{#snippet loadingIcon()}
  <span aria-hidden="true">…</span>
{/snippet}
{#snippet loadingContent()}
  <span>Retrieving catalog</span>
{/snippet}
{#snippet emptyState(context)}
  <span>{context.reason === 'no-results' ? 'No matching records' : 'No records available'}</span>
{/snippet}
<Select {items} searchable {loadingIcon} {loadingContent} {emptyState}
  config={{ busyBucket: { contentMode: 'replace' } }} />
```

##### Runtime control

```svelte
<script lang="ts">
  import { Select } from '@smilodon/svelte';
  let select: Select;
  const items = [{ value: 'a', label: 'Alpha' }];
</script>
<Select {items} bind:this={select} />
<button on:click={() => select?.open()}>Open</button>
<button on:click={() => select?.clearSearch()}>Clear query</button>
<button on:click={() => select?.updateCoreConfig({ direction: 'rtl' })}>RTL</button>
```


**Read further:** [full Svelte 5 and SvelteKit consumer guide](packages/svelte/README.md).


### SolidJS

**Package:** [`@smilodon/solid`](packages/solid/README.md). 1.13.1 published in the coordinated 1.25.4 train; 1.13.0 published in web 1.23 release.


#### Solid quick start


```tsx
import { createSignal } from 'solid-js';
import { Select, type SelectItem } from '@smilodon/solid';
const items: SelectItem[] = [
  {
    "value": "a",
    "label": "Alpha"
  },
  {
    "value": "b",
    "label": "Beta"
  },
  {
    "value": "c",
    "label": "Gamma (unavailable)",
    "disabled": true
  },
  {
    "value": "d",
    "label": "Delta"
  },
  {
    "value": "e",
    "label": "Epsilon"
  }
];
export default function Catalog() {
  const [value, setValue] = createSignal<string | number | (string | number)[]>('a');
  return <Select items={items} value={value()}
    onChange={next => setValue(next)} searchable clearable
    placeholder="Choose a record" />;
}
```


#### Solid reactive application architecture

##### Signal and reference lifecycle

```tsx
import { createSignal, onCleanup } from 'solid-js';
import { Select, type SelectHandle } from '@smilodon/solid';
const items = [{ value: 'a', label: 'Alpha' }];
export function SignalField() {
  const [value, setValue] = createSignal<string | number | (string | number)[]>('a');
  let handle: SelectHandle | undefined;
  onCleanup(() => { handle = undefined; });
  return <>
    <Select items={items} value={value()} onChange={v => setValue(v)}
      ref={h => { handle = h; }} searchable />
    <button onClick={() => handle?.clearSearch()}>Reset query</button>
  </>;
}
```

Do not destructure reactive props into frozen values; use accessor reads. Treat the ref handle as valid only while mounted. If doing an async search, cancel it on cleanup. Prefer immutable input arrays and avoid mutating DOM inside reactive effects without cleanup.

##### JSX custom state content

```tsx
import { Select } from '@smilodon/solid';
const items = [{ value: 'a', label: 'Alpha' }];
export function StatusField() {
  return <Select items={items} searchable
    loadingIcon={<span aria-hidden="true">…</span>}
    loadingContent={<span>Retrieving records</span>}
    emptyStateRenderer={context => <span>{context.reason === 'no-results' ? 'No matches' : 'Empty catalog'}</span>}
    config={{ busyBucket: { contentMode: 'replace' } }} />;
}
```


**Read further:** [full SolidJS consumer guide](packages/solid/README.md).


### React Native and React Native Web

**Package:** [`@smilodon/react-native`](packages/react-native/README.md). 1.10.1 published in the coordinated 1.25.4 train; 1.10.0 recorded; native device qualification incomplete.


#### React Native quick start


```tsx
import { useState } from 'react';
import { View, Text } from 'react-native';
import { Select, type SelectItem, type SelectValue } from '@smilodon/react-native';
const items: SelectItem[] = [
  {
    "value": "a",
    "label": "Alpha"
  },
  {
    "value": "b",
    "label": "Beta"
  },
  {
    "value": "c",
    "label": "Gamma (unavailable)",
    "disabled": true
  },
  {
    "value": "d",
    "label": "Delta"
  },
  {
    "value": "e",
    "label": "Epsilon"
  }
];
export default function CatalogScreen() {
  const [value, setValue] = useState<SelectValue>('a');
  return <View style={{ padding: 16 }}>
    <Text>Catalog</Text>
    <Select items={items} value={value} onChange={setValue}
      searchable clearable collapsedHeight={64} expandedHeight={320}
      placeholder="Choose a record" />
  </View>;
}
```


#### Platform-specific engineering guide

##### Bridge versus web

| Concern | Native (iOS / Android) | React Native Web |
| --- | --- | --- |
| Runtime | Embedded generated Core bundle | Browser `<enhanced-select>` |
| Data | Serialized bridge payload | JS references / DOM APIs |
| Outer layout | React Native `ViewStyle` | CSS properties |
| Styling | `selectStyle` string map and serializable config | Same map plus ordinary browser host styling |
| Methods | `open`, `close`, `clear`, `clearSearch`, `setItems`, `setGroupedItems`, `setValue`, `updateConfig` | Those plus synchronous getters, error/required setters, validation |
| Custom functions in config | Do not cross JSON bridge | Web may support Core functions, but use declared API |
| Acknowledged request protocol | Not published | Not published by this adapter |

A native bridge call is a command, not a synchronous confirmation of the resulting selection. Maintain the host model from callbacks. A `setValue` call can be overwritten by a controlled `value` prop. Native host heights are numeric React Native layout values; dropdown `expandable` heights are CSS strings inside Core. These are separate sizing systems.

##### Device-aware layout

```tsx
import { useWindowDimensions, View } from 'react-native';
import { Select } from '@smilodon/react-native';
const items = [{ value: 'a', label: 'Alpha' }];
export function DeviceField() {
  const { height } = useWindowDimensions();
  const expandedHeight = Math.min(420, Math.max(180, height * 0.45));
  return <View style={{ flex: 1, padding: 16 }}>
    <Select items={items} collapsedHeight={64} expandedHeight={expandedHeight}
      containerStyle={{ width: '100%' }}
      selectStyle={{ '--select-width': '100%', '--select-font-family': 'system-ui' }} />
  </View>;
}
```

##### Imperative commands with host-controlled selection

```tsx
import { useRef, useState } from 'react';
import { View, Button } from 'react-native';
import { Select, type SelectHandle, type SelectValue } from '@smilodon/react-native';
const items = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }];
export function CommandField() {
  const ref = useRef<SelectHandle>(null);
  const [value, setValue] = useState<SelectValue>('a');
  return <View>
    <Select ref={ref} items={items} value={value} onChange={setValue} clearable />
    <Button title="Open" onPress={() => ref.current?.open()} />
    <Button title="Close" onPress={() => ref.current?.close()} />
    <Button title="Reset selection" onPress={() => setValue([])} />
    <Button title="Reset query" onPress={() => ref.current?.clearSearch()} />
  </View>;
}
```

##### Serialized configuration rules

Send plain data, including strings, numbers, booleans, arrays and objects. A callback such as `serverSide.fetchSelectedItems` is not transported as an executable function via `JSON.stringify`. Keep network requests and token management in the React Native application, not injected script strings. Keep the WebView navigation/content policy restrictive in your overall application. Review the adapter's actual bridge, generated bundle provenance and mobile app threat model before release.

##### Native release acceptance matrix

| Test | Android device/emulator | iOS device/simulator | Web browser |
| --- | --- | --- | --- |
| First mount and embedded bundle ready | Required | Required | Required |
| Open/close + height sync | Required | Required | Not same path |
| Controlled selection and clear | Required | Required | Required |
| Long label and chip overflow | Required | Required | Required |
| Screen rotation / keyboard resize | Required | Required | Resize test |
| Repeated mount/unmount | Required | Required | Required |
| TalkBack / VoiceOver | TalkBack | VoiceOver | Desktop AT |
| Offline/host request failure | Required | Required | Required |

The historical release evidence does not establish native runtime certification. Use the above as a consumer-owned checklist, not a report of test results.


**Read further:** [full React Native and React Native Web consumer guide](packages/react-native/README.md).


### Vanilla JavaScript and TypeScript

The helper creates or initializes an `EnhancedSelect` instance; it is not a second selection engine. Use the returned element or the exported helpers. Vanilla is also the reference UI integration for the optional Data Hub paged binding.

```ts
import { createSelect, getValue, setValue, open, close } from '@smilodon/vanilla';
const select = createSelect({
  items: [
    { value: 'ada', label: 'Ada Lovelace' },
    { value: 'grace', label: 'Grace Hopper' },
  ],
  multiple: true,
  searchable: true,
  onChange: values => console.log(values),
});
document.body.appendChild(select);
setValue(select, ['ada']);
console.log(getValue(select));
open(select);
close(select);
```

Use [Vanilla consumer guide](packages/vanilla/README.md) for precise helper signatures, advanced options, native slots, and lifecycle examples.

### Vue/Nuxt and build-tool setup

The following recipes are from the repository's existing integration guide. Apply custom-element compiler options only where the application uses the raw custom-element tags; the adapter itself supplies a Vue component. Keep browser registration in a client boundary and validate the specific SSR build.


#### Vue 3 + Nuxt Setup

Smilodon uses custom elements (`enhanced-select`, `select-option`) that require proper configuration in Vue/Nuxt environments.

##### Required Configuration

**1. Configure custom element handling in Vite/Nuxt:**

```ts
// vite.config.ts or nuxt.config.ts
export default defineConfig({
  vue: {
    template: {
      compilerOptions: {
        isCustomElement: (tag) =>
          tag === "enhanced-select" || tag === "select-option",
      },
    },
  },
});
```

For Nuxt specifically:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  vue: {
    compilerOptions: {
      isCustomElement: (tag) =>
        tag === "enhanced-select" || tag === "select-option",
    },
  },
});
```

**2. Register Smilodon early (before component rendering):**

Create a Nuxt plugin to ensure registration happens before components mount:

```ts
// plugins/smilodon.client.ts
import "@smilodon/core";

export default defineNuxtPlugin(() => {
  // Core registration happens via side-effect import above
  // No additional setup needed
});
```

> **💡 Important Note:** In Nuxt, it is recommended to place this plugin in the `plugins/` directory. If you're encountering SSR issues, you can explicitly configure the plugin with `ssr: false` or use the extended configuration:
>
> ```ts
> // plugins/smilodon.client.ts
> export default defineNuxtPlugin({
>   name: "smilodon",
>   parallel: true,
>   setup() {
>     import("@smilodon/core");
>   },
>   env: {
>     islands: false,
>   },
> });
> ```

**3. Use `<ClientOnly>` for SSR apps:**

```vue
<template>
  <ClientOnly>
    <Select v-model="value" :items="items" searchable />
  </ClientOnly>
</template>
```

##### Common Issues & Solutions

**Issue: "Failed to execute 'createElement' on 'Document'"**

- **Cause**: Custom element constructor mutating host element before `connectedCallback`
- **Solution**: Upgrade to `@smilodon/core@1.9.1` or later (constructor safety fixed)

**Issue: Custom element not registered**

- **Cause**: Lazy import causing timing issues
- **Solution**: Use client plugin (shown above) to register before first component mount

**Issue: Vite serving stale code after patching**

- **Solution**: Clear Vite cache: `rm -rf node_modules/.vite && npm run dev`

**Issue: Teleport/Modal mounting breaks component**

- **Cause**: Framework re-creating custom element during teleportation
- **Solution**: Ensure `@smilodon/core@1.9.1+` (fixed constructor safety)

**Issue: Hydration Mismatch in SSR**

- **Cause**: Custom elements cannot be server-rendered, causing mismatch during hydration
- **Symptoms**: Vue/Nuxt hydration warnings, component re-renders after page load
- **Solution**: Always wrap in `<ClientOnly>` or use `v-if` with client-side flag:

```vue
<template>
  <Select v-if="mounted" :items="items" />
</template>

<script setup>
import { ref, onMounted } from "vue";
const mounted = ref(false);
onMounted(() => {
  mounted.value = true;
});
</script>
```

##### Vite Optimization Recommendations

For best development experience, consider excluding Smilodon from pre-bundling:

```ts
// vite.config.ts
export default defineConfig({
  optimizeDeps: {
    exclude: ["@smilodon/core", "@smilodon/vue"],
  },
});
```


### React/Next.js and SvelteKit SSR boundaries

React client component:

```tsx
'use client';
import { Select } from '@smilodon/react';
export default function Filter() {
  return <Select items={[{ value: 'x', label: 'Example' }]} searchable />;
}
```

When needed, define `next/dynamic` with `ssr: false` inside a client component, not a server component. In SvelteKit, use the browser lifecycle for imperative references; do not enable custom-element compilation for an entire app merely to consume the packaged Svelte adapter. In Solid, do not access the DOM during server execution. Direct custom-element usage under other frameworks needs client registration, typed property assignment and explicit event handling. See [build tool integration](docs/BUILD-TOOL-INTEGRATION.md) and [framework integration](docs/FRAMEWORK-INTEGRATION.md).

### Adapter capability boundaries

| Capability | Core | React | Vue / Solid / Svelte | Vanilla | Angular | React Native |
| --- | --- | --- | --- | --- | --- | --- |
| Local selection and search | Element API | Props/callbacks | Framework wrappers | Helpers | Inputs and outputs | Separate web/native paths |
| Shared config | Direct | Config prop | Config prop; inspect declarations | Config option | Config input | Serialized native config / browser props |
| Acknowledged request completion | Public | Typed handle | No equivalent qualified first-party bridge in supplied scope | Use Core directly; helper parity not claimed | Not promised | Not promised |
| Presentation refresh / dataset replacement | Public | Typed handle | No adapter parity claimed | Core access | Not promised | Not promised |
| Custom loading and empty state | Native slots | Props | Slots/snippets/JSX | Light DOM | Check component contract; no parity claim | Native bridge does not carry slots |
| Forms | Host-owned validation | Host form integration | Host binding | Host DOM | CVA | Host form/state |
| Sparse viewport | Separate subpath | App-owned integration | App-owned integration | App-owned integration | App-owned integration | Native qualification not claimed |
| Data Hub binding | Standalone mode A | Mode A/B | Mode A | Mode A/B | Mode A, host-owned | No dedicated native binding |

See [adapter capability matrix](docs/ADAPTER-CAPABILITY-MATRIX.md) for older audited surfaces and the current package contracts for additional features. Angular's source inventory and later evidence supersede the earlier root README's unsupported statement, but do not imply publication.

## 07 Asynchronous data loading and presentation consistency

### Choose one owner and one protocol

| Strategy | Data owner | Result application | Use when |
| --- | --- | --- | --- |
| Local | Application array | `setItems` / adapter items | All records are readily available |
| Legacy host-owned | Host | Explicit updated/accumulated item array | Simple server search or paging in adapters |
| Acknowledged | Core coordinator + host transport | `completeDataRequest` using request identity | Request sequencing and accepted page consistency matter |
| Data Hub A/B | Gated local persistence + host | Paged/replacement-ready array | Dataset reuse and revision-aware access |
| Sparse | Provider + viewport controller | Materialized window | Deep logical navigation without loading a complete DOM list |

Do not wire the Data Hub paged bindings to acknowledged loading: they intentionally use legacy callbacks and their own generation isolation. Acknowledged mode is opt-in and its documented release scope is Core and React. Other integrations need explicit qualification before claiming parity.

```mermaid
sequenceDiagram
  participant U as User
  participant C as Core coordinator
  participant H as Host network
  U->>C: Search A
  C->>H: Request id 1, generation 1
  U->>C: Search B
  C->>H: Request id 2, generation 2
  H-->>C: Complete id 2, generation 2
  C-->>U: Current result projection
  H-->>C: Complete id 1, generation 1
  C-->>H: Stale completion rejected
```

Request acceptance and projection settlement are different stages. A host should not assume an accepted completion means the visual result was already committed. Read the public result types and use the exact request identity. Network cancellation reduces unnecessary work but does not replace stale-result checks.


### Acknowledged loading and presentation settlement


Use acknowledged mode only when the host can answer each request using the exact request identity and query generation. Do not treat `accepted` as DOM projection complete. Legacy `setItems` is not a coordinator settlement. The public types below distinguish acceptance, projection, cancellation and terminal empty state. Presentation refresh and dataset replacement are limited to acknowledged **local-page** mode.

#### Completion result and status handling


| Result | Host response |
| --- | --- |
| `accepted` | Wait for projection when DOM settlement is required. |
| `stale` | Ignore superseded response; never retry old identity. |
| `unknown-request` | Inspect callback lifecycle and request IDs. |
| `invalid` | Correct payload shape; do not report success. |
| `resource-limit` | Reduce payload/window sizes and inspect the state. |


#### Full request and presentation types


```ts
import type { CallbackConfig, GlobalSelectConfig, ScrollToSelectedConfig, SelectedOptionsConfig } from '../config/global-config.js';
export type DataRequestId = string;
export type QueryGeneration = number;
export type PageCursor = string | number;
export interface DataLoadingConfig {
    protocol?: 'legacy' | 'acknowledged';
    searchMode?: 'local' | 'remote' | 'hybrid';
    paginationMode?: 'page' | 'cursor';
    firstPage?: number;
    fetchLimit?: number;
    /** Minimum trimmed Unicode code points before acknowledged remote search dispatches. */
    minSearchCharacters?: number;
}
export interface ResolvedDataLoadingConfig {
    readonly protocol: 'legacy' | 'acknowledged';
    readonly searchMode: 'local' | 'remote' | 'hybrid';
    readonly paginationMode: 'page' | 'cursor';
    readonly firstPage: number;
    readonly minSearchCharacters: number;
    readonly fetchLimit?: number;
}
export type AcknowledgedCoreCallbacks = Omit<Partial<CallbackConfig>, 'onSearch' | 'onLoadMore'> & {
    onSearch?: (query: string, request?: SearchDataRequest) => void;
    onLoadMore?: (page: number, request?: LoadMoreDataRequest) => void;
} & AcknowledgedCallbackAdditions;
/**
 * Internal helper: recursively marks configuration object properties as optional.
 *
 * The runtime config contract (`_mergeConfig` / `deepMerge`) recursively deep-merges
 * partial objects onto the fully-populated default config. Callers may therefore
 * supply nested sections that are themselves partial (e.g.
 * `{ selection: { allowDeselect: true } }` without the required `selection.mode`).
 * This models that input contract accurately while still rejecting unknown keys and
 * type-confused values.
 *
 * Scope and guarantees (intentionally bounded):
 * - Applies only to plain configuration object shapes.
 * - Arrays and tuples (mutable `T[]`/`[A, B]` and `readonly T[]`/`readonly [A, B]`)
 *   are preserved atomically: element types and tuple length/positions are retained,
 *   not recursed into.
 * - Functions, primitives, and literal-union members are preserved unchanged.
 * - Class instances (e.g. `Date`) are NOT specially handled; this helper is defined
 *   only for the plain configuration shapes used by `GlobalSelectConfig` and is not a
 *   general-purpose utility.
 *
 * Intentionally NOT exported: `./data-loading/public-types.js` is re-exported with
 * `export type *`, so exporting this helper would leak it into the public surface.
 */
type DeepPartial<T> = T extends readonly unknown[] ? T : T extends (...args: any[]) => any ? T : T extends object ? {
    [K in keyof T]?: DeepPartial<T[K]>;
} : T;
export type SelectInstanceConfig = Omit<DeepPartial<GlobalSelectConfig>, 'callbacks' | 'selectedOptions' | 'scrollToSelected'> & {
    callbacks?: AcknowledgedCoreCallbacks;
    dataLoading?: Partial<DataLoadingConfig>;
    selectedOptions?: Partial<SelectedOptionsConfig>;
    scrollToSelected?: Partial<ScrollToSelectedConfig>;
};
export type DataLoadingConfigIssueCode = 'unknown-field' | 'invalid-type' | 'invalid-value' | 'invalid-positive-integer' | 'requires-acknowledged-protocol';
export interface DataLoadingConfigIssue {
    path: string;
    code: DataLoadingConfigIssueCode;
    message: string;
}
export type DataLoadingConfigValidationResult = {
    valid: true;
    value: ResolvedDataLoadingConfig;
} | {
    valid: false;
    issues: readonly DataLoadingConfigIssue[];
};
export interface DataRequestBase {
    readonly requestId: DataRequestId;
    readonly queryGeneration: QueryGeneration;
    readonly query: string;
    readonly normalizedQuery: string;
    readonly fetchLimit: number;
    readonly position: PagePosition;
}
export interface SearchDataRequest extends DataRequestBase {
    readonly kind: 'search';
    readonly mode: 'remote' | 'hybrid';
}
export interface LoadMoreDataRequest extends DataRequestBase {
    readonly kind: 'loadMore';
}
export type PagePosition = Readonly<{
    mode: 'page';
    page: number;
}> | Readonly<{
    mode: 'cursor';
    cursor?: PageCursor;
    ordinal: number;
}>;
export type DataRequest = SearchDataRequest | LoadMoreDataRequest;
export interface DataRequestError {
    readonly message: string;
    readonly code?: string;
    readonly retryable?: boolean;
}
export interface DataRequestCancelNotification {
    readonly requestId: DataRequestId;
    readonly queryGeneration: QueryGeneration;
    readonly reason: 'query-changed' | 'config-changed' | 'disconnected';
}
export type DataRequestCompletion = Readonly<{
    requestId: DataRequestId;
    queryGeneration: QueryGeneration;
    status: 'succeeded';
    items: readonly unknown[];
    hasMore: true;
    nextCursor?: PageCursor;
}> | Readonly<{
    requestId: DataRequestId;
    queryGeneration: QueryGeneration;
    status: 'empty';
    hasMore: true;
    advance: 'next' | 'retry';
    nextCursor?: PageCursor;
}> | Readonly<{
    requestId: DataRequestId;
    queryGeneration: QueryGeneration;
    status: 'exhausted';
    items: readonly unknown[];
    hasMore: false;
}> | Readonly<{
    requestId: DataRequestId;
    queryGeneration: QueryGeneration;
    status: 'failed';
    error: DataRequestError;
}> | Readonly<{
    requestId: DataRequestId;
    queryGeneration: QueryGeneration;
    status: 'cancelled';
    reason?: 'host-cancelled';
}>;
export type DataRequestCompletionResult = 'accepted' | 'stale' | 'unknown-request' | 'invalid' | 'resource-limit';
export type DataLoadingStatus = 'idle' | 'requested' | 'loading' | 'succeeded' | 'empty' | 'exhausted' | 'failed' | 'cancelled' | 'resource-limited';
export type DataLoadingResourceLimit = Readonly<{
    reason: 'cursor-depth';
    maxCursorPages: number;
    requestId?: DataRequestId;
}> | Readonly<{
    reason: 'cursor-token-size';
    maxCursorTokenBytes: number;
    actualCursorTokenBytes: number;
    requestId: DataRequestId;
}>;
export interface DataLoadingStateSnapshot {
    readonly status: DataLoadingStatus;
    readonly connected: boolean;
    /** Core request or accepted-snapshot projection is still pending; excludes external presentation loading. */
    readonly busy: boolean;
    readonly projectionPending: boolean;
    readonly queryGeneration: QueryGeneration;
    readonly activeRequest: DataRequest | null;
    readonly hasMore: boolean;
    readonly nextEligiblePosition: PagePosition;
    readonly error: DataRequestError | null;
    readonly resourceLimit: DataLoadingResourceLimit | null;
}
export type DataProjectionEventDetail = Readonly<{
    requestId: DataRequestId;
    queryGeneration: QueryGeneration;
    attempt: number;
    status: 'complete';
}> | Readonly<{
    requestId: DataRequestId;
    queryGeneration: QueryGeneration;
    attempt: number;
    status: 'failed';
    error: {
        readonly message: string;
    };
}>;
export interface DataLoadingConfigErrorDetail {
    readonly issues: readonly DataLoadingConfigIssue[];
}
export type DataLoadingConfigErrorEventDetail = DataLoadingConfigErrorDetail;
export interface AcknowledgedCallbackAdditions {
    onDataRequestCancel?: (detail: DataRequestCancelNotification) => void;
    onDataProjection?: (detail: DataProjectionEventDetail) => void;
    onDataLoadingConfigError?: (detail: DataLoadingConfigErrorEventDetail) => void;
}
export interface EnhancedSelectAcknowledgedSurface {
    updateConfig(config: SelectInstanceConfig): void;
    startDataLoading(): void;
    getDataLoadingState(): DataLoadingStateSnapshot;
    completeDataRequest(completion: DataRequestCompletion): DataRequestCompletionResult;
}
declare module '../types.js' {
    interface SearchEventDetail {
        request?: SearchDataRequest;
    }
    interface LoadMoreEventDetail {
        request?: LoadMoreDataRequest;
    }
    interface SelectEventsDetailMap {
        dataRequestCancel: DataRequestCancelNotification;
        dataProjection: DataProjectionEventDetail;
        dataLoadingConfigError: DataLoadingConfigErrorEventDetail;
    }
}
export {};
```


```ts
/**
 * SM-144-ADR-01-R1 — Item presentation refresh / dataset replacement contracts.
 *
 * These are the public, framework-agnostic shapes for the two Issue #144 APIs
 * exposed by `EnhancedSelect` and forwarded by the React `SelectHandle`. They
 * describe *intent* only; the component owns orchestration and the
 * `DataRequestCoordinator`/projector own authoritative state and settlement.
 *
 * ## Supported scope (1.24.0)
 *
 * Both APIs are **supported only for acknowledged protocol, local-page
 * pagination** (`protocol: 'acknowledged'`, `searchMode: 'local'`,
 * `paginationMode: 'page'`). Remote/hybrid search and cursor pagination are
 * rejected as `unsupported` *before* any mutation — no remote/hybrid/cursor
 * refresh support is provided or planned in this increment.
 *
 * ## Choosing the right API
 *
 * - **Presentation changes** (e.g. locale/translation relabel of already
 *   accepted records) → use `refreshItemPresentation`.
 * - **Acknowledged local-page dataset replacement** (a wholly new authoritative
 *   page set) → use `replaceDataSet`.
 *
 * ## Legacy source-sync is unchanged and still limited
 *
 * `setItems` / `setGroupedItems` remain the legacy source-sync path. They
 * rebuild the registry from their argument only and deliberately do **NOT**
 * update the coordinator's cumulative acknowledged accepted set (a
 * non-acknowledging replacement). That legacy limitation **remains** and must
 * not be presented as universally resolved by these APIs; a caller that needs
 * a coherent acknowledged replacement must use `replaceDataSet`.
 *
 * ## Detached records and group identity
 *
 * A detached selected record (a selected identity absent from the current
 * accepted dataset) is validated via the resolver **before** the authoritative
 * commit; a resolver error on a detached record rejects the whole refresh
 * (`invalid`) without any partial mutation.
 *
 * A relabel MUST preserve **group membership** (a record may not move or merge
 * groups). For localized *group* presentation, group identity is the stable
 * `groupKey` returned by the item adapter; relabeling a group display label
 * must key off that stable identity, never off the (localized) label text.
 */
import type { SelectKey } from '../engine/contracts.js';
/**
 * A record handed to the consumer-supplied resolver. It exposes identity and
 * the current presentation so the resolver can produce a replacement item
 * (typically a new localized label) or report that the record is unchanged.
 */
export interface ItemPresentationRecord {
    readonly key: SelectKey;
    readonly value: unknown;
    readonly item: unknown;
    readonly label: string;
    readonly disabled: boolean;
    readonly groupKey: string | null;
}
/**
 * Synchronous, side-effect-free presentation resolver.
 *
 * - `{ item }` supplies a replacement item record (label/value/group/disabled
 *   are re-derived from it by the item adapter).
 * - `{ unchanged: true }` leaves the record exactly as-is. An unchanged record
 *   is permitted but must NOT be treated as evidence a translation refreshed.
 * - `{ error }` rejects the whole refresh (no authoritative mutation).
 *
 * Returning anything else (or throwing) is treated as `{ error }` by Core.
 */
export type ItemPresentationResolver = (record: Readonly<ItemPresentationRecord>) => {
    item: unknown;
} | {
    unchanged: true;
} | {
    error: string;
};
export interface PresentationRefreshOptions {
    /**
     * Caller-supplied monotonic revision. It MUST increase across subsequent
     * refreshes for the lifetime of a single Core instance, and MUST NOT reset
     * when a consumer subscription rebinds. A refresh whose revision is not
     * strictly greater than the last applied revision is reported `stale`.
     */
    readonly revision: number;
}
export type PresentationRefreshResult = {
    status: 'applied';
    revision: number;
} | {
    status: 'stale';
} | {
    status: 'invalid';
    errors: readonly string[];
} | {
    status: 'unsupported';
    reason: string;
} | {
    status: 'failed';
    phase: 'commit' | 'projection';
    committed: boolean;
    reason: string;
};
export interface DatasetReplacement {
    readonly items: readonly unknown[];
    /** Explicit page the supplied records represent. Core never infers it. */
    readonly initialPage: number;
    readonly hasMore: boolean;
}
export type DatasetReplacementResult = {
    status: 'applied';
} | {
    status: 'stale';
} | {
    status: 'unsupported';
    reason: string;
} | {
    status: 'invalid';
    errors: readonly string[];
} | {
    status: 'failed';
    phase: 'commit' | 'projection';
    committed: boolean;
    reason: string;
};
```


#### Background: why `setItems` is wrong for a locale switch

Under acknowledged data loading, **Core is the sole authority over the accepted
dataset**. When a consumer acknowledges pages (`completeDataRequest`), the
coordinator accumulates them; the accepted set can be several pages deep.

`setItems(items)` rebuilds the item registry from **its argument only**. So a
consumer that reacts to a locale change by passing its *currently mounted* list
back through `setItems` will:

1. **Discard** the coordinator's cumulative accepted pages (registry shrinks to
   the argument's length), and/or
2. leave the coordinator holding the **old** locale's labels while the registry
   shows the new ones — the coordinator and registry **diverge**.

A selected item that is not in the passed list (for example a page‑3 selection)
can therefore keep its stale label, and infinite scroll can stall because the
registry and coordinator no longer agree on membership.

`refreshItemPresentation` fixes this: it remaps presentation **through the
coordinator**, so identity, order, pagination, and selection are preserved.

---

#### `refreshItemPresentation(resolve, { revision })`

```ts
select.refreshItemPresentation(
  (record) => {
    // record: { key, value, item, label, disabled, groupKey }
    const nextLabel = dictionary[currentLocale][String(record.value)];
    if (nextLabel === undefined) return { error: 'missing translation' };
    if (nextLabel === record.label) return { unchanged: true };
    return { item: { ...(record.item as { value: string | number; label: string }), label: nextLabel } };
  },
  { revision: ++myRevision },
);
```

##### Resolver contract

The resolver is **synchronous and side-effect free**. It receives an
`ItemPresentationRecord` and returns exactly one of:

| Return | Meaning |
| --- | --- |
| `{ item }` | Replacement item record. `label`/`value`/`group`/`disabled` are re-derived from it. |
| `{ unchanged: true }` | Leave the record as-is. (Permitted, but not evidence that a translation refreshed.) |
| `{ error: string }` | Reject the **whole** refresh. No authoritative mutation occurs. |

Returning anything else, or throwing, is treated as `{ error }`.

##### Revision

`revision` is **required** and **monotonic** for the lifetime of the Core
instance. A refresh whose revision is not strictly greater than the last
applied revision is reported `stale` and performs no mutation. Do **not** reset
the revision counter when your locale subscription rebinds.

##### Result

`refreshItemPresentation` returns a `Promise<PresentationRefreshResult>` that
settles **after** the projection has settled:

| `status` | Shape | Meaning |
| --- | --- | --- |
| `applied` | `{ status: 'applied', revision }` | All accepted records re-presented; projection settled. |
| `stale` | `{ status: 'stale' }` | Superseded (older/duplicate revision, or a newer refresh/projection started). No mutation. |
| `invalid` | `{ status: 'invalid', errors }` | Resolver reported errors (or threw). No mutation. |
| `unsupported` | `{ status: 'unsupported', reason }` | Acknowledged data loading is not active/ready. |
| `failed` | `{ status: 'failed', phase, committed, reason }` | `phase: 'commit'` (before state mutation; `committed: false`) or `'projection'` (after commit; `committed: true`). |

It is **asynchronous by design** — a synchronous "result" cannot truthfully
report whether the DOM projection committed.

##### Validated per record (whole-refresh atomicity)

Staging is **per-identity** and all-or-nothing: the refresh is rejected as
`invalid` (no mutation) if any resolver result changes a record's **identity**
(`value`/`key`), produces a **duplicate identity**, strips a required field, or
if the resolver throws. Crucially, records that are **not** in the accepted set
(for example a selected item from a page no longer accepted) are **not** dropped:
detached selected records are re-presented through the **same** resolver against
their own item, so their labels refresh in place without changing selection
identity. This is what makes a later-page selection keep a fresh label after a
locale switch.

---

#### `replaceDataSet({ items, initialPage, hasMore })`

Use this for a **wholesale query/dataset change** (new filter, new source,
reset), not for locale. It atomically resets the accepted dataset:

```ts
await select.replaceDataSet({ items: freshPage, initialPage: 1, hasMore: true });
```

- `initialPage` is **explicit and required**. It is never inferred from
  `items.length`.
- Advances the query generation, so any in-flight request/projection completes as
  `stale` and its cancellation action is dispatched.
- Retains selection **by identity**.
- Local-page mode only; `remote`/`hybrid` search modes and non-`page` pagination
  return `unsupported`.
- Rejected as `invalid` (no mutation) on missing/`< 1` `initialPage`, malformed
  items, or duplicate identities.

##### Result

`Promise<DatasetReplacementResult>` with the same status vocabulary
(`applied` / `stale` / `unsupported` / `invalid` / `failed`).

---

#### Identity rule

The **only** stable contract is item identity (`value`/`key`). Locale switching
must not change it. `refreshItemPresentation` refreshes presentation for a fixed
identity set; it cannot add or remove records. For a different **set**, use
`replaceDataSet` (or a new query), not a refresh.

---


### Acknowledged data loading

The acknowledged protocol provides per-instance data-loading configuration and request completion on `EnhancedSelect`. It is included in the published Core package; the legacy protocol remains the default. Remote and hybrid search or cursor pagination require explicit acknowledged-protocol opt-in. There is no global acknowledged-loading default. See the [Core 1.19.0 release record](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/WEB-1.19.0-RELEASE.md) for the tested scope and browser limitations.

The host owns transport, cancellation, and retry decisions. `completeDataRequest()` accepts a response only when its request identity and query generation are current. A return value of `accepted` means the canonical response was accepted; DOM projection completes separately and is reported by `dataProjection`.

#### Minimum length for acknowledged remote search — Issue #109

Set `dataLoading.minSearchCharacters` to keep short input from creating a remote search request. Core checks the setting in the request coordinator before it allocates a request ID or enters the search busy state:

```ts
select.updateConfig({
  dataLoading: {
    protocol: 'acknowledged',
    searchMode: 'remote',
    fetchLimit: 25,
    minSearchCharacters: 3,
  },
})
```

The default is `0`, which preserves existing behavior. The threshold applies to acknowledged `remote` and `hybrid` search only; legacy and local search are unchanged. Core trims surrounding whitespace and counts Unicode code points with `Array.from(query.trim()).length` (not UTF-16 code units or user-perceived grapheme clusters). A value must be a non-negative safe integer. An invalid update is rejected atomically and does not cancel valid work.

Below the threshold, the current text remains visible while Core displays the unfiltered browsing dataset. Search requests are suppressed, but explicit unfiltered pagination still uses `loadMore`. When input crosses into eligible search, Core starts at the configured first page and retains the independent browse items and continuation. Returning below threshold or calling `clearSearch()` cancels an active qualifying search and restores that browse state; completions from the canceled query are stale. An accepted runtime threshold update also projects a changed restored snapshot into the visible options, including when the update is deferred until an in-progress result projection settles. Page-mode browsing treats nonempty initial items as the configured `initialPage` and continues at the next page; with no initial items, the first unfiltered request starts at `initialPage`. The host must complete load-more requests with `hasMore: true` or `status: 'exhausted'`/`hasMore: false` to advance or end browsing; Core does not infer server exhaustion from the item count.

This opt-in behavior is available in `@smilodon/core@1.19.0`. See [the Issue #109 qualification record](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/ISSUE-109-MIN-SEARCH-CHARACTERS.md) and [release record](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/WEB-1.19.0-RELEASE.md).

#### Local search, clearing the query, and browse restoration

With `searchMode: 'local'`, acknowledged search **does not issue a search request**. Typing filters the *currently accepted dataset* for presentation; `onSearch` fires as a notification callback whose `request` argument is `undefined`. Core never re-fetches on search in local mode, so the accepted dataset is exactly what the host supplies — the initial `setItems()` / `setInitialValues()` seed plus any `completeDataRequest()` completions and `replaceDataSet()` calls. (Explicit pagination is separate: when the accepted set has `hasMore`, Core still issues `loadMore` requests through `completeDataRequest()` as usual — local search suppresses *search* requests, not pagination.)

Two consequences follow, and the host must account for both:

1. **Only the accepted dataset is searchable.** If the accepted set has been narrowed (for example, the host answered a pagination `loadMore` with query-filtered rows), typing another query filters that narrowed set, not the full source. A new query cannot recover records that were never accepted.

2. **Clearing a non-empty query does not restore a browse dataset in local mode.** Every clear path — `clearSearch()`, Backspace, Ctrl+X, and the clear control — keeps the coordinator's query in sync with the input (the coordinator query is reset to `''` and the query generation advances, so any in-flight completion for the cleared query becomes `stale`), but clearing does **not** restore previously browsed data and does **not** issue a search request. Once the accepted set has been narrowed, it stays narrowed until the host replaces it. (Acknowledged `remote` search retains and restores its browse snapshot on clear; local mode has no such snapshot.) Clearing an already-empty query is a no-op — it does not advance the generation or emit anything.

The query/generation sync is applied immediately in the common case and deferred until an in-progress result projection settles when a projection is pending; either way the coordinator converges to the cleared query, so the in-flight completion for the previous query becomes `stale`. This query-consistency behavior is available in `@smilodon/core@1.25.2`.

##### `clear()` vs `clearSearch()`

These are distinct operations:

- **`clear()`** removes the current selection. It does not touch the search text, the coordinator query, or the accepted dataset, and it does not emit `onSearch`.
- **`clearSearch()`** clears the search text. Under acknowledged loading it resets the coordinator query to `''` through the same canonical search path used by typing (so query-generation invalidation applies and an in-flight completion for the previous query is `stale`), and it does **not** issue a search request or emit `onSearch`. In local mode it leaves the accepted dataset untouched; in remote search it restores the retained browse snapshot.

Legacy (non-acknowledged) loading has no coordinator: there `clearSearch()` clears the component query and re-renders, and `onSearch` still fires. Acknowledged `clearSearch()` does not emit `onSearch`.

To return to the unfiltered browse list after a local search, the host restores it explicitly with `replaceDataSet()` — the supported wholesale-reset API (local-page only). Check its result and use the page's real continuation state:

```ts
// User cleared the query (e.g. from the `clearSearch()` call or the clear event):
const clearToken = Symbol()
let pendingClear = clearToken
waitForClearEvent(async () => {
  const browse = await fetch('/api/options?limit=20').then((r) => r.json()) as { items: unknown[]; hasMore: boolean }
  // The fetch above is async; the user may have typed a new query meanwhile. Only
  // restore if this is still the latest clear — otherwise you would overwrite that query's data.
  if (pendingClear !== clearToken) return
  const result = await select.replaceDataSet({ items: browse.items, initialPage: 1, hasMore: browse.hasMore })
  if (result.status !== 'applied') {
    // 'stale' | 'unsupported' | 'invalid' | 'failed' — the data was NOT restored.
  }
})
// A user-typed search supersedes the pending restore:
input.addEventListener('input', () => { pendingClear = undefined })
```

`replaceDataSet()` advances the query generation (in-flight completions become `stale`), retains selection by identity, and repaginates from `initialPage`. Pass the host's actual `hasMore` (not a hardcoded `true`) so continuation matches the source. Do not use `setItems()` for this reset under acknowledged loading — it rebuilds the registry from its argument only and can desync from the coordinator. See [Acknowledged pagination & presentation refresh](https://github.com/navidrezadoost/smilodon/blob/main/docs/ACKNOWLEDGED-PAGINATION.md#replacedataset-items-initialpage-hasmore-).

#### Load More labels in acknowledged data loading — Issue #192

The manual Load More label is **not** a guarantee of how many additional records a click returns. Keep these three numbers distinct:

- **`dataLoading.fetchLimit`** is the requested page size. It is the `fetchLimit` carried on every acknowledged request (including `loadMore`). When `dataLoading.fetchLimit` is omitted, the effective limit falls back to `infiniteScroll.pageSize`. This value is independent of the label.
- **`loadMore.itemsPerLoad`** only determines the *default* numeric label. Its default is `3`, so with no explicit label the button reads `Load 3 more`. Changing `itemsPerLoad` changes that default text; it does **not** change the request's `fetchLimit`.
- **The actual returned count** is whatever the host returns in `completeDataRequest()`. It can differ from `fetchLimit` (and from `itemsPerLoad`): the server may return fewer rows than requested, and a terminal page can return **no additional matching records** while marking pagination exhausted (`status: 'exhausted'` or `hasMore: false`).

Two further points the label cannot express:

- A **terminal completion may produce no new visible matches**. The button is then removed under the existing exhaustion contract (`hasMore: false`); the accepted set is whatever the completion returned, which may equal the prior rows.
- A **disabled matching option is not an additional selectable result**. Records that render but cannot be selected do not increase what the user can pick, even if the label's number is larger.

Because the additional-result count is not known up front, an **explicit non-numeric label** is recommended for acknowledged loading (for example `Load more`). An explicit `loadMore.label` always takes precedence over the numeric default. Numeric labels such as `Load 3 more` should be read as a requested/configured quantity, not a guaranteed number of additional results. Core does not derive the label from `fetchLimit`.

Verified Core configuration:

```ts
select.updateConfig({
  dataLoading: {
    protocol: 'acknowledged',
    searchMode: 'remote',
    paginationMode: 'page',
    fetchLimit: 6,
  },
  infiniteScroll: { enabled: true, pageSize: 6 },
  // Recommended for acknowledged loading: a non-numeric label, since the
  // additional-result count is unknown. itemsPerLoad only affected the default
  // numeric text ("Load 3 more") and never changed the request fetchLimit.
  loadMore: { enabled: true, label: 'Load more' },
})
```

React equivalent (`config` forwards to the same Core `loadMore` settings):

```tsx
<Select
  items={page}
  searchable={false}
  config={{
    dataLoading: { protocol: 'acknowledged', searchMode: 'remote', paginationMode: 'page', fetchLimit: 6 },
    infiniteScroll: { enabled: true, pageSize: 6 },
    loadMore: { enabled: true, label: 'Load more' },
  }}
/>
```

If you need query-driven server filtering (rather than filtering a host-owned list locally), use `searchMode: 'remote'`, where a search is a real request you complete with `completeDataRequest()` and Core restores the browse state on clear.

```ts
import { EnhancedSelect } from '@smilodon/core'

const select = document.createElement('enhanced-select') as EnhancedSelect

select.updateConfig({
  dataLoading: {
    protocol: 'acknowledged',
    searchMode: 'remote',
    paginationMode: 'page',
    firstPage: 1,
    fetchLimit: 25,
  },
  callbacks: {
    onSearch(query, request) {
      if (!request) return // Legacy callbacks do not carry an acknowledged request.

      const params = new URLSearchParams({ q: query, limit: String(request.fetchLimit) })
      void fetch(`/api/options?${params}`)
        .then(async (response) => {
          if (!response.ok) throw new Error(`Search failed: ${response.status}`)
          const result = await response.json() as { items: unknown[] }
          return select.completeDataRequest({
            requestId: request.requestId,
            queryGeneration: request.queryGeneration,
            status: 'exhausted',
            items: result.items,
            hasMore: false,
          })
        })
        .catch((error: unknown) => {
          select.completeDataRequest({
            requestId: request.requestId,
            queryGeneration: request.queryGeneration,
            status: 'failed',
            error: { message: error instanceof Error ? error.message : String(error) },
          })
        })
    },
    onDataProjection(detail) {
      if (detail.status === 'failed') console.error('Projection failed', detail.error.message)
    },
  },
})

document.body.append(select)
select.startDataLoading()
```

For a paginated response, use `status: 'succeeded'` with `hasMore: true` and the next cursor when cursor pagination is configured. Use `status: 'exhausted'` with `hasMore: false` when the server reports end-of-data. On cancellation, abort the host request and do not complete it as a success. A stale completion result is not a signal to retry the old request.

When an exhausted response contains no items, Core renders the terminal no-results message automatically after the accepted snapshot finishes projection. `completeDataRequest()` returning `accepted` only means the response passed coordinator validation; it does not mean the DOM has settled. Observe `dataProjection` and wait for `status: 'complete'` before reading projected DOM. A remote search uses its current query in the no-results message; an exhausted empty query displays “No options available.”

```ts
select.completeDataRequest({
  requestId: request.requestId,
  queryGeneration: request.queryGeneration,
  status: 'exhausted',
  items: [],
  hasMore: false,
})
```

An empty page with `status: 'empty'`, `hasMore: true`, and `advance: 'next'` is nonterminal and does not mean the search has no matches. It advances pagination; only an exhausted response establishes terminal absence of results.


### React usage

The React `SelectHandle` ref forwards both methods with full types:

```tsx
import { useRef } from 'react';
import { Select } from '@smilodon/react';
import type { SelectHandle, SelectItem } from '@smilodon/react';

function ReferenceList() {
  const ref = useRef<SelectHandle>(null);
  const revision = useRef(0);

  async function onLocaleChange(locale: string) {
    await ref.current?.refreshItemPresentation(
      (record) => {
        const label = dictionary[locale][String(record.value)];
        if (label === undefined) return { error: `missing ${locale}` };
        return label === record.label ? { unchanged: true } : { item: { ...(record.item as { value: string | number; label: string }), label } };
      },
      { revision: ++revision.current },
    );
  }

  return (
    <Select
      ref={ref}
      items={initialPage}
      multiple
      infiniteScroll
      pageSize={20}
      config={{ dataLoading: { protocol: 'acknowledged', searchMode: 'local' } }}
    />
  );
}
```

A complete, runnable mock is in
[`packages/react/examples/LocalePresentationExample.tsx`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/examples/LocalePresentationExample.tsx).
It is a **mock** localization runtime (not a production translation runtime such
as Rooyan RLE); it demonstrates the integration contract: stable item identity,
an app-owned resolver, a monotonic revision, an explicit `replaceDataSet` seed,
and a disposable locale subscription.

> Note: `Select` reconciles `items`/`groupedItems` props through `setItems`. Do
> not drive a locale switch through a changing `items` prop under acknowledged
> pagination — use the ref's `refreshItemPresentation`.

---


### Remote cursor search with cancellation and failures

This illustrative component handles remote search and load-more requests through one host function. It sends the exact query (including an empty string), passes page/cursor position and fetch limit to the server, echoes request identity on completion, aborts cancelled requests, and reports failures without an automatic retry.

```tsx
import { useEffect, useRef } from 'react'
import {
  Select,
  type DataRequest,
  type DataRequestCompletion,
  type SelectHandle,
  type SelectItem,
} from '@smilodon/react'

type SearchPage = {
  items: SelectItem[]
  hasMore: boolean
  nextCursor?: string | number
}

export function RemoteSelect() {
  const selectRef = useRef<SelectHandle>(null)
  const controllers = useRef(new Map<string, AbortController>())

  useEffect(() => () => {
    for (const controller of controllers.current.values()) controller.abort()
    controllers.current.clear()
  }, [])

  async function load(request: DataRequest) {
    const controller = new AbortController()
    controllers.current.set(request.requestId, controller)

    try {
      const params = new URLSearchParams({ q: request.query, limit: String(request.fetchLimit) })
      if (request.position.mode === 'page') {
        params.set('page', String(request.position.page))
      } else if (request.position.cursor !== undefined) {
        params.set('cursor', String(request.position.cursor))
      }

      const response = await fetch(`/api/options?${params}`, { signal: controller.signal })
      if (!response.ok) throw new Error(`Search failed: ${response.status}`)

      const page = await response.json() as SearchPage
      if (!Array.isArray(page.items) || typeof page.hasMore !== 'boolean') {
        throw new Error('The options endpoint returned an invalid page.')
      }
      if (request.position.mode === 'cursor' && page.hasMore && page.nextCursor === undefined) {
        throw new Error('A non-terminal cursor page must include nextCursor.')
      }

      const completion: DataRequestCompletion = page.hasMore
        ? {
            requestId: request.requestId,
            queryGeneration: request.queryGeneration,
            status: 'succeeded',
            items: page.items,
            hasMore: true,
            ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }),
          }
        : {
            requestId: request.requestId,
            queryGeneration: request.queryGeneration,
            status: 'exhausted',
            items: page.items,
            hasMore: false,
          }

      const result = selectRef.current?.completeDataRequest(completion)
      if (result !== 'accepted') {
        // Stale, unknown, invalid, or resource-limited completions are not projected.
        console.info('Response not accepted:', result)
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        selectRef.current?.completeDataRequest({
          requestId: request.requestId,
          queryGeneration: request.queryGeneration,
          status: 'failed',
          error: { message: error instanceof Error ? error.message : String(error), retryable: true },
        })
      }
    } finally {
      controllers.current.delete(request.requestId)
    }
  }

  return (
    <Select
      ref={selectRef}
      searchable
      config={{
        dataLoading: {
          protocol: 'acknowledged',
          searchMode: 'remote',
          paginationMode: 'cursor',
          fetchLimit: 25,
        },
      }}
      onSearch={(_query, _results, _count, request) => {
        if (request) void load(request)
      }}
      onLoadMore={(_page, request) => {
        if (request) void load(request)
      }}
      onDataRequestCancel={({ requestId }) => {
        controllers.current.get(requestId)?.abort()
        controllers.current.delete(requestId)
      }}
      onDataProjection={(detail) => {
        if (detail.status === 'failed') console.error(detail.error.message)
      }}
      onDataLoadingConfigError={({ issues }) => {
        console.error('Rejected data-loading config:', issues)
      }}
    />
  )
}
```

The coordinator rejects stale responses by request ID and query generation; the host should still abort cancelled network work to save resources. An accepted response does not mean projection is finished: observe `onDataProjection` for the projection result. A failed request remains failed until a new explicit request is made; the sample deliberately does not retry automatically.


## 08 Styling and design-system engineering

Core exposes a shared style vocabulary. Each adapter has its own mechanism for forwarding configuration, host classes or CSS variables. The native WebView path requires a serialized style map and does not share the parent native stylesheet cascade. The following Core examples and token inventory provide a common reference; adapter-specific examples remain in the corresponding guides.


### Styling and design-system integration

The internal component uses Shadow DOM. Ordinary document selectors cannot arbitrarily traverse it. Use inherited CSS custom properties first, exported parts for structural styling, and `config.styles` for per-instance overrides.

For the following CSS examples, put the control inside a wrapper with class `catalog` and use a **global** stylesheet (or an appropriate global escape in scoped CSS). This works by selecting the actual `<enhanced-select>` host, including the host inside Angular’s wrapper. Avoid styling internals with unsupported shadow-piercing selectors.

```html
<div class="catalog">
  <!-- Mount the package-specific Select here. -->
</div>
```


```css
.catalog {
  max-width: 32rem;
  min-width: 0;
}
.catalog enhanced-select {
  --select-width: 100%;
  --select-accent: #1d4ed8;
  --select-border-focus: #1d4ed8;
}
```

#### Styling layers

| Layer | Scope | Recommended use |
| --- | --- | --- |
| Outer layout | Application / native wrapper | Width, margin, grid, screen layout |
| CSS tokens | Core host | Palette, spacing, typography, states and motion |
| `config.styles` | Component instance | Part-specific runtime style objects |
| Exported Shadow parts | Browser stylesheet | Internal structural customization |
| Renderer/slot | Supported adapter surface | Custom option content or state content |

#### Dark mode and design-system boundaries

Core's default stylesheet recognizes dark-mode markers on the host or its ancestors, including `.dark-mode`, `.dark`, and `data-theme="dark"` (the `.dark` selector is an ancestor selector). Keep the theme marker in application state and scope overrides to the desired instance.

```html
<div class="catalog dark-mode" data-theme="dark">
  <!-- Mount the package-specific Select here. -->
</div>
```

```css
.catalog[data-theme="dark"] enhanced-select {
  --select-dark-bg: #172033;
  --select-dark-text: #f1f5f9;
  --select-dark-border: #64748b;
  --select-dark-dropdown-bg: #172033;
  --select-accent: #a5b4fc;
  --select-border-focus: #a5b4fc;
}
```

Removing the marker restores the stylesheet's ordinary light defaults, subject to your own remaining overrides. Do not rely on an undocumented automatic OS-theme listener. Test focus, disabled/selected states, chip removal and both open and closed views. The default theme implementation lives in `packages/core/src/components/enhanced/default-styles.ts`.

#### Mapping option states to classes

```ts
select.classMap = { selected: "catalog-selected", active: "catalog-active", disabled: "catalog-disabled" };
```

`classMap` assigns additional class names to stateful internal nodes. It is not a CSS injection mechanism. A document-level `.catalog-selected` rule cannot penetrate a shadow root by itself; prefer the published tokens and parts for consumer styling. Inspect the state classes in browser DevTools. The mapping should never replace selection state or accessibility semantics.

#### Design recipes

##### Neutral enterprise palette


```css
.catalog enhanced-select {
  --select-accent: #2454a6;
  --select-surface: #ffffff;
  --select-text: #1f2937;
  --select-border: #cbd5e1;
  --select-border-focus: #2454a6;
  --select-radius-md: 8px;
}
```

**Verification:** Check resting and focused contrast on light surfaces.

##### Compact table filter


```css
.catalog enhanced-select {
  --select-input-padding: 6px 10px;
  --select-option-padding: 6px 10px;
  --select-badge-min-height: 22px;
  --select-badge-font-size: 12px;
  --select-option-font-size: 13px;
}
```

**Verification:** Check pointer target sizes; do not make a touch control too small.

##### Large touch-friendly field


```css
.catalog enhanced-select {
  --select-input-min-height: 48px;
  --select-input-font-size: 16px;
  --select-badge-remove-size: 24px;
}
```

**Verification:** Test touch selection and chip removal without accidental dismissal.

##### Focus and high contrast


```css
.catalog enhanced-select {
  --select-border-focus: #1d4ed8;
  --select-shadow-focus: 0 0 0 3px rgba(29,78,216,.25);
  --select-option-active-bg: #dbeafe;
  --select-option-active-color: #172554;
}
```

**Verification:** Navigate with keyboard; inspect focus visibility, selected contrast and high-contrast OS mode.

##### Chip pill system


```css
.catalog enhanced-select {
  --select-badge-bg: #e0e7ff;
  --select-badge-color: #312e81;
  --select-badge-border: 1px solid #a5b4fc;
  --select-badge-border-radius: 999px;
  --select-badge-gap: 8px;
  --select-badge-padding: 5px 10px;
}
```

**Verification:** Select several long labels and verify clipping and accessible removal.

##### Rectangular tag system


```css
.catalog enhanced-select {
  --select-badge-border-radius: 4px;
  --select-badge-bg: #f1f5f9;
  --select-badge-color: #0f172a;
  --select-badge-border: 1px solid #cbd5e1;
  --select-badge-shadow: none;
}
```

**Verification:** Inspect pressed, hover and active states; keep text readable.

##### Chip microinteractions


```css
.catalog enhanced-select {
  --select-badge-hover-transform: none;
  --select-badge-active-transform: none;
  --select-badge-enter-animation: none;
  --select-badge-exit-animation: none;
  --select-badge-hover-bg: #c7d2fe;
}
```

**Verification:** Add/remove at both ends of a horizontal chip list; validate reduced-motion.

##### Dropdown elevation and bounds


```css
.catalog enhanced-select {
  --select-dropdown-bg: #ffffff;
  --select-dropdown-border: 1px solid #94a3b8;
  --select-dropdown-border-radius: 12px;
  --select-dropdown-shadow: 0 12px 30px rgba(15,23,42,.16);
  --select-dropdown-max-height: 300px;
}
```

**Verification:** Inspect top/bottom placement and ancestors with overflow constraints.

##### Selected option emphasis


```css
.catalog enhanced-select {
  --select-option-selected-bg: #dbeafe;
  --select-option-selected-color: #172554;
  --select-option-hover-bg: #f1f5f9;
  --select-option-active-bg: #bfdbfe;
}
```

**Verification:** Compare selected-only, active-only and selected+active cases.

##### Group header hierarchy


```css
.catalog enhanced-select {
  --select-group-header-bg: #f1f5f9;
  --select-group-header-color: #334155;
  --select-group-header-font-size: 12px;
  --select-group-header-text-align: start;
}
```

**Verification:** Verify group headers are not selectable and retain grouping after selected-first ordering.

##### Centered input and rows


```css
.catalog enhanced-select {
  --select-input-text-align: center;
  --select-option-text-align: center;
  --select-group-header-text-align: center;
  --select-input-justify-content: center;
}
```

**Verification:** Check the closed selection, open options and wrapped chips.

##### Quiet animation


```css
.catalog enhanced-select {
  --select-transition-fast: 0ms;
  --select-transition-smooth: 0ms;
  --select-transition-bounce: 0ms;
  --select-badge-enter-animation: none;
  --select-badge-exit-animation: none;
}
```

**Verification:** Open and close repeatedly; ensure motion reduction does not leave hidden hit targets.

##### Clear control affordance


```css
.catalog enhanced-select {
  --select-clear-button-size: 28px;
  --select-clear-button-color: #334155;
  --select-clear-button-hover-color: #991b1b;
}
```

**Verification:** Test with only search, only selection, both and neither.

##### Muted empty state


```css
.catalog enhanced-select {
  --select-empty-color: #475569;
  --select-searching-color: #334155;
}
```

**Verification:** Verify that empty and pending are distinguishable; do not use color alone.

#### Exported Shadow parts

The following recipes target documented Core parts in browser contexts. Keep state color and focus visible.

```css
.catalog enhanced-select::part(button) { border-radius: 8px; }
.catalog enhanced-select::part(input) { font-variant-numeric: tabular-nums; }
.catalog enhanced-select::part(listbox) { box-shadow: 0 8px 24px #0f172a22; }
.catalog enhanced-select::part(option) { padding-inline: 12px; }
.catalog enhanced-select::part(option):hover { background: #f1f5f9; }
.catalog enhanced-select::part(group-header) { font-weight: 700; }
.catalog enhanced-select::part(chip) { border-radius: 6px; }
.catalog enhanced-select::part(chip-label) { font-weight: 500; }
.catalog enhanced-select::part(chip-remove) { color: #334155; }
.catalog enhanced-select::part(clear-button) { border-radius: 4px; }
.catalog enhanced-select::part(clear-icon) { font-weight: 600; }
.catalog enhanced-select::part(arrow) { color: #334155; }
.catalog enhanced-select::part(no-results) { color: #475569; }
.catalog enhanced-select::part(loading) { color: #334155; }
```

A `::part` selector can use supported pseudo-classes; do not append an arbitrary internal class after `::part()` or assume document CSS can reach every shadow descendant.

#### Framework CSS integration

Use Tailwind utilities / Bootstrap grid / Material UI layout on the outer wrapper and map your design system into the tokens below. In Tailwind, static utility classes must be present in content scanning; class mirroring and CSP need explicit verification. For a Vue scoped style use `:global(...)` or an unscoped stylesheet; for Svelte use `:global(...)`; Angular emulated encapsulation may not match the inner host, so place internal-host rules in global `styles.css`.


```html
<div class="catalog w-full max-w-lg">
  <!-- Framework Select mounts here. -->
</div>
```


```css
.catalog enhanced-select {
  --select-accent: var(--app-primary, #2563eb);
  --select-surface: var(--app-surface, #fff);
  --select-text: var(--app-on-surface, #0f172a);
  --select-border: var(--app-outline, #cbd5e1);
}
```

#### Complete documented token catalog

**330 distinct documented token names** matched the supplied Core implementation. Defaults shown are the documented stylesheet defaults/fallbacks, not necessarily computed styles after a theme or runtime patch. See [`docs/STYLING-TOKENS.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/STYLING-TOKENS.md) and [`packages/core/src/components/enhanced/default-styles.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/default-styles.ts).

##### Core theme

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-width` | `100%` | layout | Host width. |
| `--select-height` | `auto` | layout | Host height. |
| `--select-font-family` | `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` | font | Component font stack. |
| `--select-primary` | `#1a1a2e` | color | Reserved primary palette anchor. |
| `--select-primary-light` | `#16213e` | color | Secondary dark accent used in gradients. |
| `--select-accent` | `#0f3460` | color | Main interactive accent. |
| `--select-accent-hover` | `#e94560` | color | Hover and destructive accent. |
| `--select-surface` | `#ffffff` | color | Base surface color. |
| `--select-surface-elevated` | `#fafbfc` | color | Elevated surface color for hover/active layers. |
| `--select-border` | `#e1e5eb` | color | Shared border and divider color. |
| `--select-border-focus` | `#0f3460` | color | Focused border color. |
| `--select-text` | `#1a1a2e` | color | Primary text color. |
| `--select-text-muted` | `#6b7280` | color | Muted text and icon color. |
| `--select-text-placeholder` | `#9ca3af` | color | Placeholder text color. |
| `--select-shadow-sm` | `0 1px 2px rgba(0, 0, 0, 0.04)` | shadow | Low-elevation shadow. |
| `--select-shadow-md` | `0 4px 12px rgba(0, 0, 0, 0.08)` | shadow | Medium-elevation shadow. |
| `--select-shadow-lg` | `0 8px 24px rgba(0, 0, 0, 0.12)` | shadow | Floating panel shadow. |
| `--select-shadow-focus` | `0 0 0 3px rgba(15, 52, 96, 0.12)` | shadow | Focus glow. |
| `--select-radius-sm` | `6px` | radius | Small radius. |
| `--select-radius-md` | `10px` | radius | Medium radius. |
| `--select-radius-lg` | `14px` | radius | Large radius. |
| `--select-transition-fast` | `150ms cubic-bezier(0.4, 0, 0.2, 1)` | timing | Fast transition timing. |
| `--select-transition-smooth` | `250ms cubic-bezier(0.4, 0, 0.2, 1)` | timing | Smooth transition timing. |
| `--select-transition-bounce` | `350ms cubic-bezier(0.34, 1.56, 0.64, 1)` | timing | Springy interaction timing. |

##### Selection badges / chips

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-badge-gap` | `6px` | spacing | Space between badge label and remove control. |
| `--select-badge-width` | `auto` | size | Explicit badge width. |
| `--select-badge-min-width` | `0` | size | Minimum badge width. |
| `--select-badge-height` | `auto` | size | Explicit badge height. |
| `--select-badge-min-height` | `26px` | size | Minimum badge height. |
| `--select-badge-padding` | `4px 10px 4px 12px` | spacing | Badge interior spacing. |
| `--select-badge-margin` | `3px` | spacing | Outer badge spacing in wrapped layouts. |
| `--select-badge-bg` | `linear-gradient(135deg, var(--select-accent) 0%, var(--select-primary-light) 100%)` | paint | Badge background. |
| `--select-badge-dark-bg` | `linear-gradient(135deg, var(--select-accent) 0%, #4f46e5 100%)` | paint | Dark-theme badge background. |
| `--select-badge-color` | `#ffffff` | color | Badge text color. |
| `--select-badge-border` | `none` | border | Badge border. |
| `--select-badge-border-radius` | `999px` | radius | Badge pill radius. |
| `--select-badge-shadow` | `var(--select-shadow-sm), inset 0 1px 0 rgba(255, 255, 255, 0.1)` | shadow | Badge resting shadow. |
| `--select-badge-hover-shadow` | `var(--select-shadow-md), inset 0 1px 0 rgba(255, 255, 255, 0.15)` | shadow | Badge hover shadow. |
| `--select-badge-font-size` | `13px` | typography | Badge text size. |
| `--select-badge-font-weight` | `500` | typography | Badge text weight. |
| `--select-badge-line-height` | `1.2` | typography | Badge line height. |
| `--select-badge-letter-spacing` | `0.01em` | typography | Badge text tracking. |
| `--select-badge-max-width` | `100%` | size | Maximum badge width before truncation. |
| `--select-badge-animation` | `badgeEnter 300ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards` | animation | Badge entry motion. |
| `--select-badge-enter-animation` | Falls back to `--select-badge-animation` | animation | Independent chip entry animation shorthand; built-in `badgeEnter` is available inside Core's Shadow DOM. |
| `--select-badge-exit-animation` | `none` | animation | Opt-in chip exit animation shorthand; use built-in `badgeExit` or the documented `::part(chip-exiting)` path for consumer keyframes. |
| `--select-badge-enter-from-opacity` | `0` | opacity | Badge entry start opacity. |
| `--select-badge-enter-from-transform` | `scale(0.8) translateY(-4px)` | transform | Badge entry start transform. |
| `--select-badge-enter-to-opacity` | `1` | opacity | Badge entry end opacity. |
| `--select-badge-enter-to-transform` | `scale(1) translateY(0)` | transform | Badge entry end transform. |
| `--select-badge-exit-from-opacity` | `1` | opacity | Built-in exit start opacity. |
| `--select-badge-exit-from-transform` | `scale(1) translateY(0)` | transform | Built-in exit start transform. |
| `--select-badge-exit-to-opacity` | `0` | opacity | Built-in exit end opacity. |
| `--select-badge-exit-to-transform` | `scale(0.8) translateY(-4px)` | transform | Built-in exit end transform. |
| `--select-badge-hover-transform` | `scale(1.02)` | transform | Badge hover transform. |
| `--select-badge-hover-bg` | `var(--select-badge-bg)` | color | Badge hover background. |
| `--select-badge-hover-color` | `var(--select-badge-color)` | color | Badge hover text color. |
| `--select-badge-hover-border` | `var(--select-badge-border)` | border | Badge hover border. |
| `--select-badge-active-bg` | `var(--select-badge-hover-bg)` | color | Badge pressed background. |
| `--select-badge-active-color` | `var(--select-badge-hover-color)` | color | Badge pressed text color. |
| `--select-badge-active-border` | `var(--select-badge-hover-border)` | border | Badge pressed border. |
| `--select-badge-active-shadow` | `var(--select-badge-hover-shadow)` | shadow | Badge pressed shadow. |
| `--select-badge-active-transform` | `scale(0.98)` | transform | Badge pressed transform. |
| `--select-badge-label-color` | `inherit` | color | Badge label text color. |
| `--select-badge-label-font-size` | `inherit` | typography | Badge label font size. |
| `--select-badge-label-font-weight` | `inherit` | typography | Badge label font weight. |
| `--select-badge-label-line-height` | `var(--select-badge-line-height)` | typography | Badge label line height. |
| `--select-badge-label-letter-spacing` | `inherit` | typography | Badge label letter spacing. |
| `--select-badge-label-text-align` | `start` | layout | Badge label alignment. |

##### Badge remove control

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-badge-remove-size` | `18px` | size | Remove button size. |
| `--select-badge-remove-min-width` | `var(--select-badge-remove-size)` | size | Minimum remove button width. |
| `--select-badge-remove-min-height` | `var(--select-badge-remove-size)` | size | Minimum remove button height. |
| `--select-badge-remove-icon-size` | `10px` | size | Remove icon wrapper size for text or SVG icons. |
| `--select-badge-remove-margin-left` | `2px` | spacing | Gap before remove button. |
| `--select-badge-remove-bg` | `rgba(255, 255, 255, 0.2)` | color | Remove button background. |
| `--select-badge-remove-border` | `none` | border | Remove button border. |
| `--select-badge-remove-radius` | `50%` | radius | Remove button shape. |
| `--select-badge-remove-color` | `#ffffff` | color | Remove icon/text color. |
| `--select-badge-remove-font-size` | `11px` | typography | Remove icon/text size. |
| `--select-badge-remove-font-weight` | `600` | typography | Remove icon/text weight. |
| `--select-badge-remove-hover-bg` | `rgba(233, 69, 96, 0.9)` | color | Remove button hover background. |
| `--select-badge-remove-hover-color` | `var(--select-badge-remove-color)` | color | Remove button hover icon/text color. |
| `--select-badge-remove-hover-border` | `var(--select-badge-remove-border)` | border | Remove button hover border. |
| `--select-badge-remove-hover-shadow` | `none` | shadow | Remove button hover shadow. |
| `--select-badge-remove-hover-transform` | `scale(1.15) rotate(90deg)` | transform | Remove button hover motion. |
| `--select-badge-remove-focus-outline` | `2px solid rgba(255, 255, 255, 0.5)` | outline | Keyboard focus outline. |
| `--select-badge-remove-focus-offset` | `1px` | spacing | Focus outline offset. |
| `--select-badge-remove-active-bg` | `var(--select-badge-remove-hover-bg)` | color | Remove button pressed background. |
| `--select-badge-remove-active-color` | `var(--select-badge-remove-hover-color)` | color | Remove button pressed icon/text color. |
| `--select-badge-remove-active-border` | `var(--select-badge-remove-hover-border)` | border | Remove button pressed border. |
| `--select-badge-remove-active-shadow` | `var(--select-badge-remove-hover-shadow)` | shadow | Remove button pressed shadow. |
| `--select-badge-remove-active-transform` | `scale(0.95) rotate(90deg)` | transform | Remove button pressed motion. |

##### Input shell and text field

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-input-gap` | `6px` | spacing | Gap between inline content in the shell. |
| `--select-input-padding` | `10px 52px 10px 14px` | spacing | Standard input shell padding. |
| `--select-input-padding-with-clear` | `10px 84px 10px 14px` | spacing | Shell padding when the clear control is shown. |
| `--select-input-content-padding` | `0` (single-select); mode-specific in multi-select | spacing | Padding on the inner content wrapper that contains the selected label, chips, and search input. In wrap/vertical multi-select, the unset value preserves the 12px inline-end action gap; in horizontal mode it preserves zero padding. An explicit value replaces the complete mode fallback. This does not style the outer input shell. |
| `--select-input-height` | `auto` | layout | Shell height. |
| `--select-input-min-height` | `48px` | size | Minimum shell height. |
| `--select-input-max-height` | `160px` | size | Maximum shell height before internal scroll. |
| `--select-input-overflow-y` | `auto` | layout | Vertical overflow behavior. |
| `--select-input-bg` | `var(--select-surface)` | color | Shell background. |
| `--select-input-border` | `1.5px solid var(--select-border)` | border | Shell border. |
| `--select-input-border-radius` | `var(--select-radius-md)` | radius | Shell radius. |
| `--select-input-hover-border` | `var(--select-border-focus)` | color | Hover border color. |
| `--select-input-hover-shadow` | `var(--select-shadow-sm), 0 0 0 1px rgba(15, 52, 96, 0.05)` | shadow | Hover shadow. |
| `--select-input-focus-border` | `var(--select-border-focus)` | color | Focus border color. |
| `--select-input-width` | `100%` | layout | Input width in single-select mode. |
| `--select-input-min-width` | `0` | size | Minimum text input width. |
| `--select-multi-input-min-width` | `96px` | size | Minimum text input width in multi-select mode. |
| `--select-multi-input-max-height` | `160px` | size | Maximum visible height of the selected-chip area in multi-select mode. |
| `--select-multi-input-overflow-x` | `hidden` | layout | Horizontal overflow behavior for the multi-select chip area. |
| `--select-multi-input-overflow-y` | `auto` | layout | Vertical overflow behavior for the multi-select chip area. |
| `--select-multi-input-flex-wrap` | `wrap` | layout | Wrapping behavior for selected chips in multi-select mode. |
| `--select-multi-input-align-content` | `flex-start` | layout | Cross-row alignment for wrapped multi-select chips. |
| `--select-multi-input-horizontal-input-flex` | `0 0 var(--select-multi-input-min-width)` | layout | Search-input flex basis in horizontal chip-scroll mode. |
| `--select-multi-input-horizontal-padding-block` | `0px` | spacing | Vertical shell padding in fixed-height horizontal chip-scroll mode, independent of RTL/LTR arrow and clear-control inline offsets. The default leaves room for the chip border. |
| `--select-multi-input-horizontal-cursor` | `grab` | cursor | Cursor shown in horizontal drag-scroll mode. |
| `--select-multi-input-horizontal-active-cursor` | `grabbing` | cursor | Cursor shown while dragging in horizontal chip-scroll mode. |
| `--select-multi-separator-inset-block` | `10px` | spacing | Top and bottom inset for the separator line when the multi-select shell grows taller. |
| `--select-multi-action-surface-bg` | `var(--select-input-bg)` | color | Background used to protect the right-side action area in horizontal chip-scroll mode. |
| `--select-multi-action-divider` | `1px solid var(--select-border)` | border | Divider used between horizontal chip content and the right-side action area. |
| `--select-input-align-items` | `center` | layout | Cross-axis alignment for content inside the input shell. |
| `--select-input-align-content` | `center` | layout | Wrapped-row alignment inside the input shell. |
| `--select-input-align-self` | `center` | layout | Alignment of the actual text input within the shell. |
| `--select-input-justify-content` | `flex-start` | layout | Horizontal alignment strategy for the visible selection row. |
| `--select-input-text-align` | `start` | typography | Text alignment for the visible selected value inside the input shell. |
| `--select-input-padding-rtl` | `10px 14px 10px 52px` | spacing | Input shell padding override for RTL layout. |
| `--select-input-padding-with-clear-rtl` | `10px 14px 10px 84px` | spacing | Input shell padding override for RTL layout when the clear control is visible. |
| `--select-input-field-padding` | `0` | spacing | Actual text input padding. |
| `--select-input-font-size` | `15px` | typography | Input text size. |
| `--select-input-font-family` | `inherit` | typography | Input text family. |
| `--select-input-font-style` | `normal` | typography | Input text style. |
| `--select-input-line-height` | `1.5` | typography | Input text line height. |
| `--select-input-font-weight` | `450` | typography | Input text weight. |
| `--select-input-letter-spacing` | `0.01em` | typography | Input text tracking. |
| `--select-input-color` | `var(--select-text)` | color | Input text color. |
| `--select-input-placeholder-color` | `var(--select-text-placeholder)` | color | Placeholder color. |
| `--select-disabled-bg` | `#f5f5f5` | color | Disabled input background. |
| `--select-input-disabled-opacity` | `0.6` | opacity | Disabled input opacity. |

##### Arrow, separator, and clear control

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-separator-position` | `var(--select-arrow-width)` | spacing | Separator offset from the right edge; defaults to the arrow hit-area width. |
| `--select-separator-width` | `1px` | size | Separator width. |
| `--select-separator-height` | `50%` | size | Separator height. |
| `--select-separator-bg` | `linear-gradient(to bottom, transparent 0%, var(--select-border) 20%, var(--select-border) 80%, transparent 100%)` | paint | Separator background. |
| `--select-separator-dark-bg` | `linear-gradient(to bottom, transparent 0%, var(--select-border) 20%, var(--select-border) 80%, transparent 100%)` | paint | Dark-theme separator background. |
| `--select-separator-opacity` | `0.6` | opacity | Separator resting opacity. |
| `--select-separator-active-opacity` | `1` | opacity | Separator hover/focus opacity. |
| `--select-separator-position-with-clear` | `calc(var(--select-arrow-right-with-clear) + var(--select-arrow-width))` | spacing | Separator offset when clear control is visible. |
| `--select-arrow-width` | `42px` | size | Arrow hit area width. |
| `--select-arrow-height` | `auto` | layout | Arrow container height. |
| `--select-dropdown-arrow-container-padding` | `0` | spacing | Padding inside the dropdown arrow container; accepts CSS one-to-four-value `padding` shorthand. |
| `--select-arrow-container-position` | `absolute` | layout | CSS `position` for the dropdown arrow container. `static` and `relative` change its participation in the input shell's flex layout. When inherited from an ancestor, changing that ancestor's class or inline style updates the flow-spacing state while the select is connected. |
| `--select-input-padding-rtl-flow` | `10px 14px 10px 10px` | spacing | RTL input-shell padding when the arrow position is `static` or `relative`; prevents reserving the arrow's width twice. Falls back to `--select-input-padding-rtl` when that token is explicitly set. |
| `--select-input-padding-with-clear-rtl-flow` | `10px 14px 10px 14px` | spacing | RTL input-shell padding with a visible clear control when the arrow is in flow. Falls back to `--select-input-padding-with-clear-rtl` when explicitly set. |
| `--select-arrow-border-radius` | `0 var(--select-radius-md) var(--select-radius-md) 0` | radius | Arrow-side corner radius. |
| `--select-arrow-border-radius-rtl` | `var(--select-radius-md) 0 0 var(--select-radius-md)` | radius | Arrow-side corner radius in RTL layout. |
| `--select-arrow-size` | `18px` | size | Arrow icon size. |
| `--select-arrow-color` | `var(--select-text-muted)` | color | Arrow icon color. |
| `--select-arrow-stroke-width` | `1.5` | size | Arrow icon stroke width. |
| `--select-arrow-hover-bg` | `rgba(15, 52, 96, 0.05)` | color | Arrow hover background. |
| `--select-arrow-hover-color` | `var(--select-accent)` | color | Arrow hover color. |
| `--select-arrow-open-transform` | `rotate(180deg)` | transform | Open-state arrow transform. |
| `--select-arrow-right-with-clear` | `34px` | spacing | Arrow offset when clear control is present. |
| `--select-clear-button-right` | `8px` | spacing | Clear button offset from the right. |
| `--select-clear-button-size` | `26px` | size | Clear button size. |
| `--select-clear-button-border` | `none` | border | Clear button border. |
| `--select-clear-button-radius` | `50%` | radius | Clear button radius. |
| `--select-clear-button-bg` | `transparent` | color | Clear button background. |
| `--select-clear-button-color` | `var(--select-text-muted)` | color | Clear button icon color. |
| `--select-clear-button-hover-bg` | `rgba(233, 69, 96, 0.1)` | color | Clear button hover background. |
| `--select-clear-button-hover-color` | `var(--select-accent-hover)` | color | Clear button hover color. |
| `--select-clear-button-hover-transform` | `translateY(-50%) scale(1.1)` | transform | Clear button hover motion. |
| `--select-clear-button-active-transform` | `translateY(-50%) scale(0.95)` | transform | Clear button pressed motion. |
| `--select-clear-button-focus-outline` | `2px solid var(--select-border-focus)` | outline | Clear button focus outline. |
| `--select-clear-button-focus-offset` | `2px` | spacing | Clear button outline offset. |
| `--select-clear-icon-size` | `14px` | size | Clear icon size. |

##### Dropdown and scrolling surface

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-host-z-index` | `auto` | layout | Base stacking level of the host custom element. |
| `--select-host-open-z-index` | `var(--select-dropdown-z-index)` | layout | Host stacking level while the dropdown is open. |
| `--select-ancestor-open-z-index` | `var(--select-host-open-z-index)` | layout | Temporary stacking level applied to lifted ancestor stacking contexts while the dropdown is open. |
| `--select-dropdown-top` | `calc(100% + 6px)` | layout | Dropdown offset below the shell. |
| `--select-dropdown-bottom` | `calc(100% + 6px)` | layout | Dropdown offset above the shell when top placement is active. |
| `--select-dropdown-max-height` | `320px` | size | Dropdown max height. |
| `--select-dropdown-bg` | `var(--select-surface)` | color | Dropdown background. |
| `--select-dropdown-border` | `var(--select-border)` | color | Dropdown border color only. Keep this token color-only; set width and style with the tokens below. |
| `--select-dropdown-border-width` | `1px` | size | Dropdown border width; set to `0` to remove the visible border. |
| `--select-dropdown-border-style` | `solid` | border | Dropdown border style, for example `solid`, `dashed`, `dotted`, or `none` (`none` removes the border without reserving its width). |
| `--select-dropdown-border-radius` | `var(--select-radius-lg)` | radius | Dropdown radius. |
| `--select-dropdown-shadow` | `var(--select-shadow-lg)` | shadow | Dropdown shadow. |
| `--select-dropdown-padding` | `6px` | spacing | Outer spacing between the dropdown edge and option rows when `--select-options-padding` is not set. |
| `--select-dropdown-z-index` | `1000` | layout | Dropdown stacking order. |
| `--select-dropdown-scroll-behavior` | `smooth` | layout | Dropdown scroll behavior. |
| `--select-dropdown-transform-origin` | `top center` | layout | Dropdown transform origin. |
| `--select-dropdown-top-transform-origin` | `bottom center` | layout | Dropdown transform origin when top placement is active. |
| `--select-dropdown-animation` | `dropdownEnter 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards` | animation | Dropdown enter animation. |
| `--select-dropdown-enter-from-opacity` | `0` | opacity | Dropdown entry start opacity. |
| `--select-dropdown-enter-from-transform` | `translateY(-8px) scale(0.98)` | transform | Dropdown entry start transform. |
| `--select-dropdown-top-enter-from-transform` | `translateY(8px) scale(0.98)` | transform | Dropdown entry start transform when top placement is active. |
| `--select-dropdown-enter-to-opacity` | `1` | opacity | Dropdown entry end opacity. |
| `--select-dropdown-enter-to-transform` | `translateY(0) scale(1)` | transform | Dropdown entry end transform. |
| `--select-options-max-height` | `320px` | size | Internal options scroller max height. |
| `--select-options-padding` | `6px` | spacing | Options container padding. |
| `--select-options-bg` | `var(--select-surface)` | color | Options container background. |
| `--select-scrollbar-width` | `6px` | size | WebKit scrollbar width. |
| `--select-scrollbar-thumb-radius` | `3px` | radius | WebKit scrollbar thumb radius. |

##### Group headers and options

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-group-header-padding` | `10px 12px 6px` | spacing | Group header padding. |
| `--select-group-header-margin` | `0` | spacing | Group header margin. |
| `--select-group-header-weight` | `600` | typography | Group header weight. |
| `--select-group-header-color` | `var(--select-text-muted)` | color | Group header text color. |
| `--select-group-header-bg` | `transparent` | color | Group header background. |
| `--select-group-header-text-align` | `start` | layout | Group header alignment follows the effective text direction (left in LTR, right in RTL); explicit `left`, `right`, and `center` values are supported. |
| `--select-group-header-position` | `sticky` | layout | Group-header positioning. |
| `--select-group-header-top` | `calc(var(--select-options-padding, 6px) * -1)` | layout | Sticky group-header offset. |
| `--select-group-header-z-index` | `100` | layout | Sticky group-header stacking level. |
| `--select-group-header-font-size` | `11px` | typography | Group header size. |
| `--select-group-header-text-transform` | `uppercase` | transform | Group header text casing. |
| `--select-group-header-letter-spacing` | `0.08em` | typography | Group header tracking. |
| `--select-group-header-border` | `none` | border | Group header border. |
| `--select-group-header-border-bottom` | `none` | border | Group header bottom border. |
| `--select-group-header-border-radius` | `0` | radius | Group header radius. |
| `--select-group-header-shadow` | `none` | shadow | Group header shadow. |
| `--select-group-header-separator-margin-top` | `8px` | spacing | Gap before later groups. |
| `--select-group-header-separator-padding-top` | `14px` | spacing | Extra top spacing before later groups without changing their own header padding. |
| `--select-group-header-separator-border-top` | `1px solid var(--select-border)` | border | Divider above later groups. |
| `--select-option-padding` | `10px 14px` | spacing | Option padding. |
| `--select-option-margin` | `2px 0` | spacing | Option spacing. |
| `--select-option-color` | `var(--select-text)` | color | Option text color. |
| `--select-option-bg` | `transparent` | color | Resting option background. |
| `--select-option-border` | `none` | border | Resting option border. |
| `--select-option-font-size` | `14px` | typography | Option text size. |
| `--select-option-font-weight` | `450` | typography | Resting option weight. |
| `--select-option-line-height` | `1.5` | typography | Option line height. |
| `--select-option-text-align` | `start` | typography | Text alignment for option labels in the dropdown. |
| `--select-option-z-index` | `auto` | layout | Stacking level for built-in option hosts and custom-rendered option roots. |
| `--select-option-border-radius` | `var(--select-radius-sm)` | radius | Option corner radius. |
| `--select-option-hover-bg` | `var(--select-surface-elevated)` | color | Option hover background. |
| `--select-option-hover-border` | `var(--select-option-border)` | border | Option hover border. |
| `--select-option-hover-border-bottom` | `var(--select-option-border-bottom)` | border | Option hover bottom border. |
| `--select-option-hover-color` | `var(--select-text)` | color | Option hover color. |
| `--select-option-hover-shadow` | `var(--select-option-shadow)` | shadow | Option hover shadow. |
| `--select-option-hover-transform` | `translateX(2px)` | transform | Option hover motion. |
| `--select-option-active-bg` | `var(--select-surface-elevated)` | color | Keyboard-active background. |
| `--select-option-active-color` | `var(--select-option-hover-color)` | color | Keyboard-active text color. |
| `--select-option-active-border` | `var(--select-option-hover-border)` | border | Keyboard-active border. |
| `--select-option-active-outline` | `2px solid rgba(15, 52, 96, 0.3)` | outline | Keyboard-active outline. |
| `--select-option-active-outline-offset` | `-2px` | spacing | Keyboard-active outline offset. |
| `--select-option-active-shadow` | `none` | shadow | Keyboard-active shadow. |
| `--select-option-active-transform` | `none` | transform | Keyboard-active transform. |
| `--select-option-selected-bg` | `linear-gradient(135deg, rgba(15, 52, 96, 0.08) 0%, rgba(15, 52, 96, 0.04) 100%)` | paint | Selected option background. |
| `--select-option-selected-border` | `var(--select-option-border)` | border | Selected option border. |
| `--select-option-selected-color` | `var(--select-accent)` | color | Selected option text color. |
| `--select-option-selected-weight` | `550` | typography | Selected option weight. |
| `--select-option-selected-hover-bg` | `linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)` | paint | Selected + hover background. |
| `--select-option-selected-hover-border` | `var(--select-option-selected-border)` | border | Selected + hover border. |
| `--select-option-selected-hover-color` | `var(--select-option-selected-color)` | color | Selected + hover text color. |
| `--select-option-selected-active-outline` | `2px solid rgba(15, 52, 96, 0.4)` | outline | Selected + active outline. |
| `--select-option-selected-active-outline-offset` | `-2px` | spacing | Selected + active outline offset. |
| `--select-option-pressed-bg` | `rgba(15, 52, 96, 0.08)` | color | Pressed option background. |
| `--select-option-pressed-transform` | `translateX(2px) scale(0.99)` | transform | Pressed motion for unselected options. |
| `--select-option-selected-pressed-transform` | `scale(0.99)` | transform | Pressed motion for selected options. |
| `--select-option-disabled-bg` | `var(--select-option-bg)` | color | Disabled option background. |
| `--select-option-disabled-color` | `var(--select-text-muted)` | color | Disabled option text color. |
| `--select-option-disabled-border` | `var(--select-option-border)` | border | Disabled option border. |
| `--select-option-disabled-border-bottom` | `var(--select-option-border-bottom)` | border | Disabled option bottom border. |
| `--select-option-disabled-opacity` | `0.5` | opacity | Disabled option opacity. |
| `--select-option-disabled-cursor` | `not-allowed` | cursor | Disabled option cursor. |

##### Selected indicator stripe

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-option-selected-indicator-left` | `0` | layout | Horizontal anchor for the selected stripe. |
| `--select-option-selected-indicator-right` | `var(--select-option-selected-indicator-left)` | layout | Horizontal anchor for the selected stripe in RTL layout. |
| `--select-option-selected-indicator-top` | `50%` | layout | Vertical anchor for the selected stripe. |
| `--select-option-selected-indicator-transform` | `translateY(-50%)` | transform | Centering transform for the selected stripe. |
| `--select-option-selected-indicator-width` | `3px` | size | Selected stripe width. |
| `--select-option-selected-indicator-height` | `60%` | size | Selected stripe height. |
| `--select-option-selected-indicator-bg` | `var(--select-accent)` | color | Selected stripe color. |
| `--select-option-selected-indicator-radius` | `0 2px 2px 0` | radius | Selected stripe radius. |
| `--select-option-selected-indicator-radius-rtl` | `2px 0 0 2px` | radius | Selected stripe radius in RTL layout. |
| `--select-option-selected-indicator-animation` | `selectedIndicator 200ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards` | animation | Selected stripe entry animation. |
| `--select-option-selected-indicator-from-height` | `0` | size | Selected stripe animation start height. |
| `--select-option-selected-indicator-to-height` | `60%` | size | Selected stripe animation end height. |
| `--select-option-selected-indicator-from-opacity` | `0` | opacity | Selected stripe animation start opacity. |
| `--select-option-selected-indicator-to-opacity` | `1` | opacity | Selected stripe animation end opacity. |

##### Buttons and feedback states

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-load-more-padding` | `12px` | spacing | Load-more container padding. |
| `--select-button-padding` | `10px 20px` | spacing | Load-more button padding. |
| `--select-button-border` | `1.5px solid var(--select-border)` | border | Load-more button border. |
| `--select-button-bg` | `transparent` | color | Load-more button background. |
| `--select-button-color` | `var(--select-accent)` | color | Load-more button text color. |
| `--select-button-border-radius` | `var(--select-radius-md)` | radius | Load-more button radius. |
| `--select-button-font-size` | `13px` | typography | Load-more button size. |
| `--select-button-font-weight` | `550` | typography | Load-more button weight. |
| `--select-button-letter-spacing` | `0.02em` | typography | Load-more button tracking. |
| `--select-button-hover-bg` | `var(--select-accent)` | color | Load-more button hover background. |
| `--select-button-hover-color` | `white` | color | Load-more button hover color. |
| `--select-button-hover-transform` | `translateY(-1px)` | transform | Load-more button hover motion. |
| `--select-button-active-transform` | `translateY(0) scale(0.98)` | transform | Load-more button pressed motion. |
| `--select-button-disabled-opacity` | `0.5` | opacity | Disabled load-more button opacity. |
| `--select-busy-padding` | `20px` | spacing | Busy state padding. |
| `--select-busy-color` | `var(--select-text-muted)` | color | Busy state text color. |
| `--select-busy-bg` | `transparent` | color | Busy state background. |
| `--select-busy-font-size` | `13px` | typography | Busy state text size. |
| `--select-loader-gap` | Falls back to the active state's gap token | spacing | Shared gap for busy and searching state containers. |
| `--select-loader-padding` | Falls back to the active state's padding token | spacing | Shared padding for busy and searching state containers. |
| `--select-loader-color` | Falls back to the active state's color token | color | Shared text color for busy and searching states. |
| `--select-loader-bg` | Falls back to the active state's background token | color | Shared background for busy and searching states. |
| `--select-loader-font-size` | Falls back to the active state's font-size token | typography | Shared text size for busy and searching states. |
| `--select-loader-text-align` | `center` | typography | Shared text alignment for busy and searching states. |
| `--select-loader-align-items` | `center` | layout | Cross-axis alignment for busy and searching state content. |
| `--select-loader-justify-content` | `center` | layout | Main-axis alignment for busy and searching state content. |
| `--select-spinner-size` | `22px` | size | Spinner diameter. |
| `--select-spinner-border` | `2px solid var(--select-border)` | border | Spinner ring border. |
| `--select-spinner-active-color` | `var(--select-accent)` | color | Spinner active segment color. |
| `--select-spinner-animation` | `spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite` | animation | Spinner motion. |
| `--select-empty-padding` | `32px 24px` | spacing | Empty-state padding. |
| `--select-empty-color` | `var(--select-text-muted)` | color | Empty-state text color. |
| `--select-empty-font-size` | `14px` | typography | Empty-state text size. |
| `--select-empty-bg` | `transparent` | color | Empty-state background. |
| `--select-empty-gap` | `8px` | spacing | Empty-state child gap. |
| `--select-searching-padding` | `32px 24px` | spacing | Searching-state padding. |
| `--select-searching-color` | `var(--select-accent)` | color | Searching-state text color. |
| `--select-searching-font-size` | `14px` | typography | Searching-state text size. |
| `--select-searching-bg` | `transparent` | color | Searching-state background. |
| `--select-searching-gap` | `8px` | spacing | Searching-state child gap. |
| `--select-searching-spinner-size` | `24px` | size | Searching indicator diameter. |
| `--select-searching-spinner-border` | `2px solid var(--select-border)` | border | Searching indicator ring border. |
| `--select-searching-spinner-active-color` | `var(--select-accent)` | color | Searching indicator active segment color. |
| `--select-searching-spinner-animation` | `var(--select-spinner-animation)` | animation | Searching indicator motion. |

##### Error, accessibility, and motion

| Token | Default / fallback | Type | Purpose |
| --- | --- | --- | --- |
| `--select-error-border` | `#e94560` | color | Invalid-state border color. |
| `--select-error-shadow` | `rgba(233, 69, 96, 0.15)` | color | Invalid-state focus glow color. |
| `--select-reduced-motion-duration` | `0.01ms` | timing | Reduced-motion duration override. |
| `--select-reduced-motion-iteration-count` | `1` | number | Reduced-motion animation iteration override. |
| `--select-high-contrast-indicator-width` | `4px` | size | High-contrast selected indicator width. |
| `--select-high-contrast-focus-outline-width` | `3px` | size | High-contrast focus outline width. |
| `--select-high-contrast-focus-outline-color` | `Highlight` | color | High-contrast focus outline color. |
| `--select-touch-target-min-height` | `44px` | size | Minimum touch target height. |

#### Token-family implementation examples

Use the following as focused overrides. The snippets are examples of values, not an instruction to copy every default into production. Avoid overriding unrelated properties when changing one theme concern.
##### Core theme — explicit override set


```css
.catalog enhanced-select {
  --select-width: 100%;
  --select-height: auto;
  --select-primary: #1a1a2e;
  --select-primary-light: #16213e;
  --select-accent: #0f3460;
  --select-accent-hover: #e94560;
  --select-surface: #ffffff;
  --select-surface-elevated: #fafbfc;
  --select-border: #e1e5eb;
  --select-border-focus: #0f3460;
  --select-text: #1a1a2e;
  --select-text-muted: #6b7280;
  --select-text-placeholder: #9ca3af;
  --select-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
  --select-shadow-md: 0 4px 12px rgba(0, 0, 0, 0.08);
  --select-shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.12);
  --select-shadow-focus: 0 0 0 3px rgba(15, 52, 96, 0.12);
  --select-radius-sm: 6px;
  --select-radius-md: 10px;
  --select-radius-lg: 14px;
  --select-transition-fast: 150ms cubic-bezier(0.4, 0, 0.2, 1);
  --select-transition-smooth: 250ms cubic-bezier(0.4, 0, 0.2, 1);
  --select-transition-bounce: 350ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Selection badges / chips — explicit override set


```css
.catalog enhanced-select {
  --select-badge-gap: 6px;
  --select-badge-width: auto;
  --select-badge-min-width: 0;
  --select-badge-height: auto;
  --select-badge-min-height: 26px;
  --select-badge-padding: 4px 10px 4px 12px;
  --select-badge-margin: 3px;
  --select-badge-color: #ffffff;
  --select-badge-border: none;
  --select-badge-border-radius: 999px;
  --select-badge-font-size: 13px;
  --select-badge-font-weight: 500;
  --select-badge-line-height: 1.2;
  --select-badge-letter-spacing: 0.01em;
  --select-badge-max-width: 100%;
  --select-badge-animation: badgeEnter 300ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
  --select-badge-exit-animation: none;
  --select-badge-enter-from-opacity: 0;
  --select-badge-enter-from-transform: scale(0.8) translateY(-4px);
  --select-badge-enter-to-opacity: 1;
  --select-badge-enter-to-transform: scale(1) translateY(0);
  --select-badge-exit-from-opacity: 1;
  --select-badge-exit-from-transform: scale(1) translateY(0);
  --select-badge-exit-to-opacity: 0;
  --select-badge-exit-to-transform: scale(0.8) translateY(-4px);
  --select-badge-hover-transform: scale(1.02);
  --select-badge-active-transform: scale(0.98);
  --select-badge-label-color: inherit;
  --select-badge-label-font-size: inherit;
  --select-badge-label-font-weight: inherit;
  --select-badge-label-letter-spacing: inherit;
  --select-badge-label-text-align: start;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Badge remove control — explicit override set


```css
.catalog enhanced-select {
  --select-badge-remove-size: 18px;
  --select-badge-remove-icon-size: 10px;
  --select-badge-remove-margin-left: 2px;
  --select-badge-remove-bg: rgba(255, 255, 255, 0.2);
  --select-badge-remove-border: none;
  --select-badge-remove-radius: 50%;
  --select-badge-remove-color: #ffffff;
  --select-badge-remove-font-size: 11px;
  --select-badge-remove-font-weight: 600;
  --select-badge-remove-hover-bg: rgba(233, 69, 96, 0.9);
  --select-badge-remove-hover-shadow: none;
  --select-badge-remove-hover-transform: scale(1.15) rotate(90deg);
  --select-badge-remove-focus-outline: 2px solid rgba(255, 255, 255, 0.5);
  --select-badge-remove-focus-offset: 1px;
  --select-badge-remove-active-transform: scale(0.95) rotate(90deg);
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Input shell and text field — explicit override set


```css
.catalog enhanced-select {
  --select-input-gap: 6px;
  --select-input-padding: 10px 52px 10px 14px;
  --select-input-padding-with-clear: 10px 84px 10px 14px;
  --select-input-height: auto;
  --select-input-min-height: 48px;
  --select-input-max-height: 160px;
  --select-input-overflow-y: auto;
  --select-input-width: 100%;
  --select-input-min-width: 0;
  --select-multi-input-min-width: 96px;
  --select-multi-input-max-height: 160px;
  --select-multi-input-overflow-y: auto;
  --select-multi-input-horizontal-padding-block: 0px;
  --select-multi-separator-inset-block: 10px;
  --select-input-align-items: center;
  --select-input-align-content: center;
  --select-input-align-self: center;
  --select-input-text-align: start;
  --select-input-padding-rtl: 10px 14px 10px 52px;
  --select-input-padding-with-clear-rtl: 10px 14px 10px 84px;
  --select-input-field-padding: 0;
  --select-input-font-size: 15px;
  --select-input-font-family: inherit;
  --select-input-line-height: 1.5;
  --select-input-font-weight: 450;
  --select-input-letter-spacing: 0.01em;
  --select-disabled-bg: #f5f5f5;
  --select-input-disabled-opacity: 0.6;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Arrow, separator, and clear control — explicit override set


```css
.catalog enhanced-select {
  --select-separator-width: 1px;
  --select-separator-height: 50%;
  --select-separator-opacity: 0.6;
  --select-separator-active-opacity: 1;
  --select-arrow-width: 42px;
  --select-arrow-height: auto;
  --select-dropdown-arrow-container-padding: 0;
  --select-input-padding-rtl-flow: 10px 14px 10px 10px;
  --select-input-padding-with-clear-rtl-flow: 10px 14px 10px 14px;
  --select-arrow-size: 18px;
  --select-arrow-stroke-width: 1.5;
  --select-arrow-hover-bg: rgba(15, 52, 96, 0.05);
  --select-arrow-open-transform: rotate(180deg);
  --select-arrow-right-with-clear: 34px;
  --select-clear-button-right: 8px;
  --select-clear-button-size: 26px;
  --select-clear-button-border: none;
  --select-clear-button-radius: 50%;
  --select-clear-button-bg: transparent;
  --select-clear-button-hover-bg: rgba(233, 69, 96, 0.1);
  --select-clear-button-hover-transform: translateY(-50%) scale(1.1);
  --select-clear-button-active-transform: translateY(-50%) scale(0.95);
  --select-clear-button-focus-offset: 2px;
  --select-clear-icon-size: 14px;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Dropdown and scrolling surface — explicit override set


```css
.catalog enhanced-select {
  --select-host-z-index: auto;
  --select-dropdown-top: calc(100% + 6px);
  --select-dropdown-bottom: calc(100% + 6px);
  --select-dropdown-max-height: 320px;
  --select-dropdown-border-width: 1px;
  --select-dropdown-padding: 6px;
  --select-dropdown-z-index: 1000;
  --select-dropdown-animation: dropdownEnter 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards;
  --select-dropdown-enter-from-opacity: 0;
  --select-dropdown-enter-from-transform: translateY(-8px) scale(0.98);
  --select-dropdown-top-enter-from-transform: translateY(8px) scale(0.98);
  --select-dropdown-enter-to-opacity: 1;
  --select-dropdown-enter-to-transform: translateY(0) scale(1);
  --select-options-max-height: 320px;
  --select-options-padding: 6px;
  --select-scrollbar-width: 6px;
  --select-scrollbar-thumb-radius: 3px;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Group headers and options — explicit override set


```css
.catalog enhanced-select {
  --select-group-header-padding: 10px 12px 6px;
  --select-group-header-margin: 0;
  --select-group-header-weight: 600;
  --select-group-header-bg: transparent;
  --select-group-header-text-align: start;
  --select-group-header-z-index: 100;
  --select-group-header-font-size: 11px;
  --select-group-header-letter-spacing: 0.08em;
  --select-group-header-border: none;
  --select-group-header-border-bottom: none;
  --select-group-header-border-radius: 0;
  --select-group-header-shadow: none;
  --select-group-header-separator-margin-top: 8px;
  --select-group-header-separator-padding-top: 14px;
  --select-option-padding: 10px 14px;
  --select-option-margin: 2px 0;
  --select-option-bg: transparent;
  --select-option-border: none;
  --select-option-font-size: 14px;
  --select-option-font-weight: 450;
  --select-option-line-height: 1.5;
  --select-option-text-align: start;
  --select-option-z-index: auto;
  --select-option-hover-transform: translateX(2px);
  --select-option-active-outline: 2px solid rgba(15, 52, 96, 0.3);
  --select-option-active-outline-offset: -2px;
  --select-option-active-shadow: none;
  --select-option-active-transform: none;
  --select-option-selected-bg: linear-gradient(135deg, rgba(15, 52, 96, 0.08) 0%, rgba(15, 52, 96, 0.04) 100%);
  --select-option-selected-weight: 550;
  --select-option-selected-hover-bg: linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%);
  --select-option-selected-active-outline: 2px solid rgba(15, 52, 96, 0.4);
  --select-option-selected-active-outline-offset: -2px;
  --select-option-pressed-bg: rgba(15, 52, 96, 0.08);
  --select-option-pressed-transform: translateX(2px) scale(0.99);
  --select-option-selected-pressed-transform: scale(0.99);
  --select-option-disabled-opacity: 0.5;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Selected indicator stripe — explicit override set


```css
.catalog enhanced-select {
  --select-option-selected-indicator-left: 0;
  --select-option-selected-indicator-top: 50%;
  --select-option-selected-indicator-transform: translateY(-50%);
  --select-option-selected-indicator-width: 3px;
  --select-option-selected-indicator-height: 60%;
  --select-option-selected-indicator-radius: 0 2px 2px 0;
  --select-option-selected-indicator-radius-rtl: 2px 0 0 2px;
  --select-option-selected-indicator-animation: selectedIndicator 200ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards;
  --select-option-selected-indicator-from-height: 0;
  --select-option-selected-indicator-to-height: 60%;
  --select-option-selected-indicator-from-opacity: 0;
  --select-option-selected-indicator-to-opacity: 1;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Buttons and feedback states — explicit override set


```css
.catalog enhanced-select {
  --select-load-more-padding: 12px;
  --select-button-padding: 10px 20px;
  --select-button-bg: transparent;
  --select-button-font-size: 13px;
  --select-button-font-weight: 550;
  --select-button-letter-spacing: 0.02em;
  --select-button-hover-transform: translateY(-1px);
  --select-button-active-transform: translateY(0) scale(0.98);
  --select-button-disabled-opacity: 0.5;
  --select-busy-padding: 20px;
  --select-busy-bg: transparent;
  --select-busy-font-size: 13px;
  --select-loader-text-align: center;
  --select-loader-align-items: center;
  --select-loader-justify-content: center;
  --select-spinner-size: 22px;
  --select-spinner-animation: spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  --select-empty-padding: 32px 24px;
  --select-empty-font-size: 14px;
  --select-empty-bg: transparent;
  --select-empty-gap: 8px;
  --select-searching-padding: 32px 24px;
  --select-searching-font-size: 14px;
  --select-searching-bg: transparent;
  --select-searching-gap: 8px;
  --select-searching-spinner-size: 24px;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

##### Error, accessibility, and motion — explicit override set


```css
.catalog enhanced-select {
  --select-error-border: #e94560;
  --select-error-shadow: rgba(233, 69, 96, 0.15);
  --select-reduced-motion-duration: 0.01ms;
  --select-reduced-motion-iteration-count: 1;
  --select-high-contrast-indicator-width: 4px;
  --select-high-contrast-focus-outline-width: 3px;
  --select-touch-target-min-height: 44px;
}
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.


## 09 Algorithms and performance engineering

### What is active, exported, or guarded?

The repository contains algorithm primitives and independently exported controllers, but not every primitive is automatically activated by the default `EnhancedSelect` renderer. The historical [algorithm reference](docs/ALGORITHMS.md) discusses optimizations and target designs. The table below scopes the actual source components and avoids treating historical pseudocode as production behavior.

| Algorithm / mechanism | Implementation | Complexity / caveat |
| --- | --- | --- |
| Selection transition | [select-machine.ts](packages/core/src/engine/select-machine.ts) | Depends on event and selected/registered key set size; not constant for all events |
| Stable identity registry | [item-registry.ts](packages/core/src/engine/item-registry.ts) | Map-based indexing; building or replacing a registry requires processing the data |
| Selected-first projection | [selected-options-projection.ts](packages/core/src/utils/selected-options-projection.ts) | Presentation reordering, not mutation of caller's dataset; work scales with projected records |
| Legacy incremental rendering | [render-scheduler.ts](packages/core/src/components/enhanced/render-scheduler.ts) | Spreads realization over chunks; eventually mounts the result set |
| Fenwick tree | [fenwick-tree.ts](packages/core/src/utils/fenwick-tree.ts) | Prefix sums and point updates logarithmic; tree allocation scales with logical size |
| Fixed-height sparse geometry | [geometry.ts](packages/core/src/sparse/geometry.ts) | Constant-time offset/row conversion, assuming uniform row height |
| Fenwick sparse geometry | [geometry.ts](packages/core/src/sparse/geometry.ts) | Logarithmic updates and prefix queries after allocation; rebuild cost on count change |
| Sparse-height geometry | [geometry.ts](packages/core/src/sparse/geometry.ts) | Binary search over measured indices for offsets; row lookup also searches logical row positions; updates can rebuild prefix arrays |
| Sparse measurement and anchoring | [measured-geometry.ts](packages/core/src/sparse/measured-geometry.ts), [scroll-anchor.ts](packages/core/src/sparse/scroll-anchor.ts) | Stable key and pixel anchor across compatible changes; measurement costs depend on mounted rows |
| Window generation | [sparse-viewport-controller.ts](packages/core/src/sparse/sparse-viewport-controller.ts) | Only current window materialized by controller; data provider may allocate its own index |
| IndexedDB prefix search | [indexeddb-range.ts](packages/data-hub/src/search/indexeddb-range.ts) | Key-range search; not general full-text substring search |
| Worker scan | [worker-scan.ts](packages/data-hub/src/search/worker-scan.ts) | Moves scanning work off-thread where worker integration is available; transfer and scan costs remain |
| Navigation projection | [nav-build.ts](packages/data-hub/src/sparse/nav-build.ts), [data-hub-navigation-index.ts](packages/data-hub/src/sparse/data-hub-navigation-index.ts) | Build work upfront, indexed deep seeks thereafter; not zero storage or zero preprocessing |

### Fixed-height geometry: a worked example

Let the logical row count be `N = 100000`, uniform height `h = 32`, viewport height `320`, and overscan `4` rows per side. The logical extent is `N × h = 3,200,000` pixels; at offset `6400` the first intersecting row is `200`. Ten rows fit the viewport, and a typical materialization spans roughly 18 rows including overscan, with boundary clipping and implementation-specific guard rows. This is a geometry illustration, not a browser benchmark. Browser maximum scroll extents and actual viewport/layout behavior must be validated for very large lists.

```ts
import { FixedHeightGeometry } from '@smilodon/core/sparse';
const geometry = new FixedHeightGeometry(32);
console.log(geometry.totalHeight(100_000)); // 3200000
console.log(geometry.rowAtOffset(6400, 100_000)); // 200
console.log(geometry.offsetOfRow(200, 100_000)); // 6400
```

### Variable heights and Fenwick prefix sums

For logical row `i`, a base height `h` and measured heights `m[j]`, an offset can be described by `i × h + sum(m[j] - h for measured j < i)`. A Fenwick tree supports logarithmic prefix sums and point updates at a cost of tree storage proportional to the row count. The sparse measured strategy is useful when only a limited subset diverges from an estimate. A sparse structure is not free: updating sorted indices or recomputing prefix values can be linear in measured count. Read the concrete implementation instead of relying on the older algorithm document's blanket complexity labels.

### Choosing a data scale path

| Requirement | Start with | Measure |
| --- | --- | --- |
| Small complete data | Plain `items` | Open latency, focus and change behavior |
| Larger flat list | Legacy chunked rendering or host paging | Time to first useful options, eventual DOM size |
| Remote search | Legacy or acknowledged host request | Input-to-result latency, request count, stale rejection |
| Large reusable local data | Data Hub mode A/B | Cold ingest, warm read, cache retention, error handling |
| Deep ordinal seek | Mode C + sparse controller | Projection build, seek latency, window bounds, scroll anchoring |

No numerical throughput guarantee is made. Measure both cold and warm runs, main-thread long tasks, layout time, JS heap, DOM count, IndexedDB usage, and actual browser/device input responsiveness. Report the package versions, machine, browser, dataset shape, and custom renderer. Do not use a historical target table as an achieved benchmark.

### Performance qualification workflow

1. Pick a representative dataset with realistic labels, groups and disabled items.
2. Profile initial open, search, selected value reconciliation, paging, repeated open/close and disposal separately.
3. Repeat with representative custom rendering and styles enabled.
4. For sparse mode, test the first and last logical rows, middle seeks, abort, revision replacement and variable-height measurement.
5. Record a trace on the actual target browser; run the same fixture on other required platforms.
6. Compare against a separately agreed application budget, not an arbitrary frame-rate claim.

References: [Performance runbook](docs/PERFORMANCE-RUNBOOK.md), [Performance](docs/PERFORMANCE.md), [Benchmarks](docs/BENCHMARKS.md), [Phase 4 certification](docs/architecture/PHASE-4-CERTIFICATION.md). Historical measurements are report-only unless the evidence explicitly accepts them as a gate.

## 10 Data Hub

The optional Data Hub family is independently versioned and published at 1.0.0 in the supplied GA record. It is an IndexedDB-backed, access-gated data infrastructure, not an automatic enhancement of the default select. Core 1.25.0 introduced the additive sparse entry point needed by Mode C. Modes A and B operate without that subpath.

### Data ownership map

| Resource | Owner | Cleanup rule |
| --- | --- | --- |
| Backend credentials and authorization | Application | Revoke/refresh through the host's session policy |
| AccessGate and ScopedHub | Application data service | Lock/revoke at the authorization boundary |
| IndexedDB connection | Store owner | Close when no owner needs it; do not delete data on every select unmount |
| Per-select item source/binding | Component | Detach or unmount; discard obsolete async results |
| Sparse snapshot/controller | Viewport owner | Release/disconnect on query replacement and teardown |
| Worker and background sync | Host/data service | Stop and dispose using the documented lifecycle |

The detailed reference below consolidates the package manual's integration modes, configuration, transport protocol, sync policies, lifecycle, API tiers, recipes and troubleshooting. The [Data Hub consumer manual](packages/data-hub/README.md) remains the dedicated source of truth. Examples referencing an existing `hub`, `ref`, `query` or renderer are fragments unless they explicitly initialize them.


### 1 What it is

Data Hub is an **opt-in** data layer between your application and Smilodon `Select`. You give it a
published snapshot of records; it persists them in IndexedDB under a monotonic revision, locks reads
behind an access gate, and serves paged reads, prefix search, off-thread scanning, and windowed
virtualization. Removing the integration leaves Core behavior unchanged. Existing browser cache data follows the
application's explicit retention and deletion lifecycle; uninstalling a package does not itself purge IndexedDB.

- **Framework-free core.** One gated surface (`ScopedHub`) for all reads/writes/publication.
- **Revision-pinned.** Every read names the revision it was computed against; stale reads reject.
- **Gate-first.** Locked/revoked/cross-scope requests throw **before** touching storage.
- **Off-thread friendly.** A bundled module worker (`./worker`) can execute scans and navigation builds off the main thread; setup, messaging, and host rendering still have costs.
- **Host owns the network.** Data Hub does not own authentication or construct auth headers; you inject an authenticated `HostTransport` (§6).

#### 1.1 Architecture at a glance

```
                 your app / Select
                        │
        ┌───────────────┼────────────────┬───────────────────────┐
        │ (Mode A)      │ (Mode B)        │ (Mode C)               │
        │ direct reads  │ data-hub-react /│ DataHubSparseProvider  │
        │               │ data-hub-vanilla│  → Core SparseViewport │
        ▼               ▼                 ▼                        │
   ┌──────────────────────────────────────────────┐               │
   │ ScopedHub  (the ONLY data surface)            │◀──────────────┘
   │   every method calls AccessGate.assertAccess  │
   └───────┬───────────────────┬──────────────────┘
           │                   │
     SnapshotInstaller      IdbStore (IndexedDB)
     (atomic publish)       records · revisions · nav · manifests
           │
     SyncCoordinator ── policies ── HostTransportBackend ── HostTransport (your HTTP + auth)
```

- **`AccessGate`** — locked by default; supplies scope identity + monotonic epoch.
- **`IdbStore`** — object stores: records, revision metadata, nav projections, manifests.
- **`SnapshotInstaller`** — installs snapshots/deltas and publishes atomically.
- **`ScopedHub`** — gate-enforced facade over all of the above (the only public data surface).
- **`SyncCoordinator` + policies** — drive background updates over a host `SyncBackend`.
- **`DataHubSparseProvider`** — implements the Core `ViewportDataSource` (structurally; zero
  `@smilodon/*` runtime edge).

### 2 Install & minimum versions

```sh
npm install @smilodon/data-hub
```

Optional adapters (published to npm):

```sh
npm install @smilodon/data-hub-react     # React item source + useDataHubSelect hook
npm install @smilodon/data-hub-vanilla   # framework-free item source + attachDataHubSelect
```

| You want… | Requires |
| --- | --- |
| `@smilodon/data-hub` core (paged/search/transport/sync) | `@smilodon/data-hub@^1.0.0` |
| React binding (`useDataHubSelect`) | `@smilodon/data-hub-react@^1.0.0` + `@smilodon/react@^1.16.0` + `react>=16.8.0` |
| Vanilla binding (`attachDataHubSelect`) | `@smilodon/data-hub-vanilla@^1.0.0` + `@smilodon/vanilla@^1.13.0` |
| **Sparse viewport** (windowed virtualization) | the above **plus** `@smilodon/core` with the additive **`./sparse`** subpath — see below |

> **Core `./sparse` caveat.** The `@smilodon/core/sparse` (and types-only `@smilodon/core/data-provider`)
> subpaths are **additive** to Core: the root `.` export is byte-for-byte unchanged, so upgrading is a
> safe SemVer-minor bump. The **`@smilodon/core@1.25.0`** release ships them, and
> **`@smilodon/core@1.24.1`** (the prior published release) does **not**. Consumers on `1.24.1` use
> Modes A/B (paged) only; consumers on `1.25.0+` (or a monorepo build) can also use the sparse
> viewport (Mode C). See the sparse provider section in §6.7.

### 3 The three integration modes

| Mode | How | Packages |
| --- | --- | --- |
| **A — Standalone** | App pages the gated hub itself and passes the accumulated array to Select (`items` / `setItems`). | `@smilodon/data-hub` + your Select package. **No adapter.** |
| **B — Legacy paged adapter** | `useDataHubSelect` / `attachDataHubSelect` drive Select's legacy `onSearch`/`onLoadMore` and re-emit the accumulated list. | `@smilodon/data-hub` + a data-hub adapter. |
| **C — True sparse viewport** | Inject `DataHubSparseProvider` as the Core `ViewportDataSource`; the viewport asks for **windows**, not pages. | `@smilodon/data-hub` + `@smilodon/core` (with `./sparse`). |

The sparse provider is **never** touched by the paged path; the paged adapters do not use the sparse
provider. Pick the one that matches how your Select obtains data.

#### 3.1 Choosing a mode

- **On Core `1.24.1` (no `./sparse`)?** Use **Mode A** (any framework) or **Mode B**
  (React / Vanilla adapters). These need only `@smilodon/data-hub` (+ an adapter) and page through the
  gated hub, handing Select a full, replacement-ready array — correct up to the tens of thousands of rows.
- **On Core with `./sparse` (`1.25.0`+ / monorepo)?** Add **Mode C** for true windowed
  virtualization of very large datasets (hundreds of thousands+ rows). Mode C replaces paging with
  windowed reads answered from a nav projection.
- **Need Select to own the search/scroll protocol (`onSearch`/`onLoadMore`)?** Use **Mode B** (React
  or Vanilla adapter). Mode A instead calls `hub.readPage` yourself and passes `items`/`setItems`.

| You have… | Mode A | Mode B | Mode C |
| --- | --- | --- | --- |
| published `@smilodon/core@1.24.1` | ✓ | ✓ (React/Vanilla) | ✗ (no `./sparse`) |
| `@smilodon/core@1.25.0`+ / monorepo | ✓ | ✓ | ✓ |
| dataset of 10k–100k+ rows, needs deep scroll | — | — | ✓ |

### 4 Quick start

A dataset is identified by a `DatasetRef` (`{ datasetKey, scopeIdentity }`) and read at a pinned
`revision` (a number). All access flows through **one `AccessGate`** handed to a `ScopedHub`.

```ts
import {
  AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION,
} from '@smilodon/data-hub';

const store = new IdbStore({ databaseName: 'app-data', schemaVersion: CURRENT_SCHEMA_VERSION });
const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
const gate = new AccessGate();                       // locked by default
const hub = new ScopedHub(gate, store, installer);

const ref = { datasetKey: 'customers', scopeIdentity: 'tenant-42' };

// 1) Unlock after your backend authorizes; epoch must strictly increase.
gate.unlock(ref.scopeIdentity, 1);

// 2) Publish a snapshot (atomic, gated).
const chunks = [
  { index: 0, records: [{ key: 'a', value: { name: 'A' } }] },
  { index: 1, records: [{ key: 'b', value: { name: 'B' } }] },
];
const { datasetRevision } = await hub.installSnapshot(ref, chunks);

// 3) Read pages pinned to that revision.
const page = await hub.readPage(ref, datasetRevision, { limit: 50, prefix: 'a' });
console.log(page.records, page.nextCursor);
```

That is the whole shape: **unlock → install → read pinned to the returned revision**. The gate is
covered in §8.1; installing and reading in §4 and §9.3; the full constructor inventory in §9.

### 5 Configuration reference

`DataHubConfig` is the single typed configuration object. You rarely construct it whole — you pass a
**partial** to `resolveConfig`, which merges it with `DEFAULT_CONFIG`, validates every field eagerly
(throwing `ConfigError` on any invalid value), and returns a **deeply-frozen** complete object.

```ts
import { resolveConfig } from '@smilodon/data-hub';

const config = resolveConfig({ databaseName: 'my-app-hub', offlinePolicy: 'bounded-offline' });
// config is Readonly<DataHubConfig>; passing a bad value throws ConfigError synchronously.
```

#### 5.1 Every `DataHubConfig` field

| Field | Type | Default | Meaning & validation |
| --- | --- | --- | --- |
| `databaseName` | `string` | `'smilodon-data-hub'` | IndexedDB database name. Must be a non-empty string. |
| `schemaVersion` | `number` | `CURRENT_SCHEMA_VERSION` (currently **2**) | Object-store layout version passed to `new IdbStore`. Positive integer. **Use the default** unless you are deliberately managing a migration. |
| `accessMode` | `'locked' \| 'unlocked'` | `'locked'` | Default gate posture. `locked` requires an explicit `gate.unlock(scope, epoch)` before any read. |
| `maxChunkBytes` | `number` | `8 * 1024 * 1024` (8 MiB) | Largest single chunk accepted by ingest. Positive integer. |
| `maxInFlightBytes` | `number` | `16 * 1024 * 1024` (16 MiB) | Byte budget enforced by `ByteBudget` on the transport. Positive integer. |
| `maxQueuedChunks` | `number` | `64` | Bounded count of buffered chunks awaiting persistence (`BoundedQueue`). Positive integer. |
| `downloadConcurrency` | `number` | `4` | Bounded parallel chunk downloads during bootstrap. Positive integer. |
| `eagerAcquire` | `boolean` | `false` | If `true`, first boot eagerly downloads the full dataset. Default is manifest-first only (no bulk download on boot). |
| `offlinePolicy` | `'strict-online' \| 'bounded-offline'` | `'strict-online'` | How cached data may be served without a network check. See §8.3. |
| `maxStalenessMs` | `number` | `5 * 60 * 1000` (5 min) | Max age a cached snapshot may be served under `bounded-offline`. Non-negative integer. |

#### 5.2 `resolveConfig` behavior

- **Eager validation.** Every field is checked on call; the first invalid field throws
  `ConfigError` (`code: 'CONFIG_INVALID'`, `details.field` names the offender). It never silently
  coerces a bad value.
- **Frozen result.** The returned object is `Object.freeze`d; treat it as immutable and pass it
  around freely.
- **Defaults are safe.** Locked-by-default access, bounded queues, no eager full download.

```ts
import { resolveConfig, ConfigError } from '@smilodon/data-hub';

try {
  resolveConfig({ maxQueuedChunks: 0 }); // invalid: must be positive
} catch (e) {
  if (e instanceof ConfigError) console.error(e.code, e.details?.field); // 'CONFIG_INVALID', 'maxQueuedChunks'
}
```

#### 5.3 Which components consume the resolved config

Each field flows to a specific subsystem. The table below is the authoritative wiring (see the
signatures in §9 for the exact option objects); it is what the coverage matrix (§11) checks.

| Config field | Consumed by | How |
| --- | --- | --- |
| `databaseName` | `IdbStore` | `new IdbStore({ databaseName, schemaVersion })` opens the DB. |
| `schemaVersion` | `IdbStore` | Object-store layout version (see §8.10 migration). |
| `accessMode` | `AccessGate` | Initial gate posture (`'locked'` default). |
| `maxChunkBytes` | `SnapshotInstaller` / ingest | Rejects any chunk larger than this before staging. |
| `maxInFlightBytes` | `ByteBudget`, `StreamDownloader` | Backpressure: acquisition waits when the budget is exhausted. |
| `maxQueuedChunks` | `BoundedQueue` | Buffered-chunk ceiling; overflow surfaces backpressure. |
| `downloadConcurrency` | bootstrap/stream download | Bound on parallel chunk fetch. |
| `eagerAcquire` | `bootstrap` | Whether `bootstrap` downloads up-front vs manifest-first. |
| `offlinePolicy` | `bootstrap` / `decideReuse` | Cache-servability decision (see §8.3). |
| `maxStalenessMs` | `bootstrap` / `decideReuse` | Staleness floor under `bounded-offline`. |

> `DataHubConfig` is intentionally **flat and small**. There is no "sync config" or "transport config"
> field: synchronization lives in the `SyncCoordinator` + policies (§7), and transport lives in the
> host-supplied `HostTransport` (§6). Both are **runtime collaborators**, not config fields.

### 6 Transport & backend guide

Everything network-shaped in Data Hub flows through **your** code. Data Hub defines two seams:

1. **`HostTransport`** — the *only* place HTTP happens. You implement `request(req)`; Data Hub calls
   it opaquely and **never builds auth headers or sees credentials**.
2. **`SyncBackend`** — a protocol-agnostic interface the five sync policies are written against.
   `HostTransportBackend` adapts a `HostTransport` into a `SyncBackend` and owns all HTTP status /
   wire-format handling, so the policy layer only ever sees typed domain results.

#### 6.1 Implement `HostTransport`

**The application-owned credential provider.** Data Hub never sees credentials. Your app supplies a
credential provider — an ordinary function you own — that returns a bearer token (or `null` when the
user is signed out). This is the explicit seam between your auth system and the transport:

```ts
// APPLICATION-OWNED. You control storage, refresh, and expiry. Never expose tokens to Data Hub.
export type CredentialProvider = () => string | null | Promise<string | null>;

// A concrete example backed by an in-memory token your auth flow sets:
let currentToken: string | null = null;
export function setAccessToken(token: string | null): void { currentToken = token; }
export const credentials: CredentialProvider = () => currentToken;
```

```ts
import type { HostTransport, TransportRequest, TransportResponse } from '@smilodon/data-hub';

export function createTransport(credentials: CredentialProvider): HostTransport {
  return {
    async request(req: TransportRequest): Promise<TransportResponse> {
      const token = await credentials();          // ← YOUR credentials, resolved here
      const res = await fetch(req.url, {
        method: req.method,
        headers: {
          ...req.headers,                         // NON-AUTH headers from Data Hub
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: req.body,
        signal: req.signal,                       // honor cancellation
      });

      const etag = res.headers.get('etag') ?? undefined;
      const headers = { 'content-type': res.headers.get('content-type') ?? '' };

      // 304 Not Modified: there is NO body to read. Return it verbatim so the conditional
      // policy sees `not-modified`; do not attempt to parse a body.
      if (res.status === 304) {
        return { ok: res.ok, status: 304, etag, headers };
      }

      // Read the body EXACTLY ONCE. `res.text()` consumes the stream, so calling `.json()`
      // afterwards would throw on an already-used body. Read once, then parse defensively.
      const raw = await res.text();
      let body: unknown;
      if (raw.length > 0) {
        try { body = JSON.parse(raw); } catch { body = raw; }  // non-JSON body stays a string
      }
      // Empty body (e.g. 204 / empty 200) leaves `body` undefined — never `{}` and never a parse error.

      return { ok: res.ok, status: res.status, etag, body, headers };
    },
  };
}

export const transport = createTransport(credentials);
```

**Contract (`TransportRequest` → `TransportResponse`):**

| `TransportRequest` field | Meaning |
| --- | --- |
| `url` | Absolute URL (Data Hub prepends `baseUrl` when configured). |
| `method` | `'GET' \| 'POST'`. Sync uses `GET`. |
| `headers` | **Non-secret** headers only (e.g. `x-dataset-definition`, `if-none-match`). Add credentials yourself. |
| `body` | Optional JSON string. |
| `signal` | `AbortSignal`; abort the underlying request when it fires. |

`TransportResponse` must set `ok`, `status`, and may set `etag`, `body` (parsed JSON object **or** a
JSON string), and non-secret `headers`. On network failure or abort, **throw** — `HostTransportBackend`
maps a thrown rejection to `SyncNetworkError`.

#### 6.2 Authentication, errors, and `AbortSignal`

- **Auth is the host's job.** A `401` from the server is surfaced (by `HostTransportBackend`) as
  `SyncAccessBlockedError`; Data Hub never bypasses it or refreshes tokens. Your transport authenticates
  (or re-authenticates) and the coordinator fails closed.
- **Errors are structured.** `HostTransportBackend.classifyStatus` maps HTTP status to typed outcomes:

  | HTTP status | Result |
  | --- | --- |
  | `200` | A body: `snapshot` / `changes` / `delta` / `no-change` (discriminated by `type`). |
  | `304` | `not-modified` — **only** for conditional GET (`fetchConditional`); never for incremental. |
  | `401` | throws `SyncAccessBlockedError` (host must authenticate). |
  | `403` | throws `SyncAccessBlockedError` (fail closed, no publication). |
  | `409` | `resync-required` (gap/conflict → fall back to a full snapshot). |
  | other non-2xx | throws `SyncProtocolError` (`SYNC_PROTOCOL`). |

- **`AbortSignal` is propagated** to every `transport.request`. Cancellation throws
  `SyncNetworkError('request aborted ...')`; the coordinator maps that up to a cancelled result.
- **Malformed responses fail explicitly.** The `validate*` functions reject anything that doesn't
  match the wire shape with `SyncProtocolError` — a malformed response is **never** interpreted as a
  successful sync.

#### 6.3 Adapt to a `SyncBackend`

```ts
import { HostTransportBackend } from '@smilodon/data-hub';

const backend = new HostTransportBackend({
  transport,                 // your HostTransport above
  definitionVersion: 'v3',   // sent as x-dataset-definition on every request
  baseUrl: 'https://api.example.com', // optional prefix for the endpoint paths
});
```

`HostTransportBackend` implements `SyncBackend`:

| Method | Endpoint | Used by policy |
| --- | --- | --- |
| `fetchSnapshot(ref, signal)` | `GET {baseUrl}/datasets/{scope}/{dataset}/snapshot` | first run of every policy |
| `fetchConditional(ref, ifNoneMatch, signal)` | same snapshot path with `If-None-Match` | `conditional-snapshot` |
| `fetchIncremental(ref, since, signal, cursor?)` | `GET .../changes` with `x-sync-since` (+ `x-sync-cursor`) | `incremental-since` |
| `fetchVersionedDelta(ref, baseRevision, since, signal)` | `GET .../delta` with `x-dataset-revision` (+ `x-sync-since`) | `versioned-delta` |

You may implement `SyncBackend` yourself (e.g. gRPC, GraphQL, a worker) — the policies never see HTTP.

#### 6.4 The wire protocol (real payloads)

The current wire version is `PROTOCOL_VERSION = 1`. Every body is JSON with a `protocolVersion`
(`=== 1`) and a `type` discriminator.

**Identity separation — these are DISTINCT and must not be assumed equal:**

- `protocolVersion` — wire schema version (always `1`).
- `datasetRevision` — authoritative monotonic dataset revision (the pinning unit).
- `snapshotGeneration` — server-side snapshot generation (diagnostic/fencing).
- `cursor` (checkpoint) — opaque incremental cursor, round-tripped verbatim.
- `etag` — an HTTP representation validator (may be **weak**). It is **not** integrity proof and
  **not** a substitute for `datasetRevision`.

**Headers (`HEADERS`)**

| Constant | Header | Direction |
| --- | --- | --- |
| `DEFINITION_VERSION` | `x-dataset-definition` | client → server |
| `SINCE_CURSOR` | `x-sync-since` | client → server |
| `PAGE_CURSOR` | `x-sync-cursor` | client → server |
| `DATASET_REVISION` | `x-dataset-revision` | client → server (delta) / server → client |
| `INTERVAL_ID` | `x-sync-interval` | server → client |
| `HAS_MORE` / `TO_CURSOR` / `FROM_CURSOR` | `x-sync-has-more` / `x-sync-to` / `x-sync-from` | server → client |
| `ETAG` / `IF_NONE_MATCH` | `etag` / `if-none-match` | standard |

**Endpoint paths**

```ts
snapshotPath(scope, dataset);     // /datasets/{scope}/{dataset}/snapshot
incrementalPath(scope, dataset);  // /datasets/{scope}/{dataset}/changes
deltaPath(scope, dataset);        // /datasets/{scope}/{dataset}/delta
```

**Full snapshot body** (`type: 'snapshot'`)

```jsonc
{
  "protocolVersion": 1,
  "type": "snapshot",
  "datasetRevision": 42,
  "chunks": [
    { "index": 0, "records": [ { "key": "a", "value": { "name": "Acme" } } ] },
    { "index": 1, "records": [ { "key": "b", "value": { "name": "Bolt" } } ] }
  ],
  "toCursor": "ck_42"            // optional: checkpoint to commit atomically
}
```

**Incremental changes page** (`type: 'changes'`)

```jsonc
{
  "protocolVersion": 1,
  "type": "changes",
  "intervalId": "iv_2026_12_08",
  "fromCursor": "ck_41",
  "targetRevision": 42,
  "ops": [
    { "op": "upsert", "key": "c", "value": { "name": "Cobalt" }, "opId": "u1" },
    { "op": "delete", "key": "a", "opId": "d1" }
  ],
  "hasMore": true,
  "nextCursor": "pg_2",          // required when hasMore:true
  "toCursor": "ck_42"            // required on the terminal page (hasMore:false)
}
```

Rules: a **delete must be explicit** (a tombstone op), never an absence. Every page of one interval
shares the same `intervalId` and `fromCursor`; `toCursor` advances the checkpoint **only** on the
terminal page, and the checkpoint is committed **only** after that page is applied and published.

**Versioned delta body** (`type: 'delta'`)

```jsonc
{
  "protocolVersion": 1,
  "type": "delta",
  "baseRevision": 41,           // MUST equal the client's committed revision
  "targetRevision": 42,
  "ops": [
    { "op": "upsert", "key": "d", "value": { "name": "Delta" } },
    { "op": "delete", "key": "b" }
  ],
  "toCursor": "ck_42"
}
```

**No-change body** (`type: 'no-change'`) — an application-level "nothing to do", distinct from HTTP
`304`:

```jsonc
{ "protocolVersion": 1, "type": "no-change", "toCursor": "ck_41" }
```

**Resync directive** (`type: 'resync-required'`):

```jsonc
{ "protocolVersion": 1, "type": "resync-required", "reason": "delta history expired" }
```

Validate with `validateSnapshotBody`, `validateChangesBody`, `validateDeltaBody`,
`validateNoChangeBody`, `validateResyncBody` (or `validateEnvelope` for the common envelope).
`chunksFromWire(body)` converts validated snapshot chunks to the typed `SnapshotChunk[]` the installer
expects.

#### 6.5 Checkpoint, ETag, revision, integrity, and resync

- **Checkpoint** (`toCursor`/`fromCursor`) is a server-owned opaque cursor you must round-trip
  verbatim. It is committed **atomically** with the revision it produced.
- **ETag** is only trusted for conditional GET against a **full base** revision. A delta revision
  (one with an `origin`) has no server-side byte representation, so `authoritativeValidator()` returns
  `null` for it and bootstrap falls through to acquisition rather than sending a bogus `If-None-Match`.
- **Revision** (`datasetRevision`) is authoritative. A delta whose `baseRevision` ≠ the local
  committed revision is **never** applied — the policy recovers with a full snapshot.
- **Integrity** is checked locally: the installer computes per-chunk and aggregate digests
  (`digestChunk`, `digestChunks`, `fnv1a32`) and verifies the record count before publishing; a mismatch
  is `SnapshotIntegrityError`. The aggregate digest is **not** a server validator (see §6.5).
- **Resync** is how incremental continuity is restored: a `409`, a `resync-required` body, a base
  mismatch, an inconsistent page (`intervalId`/`fromCursor` drift, `hasMore` with no `nextCursor`, or a
  runaway `maxPages`), or a mid-interval switch all fall back to a **full snapshot install**.

#### 6.6 Downloading a snapshot (streaming + backpressure)

For bootstrap, supply a `SnapshotProvider` whose `createDownloader(signal)` returns a
`StreamDownloader`. `createHttpChunkSource({ baseUrl, totalChunks, host })` builds a `ChunkSource`
driven by your `HostTransport`; the downloader enforces `ByteBudget`/`BoundedQueue` backpressure from
`DataHubConfig`.

```ts
import { createHttpChunkSource, StreamDownloader, type SnapshotProvider } from '@smilodon/data-hub';

const provider: SnapshotProvider = {
  createDownloader(signal) {
    const source = createHttpChunkSource({
      baseUrl: 'https://cdn.example.com/customers',
      totalChunks: 12,
      host: transport, // your HostTransport
    });
    return new StreamDownloader(source, {
      maxQueuedChunks: config.maxQueuedChunks,
      maxInFlightBytes: config.maxInFlightBytes,
    });
  },
};
```

#### 6.7 Sparse viewport provider (Mode C)

`DataHubSparseProvider` implements the Core `ViewportDataSource` structurally, so Data Hub keeps
**zero** `@smilodon/*` runtime dependency. The Core `SparseViewportController` asks for **windows**;
the provider answers from a compact navigation projection built **once** per `(revision, fingerprint)`
(off-thread when a worker factory + serializable predicates are supplied). Deep ordinals resolve in
O(1)/O(log n) without paging through preceding records.

```ts
import { DataHubSparseProvider } from '@smilodon/data-hub';
import { SparseViewportController, FixedHeightGeometry } from '@smilodon/core/sparse';

const provider = new DataHubSparseProvider({
  hub,
  ref,
  config: { filter: (r) => String(r.value).includes(query), isDisabled: (r) => r.value?.disabled === true },
  buildPolicy: 'auto',          // 'auto' | 'eager' | 'on-demand'
});
const controller = new SparseViewportController({
  dataSource: provider,
  geometry: new FixedHeightGeometry(32),
  overscan: 4,
  estimatedRowHeight: 32,
  viewportHeight: () => 320,
  scrollTop: () => container.scrollTop,
  onWindowChange: (win) => render(win.rows), // your app renders only the materialized window
});

const snap = await provider.openQuery();          // pins the ACTIVE revision
controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
await controller.seekToRow(250_000);              // answered from the projection
```

- **Requirement:** `@smilodon/core` with the additive `./sparse` subpath (see §3.1 caveat).
- **App-owned rendering.** Data Hub supplies the *window* (`getRows`), not the DOM. You own the scroll
  container and call `onWindowChange` to render exactly `win.rows`.
- **Consistency:** `openQuery` pins the active revision. If it advances, reads against the old snapshot
  reject with `StaleSnapshotError` — re-`openQuery`. An explicit non-active `revision` is rejected (no
  time travel). `release(id)` / `controller.disconnect()` free the snapshot.
- **Tier:** `@provisional` — the provider constructor/options are stable; the mirrored structural
  surface tracks the evolving Core contract.

> **Fingerprint note (important).** The projection fingerprint (`fingerprintOf`) covers `query`,
> `grouping`, `selectedFirst`, `sortKey`, and `presentation`. It does **not** cover the `filter` or
> `isDisabled` *predicates* directly. Two providers that differ **only** in `isDisabled` (same query,
> same presentation) will share a cached projection, so the disabled state from the first build wins.
> If your disabled/filter semantics can vary, give each variant a distinct `presentation` label (e.g.
> `presentation: 'list-with-disabled'`) so the fingerprints differ. Filtering also differs: the
> `query`/`filter` only shape the projection, while live search routing should pass the predicate via
> `config.filter`.

### 7 The five sync policies

`SyncCoordinator` drives a `SyncStrategy` per **sync identity** (`{ scopeIdentity, datasetKey,
definitionVersion }`). A **policy** is a `SyncStrategy`. All five policies:

- persist through the **same** atomic `SnapshotInstaller.install` / `applyDelta` path, so a
  partially-applied sync never becomes active;
- re-check authorization **before staging** (`ctx.checkAccess()`) **and re-validate inside the atomic
  publish transaction** (`SEC-01`, by threading the captured authorization into the installer);
- commit their checkpoint/etag **atomically** with the revision;
- recover from any inconsistency (base mismatch, gap, malformed page) with a **full snapshot**.

They differ **only** in how they obtain a new revision.

#### 7.1 Policy selection & wiring

```ts
import {
  SyncCoordinator, HostTransportBackend, makeStrategyResolver, makePolicy,
  type PolicyDeps, type PolicyConfig, type SyncIdentity,
} from '@smilodon/data-hub';

const backend = new HostTransportBackend({ transport, definitionVersion: 'v3', baseUrl: 'https://api.example.com' });
const deps = { installer, backend };                // PolicyDeps: { installer, backend, now? }
const resolveStrategy = makeStrategyResolver(deps, (identity: SyncIdentity): PolicyConfig => {
  switch (identity.datasetKey) {
    case 'countries':  return { kind: 'snapshot-once' };              // immutable reference
    case 'customers':  return { kind: 'conditional-snapshot' };       // cheap 304 revalidation
    case 'orders':     return { kind: 'incremental-since' };          // append-heavy
    case 'inventory':  return { kind: 'versioned-delta' };            // small frequent deltas
    default:           return { kind: 'snapshot-ttl', ttlMs: 5 * 60_000 };
  }
});

const coordinator = new SyncCoordinator({ gate, resolveStrategy });

// run one attempt for an identity:
const result = await coordinator.sync({ scopeIdentity: 'tenant-42', datasetKey: 'customers', definitionVersion: 'v3' });
if (result.kind === 'committed') { /* pin reads to result.datasetRevision */ }
```

`makePolicy({ kind, ttlMs? }, deps)` returns a single `SyncStrategy` when you don't need per-identity
resolution. `SyncCoordinator` also offers `state`, `isDisposed`, `onTransition(fn)`,
`seedCommitted(identity, revision)`, `freshness(identity, { stale? })`, `cancelAll()`, `dispose()`, and
`whenGcIdle()`.

`SyncResult` is always one of:

| `kind` | Meaning |
| --- | --- |
| `committed` | A new revision (full or delta) was published atomically. Carries `datasetRevision`, `via: 'full-snapshot' \| 'delta'`, and for deltas `upserts`/`deletes`. |
| `no-change` | Validation confirmed the local snapshot is current (e.g. `304`). |
| `access-blocked` | Authorization unavailable; nothing published. |
| `failed` | Attempt failed; the last committed revision (if any) remains active. Expected failures **resolve** as `failed` (they do not reject); `sync()` rejects only when disposed (`SyncDisposedError`). |

The coordinator is **single-flight**: concurrent `sync()` calls for the same identity share one
in-flight promise. Retryable network failures are retried with backoff (`maxRetries`, default 3;
`backoff`, default `50 * 2^(n-1)` capped at 5 s), surfacing `SyncBackoffExhaustedError` when exhausted.

#### 7.2 `snapshot-once`

- **When to use:** immutable reference data (country lists, currency codes).
- **Backend capability:** a `snapshot` endpoint only.
- **Config:** `{ kind: 'snapshot-once' }`.
- **Init state:** none.
- **First run (no local data):** fetch + install a full snapshot.
- **Subsequent runs:** **no-op** (`no-change`); it never revalidates.
- **No-change:** local revision already exists.
- **Failure:** network/protocol error → `failed`; previous revision retained. No automatic recovery
  needed (the data never changes).

```ts
new SnapshotOncePolicy({ installer, backend }); // or makePolicy({ kind: 'snapshot-once' }, deps)
```

#### 7.3 `snapshot-ttl`

- **When to use:** medium-sized data where a periodic full refresh is acceptable.
- **Backend capability:** `snapshot` endpoint.
- **Config:** `{ kind: 'snapshot-ttl', ttlMs: 5 * 60_000 }`.
- **Init state:** committed `createdAt`.
- **First run:** full snapshot.
- **Subsequent runs:** re-download a full snapshot **only if** `now() - createdAt >= ttlMs`; otherwise
  `no-change`.
- **No-change:** within TTL.
- **Failure:** → `failed`; previous revision retained.

#### 7.4 `conditional-snapshot`

- **When to use:** full snapshots are large but the server can cheaply answer "unchanged?" with an ETag.
- **Backend capability:** `snapshot` endpoint that honors `If-None-Match` and returns `304`.
- **Config:** `{ kind: 'conditional-snapshot' }`.
- **Init state:** committed `etag`.
- **First run:** full snapshot.
- **Subsequent runs:** conditional GET with the committed ETag. `304` → `no-change` (cache kept); a new
  representation → install atomically. A `cannot-validate` response → full snapshot.
- **No-change:** `304 Not Modified`.
- **Failure:** → `failed`; previous revision retained. (A `304` when there is no local data never
  happens — that path takes the unconditional branch.)

```ts
new ConditionalSnapshotPolicy({ installer, backend });
```

#### 7.5 `incremental-since`

- **When to use:** append/update-heavy datasets (activity feeds, catalogs with frequent edits).
- **Backend capability:** a `changes` endpoint that returns a paginated change interval since a cursor.
- **Config:** `{ kind: 'incremental-since', maxPages?: 10_000 }`.
- **Init state:** committed checkpoint (`cursor`).
- **First run:** full snapshot.
- **Subsequent runs:** fetch `changes` since the committed checkpoint. All pages of one interval are
  **accumulated and applied atomically** only after the terminal page; the checkpoint advances to
  `toCheckpoint` only on successful publication. A page is **never** a commit.
  - `no-change` body → nothing to do.
  - `snapshot` body (server chooses full replacement) → installed as a snapshot.
  - inconsistent page (`intervalId`/`fromCursor` drift, mid-interval type switch, `hasMore` without
    `nextCursor`, or exceeding `maxPages`) → full resync.
- **No-change:** `no-change` body, or a terminal interval with zero ops and no `toCheckpoint`.
- **Failure:** → `failed`; previous revision retained; checkpoint not advanced.

```ts
new IncrementalSincePolicy({ installer, backend, maxPages: 10_000 });
```

#### 7.6 `versioned-delta`

- **When to use:** small, frequent, server-versioned deltas keyed by dataset revision (prices, stock).
- **Backend capability:** a `delta` endpoint that returns ops from a `baseRevision`.
- **Config:** `{ kind: 'versioned-delta' }`.
- **Init state:** committed revision.
- **First run:** full snapshot.
- **Subsequent runs:** apply a versioned delta **only if** its `baseRevision` equals the committed
  revision; otherwise (base mismatch) recover with a full snapshot. `no-change` → no-op;
  `resync-required` / `SyncRevisionConflictError` → full snapshot. Never applies onto a wrong base.
- **No-change:** `no-change` body.
- **Failure:** → `failed`; previous revision retained.

```ts
new VersionedDeltaPolicy({ installer, backend });
```

#### 7.7 Choosing a policy (one-glance)

| Dataset shape | Policy |
| --- | --- |
| Never changes | `snapshot-once` |
| Changes rarely; full resize is cheap | `snapshot-ttl` |
| Large; server supports ETag | `conditional-snapshot` |
| Append/edit heavy; ordered changes | `incremental-since` |
| Small frequent deltas keyed by revision | `versioned-delta` |

> The same policy classes and config types are re-exported from the package root:
> `SnapshotOncePolicy`, `SnapshotTtlPolicy`, `ConditionalSnapshotPolicy`, `IncrementalSincePolicy`,
> `VersionedDeltaPolicy`, `makePolicy`, `makeStrategyResolver`, plus `PolicyConfig`,
> `PolicyResolver`, `PolicyDeps`, `SyncStrategy`.

### 8 Lifecycle & advanced topics

This section is the operational manual: sessions, offline, tenants, background work, storage
maintenance, upgrades, and the boundaries you must understand before shipping.

#### 8.1 The access gate (sessions, lock, revoke, re-arm)

The gate is **locked by default** and supplies the scope identity + a **monotonic epoch**.

```ts
gate.unlock(ref.scopeIdentity, 1); // after backend authorization; epoch must strictly increase
gate.lock();                       // e.g. hide the view; epoch retained for replay protection
gate.revoke();                     // logout / scope change — all access fails closed
gate.rearm(ref.scopeIdentity, 2);  // re-arm; requires a strictly greater epoch
gate.currentState();               // 'locked' | 'unlocked' | 'revoked'
gate.currentGrant();               // AccessGrant | null
gate.allows(scopeIdentity);        // boolean (does NOT throw)
gate.assertAccess(scopeIdentity);  // AccessGrant, or throws
```

A locked, revoked, stale-epoch, or cross-scope request throws **before any storage is touched**:
`AccessDeniedError` (locked/missing scope), `RevokedError` (revoked until re-armed), `ScopeMismatchError`
(ref scope ≠ unlocked scope).

**Login:** `gate.unlock(scope, epoch)` then bootstrap/install.
**Logout:** `gate.revoke()` — every read fails closed; after logout the gate cannot be unlocked until
`gate.rearm(scope, greaterEpoch)`. After re-arm, reads recover; a snapshot whose pinned revision is
unchanged remains valid.

> **Gate ≠ server auth.** The gate is a **client-side** session-drop detector. It is **not** a
> server-side authorization system and does not protect against same-origin JavaScript. Your server
> must re-authorize every request (§6.2).

#### 8.2 Cold-start & warm cache (`bootstrap`)

`bootstrap` decides whether to reuse a cached snapshot, revalidate (ETag), or download — honoring
`offlinePolicy` and `maxStalenessMs`. It is **manifest-first**: on open it reads the persisted active
manifest and decides **before** any network work.

```ts
import { bootstrap } from '@smilodon/data-hub';

const { decision, revision, manifest } = await bootstrap(
  ref,
  { hub, config, transport /* optional */, provider /* required only if a download may occur */ },
  { refresh: false },
);
switch (decision.outcome) {
  case 'cache-hit':   /* reuse revision */ break;
  case 'revalidated': /* 304 confirmed identity; cache kept */ break;
  case 'downloaded':  /* fresh snapshot published */ break;
  case 'refused':     /* cache unusable under policy; nothing served (never silent-stale) */ break;
  case 'revalidate':  /* conditional check decided to re-check (internal); do not park here */ break;
}
```

**Reuse decision (`decideReuse(ageMs, config, { refresh?, hasValidator? })):**

| Policy | Cache fresh (`age <= maxStalenessMs`) | Cache stale / absent |
| --- | --- | --- |
| `strict-online` | **never served** as authoritative; conditional check if a validator exists, else download | download |
| `bounded-offline` | `cache-hit` (served) | `refused` if a stale cache exists (never silent-stale); download if no cache |

**Warm cache on next boot:** the persisted manifest + records are the cache. `bootstrap` on the next
load produces `cache-hit` (bounded) or `revalidate`/`revalidated` (conditional). No repeat full
download when the server confirms identity via `304`.

#### 8.3 Offline policies

- **`strict-online` (default).** Cached data is never trusted as authoritative without a network
  confirmation. If an ETag validator exists, a cheap conditional `304` still avoids a full download.
  A `SnapshotProvider` is required for acquisition.
- **`bounded-offline`.** Within `maxStalenessMs`, serve the cache directly (`cache-hit`). Past the
  window, **refuse** (`refused`) rather than serve silently-stale data. `refresh: true` forces a
  revalidation when a cache exists.

#### 8.4 Multilingual / normalization

Search normalization (`normalize`, `normalizeString`, `policyFor`, `isPrefixMatch`,
`isExactMatch`, `isIndexStale`) maps text to a canonical form per script preset (`FA_POLICY`,
`AR_POLICY`, `EN_POLICY`). `createHubSearch(hub, { preset })` selects the identity policy; default is
`fa`. Pass an explicit `policy` to override the preset. Prefix filters given to `readPage` must already
be normalized — normalize query text with the same policy the index was built under.

#### 8.5 Multiple datasets, one hub

A single `IdbStore`/`ScopedHub` serves many datasets; each `DatasetRef` (`{ datasetKey,
scopeIdentity }`) is an independent revision stream, cache, manifest, and nav projection. You build
`SnapshotInstaller` and `SyncCoordinator` **once** and route every dataset through them.

#### 8.6 Tenant access & scope switching

Data is isolated by `scopeIdentity`: a ref for a different scope is rejected before any storage
access, and cached records/nav projections are keyed by scope.

```ts
// Tenant A → B: lock then unlock with a higher epoch.
gate.lock();                       // A refs now mismatch
gate.unlock('tenant-b', nextEpoch);
// any sparse provider/snapshot opened under A stales/fails → discard and re-openQuery.
```

**Multiple definition versions.** Two `definitionVersion`s of the same dataset/scope are **different
sync identities** (a schema change is a different sync problem) that **share** the same physical
storage namespace. Bump `definitionVersion` when the record/nav semantics change so prior checkpoints
are not reused.

#### 8.7 Lease heartbeat, leader election & cross-tab coordination

- **Cross-tab (`createCrossTab`, `CrossTabCoordinator`).** Uses Web Locks (`TabLocks`), a
  `BroadcastChannel` advisory channel (`RevisionChannel`), and a `LeaseRegistry`. Each degrades
  independently and safely when unavailable.
- **Leader (`createLeaderCoordinator`, `LeaderCoordinator`).** For one `(scope, dataset)`: takes the
  `sm:leader` Web Lock **briefly** (`ifAvailable`) to acquire leadership, bumps a **persisted epoch**,
  and records a grant. The persisted epoch - not the lock - is the load-bearing fence. `validate()`
  re-reads it; a frozen former leader that missed a takeover is fenced. `tryAcquireLeadership`,
  `authorizeLeadership`, `relinquish`, `suspend`/`resumeLeadership` cover the full lifecycle.
- **Lease heartbeat.** `LeaseRegistry` tracks per-tab leases; GC consults a `LeaseProbe` so a live
  revision with an active lease is never reclaimed.
- **Post-publish GC.** `SyncCoordinator({ postPublishGc })` runs a leader-gated reclaim after each
  **committed** publication (never inside the publish transaction, never on `no-change`/failed). Use
  `createLeaderGatedGcHook` to build it from the leader coordinator.

#### 8.8 Idle GC scheduling, retention & reclamation

- **Retention.** `hub.reclaimRetired(ref, { retentionMs?, batchSize?, isLeaseLive?, signal?, authorize? })`
  removes obsolete revisions in bounded batches. It never deletes the active revision; the retention
  floor (default 30 s after `retiredAt`) and an optional lease probe gate it. `ReclaimResult` reports
  `reclaimedRevisions`, `deletedRecordRows`, `deletedNavRows`, `deferred`, `status`
  (`complete`/interrupted), and `interruptedRevisions`.
- **Interrupted recovery.** A crash/interrupt mid-reclaim marks the revision `reclaiming`; a later
  resumable pass finishes it. A partially-reclaimed revision is never exposed as a complete pinned
  revision. Re-reading a reclaimed revision yields `RevisionUnavailableError` (a normal,
  non-corrupt outcome).
- **Idle GC (`createIdleGcScheduler`, `IdleGcScheduler`).** The time trigger the post-publish hook
  lacks: periodically run **one** leader-gated reclamation pass per identity. Options: `resolveLeader`,
  `targets`, `intervalMs`, `runOnStart`, `isAuthorized`, `schedule`/`cancel`, `onOutcome`. A target
  whose scope is not authorized is skipped (GC must not run for a locked/revoked tenant). `@provisional`.

```ts
import { createIdleGcScheduler } from '@smilodon/data-hub';

const idle = createIdleGcScheduler({
  resolveLeader: (identity) => makeLeaderAndReclaim(identity), // → { coordinator, reclaim, authorization? }
  targets: [{ identity: { scopeIdentity: 'tenant-42', datasetKey: 'orders', definitionVersion: 'v3' } }],
  intervalMs: 60_000,
  isAuthorized: (id) => gate.allows(id.scopeIdentity),
});
idle.start();   // .stop() on teardown
```

#### 8.9 Worker startup & disposal

- **Scan worker** (`createModuleScanWorkerFactory(new URL('@smilodon/data-hub/worker', import.meta.url))`)
  runs index scans off the main thread. The worker is **CSP-safe** (loaded by URL; no dynamic code
  evaluation and no blob-URL construction). If the URL cannot be resolved (`dataHubWorkerUrl()`
  returns `null` under CJS), fall back to the main-thread `indexeddb-range` engine.
- **Nav-build worker** (`createModuleNavWorkerFactory`) runs the O(N) projection build off-thread when
  you also supply `serializablePredicates` (closures cannot cross `postMessage`; without them the build
  runs a cooperative, yielding main-thread path - never a single blocking Long Task).
- **Disposal.** `controller.disconnect()` releases the sparse snapshot and cancels work
  (idempotent). `coordinator.dispose()` stops sync and rejects further `sync()` with
  `SyncDisposedError`. Terminate worker URLs you created; dispose cross-tab/leader coordinators on
  unload.

#### 8.10 Storage schema, migration & blocked upgrades

Two version numbers - **do not conflate**:

- **Storage schema version** (`CURRENT_SCHEMA_VERSION`, currently **2**) - the IndexedDB object-store
  layout `IdbStore` opens at. A newer-than-supported on-disk version is rejected
  (`StorageVersionError`). Opening an older DB adds the `nav` store via an **additive**
  `upgradeneeded` (no existing store or data altered).
- **Manifest `schemaVersion`** (per dataset) - the record-layout version on each manifest; it travels
  with the data, not the database.

Use `CURRENT_SCHEMA_VERSION` for `new IdbStore({ databaseName, schemaVersion })`. If another tab holds
an older connection during an upgrade, `IdbStore` waits up to `blockedTimeoutMs` (default 5000) before
rejecting with `StorageBlockedError`; handle `onVersionChange` by closing your connection so the
upgrade can proceed.

#### 8.11 Security & authorization fencing (SEC-01)

- **Capture-at-start, re-check-at-commit.** Long-running publish/destructive operations capture the
  authorization they began under and **re-validate it inside the atomic transaction** at the
  durable-commit boundary (`captureAuthorization` -> `OperationAuthorization`). If the grant was
  replaced/revoked mid-run, the commit aborts and the active revision is unchanged (reported
  `access-obsolete`).
- **Gate-before-storage.** Every `ScopedHub` method asserts access first; a failure never reaches storage.
- **No empty-success masking.** A denied read rejects with a typed error; adapters surface it via
  `onError` and never render it as "no items".

#### 8.12 Known limits & host boundaries

- **Gate != server authorization.** See §8.1 and §6.2. The server must re-authorize every request.
- **IndexedDB is not encrypted.** At-rest encryption, if required, is a host/browser responsibility;
  Data Hub stores records as given.
- **Checksum != encryption.** Digests (`fnv1a32`, `digestChunks`) detect corruption, not tampering, and
  are not a server ETag.
- **Background scheduling is best-effort.** Idle GC ticks and leader timers run only while a tab is
  alive; a backgrounded/terminated tab does not guarantee reclaim or sync. Treat them as
  optimizations, not SLOs (use `unref`'d timers where available).

### 9 Public API & error reference

This is the complete public surface. Every item below is reachable from the package root
(`@smilodon/data-hub`) unless noted as a subpath (`./worker`) or the testing entrypoint
(`src/sync/testing.ts`). Stability tiers: **`@stable`** (SemVer-guarded), **`@provisional`** (public;
shape may tune in a minor), **`@internal`** (not supported; deep imports unsupported).

> **Stability and versioning policy.** `@stable` APIs follow SemVer: a breaking change to any `@stable`
> export requires a major version bump. `@provisional` exports are public and safe to depend on, but
> their *shape* may be tuned in a **minor** release under a **separate, documented stability policy**
> (see [`SUPPORT.md`](https://github.com/navidrezadoost/Smilodon/blob/main/packages/data-hub/SUPPORT.md))
> — they are explicitly designated experimental contracts, not SemVer-guaranteed to a major boundary.
> Do not assume provisional types are frozen across minor releases.

#### 9.1 Stability summary

| Area | Tier |
| --- | --- |
| errors, types, config, environment, normalize | `@stable` |
| IdbStore, SnapshotInstaller, CURRENT_SCHEMA_VERSION, integrity helpers | `@stable` |
| AccessGate, ScopedHub, captureAuthorization | `@stable` |
| transport wire (`HostTransport`, ByteBudget, BoundedQueue, StreamDownloader), worker URL helper | `@stable` |
| WorkerBridge + worker protocol types | `@provisional` |
| bootstrap + cache reuse | `@stable` |
| search runtime | `@stable` |
| sparse viewport provider (`DataHubSparseProvider`, nav build, projections) | `@provisional` |
| sync core (state machine, coordinator, backends, policies, wire, revision, freshness, cross-tab, leader/GC) | `@stable` |
| sync ergonomics (SSE, triggers, idle-GC) | `@provisional` |
| `src/sync/testing.ts` (`MockSyncBackend`, ...) | `@testing` |

#### 9.2 Foundation (errors, types, config, environment, normalize) — `@stable`

**Config**
- `resolveConfig(partial?: Partial<DataHubConfig>): DataHubConfig` - validate+freeze (§3.2). Throws `ConfigError`.
- `DEFAULT_CONFIG: DataHubConfig`, `type DataHubConfig`, `type OfflinePolicy = 'strict-online' | 'bounded-offline'`.

**Environment**
- `environment` runtime probes (see the module; `@stable`).

**Types** (`DatasetRef`, `DatasetRevision`, `DatasetKey`, `ScopeIdentity`, `SnapshotGeneration`,
`OptionKey`, `PublicationStatus`, `IntegrityMetadata`, `DatasetManifest`, `StoredRecord`, `SnapshotChunk`).

**Normalization**
- `normalize`, `normalizeString`, `policyFor`, `isPrefixMatch`, `isExactMatch`, `isIndexStale`.
- `FA_POLICY`, `AR_POLICY`, `EN_POLICY`; types `ScriptPreset`, `KafCanonical`, `NormalizationPolicy`, `NormalizedText`.

#### 9.3 Persistence — `@stable`

**`IdbStore`**
```ts
new IdbStore(options: IdbStoreOptions)
```
`IdbStoreOptions`: `{ databaseName: string; schemaVersion: number; factory?: IDBFactory;
onVersionChange?: () => void; blockedTimeoutMs?: number }`.
Methods: `readPage(...)`, `streamOrdered(...)`, `listManifests(...)`, `getManifest(...)`, `getDb()`,
`getActiveManifest(ref)`, `resolveByKeys(ref, revision, keys)`, `countRecords(ref, revision)`, lifecycle.
Types: `IdbStoreOptions`, `ManifestRecord`, `PageReadOptions`, `PageReadResult`, `PageScanStats`.

**`SnapshotInstaller`**
```ts
new SnapshotInstaller(store: IdbStore, options: InstallerOptions)
```
`InstallerOptions`: `{ schemaVersion: number; onChunk?: (chunk) => void; maxDeltasPerBase?: number }`.
Methods: `install(ref, chunks, opts?)`, `applyDelta(ref, ops: DeltaOp[], opts: ApplyDeltaOptions)`,
`reclaimRetired(ref, opts?)`, `recover(ref)`, `getActive(ref)`, `listRevisions(ref)`.
- `install` returns `InstallResult` (`datasetKey`, `scopeIdentity`, `datasetRevision`,
  `snapshotGeneration`, `integrityMetadata`).
- `applyDelta` requires `ApplyDeltaOptions.baseRevision` (must equal the active revision, else
  `SyncRevisionConflictError`), optional `baseGeneration`, `checkpoint`, `etag`, and the SEC-01
  `authorization`.
Types: `InstallResult`, `InstallerOptions`, `ApplyDeltaOptions`, `DeltaApplyResult`,
`DeltaOp = { op:'upsert'; key; value } | { op:'delete'; key }`, `ReclaimStatus`, `ReclaimOptions`,
`ReclaimResult`, `RevisionDescriptor`.

**Schema & integrity:** `CURRENT_SCHEMA_VERSION`; `fnv1a32`, `digestChunk`, `digestChunks`, `stableStringify`.

#### 9.4 Access gate & authorization — `@stable`

**`AccessGate`**
```ts
new AccessGate(options?: AccessGateOptions)
```
Methods: `unlock(scopeIdentity, epoch)`, `rearm(scopeIdentity, epoch)`, `lock()`, `revoke()`,
`currentState(): AccessState`, `currentGrant(): AccessGrant | null`, `allows(scopeIdentity): boolean`,
`assertAccess(scopeIdentity): AccessGrant`.
Types: `AccessGrant`, `AccessState = 'locked' | 'unlocked' | 'revoked'`, `AccessGateOptions`.

**`ScopedHub`** — the gate-enforced data facade.
```ts
new ScopedHub(gate: AccessGate, store: IdbStore, installer: SnapshotInstaller)
```

| Method | Returns | Notes |
| --- | --- | --- |
| `getActiveManifest(ref)` | `ManifestRecord \| null` | gated |
| `resolveByKeys(ref, revision, keys)` | `Map<OptionKey, unknown>` | gated; hydrates specific keys |
| `countRecords(ref, revision)` | `number` | gated |
| `readPage(ref, revision, { limit, afterKey?, prefix? })` | `{ records, nextCursor }` | cursor-disjoint pages |
| `readPageWithStats(ref, revision, { limit, afterKey?, prefix?, scanBudget?, onStats? })` | same | per-call telemetry |
| `installSnapshot(ref, chunks)` | `InstallResult` | atomic publish; SEC-01 |
| `recover(ref)` | `number` | recover staged after crash |
| `reclaimRetired(ref, opts?)` | `ReclaimResult` | bounded GC; SEC-01 |
| `listRevisions(ref)` | `RevisionDescriptor[]` | diagnostic |
| `streamOrdered(ref, revision, pageSize?)` | `AsyncGenerator<{ optionKey, value }>` | key order |
| `readNavProjection(ref, revision, fingerprint)` | `NavProjectionRecord \| null` | gated |
| `writeNavProjection(ref, revision, fingerprint, data)` | `boolean` | live-guarded write |
| `writeNavProjectionUnchecked(...)` | `void` | internal/maintenance |
| `gcNavProjections(ref, keepRevision)` | `number` | GC stale projections |

**`captureAuthorization(gate, scopeIdentity)`** + types `OperationAuthorization`,
`OperationAuthorizationSnapshot` (SEC-01 async-op boundary).

#### 9.5 Transport & worker — `@stable` (wire) / `@provisional` (worker bridge)

- `HostTransport` (interface: `request(req): Promise<TransportResponse>`), `ChunkSource`,
  `TransportRequest`, `TransportResponse`.
- `ByteBudget(capacity)` - `acquire(n, signal?)`, `release(n)`, `used`, `available`.
- `BoundedQueue`, `StreamDownloader(options)`, `createHttpChunkSource(options)` + option types.
- `WorkerBridge` + `WorkerBridgeOptions`, `WorkerLike` — **`@provisional`**.
- Worker protocol types `WorkerRequest`, `WorkerResponse`, `WorkerRequestType`, `WorkerSuccess`,
  `WorkerFailure`, `WorkerChunkMessage` — **`@provisional`**.
- `dataHubWorkerUrl(): URL | null` - ESM-only helper for the packaged `./worker`.
- Subpath `@smilodon/data-hub/worker` exports `dist/worker.mjs` (module worker).

#### 9.6 Bootstrap & cache reuse — `@stable`

- `bootstrap(ref, options: BootstrapOptions, opts?: { refresh?; signal? }): Promise<BootstrapResult>`.
- `decideReuse(ageMs, config, { refresh?, hasValidator? }): BootstrapDecision`.
- `getCachedManifest(deps, ref)`, `lastGoodRevision(cached)`, `manifestProbeUrl(ref)`.
- `authoritativeValidator(manifest)` (internal helper for ETag trust - delta revisions return `null`).
- Types: `BootstrapOutcome`, `BootstrapDecision`, `BootstrapOptions`, `BootstrapResult`,
  `CachedManifest`, `SnapshotProvider`.

#### 9.7 Search — `@stable`

- `createHubSearch(hub: ScopedHub, options?: HubSearchOptions): HubSearch`.
- `HubSearch`: `{ registry: IndexRegistry; policy: NormalizationPolicy; identityFor(ref, revision): IndexIdentity }`.
- Engines: `indexeddbRangeEngine`, `createWorkerScanEngine({ workerFactory })`,
  `createModuleScanWorkerFactory(node)`.
- `IndexRegistry`, `sameIdentity`, `rowKeys`, `policyId`; SPI types (`SearchEngineAdapter`,
  `SearchIndex`, `SearchCapabilities`, `SearchQueryOptions`, ...).
- `HubSearchOptions`: `{ engines?, defaultEngine?, maxIndexes?, preset?, policy? }`. `registry.query(identity, { query, limit, match })`.

#### 9.8 Sparse viewport provider — `@provisional`

- `DataHubSparseProvider` implements `ViewportDataSource`:
  - `new DataHubSparseProvider({ hub, ref, config?, buildPolicy?, defaultQuery?, navWorkerFactory?, serializablePredicates? })`.
  - Methods: `openQuery(options?)`, `release(id)`, `getCounts(id, signal?)`, `getRows(id, { offset, limit }, signal?)`,
    `locateOption(id, key, signal?)`, `navigationIndex(id)`, `dataHubNavigationIndex(id)`, `lastBuildReport()`.
- `DataHubNavigationIndex`, `toP04S1NavigationIndex`.
- Projection/build: `buildNavProjection`, `createPhasedBuild`, `buildNavProjectionOffThread`,
  `createModuleNavWorkerFactory`, `fingerprintOf`, `readNavProjection`, `writeNavProjection`,
  `writeNavProjectionIfLive`, `classifyNavWrite`, `gcNavProjections`.
- Structural contract types: `ViewportRow`, `QuerySnapshot`, `RowWindow`, `RowRange`, `ViewportCounts`,
  `NavigationIndex`, `ViewportDataSource`, `SparseViewportDataSource`, `OptionLocation`, `OpenQueryOptions`.
- Errors: `StaleSnapshotError`, `ViewportAbortedError`, `InvalidRangeError`, `WindowLengthError`;
  helpers `clampRowRange`, `throwIfAborted`, `MAX_WINDOW_LIMIT`.

**Core counterpart** (`@smilodon/core/sparse`): `SparseViewportController` (options `dataSource`,
`geometry`, `overscan?`, `estimatedRowHeight?`, `viewportHeight?`, `scrollTop?`, `onWindowChange?`;
methods `attachSnapshot`, `seekToRow`, `seekToOffset`, `setSelectedKeys`, `isSelected`,
`selectedRowsInWindow`, `disconnect`, `isDisposed`, `logicalCount`, `totalHeight`, `rowAtOffset`,
`offsetOfRow`, `captureAnchor`, `getWindow`), `FixedHeightGeometry`, other geometries, `SparseNavigator`.

#### 9.9 Synchronization — `@stable` (core) / `@provisional` (SSE, triggers, idle-GC)

**Coordinator & state machine**
- `new SyncCoordinator(options: SyncCoordinatorOptions)` - options: `gate`, `resolveStrategy`,
  `now?`, `postPublishGc?`, `onPostPublishGc?`, `maxRetries?`, `backoff?`, `sleep?`.
- Methods: `sync(identity, { signal? }): Promise<SyncResult>`, `state`, `isDisposed`,
  `onTransition(fn)`, `seedCommitted(identity, revision)`, `freshness(identity, { stale? })`,
  `cancelAll()`, `dispose()`, `whenGcIdle()`.
- `SyncStateMachine`; types `SyncState`, `TransitionEvent`, `SyncStateListener`.

**Identity & results**
- `syncIdentityKey(id)`, `refSyncIdentityKey(...)`.
- Types: `SyncIdentity`, `SyncIdentityInput`, `SyncPolicyKind`, `SyncOutcomeKind`, `SyncResult`,
  `SyncCommitResult`, `SyncNoChangeResult`, `SyncAccessBlockedResult`, `SyncFailedResult`,
  `FreshnessState`, `SyncRequestContext`, `DatasetDefinitionVersion`, `SyncStrategy`,
  `StrategyRunContext`, `StrategyOutcome`.

**Backends**
- `HostTransportBackend` (`new HostTransportBackend({ transport, definitionVersion, baseUrl? })`)
  implementing `SyncBackend`.
- Interfaces: `SyncBackend`, `SyncCheckpoint`, `SnapshotResponse`, `ConditionalResponse`,
  `IncrementalResponse`, `IncrementalChanges`, `IncrementalOp`, `VersionedDeltaResponse`, `VersionedDeltaOp`.

**Policies** (see §7)
- `SnapshotOncePolicy`, `SnapshotTtlPolicy`, `ConditionalSnapshotPolicy`, `IncrementalSincePolicy`,
  `VersionedDeltaPolicy`, `makePolicy(config, deps)`, `makeStrategyResolver(deps, resolveConfig)`.
- Types: `PolicyDeps`, `PolicyConfig`, `PolicyResolver`, `SnapshotOnceOptions`, `SnapshotTtlOptions`,
  `ConditionalSnapshotOptions`, `IncrementalSinceOptions`, `VersionedDeltaOptions`.

**Wire protocol** (see §6.4)
- `PROTOCOL_VERSION`, `HEADERS`, `snapshotPath`, `incrementalPath`, `deltaPath`.
- `validateEnvelope`, `validateSnapshotBody`, `validateChangesBody`, `validateDeltaBody`,
  `validateNoChangeBody`, `validateResyncBody`, `chunksFromWire`.
- Types: `WireRecord`, `WireChangeOp`, `WireSnapshotBody`, `WireChangesBody`, `WireDeltaBody`,
  `WireNoChangeBody`, `WireResyncBody`, `WireBody`.

**Revision consistency, freshness, cross-tab, leader/GC**
- `RevisionTracker`, `RevisionChangedSignal`, `IncompatibleRevisionError`, `assertRevisionMatches`,
  `assertConsistentRevisions`; `FreshnessMonitor`, `assessFreshness`, `accessStatus`.
- `TabLocks`, `RevisionChannel`, `LeaseRegistry`, `CrossTabCoordinator`, `createCrossTab`.
- `LeaderStateMachine`, `LeaderEpoch`, `LeaderCoordinator`, `StaleLeadershipError`, `NotLeaderError`,
  `createLeaderCoordinator`, `runLeaderGc`, `createLeaderGatedGcHook`.
- **`@provisional`:** `ServerSentNotifications`, `parseChangeNotification`, `CHANGE_EVENT_NAME`;
  `SyncTriggerScheduler`, `identityToRef`, `observeRevisionOnCommit`; `IdleGcScheduler`,
  `createIdleGcScheduler`.

#### 9.10 Testing entrypoint — `@testing`

`src/sync/testing.ts` exports `MockSyncBackend`, `mockNetworkError`, `truncatedSnapshotOutcome` and
their types. **Not** re-exported from the package root; import from the testing sub-path only. Mock
code must never enter a production import graph.

#### 9.11 Error reference

All errors extend `DataHubError` and carry a stable `code` (`DataHubErrorCode`). Branch on `code`, not
on message text. `DataHubError.isDataHubError(e)` is a type guard.

**Foundation & storage**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `CONFIG_INVALID` | `ConfigError` | Bad config value (`details.field`). | No | Fix the value passed to `resolveConfig`. |
| `ENVIRONMENT_UNSUPPORTED` | `EnvironmentError` | Runtime lacks a required capability (e.g. IndexedDB). | No | Provide a supported runtime / polyfill. |
| `STORAGE_VERSION_MISMATCH` | `StorageVersionError` | On-disk DB newer than supported. | No | Use matching `CURRENT_SCHEMA_VERSION` / migrate. |
| `STORAGE_QUOTA_EXCEEDED` | `StorageQuotaError` | IndexedDB quota hit. | Yes (after freeing) | Reclaim revisions; request persistence. |
| `STORAGE_BLOCKED` | `StorageBlockedError` | Upgrade blocked by another connection. | Yes | Close other tabs/connections; retry. |
| `STORAGE_CORRUPT` | `StorageCorruptError` | Stored data failed structural checks. | No | Discard DB / resync. |
| `SNAPSHOT_INVALID` | `SnapshotInvalidError` | Malformed snapshot input. | No | Fix the producer. |
| `SNAPSHOT_INTEGRITY` | `SnapshotIntegrityError` | Digest/record-count mismatch. | Yes (re-download) | Re-acquire the snapshot. |
| `SNAPSHOT_STALE_GENERATION` | `StaleGenerationError` | Obsolete in-flight publish. | No | Drop; a newer publish wins. |
| `PUBLICATION_ABORTED` | `PublicationAbortedError` | Publish aborted mid-run (e.g. re-armed). | Yes | Re-run under the current grant. |
| `RECORD_NOT_FOUND` | `RecordNotFoundError` | Missing key in a live revision. | No | Data inconsistency; resync. |
| `REVISION_UNAVAILABLE` | `RevisionUnavailableError` | Pinned revision was reclaimed (ADR-014). | No | Reconcile to active revision. |
| `SCAN_BUDGET_EXCEEDED` | `ScanBudgetExceededError` | Overlay page hit `scanBudget` before a full page. | Yes | Resume from `nextCursor` / raise budget. |

**Transport**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `TRANSPORT_FAILED` | `TransportError` | Transport returned an error response. | Maybe | Retry via policy backoff. |
| `TRANSPORT_ABORTED` | `TransportAbortedError` | Request aborted via `AbortSignal`. | No (expected) | Ignore on cancellation. |
| `BACKPRESSURE_EXCEEDED` | `BackpressureError` | In-flight/queue ceiling exceeded. | Yes | Wait; the budget frees as chunks flush. |
| `WORKER_FAILED` | `WorkerError` | Worker crashed/failed. | Yes | Fall back to main-thread path. |

**Access**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `ACCESS_DENIED` | `AccessDeniedError` | Gate locked / missing scope. | After unlock | `gate.unlock(scope, epoch)`. |
| `SCOPE_MISMATCH` | `ScopeMismatchError` | Ref scope != unlocked scope. | After re-scope | Re-scope the gate for the tenant. |
| `REVOCATION` | `RevokedError` | Gate revoked. | After re-arm | `gate.rearm(scope, greaterEpoch)`. |

**Synchronization**

| Code | Class | Meaning | Retryable? | Recovery |
| --- | --- | --- | --- | --- |
| `SYNC_PROTOCOL` | `SyncProtocolError` | Server response violates the wire protocol. | No | Fix server / fall back to full snapshot. |
| `SYNC_REVISION_CONFLICT` | `SyncRevisionConflictError` | Delta base incompatible with committed. | No | Full resync snapshot. |
| `SYNC_CHECKPOINT_INVALID` | `SyncCheckpointInvalidError` | Checkpoint missing/unparseable/foreign. | No | Full snapshot to reset checkpoint. |
| `SYNC_GAP` | `SyncGapError` | Gap in a delta stream. | No | Full resync snapshot. |
| `SYNC_CANCELLED` | `SyncCancelledError` | Cancelled (abort/supersede/dispose). | No (expected) | Ignore. |
| `SYNC_ACCESS_BLOCKED` | `SyncAccessBlockedError` | 401/403; auth unavailable. | After re-auth | Re-authenticate; retry. |
| `SYNC_NETWORK` | `SyncNetworkError` | Network/transport failure during sync. | Yes | Retried with backoff automatically. |
| `SYNC_BACKOFF_EXHAUSTED` | `SyncBackoffExhaustedError` | Retry budget exhausted. | Later | Retry after a longer delay. |
| `SYNC_DISPOSED` | `SyncDisposedError` | Coordinator disposed. | No | Recreate a coordinator. |

**Sparse (structural contract)**

| Error | Meaning | Recovery |
| --- | --- | --- |
| `StaleSnapshotError` | Snapshot's pinned revision is no longer active, or an explicit non-active revision was requested. | Re-`openQuery`. |
| `ViewportAbortedError` | A window read was aborted (newer generation superseded it). | None (expected). |
| `InvalidRangeError` | `getRows` range had a bad offset/limit. | Pass a non-negative integer offset and positive limit. |
| `WindowLengthError` | Requested window exceeds `MAX_WINDOW_LIMIT`. | Reduce `limit`. |

> **Sparse access errors unify with the gate.** A denied sparse read surfaces as the shared
> `AccessDeniedError` (`code: 'ACCESS_DENIED'`), so you branch on ONE access-denied type across paged
> and sparse paths.

### 10 Recipes, troubleshooting & FAQ

#### 10.1 Recipes (10)

**R1 — Standalone paged read into any Select (Mode A).**
```ts
async function loadPage(hub: ScopedHub, ref: DatasetRef, revision: DatasetRevision) {
  const page = await hub.readPage(ref, revision, { limit: 50 });
  const items = page.records.map((r) => ({ value: r.optionKey, label: r.optionKey }));
  select.setItems(items); // replacement model: pass ALL items
}
```

**R2 — Worker-backed search.**
```ts
const scan = createWorkerScanEngine({
  workerFactory: createModuleScanWorkerFactory(new URL('@smilodon/data-hub/worker', import.meta.url)),
});
const search = createHubSearch(hub, { engines: [scan], defaultEngine: 'worker-scan' });
const hits = await search.registry.query(search.identityFor(ref, revision), { query: 'acme', limit: 20, match: 'prefix' });
```

**R3 — Conditional revalidation on boot.**
```ts
const { decision, revision } = await bootstrap(ref, { hub, config, transport, provider });
if (decision.outcome === 'refused') showOfflineBanner();
```

**R4 — Incremental sync loop.**
```ts
const result = await coordinator.sync({ scopeIdentity: 'tenant-42', datasetKey: 'orders', definitionVersion: 'v3' });
if (result.kind === 'committed') revision = result.datasetRevision;
```

**R5 — Sparse deep-scroll (Mode C).**
```ts
const snap = await provider.openQuery();
controller.attachSnapshot(snap.id, snap.revision, snap.totalRows);
await controller.seekToRow(250_000);
```

**R6 — Logout / tenant switch.**
```ts
async function switchTenant(next: string, epoch: number) { gate.lock(); gate.unlock(next, epoch); }
async function logout() { gate.revoke(); }
```

**R7 — Bound memory with a scan budget + resume.**
```ts
try {
  return await hub.readPageWithStats(ref, revision, { limit: 100, scanBudget: 5_000 });
} catch (e) {
  if (e instanceof ScanBudgetExceededError) return hub.readPage(ref, revision, { limit: 100, afterKey: e.details?.nextCursor });
  throw e;
}
```

**R8 — React adapter (Mode B).**
```tsx
const { items, onSearch, onLoadMore } = useDataHubSelect({ hub, ref, revision });
return <Select items={items} searchable onSearch={onSearch} onLoadMore={onLoadMore} />;
```

**R9 — Reclaim obsolete revisions.**
```ts
await hub.reclaimRetired(ref, { retentionMs: 60_000 });
```

**R10 — Guard a long install against revoke (SEC-01).**
```ts
try {
  await hub.installSnapshot(ref, chunks);
} catch (e) {
  if (e instanceof PublicationAbortedError) { /* grant changed mid-publish; previous revision intact */ }
}
```

#### 10.2 Framework integration (complete apps)

This subsection shows **complete, runnable-shaped** applications for each supported framework. Every
app performs the same lifecycle against one dataset:

1. build the shared Data Hub objects (**init**),
2. read the pinned **dataset revision** (page 1),
3. **bind** items into `Select`,
4. handle **loading** and **error**,
5. handle **selection**,
6. **refresh** on a new revision,
7. **mount/unmount** and clean up (dispose workers/coordinator, cancel in-flight reads).

**Integration mode per framework.** Mode A/B use the existing Select packages directly:
`@smilodon/react` (+ `@smilodon/data-hub-react`), `@smilodon/vanilla` (+ `@smilodon/data-hub-vanilla`),
and `@smilodon/vue` / `@smilodon/svelte` / `@smilodon/solid` (Mode A, paged `items`). **Mode C is a
different contract**: it is an **application-owned rendering-host** — you own the scroll DOM and render
`SparseViewportController`'s materialized `window.rows` yourself (see §6.7). Mode C is **not** a drop-in
sparse binding for every existing Select adapter; it only applies where you build the scroll host and
the viewport around `DataHubSparseProvider`.

> **Scope.** `@smilodon/angular` is present and published (Angular 21 only; its historical December 2025 discontinuation notice is superseded — see the [1.25.4 release record](docs/releases/COORDINATED-1.25.4-RELEASE.md)), but it has no Data Hub adapter. React Native is **outside the supported
> IndexedDB runtime scope** (it does not provide a browser IndexedDB + DOM worker environment). Both are
> intentionally omitted.

##### 10.2.1 Shared Data Hub initialization

All five apps reuse the same explicitly defined initialization. This is the **only** Data-Hub-specific
code; the framework examples below import `createDataHub` and the per-framework `Select` component.

```ts
import {
  AccessGate, IdbStore, SnapshotInstaller, ScopedHub, CURRENT_SCHEMA_VERSION,
  resolveConfig,
} from '@smilodon/data-hub';
import type { DatasetRef, DatasetRevision } from '@smilodon/data-hub';

export interface DataHub {
  readonly hub: ScopedHub;
  readonly gate: AccessGate;
  readonly ref: DatasetRef;
  readonly config: ReturnType<typeof resolveConfig>;
  /** Read one page pinned to `revision`. */
  page(revision: DatasetRevision, afterKey?: string): Promise<{ items: { value: string; label: string }[]; nextCursor: string | null }>;
  dispose(): void;
}

export function createDataHub(scopeIdentity: string, datasetKey: string): DataHub {
  const config = resolveConfig({ databaseName: 'app-data', offlinePolicy: 'strict-online' });
  const store = new IdbStore({ databaseName: config.databaseName, schemaVersion: CURRENT_SCHEMA_VERSION });
  const installer = new SnapshotInstaller(store, { schemaVersion: 1 });
  const gate = new AccessGate();
  const hub = new ScopedHub(gate, store, installer);
  const ref: DatasetRef = { datasetKey, scopeIdentity };

  // Unlock after your backend authorizes (epoch must strictly increase).
  gate.unlock(scopeIdentity, 1);

  return {
    hub, gate, ref, config,
    async page(revision, afterKey) {
      const res = await hub.readPage(ref, revision, { limit: 50, afterKey });
      const items = res.records.map((r) => ({ value: String(r.optionKey), label: String(r.optionKey) }));
      return { items, nextCursor: res.nextCursor ?? null };
    },
    dispose() { gate.revoke(); },
  };
}
```

The apps below assume a `revision` known to the host (e.g. from `hub.installSnapshot(...)` or a prior
`bootstrap` — see §8.2). Each demonstrates loading/error/selection/refresh/cleanup explicitly.

##### 10.2.2 Vanilla / Web Components (Mode A + Mode B)

Exact install and compatible versions:

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/vanilla@^1.13.0
npm install @smilodon/data-hub-vanilla@^1.0.0   # optional Mode B (attachDataHubSelect)
```

Mode A — page the gated hub and call `setItems` (the `@smilodon/vanilla` element is replacement-model):

```ts
import { createSelect, setItems, setError } from '@smilodon/vanilla';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

export function mountVanilla(container: HTMLElement, revision: DatasetRevision) {
  const dh = createDataHub('tenant-42', 'customers');
  let selected: string | undefined;
  let disposed = false;

  const element = createSelect({
    items: [],
    searchable: true,
    placeholder: 'Search customers…',
    onChange: (value) => { selected = String(value); },       // selection handling
  });
  container.appendChild(element);

  const setBusy = (busy: boolean) => element.setAttribute('aria-busy', String(busy));

  async function load(rev: DatasetRevision) {
    setBusy(true);
    try {
      const { items } = await dh.page(rev);                    // dataset + revision access
      if (disposed) return;
      setItems(element, items);                                // Select binding (replacement model)
    } catch (err) {
      if (!disposed) setError(element, `Failed to load: ${(err as Error).message}`); // error handling
    } finally {
      if (!disposed) setBusy(false);                           // loading state
    }
  }

  void load(revision);

  return {
    get selected() { return selected; },
    refresh(next: DatasetRevision) { void load(next); },       // revision refresh
    unmount() {                                                // mount/unmount + cleanup
      disposed = true;
      dh.dispose();
      element.remove();
    },
  };
}
```

Mode B — let the adapter own paging via `attachDataHubSelect`:

```ts
import { createDataHubItemSource, attachDataHubSelect, type SelectHost } from '@smilodon/data-hub-vanilla';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createSelect, setItems, setError } from '@smilodon/vanilla';
import { createDataHub } from './shared-init';

export function mountVanillaModeB(container: HTMLElement, revision: DatasetRevision) {
  const dh = createDataHub('tenant-42', 'customers');
  const element = createSelect({ items: [], searchable: true, infiniteScroll: true });

  // Adapt the vanilla element to the `SelectHost` interface the adapter expects. `setItems` is
  // replacement-model, so the adapter re-sends the full accumulated list on every update.
  const host: SelectHost = {
    setItems: (items) => setItems(element, items),
    addEventListener: (type, listener) => element.addEventListener(type, listener as EventListener),
    removeEventListener: (type, listener) => element.removeEventListener(type, listener as EventListener),
  };

  const source = createDataHubItemSource({ hub: dh.hub, ref: dh.ref });
  source.refresh(revision); // pin the source to `revision`
  const binding = attachDataHubSelect({
    host,
    source,
    onPage: () => element.setAttribute('aria-busy', 'false'),
    onError: (err) => setError(element, `Load failed: ${(err as Error).message}`), // error handling
  });
  container.appendChild(element);
  return { binding, unmount() { binding.detach(); dh.dispose(); element.remove(); } };
}
```

##### 10.2.3 React (Mode A + Mode B)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/react@^1.16.0 @smilodon/data-hub-react@^1.0.0 "react@>=18" "react-dom@>=18" @smilodon/core@^1.25.0
```

Mode B with the `useDataHubSelect` hook (drives `onSearch`/`onLoadMore`):

```tsx
import { useEffect, useMemo, useState } from 'react';
import { Select } from '@smilodon/react';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

export function CustomersSelect({ revision }: { revision: DatasetRevision }) {
  const dh = useMemo(() => createDataHub('tenant-42', 'customers'), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => dh.dispose(), [dh]);                  // cleanup on unmount

  const { items, onSearch, onLoadMore, loading, error: loadError } = useDataHubSelect({
    hub: dh.hub, ref: dh.ref, revision,                         // dataset + revision access + refresh
    onError: (e) => setError((e as Error).message),             // error handling
  });

  useEffect(() => { if (loadError) setError((loadError as Error).message); }, [loadError]);

  return (
    <>
      <Select
        items={items}                                           // Select binding
        searchable
        loading={loading}                                       // loading state
        error={error ? true : undefined}
        value={selected ?? undefined}
        onChange={(v) => setSelected(String(v))}                 // selection handling
        onSearch={onSearch}
        onLoadMore={onLoadMore}
      />
      {error && <p role="alert">{error}</p>}
    </>
  );
}
```

##### 10.2.4 Vue 3 (Mode A, SFC)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/vue@^1.13.0 "vue@^3.3" @smilodon/core@^1.25.0
```

`CustomersSelect.vue` — an actual Vue 3 Single-File Component:

```vue
<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { Select } from '@smilodon/vue';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

const props = defineProps<{ revision: DatasetRevision }>();

const dh = createDataHub('tenant-42', 'customers');
const items = ref<{ value: string; label: string }[]>([]);
const selected = ref<string | number>('');
const loading = ref(false);
const error = ref<string | null>(null);

async function load(rev: DatasetRevision) {
  loading.value = true;
  error.value = null;
  try {
    const res = await dh.page(rev);          // dataset + revision access
    items.value = res.items;                 // Select binding
  } catch (e) {
    error.value = (e as Error).message;      // error handling
  } finally {
    loading.value = false;                   // loading state
  }
}

watch(() => props.revision, (rev) => void load(rev), { immediate: true }); // revision refresh

onBeforeUnmount(() => dh.dispose());         // mount/unmount cleanup
</script>

<template>
  <!-- selection handling: v-model binds the selection back into `selected` -->
  <Select
    v-model="selected"
    :items="items"
    searchable
    :error="error !== null"
    placeholder="Search customers…"
  />
  <p v-if="loading">Loading…</p>
  <p v-else-if="error" role="alert">{{ error }}</p>
</template>
```

##### 10.2.5 Svelte 5 (Mode A, actual component)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/svelte@^2.3.0 "svelte@^5.0.0" @smilodon/core@^1.25.0
```

`CustomersSelect.svelte` — an actual Svelte 5 component using runes:

```svelte
<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { Select } from '@smilodon/svelte';
  import type { DatasetRevision } from '@smilodon/data-hub';
  import { createDataHub } from './shared-init';

  let { revision }: { revision: DatasetRevision } = $props();

  const dh = createDataHub('tenant-42', 'customers');
  let items = $state<{ value: string; label: string }[]>([]);
  let selected = $state<string | number>('');
  let loading = $state(false);
  let error = $state<string | null>(null);

  async function load(rev: DatasetRevision) {
    loading = true;
    error = null;
    try {
      const res = await dh.page(rev);        // dataset + revision access
      items = res.items;                     // Select binding
    } catch (e) {
      error = (e as Error).message;          // error handling
    } finally {
      loading = false;                       // loading state
    }
  }

  $effect(() => { void load(revision); });   // revision refresh (re-runs when `revision` changes)

  onMount(() => {});
  onDestroy(() => dh.dispose());             // mount/unmount cleanup
</script>

<Select
  bind:value={selected}
  {items}
  searchable
  error={error !== null}
  placeholder="Search customers…"
/>
{#if loading}<p>Loading…</p>{:else if error}<p role="alert">{error}</p>{/if}
```

##### 10.2.6 SolidJS (Mode A, actual TSX)

```sh
npm install @smilodon/data-hub@^1.0.0 @smilodon/solid@^1.13.0 "solid-js@^1.9.0" @smilodon/core@^1.25.0
```

`CustomersSelect.tsx` — an actual Solid component using signals:

```tsx
import { createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { Select } from '@smilodon/solid';
import type { DatasetRevision } from '@smilodon/data-hub';
import { createDataHub } from './shared-init';

export function CustomersSelect(props: { revision: DatasetRevision }) {
  const dh = createDataHub('tenant-42', 'customers');
  const [items, setItems] = createSignal<{ value: string; label: string }[]>([]);
  // `SelectValue` is `string | number | Array<string | number>`; mirror it so `value`/`onChange` typecheck.
  const [selected, setSelected] = createSignal<string | number | Array<string | number>>('');
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  async function load(rev: DatasetRevision) {
    setLoading(true);
    setError(null);
    try {
      const res = await dh.page(rev);        // dataset + revision access
      setItems(res.items);                   // Select binding
    } catch (e) {
      setError((e as Error).message);        // error handling
    } finally {
      setLoading(false);                     // loading state
    }
  }

  // revision refresh — tracks props.revision
  createEffect(() => { void load(props.revision); });

  onMount(() => {});
  onCleanup(() => dh.dispose());             // mount/unmount cleanup

  return (
    <>
      <Select
        items={items()}
        value={selected()}
        onChange={(v) => setSelected(v)}     // selection handling
        searchable
        placeholder="Search customers…"
      />
      {loading() ? <p>Loading…</p> : error() ? <p role="alert">{error()}</p> : null}
    </>
  );
}
```

> **Mode C note (all frameworks).** None of the examples above is a Mode C binding. For windowed
> virtualization you construct `new DataHubSparseProvider({ hub, ref, ... })` (§6.7) and render
> `SparseViewportController`'s windowed `onWindowChange` rows in **your own** scroll container. That is
> an application-owned rendering-host contract, available on `@smilodon/core@1.25.0+` with `./sparse`,
> not a prop on the Select adapters.

#### 10.3 Upgrading

- **Core `1.24.1` -> `1.25.0`** is an **additive** bump; the root `.` export is byte-for-byte
  unchanged. It unlocks the sparse viewport (Mode C). No code changes needed to keep Modes A/B.
- **Data Hub `1.0.0`** is GA; the surface here is what ships. The worker bridge/protocol and the
  sparse provider are `@provisional` (shape may tune in a minor) but stable to depend on.
- **Storage schema** upgrades are additive (`nav` store); you do not migrate data by hand - reopen at
  `CURRENT_SCHEMA_VERSION`.

#### 10.4 Performance notes

- Reads are revision-pinned and cursor-disjoint; `streamOrdered` never materializes the full set.
- Sparse navigation answers deep ordinals from a projection (O(1)/O(log n)); the projection build is
  O(N) once per `(revision, fingerprint)` and runs off-thread when you supply a worker factory.
- For very large data, keep `downloadConcurrency`/`maxInFlightBytes` modest; use `bounded-offline` with
  a realistic `maxStalenessMs` to avoid re-downloads.

#### 10.5 Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `AccessDeniedError` | Gate locked. | `gate.unlock(scope, epoch)`. |
| `RevokedError` | Logged out. | `gate.rearm(scope, greaterEpoch)`. |
| `ScopeMismatchError` | Ref scope != unlocked scope. | Re-scope the gate for the active tenant. |
| `ConfigError` on start | Invalid `DataHubConfig` field. | Read `e.details.field`; fix the value. |
| `StorageVersionError` | DB opened at a newer schema. | Use the matching `CURRENT_SCHEMA_VERSION`/migration. |
| `StorageBlockedError` | Another tab holds the DB during upgrade. | Close other connections; retry. |
| `StaleSnapshotError` (sparse) | Active revision advanced / scope switched. | Re-`openQuery` under the new state. |
| Stale projection (disabled/filter ignored) | Fingerprint does not cover predicates. | Give each variant a distinct `presentation`. |
| `ScanBudgetExceededError` | Overlay page budget too small. | Resume from `nextCursor` or raise `scanBudget`. |
| Worker never runs | URL not resolved. | Use the `./worker` subpath or `dataHubWorkerUrl()`; else fall back to `indexeddb-range`. |
| `SyncAccessBlockedError` | Server returned 401/403. | Re-authenticate in your `HostTransport`. |
| `SyncBackoffExhaustedError` | Network kept failing. | Retry later; raise `maxRetries`. |
| `DataHubSparseProvider` "not exported" | Its package `@smilodon/data-hub` is not installed, or you imported it from `@smilodon/core`. `DataHubSparseProvider` is exported by **`@smilodon/data-hub`** (this package); it is *not* a Core export. | Import `DataHubSparseProvider` from `@smilodon/data-hub`. If `SparseViewportController` is also missing, the separate Core `./sparse` subpath is absent — use `@smilodon/core@1.25.0+` or Modes A/B. These are two independent package contracts. |

#### 10.6 FAQ

**Do I need `@smilodon/core`?** Only for Mode C (sparse viewport). Modes A/B need only
`@smilodon/data-hub` (+ an adapter for Mode B).

**Does Data Hub make network requests itself?** No. It only calls your `HostTransport`; you own all
HTTP, credentials, and authorization decisions.

**Is my data encrypted?** No. IndexedDB stores records as given; at-rest encryption is a host/browser
responsibility.

**Is the gate a security boundary?** No. It is a client-side session-drop detector; your server must
re-authorize every request.

**Can two selects share one hub?** Yes. One `IdbStore`/`ScopedHub` serves many `DatasetRef`s; each has
its own revision stream, cache and nav projection.

**Which sync policy should I start with?** `conditional-snapshot` if your server supports ETags;
`snapshot-once` for immutable reference data; `incremental-since`/`versioned-delta` for change-heavy
data (see §7).

### 11 Coverage matrix

This matrix is **source-derived**: it enumerates every `DataHubConfig` field (`src/config.ts`), every
error code (`src/errors.ts`), every policy kind, every framework, and the lifecycle topics, and points
each to a **concrete anchor** in this README. The public-API inventory below derives from `src/index.ts`
(star exports of `errors`, `types`, `config`, `environment`, `search`, `sparse`, `sync` plus the named
exports) and `SUPPORT.md`. Any unexplained identifier should be resolvable by re-running:

```sh
grep -nE 'export (function|class|const|type|interface)' packages/data-hub/src/index.ts
# Inspect the built config exports with your workspace's TypeScript or Node tooling.
```

#### 11.1 Config field -> section

| Config field | Section |
| --- | --- |
| `databaseName` | [§5 ](#5-configuration-reference) |
| `schemaVersion` | [§5 ](#5-configuration-reference), [§8.10 ](#810-storage-schema-migration--blocked-upgrades) |
| `accessMode` | [§5 ](#5-configuration-reference), [§8.1 ](#81-the-access-gate-sessions-lock-revoke-re-arm) |
| `maxChunkBytes` | [§5 ](#5-configuration-reference), [§6.6 ](#66-downloading-a-snapshot-streaming--backpressure) |
| `maxInFlightBytes` | [§5 ](#5-configuration-reference), [§6.6 ](#66-downloading-a-snapshot-streaming--backpressure) |
| `maxQueuedChunks` | [§5 ](#5-configuration-reference) |
| `downloadConcurrency` | [§5 ](#5-configuration-reference) |
| `eagerAcquire` | [§5 ](#5-configuration-reference), [§8.2 ](#82-cold-start--warm-cache-bootstrap) |
| `offlinePolicy` | [§5 ](#5-configuration-reference), [§8.3 ](#83-offline-policies) |
| `maxStalenessMs` | [§5 ](#5-configuration-reference), [§8.3 ](#83-offline-policies) |

#### 11.2 Export group -> section

| Export group (`src/index.ts`) | Section |
| --- | --- |
| `errors`, `types`, `config`, `environment`, `normalize` | [§9.2 ](#92-foundation-errors-types-config-environment-normalize--stable) |
| `IdbStore`, `SnapshotInstaller`, `CURRENT_SCHEMA_VERSION`, integrity helpers | [§9.3 ](#93-persistence--stable) |
| `AccessGate`, `ScopedHub`, `captureAuthorization` | [§9.4 ](#94-access-gate--authorization--stable) |
| `HostTransport`, `ByteBudget`, `BoundedQueue`, `StreamDownloader`, `createHttpChunkSource`, `WorkerBridge`, `dataHubWorkerUrl` | [§9.5 ](#95-transport--worker--stable-wire--provisional-worker-bridge) |
| `bootstrap`, `decideReuse`, `getCachedManifest`, `lastGoodRevision`, `manifestProbeUrl` | [§9.6 ](#96-bootstrap--cache-reuse--stable) |
| `createHubSearch`, engines, registry | [§9.7 ](#97-search--stable) |
| `DataHubSparseProvider`, nav build/projection | [§9.8 ](#98-sparse-viewport-provider--provisional) |
| sync: `SyncCoordinator`, policies, `HostTransportBackend`, wire, leader/GC, cross-tab | [§9.9 ](#99-synchronization--stable-core--provisional-sse-triggers-idle-gc) |
| `src/sync/testing.ts` | [§9.10 ](#910-testing-entrypoint--testing) |

#### 11.3 Error code -> section

Every `DataHubErrorCode` is documented in [§9.11 ](#911-error-reference). Mapping:

- Foundation/storage: `CONFIG_INVALID`, `ENVIRONMENT_UNSUPPORTED`, `STORAGE_VERSION_MISMATCH`,
  `STORAGE_QUOTA_EXCEEDED`, `STORAGE_BLOCKED`, `STORAGE_CORRUPT`, `SNAPSHOT_INVALID`,
  `SNAPSHOT_INTEGRITY`, `SNAPSHOT_STALE_GENERATION`, `PUBLICATION_ABORTED`, `RECORD_NOT_FOUND`,
  `REVISION_UNAVAILABLE`, `SCAN_BUDGET_EXCEEDED` -> [§9.11 ](#911-error-reference).
- Transport: `TRANSPORT_FAILED`, `TRANSPORT_ABORTED`, `BACKPRESSURE_EXCEEDED`, `WORKER_FAILED` -> [§9.11 ](#911-error-reference).
- Access: `ACCESS_DENIED`, `SCOPE_MISMATCH`, `REVOCATION` -> [§9.11 ](#911-error-reference), [§8.1 ](#81-the-access-gate-sessions-lock-revoke-re-arm).
- Sync: `SYNC_PROTOCOL`, `SYNC_REVISION_CONFLICT`, `SYNC_CHECKPOINT_INVALID`, `SYNC_GAP`,
  `SYNC_CANCELLED`, `SYNC_ACCESS_BLOCKED`, `SYNC_NETWORK`, `SYNC_BACKOFF_EXHAUSTED`, `SYNC_DISPOSED`
  -> [§9.11 ](#911-error-reference), [§7 ](#7-the-five-sync-policies).
- Sparse: `StaleSnapshotError`, `ViewportAbortedError`, `InvalidRangeError`, `WindowLengthError`
  -> [§9.11 ](#911-error-reference), [§6.7 ](#67-sparse-viewport-provider-mode-c).

#### 11.4 Policy -> example

| Policy kind | Section + example |
| --- | --- |
| `snapshot-once` | [§7.2 ](#72-snapshot-once) |
| `snapshot-ttl` | [§7.3 ](#73-snapshot-ttl) |
| `conditional-snapshot` | [§7.4 ](#74-conditional-snapshot) |
| `incremental-since` | [§7.5 ](#75-incremental-since) |
| `versioned-delta` | [§7.6 ](#76-versioned-delta) |

#### 11.5 Framework -> fixture

| Framework | Mode A | Mode B | Mode C |
| --- | --- | --- | --- |
| Vanilla / Web Components | [§10.2.2](#1022-vanilla--web-components-mode-a--mode-b) (`createSelect` + `setItems`) | [§10.2.2](#1022-vanilla--web-components-mode-a--mode-b) (`attachDataHubSelect`) | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| React | [§10.2.3](#1023-react-mode-a--mode-b) (`items` prop) | [§10.2.3](#1023-react-mode-a--mode-b) (`useDataHubSelect`) | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| Vue 3 (SFC) | [§10.2.4](#1024-vue-3-mode-a-sfc) | use Mode A | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| Svelte 5 (component) | [§10.2.5](#1025-svelte-5-mode-a-actual-component) | use Mode A | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| SolidJS (TSX) | [§10.2.6](#1026-solidjs-mode-a-actual-tsx) | use Mode A | [§6.7 ](#67-sparse-viewport-provider-mode-c) |
| Angular | no Data Hub adapter (see §Scope note above) | n/a | n/a |
| React Native | out of scope (no browser IndexedDB/DOM worker) | n/a | n/a |

The shared Data Hub initialization every app uses is
[§10.2.1](#1021-shared-data-hub-initialization). Typechecked fixtures for these snippets live in
[`examples/readme-examples.ts`](https://github.com/navidrezadoost/Smilodon/blob/main/examples/readme-examples.ts)
(compiled by root `tsc --noEmit`); the framework components are additionally compiled by the
doc-example verification described in [§11.7](#117-verification).

#### 11.6 Lifecycle -> example

| Lifecycle topic | Section |
| --- | --- |
| Cold start / warm cache | [§8.2 ](#82-cold-start--warm-cache-bootstrap) |
| Offline policies | [§8.3 ](#83-offline-policies) |
| Multilingual | [§8.4 ](#84-multilingual--normalization) |
| Multiple datasets | [§8.5 ](#85-multiple-datasets-one-hub) |
| Tenant / scope switch | [§8.6 ](#86-tenant-access--scope-switching) |
| Lease/leader/cross-tab | [§8.7 ](#87-lease-heartbeat-leader-election--cross-tab-coordination) |
| Idle GC / retention / reclamation | [§8.8 ](#88-idle-gc-scheduling-retention--reclamation) |
| Worker startup / disposal | [§8.9 ](#89-worker-startup--disposal) |
| Storage schema / migration / blocked upgrade | [§8.10 ](#810-storage-schema-migration--blocked-upgrades) |
| Security fencing (SEC-01) | [§8.11 ](#811-security--authorization-fencing-sec-01) |
| Host boundaries / limits | [§8.12 ](#812-known-limits--host-boundaries) |

#### 11.7 Verification

Everything in this manual that is presented as **executable-shaped code** is typechecked; the
framework components are additionally compiled by their real framework compilers. Only
**constructor-signature illustrations** (e.g. `new AccessGate(options?: AccessGateOptions)` in §9) are
non-executable reference material and are excluded from compilation.

- **Reproducible command:**
  ```sh
  npm run docs:verify-examples -w @smilodon/data-hub
  ```
  This:
  1. extracts every fenced `ts`/`tsx`/`vue`/`svelte` block from this README into
     `packages/data-hub/qualification/doc-examples/` (excluding the signature-illustration blocks that
     are explicitly marked non-executable),
  2. typechecks the TypeScript/TSX fixtures with `tsc -p` against the public API (`paths` mapping
     to each package's built `dist/types` where present, falling back to workspace source otherwise), and
  3. compiles the Vue SFC and Svelte component with their real compilers (`@vue/compiler-sfc`,
     `svelte/compiler`) to confirm they parse and their `<script>` blocks typecheck.

  It exits non-zero on any drift between an example and the public API. The fixtures are committed so
  the check runs reproducibly in CI without re-parsing prose heuristics by hand.
- **Typechecked vs executed (explicit).** The examples are **typechecked/compiled**, not executed
  against a live IndexedDB store in this step; do not read this as runtime execution. Runtime execution
  of high-risk paths (quick-start, bootstrap, sync policies, sparse provider) is covered separately by
  the packed-consumer and packed-sparse-browser qualifications against the real tarballs
  (`qualification/packed-consumer.mjs`, `qualification/packed-sparse-browser.mjs`).
- **Fixtures:** `packages/data-hub/qualification/doc-examples/` holds the extracted fixtures, a base
  `tsconfig.json`, and a per-fixture `tsconfig.<block>.json` derived from it (so each example compiles
  in isolation at the correct `jsxImportSource`); the Solid JSX fixture is compiled under
  `jsxImportSource: solid-js` so its compilation is a real framework check rather than a suppressed
  error. `@smilodon/*` resolves to each package's built `dist/types` when it exists (the real published
  type surface); for packages not built in the current checkout it falls back to the workspace source
  path — so the check runs both in a full local build and in the Data Hub CI job (which builds only
  `@smilodon/data-hub`).

---


### Dedicated Data Hub adapter contracts

The React and Vanilla bindings intentionally use legacy page/search events, not acknowledged request identities or the sparse provider. Both keep paged result accumulation isolated per binding. Errors are surfaced as errors, not an empty success.

#### React hook (Mode B)


#### Usage

```tsx
import { Select } from '@smilodon/react';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import type { ScopedHub } from '@smilodon/data-hub';

function Customers({ hub, revision }: { hub: ScopedHub; revision: number }) {
  const { items, onSearch, onLoadMore } = useDataHubSelect({
    hub,
    ref: { datasetKey: 'customers', scopeIdentity: 'tenant-a' },
    revision,
    pageSize: 50,
  });

  return (
    <Select
      items={items}
      searchable
      onSearch={onSearch}
      onLoadMore={onLoadMore}
    />
  );
}
```

#### How it works

- **Two layers.** `createDataHubItemSource` is a framework-free, gate-enforcing, revision-pinned,
  cursor-paged + prefix-search reader. `useDataHubSelect` is the React hook that owns the `items`
  state and returns `onSearch` / `onLoadMore` handlers matching `<Select>`'s callback signatures.
- **Replacement model.** The React adapter renders whatever `items` you pass (no implicit
  append/dedup). The hook therefore buffers the pages loaded for the current query and re-emits
  the full accumulated list on every update, so `onLoadMore` never drops earlier pages.
- **Protocol.** The hook drives the adapter's default `legacy` `onSearch(query, results?, count?)`
  / `onLoadMore(page)` callbacks; it ignores any acknowledged `request` argument and relies on
  its own generation isolation.
- **Prefix search.** Queries are normalized with the D9 policy (default `fa`) before key-prefix
  matching, consistent with how Data Hub indexes keys. This is **key**-prefix search, not label
  search.
- **Lifecycle.** In-flight reads are generation-invalidated: a newer search supersedes a pending
  one (last wins); concurrent `onLoadMore` calls serialize (no double-append); unmounting the
  component discards all in-flight results (no state update after unmount). The shared `ScopedHub`
  graph is app-owned and is never torn down by the hook.
- **Errors.** A locked/revoked/cross-scope read rejects and is surfaced via `onError` and the
  `error` return field — never converted into an empty success.


#### Vanilla binding (Mode B)

The package's older minimal example placed `installSnapshot` before `gate.unlock`. The gated `ScopedHub` requires the reverse order. The following illustrates the corrected order and the actual binding ownership. Initialize the store, installer, gate and `hub` using the Data Hub quick start above.

```ts
import { createSelect } from '@smilodon/vanilla';
import { createDataHubItemSource, attachDataHubSelect } from '@smilodon/data-hub-vanilla';

// Existing authorized hub/ref and current datasetRevision from the quick start.
const el = createSelect({ searchable: true, infiniteScroll: true, pageSize: 50 });
document.body.appendChild(el);
const source = createDataHubItemSource({ hub, ref, pageSize: 50 });
source.refresh(datasetRevision);
const binding = attachDataHubSelect({ host: el as any, source,
  onError: error => console.error('Data Hub load failed', error),
});
await binding.refresh(datasetRevision);
// At component teardown, not on every data change:
// binding.detach();
// el.remove();
```

Detach removes the binding's event subscriptions and invalidates pending work. It does not revoke the shared gate or close the shared store. See [Vanilla binding](packages/data-hub-vanilla/README.md), [React binding](packages/data-hub-react/README.md), and [Data Hub support boundaries](packages/data-hub/SUPPORT.md).

## 11 Sparse viewport architecture and reference

The independent `@smilodon/core/sparse` API provides a data-source interface, geometry strategy, sparse navigation, controller, measurement and scroll anchoring. It is not the default select component. The application owns the scrollable container and accessible option rendering, including focus management, semantic grouping and selected-state realization. Use it with a structural provider such as Data Hub's sparse provider, or your own implementation of the public interface.


### Data Hub and sparse viewport integration

The optional `@smilodon/data-hub` (1.0.0 in the supplied archive) is an IndexedDB-backed data layer with a locked-by-default gate. It is not required by Select and does not change Core's default rendering behavior.

| Mode | Ownership | Contract |
| --- | --- | --- |
| A — standalone | Application reads gated revisions/pages, owns accumulated arrays | `items` / `setItems` |
| B — paged adapter | Data Hub React or Vanilla binding owns legacy paging | `useDataHubSelect` / `attachDataHubSelect` |
| C — sparse | Application builds a viewport host and injects a provider | `DataHubSparseProvider`, `SparseViewportController` |

Only React and Vanilla have dedicated GA Data Hub adapters in the supplied packages. Do not invent a Vue/Solid/Svelte/Angular/React Native binding. Core 1.25.0 release evidence establishes the additive sparse entry; the supplied Core manifest is 1.25.4. Older documentation saying the sparse entry is unpublished predates that release. A separate `@smilodon/core/data-provider` types-only contract exists; do not confuse its `ViewportDataSource` with the richer `@smilodon/core/sparse` contract.

**Security lifecycle:** a gate revocation must fail closed, not become an empty successful list. On scope change discard old application rows, requests, selection as appropriate, provider snapshots and caches before displaying a new tenant. Re-arm a revoked gate only under the documented epoch policy. This is data-layer access control, not a substitute for server authorization.

#### Standalone reads (Mode A)

The following function assumes an already initialized and authorized `ScopedHub`, a dataset ref and known stable option keys. It does not create an access policy. Map the returned rows to your adapter’s `{ value, label }` contract using your schema.

```ts
import type { ScopedHub, DatasetRef, OptionKey } from '@smilodon/data-hub';

async function readAuthorizedRows(hub: ScopedHub, ref: DatasetRef, keys: OptionKey[]) {
  const manifest = await hub.getActiveManifest(ref);
  if (!manifest) return [];
  const records = await hub.resolveByKeys(ref, manifest.datasetRevision, keys);
  return [...records.values()];
}
```

#### Separate sparse viewport host (Mode C)

This headless integration fragment assumes an authorized hub and dataset ref; it does not attach a provider to `Select` through a nonexistent prop. Your host must render the materialized rows, handle navigation, layout, accessibility and lifecycle.

```ts
import { DataHubSparseProvider } from '@smilodon/data-hub';
import { FixedHeightGeometry, SparseViewportController } from '@smilodon/core/sparse';
import type { ScopedHub, DatasetRef } from '@smilodon/data-hub';

async function openViewport(hub: ScopedHub, ref: DatasetRef) {
  const provider = new DataHubSparseProvider({ hub, ref });
  const controller = new SparseViewportController({
    dataSource: provider,
    geometry: new FixedHeightGeometry(32),
    estimatedRowHeight: 32,
    overscan: 4,
    viewportHeight: () => 320,
  });
  try {
    const snapshot = await provider.openQuery();
    controller.attachSnapshot(snapshot.id, snapshot.revision, snapshot.totalRows);
    const initial = await controller.seekToRow(0);
    const later = await controller.seekToRow(Math.max(0, snapshot.totalRows - 1));
    console.log(initial?.rows.length, later?.rows.length);
  } finally {
    controller.disconnect();
  }
}
```

When the active revision advances, old snapshot reads are stale; open a new query snapshot. Fixed geometry assumes uniform row height. For measured geometry use the separately exported measurement/anchor APIs. A sparse controller alone is not a complete combobox UI. The host must keep selection independent of materialized rows.


### Sparse viewport reference


The sparse subpath is a distinct, opt-in subsystem. Do not import its controller expecting the standard EnhancedSelect to automatically mount a sparse list. Type-only `data-provider` uses a different minimal revision model; use the exact exported provider contract for your integration.

#### `index`


```ts
/**
 * `@smilodon/core/sparse` — ADDITIVE opt-in sparse viewport entry (P04-S1 candidate).
 *
 * This entry is NOT re-exported from the main `@smilodon/core` index: importing it is an
 * explicit opt-in and adds no weight to the default bundle. It is dependency-free (no
 * `@smilodon/data-hub` requirement); providers are injected.
 *
 * It intentionally exports NO test-only mock (see `src/sparse/testing/`).
 */
export { StaleSnapshotError, AccessDeniedError, ViewportAbortedError, InvalidRangeError, WindowLengthError, clampRowRange, assertWindowLength, throwIfAborted, MAX_WINDOW_LIMIT, } from './viewport-data-source.js';
export type { QuerySnapshotId, SnapshotRevision, ViewportRowKind, ViewportRow, ViewportCounts, RowRange, RowWindow, OptionLocation, OpenQueryOptions, QuerySnapshot, SparseViewportDataSource, ViewportDataSource, NavigationIndex, } from './viewport-data-source.js';
export { SparseViewportController, } from './sparse-viewport-controller.js';
export type { ScrollAnchor, MaterializedWindow, GeometryIndex, SparseViewportOptions, } from './sparse-viewport-controller.js';
export { FixedHeightGeometry, FenwickGeometry, SparseHeightGeometry, } from './geometry.js';
export { SparseMeasuredGeometry, } from './measured-geometry.js';
export type { SparseMeasuredGeometryOptions } from './measured-geometry.js';
export { ScrollAnchorCoordinator, } from './scroll-anchor.js';
export type { AnchorState, AnchorRowResolver, AnchorGeometry, AnchorReconciliation, ScrollAnchorCoordinatorOptions, } from './scroll-anchor.js';
export { ResizeObserverMeasurementAdapter, } from './resize-observer-adapter.js';
export type { ResizeObserverLike, ResizeObserverCtor, RowHandle, ResizeObserverMeasurementAdapterOptions, } from './resize-observer-adapter.js';
export { SparseNavigator, NavigationUnavailableError, } from './sparse-navigation.js';
export type { RowTarget } from './sparse-navigation.js';
export { isValidHeight, sanitizeMeasurements, } from './measurement.js';
export type { RowMeasurement, MeasurementBatch, MeasurementApplyResult, GeometryController, } from './measurement.js';
```


#### `viewport-data-source`


```ts
/**
 * Additive Sparse Viewport contract (P04-S1 candidate).
 *
 * ADDITIVE public surface for backing an (opt-in) Smilodon Select with a
 * sparse, revision-pinned query snapshot that NEVER requires the complete
 * ordered dataset on the main thread.
 *
 * Design constraints (P04-S1 directive, Step 3):
 *  - Preserves `SelectKey` (`string | number`) compatibility everywhere keys are used.
 *  - No mandatory dependency on `@smilodon/data-hub`; this module is dependency-free
 *    (only the local `SelectKey` type). Any provider (data-hub, mock, app code) is injected.
 *  - Opaque query-snapshot identities: an old snapshot id must never silently resolve
 *    against a newly reordered dataset — stale ids fail loudly.
 *  - Explicit numeric bounds, invalid-range handling, cancellation, and result-length
 *    validation are part of the contract, not left to the implementation.
 *
 * This file introduces only TYPES + a small set of pure helpers (frozen default) and
 * error classes. It is opt-in and is NOT referenced by the legacy render path.
 */
import type { SelectKey } from '../engine/contracts.js';
/**
 * Opaque, branded query-snapshot identity. Consumers must treat it as a token they
 * pass back to the provider; they never parse it. A provider guarantees that a token
 * only ever resolves against the exact revision+query it was created for.
 */
export type QuerySnapshotId = string & {
    readonly __brand: 'QuerySnapshotId';
};
/** Monotonic revision the snapshot was computed against (brand-independent). */
export type SnapshotRevision = number;
/** The kind of logical row a window position represents. */
export type ViewportRowKind = 'option' | 'group-header';
/**
 * A single logical row delivered by a window read.
 *
 * Identity is keyed (`rowKey` / `optionKey`), never positional or DOM-derived, so it
 * survives remount/recycle. `optionIndex` is the option's ordinal among OPTIONS ONLY
 * (headers are not counted); it is `null` for a group header.
 */
export interface ViewportRow {
    /** Row identity, stable within a snapshot (and across revisions if still present). */
    readonly rowKey: string;
    readonly kind: ViewportRowKind;
    /** Ordinal among options only (0-based); `null` for a header row. */
    readonly optionIndex: number | null;
    /** Stable option key for options; `null` for a header row. */
    readonly optionKey: SelectKey | null;
    /** Group identity this row belongs to (header or member); `null` when ungrouped. */
    readonly groupKey: string | null;
    /** Whether the option is disabled (options only; `null`/absent for headers). */
    readonly disabled?: boolean;
}
/** Logical counts for a snapshot. Headers and options are counted separately. */
export interface ViewportCounts {
    /** The snapshot these counts belong to. */
    readonly snapshot: QuerySnapshotId;
    /** The revision these counts belong to. */
    readonly revision: SnapshotRevision;
    /** Total selectable/option rows (excludes headers). */
    readonly totalOptions: number;
    /** Total rows including inserted group-header rows (`totalRows >= totalOptions`). */
    readonly totalRows: number;
}
/** A range to fetch: half-open `[offset, offset + limit)` over logical rows. */
export interface RowRange {
    readonly offset: number;
    readonly limit: number;
}
/** Locate a stable option key inside a snapshot. */
export interface OptionLocation {
    /** Ordinal among options (0-based), or `null` if the key is absent from the snapshot. */
    readonly optionIndex: number | null;
    /** Logical row index of that option (headers counted), or `null` if absent. */
    readonly rowIndex: number | null;
}
/** Result of a window read, validated by the caller. */
export interface RowWindow {
    readonly snapshot: QuerySnapshotId;
    readonly revision: SnapshotRevision;
    /** The requested range (after clamping). */
    readonly range: RowRange;
    /** Rows in logical order; `rows.length <= range.limit`. */
    readonly rows: readonly ViewportRow[];
}
/** Options accepted when opening a snapshot. */
export interface OpenQueryOptions {
    /** Search/query text for the snapshot ordering (empty = full dataset order). */
    readonly query?: string;
    /** If set, order selected options first (within their groups when grouped). */
    readonly selectedFirst?: ReadonlySet<SelectKey>;
    /**
     * Explicit query revision. When omitted the provider uses its current revision.
     * The returned snapshot id is pinned to this revision.
     */
    readonly revision?: SnapshotRevision;
    /** Cancellation for the (async) open. */
    readonly signal?: AbortSignal;
}
/** A pinned query snapshot handle returned by `openQuery`. */
export interface QuerySnapshot extends ViewportCounts {
    readonly id: QuerySnapshotId;
}
/**
 * Error thrown/resolved when a snapshot id no longer maps to a live, current
 * snapshot (e.g. it was released, superseded, or the revision advanced).
 * An old id must NEVER silently resolve to a reordered dataset.
 */
export declare class StaleSnapshotError extends Error {
    readonly snapshot: QuerySnapshotId;
    constructor(snapshot: QuerySnapshotId, message?: string);
}
/** Error thrown/resolved when the caller is not permitted to read the snapshot. */
export declare class AccessDeniedError extends Error {
    readonly snapshot: QuerySnapshotId | null;
    constructor(snapshot: QuerySnapshotId | null, message?: string);
}
/** Error thrown when an in-flight read is cancelled via `AbortSignal`. */
export declare class ViewportAbortedError extends Error {
    constructor(message?: string);
}
/** Error thrown when a range is structurally invalid (bounds/limit/offset). */
export declare class InvalidRangeError extends Error {
    readonly range: RowRange;
    constructor(range: RowRange, message: string);
}
/** Error thrown when a provider returns a window that violates result-length rules. */
export declare class WindowLengthError extends Error {
    readonly range: RowRange;
    readonly returned: number;
    constructor(range: RowRange, returned: number, message: string);
}
/**
 * The sparse viewport data source contract (candidate).
 *
 * Every read is pinned to a `QuerySnapshotId`. Implementations MUST serve a window in
 * O(limit) and MUST NOT materialize rows before `offset`. A read tied to a non-current
 * or released snapshot MUST reject with {@link StaleSnapshotError}; access violations
 * MUST reject with {@link AccessDeniedError}.
 */
export interface SparseViewportDataSource {
    /** Open (pin) a query snapshot. Async; cancellable via `options.signal`. */
    openQuery(options?: OpenQueryOptions): Promise<QuerySnapshot>;
    /** Exact logical counts for a live snapshot. Rejects {@link StaleSnapshotError} otherwise. */
    getCounts(snapshot: QuerySnapshotId, signal?: AbortSignal): Promise<ViewportCounts>;
    /** Fetch `range` rows of a snapshot. See result-length rules. */
    getRows(snapshot: QuerySnapshotId, range: RowRange, signal?: AbortSignal): Promise<RowWindow>;
    /** Point-query a stable option key within a snapshot (no scan). */
    locateOption(snapshot: QuerySnapshotId, optionKey: SelectKey, signal?: AbortSignal): Promise<OptionLocation>;
    /**
     * Optional navigation-index capability: resolve the FIRST/LAST selectable (non-disabled,
     * option) row and the NEXT/PREVIOUS eligible row relative to an option, WITHOUT
     * enumerating preceding rows. Providers that cannot do this efficiently must omit it;
     * callers must then not assume deep O(N)-free navigation (see AUDIT-DEPENDENCY-MAP §4).
     */
    navigationIndex?(snapshot: QuerySnapshotId): NavigationIndex;
}
/**
 * Sparse-safe navigation over eligible (selectable) options of a snapshot.
 *
 * This is the explicit capability proposed in place of an unbounded scan. Each query is
 * O(log n) or O(1) for a provider that maintains an eligibility index; the interface
 * itself only promises "does not require enumerating preceding rows".
 */
export interface NavigationIndex {
    /** Logical row index of the first selectable option (final visual order), or null. */
    firstSelectable(signal?: AbortSignal): Promise<number | null>;
    /** Logical row index of the last selectable option (final visual order), or null. */
    lastSelectable(signal?: AbortSignal): Promise<number | null>;
    /** Logical row index of the next selectable option after `optionIndex`, or null. */
    nextSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null>;
    /** Logical row index of the previous selectable option before `optionIndex`, or null. */
    previousSelectable(optionIndex: number, signal?: AbortSignal): Promise<number | null>;
}
/** Release a snapshot and cancel any outstanding work tied to it. */
export interface ViewportDataSource extends SparseViewportDataSource {
    /** Release the snapshot; subsequent reads reject with {@link StaleSnapshotError}. */
    release(snapshot: QuerySnapshotId): void;
}
/** A sane structural limit to prevent absurd allocations from a bad range. */
export declare const MAX_WINDOW_LIMIT = 100000;
/**
 * Validate and clamp a requested `RowRange` to `[0, totalRows)`.
 *
 * Returns the clamped range. Throws {@link InvalidRangeError} for structurally invalid
 * input (non-integer/negative offset, non-integer/non-positive limit, or a limit above
 * {@link MAX_WINDOW_LIMIT}). Clamping (not erroring) is used for out-of-bounds offsets so
 * a scroll-past-end yields an empty tail rather than a fault.
 */
export declare function clampRowRange(range: RowRange, totalRows: number): RowRange;
/**
 * Validate that a returned window respects the contract:
 *  - `rows.length` equals the (clamped) requested `limit`, unless the range reaches the
 *    end of the snapshot (in which case it equals `totalRows - offset`);
 *  - every option row has a non-null `optionKey`, `optionIndex`, and (if grouped) group;
 *  - every header row has `optionKey === null` and `optionIndex === null`.
 *
 * Throws {@link WindowLengthError} or returns the window unchanged.
 */
export declare function assertWindowLength(window: RowWindow, totalRows: number): RowWindow;
/** Throw {@link ViewportAbortedError} if the signal is already aborted. */
export declare function throwIfAborted(signal?: AbortSignal): void;
```


#### `sparse-viewport-controller`


```ts
/**
 * P04-S1 — Opt-in sparse viewport controller (candidate, ADDITIVE).
 *
 * A separate, opt-in execution path that backs a select popup from a
 * {@link ViewportDataSource} using a LOGICAL row count for geometry and a
 * MATERIALIZED WINDOW (plus bounded overscan) for DOM. It is deliberately NOT
 * wired into {@link EnhancedSelect}'s default render path.
 *
 * Guarantees (directive Step 5):
 *  1. Geometry/scrollbar sizing use the logical row count (no key array).
 *  2. Only the requested viewport + bounded overscan is materialized.
 *  3. Stable option keys are independent of row position.
 *  4. Structural group-header rows are distinguished from selectable options.
 *  5. Selection identity is kept independently of mounted DOM elements.
 *  6. Async windows are generation-validated.
 *  7. Old windows never overwrite newer query/scope state.
 *  8. Scroll anchors are preserved across compatible updates.
 *  9. Query snapshots + outstanding work are released on disconnect().
 *
 * The controller never builds a full `filteredKeys`/`displayIndex` map: it only
 * ever holds the current window's rows. Geometry is delegated to an injected
 * {@link GeometryIndex} so the prototype can compare fixed-height, Fenwick, and
 * sparse-correction strategies (Step 8).
 */
import type { SelectKey } from '../engine/contracts.js';
import { type QuerySnapshotId, type ViewportDataSource, type ViewportRow } from './viewport-data-source.js';
/** The scroll anchor: a stable key plus its intra-row pixel offset. */
export interface ScrollAnchor {
    readonly rowKey: string;
    /** Pixel offset of the row top relative to the viewport top (usually 0). */
    readonly offsetPx: number;
}
/** A materialized window state (the only rows the controller holds). */
export interface MaterializedWindow {
    readonly snapshot: QuerySnapshotId;
    readonly revision: number;
    /** Logical row index of the first materialized row. */
    readonly startRow: number;
    /** Logical row index AFTER the last materialized row (exclusive). */
    readonly endRow: number;
    readonly rows: readonly ViewportRow[];
}
/** Geometry strategy used to size the logical row space without materializing it. */
export interface GeometryIndex {
    /** Total pixel height for `rowCount` logical rows (drives scrollbar). */
    totalHeight(rowCount: number): number;
    /** First logical row intersecting pixel offset `scrollTop`. */
    rowAtOffset(scrollTop: number, rowCount: number): number;
    /** Pixel offset (top) of logical row `rowIndex`. */
    offsetOfRow(rowIndex: number, rowCount: number): number;
    /** Optional: report measured heights for windowed rows (sparse correction). */
    measure?(rowIndex: number, heightPx: number): void;
}
export interface SparseViewportOptions {
    readonly dataSource: ViewportDataSource;
    readonly geometry: GeometryIndex;
    /** Rows rendered above and below the visible window. Default 4. */
    readonly overscan?: number;
    /** Fixed row height used to estimate the visible count. Default 0 (see measure). */
    readonly estimatedRowHeight?: number;
    /**
     * Optional viewport accessors. When omitted the controller works in a headless
     * "intent" mode (useful for tests) and simply records the desired window.
     */
    readonly viewportHeight?: () => number;
    readonly scrollTop?: () => number;
    /** Called when the materialized window changes and the DOM should re-render. */
    readonly onWindowChange?: (window: MaterializedWindow) => void;
}
/**
 * Sparse viewport controller. One logical "scope" (query snapshot) is live at a time;
 * a new scope supersedes the old one via a monotonic generation.
 */
export declare class SparseViewportController {
    constructor(options: SparseViewportOptions);
    /**
     * Open a new scope from a snapshot. Supersedes any in-flight window (generation
     * bump) and adopts the snapshot's logical counts for geometry.
     */
    attachSnapshot(snapshot: QuerySnapshotId, revision: number, logicalRowCount: number): void;
    /** Total scroll height from logical row count (no materialization). */
    totalHeight(): number;
    /** Logical row at a pixel offset (drives direct deep-scroll seeks). */
    rowAtOffset(scrollTop: number): number;
    /** Pixel offset for a logical row (drives End/scroll-to). */
    offsetOfRow(rowIndex: number): number;
    /**
     * Resolve the window that should be materialized for the current scroll offset
     * and load exactly that (plus overscan). Returns the applied window, or null if a
     * newer generation superseded this call (stale windows never apply).
     */
    seekToOffset(scrollTop: number): Promise<MaterializedWindow | null>;
    seekToRow(startRow: number): Promise<MaterializedWindow | null>;
    /** Replace the selection set; identity persists across windows/remounts. */
    setSelectedKeys(keys: Iterable<SelectKey>): void;
    isSelected(key: SelectKey): boolean;
    /** Selected-option rows inside the current window (resolved by key, not index). */
    selectedRowsInWindow(): ViewportRow[];
    /** Capture the current top-of-viewport anchor (stable key + offset). */
    captureAnchor(): ScrollAnchor | null;
    getAnchor(): ScrollAnchor | null;
    /**
     * Restore a compatible update's scroll position: locate the anchor row in the
     * (possibly re-ordered) snapshot and return the pixel offset to scroll to. The caller
     * applies this to the container; the controller does not touch the DOM.
     */
    anchorTargetOffset(): number | null;
    getWindow(): MaterializedWindow | null;
    get logicalCount(): number;
    get currentGeneration(): number;
    /** Release the snapshot and cancel outstanding work. Idempotent. */
    disconnect(): void;
    get isDisposed(): boolean;
}
```


#### `geometry`


```ts
import type { GeometryIndex } from './sparse-viewport-controller.js';
/** Uniform-height geometry. */
export declare class FixedHeightGeometry implements GeometryIndex {
    constructor(rowHeight: number);
    totalHeight(rowCount: number): number;
    rowAtOffset(scrollTop: number, rowCount: number): number;
    offsetOfRow(rowIndex: number, rowCount: number): number;
}
/**
 * Fenwick-backed variable-height geometry. Heights default to `baseHeight`; measured
 * rows override. Any change to a height is an O(log n) Fenwick update.
 */
export declare class FenwickGeometry implements GeometryIndex {
    constructor(baseHeight: number);
    totalHeight(rowCount: number): number;
    rowAtOffset(scrollTop: number, rowCount: number): number;
    offsetOfRow(rowIndex: number, rowCount: number): number;
    measure(rowIndex: number, heightPx: number): void;
}
/**
 * Sparse-height geometry: base estimate + sparse measured overrides.
 *
 * `offsetOfRow` = rowIndex*base + sum(delta for measured indices < rowIndex). Deltas are
 * kept in a sorted array with a running prefix so lookups are O(log k). With no
 * measurements this is exactly FixedHeightGeometry (O(1)).
 */
export declare class SparseHeightGeometry implements GeometryIndex {
    constructor(baseHeight: number);
    totalHeight(rowCount: number): number;
    rowAtOffset(scrollTop: number, rowCount: number): number;
    offsetOfRow(rowIndex: number, rowCount: number): number;
    measure(rowIndex: number, heightPx: number): void;
    get measuredCount(): number;
}
```


#### `measured-geometry`


```ts
import type { GeometryIndex } from './sparse-viewport-controller.js';
import type { QuerySnapshotId, SnapshotRevision, ViewportRow } from './viewport-data-source.js';
import { type GeometryController, type MeasurementApplyResult, type MeasurementBatch } from './measurement.js';
export interface SparseMeasuredGeometryOptions {
    /** Estimated height for an unmeasured option row (px). Default 32. */
    readonly estimatedOptionHeight?: number;
    /** Estimated height for an unmeasured group-header row (px). Default 32. */
    readonly estimatedHeaderHeight?: number;
}
export declare class SparseMeasuredGeometry implements GeometryController, GeometryIndex {
    constructor(options?: SparseMeasuredGeometryOptions);
    get snapshotId(): QuerySnapshotId | null;
    get layoutGeneration(): number;
    reset(snapshotId: QuerySnapshotId, revision: SnapshotRevision, rows: readonly ViewportRow[]): void;
    invalidate(): number;
    reportMeasurements(batch: MeasurementBatch): MeasurementApplyResult;
    totalHeight(rowCount?: number): number;
    rowAtOffset(scrollTop: number, rowCount?: number): number;
    offsetOfRow(rowIndex: number, rowCount?: number): number;
    heightOfRow(rowIndex: number): number;
    isMeasured(rowIndex: number): boolean;
    /** Optional scalar fast path (GeometryIndex.measure) — routes through the measured set. */
    measure(rowIndex: number, heightPx: number): void;
    dispose(): void;
}
```


#### `measurement`


```ts
/**
 * P04-S3 (W02) — Revision-aware measurement contract.
 *
 * Variable-height rows are measured in the BROWSER (via a ResizeObserver adapter, W05) and
 * must flow back into the core geometry subsystem in a controlled, batched way. This file
 * defines the ONLY public shape by which measurement enters core geometry:
 *
 *   - {@link RowMeasurement}   — one row's measured height, identified by a STABLE row key
 *                                (never a DOM node, never a positional index).
 *   - {@link MeasurementBatch} — a set of measurements stamped with the snapshot id AND the
 *                                layout generation they were taken under. A batch that does
 *                                not match the live snapshot / layout generation is STALE and
 *                                must be rejected wholesale.
 *   - {@link GeometryController} — the capability a geometry strategy exposes to receive
 *                                batches and answer the geometry queries the viewport needs.
 *
 * Design rules (P04-S3 W02 requirements 1–10):
 *   1. Identity is the stable row key (optionKey / group-header key), NOT the DOM node and
 *      NOT a positional index — DOM nodes are recycled, indices shift as measurement lands.
 *   2. A batch carries `snapshotId` + `layoutGeneration`; a controller MUST reject a batch
 *      whose snapshot or generation does not match the current one (no cross-snapshot leaks).
 *   3. Non-finite / zero / negative heights are rejected (invalid measurements never enter).
 *   4. Fractional pixel heights are preserved (sub-pixel layout is real).
 *   5. Group-header and option rows may have DISTINCT baseline estimates.
 *   6. Invalidation (font/width/density/renderer/policy change) bumps `layoutGeneration`,
 *      making any in-flight measurement batch stale.
 *   7. Unmounted rows keep their estimate (only measured rows carry corrections).
 *   8. Reporting measurements MUST NOT change selection, active key, or revision.
 *   9. Geometry state is bounded (one entry per measured-but-not-estimate row) and disposable.
 *  10. Measurement never triggers a full hydration / row materialization.
 *
 * This entry is opt-in and additive; the legacy render path is untouched.
 */
import type { QuerySnapshotId, SnapshotRevision, ViewportRow, ViewportRowKind } from './viewport-data-source.js';
/** One measured row height, keyed by the row's stable identity (not a DOM node). */
export interface RowMeasurement {
    /** Stable row identity within a snapshot (`ViewportRow.rowKey`). */
    readonly rowKey: string;
    /** Measured content height in CSS pixels. Must be finite and > 0. */
    readonly heightPx: number;
    /**
     * Optional row kind, so a controller can validate the height against the correct
     * baseline (header vs option). When omitted the controller infers from its window.
     */
    readonly kind?: ViewportRowKind;
}
/** A batch of measurements taken under one snapshot + layout generation. */
export interface MeasurementBatch {
    /** Snapshot the measurements belong to; must match the controller's live snapshot. */
    readonly snapshotId: QuerySnapshotId;
    /** Monotonic layout generation the measurements were taken under (invalidated on relayout). */
    readonly layoutGeneration: number;
    /** Revision the snapshot was pinned to (for observability; must not be mutated by report). */
    readonly revision: SnapshotRevision;
    /** The measurements themselves (may be empty). */
    readonly measurements: readonly RowMeasurement[];
}
/** Result of applying a batch, for tests/telemetry. */
export interface MeasurementApplyResult {
    /** Measurements accepted into geometry (valid, current snapshot/generation, known row). */
    readonly applied: number;
    /** Measurements rejected (stale batch, invalid height, or unknown row). */
    readonly rejected: number;
    /** Why the whole batch was rejected, if it was (stale snapshot / stale generation). */
    readonly batchRejected?: 'stale-snapshot' | 'stale-generation';
}
/**
 * The capability a geometry strategy exposes to the viewport to receive measurement and
 * answer geometry queries. This is the single surface W03's height index implements.
 *
 * It is intentionally decoupled from {@link GeometryIndex} (which remains the read-only
 * `totalHeight`/`rowAtOffset`/`offsetOfRow` shape the controller already injects): a
 * geometry strategy MAY implement both, but the measurement input is this richer contract.
 */
export interface GeometryController {
    /** The snapshot this controller is currently measuring for (null before first attach). */
    readonly snapshotId: QuerySnapshotId | null;
    /** The layout generation measurements must match (bumped on invalidation). */
    readonly layoutGeneration: number;
    /**
     * Report a batch of measured heights. Returns how many were applied vs rejected.
     * MUST NOT throw on invalid individual measurements (they are counted as rejected);
     * MUST reject a stale batch wholesale (matching `MeasurementApplyResult.batchRejected`).
     */
    reportMeasurements(batch: MeasurementBatch): MeasurementApplyResult;
    /**
     * Re-baseline for a new snapshot / row set. Resets measured corrections (a new snapshot
     * can reorder rows, so old ordinal corrections are meaningless). Unmeasured rows use the
     * per-kind estimate.
     */
    reset(snapshotId: QuerySnapshotId, revision: SnapshotRevision, rows: readonly ViewportRow[]): void;
    /**
     * Invalidate all measurements and bump `layoutGeneration` (font/width/density/renderer/
     * policy change). Returns the NEW layout generation. Any in-flight batch a caller holds
     * from before this call becomes stale and will be rejected on report.
     */
    invalidate(): number;
    /** Total pixel height for the current row set (drives the scrollbar). */
    totalHeight(): number;
    /** First logical row intersecting pixel offset `scrollTop`. */
    rowAtOffset(scrollTop: number): number;
    /** Pixel offset (top) of logical row `rowIndex`. */
    offsetOfRow(rowIndex: number): number;
    /** A row's currently effective height (measured if known, else the class estimate). */
    heightOfRow(rowIndex: number): number;
    /** Whether a given logical row has been measured (vs still on its estimate). */
    isMeasured(rowIndex: number): boolean;
    /** Release all state (bounded teardown). Idempotent. */
    dispose(): void;
}
/** True when a height is usable: finite and strictly positive. */
export declare function isValidHeight(heightPx: number): boolean;
/**
 * Validate/normalize a batch WITHOUT applying it: drops invalid individual measurements
 * (non-finite / ≤ 0 / non-string key) and returns the survivors. Does not decide staleness
 * (that requires the controller's live snapshot/generation). Preserves fractional heights.
 */
export declare function sanitizeMeasurements(measurements: readonly RowMeasurement[]): RowMeasurement[];
```


#### `scroll-anchor`


```ts
/**
 * P04-S3 (W04) — Scroll-anchor coordination.
 *
 * The single place that decides how a **measurement correction** or a **compatible update**
 * translates into a scroll-position change. Per ADR-011 the scroll coordinator is the ONE
 * authority allowed to move the scroll position; this class computes the *delta* to apply and
 * lets the caller (adapter, W05) apply it exactly once per frame. It never touches the DOM.
 *
 * Anchor identity (per ADR-011 boundary table):
 *   - stable row KEY (optionKey / group-header key), NOT a DOM node or index
 *   - the query SNAPSHOT the anchor was taken in (so a foreign snapshot can't resolve it)
 *   - the intra-row DISPLACEMENT (px from the row top to the viewport top)
 *
 * Behaviors (P04-S3 W04):
 *   - A measurement that grows/shrinks rows ABOVE the anchor leaves the anchor visually fixed
 *     (the correction delta is added back), so the content under the viewport does not jump.
 *   - A measurement BELOW the anchor produces no scroll change.
 *   - When the anchor row is no longer present in the (re-ordered) snapshot, an EXPLICIT
 *     fallback is used (retain a nearest-surviving key if provided, else keep the pixel offset)
 *     — never silently jump to the top or to a stale ordinal.
 *   - Reporting measurements never changes selection / active key / revision (this class only
 *     reads geometry, never selection).
 */
import type { QuerySnapshotId } from './viewport-data-source.js';
/** The scroll anchor: stable key + snapshot + intra-row displacement. */
export interface AnchorState {
    /** Stable row identity (optionKey / group-header key). */
    readonly rowKey: string;
    /** Snapshot the anchor was captured in. */
    readonly snapshotId: QuerySnapshotId;
    /** Pixel displacement of the row top relative to the viewport top at capture time. */
    readonly displacementPx: number;
}
/**
 * Resolves stable keys <-> logical ordinals for a snapshot WITHOUT materializing rows.
 * The viewport controller / provider supplies this (e.g. via `locateOption`). Returning
 * `null` means "not present in this snapshot" -> triggers the fallback path.
 *
 * `keyOfOrdinal` is OPTIONAL but STRONGLY recommended: without it the coordinator cannot
 * capture an anchor (capture needs to know which key is at the top-of-viewport ordinal).
 * The reverse (`ordinalOfKey`) is required to re-locate the anchor after updates.
 */
export interface AnchorRowResolver {
    /** Logical row ordinal of `rowKey` in `snapshotId`, or null if absent. */
    ordinalOfKey(snapshotId: QuerySnapshotId, rowKey: string): number | null;
    /** Stable row key at logical ordinal `o` in `snapshotId`, or null if out of range. */
    keyOfOrdinal?(snapshotId: QuerySnapshotId, ordinal: number): string | null;
}
/** Geometry surface the coordinator reads (a subset of GeometryIndex / GeometryController). */
export interface AnchorGeometry {
    offsetOfRow(rowIndex: number): number;
    rowAtOffset(scrollTop: number): number;
}
/**
 * Result of an anchor-preserving reconciliation.
 * - `apply`: the delta (px) to add to `scrollTop` (0 = no change).
 * - `targetScrollTop`: the absolute scroll top the coordinator recommends (when known).
 * - `fellBack`: true when the anchor key was absent and the fallback policy was used.
 * - `reason`: diagnostic.
 */
export interface AnchorReconciliation {
    readonly apply: number;
    readonly targetScrollTop: number | null;
    readonly fellBack: boolean;
    readonly reason: 'above' | 'at-or-below' | 'fallback-retain-offset' | 'fallback-nearest' | 'no-anchor';
}
export interface ScrollAnchorCoordinatorOptions {
    /** The row resolver (key<->ordinal). Required to re-locate the anchor after updates. */
    readonly resolver: AnchorRowResolver;
    /** The geometry the coordinator reads offsets from. */
    readonly geometry: AnchorGeometry;
    /**
     * Called to find the nearest SURVIVING key when the anchor key disappears. Optional; when
     * omitted, the fallback retains the absolute pixel offset (no jump). When provided it returns
     * a surviving rowKey (e.g. the nearest selected/active row that is still present).
     */
    readonly nearestSurvivingKey?: (snapshotId: QuerySnapshotId, lostKey: string) => string | null;
}
/**
 * Coordinates scroll anchoring against measurement-driven geometry changes. One coordinator per
 * scroll container. Stateless w.r.t. the DOM: it only computes deltas.
 */
export declare class ScrollAnchorCoordinator {
    constructor(options: ScrollAnchorCoordinatorOptions);
    /** The current anchor, if any. */
    getAnchor(): AnchorState | null;
    /** Capture the anchor from the CURRENT scroll position: the top row + its displacement. */
    capture(scrollTop: number, snapshotId: QuerySnapshotId): AnchorState | null;
    /** Clear the anchor (e.g. on disconnect). */
    clear(): void;
    /**
     * Reconcile the anchor after geometry changed (e.g. measurement landed) at the given
     * `currentScrollTop`, in the given `snapshotId`. Returns the delta to apply.
     */
    reconcile(currentScrollTop: number, snapshotId: QuerySnapshotId): AnchorReconciliation;
    /**
     * Compute the scroll offset that reveals a target row (selected-first / Home / End), placing
     * it at the top of the viewport. Pure; the caller applies it via the coordinator.
     */
    revealTarget(snapshotId: QuerySnapshotId, rowKey: string): number | null;
}
```


#### `resize-observer-adapter`


```ts
/**
 * P04-S3 (W05) — Real DOM `ResizeObserver` measurement adapter.
 *
 * Bridges the BROWSER DOM boundary (true row heights) into the core measurement contract
 * ({@link GeometryController.reportMeasurements}). Per ADR-011 the browser is the only
 * producer of true heights; this adapter is that producer. It:
 *
 *  - observes ONLY the currently mounted row elements (never the whole logical list);
 *  - disconnects observers when a row element is unobserved/recycled or the adapter is
 *    destroyed (no observer leaks across remounts);
 *  - COALESCES observations into bounded batches emitted at most once per animation frame;
 *  - never triggers synchronous layout reads in a write loop — heights come from the
 *    `ResizeObserver` entry's `contentRect`/`borderBoxSize` (already measured by the browser);
 *  - tags every batch with the snapshot id + layout generation the adapter was configured
 *    for, so a batch that spans an invalidation is rejected by the controller (staleness);
 *  - is SSR-safe: importing it never touches `window`/`document` at module load, and
 *    constructing it in a non-DOM environment yields an inert adapter.
 *
 * The adapter does NOT move the scroll position. Scroll correction is the coordinator's job
 * (W04); the adapter only supplies fresh geometry. The render/DOM layer wires the coordinator's
 * frame-bounded apply, keeping scroll-position authority singular (ADR-011 §2.2) and avoiding
 * a fight with native scroll anchoring.
 *
 * The adapter is dependency-free (no `@smilodon/data-hub`, no `idb`) — safe to bundle in the
 * opt-in `@smilodon/core/sparse` entry.
 */
import type { QuerySnapshotId } from './viewport-data-source.js';
import type { GeometryController } from './measurement.js';
/** Minimal subset of the DOM `ResizeObserver` we depend on (injectable for tests/SSR). */
export interface ResizeObserverLike {
    observe(target: Element): void;
    unobserve(target: Element): void;
    disconnect(): void;
}
export type ResizeObserverCtor = new (callback: ResizeObserverCallback) => ResizeObserverLike;
/** Minimal `Element` surface the adapter reads (injectable). */
export interface MeasurableElement {
    readonly __rowKey?: string;
}
/** An observed element plus the stable row key it represents. */
export interface RowHandle {
    /** The mounted DOM element for a row. */
    readonly element: Element;
    /** Stable row identity for the element (optionKey / group-header key). */
    readonly rowKey: string;
}
export interface ResizeObserverMeasurementAdapterOptions {
    /** The geometry controller to which batched measurements are reported. */
    readonly geometry: GeometryController;
    /** Snapshot the adapter is measuring for (batches are stamped with this). */
    readonly snapshotId: QuerySnapshotId;
    /** Revision the snapshot is pinned to (stamped on batches; not mutated). */
    readonly revision: number;
    /** Injected `ResizeObserver` constructor (defaults to `globalThis.ResizeObserver`). */
    readonly ResizeObserver?: ResizeObserverCtor | null;
    /** Scheduler used to coalesce a frame (defaults to `requestAnimationFrame`, else setTimeout). */
    readonly schedule?: (cb: () => void) => void;
    /**
     * Read a row element's measured height in px. Defaults to the ResizeObserver content height
     * captured on the entry; when an explicit reader is given it wins (useful for tests and for
     * sub-pixel border-box reads).
     */
    readonly readHeight?: (element: Element) => number;
    /** Ignore heights below this (px) to avoid 0-height rows while hidden. Default 0.5. */
    readonly minHeightPx?: number;
}
/**
 * A DOM measurement producer. Call {@link updateRows} whenever the mounted window changes to
 * reconcile the observed set; observations flow to the controller through coalesced batches.
 */
export declare class ResizeObserverMeasurementAdapter {
    constructor(options: ResizeObserverMeasurementAdapterOptions);
    /** True when a real ResizeObserver is attached (false in SSR / when no ctor is available). */
    get isActive(): boolean;
    /**
     * Reconcile the observed set to exactly `handles`: observe new rows, unobserve recycled ones.
     * Safe to call on every render with the full visible window.
     */
    updateRows(handles: readonly RowHandle[]): void;
    /** Force-flush any pending measurements now (normally the frame does this). */
    flush(): void;
    /** Disconnect all observers and drop pending state. Idempotent. */
    destroy(): void;
}
```


#### `sparse-navigation`


```ts
/**
 * P04-S1 Step 6 — Sparse deep random-access navigation.
 *
 * Resolves movement to first / last selectable option and — crucially — the "End" target
 * in the FINAL VISUAL ORDER without enumerating preceding rows. It relies on the provider's
 * explicit {@link NavigationIndex} capability (see viewport-data-source.ts). If a provider
 * does not offer it, this module does NOT silently fall back to an unbounded scan: it
 * throws {@link NavigationUnavailableError} so callers can report the limitation.
 *
 * The controller (sparse-viewport-controller.ts) only ever holds a materialized window;
 * these operations return LOGICAL ROW INDICES which the caller turns into a scroll offset
 * (via geometry) and a window seek, never a full-array scan.
 */
import type { SparseViewportDataSource, QuerySnapshotId } from './viewport-data-source.js';
/** Raised when a provider cannot serve navigation without an O(N) scan. */
export declare class NavigationUnavailableError extends Error {
    constructor(message?: string);
}
/** A logical row index target (headers counted). */
export interface RowTarget {
    readonly rowIndex: number;
}
export declare class SparseNavigator {
    constructor(dataSource: SparseViewportDataSource, snapshot: QuerySnapshotId);
    /** Logical row of the first selectable option (final visual order). */
    firstRow(): Promise<RowTarget | null>;
    /** Logical row of the last selectable option (final visual order) — the End target. */
    lastRow(): Promise<RowTarget | null>;
    /** Next selectable option's row after `optionIndex`, skipping disabled options + headers. */
    nextRow(optionIndex: number): Promise<RowTarget | null>;
    /** Previous selectable option's row before `optionIndex`. */
    previousRow(optionIndex: number): Promise<RowTarget | null>;
}
```


#### Separate types-only data-provider entry


```ts
/**
 * Sparse viewport data-provider contract (types-only).
 *
 * ADDITIVE, TYPES-ONLY public subpath (`@smilodon/core/data-provider`) per ADR-001 D3 and
 * P01 gate decision D2 (V2-GATE-002: ACCEPT keep-in-Core). This module contains ONLY type
 * declarations — no runtime values, classes, or functions — so it compiles to an empty module
 * and introduces no runtime edge or bundle weight. Core consumes this interface structurally;
 * the implementation is injected by the application or by `@smilodon/data-hub`.
 *
 * This file duplicates the minimal identity/revision types that Data Hub also defines
 * independently (D1) so there is no runtime coupling; the two are structurally identical and
 * verified by the package-boundary spike.
 */
/** Monotonic revision; readers pin every request to the revision they were computed against. */
export type Revision = number & {
    readonly __brand: 'Revision';
};
/** What kind of row a viewport position represents. */
export type RowKind = 'option' | 'group-header';
/** A single row returned by a windowed read (identity is keyed, never positional/DOM). */
export interface ViewportRow {
    /** Row identity, stable across DOM recycling (and across revisions if still present). */
    readonly rowKey: string;
    readonly kind: RowKind;
    /** Logical option index (options only); null for a header row. */
    readonly optionIndex: number | null;
    /** Stable option key (options only); null for a header row. */
    readonly optionKey: string | null;
    /** Group id this row belongs to (header or member). */
    readonly groupKey: string | null;
}
/** The pinned snapshot metadata for the current query result. */
export interface ViewportSnapshot {
    /** The revision the counts below belong to. */
    readonly revision: Revision;
    /** Total logical options in the current query result. */
    readonly totalOptions: number;
    /** Total rows including inserted group-header rows (`totalRows >= totalOptions`). */
    readonly totalRows: number;
}
/** A row height measurement reported back by the viewport (geometry feedback). */
export interface RowMeasurement {
    readonly rowKey: string;
    readonly heightPx: number;
}
/**
 * Sparse, revision-pinned data source. Implementations MUST serve windows in O(limit) and
 * MUST NOT materialize rows before `offset`. A read pinned to a non-current revision is
 * rejected as stale — never silently mixed.
 */
export interface ViewportDataSource {
    /** Current pinned snapshot; null before the first build. */
    snapshot(): ViewportSnapshot | null;
    /** Return rows [offset, offset+limit) of the given revision. */
    getRowWindow(revision: Revision, offset: number, limit: number): Promise<readonly ViewportRow[]>;
    /** Map a stable option key to its logical option index, or null if absent. */
    locateOption(revision: Revision, optionKey: string): Promise<number | null>;
    /** Map a logical option index to its row index (headers counted). */
    optionIndexToRowIndex(revision: Revision, optionIndex: number): Promise<number | null>;
    /** Acknowledge rows measured by the viewport (height feedback). No-op for fixed-height. */
    measureRows?(revision: Revision, rows: readonly RowMeasurement[]): void;
}
```


## 12 Public API and TypeScript contracts

This appendix gives a source-based API inventory for the main runtime. The declarations are reference excerpts, not a new package or instructions to import internal files. Use the public export map documented above and the actual declarations from the installed artifact. Source declarations and historical docs can diverge; the package version and its emitted declarations must match.


### Public export and declaration reference


Reference-only excerpts from the supplied package artifact. Use the package import in application source; do not copy declaration internals into your project. Exported types may describe a wider surface than the runtime paths qualified in the supplied test evidence.

#### `dist/types/src/index.d.ts`


```ts
export * from './types.js';
export type { SelectEventDetail, OpenEventDetail, CloseEventDetail, SearchEventDetail, ChangeEventDetail, LoadMoreEventDetail, RemoveEventDetail, ClearEventDetail, EmptyStateReason, EmptyStateContext, EmptyStateChangeDetail, ErrorEventDetail, PageLoadedEventDetail, GroupedItem, RemoteConfig, Placement, Strategy, NativeSelectOptions, RendererHelpers, SelectEventsDetailMap, SelectEventName } from './types.js';
export type { CustomOptionContract, CustomOptionContext, CustomOptionFactory, ExtendedSelectItem, OptionRendererMode, CustomOptionConfig, CustomOptionEvents } from './types/custom-option.js';
export * from './renderers/contracts.js';
export * from './engine/index.js';
export * from './platform/web/index.js';
export * from './components/native-select.js';
export * from './components/enhanced-select.js';
export * from './components/select-option.js';
export * from './config/global-config.js';
export { validateScrollToSelectedConfig, validateSelectedOptionsConfig, validateSelectedOptionsConfigUpdate, } from './config/public-config.js';
export type { PublicConfigIssue, PublicConfigValidationResult } from './config/public-config.js';
export type * from './data-loading/public-types.js';
export type * from './data-loading/presentation-refresh.js';
export { validateDataLoadingConfig } from './data-loading/public-config.js';
export type { SelectionConfig } from './config/global-config.js';
export type { SelectionConfig as EngineSelectionConfig } from './engine/selection-policy.js';
export { FenwickTree } from './utils/fenwick-tree.js';
export { DOMPool } from './utils/dom-pool.js';
export { WorkerManager, getWorkerManager } from './utils/worker-manager.js';
export { PerformanceTelemetry, getTelemetry, measureAsync, measureSync } from './utils/telemetry.js';
export { Virtualizer } from './utils/virtualizer.js';
export { OptionRenderer } from './utils/option-renderer.js';
export { CustomOptionPool } from './utils/custom-option-pool.js';
export { valuesEqual, arrayIncludesValue, arraysEqualByValue } from './utils/value-equality.js';
export { setHTMLSanitizer, getHTMLSanitizer, sanitizeHTML, createElement, setCSSProperties, CSPFeatures, detectEnvironment, containsSuspiciousPatterns, escapeHTML, escapeAttribute, validateTemplate, createTextNode, setTextContent } from './utils/security.js';
export { applyClasses, toggleClass, setCustomProperties, getCustomProperty, removeCustomProperty, defaultTheme, applyDefaultTheme, shadowDOMStyles, injectShadowStyles, hasOverflowHiddenAncestor, warnCSPViolation } from './utils/csp-styles.js';
export type { HTMLSanitizer, EnvironmentCapabilities } from './utils/security.js';
```


#### `dist/types/src/types.d.ts`


```ts
import type { KnownLimitationId, LimitationControlMode, LimitationPolicy } from './types/limitation.js';
export type { KnownLimitationId, LimitationControlMode, LimitationPolicy } from './types/limitation.js';
export type Placement = 'top' | 'bottom' | 'left' | 'right' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end' | 'left-start' | 'left-end' | 'right-start' | 'right-end';
export type Strategy = 'fixed' | 'absolute';
export interface GroupedItem {
    label: string;
    options: unknown[];
}
/**
 * Renderer callback used by the core element to create custom group headers.
 * Similar to `OptionRenderer` but receives the entire group object.
 */
export type GroupHeaderRenderer = (group: GroupedItem, index: number) => HTMLElement;
export interface RemoteConfig {
    endpoint: string;
    pageSize?: number;
    headers?: Record<string, string>;
    transformer?: (resp: unknown) => unknown[] | Promise<unknown[]>;
    cacheTTL?: number;
}
export interface ClassMap {
    selected?: string;
    active?: string;
    disabled?: string;
    [key: string]: string | undefined;
}
export interface SelectEventDetail<T = unknown> {
    item: T;
    index: number;
    value: unknown;
    label: string;
    selected: boolean;
    multi?: boolean;
}
export interface OpenEventDetail {
}
export interface CloseEventDetail {
}
export interface SearchEventDetail {
    query: string;
    results?: unknown[];
    count?: number;
}
export interface PageLoadedEventDetail {
    page: number;
    count: number;
}
export interface ErrorEventDetail {
    message: string;
    cause?: unknown;
}
export interface ChangeEventDetail {
    selectedItems: unknown[];
    selectedValues: unknown[];
    selectedIndices: number[];
}
export interface LoadMoreEventDetail {
    page: number;
    items: unknown[];
}
export interface RemoveEventDetail {
    item: unknown;
    index: number;
}
export interface ClearEventDetail {
    clearedSelection: boolean;
    clearedSearch: boolean;
}
export type EmptyStateReason = 'no-options' | 'no-results';
export interface EmptyStateContext {
    readonly query: string;
    readonly reason: EmptyStateReason;
}
export interface EmptyStateChangeDetail {
    readonly context: EmptyStateContext | null;
}
export type LimitationPolicyMap = Partial<Record<KnownLimitationId, LimitationPolicy>>;
export interface LimitationState {
    id: KnownLimitationId;
    title: string;
    description: string;
    mode: LimitationControlMode;
    status: 'active' | 'mitigated' | 'suppressed';
    workaround?: string;
}
export interface TrackingEntry {
    timestamp: number;
    source: 'event' | 'style' | 'limitation';
    name: string;
    detail?: unknown;
}
export interface TrackingSnapshot {
    events: TrackingEntry[];
    styles: TrackingEntry[];
    limitations: TrackingEntry[];
}
export interface SelectCapabilitiesReport {
    styling: {
        classMap: boolean;
        optionRenderer: boolean;
        groupHeaderRenderer: boolean;
        emptyStateSlot: boolean;
        cssCustomProperties: boolean;
        shadowParts: boolean;
        globalStyleMirroring: boolean;
    };
    events: {
        emitted: SelectEventName[];
        diagnosticEvent: boolean;
    };
    functionality: {
        multiSelect: boolean;
        searchable: boolean;
        infiniteScroll: boolean;
        loadMore: boolean;
        clearControl: boolean;
        groupedItems: boolean;
        serverSideSelection: boolean;
        runtimeModeSwitchMitigation: boolean;
    };
    limitations: LimitationState[];
}
export interface DiagnosticEventDetail {
    timestamp: number;
    source: 'event' | 'style' | 'limitation';
    name: string;
    detail?: unknown;
}
export interface SelectEventsDetailMap {
    select: SelectEventDetail;
    open: OpenEventDetail;
    close: CloseEventDetail;
    search: SearchEventDetail;
    pageLoaded: PageLoadedEventDetail;
    error: ErrorEventDetail;
    change: ChangeEventDetail;
    loadMore: LoadMoreEventDetail;
    remove: RemoveEventDetail;
    clear: ClearEventDetail;
    emptyStateChange: EmptyStateChangeDetail;
    diagnostic: DiagnosticEventDetail;
}
export type SelectEventName = keyof SelectEventsDetailMap;
export interface RendererHelpers {
    onSelect: (item: unknown, index: number) => void;
    getIndex: (node: Element | null) => number | null;
    keyboardFocus: (index: number) => void;
}
export interface NativeSelectOptions {
    placement?: Placement;
    strategy?: Strategy;
    portal?: boolean;
    offset?: [number, number];
    flip?: boolean;
    shift?: boolean;
    boundary?: Element | Document;
    optionRenderer?: (item: unknown, index: number, helpers: RendererHelpers) => HTMLElement;
    optionTemplate?: (item: unknown, index: number) => string;
    remote?: RemoteConfig | null;
    loadMode?: 'full' | 'lazy';
    infinite?: boolean;
    virtualize?: boolean;
    estimatedItemHeight?: number;
    bufferSize?: number;
}
```


#### `dist/types/src/renderers/contracts.d.ts`


```ts
import type { RendererHelpers } from '../types.js';
export type OptionTemplate = (item: unknown, index: number) => string;
export type OptionRenderer = (item: unknown, index: number, helpers: RendererHelpers) => HTMLElement;
export declare const createRendererHelpers: (onSelect: (item: unknown, index: number) => void) => RendererHelpers;
export declare function renderTemplate(container: HTMLElement, items: unknown[], optionTemplate: OptionTemplate): void;
```


#### `dist/types/src/components/native-select.d.ts`


```ts
import { OptionRenderer, OptionTemplate } from "../renderers/contracts.js";
export declare class NativeSelectElement extends HTMLElement {
    static get observedAttributes(): string[];
    constructor();
    connectedCallback(): void;
    disconnectedCallback(): void;
    attributeChangedCallback(name: string, _oldValue: string | null, newValue: string | null): void;
    set items(items: unknown[]);
    get items(): unknown[];
    set multi(value: boolean);
    get multi(): boolean;
    get selectedIndices(): number[];
    get selectedItems(): unknown[];
    set optionTemplate(template: OptionTemplate | undefined);
    set optionRenderer(renderer: OptionRenderer | undefined);
    /**
     * Public API: setItems() method for compatibility with EnhancedSelect
     * Accepts an array of items which can be:
     * - Simple primitives (string, number)
     * - Objects with {label, value} structure
     * - Objects with {label, value, optionComponent} for custom rendering (v1.2.0+)
     */
    setItems(items: unknown[]): void;
    /**
     * Public API: setValue() method to programmatically select an item
     * For single select: clears selection and selects the item matching the value
     * For multi-select: adds to selection if not already selected
     */
    setValue(value: unknown): void;
    /**
     * Public API: getValue() method to get currently selected value(s)
     * Returns single value for single-select, array for multi-select
     */
    getValue(): unknown | unknown[];
    render(): void;
    focus(): void;
}
```


#### `dist/types/src/components/enhanced-select.d.ts`


```ts
/**
 * Enhanced Select Component
 * Implements all advanced features: infinite scroll, load more, busy state,
 * server-side selection, and full customization
 *
 * Redesigned with formal elegance, refined microinteractions, and polished UX
 */
import type { DataLoadingStateSnapshot, DataRequestCompletion, DataRequestCompletionResult, EnhancedSelectAcknowledgedSurface, SelectInstanceConfig } from '../data-loading/public-types.js';
import type { GroupedItem, ClassMap, SelectCapabilitiesReport, LimitationState, LimitationPolicyMap, TrackingSnapshot, EmptyStateContext } from '../types.js';
import type { OptionRenderer as OptionRendererFn } from '../renderers/contracts.js';
import type { DatasetReplacement, DatasetReplacementResult, ItemPresentationResolver, PresentationRefreshOptions, PresentationRefreshResult } from '../data-loading/presentation-refresh.js';
export declare class EnhancedSelect extends HTMLElement implements EnhancedSelectAcknowledgedSurface {
    static get observedAttributes(): string[];
    get classMap(): ClassMap | undefined;
    set classMap(map: ClassMap | undefined);
    /**
     * DOM-based renderer for group headers.  When provided, the component will
     * call this function for each group during rendering.  The returned element
     * will receive `.group-header` and `part="group-header"` automatically.
     */
    get groupHeaderRenderer(): import('../types.js').GroupHeaderRenderer | undefined;
    set groupHeaderRenderer(renderer: import('../types.js').GroupHeaderRenderer | undefined);
    constructor();
    connectedCallback(): void;
    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void;
    disconnectedCallback(): void;
    getKnownLimitations(): LimitationState[];
    setLimitationPolicies(policies: LimitationPolicyMap): void;
    getTrackingSnapshot(): TrackingSnapshot;
    clearTracking(source?: 'event' | 'style' | 'limitation' | 'all'): void;
    getCapabilities(): SelectCapabilitiesReport;
    /** Return a detached immutable snapshot of the currently rendered empty state. */
    getEmptyStateContext(): EmptyStateContext | null;
    get optionRenderer(): OptionRendererFn | undefined;
    set optionRenderer(renderer: OptionRendererFn | undefined);
    /**
     * Set items to display in the select
     */
    setItems(items: unknown[]): void;
    /**
     * Set grouped items
     */
    setGroupedItems(groupedItems: GroupedItem[]): void;
    /**
     * Get currently selected items
     */
    getSelectedItems(): unknown[];
    /**
     * Get all loaded items
     */
    get loadedItems(): unknown[];
    /**
     * Get currently selected values
     */
    getSelectedValues(): unknown[];
    /**
     * Set selected items by value
     */
    setSelectedValues(values: unknown[]): Promise<void>;
    /**
     * Clear all selections
     */
    clear(): void;
    /**
     * Clear search query and restore full option list
     */
    clearSearch(): void;
    /**
     * Open dropdown
     */
    open(): void;
    /**
     * Close dropdown
     */
    close(): void;
    updateConfig(config: SelectInstanceConfig): void;
    /** Open the acknowledged request lifecycle after the host has installed listeners. */
    startDataLoading(): void;
    /** Return detached coordinator state without exposing its canonical item storage. */
    getDataLoadingState(): DataLoadingStateSnapshot;
    /** Synchronously accept/classify a host completion; DOM projection proceeds asynchronously. */
    completeDataRequest(completion: DataRequestCompletion): DataRequestCompletionResult;
    /**
     * SM-144 — Refresh the localized presentation (labels, etc.) of the currently
     * accepted dataset without changing identity, order, pagination or selection.
     * Routes through the coordinator (the sole authority over accepted items),
     * never a bare registry rebuild, so cumulative acknowledged pages are
     * preserved and detached selected records refresh in place.
     *
     * Resolves once the requested revision's projection has settled (`applied`),
     * or reports `stale` / `invalid` / `unsupported` / `failed` honestly.
     */
    refreshItemPresentation(resolve: ItemPresentationResolver, options: PresentationRefreshOptions): Promise<PresentationRefreshResult>;
    /**
     * SM-144 — Atomically replace the accepted dataset (acknowledged local-page
     * only) with an explicit page seed and `hasMore`, resetting pagination and
     * invalidating in-flight requests/projections. Selection is retained per the
     * documented identity contract.
     */
    replaceDataSet(dataset: DatasetReplacement): Promise<DatasetReplacementResult>;
    /**
     * Set error state
     */
    setError(message: string): void;
    /**
     * Clear error state
     */
    clearError(): void;
    /**
     * Set required state
     */
    setRequired(required: boolean): void;
    /**
     * Validate selection (for required fields)
     */
    validate(): boolean;
}
```


### Configuration reference

The following Core defaults are from the supplied source. Adapter convenience props may override them, and not every Core facility is exposed or qualified in every adapter. `SelectInstanceConfig` supports partial nested updates on web; the native mobile `SelectConfigUpdate` declaration is narrower and bridge updates are serialized. Pass explicit values when behavior matters.


```ts
const defaultConfig: GlobalSelectConfig = {
  selection: {
    mode: 'single',
    allowDeselect: false,
    disabledOptionBehavior: {
      selectable: false,
      hoverable: false,
      focusable: false,
      closeOnClick: false,
    },
    maxSelections: 0,
    showRemoveButton: true,
    showSelectedIndicator: true,
    removeButtonIcon: '×',
    closeOnSelect: true,
    toggleOnTriggerClick: true,
  },
  direction: 'ltr',
  dropdownPlacement: {
    mode: 'bottom',
  },
  multiSelectDisplay: {
    mode: 'wrap',
    maxHeight: '160px',
    overflowX: 'hidden',
    overflowY: 'auto',
    dragScroll: true,
    scrollToLatestChip: false,
    scrollToLatestChipBehavior: 'smooth',
    scrollOnChipRemovalBehavior: 'smooth',
  },
  scrollToSelected: {
    enabled: true,
    multiSelectTarget: 'first',
    onOpen: 'reveal',
    behavior: 'smooth',
    block: 'nearest',
  },
  selectedOptions: {
    placement: 'original',
    groupedPlacement: 'within-group',
  },
  loadMore: {
    enabled: false,
    itemsPerLoad: 3,
    threshold: 100,
    showLoader: true,
  },
  busyBucket: {
    enabled: true,
    showSpinner: true,
    showMessage: true,
    message: 'Loading...',
    minDisplayTime: 200,
    contentMode: 'append',
  },
  searchingMessage: 'Searching...',
  styles: {
    classNames: {},
  },
  serverSide: {
    enabled: false,
    getValueFromItem: (item: unknown) => (item as any)?.value ?? item,
    getLabelFromItem: (item: unknown) => (item as any)?.label ?? String(item),
  },
  infiniteScroll: {
    enabled: false,
    pageSize: 20,
    initialPage: 1,
    cachePages: true,
    maxCachedPages: 10,
    preloadAdjacent: true,
    scrollRestoration: 'auto',
  },
  expandable: {
    enabled: false,
    collapsedHeight: '300px',
    expandedHeight: '500px',
    expandLabel: 'Show more',
    collapseLabel: 'Show less',
  },
  clearControl: {
    enabled: false,
    clearSelection: true,
    clearSearch: true,
    hideWhenEmpty: true,
    ariaLabel: 'Clear selection and search',
    icon: '×',
  },
  callbacks: {},
  tracking: {
    enabled: false,
    events: true,
    styling: true,
    limitations: true,
    emitDiagnostics: false,
    maxEntries: 200,
  },
  limitations: {
    policies: {},
    autoMitigateRuntimeModeSwitch: true,
  },
  enabled: true,
  searchable: false,
  placeholder: 'Select an option...',
  virtualize: true,
  estimatedItemHeight: 48,
};
```

#### Exact shared configuration declarations

These declarations are reference excerpts from the supplied build, not a file to paste into an application. Import public types from the package or Core entry as appropriate. For native mobile, import platform-neutral types from `@smilodon/core/native-types`, not the browser root.

```ts
/**
 * Global Configuration System for Select Components
 * Allows users to define default behaviors that can be overridden at component level
 */
import type { KnownLimitationId, LimitationPolicy } from '../types/limitation.js';
export type SelectedOptionsPlacement = 'original' | 'selected-first';
export type SelectedOptionsGroupedPlacement = 'within-group';
export type ScrollToSelectedOnOpen = 'preserve' | 'reveal' | 'align';
export interface SelectedOptionsConfig {
    /** Presentation order; does not mutate the caller's source collection. */
    placement: SelectedOptionsPlacement;
    /** Selected-item presentation policy when source options are grouped. */
    groupedPlacement: SelectedOptionsGroupedPlacement;
}
type ScrollToSelectedBehavior = 'auto' | 'instant' | 'smooth';
type ScrollToSelectedBlock = 'start' | 'center' | 'end' | 'nearest';
export interface ScrollToSelectedConfig {
    /** Whether to scroll to selected item when dropdown opens/closes */
    enabled: boolean;
    /** Which selected item to scroll to in multi-select mode: 'first' | 'last' */
    multiSelectTarget: 'first' | 'last';
    /** Positioning policy when the dropdown opens. */
    onOpen: ScrollToSelectedOnOpen;
    /** Scroll behavior */
    behavior?: ScrollToSelectedBehavior;
    /** Scroll block alignment */
    block?: ScrollToSelectedBlock;
}
export interface LoadMoreConfig {
    /** Enable load more functionality */
    enabled: boolean;
    /** Number of items to load per increment */
    itemsPerLoad: number;
    /** Threshold (in pixels from bottom) to trigger auto-load */
    threshold?: number;
    /** Show loading indicator */
    showLoader?: boolean;
    /** Visible label for the manual load-more action; defaults to `Load N more`. */
    label?: string;
}
export interface BusyBucketConfig {
    /** Enable busy/loading state bucket */
    enabled: boolean;
    /** Show spinner in bucket */
    showSpinner?: boolean;
    /** Show the built-in loading message */
    showMessage?: boolean;
    /** Custom loading message */
    message?: string;
    /** Minimum visual display time (ms); does not delay request completion */
    minDisplayTime?: number;
    /** Append custom loading content or replace the built-in presentation */
    contentMode?: 'append' | 'replace';
}
export interface ExpandableConfig {
    /** Enable expandable dropdown height */
    enabled: boolean;
    /** Height when collapsed (default) */
    collapsedHeight?: string;
    /** Height when expanded */
    expandedHeight?: string;
    /** Label for the expand button */
    expandLabel?: string;
    /** Label for the collapse button */
    collapseLabel?: string;
}
export interface DropdownPlacementConfig {
    /** Preferred dropdown placement mode */
    mode: 'bottom' | 'top' | 'auto';
}
export type SelectDirection = 'ltr' | 'rtl';
export interface ClearControlConfig {
    /** Enable clear control button inside input container */
    enabled: boolean;
    /** Clear selected values when button is clicked */
    clearSelection?: boolean;
    /** Clear search query when button is clicked */
    clearSearch?: boolean;
    /** Hide clear control when there is nothing to clear */
    hideWhenEmpty?: boolean;
    /** Accessible label for clear control */
    ariaLabel?: string;
    /** Text/icon content shown inside the clear control */
    icon?: string;
}
export interface SelectionConfig {
    /** Single or multi-select mode */
    mode: 'single' | 'multi';
    /** Allow deselection in single-select mode */
    allowDeselect?: boolean;
    /** Control how visually disabled (dimmed) options behave */
    disabledOptionBehavior?: DisabledOptionBehaviorConfig;
    /** Maximum selections in multi-select (0 = unlimited) */
    maxSelections?: number;
    /** Show remove button on selected options in multi-select */
    showRemoveButton?: boolean;
    /** Show the selected-state side indicator on lightweight/custom-rendered options */
    showSelectedIndicator?: boolean;
    /** Custom icon/markup for multi-select remove buttons (chips and selected option remove buttons) */
    removeButtonIcon?: string;
    /** Close dropdown after selection in single-select */
    closeOnSelect?: boolean;
    /** Allow repeated trigger clicks to toggle the dropdown open/closed */
    toggleOnTriggerClick?: boolean;
}
export interface DisabledOptionBehaviorConfig {
    /** Allow visually disabled options to be selected */
    selectable?: boolean;
    /** Allow visually disabled options to receive hover styling */
    hoverable?: boolean;
    /** Allow visually disabled options to receive keyboard active/focus styling */
    focusable?: boolean;
    /** Close the dropdown when a disabled option is clicked while selection is blocked; defaults to false. */
    closeOnClick?: boolean;
}
export interface MultiSelectDisplayConfig {
    /** Layout mode for selected chips in multi-select mode */
    mode: 'wrap' | 'vertical' | 'horizontal';
    /** Maximum visible height of the selected-chip area */
    maxHeight?: string;
    /** Horizontal overflow behavior for the chip area */
    overflowX?: 'auto' | 'scroll' | 'hidden';
    /** Vertical overflow behavior for the chip area */
    overflowY?: 'auto' | 'scroll' | 'hidden';
    /** Enable drag-to-scroll interactions in horizontal mode */
    dragScroll?: boolean;
    /** Scroll the chip viewport to newly added selections, without moving it on removal. */
    scrollToLatestChip?: boolean;
    /** Scrolling behavior for a newly selected chip; reduced-motion users get instant movement. */
    scrollToLatestChipBehavior?: 'auto' | 'smooth';
    /**
     * #142: how the horizontal chip viewport corrects its offset when removing a
     * chip reduces the scrollable range below the current offset (the browser
     * would otherwise clamp `scrollLeft` abruptly in a single frame).
     *
     * - `'auto'`   — apply the correction immediately (no intermediate motion).
     * - `'smooth'` — move smoothly to the nearest valid offset (default).
     *
     * Only applies to horizontal multi-select with horizontal scrolling, is
     * independent of {@link scrollToLatestChip}/{@link scrollToLatestChipBehavior}
     * (which govern a *newly added* chip), and preserves the current offset when
     * it is still valid. `prefers-reduced-motion` forces the instant correction.
     */
    scrollOnChipRemovalBehavior?: 'auto' | 'smooth';
}
/**
 * Plain CSS style object for component part configuration.
 * Accepts standard CSS properties and custom properties (e.g. `--select-*`).
 */
export type StyleObject = Record<string, string | number | undefined>;
export interface StyleConfig {
    /** Container styles */
    container?: StyleObject;
    /** Dropdown styles */
    dropdown?: StyleObject;
    /** Option item styles */
    option?: StyleObject;
    /** Selected option styles */
    selectedOption?: StyleObject;
    /** Disabled option styles */
    disabledOption?: StyleObject;
    /** Hover option styles */
    hoverOption?: StyleObject;
    /** Active option styles */
    activeOption?: StyleObject;
    /** Selected indicator bar styles for lightweight/custom-rendered options */
    selectedIndicator?: StyleObject;
    /** Input field styles */
    input?: StyleObject;
    /** Multi-select badge styles */
    badge?: StyleObject;
    /** Multi-select badge hover styles */
    badgeHover?: StyleObject;
    /** Multi-select badge active styles */
    badgeActive?: StyleObject;
    /** Multi-select badge label styles */
    badgeLabel?: StyleObject;
    /** Multi-select badge remove button styles */
    badgeRemove?: StyleObject;
    /** Multi-select badge remove icon styles */
    badgeRemoveIcon?: StyleObject;
    /** Multi-select badge remove button hover styles */
    badgeRemoveHover?: StyleObject;
    /** Multi-select badge remove button active styles */
    badgeRemoveActive?: StyleObject;
    /** Group header styles */
    groupHeader?: StyleObject;
    /** Shared visual styles for busy and searching state containers */
    loader?: StyleObject;
    /** Custom CSS class names */
    classNames?: {
        container?: string;
        dropdown?: string;
        option?: string;
        selectedOption?: string;
        disabledOption?: string;
        activeOption?: string;
        input?: string;
        loader?: string;
        removeButton?: string;
        badge?: string;
        badgeLabel?: string;
        badgeRemove?: string;
        badgeRemoveIcon?: string;
        groupHeader?: string;
    };
}
export interface ServerSideConfig {
    /** Enable server-side data management */
    enabled: boolean;
    /** Initial selected value(s) from server */
    initialSelectedValues?: unknown[];
    /** Initial selected indices from server */
    initialSelectedIndices?: number[];
    /** Function to fetch pre-selected items not in current page */
    fetchSelectedItems?: (values: unknown[]) => Promise<unknown[]>;
    /** Value accessor function */
    getValueFromItem?: (item: unknown) => unknown;
    /** Label accessor function */
    getLabelFromItem?: (item: unknown) => string;
}
export interface InfiniteScrollConfig {
    /** Enable infinite scroll */
    enabled: boolean;
    /** Page size for pagination */
    pageSize: number;
    /** Initial page */
    initialPage?: number;
    /** Cache loaded pages */
    cachePages?: boolean;
    /** Maximum cached pages (LRU eviction) */
    maxCachedPages?: number;
    /** Preload adjacent pages */
    preloadAdjacent?: boolean;
    /** Scroll restoration strategy for selected items on distant pages */
    scrollRestoration?: 'auto' | 'manual' | 'disabled';
}
export interface CallbackConfig {
    /** Called when option is selected/deselected */
    onSelect?: (data: {
        item: unknown;
        index: number;
        value: unknown;
        label: string;
        selected: boolean;
    }) => void;
    /** Called when dropdown opens */
    onOpen?: () => void;
    /** Called when dropdown closes */
    onClose?: () => void;
    /** Called when search query changes */
    onSearch?: (query: string) => void;
    /** Called when more items are loaded */
    onLoadMore?: (page: number) => void;
    /** Called when selection changes */
    onChange?: (selectedItems: unknown[], selectedValues: unknown[]) => void;
    /** Called when clear control is used */
    onClear?: (detail: {
        clearedSelection: boolean;
        clearedSearch: boolean;
    }) => void;
    /** Called on error */
    onError?: (error: Error) => void;
}
export interface TrackingConfig {
    /** Master switch for runtime tracking */
    enabled: boolean;
    /** Track emitted events */
    events: boolean;
    /** Track styling-related changes */
    styling: boolean;
    /** Track limitations and policy changes */
    limitations: boolean;
    /** Emit `diagnostic` events for tracking entries */
    emitDiagnostics: boolean;
    /** Maximum retained entries per tracking channel */
    maxEntries: number;
}
export interface LimitationsConfig {
    /** Policy map for known limitations */
    policies: Partial<Record<KnownLimitationId, LimitationPolicy>>;
    /** Auto-reset selection state when mode changes single <-> multi */
    autoMitigateRuntimeModeSwitch: boolean;
}
export interface GlobalSelectConfig {
    /** Selection behavior */
    selection: SelectionConfig;
    /** Text and layout direction for the select */
    direction: SelectDirection;
    /** Dropdown placement behavior */
    dropdownPlacement: DropdownPlacementConfig;
    /** Multi-select chip display behavior */
    multiSelectDisplay: MultiSelectDisplayConfig;
    /** Scroll to selected configuration */
    scrollToSelected: ScrollToSelectedConfig;
    /** Selected-option presentation policy */
    selectedOptions: SelectedOptionsConfig;
    /** Load more configuration */
    loadMore: LoadMoreConfig;
    /** Busy bucket configuration */
    busyBucket: BusyBucketConfig;
    /** Style customization */
    styles: StyleConfig;
    /** Server-side configuration */
    serverSide: ServerSideConfig;
    /** Infinite scroll configuration */
    infiniteScroll: InfiniteScrollConfig;
    /** Expandable dropdown configuration */
    expandable: ExpandableConfig;
    /** Clear control button configuration */
    clearControl: ClearControlConfig;
    /** Callbacks */
    callbacks: CallbackConfig;
    /** Runtime tracking controls */
    tracking: TrackingConfig;
    /** Known limitations controls */
    limitations: LimitationsConfig;
    /** Enable/disable entire component */
    enabled: boolean;
    /** Enable search/filter */
    searchable?: boolean;
    /** Placeholder text */
    placeholder?: string;
    /** Message announced and shown while a search request is pending. */
    searchingMessage?: string;
    /** Legacy chunked rendering toggle for large flat EnhancedSelect lists; not viewport windowing. */
    virtualize?: boolean;
    /** Estimated row height used by the guarded EnhancedSelect viewport-windowing test path. */
    estimatedItemHeight?: number;
}
/** Partial global/per-instance update shape for nested selected-option settings. */
export type SelectConfigUpdate = Omit<Partial<GlobalSelectConfig>, 'selectedOptions' | 'scrollToSelected'> & {
    selectedOptions?: Partial<SelectedOptionsConfig>;
    scrollToSelected?: Partial<ScrollToSelectedConfig>;
};
/**
 * Global configuration instance
 */
declare class SelectConfigManager {
    private config;
    constructor();
    /**
     * Get current global configuration
     */
    getConfig(): Readonly<GlobalSelectConfig>;
    /**
     * Update global configuration (deep merge)
     */
    updateConfig(updates: SelectConfigUpdate): void;
    /**
     * Reset to default configuration
     */
    resetConfig(): void;
    /**
     * Merge component-level config with global config
     * Component-level config takes precedence
     */
    mergeWithComponentConfig(componentConfig: SelectConfigUpdate): GlobalSelectConfig;
    private deepClone;
    private deepMerge;
}
/**
 * Singleton instance
 */
export declare const selectConfig: SelectConfigManager;
/**
 * Helper function to configure select globally
 */
export declare function configureSelect(config: SelectConfigUpdate): void;
/**
 * Helper function to reset select configuration
 */
export declare function resetSelectConfig(): void;
export {};
```

#### Core event, data and renderer shapes

The wrapper may translate a Core `CustomEvent.detail` into callback arguments or framework events. Use the adapter-specific signature rather than assuming the same event shape across packages.

```ts
import type { KnownLimitationId, LimitationControlMode, LimitationPolicy } from './types/limitation.js';
export type { KnownLimitationId, LimitationControlMode, LimitationPolicy } from './types/limitation.js';
export type Placement = 'top' | 'bottom' | 'left' | 'right' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end' | 'left-start' | 'left-end' | 'right-start' | 'right-end';
export type Strategy = 'fixed' | 'absolute';
export interface GroupedItem {
    label: string;
    options: unknown[];
}
/**
 * Renderer callback used by the core element to create custom group headers.
 * Similar to `OptionRenderer` but receives the entire group object.
 */
export type GroupHeaderRenderer = (group: GroupedItem, index: number) => HTMLElement;
export interface RemoteConfig {
    endpoint: string;
    pageSize?: number;
    headers?: Record<string, string>;
    transformer?: (resp: unknown) => unknown[] | Promise<unknown[]>;
    cacheTTL?: number;
}
export interface ClassMap {
    selected?: string;
    active?: string;
    disabled?: string;
    [key: string]: string | undefined;
}
export interface SelectEventDetail<T = unknown> {
    item: T;
    index: number;
    value: unknown;
    label: string;
    selected: boolean;
    multi?: boolean;
}
export interface OpenEventDetail {
}
export interface CloseEventDetail {
}
export interface SearchEventDetail {
    query: string;
    results?: unknown[];
    count?: number;
}
export interface PageLoadedEventDetail {
    page: number;
    count: number;
}
export interface ErrorEventDetail {
    message: string;
    cause?: unknown;
}
export interface ChangeEventDetail {
    selectedItems: unknown[];
    selectedValues: unknown[];
    selectedIndices: number[];
}
export interface LoadMoreEventDetail {
    page: number;
    items: unknown[];
}
export interface RemoveEventDetail {
    item: unknown;
    index: number;
}
export interface ClearEventDetail {
    clearedSelection: boolean;
    clearedSearch: boolean;
}
export type EmptyStateReason = 'no-options' | 'no-results';
export interface EmptyStateContext {
    readonly query: string;
    readonly reason: EmptyStateReason;
}
export interface EmptyStateChangeDetail {
    readonly context: EmptyStateContext | null;
}
export type LimitationPolicyMap = Partial<Record<KnownLimitationId, LimitationPolicy>>;
export interface LimitationState {
    id: KnownLimitationId;
    title: string;
    description: string;
    mode: LimitationControlMode;
    status: 'active' | 'mitigated' | 'suppressed';
    workaround?: string;
}
export interface TrackingEntry {
    timestamp: number;
    source: 'event' | 'style' | 'limitation';
    name: string;
    detail?: unknown;
}
export interface TrackingSnapshot {
    events: TrackingEntry[];
    styles: TrackingEntry[];
    limitations: TrackingEntry[];
}
export interface SelectCapabilitiesReport {
    styling: {
        classMap: boolean;
        optionRenderer: boolean;
        groupHeaderRenderer: boolean;
        emptyStateSlot: boolean;
        cssCustomProperties: boolean;
        shadowParts: boolean;
        globalStyleMirroring: boolean;
    };
    events: {
        emitted: SelectEventName[];
        diagnosticEvent: boolean;
    };
    functionality: {
        multiSelect: boolean;
        searchable: boolean;
        infiniteScroll: boolean;
        loadMore: boolean;
        clearControl: boolean;
        groupedItems: boolean;
        serverSideSelection: boolean;
        runtimeModeSwitchMitigation: boolean;
    };
    limitations: LimitationState[];
}
export interface DiagnosticEventDetail {
    timestamp: number;
    source: 'event' | 'style' | 'limitation';
    name: string;
    detail?: unknown;
}
export interface SelectEventsDetailMap {
    select: SelectEventDetail;
    open: OpenEventDetail;
    close: CloseEventDetail;
    search: SearchEventDetail;
    pageLoaded: PageLoadedEventDetail;
    error: ErrorEventDetail;
    change: ChangeEventDetail;
    loadMore: LoadMoreEventDetail;
    remove: RemoveEventDetail;
    clear: ClearEventDetail;
    emptyStateChange: EmptyStateChangeDetail;
    diagnostic: DiagnosticEventDetail;
}
export type SelectEventName = keyof SelectEventsDetailMap;
export interface RendererHelpers {
    onSelect: (item: unknown, index: number) => void;
    getIndex: (node: Element | null) => number | null;
    keyboardFocus: (index: number) => void;
}
export interface NativeSelectOptions {
    placement?: Placement;
    strategy?: Strategy;
    portal?: boolean;
    offset?: [number, number];
    flip?: boolean;
    shift?: boolean;
    boundary?: Element | Document;
    optionRenderer?: (item: unknown, index: number, helpers: RendererHelpers) => HTMLElement;
    optionTemplate?: (item: unknown, index: number) => string;
    remote?: RemoteConfig | null;
    loadMode?: 'full' | 'lazy';
    infinite?: boolean;
    virtualize?: boolean;
    estimatedItemHeight?: number;
    bufferSize?: number;
}
```

```ts
export type KnownLimitationId = 'variableItemHeight' | 'builtInFetchPaginationApi' | 'virtualizationOverheadSmallLists' | 'runtimeModeSwitching' | 'legacyBrowserSupport' | 'webkitArchLinux';
export type LimitationControlMode = 'default' | 'suppress' | 'strict';
export interface LimitationPolicy {
    mode: LimitationControlMode;
    note?: string;
}
```

```ts
import type { RendererHelpers } from '../types.js';
export type OptionTemplate = (item: unknown, index: number) => string;
export type OptionRenderer = (item: unknown, index: number, helpers: RendererHelpers) => HTMLElement;
export declare const createRendererHelpers: (onSelect: (item: unknown, index: number) => void) => RendererHelpers;
export declare function renderTemplate(container: HTMLElement, items: unknown[], optionTemplate: OptionTemplate): void;
```


## 13 Diagnostics, errors and operational control

Instrument an instance while debugging rather than making permanent logging assumptions. Tracking is opt-in by default and may contain application-relevant values; avoid uploading raw sensitive records into issue reports. The exact event and limitation categories are described in [KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md) and [ADAPTER-CAPABILITY-MATRIX.md](docs/ADAPTER-CAPABILITY-MATRIX.md).

```ts
select.updateConfig({ tracking: {
  enabled: true, events: true, styling: true, limitations: true,
  emitDiagnostics: true, maxEntries: 100,
} });
console.log(select.getCapabilities());
console.log(select.getKnownLimitations());
console.log(select.getTrackingSnapshot());
select.clearTracking();
```

| Symptom | Investigate | Resolution direction |
| --- | --- | --- |
| Component never upgrades | Core registration/client boundary | Wait for custom-element definition; inspect imports |
| Selection reverts | Controlled value owner | Reconcile emitted value with host state |
| Items disappear after React rerender | Equivalent versus changed props, acknowledged ownership | Preserve stable source contract; use refresh/replace intentionally |
| Search result stale | Request ID, query generation, cancellation | Reject obsolete work; do not overwrite with stale results |
| Load More text misleading | `loadMore.label` vs `dataLoading.fetchLimit` | Separate presentation from requested page size |
| Chip row clips | Display mode, action region, RTL, CSS tokens | Use dedicated config, qualify on target browser |
| Popup clipped in dialog | Ancestor clipping and placement | Test actual stacking and overflow context |
| CSS utility absent inside shadow tree | Styling layer and state mapping | Use tokens, parts or supported custom renderer |
| Data Hub read locked | Scope/epoch/session state | Reauthorize via host; never bypass gate |
| Sparse results outdated | Query snapshot/revision | Reopen current snapshot; release old resources |
| Mobile render differs | Native bridge vs web entry | Reproduce on actual target, use serialized configuration |

### Failure classification

| Failure class | Meaning | User experience |
| --- | --- | --- |
| Validation | Invalid config or value | Show actionable input/config error |
| Expected empty | Successful query with no matching data | Empty state, not an error |
| Transport failure | Request did not complete successfully | Error with host-controlled retry |
| Stale | A newer request/revision superseded work | Discard old response silently or diagnose internally |
| Locked/revoked | Authorization boundary refused work | Reauthorize or show access unavailable; never render unauthorized cached data |
| Unsupported | Requested runtime/API feature outside contract | Choose supported path or document limitation |

## 14 Accessibility and internationalization

The shared web runtime contains ARIA and keyboard behavior, active-option management and announcements. Accessibility is a design constraint; it is not established by the presence of ARIA attributes or unit tests alone. Real screen-reader, keyboard-only, zoom, touch and high-contrast checks remain part of consumer qualification.

### Keyboard and focus acceptance scenarios

| Scenario | Expected check |
| --- | --- |
| Open via keyboard | Focus stays in the intended control and popup state is announced |
| Arrow navigation | Active identity is reflected consistently; blocked options follow policy |
| Select via Enter | Selection and event state agree; no duplicate host form update |
| Searchable Space | Space enters text rather than unexpectedly moving focus |
| Escape | Popup closes without accidental value mutation |
| Tab away | Focus moves out naturally; Angular touched logic follows true focus loss |
| Remove a chip | Focus remains usable and selection is updated correctly |
| Busy search | Busy and terminal empty states are distinguished |
| Custom option content | Nested interactive content does not disrupt option semantics |
| RTL chip navigation | Direction, clipping and action areas remain usable |

Use `aria-label` or the supported literal naming mechanism for the control. Do not assume that host ID-reference ARIA strings cross the shadow-root boundary. Read [WCAG workstream](docs/compliance/WCAG-COMPLIANCE.md) and [accessibility engine](docs/architecture/PHASE-3-ACCESSIBILITY-ENGINE.md).

### Multilingual data strategy

Use locale-independent stable values, locale-specific labels, and explicit direction. Data Hub normalization is its own search policy and does not automatically translate labels. Key-prefix search and label scanning have different semantics. For locale changes during acknowledged pagination, refresh presentation with a monotonic revision rather than rebuilding the accepted dataset accidentally. Test composed/decomposed Unicode, whitespace, mixed-direction text, and non-Latin labels in your actual locale.

```ts
select.updateConfig({ direction: 'rtl' });
select.setItems([
  { value: 'tehran', label: 'تهران' },
  { value: 'shiraz', label: 'شیراز' },
]);
```

For production, ensure the entire application layout, font fallback and screen-reader labels support the language. RTL is not equivalent to translation, and normalization does not change stable record identity.

## 15 Security and privacy architecture

### Trust boundaries

| Boundary | Smilodon capability | Host responsibility |
| --- | --- | --- |
| DOM | Text rendering and configurable sanitization utilities | Sanitize custom HTML and SVG; do not inject untrusted code |
| HTTP | Host-injected transport | TLS, credential storage, server authorization, retries |
| IndexedDB | Revision-aware persistence | Data retention, device security, cache suitability |
| Gate | Scope/epoch authorization checks | Correctly synchronize actual session and tenant permissions |
| Workers | Optional worker execution and transport | CSP, worker origin, lifecycle and resource limits |
| Diagnostics | Configurable bounded tracking | Redaction, access control, telemetry policy |

The access gate is deliberately locked by default. Unlock only after the backend/application authorizes the scope. Revoking the scope must also prevent the application from continuing to show previously materialized sensitive data; discarding UI projections and invalidating pending reads are separate responsibilities. Client-side checks are not a substitute for backend enforcement. Browser storage may survive a page reload or be evicted by the browser; it is not inherently encrypted application storage.

### Safe rendering

Prefer plain text or DOM APIs with `textContent` for untrusted labels. Treat custom SVG icons, HTML templates and framework renderer components as code/data boundaries. Use a reviewed sanitizer where HTML is intentionally permitted; avoid enabling unsafe inline script or weakening CSP merely to make a demonstration work.

```ts
select.optionRenderer = (item) => {
  const node = document.createElement('span');
  const record = item as { label?: unknown; value?: unknown };
  node.textContent = String(record.label ?? record.value ?? '');
  return node;
};
```

The example is a focused renderer fragment. Consult the current Core renderer signature before integrating custom helpers. For security reports, use [SECURITY.md](SECURITY.md) instead of posting private exploit details in public issues. Further reading: [threat model](docs/compliance/THREAT-MODEL.md), [privacy policy](docs/compliance/PRIVACY-POLICY.md), [browser policy](docs/compliance/BROWSER-SUPPORT.md), [SBOM](sbom.json). The historical SOC 2 control mapping is a draft, not an attestation; WCAG documentation is a workstream, not a universal conformance certificate.

## 16 Testing, release evidence and support matrix

### Qualification levels

| Level | What it establishes | What it does not establish |
| --- | --- | --- |
| Source / declaration inventory | A type/export or implementation exists | Correct runtime behavior everywhere |
| Unit tests | Defined isolated invariants | Browser-specific integration |
| Adapter contract tests | A particular binding's expected contract | Full visual or device qualification |
| Packed consumer | Real artifact import/type resolution and fixture behavior | Every consumer bundler version |
| Browser qualification | Tested cases on named browser versions | Untested browser versions and devices |
| Manual AT and device review | Specific tested accessibility/device interactions | Universal compliance or all environments |
| Registry verification | Artifact/version was published at report time | Current latest status indefinitely |

### Platform qualification summary

- Modern browser baselines and policies are documented in [BROWSER-SUPPORT.md](docs/compliance/BROWSER-SUPPORT.md); baseline support is not identical to the browsers in a particular release suite.
- Historical selected-options qualification covered Chrome 156 and pinned Firefox 148; other environments were not all verified in that record.
- Angular S5-Q reports Chromium/Firefox CSR and SSR/hydration fixtures; WebKit was not verified due to environment dependencies. Async forms provenance limitations remain disclosed. See [readiness matrix](docs/architecture/baseline/w1-p2/Angular-Wave2-S5Q-PUBLICATION-READINESS-MATRIX.md).
- Data Hub 1.0.0 final release evidence supersedes earlier held-publication notes. Its packed-consumer and sparse-browser results are scoped to the tested artifacts.
- React Native Android/iOS qualification is incomplete. React Native Web does not certify the WebView-native path.
- Browser versions, Node versions, CI exclusions and artifact hashes belong to the relevant release record, not a global marketing guarantee.

### Test and development workflow

The original root README records these repository commands. The supplied archives contain packages and docs, not the complete root workspace; check the root package scripts before executing them.

```sh
npm run test:unit
npm run test:contracts
npm run test:e2e
npm run perf
npm run dev -w @smilodon/playground
```

For package-specific tests, use the package's manifest scripts and its manual. Packed artifacts should be installed in a clean consumer rather than resolved from workspace symlinks. Check declaration resolution, peer compatibility, runtime import, lifecycle, rendering, and the actual adapter path. Browser fixture names alone are not proof that each framework wrapper ran.


#### core package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `rollup -c && tsc --project tsconfig.build.json --emitDeclarationOnly --outDir dist/types` |
| `typecheck` | `tsc -p tsconfig.test.json && tsc -p tsconfig.src.json && tsc -p tsconfig.build.json` |
| `dev` | `rollup -c --watch` |
| `test` | `vitest run` |
| `test:watch` | `vitest` |
| `size` | `gzip -c dist/index.js \| wc -c` |
| `prepublishOnly` | `npm run build` |
| `release` | `npm version patch && npm publish` |


#### react package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && tsc --declaration --emitDeclarationOnly --outDir dist/types && node scripts/cleanup-types.js` |


#### vue package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && vue-tsc --declaration --emitDeclarationOnly --outDir dist/types && node scripts/cleanup-types.js` |
| `size` | `gzip -c dist/index.js \| wc -c` |
| `prepublishOnly` | `npm run build` |


#### svelte package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && npm run build:types` |
| `build:types` | `mkdir -p dist/types && cp src/index.d.ts dist/types/ && cp src/Select.svelte.d.ts dist/types/` |
| `size` | `gzip -c dist/index.mjs \| wc -c` |
| `prepublishOnly` | `npm run build` |


#### solid package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && tsc --declaration --emitDeclarationOnly --outDir dist/types` |


#### angular package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `ng-packagr -p ng-package.json` |
| `typecheck` | `tsc -p tsconfig.json` |
| `test` | `vitest run --config vitest.config.ts` |
| `test:ssr` | `vitest run --config vitest.ssr.config.ts` |
| `test:consumer` | `node ./tests/consumer/run-consumer.mjs` |
| `prepublishOnly` | `npm run build` |
| `test:packed-install` | `node ./tests/packed-install/run-packed-install.mjs` |


#### vanilla package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && tsc --emitDeclarationOnly --outDir dist/types && node scripts/cleanup-types.js` |
| `size` | `gzip -c dist/index.mjs \| wc -c` |
| `prepublishOnly` | `npm run build` |


#### react-native package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `node scripts/embed-core.mjs && tsc -p tsconfig.json` |


#### data-hub package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && vite build --config vite.worker.config.ts && esbuild src/index.ts --bundle --format=cjs --platform=neutral --outfile=dist/index.cjs --sourcemap && tsc -p tsconfig.build.json --emitDeclarationOnly && node qualification/fix-dts-extensions.mjs` |
| `typecheck` | `tsc --noEmit -p tsconfig.build.json` |
| `check:dts` | `node qualification/fix-dts-extensions.mjs --check` |
| `test` | `vitest run --config vitest.config.ts` |
| `qualify:100k` | `node qualification/run.mjs` |
| `verify:packed` | `node qualification/packed-consumer.mjs` |
| `docs:verify-examples` | `node qualification/verify-doc-examples.mjs` |


#### data-hub-react package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && esbuild src/index.ts --bundle --format=cjs --platform=neutral --external:@smilodon/* --external:react --outfile=dist/index.cjs --sourcemap && tsc -p tsconfig.build.json --emitDeclarationOnly && node ../data-hub/qualification/fix-dts-extensions.mjs --types-dir dist/types` |
| `typecheck` | `tsc --noEmit -p tsconfig.build.json` |
| `test` | `vitest run --config vitest.config.ts` |


#### data-hub-vanilla package scripts

| Script | Manifest command |
| --- | --- |
| `build` | `vite build && esbuild src/index.ts --bundle --format=cjs --platform=neutral --external:@smilodon/* --outfile=dist/index.cjs --sourcemap && tsc -p tsconfig.build.json --emitDeclarationOnly && node ../data-hub/qualification/fix-dts-extensions.mjs --types-dir dist/types` |
| `typecheck` | `tsc --noEmit -p tsconfig.build.json` |
| `test` | `vitest run --config vitest.config.ts` |


### Scenario acceptance matrix

| Scenario | Setup | Expected invariant |
| --- | --- | --- |
| Controlled single | Parent writes A, user selects B | Host and UI converge to B without unintended re-selection |
| Multi with limit | Select until max | Additional selections follow configured policy |
| Disabled option | Disabled item receives pointer/keyboard | Selection follows explicit disabled policy |
| Group reorder | Selected-first within groups | Headers remain structural; values retain identity |
| Clear selection | Selection and search both populated | `clear` only changes selection under current acknowledged contract |
| Clear search | Acknowledged request in flight | Old query becomes stale; no new search request under 1.25.2 contract |
| Remote race | A completes after B | Old completion cannot replace B |
| Retry | Host fails one request | Failure remains distinct from empty; retry is host-owned |
| Presentation refresh | Change locale after multiple pages | Stable identity/order/page continuity preserved |
| Atomic replacement | New local-page dataset | Explicit seed page; obsolete request rejected |
| Gate isolation | Lock/revoke or change tenant | Reads fail at gate; host discards old visible projection |
| Sync revision | Publish new snapshot | Consumers observe consistent accepted revision |
| Sparse seek | Jump to deep logical row | Bounded materialized window; stable row identity |
| Sparse measurement | Change row heights | Scroll anchor maintained within supported policy |
| Adapter unmount | Remove component with pending work | No stale update; app-owned shared resources remain |
| Native bridge | Serialize config and update selection | Device and browser paths tested separately |

Read [TESTING-ARCHITECTURE.md](docs/TESTING-ARCHITECTURE.md), [release consumer qualification](docs/RELEASE-CONSUMER-QUALIFICATION-2026-11-10.md) and the release reports. The root documentation examples are static reference/recipes and deterministic simulations; running all examples in every framework is a separate qualification task.

## 17 Production integration playbook

### Scenario A — design system with multiple product teams

Define one set of application design tokens and a stable domain option model. Implement a small host wrapper in each framework so the team sets consistent placeholders, clear behavior, required handling and error rendering. Keep framework event differences inside those wrappers. Start with local arrays. Validate each actual adapter in the applications consuming it before rolling out a shared visual change.

### Scenario B — server-backed CRM lookup

Choose the Core/React acknowledged protocol if the current approved package version supports it. Keep request identity, query generation and page/cursor positions intact. Abort superseded network work as an optimization and complete only through the defined API. Test out-of-order results, an empty query, a failed request, terminal pagination, and localization while records are selected. Do not combine acknowledged and Data Hub's legacy paged callback owners.

### Scenario C — offline-tolerant customer catalog

Authorize the tenant before unlocking a Data Hub scope. Choose the sync policy based on server semantics: immutable snapshot, TTL, conditional snapshot, incremental-since or versioned delta. Pin reads to an accepted revision. Establish cache retention and an explicit logout policy, and handle storage quota, blocked database upgrades and network failures. Use Mode A for any framework or Mode B for React/Vanilla.

### Scenario D — logical million-row navigator

Use a separate sparse viewport host, not the default `virtualized` setting. Select geometry based on actual row-height distribution. Design the provider projection, query fingerprint and revision semantics first; then implement a bounded DOM window and accessible navigation. The data source may still need a navigation-index build and storage proportional to the dataset. Measure both build and seek performance, browser scroll limits and device constraints. This is an architectural potential, not a claim of certified million-row production throughput.

### Scenario E — Angular enterprise forms and native mobile

Treat these as two different release tracks. Angular's standalone component integrates forms via CVA and has specific AOT/hydration evidence; use the qualified artifact and record known limitations. React Native needs device qualification of WebView layout, bridge state, focus, touch, teardown and platform-specific error behavior. Do not convert a browser qualification into a native guarantee.

### Release checklist

- [ ] Select the correct package/version and verify its publication or packed artifact.
- [ ] Resolve compatible framework peers and Node tooling.
- [ ] Run the local consumer examples in the actual application.
- [ ] Define a single owner for selection and each data-loading protocol.
- [ ] Validate disabled, clear, empty, loading, error and selected-label behavior.
- [ ] Test keyboard, screen reader, contrast, RTL, touch and zoom where required.
- [ ] Check custom renderer security, CSP and worker configuration.
- [ ] For Data Hub, confirm backend authorization and scope invalidation on logout.
- [ ] For sparse, bound the window and validate revision, anchor and teardown behavior.
- [ ] Record benchmark methodology and observed numbers, not unsupported marketing claims.
- [ ] Confirm package docs, source contracts and release notes are consistent.

## 18 Repository and documentation atlas

The root README is the system-level entry point. Package manuals remain the detailed API authority. Use the following map to locate actual implementation and evidence; the documentation archive includes both current and historical records. Historical documents may explicitly supersede earlier states or discuss proposed work, so read dates and settlement sections.

### Package directories


| Directory | Consumer manual | Primary source |
| --- | --- | --- |
| `packages/core` | [README](packages/core/README.md) | [source tree](packages/core/src) |
| `packages/react` | [README](packages/react/README.md) | [source tree](packages/react/src) |
| `packages/vue` | [README](packages/vue/README.md) | [source tree](packages/vue/src) |
| `packages/svelte` | [README](packages/svelte/README.md) | [source tree](packages/svelte/src) |
| `packages/solid` | [README](packages/solid/README.md) | [source tree](packages/solid/src) |
| `packages/angular` | [README](packages/angular/README.md) | [source tree](packages/angular/src) |
| `packages/vanilla` | [README](packages/vanilla/README.md) | [source tree](packages/vanilla/src) |
| `packages/react-native` | [README](packages/react-native/README.md) | [source tree](packages/react-native/src) |
| `packages/data-hub` | [README](packages/data-hub/README.md) | [source tree](packages/data-hub/src) |
| `packages/data-hub-react` | [README](packages/data-hub-react/README.md) | [source tree](packages/data-hub-react/src) |
| `packages/data-hub-vanilla` | [README](packages/data-hub-vanilla/README.md) | [source tree](packages/data-hub-vanilla/src) |


### Shared engineering guides

| Document | Recorded title |
| --- | --- |
| [ACKNOWLEDGED-PAGINATION.md](docs/ACKNOWLEDGED-PAGINATION.md) | Acknowledged pagination & presentation refresh |
| [ADAPTER-CAPABILITY-MATRIX.md](docs/ADAPTER-CAPABILITY-MATRIX.md) | Adapter Capability Matrix |
| [ALGORITHMS.md](docs/ALGORITHMS.md) | Algorithm Reference |
| [API-REFERENCE.md](docs/API-REFERENCE.md) | API Reference |
| [BENCHMARKS.md](docs/BENCHMARKS.md) | Benchmark Suite — Smilodon vs Popular Packages |
| [BUILD-TOOL-INTEGRATION.md](docs/BUILD-TOOL-INTEGRATION.md) | Build Tool Integration |
| [CONSTRUCTOR-SAFETY-FIXES.md](docs/CONSTRUCTOR-SAFETY-FIXES.md) | Constructor Safety Fixes - Bug Report Response |
| [CSS-FRAMEWORK-COMPATIBILITY.md](docs/CSS-FRAMEWORK-COMPATIBILITY.md) | CSS Framework Compatibility |
| [CUSTOM-OPTION-COMPONENTS.md](docs/CUSTOM-OPTION-COMPONENTS.md) | Custom Option Components Guide |
| [FRAMEWORK-INTEGRATION.md](docs/FRAMEWORK-INTEGRATION.md) | Framework Integration Guide |
| [GETTING-STARTED.md](docs/GETTING-STARTED.md) | Getting Started Guide |
| [KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md) | Known Limitations |
| [MIGRATION.md](docs/MIGRATION.md) | Migration Guides |
| [PERFORMANCE-RUNBOOK.md](docs/PERFORMANCE-RUNBOOK.md) | Performance Runbook – Manual Browser Measurements |
| [PERFORMANCE.md](docs/PERFORMANCE.md) | Performance Tuning Guide |
| [RELEASE-CONSUMER-QUALIFICATION-2026-11-10.md](docs/RELEASE-CONSUMER-QUALIFICATION-2026-11-10.md) | Release consumer qualification — 2026-11-10 |
| [SELECT-COMPONENT.md](docs/SELECT-COMPONENT.md) | Enhanced Select Component |
| [SELECT-IMPLEMENTATION.md](docs/SELECT-IMPLEMENTATION.md) | Enhanced Select Component - Implementation Summary |
| [STYLING-EXAMPLES.md](docs/STYLING-EXAMPLES.md) | Practical Styling Examples |
| [STYLING-TOKENS.md](docs/STYLING-TOKENS.md) | Styling Token Reference |
| [STYLING.md](docs/STYLING.md) | Enhanced Select Styling Guide |
| [TESTING-ARCHITECTURE.md](docs/TESTING-ARCHITECTURE.md) | Testing Architecture |


### Architecture and qualification records

| Document | Recorded title |
| --- | --- |
| [143-169-package-b-browser-stability.md](docs/architecture/143-169-package-b-browser-stability.md) | Package B — Browser Interaction Stability (#143, #169) |
| [144-refresh-settlement-manifest-delta.md](docs/architecture/144-refresh-settlement-manifest-delta.md) | Issue #144 — Refresh-Settlement Correction (R4): Acceptance-Manifest Delta Report |
| [178-H2G21-METRO-REMEDIATION.md](docs/architecture/178-H2G21-METRO-REMEDIATION.md) | H.2G.21 — Metro image-size Security Remediation |
| [179-SVELTE-MULTI-VERSION-DISTRIBUTION-ADR.md](docs/architecture/179-SVELTE-MULTI-VERSION-DISTRIBUTION-ADR.md) | ADR 179 — Svelte Package Compatibility Contract |
| [ARCHITECTURE-DECISIONS.md](docs/architecture/ARCHITECTURE-DECISIONS.md) | Architecture Decisions — Smilodon 1.x Modernization |
| [CONSOLIDATED-CONSUMER-CERTIFICATION-178-A.md](docs/architecture/CONSOLIDATED-CONSUMER-CERTIFICATION-178-A.md) | Directive 178-A — Consolidated Consumer Certification |
| [DATA-HUB-CONSUMER-MODES.md](docs/architecture/DATA-HUB-CONSUMER-MODES.md) | Data Hub — Consumer Integration Modes (GA-01-R2 / C1) |
| [DROPDOWN-EXIT-ANIMATION.md](docs/architecture/DROPDOWN-EXIT-ANIMATION.md) | Dropdown enter/exit animation — implementation and usage |
| [FEATURE-CAPABILITY-MATRIX.md](docs/architecture/FEATURE-CAPABILITY-MATRIX.md) | Feature Capability Matrix — Smilodon 1.10.0 Baseline |
| [ISSUE-109-MIN-SEARCH-CHARACTERS.md](docs/architecture/ISSUE-109-MIN-SEARCH-CHARACTERS.md) | Issue #109 — Acknowledged Remote Search Minimum Length |
| [ISSUE-112-REACT-RENDERER-CACHE-LIFECYCLE.md](docs/architecture/ISSUE-112-REACT-RENDERER-CACHE-LIFECYCLE.md) | Issue #112 — React renderer cache lifecycle |
| [ISSUE-116-DROPDOWN-OPEN-SCROLL.md](docs/architecture/ISSUE-116-DROPDOWN-OPEN-SCROLL.md) | Issue #116 — Dropdown entrance and selected-option scrolling |
| [ISSUE-128-REACT-REMOVE-ICON-OWNERSHIP.md](docs/architecture/ISSUE-128-REACT-REMOVE-ICON-OWNERSHIP.md) | Issue #128 — React remove-icon DOM ownership |
| [LOCAL-INTEGRATION-112-114-115.md](docs/architecture/LOCAL-INTEGRATION-112-114-115.md) | Local integration qualification — Issues #112, #114, and #115 |
| [OPTION-REOPEN-ACTIVE-STATE.md](docs/architecture/OPTION-REOPEN-ACTIVE-STATE.md) | Pointer Reopen and Active Option State |
| [PHASE-1-CHARACTERIZATION.md](docs/architecture/PHASE-1-CHARACTERIZATION.md) | Phase 1 — Architecture Characterization and Risk Inventory |
| [PHASE-2-STABLE-IDENTITY.md](docs/architecture/PHASE-2-STABLE-IDENTITY.md) | Phase 2 - Stable Identity & Selection Model |
| [PHASE-2A-SEARCH-PAGINATION-CONTRACT.md](docs/architecture/PHASE-2A-SEARCH-PAGINATION-CONTRACT.md) | Phase 2A — Search and Pagination Contract Design |
| [PHASE-2C-COORDINATOR-INTEGRATION-PREP.md](docs/architecture/PHASE-2C-COORDINATOR-INTEGRATION-PREP.md) | Phase 2C — Coordinator Hardening and Integration Preparation |
| [PHASE-2D-INTEGRATION-READINESS.md](docs/architecture/PHASE-2D-INTEGRATION-READINESS.md) | Phase 2D — Integration Readiness and Resource Policy |
| [PHASE-2E-CORE-INTEGRATION.md](docs/architecture/PHASE-2E-CORE-INTEGRATION.md) | Phase 2E — Private Core Acknowledged Integration |
| [PHASE-2F-IMPLEMENTATION-PLAN.md](docs/architecture/PHASE-2F-IMPLEMENTATION-PLAN.md) | Phase 2F — Public Acknowledged Data-Loading Implementation Plan |
| [PHASE-2F-PUBLIC-API-CONTRACT-PROPOSAL.md](docs/architecture/PHASE-2F-PUBLIC-API-CONTRACT-PROPOSAL.md) | Phase 2F — Public Acknowledged Data-Loading Contract |
| [PHASE-3-ACCESSIBILITY-ENGINE.md](docs/architecture/PHASE-3-ACCESSIBILITY-ENGINE.md) | Phase 3 — Accessibility Engine |
| [PHASE-4-CERTIFICATION.md](docs/architecture/PHASE-4-CERTIFICATION.md) | Phase 4 Certification Record |
| [PHASE-4-FEATURE-CONTRACT-AUDIT.md](docs/architecture/PHASE-4-FEATURE-CONTRACT-AUDIT.md) | Phase 4 Feature-Contract Audit |
| [PHASE-4-VIRTUALIZATION.md](docs/architecture/PHASE-4-VIRTUALIZATION.md) | Phase 4 — Virtualization Architecture (historical audit) |
| [PRODUCTION-READINESS-AUDIT-178-G.md](docs/architecture/PRODUCTION-READINESS-AUDIT-178-G.md) | Directive 178-G — Production Readiness Gap Audit |
| [PUBLIC-API-COMPATIBILITY.md](docs/architecture/PUBLIC-API-COMPATIBILITY.md) | Public API Compatibility Baseline — Smilodon 1.10.0 |
| [REACT-DATA-SYNC-OWNERSHIP-107.md](docs/architecture/REACT-DATA-SYNC-OWNERSHIP-107.md) | React Data Synchronization Ownership — Issue #107 |
| [REACT-NATIVE-NATIVE-QUALIFICATION-178-D.md](docs/architecture/REACT-NATIVE-NATIVE-QUALIFICATION-178-D.md) | Directive 178-D — React Native Native-Entry Qualification |
| [REACT-NATIVE-RUNTIME-CERTIFICATION-178-F.md](docs/architecture/REACT-NATIVE-RUNTIME-CERTIFICATION-178-F.md) | Directive 178-F — React Native Android Runtime Certification |
| [REACT-NATIVE-TYPE-BOUNDARY-178-E.md](docs/architecture/REACT-NATIVE-TYPE-BOUNDARY-178-E.md) | Directive 178-E — React Native DOM-Free Core Type Boundary |
| [RELEASE-QUALITY-GATES.md](docs/architecture/RELEASE-QUALITY-GATES.md) | Release Quality Gates — Smilodon 1.x |
| [SECURITY-EVIDENCE-INDEX-178-H2G20.md](docs/architecture/SECURITY-EVIDENCE-INDEX-178-H2G20.md) | Security and Qualification Evidence Index — H.2G.20 |
| [SECURITY-RECONCILIATION-178-H2G15.md](docs/architecture/SECURITY-RECONCILIATION-178-H2G15.md) | Directive 178-H.2G.15 — Metro Risk Boundary and Candidate Qualification Plan |
| [SECURITY-RECONCILIATION-178-H2G16.md](docs/architecture/SECURITY-RECONCILIATION-178-H2G16.md) | Directive 178-H.2G.16 — Toolchain Compatibility and Qualification Readiness |
| [SECURITY-REMEDIATION-178-H.md](docs/architecture/SECURITY-REMEDIATION-178-H.md) | Directive 178-H — Security Advisory Triage and Controlled Remediation, Wave 1 |
| [SECURITY-REMEDIATION-178-H2G14.md](docs/architecture/SECURITY-REMEDIATION-178-H2G14.md) | Directive 178-H.2G.14 — Targeted High-Severity Remediation |
| [SELECTED-OPTIONS-PROJECTION.md](docs/architecture/SELECTED-OPTIONS-PROJECTION.md) | Selected-Options Projection — Architecture and Qualification |
| [VANILLA-DECLARATION-REMEDIATION-178-B.md](docs/architecture/VANILLA-DECLARATION-REMEDIATION-178-B.md) | Directive 178-B — Vanilla Published Declaration Remediation |
| [VUE-DECLARATION-REMEDIATION-178-C.md](docs/architecture/VUE-DECLARATION-REMEDIATION-178-C.md) | Directive 178-C — Vue Published Declaration Remediation |
| [W1-R18C-DEPENDENCY-SECURITY.md](docs/architecture/W1-R18C-DEPENDENCY-SECURITY.md) | W1-R18C — Dependency Security Remediation & Supply-Chain Qualification |


### Release records

| Document | Recorded title |
| --- | --- |
| [CORE-1.12.0-RELEASE.md](docs/releases/CORE-1.12.0-RELEASE.md) | Smilodon Core 1.12.0 — release qualification and publication |
| [CORE-1.21.0-RELEASE.md](docs/releases/CORE-1.21.0-RELEASE.md) | Core 1.21.0 — Release Candidate |
| [CORE-1.23.1-RELEASE.md](docs/releases/CORE-1.23.1-RELEASE.md) | Core 1.23.1 — RTL Arrow Spacing Patch Candidate |
| [CORE-1.23.2-RELEASE.md](docs/releases/CORE-1.23.2-RELEASE.md) | Core 1.23.2 — Unpublished Intermediate (RTL Horizontal Chip Clipping, #136) |
| [CORE-1.23.3-RELEASE.md](docs/releases/CORE-1.23.3-RELEASE.md) | Core 1.23.3 — Consolidated Patch: RTL Chip Clipping (#136) + Searchable Space Focus (#137) |
| [CORE-1.25.0-GITHUB-RELEASE.md](docs/releases/CORE-1.25.0-GITHUB-RELEASE.md) | Smilodon Core 1.25.0 — Sparse Viewport Compatibility |
| [CORE-1.25.1-CANDIDATE-REPORT.md](docs/releases/CORE-1.25.1-CANDIDATE-REPORT.md) | Smilodon Core 1.25.1 — Candidate Qualification Report |
| [CORE-1.25.1-CLOSURE-REPORT.md](docs/releases/CORE-1.25.1-CLOSURE-REPORT.md) | Smilodon Core 1.25.1 — Release Closure Report |
| [CORE-1.25.1-INVENTORY-COMPARISON.md](docs/releases/CORE-1.25.1-INVENTORY-COMPARISON.md) | Core archive inventory comparison — registry 1.25.0 vs qualified 1.25.1 |
| [COORDINATED-1.25.4-RELEASE.md](docs/releases/COORDINATED-1.25.4-RELEASE.md) | Coordinated Release Train — 1.25.4 (Core 1.25.4 and aligned adapters / Data Hub) |
| [DATA-HUB-1.0.0-GA-RELEASE.md](docs/releases/DATA-HUB-1.0.0-GA-RELEASE.md) | Data Hub Release Candidate — @smilodon/data-hub 1.0.0 (GA) |
| [DATA-HUB-1.0.0-GITHUB-RELEASE.md](docs/releases/DATA-HUB-1.0.0-GITHUB-RELEASE.md) | Smilodon Data Hub 1.0.0 — General Availability |
| [DATA-HUB-1.0.0-PUBLICATION-PLAN.md](docs/releases/DATA-HUB-1.0.0-PUBLICATION-PLAN.md) | Data Hub 1.0.0 — Publication Plan (PUBLISHED — EXECUTED) |
| [DATA-HUB-GA-RELEASE.md](docs/releases/DATA-HUB-GA-RELEASE.md) | Data Hub 1.0.0 — GA Delivery Settlement Report |
| [REACT-1.12.1-RELEASE.md](docs/releases/REACT-1.12.1-RELEASE.md) | React 1.12.1 — Release and Registry Verification |
| [WEB-1.17.0-RELEASE.md](docs/releases/WEB-1.17.0-RELEASE.md) | Smilodon Web Release 1.17.0 — Release Record |
| [WEB-1.19.0-RELEASE.md](docs/releases/WEB-1.19.0-RELEASE.md) | Web package release — Core 1.19.0 and React 1.12.2 |
| [WEB-1.20.0-RELEASE.md](docs/releases/WEB-1.20.0-RELEASE.md) | Web release — Core 1.20.0 and adapter updates |
| [WEB-1.22.0-RELEASE.md](docs/releases/WEB-1.22.0-RELEASE.md) | Web release candidate — Core 1.22.0 and React 1.14.0 |
| [WEB-1.23.0-RELEASE.md](docs/releases/WEB-1.23.0-RELEASE.md) | Web Release Candidate — Core 1.23.0 and Adapter Updates |
| [WEB-1.24.0-RELEASE.md](docs/releases/WEB-1.24.0-RELEASE.md) | Web Release — Core 1.24.0 and React 1.16.0 |


### Security and compliance references

| Document | Recorded title |
| --- | --- |
| [AAA-COMPLIANCE-ENHANCEMENTS.md](docs/compliance/AAA-COMPLIANCE-ENHANCEMENTS.md) | WCAG 2.2 Level AAA Compliance Enhancements |
| [BROWSER-SUPPORT.md](docs/compliance/BROWSER-SUPPORT.md) | Historical Browser Support Notes |
| [PRIVACY-POLICY.md](docs/compliance/PRIVACY-POLICY.md) | Privacy Policy & Data Handling |
| [SOC2-COMPLIANCE.md](docs/compliance/SOC2-COMPLIANCE.md) | Historical SOC 2 Control-Mapping Draft (Not an Attestation) |
| [THREAT-MODEL.md](docs/compliance/THREAT-MODEL.md) | Security Threat Model & Risk Assessment |
| [VPAT.md](docs/compliance/VPAT.md) | Voluntary Product Accessibility Template® (VPAT®) |
| [WCAG-COMPLIANCE.md](docs/compliance/WCAG-COMPLIANCE.md) | WCAG 2.2 Level AA Accessibility Compliance |


### Playground and repository-level references

The original README identifies `playground/index.html`, `playground/react-demo.html`, `playground/vue-demo.html`, `playground/svelte-demo.html`, `playground/vanilla-demo.html` and `playground/sandbox.html` as maintained entry points, plus performance and Playwright scripts. These are repository-relative references; the complete root workspace was not supplied with this documentation task.

- [Live documentation and examples](https://navidrezadoost.github.io/Smilodon/)
- [Repository](https://github.com/navidrezadoost/Smilodon)
- [Architecture overview](ARCHITECTURE.md)
- [Tests](tests/README.md)
- [Contribution guide](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [License](LICENSE)

## 19 Support and contributing

Smilodon is an open-source project. Contributions should preserve the boundary between Core behavior, framework synchronization and optional data infrastructure. A good issue includes a minimal reproduction, the exact package versions, framework and browser or device details, expected behavior, actual behavior, and whether the instance uses local, legacy, acknowledged or sparse data loading. Remove credentials, tokens, private records and customer data before sharing a reproduction.

| Need | Channel |
| --- | --- |
| Bug or reproducible issue | [GitHub Issues](https://github.com/navidrezadoost/Smilodon/issues) |
| Usage and integration documentation | [Live documentation](https://navidrezadoost.github.io/Smilodon/) and the relevant package manual |
| Contribution | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Security disclosure | [SECURITY.md](SECURITY.md) |
| Maintainer / support contact | [navidrezadoost07@gmail.com](mailto:navidrezadoost07@gmail.com) |

No paid support SLA, response-time commitment or enterprise certification is implied by listing the maintainer's email.

## 20 License and acknowledgments

The supplied package manifests declare the MIT license. Consult the repository's [LICENSE](LICENSE) for the applicable terms and individual package notices. The emblem is the project-supplied Smilodon logo; the banner uses it without redrawing the artwork. Framework names describe integrations and do not imply endorsement or affiliation.

<div align="center">
  <img src="./.github/smilodon-logo.jpg" alt="Original Smilodon emblem" width="96" />
  <p><strong>Smilodon — One select runtime. Many ecosystems.</strong></p>
  <p><a href="https://navidrezadoost.github.io/Smilodon/">Documentation</a> · <a href="https://github.com/navidrezadoost/Smilodon">GitHub</a> · <a href="mailto:navidrezadoost07@gmail.com">Support</a> · <a href="#contents">Back to top</a></p>
</div>

