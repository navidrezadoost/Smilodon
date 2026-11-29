<p align="center">
  <img src="./.github/logo.jpg" alt="Smilodon Logo" width="220" style="border-radius:16px;box-shadow:0 20px 45px rgba(16,24,40,.25);" />
</p>

<div align="center">
  <h1>Smilodon</h1>
  <p><strong>High-performance select components for Web Components, React, Vue, Svelte, SolidJS, Vanilla JS, and React Native.</strong></p>
  <p>
    <a href="https://www.npmjs.com/package/@smilodon/core"><img src="https://img.shields.io/npm/v/@smilodon/core.svg" alt="npm version"></a>
    <a href="https://bundlephobia.com/package/@smilodon/core"><img src="https://img.shields.io/bundlephobia/minzip/@smilodon/core" alt="bundle size"></a>
    <a href="LICENSE"><img src="https://img.shields.io/npm/l/@smilodon/core.svg" alt="license"></a>
  </p>
  <p>
    <strong><a href="https://navidrezadoost.github.io/Smilodon/">📚 View Documentation & Live Examples</a></strong>
  </p>
</div>

Smilodon is a shared select runtime built around the `enhanced-select` custom element and wrapped by framework-specific adapters. The goal is simple: one behavior model, one styling model, one diagnostics model, and one performance story across every supported platform.

**Published package status (verified 2026-11-29):** Core `1.23.0`, React `1.15.0`, Vue/Solid/Vanilla `1.13.0`, and Svelte `2.3.0`. Svelte supports Svelte 5 only. React Native remains at `1.10.0` and is excluded because Android/iOS runtime qualification is incomplete.

**Latest web release:** Core `1.23.0` adds dropdown border controls and grouped/loading-state styling, and fixes disabled-option clicks, pointer-reopen active state, and final-chip placeholder timing. React `1.15.0`, Vue/Solid/Vanilla `1.13.0`, and Svelte `2.3.0` expose the disabled-option setting and require Core `^1.23.0`. Registry integrity and release scope are recorded in the [Web 1.23.0 release record](docs/releases/WEB-1.23.0-RELEASE.md).

**Core `1.23.2` candidate:** fixes RTL horizontal multi-select chip clipping (#136) in fixed-height chip-scroll mode by dropping the RTL/clear-control block padding and adding the `--select-multi-input-horizontal-padding-block` token. Adapter versions are unchanged; their `^1.23.0` Core peer range accepts `1.23.2`. The candidate remains unpublished pending PR review. See the [Core 1.23.2 release record](docs/releases/CORE-1.23.2-RELEASE.md).

**Core `1.23.3` candidate:** keeps the searchable `Space` keydown contained in the input (#137) so native Space editing is preserved while ancestor shortcuts no longer blur the input. Requires Core `1.23.2` as its base. Adapter versions are unchanged; their `^1.23.0` Core peer range accepts `1.23.3`. The candidate remains unpublished pending PR review. See the [Core 1.23.3 release record](docs/releases/CORE-1.23.3-RELEASE.md).

**Previous web release:** Core `1.20.0` adds selected-first ordering and `scrollToSelected` open policies; React `1.13.0`, Vue/Solid/Vanilla `1.12.0`, and Svelte `2.2.0` expose the configuration. Chrome 156 and pinned Firefox 148 passed the selected-options browser suite. Pinned Chromium 147 and WebKit remain unverified; React Native is excluded. See the [1.20.0 release record](docs/releases/WEB-1.20.0-RELEASE.md) and [selected-options qualification](docs/architecture/SELECTED-OPTIONS-PROJECTION.md).

**Recent fixes:** Issue #100's horizontal chip auto-scroll is in Core `1.17.0`; Issue #104's custom-arrow hover token correction is in Core `1.18.0`; Issue #107's React data-synchronization correction is in React `1.12.1`. The #107 fix preserves Core's cumulative acknowledged pages across equivalent fresh React props while still synchronizing real data changes. See the [React release record](docs/releases/REACT-1.12.1-RELEASE.md), [Core guide](packages/core/README.md#custom-arrow-slot), and [React guide](packages/react/README.md#acknowledged-data-synchronization-on-react-rerenders--issue-107).

Earlier web packages and their scope remain documented in the [1.17.0 web release record](docs/releases/WEB-1.17.0-RELEASE.md) and [registry verification](docs/releases/WEB-1.17.0-REGISTRY-VERIFICATION.json). Core `1.18.0` contains Issue #104. React Native Android/iOS qualification remains incomplete.

**Documentation:** [Live docs & examples](https://navidrezadoost.github.io/Smilodon/) · [Framework integration guide](docs/FRAMEWORK-INTEGRATION.md) (Vue/Nuxt 4, React, SSR)

---

## Table of contents

1. [What Smilodon provides](#what-smilodon-provides)
2. [Supported packages and platforms](#supported-packages-and-platforms)
3. [Core capabilities](#core-capabilities)
4. [Performance profile](#performance-profile)
5. [Compatibility and environment support](#compatibility-and-environment-support)
6. [Installation](#installation)
7. [Quick start by platform](#quick-start-by-platform)
8. [Styling and customization](#styling-and-customization)
9. [Diagnostics, limits, and runtime control](#diagnostics-limits-and-runtime-control)
10. [Testing, security, and compliance](#testing-security-and-compliance)
11. [Repository layout and documentation map](#repository-layout-and-documentation-map)
12. [Playground, scripts, and support](#playground-scripts-and-support)

---

## What Smilodon provides

Smilodon provides a complete select system for teams that need more than a styled dropdown.

### Functional support

- Single-select and multi-select modes
- Searchable lists
- Grouped options
- Infinite scroll and load-more flows
- Incremental chunk rendering for large flat lists; true viewport-windowing remains guarded and is not a public production mode
- Clear control for selected values and search text
- Custom option rendering
- Keyboard-first accessibility behavior
- Runtime diagnostics and limitation reporting

### Engineering support

- Shared Web Component runtime in `@smilodon/core`
- Thin adapters for React, Vue, Svelte, SolidJS, Vanilla JS, and React Native
- Consistent event model across platforms
- Shared CSS token surface and shadow parts
- Programmatic APIs for open, close, clear, set items, diagnostics, and capability inspection
- Monorepo packaging with aligned versions and typed exports

### Operational support

- Performance budgets and profiling scripts
- Unit, contract, and end-to-end test coverage
- Architecture, styling, performance, and compliance documentation
- Known-limitation reporting and policy controls

## Adapter parity and configuration model

All maintained adapters now expose the same major runtime configuration groups that exist in `@smilodon/core`, so teams can stay inside their framework adapter without dropping down to the raw custom element for common advanced behavior.

### Shared advanced config groups

Across the maintained adapters, you can now work with:

- `selectionConfig`
- `multiSelectDisplay`
- `scrollToSelected`
- `styles`
- `config` (full `Partial<GlobalSelectConfig>` passthrough)

This means adapter users can configure:

- horizontal and vertical chip scrolling in multi-select mode
- drag-to-scroll chip behavior
- chip remove icon replacement and icon-only styling
- disabled-option hover/focus/select policies
- dropdown placement behavior
- scroll-to-selected behavior
- full runtime style config for badges, options, group headers, and remove icons

### Global defaults from adapter packages

The web adapters re-export the shared core config helpers so application code can set defaults from the adapter package directly:

- `@smilodon/react`
- `@smilodon/vue`
- `@smilodon/svelte`
- `@smilodon/solid`
- `@smilodon/vanilla`

Example:

```ts
import { configureSelect } from "@smilodon/react";

configureSelect({
  searchable: true,
  clearControl: {
    enabled: true,
    clearSelection: true,
    clearSearch: true,
  },
  selection: {
    showSelectedIndicator: false,
    removeButtonIcon: "×",
  },
  multiSelectDisplay: {
    mode: "wrap",
  },
});
```

For React Native, prefer per-instance `config` because the native path runs inside an embedded runtime.

### Example: adapter-level full config passthrough

#### React

```tsx
<Select
  items={items}
  multiple
  config={{
    dropdownPlacement: { mode: "auto" },
    multiSelectDisplay: {
      mode: "horizontal",
      maxHeight: "56px",
      dragScroll: true,
    },
    scrollToSelected: {
      enabled: true,
      multiSelectTarget: "last",
    },
    selection: {
      closeOnSelect: false,
      allowDeselect: true,
    },
    styles: {
      badgeRemoveIcon: {
        color: "#dc2626",
      },
    },
  }}
/>
```

#### Vue

```vue
<Select
  :items="items"
  v-model="value"
  multiple
  :config="{
    multiSelectDisplay: { mode: 'vertical', maxHeight: '120px' },
    selection: { closeOnSelect: false },
    styles: {
      badgeRemoveIcon: { color: '#dc2626' },
    },
  }"
/>
```

#### Vanilla

```ts
const select = createSelect({
  items,
  multiple: true,
  config: {
    multiSelectDisplay: { mode: "horizontal", dragScroll: true },
    selection: { closeOnSelect: false },
  },
});
```

#### React Native

```tsx
<Select
  items={items}
  multiple
  config={{
    multiSelectDisplay: { mode: "horizontal", dragScroll: true },
    selection: { closeOnSelect: false },
  }}
  selectStyle={{
    "--select-badge-remove-icon-color": "#dc2626",
  }}
/>
```

### Shared imperative surface

The web adapters also expose more of the shared imperative runtime surface, including combinations of:

- `clearSearch()`
- `updateConfig()` or adapter-equivalent runtime config methods
- `setError()` / `clearError()`
- `setRequired()`
- `validate()`

That keeps framework code closer to the shared runtime model and reduces the gap between adapter usage and direct custom-element usage.

---

## Supported packages and platforms

Smilodon is not a single framework package. It is a system made of one runtime plus adapters.

| Package                  | Purpose                                         | Primary targets                                | Status          |
| ------------------------ | ----------------------------------------------- | ---------------------------------------------- | --------------- |
| `@smilodon/core`         | Base custom element runtime (`enhanced-select`) | Browser apps, design systems, direct DOM usage | Primary runtime |
| `@smilodon/react`        | React wrapper around the core element           | React, Next.js client components               | Maintained      |
| `@smilodon/vue`          | Vue 3 wrapper                                   | Vue 3, Nuxt                                    | Maintained      |
| `@smilodon/svelte`       | Svelte wrapper                                  | Svelte, SvelteKit                              | Maintained      |
| `@smilodon/solid`        | SolidJS wrapper                                 | SolidJS apps                                   | Maintained      |
| `@smilodon/vanilla`      | Helper utilities for direct DOM setup           | Vanilla JS / TS                                | Maintained      |
| `@smilodon/react-native` | Native WebView bridge; separate React Native Web DOM path | React Native (WebView), React Native Web (browser custom element) | Maintained |

This inventory reflects configured workspace packages and declared integration targets. In the selected-options candidate's packed consumer fixture, Solid passed strict NodeNext and Bundler declaration checks; the previously reported NodeNext diagnostics did not reproduce in that tested graph. This does not certify every downstream Solid/toolchain combination. Workspace inclusion does not certify all consumer modes. React Native's native WebView integration and React Native Web's browser DOM integration are separate platform paths.

### Support summary by platform

| Platform       | Delivery model                                  | SSR / hydration posture                             | Styling model                    | Diagnostics support |
| -------------- | ----------------------------------------------- | --------------------------------------------------- | -------------------------------- | ------------------- |
| Web Components | Native custom element                           | Browser-first                                       | CSS variables + `::part()`       | Full                |
| React          | Component wrapper                               | Client-rendered, Next.js App Router compatible      | Shared token surface             | Full                |
| Vue 3          | Component wrapper                               | Nuxt-compatible with custom-element compiler config | Shared token surface             | Full                |
| Svelte         | Component wrapper                               | SvelteKit-safe when mounted in browser lifecycle    | Shared token surface             | Full                |
| SolidJS        | Component wrapper                               | Browser/client usage with safe upgrade handling     | Shared token surface             | Full                |
| Vanilla JS     | Helper API + custom element                     | Browser-first                                       | Shared token surface             | Full                |
| React Native   | WebView bridge on native; browser custom element on React Native Web | Native and browser paths are separate              | CSS tokens via native bridge or browser CSS | Full |

### Intentionally not provided

- There is no maintained or supported `@smilodon/angular` package.
- Legacy browser shims are not a first-class target.
- Server-rendered HTML replacement for the interactive control is not the primary design goal; adapters focus on safe client hydration around the custom element.

---

## Core capabilities

Maintained adapters wrap the shared runtime, but complete behavioral parity is still under audit. Adapter contracts and framework/browser evidence are tracked separately; a shared implementation does not by itself certify parity.

| Capability area | Details                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------- |
| Selection       | Single, multi, clearable selections, chip rendering, selection limits                        |
| Search          | Local search, debounced remote search hooks, search event emission                           |
| Data scale      | Incremental rendering for large flat lists; guarded viewport windowing remains test-only      |
| Rendering       | Plain text, templated output, DOM renderers, framework renderers                             |
| Grouping        | Flat items or grouped sections                                                               |
| Accessibility   | Implemented ARIA/keyboard behaviors and live announcements; cross-browser and manual AT review pending |
| Diagnostics     | `diagnostic` events, tracking buckets, capability reports                                    |
| Runtime control | `open()`, `close()`, `clear()`, `setItems()`, `setGroupedItems()`, limitation policies       |
| Acknowledged data loading | Per-instance request identities and explicit host completion in the Phase 2F-D development candidate; adapter parity and release certification are pending |
| Styling         | Shared CSS custom properties, parts, dark mode hooks, high-contrast and reduced-motion hooks |

Representative use cases:

- enterprise forms and admin panels
- analytics filters over large datasets
- compliance and audit workflows
- mobile management tooling via React Native
- design systems that want one runtime across multiple frameworks

## Acknowledged data loading

The opt-in, identity-based data-loading protocol is published in Core `1.19.0` and the React adapter `1.12.2` and later. This section documents the Core and React scope only; it does not claim equivalent acknowledged-loading APIs for Vue, Svelte, Solid, Vanilla, or React Native. See the [Core and React release record](docs/releases/WEB-1.19.0-RELEASE.md) for package and consumer evidence.

The protocol is opt-in per instance. Omitting `config.dataLoading` preserves the legacy protocol and its existing callback behavior. The host application owns the network request and supplies its result through `completeDataRequest`; Smilodon does not provide a transport client or automatic retry policy.

The following is a configuration fragment, not a complete component; the full React request/completion example is in the [React guide](./packages/react/README.md#acknowledged-data-loading-phase-2f-d-development-candidate).

Issue #109's opt-in `dataLoading.minSearchCharacters` setting is published in Core `1.19.0` and `1.20.0`. Core suppresses requests and search-owned busy state until the trimmed query reaches the configured Unicode code-point length, while preserving unfiltered items and their `loadMore` continuation. The default `0` keeps existing behavior. See the [Core guide](./packages/core/README.md#minimum-length-for-acknowledged-remote-search--issue-109) and the [1.19.0 release record](./docs/releases/WEB-1.19.0-RELEASE.md).

```tsx
<Select
  searchable
  config={{
    dataLoading: {
      protocol: 'acknowledged',
      searchMode: 'remote',
      paginationMode: 'cursor',
      fetchLimit: 50,
    },
  }}
  onSearch={(query, _results, _count, request) => {
    // `request` is present for acknowledged requests; see the React guide
    // for completion, cancellation, and error-handling examples.
    if (request) console.log(query, request.requestId, request.position);
  }}
/>
```

The request includes a request ID, query generation, query text, fetch limit, and page or cursor position. The host must echo the request ID and generation in its completion. Stale or unknown completions are rejected; an accepted response is projected separately, with projection outcome reported through `dataProjection`. Empty searches remain explicit requests, and a failed request does not trigger an automatic retry.

The released data-loading behavior remains scoped to the Core and React APIs described above. This does not certify equivalent adapter behavior, native runtime behavior, manual accessibility conformance, or every browser/toolchain combination. See the [React adapter guide](./packages/react/README.md#acknowledged-data-loading-phase-2f-d-development-candidate) and [Core API guide](./packages/core/README.md#acknowledged-data-loading-phase-2f-d-development-candidate).

---

## Performance profile

Smilodon provides shared selection/rendering infrastructure with optional incremental chunking for large flat lists.

### Performance approach

- The public `EnhancedSelect` path chunks rendering of large flat lists but eventually mounts all results; it does not guarantee DOM proportional to the viewport.
- Guarded viewport-windowing is exercised through a private test seam only and is not production-activated.
- Search/filter behavior is configurable; no constant-time or off-main-thread performance guarantee is made here.
- Selection and re-render behavior are normalized through the shared runtime.
- Adapters share core behavior, but complete contract parity remains under audit.

### Historical target profile (not an accepted release budget)

The figures below are historical planning targets, not validated current performance budgets, CI gates, or release guarantees. Current evidence and report-only measurements are maintained in the [Phase 4 certification record](./docs/architecture/PHASE-4-CERTIFICATION.md).

| Dataset size | Typical render target | Typical memory target | Scroll target |
| ------------ | --------------------- | --------------------- | ------------- |
| 100          | `<10 ms`              | ~2 MB                 | 60 FPS        |
| 1,000        | `<20 ms`              | ~4 MB                 | 60 FPS        |
| 10,000       | `<50 ms`              | ~8 MB                 | 60 FPS        |
| 100,000      | `<100 ms`             | ~12 MB                | 60 FPS        |
| 1,000,000    | `<200 ms`             | ~18 MB                | 57–60 FPS     |

### Why performance is consistent across adapters

The adapters share the same option management, diagnostics, and selection runtime. Their `virtualized` props request legacy chunked rendering, not viewport virtualization; complete adapter parity remains under audit.

### Performance support you can rely on

- historical profiles plus the report-only Phase 4 measurement harness
- current report-only evidence in [docs/architecture/PHASE-4-CERTIFICATION.md](./docs/architecture/PHASE-4-CERTIFICATION.md)
- legacy tuning notes in [docs/PERFORMANCE.md](./docs/PERFORMANCE.md), not release targets
- repeatable manual measurement flow in [docs/PERFORMANCE-RUNBOOK.md](./docs/PERFORMANCE-RUNBOOK.md)
- adapter/runtime capability notes in [docs/ADAPTER-CAPABILITY-MATRIX.md](./docs/ADAPTER-CAPABILITY-MATRIX.md)

---

## Compatibility and environment support

Smilodon targets modern environments first.

### Browser compatibility

Tier 1 browser support is documented around the modern evergreen baseline:

| Browser family   | Minimum baseline |
| ---------------- | ---------------- |
| Chrome           | 90+              |
| Edge             | 90+              |
| Firefox          | 88+              |
| Safari           | 14.1+            |
| iOS Safari       | 14.5+            |
| Android Chrome   | 90+              |
| Samsung Internet | 14+              |

Best-effort support exists for some older browsers, but the maintained baseline assumes modern support for:

- ES2020 features
- CSS custom properties
- Intersection Observer
- ResizeObserver
- Web Workers
- Shadow DOM

See [docs/compliance/BROWSER-SUPPORT.md](./docs/compliance/BROWSER-SUPPORT.md) for the broader policy.

### Node and package manager compatibility

- Node.js `>=18`
- npm `>=9`
- ESM-first workspace with CJS outputs where packages expose them

### Framework compatibility

| Adapter      | Expected host compatibility                                                 |
| ------------ | --------------------------------------------------------------------------- |
| React        | React `>=16.8.0`, React DOM `>=16.8.0`                                      |
| Vue          | Vue `^3.0.0`                                                                |
| Svelte       | Svelte `^5.0.0` for the maintained package artifact                          |
| SolidJS      | SolidJS `^1.9.0`                                                            |
| React Native | React `>=18.2.0`, React Native `>=0.74.0`, `react-native-webview >=13.12.0` |

### Busy-bucket custom content (Issue #90)

Issue #90 adds Core's `loading-icon` and `loading-content` slots in `@smilodon/core@1.13.0`. Framework integrations add React `1.12.0` props, Vue `1.11.0` named slots, Svelte 5 `2.1.0` snippets, and Solid `1.11.0` JSX props; Vanilla `1.11.0` uses the native light-DOM slots. These package versions are published; registry verification is recorded in the [1.17.0 release record](docs/releases/WEB-1.17.0-RELEASE.md). React Native's WebView/native API does not expose these slots, and no React Native parity is claimed.

| Adapter | API | Version introducing Issue #90 |
| --- | --- | --- |
| Core | Native light-DOM `slot="loading-icon"` and `slot="loading-content"` | `1.13.0` |
| React | `loadingIcon` and `loadingContent` props | `1.12.0` |
| Vue | `#loadingIcon` and `#loadingContent` named slots | `1.11.0` |
| Svelte 5 | `loadingIcon` and `loadingContent` `Snippet` props | `2.1.0` |
| Solid | `loadingIcon` and `loadingContent` JSX props | `1.11.0` |
| Vanilla | Append nodes with the two native slot names | `1.11.0` (Core `1.13.0` required) |
| React Native | Not exposed in native or WebView path | Out of scope |

### Compatibility notes by integration style

- **Next.js**: use `@smilodon/react` from client components.
- **Nuxt**: configure `enhanced-select` as a custom element in the Vue compiler path.
- **SvelteKit**: keep browser-only imperative access inside `onMount()`.
- **React Native**: native uses a WebView bridge; web uses the direct element path.
- **Vanilla JS / design systems**: use `@smilodon/core` directly when you want the most control.

### Build tool integration for unsupported frameworks

Frameworks without a first-party Smilodon adapter can still integrate through the shared Web Component runtime in `@smilodon/core`.

| Build tool | Recommended path                                                                          | Notes                                                                          |
| ---------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Vite       | Import `@smilodon/core` in the browser entry and render `<enhanced-select>`               | Best default for browser-first apps and lightweight custom-element integration |
| Webpack 5  | Import `@smilodon/core` in the client bootstrap and keep the element client-rendered      | Good fit for custom enterprise stacks and older framework ecosystems           |
| Turbopack  | Register `@smilodon/core` from a client boundary and mount the element only on the client | Best for Next.js/Turbopack-style app shells or custom React-adjacent stacks    |

Full build-tool guidance lives in [docs/BUILD-TOOL-INTEGRATION.md](./docs/BUILD-TOOL-INTEGRATION.md).

---

## Installation

Install the core runtime plus the adapter for your platform.

```bash
# Core runtime
npm install @smilodon/core@1.11.1

# React
npm install @smilodon/react@1.11.0 @smilodon/core@1.11.1

# Vue
npm install @smilodon/vue @smilodon/core

# Svelte
npm install @smilodon/svelte @smilodon/core

# SolidJS
npm install @smilodon/solid @smilodon/core solid-js

# Vanilla helpers
npm install @smilodon/vanilla @smilodon/core

# React Native
npm install @smilodon/react-native react-native-webview
```

---

## Quick start by platform

### Web Component / Vanilla

```html
<enhanced-select id="people"></enhanced-select>
<script type="module">
  import "@smilodon/core";

  const select = document.getElementById("people");
  select.setItems([
    { value: "ada", label: "Ada Lovelace" },
    { value: "grace", label: "Grace Hopper" },
  ]);
  select.updateConfig({
    searchable: true,
    selection: { mode: "single" },
  });
</script>
```

### React / Next.js client component

```tsx
"use client";

import { useState } from "react";
import { Select } from "@smilodon/react";

export default function Example() {
  const [value, setValue] = useState<string | number>("");

  return (
    <Select
      items={[
        { value: "react", label: "React" },
        { value: "vue", label: "Vue" },
      ]}
      value={value}
      onChange={(next) => setValue(next as string)}
      searchable
      clearable
      placeholder="Choose a framework"
    />
  );
}
```

### Vue 3 / Nuxt

```vue
<script setup lang="ts">
import { ref } from "vue";
import { Select } from "@smilodon/vue";

const value = ref<string | number>("");
</script>

<template>
  <Select
    v-model="value"
    :items="[
      { value: 'vue', label: 'Vue' },
      { value: 'nuxt', label: 'Nuxt' },
    ]"
    searchable
    clearable
    placeholder="Choose a framework"
  />
</template>
```

### Svelte / SvelteKit

```svelte
<script lang="ts">
  import { Select } from '@smilodon/svelte'
  let value: string | number = ''
  const items = [
    { value: 'svelte', label: 'Svelte' },
    { value: 'kit', label: 'SvelteKit' },
  ]
</script>

<Select
  {items}
  bind:value
  searchable
  clearable
  placeholder="Choose a framework"
/>
```

### SolidJS

```tsx
import { createSignal } from "solid-js";
import { Select } from "@smilodon/solid";

export default function Example() {
  const [value, setValue] = createSignal<string | number>("");

  return (
    <Select
      items={[
        { value: "solid", label: "SolidJS" },
        { value: "qwik", label: "Qwik" },
      ]}
      value={value()}
      onChange={(next) => setValue(next as string)}
      searchable
    />
  );
}
```

### React Native

```tsx
import { useState } from "react";
import { View } from "react-native";
import { Select } from "@smilodon/react-native";

export default function ExampleScreen() {
  const [value, setValue] = useState<string | number>("");

  return (
    <View style={{ padding: 16 }}>
      <Select
        items={[
          { value: "ios", label: "iOS" },
          { value: "android", label: "Android" },
        ]}
        value={value}
        onChange={(next) => setValue(next as string)}
        searchable
        clearable
      />
    </View>
  );
}
```

For deeper framework guidance, use the package-level guides:

- [packages/react/README.md](./packages/react/README.md)
- [packages/vue/README.md](./packages/vue/README.md)
- [packages/svelte/README.md](./packages/svelte/README.md)
- [packages/solid/README.md](./packages/solid/README.md)
- [packages/react-native/README.md](./packages/react-native/README.md)
- [packages/core/README.md](./packages/core/README.md)

### Clearable behavior (`1.9.2`)

Set `clearable` on an adapter, or `clearControl.enabled` on the core element, to add the clear action. By default, the clear button and its action-area spacing are present only when there is something the configured action can clear:

- a selected value when `clearSelectionOnClear` is enabled;
- typed search text when `clearSearchOnClear` is enabled;
- either state in single- and multi-select mode, including RTL layouts.

After the value and search text are empty, the button is hidden and the input, separator, and arrow return to their normal layout. This avoids an empty gap in an untouched clearable field. Use `config={{ clearControl: { hideWhenEmpty: false } }}` (framework syntax varies) only when a permanently visible, disabled-when-empty action is intentional.

```tsx
<Select
  items={items}
  value={value}
  onChange={setValue}
  searchable
  clearable
  clearSelectionOnClear
  clearSearchOnClear
  clearAriaLabel="Clear selection and search"
  onClear={({ clearedSelection, clearedSearch }) => {
    console.log({ clearedSelection, clearedSearch })
  }}
/>
```

The clear control can be themed with `::part(clear-button)`, `::part(clear-icon)`, and the `--select-clear-*` tokens. Do not add permanent input padding for the button; the core runtime manages that space according to visibility.

---

## Framework Integration Guide

### Vue 3 + Nuxt Setup

Smilodon uses custom elements (`enhanced-select`, `select-option`) that require proper configuration in Vue/Nuxt environments.

#### Required Configuration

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

#### Common Issues & Solutions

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

#### Vite Optimization Recommendations

For best development experience, consider excluding Smilodon from pre-bundling:

```ts
// vite.config.ts
export default defineConfig({
  optimizeDeps: {
    exclude: ["@smilodon/core", "@smilodon/vue"],
  },
});
```

### React + Next.js Setup

React integration is simpler as it doesn't require custom element compiler configuration.

**Use client components:**

```tsx
"use client";

import { Select } from "@smilodon/react";
```

**For App Router SSR:**

```tsx
import dynamic from "next/dynamic";

const Select = dynamic(() => import("@smilodon/react").then((m) => m.Select), {
  ssr: false,
});
```

### Svelte + SvelteKit Setup

**Configure custom element handling:**

```js
// svelte.config.js
export default {
  compilerOptions: {
    customElement: true,
  },
  kit: {
    // ... your kit config
  },
};
```

**Use in components:**

```svelte
<script>
  import { Select } from '@smilodon/svelte'
  import { onMount } from 'svelte'

  let value = ''

  onMount(async () => {
    // Ensure registration in browser context
    await import('@smilodon/core')
  })
</script>

<Select bind:value items={items} />
```

---

## Recent changes and package availability

- **Active class reconciliation (#82, Core):** When using `classMap.active` and custom-rendered option roots, previously active options no longer retain the legacy `active` class or stale custom mappings. See [Core guide](packages/core/README.md#active-state-on-custom-option-roots).
- **Dropdown exit animation (Core 1.12.0):** Configure entry and exit independently with `--select-dropdown-animation` and `--select-dropdown-exit-animation`; the exit is noninteractive and does not delay close events or ARIA. See [Core guide](packages/core/README.md#dropdown-enter-and-exit-animations-core-1120) and [engineering notes](docs/architecture/DROPDOWN-EXIT-ANIMATION.md).
- **Horizontal chip auto-scroll (#100, Core 1.17.0):** Opt in with `multiSelectDisplay.scrollToLatestChip` in horizontal multi-select mode. See [Core multi-select display modes](packages/core/README.md#multi-select-display-modes).
- **Custom-arrow hover token (#104, Core 1.18.0):** Custom slotted arrows honor `--select-arrow-hover-bg`; transparency remains the fallback. See the [Core custom arrow guide](packages/core/README.md#custom-arrow-slot).
- **React acknowledged-data synchronization (#107, React 1.12.1):** Equivalent fresh data/config objects no longer reset Core-accepted pages. See the [React guide](packages/react/README.md#acknowledged-data-synchronization-on-react-rerenders--issue-107) and [release record](docs/releases/REACT-1.12.1-RELEASE.md).

**Publication records:** See [Core 1.12.0](docs/releases/CORE-1.12.0-RELEASE.md), [web 1.17.0](docs/releases/WEB-1.17.0-RELEASE.md), and the [React 1.12.1 release record](docs/releases/REACT-1.12.1-RELEASE.md) for package integrity and qualification details. React Native is excluded from these web package releases.

## Styling and customization

Smilodon uses a shared styling surface so every adapter can be themed in the same way.

### Primary styling hooks

- CSS custom properties such as `--select-input-*`, `--select-dropdown-*`, `--select-option-*`, and `--select-badge-*`
- shadow parts such as `::part(button)`, `::part(listbox)`, `::part(option)`, `::part(chip)`, and `::part(clear-button)`
- custom renderers for rich option content
- class-based state mapping where adapters expose it

Recent styling additions are now documented across the shared docs set, including:

- alignment controls for the closed selected value and the open dropdown option list
- dropdown placement modes: `bottom`, `top`, and `auto`
- direction support with `ltr` / `rtl` at both global and per-instance levels
- multi-select chip sizing, spacing, hover, and active states
- multi-select display modes for wrapped, vertical-scroll, and true horizontal drag-scroll chip rows
- chip remove button sizing and custom SVG/text icons via `selection.removeButtonIcon`
- group-header spacing, alignment, color, border, radius, and shadow hooks
- additive later-group separator tokens so every group title keeps the same padding while `--select-group-header-separator-*` adds spacing and dividers between sections
- option border, radius, hover, active, selected, and disabled state hooks
- dedicated selected + active option tokens so keyboard focus on a selected option keeps the selected surface while still showing an active outline/shadow
- runtime `styles` config sections such as `badge`, `badgeRemove`, `badgeLabel`, `groupHeader`, and `activeOption`

### Setting direction

The shared default direction is `ltr`. Switch it globally or per instance with `direction`.

Global:

```ts
configureSelect({
  direction: "rtl",
});
```

Per instance:

```ts
select.updateConfig({
  direction: "rtl",
});
```

### Styling support summary

| Need                        | Smilodon support                                                                         |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| Design-system tokens        | Shared CSS variables                                                                     |
| Cross-framework theming     | Same token surface in every adapter                                                      |
| Tailwind / utility CSS      | `classMap`, host classes, CSS variables, `::part()`, custom renderers                    |
| Bootstrap / traditional CSS | Host selectors, CSS variables, `::part()`, framework layout classes                      |
| Material UI / CSS-in-JS     | Host `className` / `style`, theme-driven CSS variables, `GlobalStyles`, `sx`, `::part()` |
| Dark mode                   | Shared dark theme remapping                                                              |
| Reduced motion              | Dedicated motion tokens and media-query handling                                         |
| High contrast               | Dedicated accessibility tokens                                                           |
| Custom option UI            | DOM renderers and framework renderers                                                    |

### CSS framework compatibility

Smilodon is designed to work with browser styling systems rather than compete with them.

- Tailwind CSS can style host layout directly and option states through `classMap`.
- Bootstrap can provide page layout, spacing, forms alignment, and token-driven select theming.
- Material UI can theme the host wrapper through `sx`, `styled()`, or `GlobalStyles`, while Smilodon consumes the resulting CSS variables and `::part()` rules.
- Raw CSS always remains a first-class path through host selectors, CSS custom properties, and shadow parts.

For multi-select chip layouts, prefer `multiSelectDisplay.mode` over raw overflow overrides alone. `wrap` grows naturally, `vertical` adds a constrained chip area with vertical scrolling, and `horizontal` enables the single-row chip contract, drag-scroll handling, and end-of-row spacing for the arrow/clear controls.

In practice that means:

- `wrap` lets the control grow with its chips and does not add an internal chip scrollbar by default
- `vertical` keeps wrapping enabled but constrains the chip area to `maxHeight`, so the scrollbar stays inside the value area and stops before the arrow / clear-control region
- `horizontal` locks the chip row to a single line, keeps the trigger height stable, and lets chips scroll underneath the fixed action area

### Disabled / dimmed options

Items marked with `disabled: true` are dimmed and non-selectable by default.

- they do not select on click or keyboard activation
- they do not receive hover styling by default
- they are skipped by default keyboard navigation and range-selection flows

If you want a dimmed option to remain partially interactive, use `selection.disabledOptionBehavior`:

```ts
select.updateConfig({
  selection: {
    disabledOptionBehavior: {
      hoverable: true,
      focusable: true,
      selectable: false,
      closeOnClick: false,
    },
  },
});
```

Disabled options remain pointer-targetable so Core can identify the click without selecting them. `closeOnClick` defaults to `false`; set it to `true` to close the dropdown after a blocked disabled-option click. Selection remains unchanged either way.

Styling hooks for dimmed options remain:

- `styles.disabledOption`
- `classMap.disabled`
- `--select-option-disabled-*` CSS variables

### Selected indicator and pressed-state control

Smilodon now makes the selected option indicator and click-state styling easier to control without reaching for internal pseudo-element selectors.

- hide the selected side indicator with `selection.showSelectedIndicator = false`
- customize its placement and appearance with `styles.selectedIndicator` or `--select-option-selected-indicator-*`
- the default pressed transform and active outline are now disabled, so options no longer add the old click animation / border unless you opt back in

Example:

```ts
select.updateConfig({
  selection: {
    showSelectedIndicator: false,
  },
  styles: {
    selectedIndicator: {
      width: "4px",
      background: "#2563eb",
      right: "0",
      left: "auto",
    },
  },
});
```

If you want the older pressed feedback back, set these tokens explicitly:

- `--select-option-pressed-transform`
- `--select-option-selected-pressed-transform`
- `--select-option-active-outline`
- `--select-option-selected-active-outline`

### Chip remove icon control

Selected chips can use a custom remove icon through `selection.removeButtonIcon` in the shared runtime or `removeButtonIcon` in adapter props.

The icon can be plain text or inline SVG markup. To style the icon separately from the remove button shell, use:

- `::part(chip-remove-icon)`
- `styles.badgeRemoveIcon`
- `classNames.badgeRemoveIcon`
- `--select-badge-remove-icon-*` CSS variables

### CSS framework compatibility in `1.5.5`

The `1.5.5` release hardens the custom-renderer path used by Tailwind-style and framework-driven option UIs.

- mirrored document styles are now scoped to the options subtree instead of the entire shadow root, which reduces framework-preflight bleed into the Smilodon shell
- dark framework selectors such as `.dark`, `.dark-mode`, `[data-theme="dark"]`, and similar theme markers are mirrored into the scoped options subtree so dark variants update immediately
- escaped utility selectors such as Tailwind `dark\:*` classes are preserved correctly during selector scoping
- custom-rendered option roots continue to receive Smilodon state classes and data attributes, so hover, active, selected, and disabled visuals can be styled reliably at the rendered root element
- custom renderer accessibility is normalized so nested interactive descendants do not break option semantics or keyboard/screen-reader behavior

For exact recipes and browser-oriented examples, see [docs/CSS-FRAMEWORK-COMPATIBILITY.md](./docs/CSS-FRAMEWORK-COMPATIBILITY.md).

Dropdown placement can be configured globally or per instance through `dropdownPlacement.mode` with `bottom`, `top`, or `auto`.

Reference docs:

- [docs/STYLING.md](./docs/STYLING.md)
- [docs/STYLING-TOKENS.md](./docs/STYLING-TOKENS.md)
- [docs/STYLING-EXAMPLES.md](./docs/STYLING-EXAMPLES.md)
- [docs/API-REFERENCE.md](./docs/API-REFERENCE.md#shared-runtime-styling-and-selection-config)
- [docs/CSS-FRAMEWORK-COMPATIBILITY.md](./docs/CSS-FRAMEWORK-COMPATIBILITY.md)
- [docs/BUILD-TOOL-INTEGRATION.md](./docs/BUILD-TOOL-INTEGRATION.md)

---

## Diagnostics, limits, and runtime control

Smilodon includes runtime inspection APIs so host applications can reason about what the control supports and what limitations apply.

### Runtime APIs exposed by the shared runtime

- `getCapabilities()`
- `getKnownLimitations()`
- `getTrackingSnapshot()`
- `clearTracking(source?)`
- `setLimitationPolicies(policies)`

### Diagnostics support

- optional `diagnostic` event emission
- event tracking bucket
- styling tracking bucket
- limitation tracking bucket
- configurable max tracking entries

### Known limitation controls

The shared runtime tracks known limitation categories such as:

- variable item heights
- built-in fetch transport absence
- small-list virtualization overhead trade-offs
- runtime single/multi mode switching
- legacy browser support gaps
- WebKit-on-Arch Playwright constraints

See [docs/ADAPTER-CAPABILITY-MATRIX.md](./docs/ADAPTER-CAPABILITY-MATRIX.md) and [docs/KNOWN-LIMITATIONS.md](./docs/KNOWN-LIMITATIONS.md).

---

## Testing, security, and compliance

### Quality support

The repository includes:

- unit testing for the shared runtime
- contract testing across adapters
- Playwright end-to-end coverage
- performance profiling support

Useful commands:

```bash
npm run test:unit
npm run test:contracts
npm run test:e2e
npm run perf
```

Testing docs:

- [docs/TESTING-ARCHITECTURE.md](./docs/TESTING-ARCHITECTURE.md)
- [tests/README.md](./tests/README.md)

### Security and compliance support

- SBOM published in [sbom.json](./sbom.json)
- privacy documentation in [docs/compliance/PRIVACY-POLICY.md](./docs/compliance/PRIVACY-POLICY.md)
- threat model in [docs/compliance/THREAT-MODEL.md](./docs/compliance/THREAT-MODEL.md)
- historical SOC 2 control-mapping draft (not an attestation) in [docs/compliance/SOC2-COMPLIANCE.md](./docs/compliance/SOC2-COMPLIANCE.md)
- WCAG workstream in [docs/compliance/WCAG-COMPLIANCE.md](./docs/compliance/WCAG-COMPLIANCE.md)
- browser support policy in [docs/compliance/BROWSER-SUPPORT.md](./docs/compliance/BROWSER-SUPPORT.md)

---

## Repository layout and documentation map

### Repository structure

| Path                    | Purpose                                |
| ----------------------- | -------------------------------------- |
| `packages/core`         | Shared runtime and custom element      |
| `packages/react`        | React adapter                          |
| `packages/vue`          | Vue adapter                            |
| `packages/svelte`       | Svelte adapter                         |
| `packages/solid`        | SolidJS adapter                        |
| `packages/vanilla`      | Vanilla helper layer                   |
| `packages/react-native` | React Native adapter                   |
| `docs`                  | Deep-dive documentation                |
| `tests`                 | Contract and end-to-end test support   |
| `playground`            | Maintained interactive demo workspace  |
| `scripts`               | Performance and verification utilities |

### Recommended reading order

1. Start with this `README.md`
2. Review [ARCHITECTURE.md](./ARCHITECTURE.md)
3. Choose your adapter guide from `packages/*/README.md`
4. Review [docs/STYLING.md](./docs/STYLING.md) and [docs/STYLING-TOKENS.md](./docs/STYLING-TOKENS.md)
5. Review [docs/PERFORMANCE.md](./docs/PERFORMANCE.md) before high-scale rollout
6. Review [docs/KNOWN-LIMITATIONS.md](./docs/KNOWN-LIMITATIONS.md) and [docs/ADAPTER-CAPABILITY-MATRIX.md](./docs/ADAPTER-CAPABILITY-MATRIX.md)

### Deep-dive docs retained in the repository

- [docs/API-REFERENCE.md](./docs/API-REFERENCE.md)
- [docs/SELECT-COMPONENT.md](./docs/SELECT-COMPONENT.md)
- [docs/SELECT-IMPLEMENTATION.md](./docs/SELECT-IMPLEMENTATION.md)
- [docs/BUILD-TOOL-INTEGRATION.md](./docs/BUILD-TOOL-INTEGRATION.md)
- [docs/ALGORITHMS.md](./docs/ALGORITHMS.md)
- [docs/BENCHMARKS.md](./docs/BENCHMARKS.md)
- [docs/CUSTOM-OPTION-COMPONENTS.md](./docs/CUSTOM-OPTION-COMPONENTS.md)

---

## Playground, scripts, and support

### Playground

The `playground` workspace is still used and has been trimmed to the maintained entry points:

- `playground/index.html`
- `playground/react-demo.html`
- `playground/vue-demo.html`
- `playground/svelte-demo.html`
- `playground/vanilla-demo.html`
- `playground/sandbox.html`

Run it with:

```bash
npm run dev -w @smilodon/playground
```

### Scripts

The root `scripts` folder is retained for repository-level utilities that are still in use:

- `scripts/perf.js` for performance budgets and profiling
- `scripts/verify-playwright.mjs` for end-to-end preflight checks

### Project support channels

- Issues: <https://github.com/navidrezadoost/smilodon/issues>
- Security policy: [SECURITY.md](./SECURITY.md)
- Contribution guide: [CONTRIBUTING.md](./CONTRIBUTING.md)
- Maintainer contact: `navidrezadoost07@gmail.com`

---

<div align="center">
  Built for teams that need one select system across platforms • <a href="#table-of-contents">Back to top</a>
</div>
