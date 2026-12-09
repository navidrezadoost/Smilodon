<div align="center">
  <img src="https://raw.githubusercontent.com/navidrezadoost/smilodon/main/.github/logo.jpg" alt="Smilodon logo" width="180" />
  <h1>@smilodon/core</h1>
  <p><strong>The framework-independent browser runtime. `EnhancedSelect` is the rich, configurable dropdown; `NativeSelectElement` is a distinct lighter custom-element API, not an operating-system picker.</strong></p>
  <p><a href="https://www.npmjs.com/package/@smilodon/core"><img alt="npm package" src="https://img.shields.io/npm/v/@smilodon/core" /></a> <a href="https://github.com/navidrezadoost/smilodon"><img alt="GitHub repository" src="https://img.shields.io/github/stars/navidrezadoost/smilodon" /></a> <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-blue" /></p>
  <p><a href="https://navidrezadoost.github.io/Smilodon/">Live documentation</a> · <a href="https://github.com/navidrezadoost/smilodon/issues">Issues</a> · <a href="https://github.com/navidrezadoost/smilodon">Repository</a></p>
</div>

# @smilodon/core — Consumer manual

**Source snapshot:** `1.25.2` (from the supplied `packages/core/package.json`). This is a source-based manual, not a live npm registry report. The dynamic npm badge may show a different published version. Examples are either focused snippets, self-contained application examples, or explicitly labeled simulations. The new examples have been statically reviewed against source and declarations, not executed in each consumer runtime.

> **Important:** API existence, implementation, automated qualification, and manual accessibility certification are distinct. Read the capability and limitation sections before making production guarantees.

## Contents

- [Package contract and installation](#package-contract-and-installation)
- [Capability and ownership map](#capability-and-ownership-map)
- [Quick start](#quick-start)
- [Selection and interaction recipes](#selection-and-interaction-recipes)
- [Grouping and stable identity](#grouping-and-stable-identity)
- [Host-owned legacy search and pagination](#host-owned-legacy-search-and-pagination)
- [Browser entry points and element contracts](#browser-entry-points-and-element-contracts)
- [Acknowledged loading and presentation settlement](#acknowledged-loading-and-presentation-settlement)
- [Additional framework-specific examples](#additional-framework-specific-examples)
- [Styling and design-system integration](#styling-and-design-system-integration)
- [Data Hub and sparse viewport integration](#data-hub-and-sparse-viewport-integration)
- [Sparse viewport reference](#sparse-viewport-reference)
- [Public export and declaration reference](#public-export-and-declaration-reference)
- [Configuration reference](#configuration-reference)
- [Production checklist and troubleshooting](#production-checklist-and-troubleshooting)
- [Documentation and source references](#documentation-and-source-references)
- [License](#license)

## Package contract and installation


| Property | Supplied package metadata |
| --- | --- |
| Package | `@smilodon/core` |
| Source version | `1.25.2` |
| License | `MIT` |
| Repository directory | `packages/core` |
| Runtime entry | `./dist/index.js` |
| Type entry | `./dist/types/src/index.d.ts` |
| Engine node | `>=18` |
| Engine npm | `>=9` |


### Peer dependencies


| Peer | Declared range |
| --- | --- |
| None | No package peers declared |


Install in an existing framework project whose framework peers already meet the ranges above. For an exact snapshot test, use artifacts built from the supplied source rather than assuming every manifest version is already on npm.


```sh
npm install @smilodon/core
```


**Export map from package metadata:**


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


Keep package imports at documented export paths; do not import `dist` internals. Use `import type` for TypeScript-only contracts.

## Capability and ownership map


| Feature | Contract in this package |
| --- | --- |
| Single and multi selection | Core-backed; host controls values when bound |
| Groups, local search, clear, disabled option policy | Core-backed; use adapter’s actual configuration and event surface |
| Styles, tokens and selection presentation | Core styling; platform boundary applies |
| Legacy infinite scroll | Host notification; no automatic HTTP fetch |
| Acknowledged request protocol | Supported through Core/React typed facade |
| Presentation refresh / dataset replacement | Core/React typed local-page API |
| Sparse viewport | Separate opt-in Core subpath and application viewport host |
| Custom option rendering | DOM / public renderer contracts |
| Custom loading and empty state | Slots on Core host |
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


```html
<label for="catalog">Catalog</label>
<enhanced-select id="catalog" aria-label="Catalog"></enhanced-select>
<script type="module" src="/src/main.ts"></script>
```

```ts
import '@smilodon/core';
import type { EnhancedSelect } from '@smilodon/core';

const select = document.querySelector<EnhancedSelect>('#catalog');
if (!select) throw new Error('Missing catalog element');

const items = [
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
select.updateConfig({ searchable: true, placeholder: 'Choose a record' });
select.setItems(items);
select.addEventListener('change', event => {
  console.log((event as CustomEvent).detail);
});
await select.setSelectedValues(['a']);
```


The examples below reuse the `items` array from this quick start unless a snippet defines its own records. Configuration snippets are alternatives, not instructions to combine every patch at once.

## Selection and interaction recipes


Each recipe states a business requirement, a focused configuration example and an acceptance check. The checks are recommended tests, not claims that a new runtime test was executed.

### Single choice with explicit deselection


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


### Multi-select with an upper bound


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


### Wrap selected chips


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


### Vertically scrolling chips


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


### Horizontally scrolling chips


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


### Selected-first ordering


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


### Preserve the scroll position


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


### Reveal the first selected option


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


### Disabled means non-interactive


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


### Dimmed but deliberately selectable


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


### Clear search only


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


### Clear selection and search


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


### Right-to-left layout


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


### Auto popup placement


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


### Expandable results panel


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


### Local load-more increment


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


### Legacy host pagination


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


### Busy indicator configuration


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


### Hide the selected indicator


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


### Compact and dense style objects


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


### Diagnostic investigation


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


### Mode migration policy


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

```ts
select.setGroupedItems(groups);
select.updateConfig({ selection: { mode: 'multi' }, selectedOptions: { placement: 'selected-first' } });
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


## Browser entry points and element contracts

The browser root registers Core custom elements. Prefer `<enhanced-select>` for the complete rich-select API. `<smilodon-select>` is a different `NativeSelectElement` contract; the native name does not imply a native mobile control. Use type-only subpaths for DOM-free compile targets. Do not assume the browser root can be statically evaluated during SSR. Initialize the rich element in a browser module after it exists.

### Lightweight native element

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

### Core engine versus platform

The engine modules implement selection, event/effect contracts, registry identity and accessibility state without the adapter owning a second source of truth. The browser bridge executes effects against DOM. Public engine exports are lower-level building blocks, not alternative ways to mutate a mounted `EnhancedSelect` selection behind its back. Use the element API for application integrations.

### Safe option renderer

```ts
select.optionRenderer = (item) => {
  const node = document.createElement('span');
  const record = item as { label?: unknown };
  node.textContent = String(record.label ?? item);
  return node;
};
```

Use DOM text APIs for labels. Do not construct HTML with an untrusted label or value. Preserve row semantics and avoid focusable descendants unless the renderer contract and keyboard behavior are explicitly tested.

### Configuration validation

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


## Acknowledged loading and presentation settlement


Use acknowledged mode only when the host can answer each request using the exact request identity and query generation. Do not treat `accepted` as DOM projection complete. Legacy `setItems` is not a coordinator settlement. The public types below distinguish acceptance, projection, cancellation and terminal empty state. Presentation refresh and dataset replacement are limited to acknowledged **local-page** mode.

### Completion result and status handling


| Result | Host response |
| --- | --- |
| `accepted` | Wait for projection when DOM settlement is required. |
| `stale` | Ignore superseded response; never retry old identity. |
| `unknown-request` | Inspect callback lifecycle and request IDs. |
| `invalid` | Correct payload shape; do not report success. |
| `resource-limit` | Reduce payload/window sizes and inspect the state. |


### Full request and presentation types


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


### Background: why `setItems` is wrong for a locale switch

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

### `refreshItemPresentation(resolve, { revision })`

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

#### Resolver contract

The resolver is **synchronous and side-effect free**. It receives an
`ItemPresentationRecord` and returns exactly one of:

| Return | Meaning |
| --- | --- |
| `{ item }` | Replacement item record. `label`/`value`/`group`/`disabled` are re-derived from it. |
| `{ unchanged: true }` | Leave the record as-is. (Permitted, but not evidence that a translation refreshed.) |
| `{ error: string }` | Reject the **whole** refresh. No authoritative mutation occurs. |

Returning anything else, or throwing, is treated as `{ error }`.

#### Revision

`revision` is **required** and **monotonic** for the lifetime of the Core
instance. A refresh whose revision is not strictly greater than the last
applied revision is reported `stale` and performs no mutation. Do **not** reset
the revision counter when your locale subscription rebinds.

#### Result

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

#### Validated per record (whole-refresh atomicity)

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

### `replaceDataSet({ items, initialPage, hasMore })`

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

#### Result

`Promise<DatasetReplacementResult>` with the same status vocabulary
(`applied` / `stale` / `unsupported` / `invalid` / `failed`).

---

### Identity rule

The **only** stable contract is item identity (`value`/`key`). Locale switching
must not change it. `refreshItemPresentation` refreshes presentation for a fixed
identity set; it cannot add or remove records. For a different **set**, use
`replaceDataSet` (or a new query), not a refresh.

---


## Additional framework-specific examples


The following package-authored excerpts are retained for consumer implementation details. Historical issue/version mentions describe introduction history, not the installed or currently published version. The declared props and current capability notes in this manual take precedence. Primitive arrays may be normalized at runtime, but typed wrappers declare record arrays; map primitive values to `{ value, label }` for strict TypeScript.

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

```ts
select.classMap = { selected: "catalog-selected", active: "catalog-active", disabled: "catalog-disabled" };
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

Only React and Vanilla have dedicated GA Data Hub adapters in the supplied packages. Do not invent a Vue/Solid/Svelte/Angular/React Native binding. Core 1.25.0 release evidence establishes the additive sparse entry; the supplied Core manifest is 1.25.2. Older documentation saying the sparse entry is unpublished predates that release. A separate `@smilodon/core/data-provider` types-only contract exists; do not confuse its `ViewportDataSource` with the richer `@smilodon/core/sparse` contract.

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


## Sparse viewport reference


The sparse subpath is a distinct, opt-in subsystem. Do not import its controller expecting the standard EnhancedSelect to automatically mount a sparse list. Type-only `data-provider` uses a different minimal revision model; use the exact exported provider contract for your integration.

### `index`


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


### `viewport-data-source`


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


### `sparse-viewport-controller`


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


### `geometry`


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


### `measured-geometry`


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


### `measurement`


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


### `scroll-anchor`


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


### `resize-observer-adapter`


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


### `sparse-navigation`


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


### Separate types-only data-provider entry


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


## Public export and declaration reference


Reference-only excerpts from the supplied package artifact. Use the package import in application source; do not copy declaration internals into your project. Exported types may describe a wider surface than the runtime paths qualified in the supplied test evidence.

### `dist/types/src/index.d.ts`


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


### `dist/types/src/types.d.ts`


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


### `dist/types/src/renderers/contracts.d.ts`


```ts
import type { RendererHelpers } from '../types.js';
export type OptionTemplate = (item: unknown, index: number) => string;
export type OptionRenderer = (item: unknown, index: number, helpers: RendererHelpers) => HTMLElement;
export declare const createRendererHelpers: (onSelect: (item: unknown, index: number) => void) => RendererHelpers;
export declare function renderTemplate(container: HTMLElement, items: unknown[], optionTemplate: OptionTemplate): void;
```


### `dist/types/src/components/native-select.d.ts`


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


### `dist/types/src/components/enhanced-select.d.ts`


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

The supplied Core manifest is `1.25.2`; the `CORE-1.25.1-CLOSURE-REPORT.md` evidence in the archive applies to `1.25.1`. Do not automatically extend its release qualification to this newer source snapshot. Registry publication and a fresh qualification run are outside the evidence of this manual.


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
| `npm run build` | `rollup -c && tsc --project tsconfig.build.json --emitDeclarationOnly --outDir dist/types` |
| `npm run typecheck` | `tsc -p tsconfig.test.json && tsc -p tsconfig.src.json && tsc -p tsconfig.build.json` |
| `npm run dev` | `rollup -c --watch` |
| `npm run test` | `vitest run` |
| `npm run test:watch` | `vitest` |
| `npm run size` | `gzip -c dist/index.js &#124; wc -c` |
| `npm run prepublishOnly` | `npm run build` |
| `npm run release` | `npm version patch && npm publish` |


Run these only in the complete workspace/dependency environment expected by the package. The supplied archives are a source snapshot and selected generated artifacts, not a complete installed monorepo.

## Documentation and source references


The following links target the repository layout used by the package manifests. They reference `main` for navigation; a consumer requiring reproducibility should pin a verified commit/tag. Some older general documentation predates current adapter releases; resolve contradictions using the current source, build declarations, and scoped release evidence.


### Package sources


- [`packages/core/package.json`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/package.json)
- [Package source directory](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src)
- [Package README](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/README.md)
- [`packages/core/src/components/enhanced-select.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced-select.ts)
- [`packages/core/src/components/enhanced/acknowledged-request-controller.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/acknowledged-request-controller.ts)
- [`packages/core/src/components/enhanced/acknowledged-snapshot-projector.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/acknowledged-snapshot-projector.ts)
- [`packages/core/src/components/enhanced/busy-presentation.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/busy-presentation.ts)
- [`packages/core/src/components/enhanced/component-structure.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/component-structure.ts)
- [`packages/core/src/components/enhanced/configuration-lifecycle.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/configuration-lifecycle.ts)
- [`packages/core/src/components/enhanced/connection-lifecycle.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/connection-lifecycle.ts)
- [`packages/core/src/components/enhanced/custom-option-realizer.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/custom-option-realizer.ts)
- [`packages/core/src/components/enhanced/default-styles.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/default-styles.ts)
- [`packages/core/src/components/enhanced/dom-realizer.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/dom-realizer.ts)
- [`packages/core/src/components/enhanced/global-style-mirroring.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/global-style-mirroring.ts)
- [`packages/core/src/components/enhanced/guarded-virtualization.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/guarded-virtualization.ts)
- [`packages/core/src/components/enhanced/interactive-event-binding.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/interactive-event-binding.ts)
- [`packages/core/src/components/enhanced/keyboard-intents.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/keyboard-intents.ts)
- [`packages/core/src/components/enhanced/navigation-executor.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/navigation-executor.ts)
- [`packages/core/src/components/enhanced/open-selected-scroll.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/open-selected-scroll.ts)
- [`packages/core/src/components/enhanced/option-realizer.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/option-realizer.ts)
- [`packages/core/src/components/enhanced/popup-geometry.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/popup-geometry.ts)
- [`packages/core/src/components/enhanced/render-planning.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/render-planning.ts)
- [`packages/core/src/components/enhanced/render-scheduler.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/render-scheduler.ts)
- [`packages/core/src/components/enhanced/selected-presentation.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/selected-presentation.ts)
- [`packages/core/src/components/enhanced/selected-value-resolver.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/selected-value-resolver.ts)
- [`packages/core/src/components/enhanced/selection-compatibility.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/enhanced/selection-compatibility.ts)
- [`packages/core/src/components/native-select.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/native-select.ts)
- [`packages/core/src/components/select-option.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/components/select-option.ts)
- [`packages/core/src/config/global-config.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/config/global-config.ts)
- [`packages/core/src/config/public-config.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/config/public-config.ts)
- [`packages/core/src/data-loading/presentation-refresh.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/data-loading/presentation-refresh.ts)
- [`packages/core/src/data-loading/public-config.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/data-loading/public-config.ts)
- [`packages/core/src/data-loading/public-types.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/data-loading/public-types.ts)
- [`packages/core/src/data-loading/request-coordinator.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/data-loading/request-coordinator.ts)
- [`packages/core/src/data-provider.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/data-provider.ts)
- [`packages/core/src/engine/accessibility.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/accessibility.ts)
- [`packages/core/src/engine/contracts.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/contracts.ts)
- [`packages/core/src/engine/index.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/index.ts)
- [`packages/core/src/engine/item-adapter.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/item-adapter.ts)
- [`packages/core/src/engine/item-registry.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/item-registry.ts)
- [`packages/core/src/engine/select-effects.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/select-effects.ts)
- [`packages/core/src/engine/select-events.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/select-events.ts)
- [`packages/core/src/engine/select-machine.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/select-machine.ts)
- [`packages/core/src/engine/select-state.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/select-state.ts)
- [`packages/core/src/engine/selection-policy.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/selection-policy.ts)
- [`packages/core/src/engine/selectors.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/selectors.ts)
- [`packages/core/src/engine/virtualization.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/engine/virtualization.ts)
- [`packages/core/src/index.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/index.ts)
- [`packages/core/src/native-types.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/native-types.ts)
- [`packages/core/src/platform/web/accessibility-effects.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/platform/web/accessibility-effects.ts)
- [`packages/core/src/platform/web/index.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/platform/web/index.ts)
- [`packages/core/src/platform/web/popup-presentation.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/platform/web/popup-presentation.ts)
- [`packages/core/src/platform/web/select-effect-runner.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/platform/web/select-effect-runner.ts)
- [`packages/core/src/platform/web/select-engine-bridge.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/platform/web/select-engine-bridge.ts)
- [`packages/core/src/renderers/contracts.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/renderers/contracts.ts)
- [`packages/core/src/sparse/geometry.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/geometry.ts)
- [`packages/core/src/sparse/index.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/index.ts)
- [`packages/core/src/sparse/measured-geometry.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/measured-geometry.ts)
- [`packages/core/src/sparse/measurement.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/measurement.ts)
- [`packages/core/src/sparse/resize-observer-adapter.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/resize-observer-adapter.ts)
- [`packages/core/src/sparse/scroll-anchor.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/scroll-anchor.ts)
- [`packages/core/src/sparse/sparse-navigation.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/sparse-navigation.ts)
- [`packages/core/src/sparse/sparse-viewport-controller.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/sparse-viewport-controller.ts)
- [`packages/core/src/sparse/testing/mock-viewport-data-source.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/testing/mock-viewport-data-source.ts)
- [`packages/core/src/sparse/viewport-data-source.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/sparse/viewport-data-source.ts)
- [`packages/core/src/themes/apple.css`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/themes/apple.css)
- [`packages/core/src/themes/fluent.css`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/themes/fluent.css)
- [`packages/core/src/themes/material.css`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/themes/material.css)
- [`packages/core/src/themes/variables.css`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/themes/variables.css)
- [`packages/core/src/types.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/types.ts)
- [`packages/core/src/types/custom-option.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/types/custom-option.ts)
- [`packages/core/src/types/limitation.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/types/limitation.ts)
- [`packages/core/src/utils/csp-styles.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/csp-styles.ts)
- [`packages/core/src/utils/custom-option-pool.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/custom-option-pool.ts)
- [`packages/core/src/utils/data-source.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/data-source.ts)
- [`packages/core/src/utils/dom-pool.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/dom-pool.ts)
- [`packages/core/src/utils/fenwick-tree.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/fenwick-tree.ts)
- [`packages/core/src/utils/option-renderer.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/option-renderer.ts)
- [`packages/core/src/utils/security.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/security.ts)
- [`packages/core/src/utils/selected-options-projection.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/selected-options-projection.ts)
- [`packages/core/src/utils/selected-target-resolver.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/selected-target-resolver.ts)
- [`packages/core/src/utils/telemetry.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/telemetry.ts)
- [`packages/core/src/utils/value-equality.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/value-equality.ts)
- [`packages/core/src/utils/virtualizer.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/virtualizer.ts)
- [`packages/core/src/utils/visual-navigation.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/visual-navigation.ts)
- [`packages/core/src/utils/worker-manager.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/core/src/utils/worker-manager.ts)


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
