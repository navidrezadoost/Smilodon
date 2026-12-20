<div align="center">
  <img src="https://raw.githubusercontent.com/navidrezadoost/smilodon/main/.github/logo.jpg" alt="Smilodon logo" width="180" />
  <h1>@smilodon/react</h1>
  <p><strong>A React wrapper around the Core custom element, with React-owned rendering bridges, controlled/uncontrolled selection, refs and acknowledged data-loading support.</strong></p>
  <p><a href="https://www.npmjs.com/package/@smilodon/react"><img alt="npm package" src="https://img.shields.io/npm/v/@smilodon/react" /></a> <a href="https://github.com/navidrezadoost/smilodon"><img alt="GitHub repository" src="https://img.shields.io/github/stars/navidrezadoost/smilodon" /></a> <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-blue" /></p>
  <p><a href="https://navidrezadoost.github.io/Smilodon/">Live documentation</a> · <a href="https://github.com/navidrezadoost/smilodon/issues">Issues</a> · <a href="https://github.com/navidrezadoost/smilodon">Repository</a></p>
</div>

# @smilodon/react — Consumer manual

**Source snapshot:** `1.16.1` (from the supplied `packages/react/package.json`). This is a source-based manual, not a live npm registry report. The dynamic npm badge may show a different published version. Examples are either focused snippets, self-contained application examples, or explicitly labeled simulations. The new examples have been statically reviewed against source and declarations, not executed in each consumer runtime.

> **Important:** API existence, implementation, automated qualification, and manual accessibility certification are distinct. Read the capability and limitation sections before making production guarantees.

## Contents

- [Package contract and installation](#package-contract-and-installation)
- [Capability and ownership map](#capability-and-ownership-map)
- [Quick start](#quick-start)
- [Selection and interaction recipes](#selection-and-interaction-recipes)
- [Grouping and stable identity](#grouping-and-stable-identity)
- [Host-owned legacy search and pagination](#host-owned-legacy-search-and-pagination)
- [React-specific production integration](#react-specific-production-integration)
- [Acknowledged loading and presentation settlement](#acknowledged-loading-and-presentation-settlement)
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
| Package | `@smilodon/react` |
| Source version | `1.16.1` |
| License | `MIT` |
| Repository directory | `packages/react` |
| Runtime entry | `./dist/index.js` |
| Type entry | `./dist/types/index.d.ts` |


### Peer dependencies


| Peer | Declared range |
| --- | --- |
| `@smilodon/core` | `^1.24.0 || ^2.0.0` |
| `react` | `>=16.8.0` |
| `react-dom` | `>=16.8.0` |


Install in an existing framework project whose framework peers already meet the ranges above. For an exact snapshot test, use artifacts built from the supplied source rather than assuming every manifest version is already on npm.


```sh
npm install @smilodon/core @smilodon/react
```


**Export map from package metadata:**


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


Keep package imports at documented export paths; do not import `dist` internals. Use `import type` for TypeScript-only contracts.

### React compatibility and declaration gaps

The supplied manifest declares `react` and `react-dom` peers `>=16.8.0`, but `src/Select.tsx` imports `createRoot` from `react-dom/client`. That module is a React 18 API. Use matching React and React DOM 18+ versions for this implementation unless the package maintainers publish and qualify an alternative build. This is a source/metadata compatibility discrepancy, not a change to the recorded peer ranges.

The current source declares and destructures `renderValue` and `onCreate` but does not invoke them. `creatable` is forwarded as a configuration key without an implemented Core creation contract in this snapshot. Treat all three as unsupported for production behavior; a declared prop alone is not proof of implementation. Implement creation in application state, for example by showing a separate create button, persisting the new record, then updating `items` and the controlled value. Do not infer a native create event from the declaration.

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
| Custom option rendering | React renderer/DOM bridge |
| Custom loading and empty state | React props |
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


The examples below reuse the `items` array from this quick start unless a snippet defines its own records. Configuration snippets are alternatives, not instructions to combine every patch at once.

## Selection and interaction recipes


Each recipe states a business requirement, a focused configuration example and an acceptance check. The checks are recommended tests, not claims that a new runtime test was executed.

### Single choice with explicit deselection


A filter can be cleared by selecting its current option again.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "selection": {
    "mode": "single",
    "allowDeselect": true,
    "closeOnSelect": true
  },
  "clearControl": {
    "enabled": true
  }
}}
/>
```


**Acceptance check:** Choose Alpha, reopen, choose Alpha again; check the resulting selection rather than assuming a null payload.


### Multi-select with an upper bound


An assignment form permits at most two tags.


```tsx
<Select
  items={items}
  multiple
  placeholder="Choose records"
  config={{
  "selection": {
    "mode": "multi",
    "maxSelections": 2,
    "showRemoveButton": true
  }
}}
/>
```


**Acceptance check:** Select three distinct values; the third must not exceed the limit. Remove one and select the third again.


### Wrap selected chips


A wide desktop form should grow vertically as chips are added.


```tsx
<Select
  items={items}
  multiple
  placeholder="Choose records"
  config={{
  "selection": {
    "mode": "multi"
  },
  "multiSelectDisplay": {
    "mode": "wrap"
  }
}}
/>
```


**Acceptance check:** Resize the container; chips should wrap, and long labels must not break the surrounding form.


### Vertically scrolling chips


A fixed-height panel should not grow without limit.


```tsx
<Select
  items={items}
  multiple
  placeholder="Choose records"
  config={{
  "selection": {
    "mode": "multi"
  },
  "multiSelectDisplay": {
    "mode": "vertical",
    "maxHeight": "88px",
    "overflowY": "auto"
  }
}}
/>
```


**Acceptance check:** Select enough options to overflow the chip region; confirm that keyboard focus remains visible.


### Horizontally scrolling chips


A toolbar needs a single row of selected items.


```tsx
<Select
  items={items}
  multiple
  placeholder="Choose records"
  config={{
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
}}
/>
```


**Acceptance check:** Select several options, scroll to the end, remove a chip and verify the offset remains valid. Check reduced-motion.


### Selected-first ordering


A user editing a long list should find previously selected items near the top.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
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
}}
/>
```


**Acceptance check:** Open after selecting items; only presentation order changes. Group membership and original source order stay intact.


### Preserve the scroll position


A repeated editing workflow should keep the prior viewport instead of jumping to a selection.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "scrollToSelected": {
    "enabled": true,
    "onOpen": "preserve"
  }
}}
/>
```


**Acceptance check:** Scroll, close, reopen and inspect the resulting position; repeat after a dataset change.


### Reveal the first selected option


The selected row should be visible without unnecessary alignment.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "scrollToSelected": {
    "enabled": true,
    "multiSelectTarget": "first",
    "onOpen": "reveal",
    "block": "nearest"
  }
}}
/>
```


**Acceptance check:** Open with a selected row outside the view; verify the row becomes visible.


### Disabled means non-interactive


Inventory unavailable to the user should be visible but not selectable.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "selection": {
    "disabledOptionBehavior": {
      "selectable": false,
      "hoverable": false,
      "focusable": false,
      "closeOnClick": false
    }
  }
}}
/>
```


**Acceptance check:** Click the disabled Gamma option and use arrow navigation. No selection change should originate from it.


### Dimmed but deliberately selectable


An informationally dimmed item is not an authorization boundary.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "selection": {
    "disabledOptionBehavior": {
      "selectable": true,
      "hoverable": true,
      "focusable": true
    }
  }
}}
/>
```


**Acceptance check:** Test pointer and keyboard separately. Never use visual dimming as a security or permission mechanism.


### Clear search only


The chosen values must survive a query reset.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "searchable": true,
  "clearControl": {
    "enabled": true,
    "clearSelection": false,
    "clearSearch": true,
    "hideWhenEmpty": true,
    "ariaLabel": "Clear search",
    "icon": "×"
  }
}}
/>
```


**Acceptance check:** Select Alpha, type a query, clear it; selected identity remains.


### Clear selection and search


A form reset action should reset both visual states.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "searchable": true,
  "clearControl": {
    "enabled": true,
    "clearSelection": true,
    "clearSearch": true,
    "hideWhenEmpty": true,
    "ariaLabel": "Clear selection and search"
  }
}}
/>
```


**Acceptance check:** Fill both targets, use the button, confirm state is cleared and the clear affordance no longer occupies space.


### Right-to-left layout


A Persian or Arabic locale needs direction-aware alignment.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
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
}}
/>
```


**Acceptance check:** Inspect arrow and chip-remove order, caret placement, and selected indicator on both pointer and keyboard paths.


### Auto popup placement


A select near a viewport boundary should use available space.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "dropdownPlacement": {
    "mode": "auto"
  }
}}
/>
```


**Acceptance check:** Open near the top and near the bottom; test overflow and transformed ancestors separately.


### Expandable results panel


Let a user choose whether to see a taller dropdown.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "expandable": {
    "enabled": true,
    "collapsedHeight": "220px",
    "expandedHeight": "420px",
    "expandLabel": "Show more space",
    "collapseLabel": "Show less space"
  }
}}
/>
```


**Acceptance check:** Toggle the expand control, scroll, close and reopen. Check a narrow viewport.


### Local load-more increment


A large already-loaded array can be progressively presented.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "loadMore": {
    "enabled": true,
    "itemsPerLoad": 20,
    "threshold": 60,
    "showLoader": true,
    "label": "Show more entries"
  }
}}
/>
```


**Acceptance check:** Supply 60 rows, inspect initial and subsequent increments. Do not equate chunking with viewport virtualization.


### Legacy host pagination


A host fetches the next page when requested; it owns the full accumulated array.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "infiniteScroll": {
    "enabled": true,
    "pageSize": 20,
    "initialPage": 1,
    "cachePages": false
  }
}}
/>
```


**Acceptance check:** Trigger load-more twice while a request is pending; host deduplicates in-flight work and ignores stale pages.


### Busy indicator configuration


A slow host request needs clear visual feedback.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "busyBucket": {
    "enabled": true,
    "showSpinner": true,
    "showMessage": true,
    "message": "Retrieving records…",
    "minDisplayTime": 150,
    "contentMode": "append"
  }
}}
/>
```


**Acceptance check:** Trigger a real pending operation; the configuration alone is not a request. Verify the spinner clears after settlement.


### Hide the selected indicator


The design uses selected background instead of the indicator stripe.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "selection": {
    "showSelectedIndicator": false
  },
  "styles": {
    "selectedOption": {
      "backgroundColor": "#dbeafe",
      "color": "#172554"
    }
  }
}}
/>
```


**Acceptance check:** Choose an item and verify selection is still distinguishable without the stripe.


### Compact and dense style objects


A table filter needs smaller padding and explicit state colors.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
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
}}
/>
```


**Acceptance check:** Inspect normal, hovered, active, selected and disabled rows; verify focus remains visible.


### Diagnostic investigation


A developer wants bounded visibility into runtime behavior.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "tracking": {
    "enabled": true,
    "events": true,
    "styling": true,
    "limitations": true,
    "emitDiagnostics": true,
    "maxEntries": 50
  }
}}
/>
```


**Acceptance check:** Open, select, clear and close; inspect the diagnostic stream. Keep logs free of sensitive record labels.


### Mode migration policy


A page changes from a single filter to multi-select.


```tsx
<Select
  items={items}
  placeholder="Choose records"
  config={{
  "limitations": {
    "autoMitigateRuntimeModeSwitch": true,
    "policies": {
      "runtimeModeSwitching": {
        "mode": "default"
      }
    }
  }
}}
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

```tsx
<Select groupedItems={groups} multiple searchable />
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

```tsx
import { useEffect, useRef, useState } from 'react';
import { Select } from '@smilodon/react';

import { createCatalogSource, type CatalogItem } from './catalog-source';
export function RemoteCatalog() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [error, setError] = useState('');
  const source = useRef<ReturnType<typeof createCatalogSource> | null>(null);
  useEffect(() => {
    const active = createCatalogSource(setItems, setError);
    source.current = active;
    active.search('');
    return () => { active.dispose(); source.current = null; };
  }, []);
  return <div>
    <Select items={items} searchable infiniteScroll pageSize={20}
      onSearch={q => source.current?.search(q)}
      onLoadMore={() => { void source.current?.next(); }} />
    <button onClick={() => { void source.current?.next(); }}>More / retry</button>
    <p role="status">{error}</p>
  </div>;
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


## React-specific production integration

### Source ownership and stable references

Use `useMemo` for large derived arrays and `useCallback` for expensive renderers where dependencies are meaningful. Do not remount Select to apply every value change. In controlled mode the parent owns the selected value; preserve its scalar/array shape. Use stable IDs as value fields and do not infer selection from option indices.

### Validation with a host form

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

### Custom state content and arrow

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

### Next.js App Router

Keep the consumer in a client component. If a runtime/SSR issue occurs in your framework build, isolate the widget behind a client-only dynamic boundary. Use `import type` in server modules. The server rendering boundary is not interchangeable with Angular's guarded dynamic loader.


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

### Identity rule

The **only** stable contract is item identity (`value`/`key`). Locale switching
must not change it. `refreshItemPresentation` refreshes presentation for a fixed
identity set; it cannot add or remove records. For a different **set**, use
`replaceDataSet` (or a new query), not a refresh.

---


### Complete localization simulation from the repository


This supplied example demonstrates monotonic presentation revision, local-page request settlement, a mock locale subscription, and atomic replacement. It is an illustrative app, not an external localization library.


```tsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@smilodon/react";
import type {
  DataRequestCompletion,
  LoadMoreDataRequest,
  SelectHandle,
  SelectItem,
} from "@smilodon/react";
import type {
  DatasetReplacementResult,
  ItemPresentationResolver,
  PresentationRefreshResult,
} from "@smilodon/core";

/**
 * Issue #144 consumer example — keeping a reference list coherent when the app
 * locale changes during acknowledged (paged) loading.
 *
 * This example uses a tiny, framework-neutral MOCK localization runtime. It is
 * NOT a production translation runtime (for example, Rooyan RLE); this file
 * does not import or depend on any translation library. It only demonstrates
 * the *integration contract* a consumer must follow:
 *
 *  1. Items carry a STABLE identity (`value`) that never changes across locales.
 *  2. The consumer owns the resolver that maps the current locale to a label.
 *  3. A locale switch calls `refreshItemPresentation(resolve, { revision })`
 *     — a monotonic, required revision — instead of `setItems` (which would
 *     discard the coordinator's cumulative accepted pages; see below).
 *  4. Pagination is acknowledged: the app answers each `onLoadMore` page by
 *     calling `completeDataRequest(...)` with the CUMULATIVE slice it wants
 *     accepted. The consumer never accumulates pages in React state; the
 *     "server" (below) derives each page from `page * pageSize`, and the
 *     coordinator is the sole authority over the accepted dataset.
 *  5. A wholesale query/dataset change calls `replaceDataSet` with an explicit
 *     `initialPage` (never inferred from item count).
 *
 * Why not `setItems` on a locale switch? `setItems` rebuilds Core's registry
 * from the argument only. Under acknowledged pagination the accepted set can be
 * several pages deep, so passing just the currently-mounted list drops the
 * retained pages and leaves the coordinator and registry disagreeing. The
 * presentation-refresh path routes through the coordinator, so cumulative pages
 * and selection survive the locale switch.
 */

/** Stable identities, one locale-agnostic label table per locale. */
const MOCK_LABELS: Record<"en" | "fa", Record<string, string>> = {
  en: {
    a: "Apple", b: "Banana", c: "Cherry", d: "Date", e: "Elderberry",
    f: "Fig", g: "Grape", h: "Honeydew", i: "Kiwi", j: "Lemon",
    k: "Mango", l: "Nectarine", m: "Orange", n: "Papaya", o: "Quince",
    p: "Raspberry", q: "Strawberry", r: "Tangerine",
  },
  fa: {
    a: "سیب", b: "موز", c: "گیلاس", d: "خرما", e: "انگورفرنگی",
    f: "انجیر", g: "انگور", h: "طالبی", i: "کیوی", j: "لیمو",
    k: "انبه", l: "شلیل", m: "پرتقال", n: "پاپایا", o: "به",
    p: "تمشک", q: "توت‌فرنگی", r: "نارنگی",
  },
};

const PAGE_SIZE = 6;
/** All stable identities in canonical order (the mock "source of truth"). */
const FRUIT_IDS = Object.keys(MOCK_LABELS.en);

type Locale = "en" | "fa";

/** A disposable, subscription-based locale store (one per app). */
function createLocaleRuntime(initial: Locale) {
  let current = initial;
  const listeners = new Set<(locale: Locale) => void>();
  return {
    get: (): Locale => current,
    set(locale: Locale) {
      if (locale === current) return;
      current = locale;
      listeners.forEach((listener) => listener(locale));
    },
    subscribe(listener: (locale: Locale) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * The app-owned resolver: identity-stable, relabels to the target locale.
 * Returns `{ unchanged }` when the label already matches, `{ item }` with a new
 * label otherwise, and `{ error }` for a missing translation (Core then rejects
 * the whole refresh as `invalid` with no authoritative mutation).
 */
function createResolver(locale: Locale): ItemPresentationResolver {
  return (record) => {
    const id = String(record.value);
    const nextLabel = MOCK_LABELS[locale]?.[id];
    if (nextLabel === undefined) {
      return { error: `missing ${locale} translation for ${id}` };
    }
    if (nextLabel === record.label) return { unchanged: true };
    return { item: { ...(record.item as SelectItem), label: nextLabel } };
  };
}

/**
 * The mock "server": the CUMULATIVE slice for pages 1..`page`, localized.
 * The consumer/Coordinator derive continuation from `page`; React never keeps a
 * growing page array.
 */
function cumulativeSlice(locale: Locale, page: number): SelectItem[] {
  const count = Math.min(page * PAGE_SIZE, FRUIT_IDS.length);
  return FRUIT_IDS.slice(0, count).map((id) => ({
    value: id,
    label: MOCK_LABELS[locale][id],
  }));
}

const hasMoreAfter = (page: number): boolean => page * PAGE_SIZE < FRUIT_IDS.length;

export function LocalePresentationExample() {
  const selectRef = useRef<SelectHandle | null>(null);
  const localeRuntime = useMemo(() => createLocaleRuntime("en"), []);
  const [locale, setLocale] = useState<Locale>(localeRuntime.get());
  const [status, setStatus] = useState<
    PresentationRefreshResult | DatasetReplacementResult | null
  >(null);

  // The current locale + monotonic source revision, kept in refs so the stable
  // load-more/locale listeners always observe the latest values without stale
  // closures or re-subscribing.
  const localeRef = useRef<Locale>(locale);
  const revisionRef = useRef(0);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  // --- Acknowledged pagination: answer each load-more with cumulative data. ---
  // NOTE: this MUST call completeDataRequest with the CUMULATIVE slice; it does
  // not append pages to React state. The completion payload is cumulative.
  const handleLoadMore = useCallback((page: number, request?: LoadMoreDataRequest) => {
    if (!request) return;
    const items = cumulativeSlice(localeRef.current, page);
    const completion: DataRequestCompletion = hasMoreAfter(page)
      ? {
        requestId: request.requestId,
        queryGeneration: request.queryGeneration,
        status: "succeeded",
        items,
        hasMore: true,
      }
      : {
        requestId: request.requestId,
        queryGeneration: request.queryGeneration,
        status: "exhausted",
        items,
        hasMore: false,
      };
    selectRef.current?.completeDataRequest(completion);
  }, []);

  // --- Locale switch: refresh the coordinator's cumulative presentation. ---
  // The disposable subscription (bound once) invokes the refresh with the
  // CURRENT locale and a monotonic source revision. Both directions work.
  const refreshForLocale = useCallback(async (next: Locale) => {
    const revision = ++revisionRef.current;
    const result = await selectRef.current?.refreshItemPresentation(
      createResolver(next),
      { revision },
    );
    if (result) setStatus(result);
  }, []);

  useEffect(() => {
    const unsubscribe = localeRuntime.subscribe((next) => {
      setLocale(next);
      void refreshForLocale(next);
    });
    return unsubscribe; // disposable: removes the listener on unmount
  }, [localeRuntime, refreshForLocale]);

  // The initial page-1 seed (six records). Acknowledgement mode is opt-in.
  const initialItems = useMemo(() => cumulativeSlice("en", 1), []);

  // Deterministic dataset replacement: reset the source with an explicit page.
  const resetDataset = useCallback(async () => {
    const result = await selectRef.current?.replaceDataSet({
      items: cumulativeSlice(localeRef.current, 1),
      initialPage: 1,
      hasMore: true,
    });
    if (result) setStatus(result);
  }, []);

  return (
    <div>
      <h2>Locale switch with acknowledged pagination (Issue #144)</h2>
      <div role="group" aria-label="Locale">
        <button
          type="button"
          onClick={() => localeRuntime.set("en")}
          disabled={locale === "en"}
        >
          English
        </button>
        <button
          type="button"
          onClick={() => localeRuntime.set("fa")}
          disabled={locale === "fa"}
        >
          فارسی
        </button>
        <button type="button" onClick={resetDataset}>
          Reset data set
        </button>
      </div>
      <Select
        ref={selectRef}
        items={initialItems}
        multiple
        infiniteScroll
        pageSize={PAGE_SIZE}
        placeholder="Select fruit…"
        onLoadMore={handleLoadMore}
        config={{
          dataLoading: {
            protocol: "acknowledged",
            searchMode: "local",
            paginationMode: "page",
            fetchLimit: PAGE_SIZE,
          },
        }}
      />
      <p>Active locale: {locale}</p>
      <p>Last operation status: {status ? status.status : "—"}</p>
      <p>
        Tip: scroll to load pages 2 and 3, then select a later-page item (e.g.
        Kiwi) and switch locale — the selected label tracks the new locale while
        the cumulative pages stay loaded.
      </p>
    </div>
  );
}
```


## Additional framework-specific examples


The following package-authored excerpts are retained for consumer implementation details. Historical issue/version mentions describe introduction history, not the installed or currently published version. The declared props and current capability notes in this manual take precedence. Primitive arrays may be normalized at runtime, but typed wrappers declare record arrays; map primitive values to `{ value, label }` for strict TypeScript.

### Acknowledged data loading

The Core and React acknowledged-loading APIs are published in Core `1.19.0` and React `1.12.2` and later. This documents the released Core/React contract; it does not claim equivalent Vue, Svelte, Solid, Vanilla, or React Native adapter APIs, or full browser/accessibility qualification. See the [Core and React release record](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/WEB-1.19.0-RELEASE.md).

Acknowledged loading is opt-in through per-instance `config.dataLoading`; there is no global acknowledged-loading default. If the config is omitted, the adapter keeps the legacy protocol and existing callback behavior. The host owns fetch, cancellation, and retry policy; the core owns request identity, stale-completion rejection, canonical acceptance, and subsequent DOM projection.

#### Minimum remote-search length — Issue #109

Configure the Core coordinator through the existing `config` prop. React does not filter or suppress callbacks itself; short queries never become Core search requests, so they do not invoke `onSearch` or enter search busy state.

```tsx
<Select
  searchable
  infiniteScroll
  pageSize={6}
  config={{
    dataLoading: {
      protocol: 'acknowledged',
      searchMode: 'remote',
      paginationMode: 'page',
      fetchLimit: 6,
      minSearchCharacters: 3,
    },
  }}
  onSearch={handleSearch}
  onLoadMore={handleLoadMore}
/>
```

The default `0` retains the existing request behavior. `3` counts three Unicode code points after trimming surrounding whitespace; it does not count grapheme clusters. When the query is shorter, Core restores the unfiltered item and pagination snapshot and continues to route browse pagination through `onLoadMore`. Crossing the threshold starts a search at its first page. Deleting back below threshold or calling the imperative `clearSearch()` cancels eligible search work and restores browsing state; canceled late responses cannot replace it. Runtime threshold updates use the same transitions. See the [Core contract and qualification record](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/ISSUE-109-MIN-SEARCH-CHARACTERS.md).

#### Remote cursor search with cancellation and failures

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

#### React item synchronization and acknowledged pagination

React `1.12.2` also preserves custom option and group-header renderer roots when Core retains cumulative accepted pages across acknowledged requests and equivalent controlled rerenders. This avoids dropping custom React content when new pages or controlled selection changes update the adapter. See the [renderer lifecycle design record](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/ISSUE-112-REACT-RENDERER-CACHE-LIFECYCLE.md) and [release qualification](https://github.com/navidrezadoost/smilodon/blob/main/docs/releases/WEB-1.19.0-RELEASE.md).

The adapter treats React props as the source snapshot and the Core data coordinator as the owner of accepted acknowledged responses. Rerendering with a newly allocated array of equivalent plain-object records does not call `setItems()` and cannot reset pages accepted by Core. Meaningful changes to an item's enumerable fields, nested plain-object metadata, array metadata, or group structure synchronize as source updates; an empty array is also an intentional update.

Use immutable plain-object item records. Functions and non-plain metadata values such as `Date`, `Map`, and class instances compare by identity, so memoize them if they are part of item metadata. Enumerable symbol keys and accessor identity are included in comparison. When data is semantically unchanged, React cannot infer that the application intends to restart pagination; initiate a new acknowledged search/generation for that intent instead of relying on a render or a fresh array.

The adapter applies configuration, source data, and controlled selection through separate lifecycle paths. Fresh equivalent configuration objects and inline React `removeButtonIcon` nodes do not reapply Core configuration. Actual selection, layout, styling, disabled-state, and data-loading configuration changes remain active. See the [React data synchronization ownership record](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/REACT-DATA-SYNC-OWNERSHIP-107.md).

#### Other useful scenarios

- **Terminal empty remote search (#92):** When the host completes the matching acknowledged request with `status: 'exhausted'`, `items: []`, and `hasMore: false`, Core displays the query-specific no-results message after successful projection. React consumers do not need a manual rerender, popup toggle, or `setItems([])` workaround. Wait for `onDataProjection` with `status: 'complete'` before relying on the projected DOM; `completeDataRequest()` returning `accepted` reports response acceptance, not DOM settlement. An empty page with `status: 'empty'` and `hasMore: true` is nonterminal. This guidance does not include the separate React #85 fix.
- **Empty query (when the configuration dispatches it):** an `onSearch` request can carry `request.query === ''`. A positive minimum-character threshold instead restores browsing. `URLSearchParams` serializes it as an explicit empty `q` parameter; do not omit it if the endpoint treats an empty query specially.
- **Page-based pagination:** change `paginationMode` to `'page'`; the request's `position.page` is the page to request. Keep the API's page numbering consistent with `firstPage`.
- **Hybrid search:** use `searchMode: 'hybrid'` only when the host intends the runtime's hybrid search behavior; the host still answers the remote request with its identity and generation.
- **React Strict Mode:** the adapter owns readiness and initial request setup. Do not call a second manual request from an effect; keep each host response keyed by the request ID supplied in the callback. Browser certification for this scenario remains pending outside the reported Chromium run.
- **External busy state:** the React `loading` prop and consumer `aria-busy` remain presentation inputs. The adapter composes them with core busy state; the acknowledged request snapshot's `busy` does not include external presentation loading.
- **Legacy compatibility:** omit `config.dataLoading` to retain the legacy protocol. Existing `onSearch(query, results, count)` and `onLoadMore(page)` calls remain usable; the new request argument is optional in those callback signatures.
- **Controlled selection:** keep `value` in application state and update it through `onChange`. Replacing remote result pages does not transfer ownership of the selected value from the application to the transport layer.

#### Custom busy bucket (React 1.12.0; requires Core 1.13.0)

Introduced in `@smilodon/react@1.12.0`, `loadingIcon` and `loadingContent` expose Core's native loading slots. Use `@smilodon/core@^1.13.0`. These are React-owned light-DOM children; Core projects them into its Shadow DOM busy bucket without creating another React root.

```tsx
<Select
  items={items}
  infiniteScroll
  config={{
    busyBucket: {
      enabled: true,
      showSpinner: false,
      showMessage: true,
      message: 'Loading…',
      minDisplayTime: 200,
      contentMode: 'append',
    },
  }}
  loadingIcon={<MyLoadingIcon />}
  loadingContent={(
    <div>
      <strong>Loading more products…</strong>
      <span>Please wait.</span>
    </div>
  )}
/>
```

Use `contentMode: 'replace'` when accessible `loadingContent` should be the only visible bucket content; Core hides the icon and message regions. If no accessible replacement is supplied, Core retains a “Loading…” fallback. In append mode, `loadingIcon` is decorative and does not affect `arrowIcon`; `loadingContent` is independent of `items`. React keeps both custom nodes mounted in the light DOM while busy UI is hidden, so start expensive work only from the request callback or explicit application state.

`minDisplayTime` is a presentation policy for the busy bucket, not a request delay. Request acceptance, pagination state, and `aria-busy` update as soon as the request completes. The dedicated `Searching...` view remains unchanged and is not replaced by these props.

#### Latest-chip auto-scroll (React 1.12.0; Issue #100)

In horizontal multi-select mode, `multiSelectDisplay.scrollToLatestChip` reveals a newly selected chip. It is opt-in and respects reduced-motion preferences. It is available with Core `1.17.0`.

```tsx
<Select
  items={items}
  multiple
  multiSelectDisplay={{
    mode: 'horizontal',
    overflowX: 'auto',
    scrollToLatestChip: true,
    scrollToLatestChipBehavior: 'smooth',
  }}
/>
```

#### Selected-option order and open positioning

React accepts Core's `selectedOptions` and `scrollToSelected` settings in the `config` prop. Nested partial updates are supported; for example, updating only `selectedOptions.placement` preserves the other Core settings. The open dropdown keeps its current ordering snapshot until it closes and opens again. See the [projection and adapter qualification record](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/SELECTED-OPTIONS-PROJECTION.md) for browser coverage and limitations.

These options are available in `@smilodon/react@1.13.0` with Core `1.20.0`. React Native is excluded from this release; its native runtime is not qualified.

```tsx
<Select
  items={items}
  value={value}
  config={{
    selectedOptions: { placement: 'selected-first' },
    scrollToSelected: { onOpen: 'align', block: 'center' },
  }}
/>
```

#### Custom empty-state renderer (React 1.12.0; Issue #93)

`emptyStateRenderer` receives Core's readonly `{ query, reason }` context only while a terminal empty state is active. React renders its result in Core's native `empty-state` slot; omit the prop to keep the built-in fallback. `onEmptyStateChange` receives the new context and receives `null` when the empty state clears. The imperative handle also exposes `getEmptyStateContext()`.

```tsx
<Select
  items={items}
  searchable
  emptyStateRenderer={({ query, reason }) => (
    <div role="status">
      <EmptyResultsIcon aria-hidden="true" />
      <span>{reason === 'no-options' ? 'No options yet' : `No results for “${query}”`}</span>
    </div>
  )}
  onEmptyStateChange={(context) => console.log('Empty state:', context)}
/>
```

This is a presentation API; it does not change the behavior of `items`, acknowledged request completion, or selection.

### Examples

#### Basic Single Select

```tsx
import { Select } from '@smilodon/react';
import { useState } from 'react';

function BasicExample() {
  const [value, setValue] = useState('');

  return (
    <Select
      items={[
        { value: '1', label: 'Option 1' },
        { value: '2', label: 'Option 2' },
        { value: '3', label: 'Option 3' },
      ]}
      value={value}
      onChange={(val) => setValue(val as string)}
      placeholder="Choose an option"
    />
  );
}
```

#### String Array Input (Auto-converted)

```tsx
import { Select } from '@smilodon/react';
import { useState } from 'react';

function StringArrayExample() {
  const [values, setValues] = useState<Array<string | number>>([]);

  return (
    <Select
      items={['Apple', 'Banana', 'Cherry', 'Date', 'Elderberry']}
      value={values}
      onChange={(val) => setValues(val as Array<string | number>)}
      multiple
      placeholder="Select fruits..."
    />
  );
}
```

> **Note:** String arrays are automatically converted to `SelectItem` format internally. Each string becomes `{ value: string, label: string }`.

#### Number Array Input (Auto-converted)

```tsx
import { Select } from '@smilodon/react';
import { useState } from 'react';

function NumberArrayExample() {
  const [value, setValue] = useState<string | number>('');

  return (
    <Select
      items={[1, 2, 3, 5, 8, 13, 21, 34, 55, 89]}
      value={value}
      onChange={(val) => setValue(val)}
      placeholder="Select a Fibonacci number..."
    />
  );
}
```

> **Note:** Number arrays are automatically converted to `SelectItem` format internally. Each number becomes `{ value: number, label: string }`.

#### Multi-Select with Object Array

```tsx
import { Select } from '@smilodon/react';
import { useState } from 'react';

function MultiSelectExample() {
  const [values, setValues] = useState<Array<string | number>>([]);

  return (
    <Select
      items={[
        { value: 'react', label: 'React' },
        { value: 'vue', label: 'Vue' },
        { value: 'angular', label: 'Angular' },
        { value: 'svelte', label: 'Svelte' },
      ]}
      value={values}
      onChange={(val) => setValues(val as Array<string | number>)}
      multiple
      placeholder="Select frameworks..."
    />
  );
}
```

#### Searchable Select

```tsx
import { useState } from 'react';
import { Select } from '@smilodon/react';

function SearchableExample() {
  const [value, setValue] = useState('');
  const countries = [
    { value: 'us', label: 'United States' },
    { value: 'ca', label: 'Canada' },
    { value: 'mx', label: 'Mexico' },
  ];

  return (
    <Select
      items={countries}
      value={value}
      onChange={(val) => setValue(val as string)}
      searchable
      placeholder="Search countries..."
    />
  );
}
```

#### Grouped Options

Smilodon supports both native `groupedItems` and a flat `items` array where each object includes a `group` property.  The React wrapper will automatically convert the latter for you (added in v1.4.9) so the following two configurations behave identically:

```tsx
// flat list with `group` property (auto-converted)
<Select
  items={[
    { value: 'apple', label: 'Apple', group: 'Fruits' },
    { value: 'banana', label: 'Banana', group: 'Fruits' },
    { value: 'carrot', label: 'Carrot', group: 'Vegetables' },
  ]}
  value={value}
  onChange={(val) => setValue(val as string)}
  placeholder="Select food..."
/>
```

```tsx
// explicit groupedItems structure
<Select
  groupedItems={[
    {
      label: 'Fruits',
      options: [
        { value: 'apple', label: 'Apple' },
        { value: 'banana', label: 'Banana' },
      ],
    },
    {
      label: 'Vegetables',
      options: [
        { value: 'carrot', label: 'Carrot' },
        { value: 'tomato', label: 'Tomato' },
      ],
    },
  ]}
  value={value}
  onChange={(val) => setValue(val as string)}
  placeholder="Select food..."
/>
```

**Customizing the group header**
You can supply a `groupHeaderRenderer` to render arbitrary React content for the header element.  The returned element receives `.group-header` and `part="group-header"` automatically.

```tsx
<Select
  groupedItems={groups}
  groupHeaderRenderer={(grp) => <div className="text-sm uppercase">{grp.label}</div>}
  value={value}
  onChange={(v) => setValue(v as string)}
/>
```

#### Infinite Scroll

```tsx
import { useRef, useState } from 'react';
import { Select } from '@smilodon/react';

function InfiniteScrollExample() {
  const pageSize = 20;
  // Page 1 is already loaded; the component's first load-more event requests page 2.
  const [items, setItems] = useState(
    Array.from({ length: pageSize }, (_, index) => ({
      value: String(index + 1),
      label: `Item ${index + 1}`,
    }))
  );
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [loadingPages, setLoadingPages] = useState<number[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const inFlight = useRef(new Set<number>());
  const loadedPages = useRef(new Set<number>());

  const handleLoadMore = async (page: number) => {
    if (!hasMore || inFlight.current.has(page) || loadedPages.current.has(page)) return;
    inFlight.current.add(page);
    setLoadingPages((previous) => [...previous, page]);
    try {
      const response = await fetch(`/api/items?page=${page}`);
      if (!response.ok) throw new Error(`Page request failed: ${response.status}`);
      const newItems = await response.json() as Array<{ value: string; label: string }>;
      setItems((previous) => [...previous, ...newItems]);
      loadedPages.current.add(page);
      if (newItems.length < pageSize) setHasMore(false);
      setError('');
    } catch (reason) {
      setError(String(reason));
    } finally {
      inFlight.current.delete(page);
      setLoadingPages((previous) => previous.filter((entry) => entry !== page));
    }
  };

  return (
    <>
      <Select
        items={items}
        value={value}
        onChange={(val) => setValue(val as string)}
        infiniteScroll
        pageSize={pageSize}
        onLoadMore={handleLoadMore}
      />
      {loadingPages.length > 0 && <p role="status">Loading more options…</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
```

The adapter calls `onLoadMore(page)` but does not await the returned Promise. The application owns transport, duplicate-page guards, loading/error UI, and server end-of-data detection; keep that logic in the host component even if the callback is declared `async`.

#### Large Lists (Performance Baseline)

For high-volume datasets, start with the built-in lightweight option rendering and then add custom renderers only if needed for UX.

```tsx
<Select
  items={bigItems}
  virtualized
  searchable
/>
```

Notes:
- `estimatedItemHeight` is an exposed prop for the guarded viewport-windowing test path; it is not a production tuning control while viewport-windowing remains private.
- Complex `optionRenderer` DOM can add interaction cost on large lists; profile before shipping.

#### With Validation

```tsx
import { Select } from '@smilodon/react';
import { useState } from 'react';
import type { FormEvent } from 'react';

function ValidationExample() {
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const items = [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' },
  ];

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    const message = value ? '' : 'This field is required';
    setError(message);
    if (!message) console.log('Submit value:', value);
  };

  return (
    <form onSubmit={handleSubmit} noValidate>
      <Select
        items={items}
        value={value}
        onChange={(next) => {
          const selected = Array.isArray(next) ? next[0] : next;
          setValue(selected == null ? '' : String(selected));
          if (submitted) setError(selected == null ? 'This field is required' : '');
        }}
        required
        error={!!error}
        errorMessage={error}
        placeholder="Required field"
      />
      {error && <p role="alert">{error}</p>}
      <button type="submit">Submit</button>
    </form>
  );
}
```

#### Using Ref for Imperative Actions

```tsx
import { Select, type SelectHandle } from '@smilodon/react';
import { useRef, useState } from 'react';

function RefExample() {
  const items = [
    { value: 'alpha', label: 'Alpha' },
    { value: 'beta', label: 'Beta' },
  ];
  const selectRef = useRef<SelectHandle>(null);
  const [value, setValue] = useState('');

  const handleOpen = () => {
    selectRef.current?.open();
  };

  const handleClear = () => {
    selectRef.current?.clear();
  };

  return (
    <div>
      <Select
        ref={selectRef}
        items={items}
        value={value}
        onChange={(val) => setValue(val as string)}
      />
      <button onClick={handleOpen}>Open Dropdown</button>
      <button onClick={handleClear}>Clear Selection</button>
    </div>
  );
}
```

---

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

```tsx
<Select items={items} classMap={{ selected: "catalog-selected", active: "catalog-active", disabled: "catalog-disabled" }} />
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

### Dedicated React adapter (Mode B)


```tsx
import { Select } from '@smilodon/react';
import { useDataHubSelect } from '@smilodon/data-hub-react';
import type { ScopedHub, DatasetRef } from '@smilodon/data-hub';

// The caller supplies the authorized hub, dataset ref, and active revision.
function CatalogFromHub({ hub, datasetRef, revision }: {
  hub: ScopedHub; datasetRef: DatasetRef; revision: Parameters<typeof useDataHubSelect>[0]['revision'];
}) {
  const { items, onSearch, onLoadMore } = useDataHubSelect({ hub, ref: datasetRef, revision });
  return <Select items={items} searchable infiniteScroll
    onSearch={onSearch} onLoadMore={onLoadMore} />;
}
```

Do not enable acknowledged `dataLoading` when using this legacy adapter. Wire the hook’s error/status surface according to its own README.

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
| `groupHeaderRenderer` | `(group: GroupedItem, index: number) => React.ReactNode` | Group heading renderer, not selectable option. |
| `value` | `string &#124; number &#124; Array<string &#124; number>` | Controlled value; keep the parent authoritative. |
| `defaultValue` | `string &#124; number &#124; Array<string &#124; number>` | Initial value for uncontrolled use; not a reactive reset command. |
| `multiple` | `boolean` | Choose scalar versus multiple values; changing mode is a reset boundary. |
| `searchable` | `boolean` | Enable the search input. Does not itself fetch. |
| `placeholder` | `string` | Empty display hint; not a substitute for an accessible label. |
| `disabled` | `boolean` | Disable whole widget, not just individual options. |
| `required` | `boolean` | Widget required state. Host form validation still owns submission. |
| `error` | `boolean` | Validation state or message depending on adapter; inspect declared type. |
| `errorMessage` | `string` | Message for React validation presentation. |
| `infiniteScroll` | `boolean` | Enable legacy load-more notifications. Host owns fetching. |
| `pageSize` | `number` | Page size hint; keep consistent with transport. |
| `virtualized` | `boolean` | Legacy incremental rendering; not true viewport virtualization. |
| `estimatedItemHeight` | `number` | Core estimate for guarded path, not a promise of windowing. |
| `maxSelections` | `number` | Multi-select limit; Core zero means unlimited. |
| `selectionConfig` | `Partial<SelectionConfig>` | Partial selection configuration. |
| `multiSelectDisplay` | `Partial<MultiSelectDisplayConfig>` | Chip layout and overflow configuration. |
| `scrollToSelected` | `Partial<ScrollToSelectedConfig>` | Opening scroll target and behavior. |
| `styles` | `StyleConfig` | Per-part style map. |
| `config` | `SelectInstanceConfig` | Per-instance Core configuration; adapter boundary still applies. |
| `removeButtonIcon` | `React.ReactNode` | Chip remove icon; markup/node support differs by adapter. |
| `arrowIcon` | `React.ReactNode` | React decorative arrow content. |
| `loadingIcon` | `React.ReactNode` | Custom loading icon content; does not drive requests. |
| `loadingContent` | `React.ReactNode` | Custom busy presentation; does not drive requests. |
| `emptyStateRenderer` | `(context: EmptyStateContext) => React.ReactNode` | Terminal empty-state render callback. |
| `disabledOptionBehavior` | `{` | Selection/hover/focus/click policy for dimmed options. |
| `showSelectedIndicator` | `boolean` | Toggle selected indicator stripe. |
| `toggleOnTriggerClick` | `boolean` | Toggle popup on repeat trigger clicks. |
| `placement` | `"top" &#124; "bottom" &#124; "top-start" &#124; "top-end" &#124; "bottom-start" &#124; "bottom-end"` | Popup placement preference; allowed values differ by package. |
| `direction` | `"ltr" &#124; "rtl"` | Explicit LTR/RTL direction. |
| `clearable` | `boolean` | Enable clear-control convenience prop. |
| `clearSelectionOnClear` | `boolean` | Whether clear removes chosen values. |
| `clearSearchOnClear` | `boolean` | Whether clear resets query. |
| `clearAriaLabel` | `string` | Accessible label for clear button. |
| `clearIcon` | `string` | Clear text/icon content. |
| `className` | `string` | Host/wrapper class. |
| `style` | `React.CSSProperties` | Host inline style; shape differs by adapter. |
| `renderItem` | `(item: SelectItem, index: number) => React.ReactNode` | React renderer convenience; inspect precedence. |
| `customRenderer` | `(item: SelectItem, index: number) => React.ReactNode` | Framework renderer bridge for options. |
| `optionRenderer` | `(item: SelectItem, index: number, helpers: RendererHelpers) => HTMLElement` | DOM renderer returning HTMLElement; unavailable in native path. |
| `renderValue` | `(selectedItems: SelectItem[]) => React.ReactNode` | Declared only; no invocation in the supplied adapter implementation. |
| `classMap` | `{` | Map option states to classes. |
| `onChange` | `(value: string &#124; number &#124; Array<string &#124; number>, items: SelectItem[]) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onSelect` | `(item: SelectItem, index: number) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onOpen` | `() => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onClose` | `() => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onSearch` | `(query: string, results?: SelectItem[], count?: number, request?: SearchDataRequest) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onLoadMore` | `(page: number, request?: LoadMoreDataRequest) => void &#124; Promise<void>` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onClear` | `(detail: {` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onDiagnostic` | `(detail: DiagnosticEventDetail) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onDataRequestCancel` | `(detail: DataRequestCancelNotification) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onDataProjection` | `(detail: DataProjectionEventDetail) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onDataLoadingConfigError` | `(detail: DataLoadingConfigErrorDetail) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onEmptyStateChange` | `(context: EmptyStateContext &#124; null) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `trackingEnabled` | `boolean` | Enable bounded tracking. |
| `trackEvents` | `boolean` | Capture event diagnostics. |
| `trackStyling` | `boolean` | Capture style changes. |
| `trackLimitations` | `boolean` | Capture limitation records. |
| `emitDiagnostics` | `boolean` | Emit diagnostic notifications when tracking enabled. |
| `trackingMaxEntries` | `number` | Bound retained entries. |
| `limitationPolicies` | `LimitationPolicyMap` | Policy map for reported limitations. |
| `autoMitigateRuntimeModeSwitch` | `boolean` | Reset incompatible selection when mode changes. |
| `loading` | `boolean` | External busy presentation in React. |
| `creatable` | `boolean` | Declared and forwarded; no supported Core creation contract found in this snapshot. |
| `onCreate` | `(label: string) => void` | Declared only; no event binding or invocation found in this snapshot. |


## Public export and declaration reference


Reference-only excerpts from the supplied package artifact. Use the package import in application source; do not copy declaration internals into your project. Exported types may describe a wider surface than the runtime paths qualified in the supplied test evidence.

### `dist/types/index.d.ts`


```ts
/**
 * @smilodon/react
 *
 * React adapter for Smilodon Select Component
 *
 * Select component for React applications; accessibility certification is pending.
 *
 * @example
 * ```tsx
 * import { Select } from '@smilodon/react';
 *
 * function MyComponent() {
 *   const [value, setValue] = useState('');
 *
 *   return (
 *     <Select
 *       items={[
 *         { value: '1', label: 'Option 1' },
 *         { value: '2', label: 'Option 2' },
 *       ]}
 *       value={value}
 *       onChange={(newValue) => setValue(newValue as string)}
 *       searchable
 *       placeholder="Select an option..."
 *     />
 *   );
 * }
 * ```
 *
 * @packageDocumentation
 */
export { Select } from './Select.js';
export type { SelectProps, SelectComponentProps, SelectItem, SelectHandle, StyleConfig } from './Select.js';
export type { SelectEventDetail, OpenEventDetail, CloseEventDetail, SearchEventDetail, ChangeEventDetail, LoadMoreEventDetail, ErrorEventDetail, GroupedItem, DiagnosticEventDetail, LimitationPolicyMap, TrackingSnapshot, SelectCapabilitiesReport, LimitationState, GlobalSelectConfig, SelectionConfig, MultiSelectDisplayConfig, ScrollToSelectedConfig, StyleConfig as CoreStyleConfig, StyleObject, ClearControlConfig, ExpandableConfig, InfiniteScrollConfig, LoadMoreConfig, BusyBucketConfig, ServerSideConfig, TrackingConfig, LimitationsConfig, DataLoadingConfig, ResolvedDataLoadingConfig, DataLoadingConfigIssue, DataLoadingConfigValidationResult, DataLoadingConfigErrorDetail, DataRequestId, QueryGeneration, PagePosition, SearchDataRequest, LoadMoreDataRequest, DataRequest, DataRequestError, DataRequestCancelNotification, DataRequestCompletion, DataRequestCompletionResult, DataLoadingStatus, DataLoadingResourceLimit, DataLoadingStateSnapshot, DataProjectionEventDetail, SelectInstanceConfig, SelectedOptionsConfig, EmptyStateContext, EmptyStateReason, EmptyStateChangeDetail, } from '@smilodon/core';
export { configureSelect, resetSelectConfig, selectConfig } from '@smilodon/core';
//# sourceMappingURL=index.d.ts.map
```


### `dist/types/Select.d.ts`


```ts
import React from "react";
import type { GroupedItem, RendererHelpers, DiagnosticEventDetail, LimitationPolicyMap, TrackingSnapshot, SelectCapabilitiesReport, LimitationState, SelectionConfig, MultiSelectDisplayConfig, ScrollToSelectedConfig, StyleConfig as CoreStyleConfig, SelectInstanceConfig, SearchDataRequest, LoadMoreDataRequest, DataRequestCancelNotification, DataProjectionEventDetail, DataLoadingConfigErrorDetail, DataLoadingStateSnapshot, DataRequestCompletion, DataRequestCompletionResult, EmptyStateContext, ItemPresentationResolver, PresentationRefreshOptions, PresentationRefreshResult, DatasetReplacement, DatasetReplacementResult } from "@smilodon/core";
/**
 * Item type for the select component
 */
export interface SelectItem {
    value: string | number;
    label: string;
    disabled?: boolean;
    group?: string;
    [key: string]: unknown;
}
/**
 * Style configuration for internal select parts using React.CSSProperties.
 */
export type StyleConfig = {
    [K in keyof CoreStyleConfig]: K extends "classNames" ? CoreStyleConfig[K] : React.CSSProperties | undefined;
};
/**
 * Props for the Select component
 */
export interface SelectComponentProps {
    /**
     * Array of items to display. Supply immutable plain-object records; React
     * compares equivalent arrays/records by their enumerable own data. Functions
     * and non-plain metadata (for example Date, Map, or class instances) compare
     * by identity and should be memoized when used as item metadata.
     */
    items?: SelectItem[];
    /** Grouped items (alternative to flat items array) */
    groupedItems?: GroupedItem[];
    /** Customize group header rendering when groupedItems are used */
    groupHeaderRenderer?: (group: GroupedItem, index: number) => React.ReactNode;
    /** Currently selected value(s) */
    value?: string | number | Array<string | number>;
    /** Default value(s) for uncontrolled mode */
    defaultValue?: string | number | Array<string | number>;
    /** Enable multi-select mode */
    multiple?: boolean;
    /** Enable search/filter functionality */
    searchable?: boolean;
    /** Placeholder text */
    placeholder?: string;
    /** Disable the select */
    disabled?: boolean;
    /** Required field */
    required?: boolean;
    /** Error state */
    error?: boolean;
    /** Error message to display */
    errorMessage?: string;
    /** Enable infinite scroll */
    infiniteScroll?: boolean;
    /** Page size for infinite scroll */
    pageSize?: number;
    /** Enable legacy chunked rendering for large flat lists; this does not window to the viewport. */
    virtualized?: boolean;
    /** Estimated height used by the guarded viewport-windowing test path. */
    estimatedItemHeight?: number;
    /** Maximum number of selections (for multiple mode) */
    maxSelections?: number;
    /** Partial core selection config for advanced selection behavior */
    selectionConfig?: Partial<SelectionConfig>;
    /** Multi-select chip display behavior */
    multiSelectDisplay?: Partial<MultiSelectDisplayConfig>;
    /** Scroll-to-selected behavior */
    scrollToSelected?: Partial<ScrollToSelectedConfig>;
    /** Core style configuration for internal parts */
    styles?: StyleConfig;
    /** Per-instance core config, including opt-in acknowledged data loading */
    config?: SelectInstanceConfig;
    /** Custom chip and selected-option remove icon: a legacy string or React content. */
    removeButtonIcon?: React.ReactNode;
    /** Custom decorative arrow icon rendered in the native arrow slot. */
    arrowIcon?: React.ReactNode;
    /** Decorative custom icon projected into Core's native busy-bucket slot. */
    loadingIcon?: React.ReactNode;
    /** Accessible custom busy UI projected into Core's native loading-content slot. */
    loadingContent?: React.ReactNode;
    /** Render custom empty-state content while Core reports a terminal empty result. */
    emptyStateRenderer?: (context: EmptyStateContext) => React.ReactNode;
    /** Behavior overrides for visually disabled (dimmed) options */
    disabledOptionBehavior?: {
        selectable?: boolean;
        hoverable?: boolean;
        focusable?: boolean;
        closeOnClick?: boolean;
    };
    /** Show the selected-state side indicator on lightweight/custom-rendered options */
    showSelectedIndicator?: boolean;
    /** Allow repeated clicks on the trigger to toggle the dropdown open and closed */
    toggleOnTriggerClick?: boolean;
    /** Dropdown placement */
    placement?: "top" | "bottom" | "top-start" | "top-end" | "bottom-start" | "bottom-end";
    /** Text and layout direction */
    direction?: "ltr" | "rtl";
    /** Enable clear control button inside input */
    clearable?: boolean;
    /** Clear selection when clear control is clicked */
    clearSelectionOnClear?: boolean;
    /** Clear search query when clear control is clicked */
    clearSearchOnClear?: boolean;
    /** ARIA label for clear control */
    clearAriaLabel?: string;
    /** Icon text for clear control */
    clearIcon?: string;
    /** Custom CSS class name */
    className?: string;
    /** Inline styles */
    style?: React.CSSProperties;
    /** Custom item renderer */
    renderItem?: (item: SelectItem, index: number) => React.ReactNode;
    /** Custom React renderer for option content */
    customRenderer?: (item: SelectItem, index: number) => React.ReactNode;
    /** Custom option renderer (DOM). Returns an HTMLElement for full control. */
    optionRenderer?: (item: SelectItem, index: number, helpers: RendererHelpers) => HTMLElement;
    /** Custom selected value renderer */
    renderValue?: (selectedItems: SelectItem[]) => React.ReactNode;
    /**
     * Class map for overriding internal state classes.
     * Useful for Tailwind or other utility-first CSS frameworks.
     */
    classMap?: {
        selected?: string;
        active?: string;
        disabled?: string;
        [key: string]: string | undefined;
    };
    /** Called when selection changes */
    onChange?: (value: string | number | Array<string | number>, items: SelectItem[]) => void;
    /** Called when an item is selected */
    onSelect?: (item: SelectItem, index: number) => void;
    /** Called when dropdown opens */
    onOpen?: () => void;
    /** Called when dropdown closes */
    onClose?: () => void;
    /** Called when search query changes */
    onSearch?: (query: string, results?: SelectItem[], count?: number, request?: SearchDataRequest) => void;
    /** Called when more items are needed (infinite scroll) */
    onLoadMore?: (page: number, request?: LoadMoreDataRequest) => void | Promise<void>;
    /** Called when clear control is used */
    onClear?: (detail: {
        clearedSelection: boolean;
        clearedSearch: boolean;
    }) => void;
    /** Called when diagnostic tracking is emitted */
    onDiagnostic?: (detail: DiagnosticEventDetail) => void;
    /** Called when an acknowledged request is invalidated by the core */
    onDataRequestCancel?: (detail: DataRequestCancelNotification) => void;
    /** Called after an accepted data snapshot is projected or projection fails */
    onDataProjection?: (detail: DataProjectionEventDetail) => void;
    /** Called when the core rejects a data-loading config transition */
    onDataLoadingConfigError?: (detail: DataLoadingConfigErrorDetail) => void;
    /** Called when Core enters, updates, or clears its terminal empty state. */
    onEmptyStateChange?: (context: EmptyStateContext | null) => void;
    /** Enable runtime tracking */
    trackingEnabled?: boolean;
    /** Track emitted events */
    trackEvents?: boolean;
    /** Track styling changes */
    trackStyling?: boolean;
    /** Track limitations and policy changes */
    trackLimitations?: boolean;
    /** Emit diagnostic events */
    emitDiagnostics?: boolean;
    /** Max entries kept per tracking channel */
    trackingMaxEntries?: number;
    /** Limitation control policies */
    limitationPolicies?: LimitationPolicyMap;
    /** Automatically mitigate single/multi runtime switching */
    autoMitigateRuntimeModeSwitch?: boolean;
    /** Loading state for async operations */
    loading?: boolean;
    /** Enable creatable mode (allow creating new options) */
    creatable?: boolean;
    /** Called when a new option is created */
    onCreate?: (label: string) => void;
}
/** Standard DOM attributes forwarded to the underlying `enhanced-select` host element */
export type SelectProps = SelectComponentProps & Omit<React.HTMLAttributes<HTMLElement>, keyof SelectComponentProps | "dir">;
/**
 * Imperative handle for the Select component
 */
export interface SelectHandle {
    /** Focus the select input */
    focus: () => void;
    /** Open the dropdown */
    open: () => void;
    /** Close the dropdown */
    close: () => void;
    /** Get currently selected items */
    getSelectedItems: () => SelectItem[];
    /** Get currently selected values */
    getSelectedValues: () => Array<string | number>;
    /** Get the current terminal empty-state context, if any. */
    getEmptyStateContext: () => EmptyStateContext | null;
    /** Programmatically set items */
    setItems: (items: SelectItem[]) => void;
    /** Programmatically set grouped items */
    setGroupedItems: (groups: GroupedItem[]) => void;
    /**
     * Refresh the localized presentation of the currently accepted dataset
     * (acknowledged pagination only) without changing identity, order, pagination
     * or selection. Prefer this over `setItems` for locale switches. Resolves once
     * the requested revision's projection has settled.
     */
    refreshItemPresentation: (resolve: ItemPresentationResolver, options: PresentationRefreshOptions) => Promise<PresentationRefreshResult>;
    /**
     * Atomically replace the accepted dataset (acknowledged local-page only) with
     * an explicit page seed and `hasMore`. Selection is retained by identity.
     */
    replaceDataSet: (dataset: DatasetReplacement) => Promise<DatasetReplacementResult>;
    /** Clear the selection */
    clear: () => void;
    /** Clear the current search query */
    clearSearch: () => void;
    /** Set an error state message */
    setError: (message: string) => void;
    /** Clear the current error state */
    clearError: () => void;
    /** Toggle required state */
    setRequired: (required: boolean) => void;
    /** Validate the component state */
    validate: () => boolean;
    /** Runtime capability report */
    getCapabilities: () => SelectCapabilitiesReport | undefined;
    /** Known limitations report */
    getKnownLimitations: () => LimitationState[];
    /** Tracking snapshot */
    getTrackingSnapshot: () => TrackingSnapshot;
    /** Clear tracking logs */
    clearTracking: (source?: "event" | "style" | "limitation" | "all") => void;
    /** Update limitation policies */
    setLimitationPolicies: (policies: LimitationPolicyMap) => void;
    /** Update the per-instance config through the adapter's acceptance boundary */
    updateConfig: (config: SelectInstanceConfig) => void;
    /** Return the core-owned acknowledged request lifecycle snapshot */
    getDataLoadingState: () => DataLoadingStateSnapshot;
    /** Explicitly accept a host response for a core-issued request */
    completeDataRequest: (completion: DataRequestCompletion) => DataRequestCompletionResult;
}
/**
 * Smilodon Select Component for React
 *
 * A select component with the following implemented behavior groups:
 * - Single and multi-select modes
 * - Searchable with client or server-side filtering
 * - Infinite scroll and virtual scrolling for large datasets
 * - Grouped options
 * - Custom rendering
 * - Full keyboard navigation
 * - ARIA and keyboard behaviors implemented; complete accessibility certification pending
 *
 * @example
 * ```tsx
 * // Simple usage
 * <Select
 *   items={[
 *     { value: 'apple', label: 'Apple' },
 *     { value: 'banana', label: 'Banana' }
 *   ]}
 *   value="apple"
 *   onChange={(value) => console.log(value)}
 * />
 *
 * // Multi-select with search
 * <Select
 *   items={items}
 *   multiple
 *   searchable
 *   value={selectedValues}
 *   onChange={(values) => setSelectedValues(values)}
 * />
 *
 * // With grouped items
 * <Select
 *   groupedItems={[
 *     { label: 'Fruits', options: [...] },
 *     { label: 'Vegetables', options: [...] }
 *   ]}
 *   onChange={(value) => console.log(value)}
 * />
 * ```
 */
export declare const Select: React.ForwardRefExoticComponent<SelectComponentProps & Omit<React.HTMLAttributes<HTMLElement>, keyof SelectComponentProps | "dir"> & React.RefAttributes<SelectHandle>>;
//# sourceMappingURL=Select.d.ts.map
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
| `npm run build` | `vite build && tsc --declaration --emitDeclarationOnly --outDir dist/types && node scripts/cleanup-types.js` |


Run these only in the complete workspace/dependency environment expected by the package. The supplied archives are a source snapshot and selected generated artifacts, not a complete installed monorepo.

## Documentation and source references


The following links target the repository layout used by the package manifests. They reference `main` for navigation; a consumer requiring reproducibility should pin a verified commit/tag. Some older general documentation predates current adapter releases; resolve contradictions using the current source, build declarations, and scoped release evidence.


### Package sources


- [`packages/react/package.json`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/package.json)
- [Package source directory](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/src)
- [Package README](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/README.md)
- [`packages/react/COMPLETE-GUIDE.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/COMPLETE-GUIDE.md)
- [`packages/react/src/Select.tsx`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/src/Select.tsx)
- [`packages/react/src/custom-elements.d.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/src/custom-elements.d.ts)
- [`packages/react/src/index.tsx`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react/src/index.tsx)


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
