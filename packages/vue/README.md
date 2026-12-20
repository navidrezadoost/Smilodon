<div align="center">
  <img src="https://raw.githubusercontent.com/navidrezadoost/smilodon/main/.github/logo.jpg" alt="Smilodon logo" width="180" />
  <h1>@smilodon/vue</h1>
  <p><strong>A Vue 3 wrapper around Core, with `v-model`, Vue events, slots, template refs and Vue VNode/DOM option renderers.</strong></p>
  <p><a href="https://www.npmjs.com/package/@smilodon/vue"><img alt="npm package" src="https://img.shields.io/npm/v/@smilodon/vue" /></a> <a href="https://github.com/navidrezadoost/smilodon"><img alt="GitHub repository" src="https://img.shields.io/github/stars/navidrezadoost/smilodon" /></a> <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-blue" /></p>
  <p><a href="https://navidrezadoost.github.io/Smilodon/">Live documentation</a> · <a href="https://github.com/navidrezadoost/smilodon/issues">Issues</a> · <a href="https://github.com/navidrezadoost/smilodon">Repository</a></p>
</div>

# @smilodon/vue — Consumer manual

**Source snapshot:** `1.13.1` (from the supplied `packages/vue/package.json`). This is a source-based manual, not a live npm registry report. The dynamic npm badge may show a different published version. Examples are either focused snippets, self-contained application examples, or explicitly labeled simulations. The new examples have been statically reviewed against source and declarations, not executed in each consumer runtime.

> **Important:** API existence, implementation, automated qualification, and manual accessibility certification are distinct. Read the capability and limitation sections before making production guarantees.

## Contents

- [Package contract and installation](#package-contract-and-installation)
- [Capability and ownership map](#capability-and-ownership-map)
- [Quick start](#quick-start)
- [Selection and interaction recipes](#selection-and-interaction-recipes)
- [Grouping and stable identity](#grouping-and-stable-identity)
- [Host-owned legacy search and pagination](#host-owned-legacy-search-and-pagination)
- [Vue application architecture](#vue-application-architecture)
- [Advanced data-protocol boundary](#advanced-data-protocol-boundary)
- [Additional framework-specific examples](#additional-framework-specific-examples)
- [Styling and design-system integration](#styling-and-design-system-integration)
- [Data Hub and sparse viewport integration](#data-hub-and-sparse-viewport-integration)
- [Property index](#property-index)
- [Public export and declaration reference](#public-export-and-declaration-reference)
- [Configuration reference](#configuration-reference)
- [Production checklist and troubleshooting](#production-checklist-and-troubleshooting)
- [Documentation and source references](#documentation-and-source-references)
- [License](#license)

## Package contract and installation


| Property | Supplied package metadata |
| --- | --- |
| Package | `@smilodon/vue` |
| Source version | `1.13.1` |
| License | `MIT` |
| Repository directory | `packages/vue` |
| Runtime entry | `./dist/index.js` |
| Type entry | `./dist/types/index.d.ts` |
| Engine node | `>=18` |
| Engine npm | `>=9` |


### Peer dependencies


| Peer | Declared range |
| --- | --- |
| `@smilodon/core` | `^1.23.0 || ^2.0.0` |
| `vue` | `^3.0.0` |


Install in an existing framework project whose framework peers already meet the ranges above. For an exact snapshot test, use artifacts built from the supplied source rather than assuming every manifest version is already on npm.


```sh
npm install @smilodon/core @smilodon/vue
```


**Export map from package metadata:**


```json
{
  ".": {
    "import": "./dist/index.js",
    "require": "./dist/index.cjs",
    "types": "./dist/types/index.d.ts"
  }
}
```


Keep package imports at documented export paths; do not import `dist` internals. Use `import type` for TypeScript-only contracts.

## Capability and ownership map


| Feature | Contract in this package |
| --- | --- |
| Single and multi selection | Core-backed; host controls values when bound |
| Groups, local search, clear, disabled option policy | Core-backed; use adapter’s actual configuration and event surface |
| Styles, tokens and selection presentation | Core styling; platform boundary applies |
| Legacy infinite scroll | Host notification; no automatic HTTP fetch |
| Acknowledged request protocol | Not a dedicated typed adapter contract; do not claim parity |
| Presentation refresh / dataset replacement | No dedicated published adapter handle |
| Sparse viewport | Separate opt-in Core subpath and application viewport host |
| Custom option rendering | VNode and DOM renderer |
| Custom loading and empty state | Vue slots |
| Accessibility | Scoped automated evidence only; manual conformance not certified |


### Ownership diagram


```mermaid
flowchart LR
  A[Host state and data] --> B[Public adapter or Core API]
  B --> C[Core selection and rendering]
  C --> D[Events / callbacks]
  D --> A
  A --> E[Transport and validation]
  E --> A
```


Avoid two writers for the same selected value or dataset. A host should update its controlled state through the correct event path; do not simultaneously mutate the underlying element and pass stale controlled props.

## Quick start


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


The examples below reuse the `items` array from this quick start unless a snippet defines its own records. Configuration snippets are alternatives, not instructions to combine every patch at once.

## Selection and interaction recipes


Each recipe states a business requirement, a focused configuration example and an acceptance check. The checks are recommended tests, not claims that a new runtime test was executed.

### Single choice with explicit deselection


A filter can be cleared by selecting its current option again.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "selection": {
    "mode": "single",
    "allowDeselect": true,
    "closeOnSelect": true
  },
  "clearControl": {
    "enabled": true
  }
}'
/>
```


**Acceptance check:** Choose Alpha, reopen, choose Alpha again; check the resulting selection rather than assuming a null payload.


### Multi-select with an upper bound


An assignment form permits at most two tags.


```vue
<Select
  :items="items"
  multiple
  placeholder="Choose records"
  :config='{
  "selection": {
    "mode": "multi",
    "maxSelections": 2,
    "showRemoveButton": true
  }
}'
/>
```


**Acceptance check:** Select three distinct values; the third must not exceed the limit. Remove one and select the third again.


### Wrap selected chips


A wide desktop form should grow vertically as chips are added.


```vue
<Select
  :items="items"
  multiple
  placeholder="Choose records"
  :config='{
  "selection": {
    "mode": "multi"
  },
  "multiSelectDisplay": {
    "mode": "wrap"
  }
}'
/>
```


**Acceptance check:** Resize the container; chips should wrap, and long labels must not break the surrounding form.


### Vertically scrolling chips


A fixed-height panel should not grow without limit.


```vue
<Select
  :items="items"
  multiple
  placeholder="Choose records"
  :config='{
  "selection": {
    "mode": "multi"
  },
  "multiSelectDisplay": {
    "mode": "vertical",
    "maxHeight": "88px",
    "overflowY": "auto"
  }
}'
/>
```


**Acceptance check:** Select enough options to overflow the chip region; confirm that keyboard focus remains visible.


### Horizontally scrolling chips


A toolbar needs a single row of selected items.


```vue
<Select
  :items="items"
  multiple
  placeholder="Choose records"
  :config='{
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
}'
/>
```


**Acceptance check:** Select several options, scroll to the end, remove a chip and verify the offset remains valid. Check reduced-motion.


### Selected-first ordering


A user editing a long list should find previously selected items near the top.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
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
}'
/>
```


**Acceptance check:** Open after selecting items; only presentation order changes. Group membership and original source order stay intact.


### Preserve the scroll position


A repeated editing workflow should keep the prior viewport instead of jumping to a selection.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "scrollToSelected": {
    "enabled": true,
    "onOpen": "preserve"
  }
}'
/>
```


**Acceptance check:** Scroll, close, reopen and inspect the resulting position; repeat after a dataset change.


### Reveal the first selected option


The selected row should be visible without unnecessary alignment.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "scrollToSelected": {
    "enabled": true,
    "multiSelectTarget": "first",
    "onOpen": "reveal",
    "block": "nearest"
  }
}'
/>
```


**Acceptance check:** Open with a selected row outside the view; verify the row becomes visible.


### Disabled means non-interactive


Inventory unavailable to the user should be visible but not selectable.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "selection": {
    "disabledOptionBehavior": {
      "selectable": false,
      "hoverable": false,
      "focusable": false,
      "closeOnClick": false
    }
  }
}'
/>
```


**Acceptance check:** Click the disabled Gamma option and use arrow navigation. No selection change should originate from it.


### Dimmed but deliberately selectable


An informationally dimmed item is not an authorization boundary.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "selection": {
    "disabledOptionBehavior": {
      "selectable": true,
      "hoverable": true,
      "focusable": true
    }
  }
}'
/>
```


**Acceptance check:** Test pointer and keyboard separately. Never use visual dimming as a security or permission mechanism.


### Clear search only


The chosen values must survive a query reset.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "searchable": true,
  "clearControl": {
    "enabled": true,
    "clearSelection": false,
    "clearSearch": true,
    "hideWhenEmpty": true,
    "ariaLabel": "Clear search",
    "icon": "×"
  }
}'
/>
```


**Acceptance check:** Select Alpha, type a query, clear it; selected identity remains.


### Clear selection and search


A form reset action should reset both visual states.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "searchable": true,
  "clearControl": {
    "enabled": true,
    "clearSelection": true,
    "clearSearch": true,
    "hideWhenEmpty": true,
    "ariaLabel": "Clear selection and search"
  }
}'
/>
```


**Acceptance check:** Fill both targets, use the button, confirm state is cleared and the clear affordance no longer occupies space.


### Right-to-left layout


A Persian or Arabic locale needs direction-aware alignment.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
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
}'
/>
```


**Acceptance check:** Inspect arrow and chip-remove order, caret placement, and selected indicator on both pointer and keyboard paths.


### Auto popup placement


A select near a viewport boundary should use available space.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "dropdownPlacement": {
    "mode": "auto"
  }
}'
/>
```


**Acceptance check:** Open near the top and near the bottom; test overflow and transformed ancestors separately.


### Expandable results panel


Let a user choose whether to see a taller dropdown.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "expandable": {
    "enabled": true,
    "collapsedHeight": "220px",
    "expandedHeight": "420px",
    "expandLabel": "Show more space",
    "collapseLabel": "Show less space"
  }
}'
/>
```


**Acceptance check:** Toggle the expand control, scroll, close and reopen. Check a narrow viewport.


### Local load-more increment


A large already-loaded array can be progressively presented.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "loadMore": {
    "enabled": true,
    "itemsPerLoad": 20,
    "threshold": 60,
    "showLoader": true,
    "label": "Show more entries"
  }
}'
/>
```


**Acceptance check:** Supply 60 rows, inspect initial and subsequent increments. Do not equate chunking with viewport virtualization.


### Legacy host pagination


A host fetches the next page when requested; it owns the full accumulated array.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "infiniteScroll": {
    "enabled": true,
    "pageSize": 20,
    "initialPage": 1,
    "cachePages": false
  }
}'
/>
```


**Acceptance check:** Trigger load-more twice while a request is pending; host deduplicates in-flight work and ignores stale pages.


### Busy indicator configuration


A slow host request needs clear visual feedback.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "busyBucket": {
    "enabled": true,
    "showSpinner": true,
    "showMessage": true,
    "message": "Retrieving records…",
    "minDisplayTime": 150,
    "contentMode": "append"
  }
}'
/>
```


**Acceptance check:** Trigger a real pending operation; the configuration alone is not a request. Verify the spinner clears after settlement.


### Hide the selected indicator


The design uses selected background instead of the indicator stripe.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "selection": {
    "showSelectedIndicator": false
  },
  "styles": {
    "selectedOption": {
      "backgroundColor": "#dbeafe",
      "color": "#172554"
    }
  }
}'
/>
```


**Acceptance check:** Choose an item and verify selection is still distinguishable without the stripe.


### Compact and dense style objects


A table filter needs smaller padding and explicit state colors.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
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
}'
/>
```


**Acceptance check:** Inspect normal, hovered, active, selected and disabled rows; verify focus remains visible.


### Diagnostic investigation


A developer wants bounded visibility into runtime behavior.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "tracking": {
    "enabled": true,
    "events": true,
    "styling": true,
    "limitations": true,
    "emitDiagnostics": true,
    "maxEntries": 50
  }
}'
/>
```


**Acceptance check:** Open, select, clear and close; inspect the diagnostic stream. Keep logs free of sensitive record labels.


### Mode migration policy


A page changes from a single filter to multi-select.


```vue
<Select
  :items="items"
  placeholder="Choose records"
  :config='{
  "limitations": {
    "autoMitigateRuntimeModeSwitch": true,
    "policies": {
      "runtimeModeSwitching": {
        "mode": "default"
      }
    }
  }
}'
/>
```


**Acceptance check:** Treat the switch as a reset boundary; clear or reinitialize host selection as well. Inspect runtime limitation state.


## Grouping and stable identity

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

```vue
<Select :grouped-items="groups" multiple searchable />
```

### Identity exercises

1. Select the Platform item; update its label to “Platform Engineering” without changing its value. Check the selection ID separately from its displayed label.
2. Replace the list with a reordered array. Selection should follow stable identity, not the original position.
3. Test two records that share a label but have distinct values. The IDs must not collide.
4. Test disabled option click and keyboard navigation. A disabled style is not access control.
5. Clear the query without clearing selection. Verify the app's value state remains authoritative.

`groupedItems` and `items` are alternative source modes; do not update both in different effects and expect Core to merge them. Use the actual adapter precedence, or pass only one.


## Host-owned legacy search and pagination

In the default legacy protocol the widget is not an HTTP client. The host owns transport, current query, cancellation, pagination, errors, and accumulation. The following simulation is local and deterministic, so you can test race conditions without a real endpoint. Adapt the transport to your API; never expose secrets in frontend code.

### Shared mock transport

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

### Wiring the simulation

To exercise the deterministic failure branch, search for `simulate-error`. To recover, search for a different term; the fixture resets its generation and page cursor.

The mock's `next()` owns its page counter. A widget page event is a demand signal; do not increment the same counter twice. The fixture uses an explicit “More” button as a recovery path if the component's legacy infinite-scroll heuristics do not emit on a short page. Local filtering can still affect visible results; do not promise authoritative remote-only search on the legacy API.

```vue
<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { Select } from '@smilodon/vue';
import { createCatalogSource, type CatalogItem } from './catalog-source';
const items = ref<CatalogItem[]>([]);
const error = ref('');
const source = createCatalogSource(rows => { items.value = rows; }, message => { error.value = message; });
onMounted(() => source.search(''));
onBeforeUnmount(() => source.dispose());
</script>
<template>
  <Select :items="items" searchable infinite-scroll :page-size="20"
    @search="source.search" @loadMore="source.next" />
  <button @click="source.next()">More / retry</button>
  <p role="status">{{ error }}</p>
</template>
```

### Race and failure simulation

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


## Vue application architecture

### Composition API and template refs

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

### Custom loading and empty state slots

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


## Advanced data-protocol boundary


The shared Core supports acknowledged data loading, but this adapter does not publish the same request/completion facade as Core or React. Use the legacy host-owned wiring above. Do not claim passing `dataLoading` inside generic config is a supported full adapter integration; use a deliberately owned browser Core element if you need that contract.

## Additional framework-specific examples


The following package-authored excerpts are retained for consumer implementation details. Historical issue/version mentions describe introduction history, not the installed or currently published version. The declared props and current capability notes in this manual take precedence. Primitive arrays may be normalized at runtime, but typed wrappers declare record arrays; map primitive values to `{ value, label }` for strict TypeScript.

### Nuxt Integration

Nuxt works well with `@smilodon/vue`, but the underlying `enhanced-select` custom element must be treated as a custom element by the Vue compiler.

The compiler setting below prevents Vue from treating the core host tag as an unresolved Vue component; it does not itself register the custom element or certify SSR/hydration behavior. The Vue adapter waits for the core element upgrade from its browser mount lifecycle. Keep imperative DOM work client-only, verify the integration in the Nuxt version/build mode you ship, and use `<ClientOnly>` when your application needs to avoid rendering this interactive control during SSR.

#### `nuxt.config.ts`

```ts
export default defineNuxtConfig({
  vue: {
    compilerOptions: {
      isCustomElement: (tag) => tag === 'enhanced-select',
    },
  },
})
```

#### Client usage in Nuxt

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { Select } from '@smilodon/vue'

const value = ref<string | number>('')
const items = [
  { value: 'nuxt', label: 'Nuxt' },
  { value: 'vite', label: 'Vite' },
  { value: 'astro', label: 'Astro' },
]
</script>

<template>
  <Select
    v-model="value"
    :items="items"
    searchable
    clearable
    placeholder="Choose a stack"
  />
</template>
```

#### Nuxt notes

- Keep browser-only imperative access inside `onMounted()`.
- Pass plain objects/arrays through props when data originates from server routes.
- If you style globally, target `::part()` hooks or CSS variables rather than internal markup.

### Direction and option-state controls

The Vue adapter now exposes the same option-surface controls as the React adapter:

```vue
<Select
  v-model="value"
  :items="items"
  direction="rtl"
  remove-button-icon="−"
  :disabled-option-behavior="{ hoverable: true, focusable: true, selectable: false, closeOnClick: false }"
  :show-selected-indicator="false"
/>
```

- `direction` switches the instance between `ltr` and `rtl`
- `removeButtonIcon` replaces the chip remove icon with text or inline SVG markup
- `disabledOptionBehavior` controls whether dimmed options can still be hovered, focused, or selected
- `disabledOptionBehavior.closeOnClick` defaults to `false`; set it to `true` to close after a disabled click that remains blocked from selection
- `showSelectedIndicator` hides or shows the selected side indicator without custom pseudo-element overrides

### Examples

#### Basic Single Select

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { Select } from '@smilodon/vue';
import type { SelectItem } from '@smilodon/core';

const selectedValue = ref<string | number>('');

const items: SelectItem[] = [
  { value: '1', label: 'Option 1' },
  { value: '2', label: 'Option 2' },
  { value: '3', label: 'Option 3' },
];
</script>

<template>
  <Select
    :items="items"
    v-model="selectedValue"
    placeholder="Choose an option"
  />
  
  <div v-if="selectedValue">
    Selected: {{ selectedValue }}
  </div>
</template>
```

#### String Array Input (Auto-converted)

The Select component accepts string arrays and automatically converts them to the SelectItem format:

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { Select } from '@smilodon/vue';

const selectedFruits = ref<Array<string | number>>([]);

const fruits = ['Apple', 'Banana', 'Cherry', 'Date', 'Elderberry', 'Fig', 'Grape', 'Honeydew'];
</script>

<template>
  <Select
    :items="fruits"
    v-model="selectedFruits"
    placeholder="Select fruits..."
    searchable
    multiple
  />
  
  <div v-if="selectedFruits.length">
    Selected: {{ selectedFruits.join(', ') }}
  </div>
</template>
```

**Note:** String arrays are automatically converted to `SelectItem` objects where both `value` and `label` equal the string:
- `"Apple"` becomes `{ value: "Apple", label: "Apple" }`

#### Number Array Input (Auto-converted)

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { Select } from '@smilodon/vue';

const selectedNumber = ref<string | number>(0);

const fibonacciNumbers = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55];
</script>

<template>
  <Select
    :items="fibonacciNumbers"
    v-model="selectedNumber"
    placeholder="Select a Fibonacci number"
  />
  
  <div v-if="selectedNumber">
    Selected: {{ selectedNumber }}
  </div>
</template>
```

**Note:** Number arrays are automatically converted to `SelectItem` objects:
- `42` becomes `{ value: 42, label: "42" }`

### Custom busy bucket slots (Vue 1.11.0; requires Core 1.13.0)

Introduced in `@smilodon/vue@1.11.0`, the Vue adapter forwards named slots into Core's light-DOM slots. It requires `@smilodon/core@^1.13.0`.

```vue
<Select :items="items" :config="{ busyBucket: {
  enabled: true, showSpinner: false, showMessage: true,
  minDisplayTime: 200, contentMode: 'append'
} }">
  <template #loadingIcon><span aria-hidden="true">⏳</span></template>
  <template #loadingContent><strong>Loading more products…</strong></template>
</Select>
```

Use `contentMode: 'replace'` when accessible custom content should replace the built-in message and icon. Core retains its “Loading…” fallback when replacement content is hidden or lacks an accessible name. Core controls spinner/message visibility and minimum visual duration; the host owns request transport and item updates.

### Latest-chip auto-scroll (Vue 1.11.0; Issue #100)

For horizontal multi-selects, set `scrollToLatestChip` in `multiSelectDisplay` to reveal each newly selected chip. The setting is opt-in and respects reduced-motion preferences. It is available with Core `1.17.0`; see the [web release record](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/WEB-1.17.0-RELEASE.md).

```vue
<Select
  :items="items"
  multiple
  :multiSelectDisplay="{
    mode: 'horizontal',
    overflowX: 'auto',
    scrollToLatestChip: true,
    scrollToLatestChipBehavior: 'smooth'
  }"
/>
```

### Custom empty-state slot (Vue 1.11.0; Issue #93)

Use the `emptyState` slot to customize terminal no-options/no-results presentation. Its slot props are Core's readonly `query` and `reason` context. `emptyStateChange` emits the current context and then `null` when the terminal state clears; the component's exposed `getEmptyStateContext()` method reads the current snapshot.

```vue
<Select :items="items" searchable @empty-state-change="context => console.log(context)">
  <template #emptyState="{ query, reason }">
    <div role="status">
      <EmptyResultsIcon aria-hidden="true" />
      <span>{{ reason === 'no-options' ? 'No options yet' : `No results for “${query}”` }}</span>
    </div>
  </template>
</Select>
```

Without this slot, Core's built-in fallback message remains. This API customizes presentation only.

## Styling and design-system integration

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

### Styling layers

| Layer | Scope | Recommended use |
| --- | --- | --- |
| Outer layout | Application / native wrapper | Width, margin, grid, screen layout |
| CSS tokens | Core host | Palette, spacing, typography, states and motion |
| `config.styles` | Component instance | Part-specific runtime style objects |
| Exported Shadow parts | Browser stylesheet | Internal structural customization |
| Renderer/slot | Supported adapter surface | Custom option content or state content |

### Dark mode and design-system boundaries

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

### Mapping option states to classes

```vue
<Select :items="items" :class-map="{ selected: 'catalog-selected', active: 'catalog-active', disabled: 'catalog-disabled' }" />
```

`classMap` assigns additional class names to stateful internal nodes. It is not a CSS injection mechanism. A document-level `.catalog-selected` rule cannot penetrate a shadow root by itself; prefer the published tokens and parts for consumer styling. Inspect the state classes in browser DevTools. The mapping should never replace selection state or accessibility semantics.

### Design recipes

#### Neutral enterprise palette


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

#### Compact table filter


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

#### Large touch-friendly field


```css
.catalog enhanced-select {
  --select-input-min-height: 48px;
  --select-input-font-size: 16px;
  --select-badge-remove-size: 24px;
}
```

**Verification:** Test touch selection and chip removal without accidental dismissal.

#### Focus and high contrast


```css
.catalog enhanced-select {
  --select-border-focus: #1d4ed8;
  --select-shadow-focus: 0 0 0 3px rgba(29,78,216,.25);
  --select-option-active-bg: #dbeafe;
  --select-option-active-color: #172554;
}
```

**Verification:** Navigate with keyboard; inspect focus visibility, selected contrast and high-contrast OS mode.

#### Chip pill system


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

#### Rectangular tag system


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

#### Chip microinteractions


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

#### Dropdown elevation and bounds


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

#### Selected option emphasis


```css
.catalog enhanced-select {
  --select-option-selected-bg: #dbeafe;
  --select-option-selected-color: #172554;
  --select-option-hover-bg: #f1f5f9;
  --select-option-active-bg: #bfdbfe;
}
```

**Verification:** Compare selected-only, active-only and selected+active cases.

#### Group header hierarchy


```css
.catalog enhanced-select {
  --select-group-header-bg: #f1f5f9;
  --select-group-header-color: #334155;
  --select-group-header-font-size: 12px;
  --select-group-header-text-align: start;
}
```

**Verification:** Verify group headers are not selectable and retain grouping after selected-first ordering.

#### Centered input and rows


```css
.catalog enhanced-select {
  --select-input-text-align: center;
  --select-option-text-align: center;
  --select-group-header-text-align: center;
  --select-input-justify-content: center;
}
```

**Verification:** Check the closed selection, open options and wrapped chips.

#### Quiet animation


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

#### Clear control affordance


```css
.catalog enhanced-select {
  --select-clear-button-size: 28px;
  --select-clear-button-color: #334155;
  --select-clear-button-hover-color: #991b1b;
}
```

**Verification:** Test with only search, only selection, both and neither.

#### Muted empty state


```css
.catalog enhanced-select {
  --select-empty-color: #475569;
  --select-searching-color: #334155;
}
```

**Verification:** Verify that empty and pending are distinguishable; do not use color alone.

### Exported Shadow parts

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

### Framework CSS integration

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

### Complete documented token catalog

**330 distinct documented token names** matched the supplied Core implementation. Defaults shown are the documented stylesheet defaults/fallbacks, not necessarily computed styles after a theme or runtime patch. See [`docs/STYLING-TOKENS.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/STYLING-TOKENS.md) and [`packages/core/src/components/enhanced/default-styles.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/default-styles.ts).

#### Core theme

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

#### Selection badges / chips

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

#### Badge remove control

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

#### Input shell and text field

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

#### Arrow, separator, and clear control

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

#### Dropdown and scrolling surface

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

#### Group headers and options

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

#### Selected indicator stripe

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

#### Buttons and feedback states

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

#### Error, accessibility, and motion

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

### Token-family implementation examples

Use the following as focused overrides. The snippets are examples of values, not an instruction to copy every default into production. Avoid overriding unrelated properties when changing one theme concern.
#### Core theme — explicit override set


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

#### Selection badges / chips — explicit override set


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

#### Badge remove control — explicit override set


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

#### Input shell and text field — explicit override set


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

#### Arrow, separator, and clear control — explicit override set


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

#### Dropdown and scrolling surface — explicit override set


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

#### Group headers and options — explicit override set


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

#### Selected indicator stripe — explicit override set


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

#### Buttons and feedback states — explicit override set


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

#### Error, accessibility, and motion — explicit override set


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


## Data Hub and sparse viewport integration

The optional `@smilodon/data-hub` (1.0.0 in the supplied archive) is an IndexedDB-backed data layer with a locked-by-default gate. It is not required by Select and does not change Core's default rendering behavior.

| Mode | Ownership | Contract |
| --- | --- | --- |
| A — standalone | Application reads gated revisions/pages, owns accumulated arrays | `items` / `setItems` |
| B — paged adapter | Data Hub React or Vanilla binding owns legacy paging | `useDataHubSelect` / `attachDataHubSelect` |
| C — sparse | Application builds a viewport host and injects a provider | `DataHubSparseProvider`, `SparseViewportController` |

Only React and Vanilla have dedicated GA Data Hub adapters in the supplied packages. Do not invent a Vue/Solid/Svelte/Angular/React Native binding. Core 1.25.0 release evidence establishes the additive sparse entry; the supplied Core manifest is 1.25.4. Older documentation saying the sparse entry is unpublished predates that release. A separate `@smilodon/core/data-provider` types-only contract exists; do not confuse its `ViewportDataSource` with the richer `@smilodon/core/sparse` contract.

**Security lifecycle:** a gate revocation must fail closed, not become an empty successful list. On scope change discard old application rows, requests, selection as appropriate, provider snapshots and caches before displaying a new tenant. Re-arm a revoked gate only under the documented epoch policy. This is data-layer access control, not a substitute for server authorization.

### Standalone reads (Mode A)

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

### Separate sparse viewport host (Mode C)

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


## Property index

The table is a navigation aid; the exact public declarations below are authoritative for type checking. Multiline object members are listed in the full type block. A declared property is not automatic evidence of a complete runtime feature.

| Property | Type / declaration prefix | Integration note |
| --- | --- | --- |
| `items` | `SelectItem[]` | Flat list of records; immutable replacement. Not an append operation. |
| `groupedItems` | `GroupedItem[]` | Alternative grouped source. Use one source mode at a time. |
| `groupHeaderRenderer` | `(group: GroupedItem, index: number) => ReturnType<typeof h>` | Group heading renderer, not selectable option. |
| `modelValue` | `string &#124; number &#124; (string &#124; number)[]` | Vue controlled value (`v-model`). |
| `defaultValue` | `string &#124; number &#124; (string &#124; number)[]` | Initial value for uncontrolled use; not a reactive reset command. |
| `multiple` | `boolean` | Choose scalar versus multiple values; changing mode is a reset boundary. |
| `searchable` | `boolean` | Enable the search input. Does not itself fetch. |
| `placeholder` | `string` | Empty display hint; not a substitute for an accessible label. |
| `disabled` | `boolean` | Disable whole widget, not just individual options. |
| `required` | `boolean` | Widget required state. Host form validation still owns submission. |
| `error` | `boolean` | Validation state or message depending on adapter; inspect declared type. |
| `infiniteScroll` | `boolean` | Enable legacy load-more notifications. Host owns fetching. |
| `pageSize` | `number` | Page size hint; keep consistent with transport. |
| `virtualized` | `boolean` | Legacy incremental rendering; not true viewport virtualization. |
| `maxSelections` | `number` | Multi-select limit; Core zero means unlimited. |
| `selectionConfig` | `Partial<SelectionConfig>` | Partial selection configuration. |
| `multiSelectDisplay` | `Partial<MultiSelectDisplayConfig>` | Chip layout and overflow configuration. |
| `scrollToSelected` | `Partial<ScrollToSelectedConfig>` | Opening scroll target and behavior. |
| `styles` | `StyleConfig` | Per-part style map. |
| `config` | `SelectInstanceConfig` | Per-instance Core configuration; adapter boundary still applies. |
| `removeButtonIcon` | `string` | Chip remove icon; markup/node support differs by adapter. |
| `disabledOptionBehavior` | `{` | Selection/hover/focus/click policy for dimmed options. |
| `showSelectedIndicator` | `boolean` | Toggle selected indicator stripe. |
| `direction` | `'ltr' &#124; 'rtl'` | Explicit LTR/RTL direction. |
| `placement` | `'bottom' &#124; 'top' &#124; 'auto'` | Popup placement preference; allowed values differ by package. |
| `className` | `string` | Host/wrapper class. |
| `style` | `Record<string, string>` | Host inline style; shape differs by adapter. |
| `classMap` | `ClassMap` | Map option states to classes. |
| `expandable` | `boolean` | Allow expandable dropdown presentation. |
| `clearable` | `boolean` | Enable clear-control convenience prop. |
| `clearSelectionOnClear` | `boolean` | Whether clear removes chosen values. |
| `clearSearchOnClear` | `boolean` | Whether clear resets query. |
| `clearAriaLabel` | `string` | Accessible label for clear button. |
| `clearIcon` | `string` | Clear text/icon content. |
| `optionRenderer` | `(item: SelectItem, index: number, helpers: RendererHelpers) => HTMLElement` | DOM renderer returning HTMLElement; unavailable in native path. |
| `customRenderer` | `(item: SelectItem, index: number) => ReturnType<typeof h>` | Framework renderer bridge for options. |
| `trackingEnabled` | `boolean` | Enable bounded tracking. |
| `trackEvents` | `boolean` | Capture event diagnostics. |
| `trackStyling` | `boolean` | Capture style changes. |
| `trackLimitations` | `boolean` | Capture limitation records. |
| `emitDiagnostics` | `boolean` | Emit diagnostic notifications when tracking enabled. |
| `trackingMaxEntries` | `number` | Bound retained entries. |
| `limitationPolicies` | `LimitationPolicyMap` | Policy map for reported limitations. |
| `autoMitigateRuntimeModeSwitch` | `boolean` | Reset incompatible selection when mode changes. |


## Public export and declaration reference


Reference-only excerpts from the supplied package artifact. Use the package import in application source; do not copy declaration internals into your project. Exported types may describe a wider surface than the runtime paths qualified in the supplied test evidence.

### `dist/types/index.d.ts`


```ts
/**
 * @smilodon/vue
 *
 * Vue 3 adapter for Smilodon Select Component
 *
 * Select component for Vue 3 applications; accessibility certification is pending.
 *
 * @example
 * ```vue
 * <script setup>
 * import { ref } from 'vue';
 * import { Select } from '@smilodon/vue';
 *
 * const selectedValue = ref('');
 * const items = [
 *   { value: '1', label: 'Option 1' },
 *   { value: '2', label: 'Option 2' },
 * ];
 * </script>
 *
 * <template>
 *   <Select
 *     :items="items"
 *     v-model="selectedValue"
 *     searchable
 *     placeholder="Select an option..."
 *   />
 * </template>
 * ```
 *
 * @packageDocumentation
 */
import Select from './Select.js';
export type { SelectEmits, SelectItem, SelectProps, } from './Select.js';
export type { SelectEventDetail, OpenEventDetail, CloseEventDetail, SearchEventDetail, ChangeEventDetail, LoadMoreEventDetail, ErrorEventDetail, GroupedItem, DiagnosticEventDetail, LimitationPolicyMap, TrackingSnapshot, SelectCapabilitiesReport, LimitationState, GlobalSelectConfig, SelectInstanceConfig, SelectedOptionsConfig, SelectionConfig, MultiSelectDisplayConfig, ScrollToSelectedConfig, StyleConfig, EmptyStateContext, EmptyStateReason, EmptyStateChangeDetail, ClearControlConfig, ExpandableConfig, InfiniteScrollConfig, LoadMoreConfig, BusyBucketConfig, ServerSideConfig, TrackingConfig, LimitationsConfig, } from '@smilodon/core';
export { configureSelect, resetSelectConfig, selectConfig } from '@smilodon/core';
export { Select };
export default Select;
```


### `dist/types/Select.d.ts`


```ts
type __VLS_Slots = {
    loadingIcon?: () => unknown;
    loadingContent?: () => unknown;
    emptyState?: (props: EmptyStateContext) => unknown;
};
import { h } from 'vue';
import type { GroupedItem, ClassMap, RendererHelpers, DiagnosticEventDetail, LimitationPolicyMap, SelectInstanceConfig, SelectionConfig, MultiSelectDisplayConfig, ScrollToSelectedConfig, StyleConfig, EmptyStateContext } from '@smilodon/core';
export interface SelectItem {
    value: string | number;
    label: string;
    disabled?: boolean;
    group?: string;
    [key: string]: any;
}
export interface SelectProps {
    /** Array of items to display in the select */
    items?: SelectItem[];
    /** Grouped items (alternative to items) */
    groupedItems?: GroupedItem[];
    /** Custom renderer for group headers when groupedItems are used */
    groupHeaderRenderer?: (group: GroupedItem, index: number) => ReturnType<typeof h>;
    /** Selected value(s) - for v-model binding */
    modelValue?: string | number | (string | number)[];
    /** Default value for uncontrolled mode */
    defaultValue?: string | number | (string | number)[];
    /** Enable multi-select mode */
    multiple?: boolean;
    /** Enable search functionality */
    searchable?: boolean;
    /** Placeholder text */
    placeholder?: string;
    /** Disable the select */
    disabled?: boolean;
    /** Mark as required */
    required?: boolean;
    /** Show error state */
    error?: boolean;
    /** Enable infinite scroll */
    infiniteScroll?: boolean;
    /** Number of items per page (for infinite scroll) */
    pageSize?: number;
    /** Enable legacy chunked rendering for large flat lists; this does not window to the viewport. */
    virtualized?: boolean;
    /** Maximum number of selections (for multi-select) */
    maxSelections?: number;
    /** Partial core selection config for advanced selection behavior */
    selectionConfig?: Partial<SelectionConfig>;
    /** Multi-select chip display behavior */
    multiSelectDisplay?: Partial<MultiSelectDisplayConfig>;
    /** Scroll-to-selected behavior */
    scrollToSelected?: Partial<ScrollToSelectedConfig>;
    /** Core style configuration for internal parts */
    styles?: StyleConfig;
    /** Full core config passthrough for advanced runtime features */
    config?: SelectInstanceConfig;
    /** Custom icon/markup for selected chip remove buttons */
    removeButtonIcon?: string;
    /** Behavior overrides for visually disabled options */
    disabledOptionBehavior?: {
        selectable?: boolean;
        hoverable?: boolean;
        focusable?: boolean;
        closeOnClick?: boolean;
    };
    /** Show the selected-state side indicator */
    showSelectedIndicator?: boolean;
    /** Text and layout direction */
    direction?: 'ltr' | 'rtl';
    /** Dropdown placement */
    placement?: 'bottom' | 'top' | 'auto';
    /** Custom CSS class */
    className?: string;
    /** Custom inline styles */
    style?: Record<string, string>;
    /** State-class mapping for utility CSS frameworks */
    classMap?: ClassMap;
    /** Enable expandable dropdown */
    expandable?: boolean;
    /** Enable clear control button */
    clearable?: boolean;
    /** Clear selected values when clear control is clicked */
    clearSelectionOnClear?: boolean;
    /** Clear search query when clear control is clicked */
    clearSearchOnClear?: boolean;
    /** ARIA label for clear control */
    clearAriaLabel?: string;
    /** Icon text for clear control */
    clearIcon?: string;
    /** Custom option renderer returning an HTMLElement */
    optionRenderer?: (item: SelectItem, index: number, helpers: RendererHelpers) => HTMLElement;
    /** Custom Vue renderer returning a VNode */
    customRenderer?: (item: SelectItem, index: number) => ReturnType<typeof h>;
    /** Enable runtime tracking */
    trackingEnabled?: boolean;
    /** Track emitted events */
    trackEvents?: boolean;
    /** Track styling changes */
    trackStyling?: boolean;
    /** Track limitations and policy updates */
    trackLimitations?: boolean;
    /** Emit diagnostic events */
    emitDiagnostics?: boolean;
    /** Max entries retained per tracking channel */
    trackingMaxEntries?: number;
    /** Limitation control policies */
    limitationPolicies?: LimitationPolicyMap;
    /** Automatically mitigate mode switching limitation */
    autoMitigateRuntimeModeSwitch?: boolean;
}
export interface SelectEmits {
    /** Emitted when selection changes - for v-model */
    (e: 'update:modelValue', value: string | number | (string | number)[]): void;
    /** Emitted when selection changes with full details */
    (e: 'change', value: string | number | (string | number)[], selectedItems: SelectItem[]): void;
    /** Emitted when an item is selected */
    (e: 'select', item: SelectItem, index: number): void;
    /** Emitted when dropdown opens */
    (e: 'open'): void;
    /** Emitted when dropdown closes */
    (e: 'close'): void;
    /** Emitted when search query changes */
    (e: 'search', query: string): void;
    /** Emitted when more items are requested (infinite scroll) */
    (e: 'loadMore', page: number): void;
    /** Emitted when user creates a new item (if enabled) */
    (e: 'create', value: string): void;
    /** Emitted when clear control is used */
    (e: 'clear', detail: {
        clearedSelection: boolean;
        clearedSearch: boolean;
    }): void;
    /** Emitted when runtime diagnostics are enabled */
    (e: 'diagnostic', detail: DiagnosticEventDetail): void;
    /** Emitted when Core enters, updates, or clears its terminal empty state. */
    (e: 'emptyStateChange', context: EmptyStateContext | null): void;
}
declare const __VLS_component: import("vue").DefineComponent<SelectProps, {
    /** Open the dropdown */
    open: () => void;
    /** Close the dropdown */
    close: () => void;
    /** Focus the select */
    focus: () => void;
    /** Set items programmatically */
    setItems: (items: SelectItem[]) => void;
    /** Set grouped items programmatically */
    setGroupedItems: (groups: GroupedItem[]) => void;
    /** Clear selection */
    clear: () => void;
    /** Get selected items */
    getSelectedItems: () => any;
    /** Get selected values */
    getSelectedValues: () => any;
    /** Get the current terminal empty-state context, if any. */
    getEmptyStateContext: () => EmptyStateContext | null;
    /** Clear current search query */
    clearSearch: () => void;
    /** Apply partial core config at runtime */
    updateConfig: (config: SelectInstanceConfig) => void;
    /** Set error state */
    setError: (message: string) => void;
    /** Clear error state */
    clearError: () => void;
    /** Toggle required state */
    setRequired: (required: boolean) => void;
    /** Validate the component */
    validate: () => any;
    /** Runtime capability report */
    getCapabilities: () => any;
    /** Known limitations report */
    getKnownLimitations: () => any;
    /** Tracking snapshot */
    getTrackingSnapshot: () => any;
    /** Clear tracking entries */
    clearTracking: (source?: "event" | "style" | "limitation" | "all") => void;
    /** Update limitation policies */
    setLimitationPolicies: (policies: LimitationPolicyMap) => void;
}, {}, {}, {}, import("vue").ComponentOptionsMixin, import("vue").ComponentOptionsMixin, {} & {
    loadMore: (page: number) => any;
    "update:modelValue": (value: string | number | (string | number)[]) => any;
    change: (value: string | number | (string | number)[], selectedItems: SelectItem[]) => any;
    select: (item: SelectItem, index: number) => any;
    open: () => any;
    close: () => any;
    search: (query: string) => any;
    create: (value: string) => any;
    clear: (detail: {
        clearedSelection: boolean;
        clearedSearch: boolean;
    }) => any;
    diagnostic: (detail: DiagnosticEventDetail) => any;
    emptyStateChange: (context: EmptyStateContext | null) => any;
}, string, import("vue").PublicProps, Readonly<SelectProps> & Readonly<{
    onLoadMore?: ((page: number) => any) | undefined;
    "onUpdate:modelValue"?: ((value: string | number | (string | number)[]) => any) | undefined;
    onChange?: ((value: string | number | (string | number)[], selectedItems: SelectItem[]) => any) | undefined;
    onSelect?: ((item: SelectItem, index: number) => any) | undefined;
    onOpen?: (() => any) | undefined;
    onClose?: (() => any) | undefined;
    onSearch?: ((query: string) => any) | undefined;
    onCreate?: ((value: string) => any) | undefined;
    onClear?: ((detail: {
        clearedSelection: boolean;
        clearedSearch: boolean;
    }) => any) | undefined;
    onDiagnostic?: ((detail: DiagnosticEventDetail) => any) | undefined;
    onEmptyStateChange?: ((context: EmptyStateContext | null) => any) | undefined;
}>, {
    disabled: boolean;
    infiniteScroll: boolean;
    searchable: boolean;
    items: SelectItem[];
    multiple: boolean;
    required: boolean;
    error: boolean;
    pageSize: number;
    virtualized: boolean;
    showSelectedIndicator: boolean;
    placement: "bottom" | "top" | "auto";
    clearable: boolean;
    clearSelectionOnClear: boolean;
    clearSearchOnClear: boolean;
    trackingEnabled: boolean;
    trackEvents: boolean;
    trackStyling: boolean;
    trackLimitations: boolean;
    emitDiagnostics: boolean;
    trackingMaxEntries: number;
    autoMitigateRuntimeModeSwitch: boolean;
}, {}, {}, {}, string, import("vue").ComponentProvideOptions, false, {}, any>;

export interface SelectExposed {
  open: () => void;
  close: () => void;
  focus: () => void;
  setItems: (items: SelectItem[]) => void;
  setGroupedItems: (groups: GroupedItem[]) => void;
  clear: () => void;
  getSelectedItems: () => SelectItem[];
  getSelectedValues: () => Array<string | number>;
  clearSearch: () => void;
  updateConfig: (config: SelectInstanceConfig) => void;
  setError: (message: string) => void;
  clearError: () => void;
  setRequired: (required: boolean) => void;
  validate: () => boolean;
  getCapabilities: () => import('@smilodon/core').SelectCapabilitiesReport;
  getKnownLimitations: () => import('@smilodon/core').LimitationState[];
  getTrackingSnapshot: () => import('@smilodon/core').TrackingSnapshot;
  clearTracking: (source?: 'event' | 'style' | 'limitation' | 'all') => void;
  setLimitationPolicies: (policies: LimitationPolicyMap) => void;
}

type SelectComponentEmits = {
  'update:modelValue': (value: string | number | (string | number)[]) => void;
  change: (value: string | number | (string | number)[], selectedItems: SelectItem[]) => void;
  select: (item: SelectItem, index: number) => void;
  open: () => void;
  close: () => void;
  search: (query: string) => void;
  loadMore: (page: number) => void;
  create: (value: string) => void;
  clear: (detail: { clearedSelection: boolean; clearedSearch: boolean }) => void;
  diagnostic: (detail: DiagnosticEventDetail) => void;
}

declare const _default: import('vue').DefineComponent<
  SelectProps,
  SelectExposed,
  {},
  {},
  {},
  {},
  {},
  SelectComponentEmits
>;
export default _default;
```


## Configuration reference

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

### Exact shared configuration declarations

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

### Core event, data and renderer shapes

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


## Production checklist and troubleshooting


- **Rendering:** `virtualize` / `virtualized` is legacy chunked rendering for large flat lists. It is not bounded viewport DOM. The separate `@smilodon/core/sparse` entry provides opt-in viewport primitives, not an adapter prop or a switch on `EnhancedSelect`.
- **Data ownership:** no general-purpose HTTP client is included in Select. Legacy callbacks are notifications; the host fetches, cancels and accumulates. `setItems` replaces, rather than appends.
- **Identity:** use stable, unique primitive identifiers. Keep localization and decoration in labels, not IDs. Do not mix number `1` and string `'1'` without an explicit identity strategy.
- **Security:** validate server permissions independently of disabled styling, filter labels, avoid inserting untrusted HTML, and review CSP on the actual deployment.
- **Accessibility:** keyboard and ARIA behavior have scoped automated evidence; manual assistive-technology and WCAG conformance are not certified. Test the actual adapter, environment, custom renderers and styling.
- **Runtime modes:** switching single/multi is a selection reset boundary, not a way to coerce a form model silently.
- **Browser support:** target evergreen browsers; do not infer minimum-version certification from peer metadata or the historical browser matrix.


### Diagnose before changing APIs


| Symptom | Likely boundary | What to check |
| --- | --- | --- |
| Widget is blank | Host/entry/lifecycle | Correct package export; DOM readiness; peer dependencies; native WebView availability. |
| Config change appears ignored | Adapter/state merge | Correct declared prop; use per-instance config; do not mutate a previous config object. |
| Input does not show expected selected text | Identity/data | Record ID type, missing record, selection authority, async fetch settlement. |
| Styling does not cross into options | Shadow boundary | Global host selectors, CSS tokens, exported parts, actual runtime style map. |
| Duplicate page records | Host-owned paging | One active request, stable IDs, accumulated array, no implicit append. |
| Earlier search reappears | Async generation | Cancel or ignore old requests; do not overwrite newer list. |
| Slow huge list | Rendering scope | Chunking mounts full DOM eventually. Page or use separate sparse host. |
| Screen reader announcement differs | Platform/AT | Test real device and assistive technology; preserve ARIA and focus. |
| Incorrect form value after clear | Controlled authority | Update parent/form model using the actual event contract. |
| Config works on web, not native | Serialized bridge | Verify native bundle, no function values, separate layout and token map. |


### Suggested consumer qualification


1. Pin dependency versions; build and install the real artifacts in a clean project.

2. Strict-typecheck the app (`skipLibCheck: false` if feasible) against the published declaration surface.

3. Test mount, value updates, open/close, search, group changes, clear and disposal.

4. Test keyboard navigation, disabled states, focus loss and required/error messages.

5. Simulate fast query changes, duplicate callbacks, cancelled requests, retry, and disconnected views.

6. Measure retained DOM nodes, heap and time-to-interactive for realistic datasets; report dataset shape and browser.

7. Test responsive widths, RTL, reduced motion, high contrast, touch and dark theme.

8. Perform actual assistive-technology testing and platform-specific qualification.

9. Review logs, CSP, HTML injection, server-side authorization and storage revocation.

10. Record exact package versions, test environment, and failure cases rather than claiming universal support.

### Repository scripts


| Script | Supplied command |
| --- | --- |
| `npm run build` | `vite build && vue-tsc --declaration --emitDeclarationOnly --outDir dist/types && node scripts/cleanup-types.js` |
| `npm run size` | `gzip -c dist/index.js &#124; wc -c` |
| `npm run prepublishOnly` | `npm run build` |


Run these only in the complete workspace/dependency environment expected by the package. The supplied archives are a source snapshot and selected generated artifacts, not a complete installed monorepo.

## Documentation and source references


The following links target the repository layout used by the package manifests. They reference `main` for navigation; a consumer requiring reproducibility should pin a verified commit/tag. Some older general documentation predates current adapter releases; resolve contradictions using the current source, build declarations, and scoped release evidence.


### Package sources


- [`packages/vue/package.json`](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/package.json)
- [Package source directory](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/src)
- [Package README](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/README.md)
- [`packages/vue/COMPLETE-GUIDE.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/COMPLETE-GUIDE.md)
- [`packages/vue/src/Select.vue`](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/src/Select.vue)
- [`packages/vue/src/Select.vue.d.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/src/Select.vue.d.ts)
- [`packages/vue/src/index.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/src/index.ts)
- [`packages/vue/src/types.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/vue/src/types.ts)


### Shared documentation and release evidence


- [`docs/GETTING-STARTED.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/GETTING-STARTED.md)
- [`docs/SELECT-COMPONENT.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/SELECT-COMPONENT.md)
- [`docs/STYLING.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/STYLING.md)
- [`docs/STYLING-TOKENS.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/STYLING-TOKENS.md)
- [`docs/STYLING-EXAMPLES.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/STYLING-EXAMPLES.md)
- [`docs/CSS-FRAMEWORK-COMPATIBILITY.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/CSS-FRAMEWORK-COMPATIBILITY.md)
- [`docs/FRAMEWORK-INTEGRATION.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/FRAMEWORK-INTEGRATION.md)
- [`docs/BUILD-TOOL-INTEGRATION.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/BUILD-TOOL-INTEGRATION.md)
- [`docs/ADAPTER-CAPABILITY-MATRIX.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/ADAPTER-CAPABILITY-MATRIX.md)
- [`docs/KNOWN-LIMITATIONS.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/KNOWN-LIMITATIONS.md)
- [`docs/PERFORMANCE-RUNBOOK.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/PERFORMANCE-RUNBOOK.md)
- [`docs/TESTING-ARCHITECTURE.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/TESTING-ARCHITECTURE.md)
- [`docs/architecture/FEATURE-CAPABILITY-MATRIX.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/FEATURE-CAPABILITY-MATRIX.md)
- [`docs/architecture/PUBLIC-API-COMPATIBILITY.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/PUBLIC-API-COMPATIBILITY.md)
- [`docs/architecture/PHASE-4-CERTIFICATION.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/PHASE-4-CERTIFICATION.md)
- [`docs/architecture/SELECTED-OPTIONS-PROJECTION.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/SELECTED-OPTIONS-PROJECTION.md)
- [`docs/architecture/DATA-HUB-CONSUMER-MODES.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/DATA-HUB-CONSUMER-MODES.md)
- [`docs/releases/CORE-1.25.0-GITHUB-RELEASE.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/CORE-1.25.0-GITHUB-RELEASE.md)
- [`docs/releases/CORE-1.25.1-CLOSURE-REPORT.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/CORE-1.25.1-CLOSURE-REPORT.md)
- [`docs/ACKNOWLEDGED-PAGINATION.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/ACKNOWLEDGED-PAGINATION.md)
- [`packages/data-hub/README.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub/README.md)
- [`packages/data-hub-react/README.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub-react/README.md)
- [`packages/data-hub-vanilla/README.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/data-hub-vanilla/README.md)

## License


MIT. See the [repository license](https://github.com/navidrezadoost/smilodon/blob/main/LICENSE). For bug reports include package versions, a minimal reproduction, browser/device, expected behavior, actual behavior, and whether the issue occurs with Core alone.
