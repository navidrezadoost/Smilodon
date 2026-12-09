<div align="center">
  <img src="https://raw.githubusercontent.com/navidrezadoost/smilodon/main/.github/logo.jpg" alt="Smilodon logo" width="180" />
  <h1>@smilodon/react-native</h1>
  <p><strong>A two-entry adapter: iOS/Android use an embedded Core bundle inside a WebView, while React Native Web uses the browser custom element. The two paths have different imperative and type contracts.</strong></p>
  <p><a href="https://www.npmjs.com/package/@smilodon/react-native"><img alt="npm package" src="https://img.shields.io/npm/v/@smilodon/react-native" /></a> <a href="https://github.com/navidrezadoost/smilodon"><img alt="GitHub repository" src="https://img.shields.io/github/stars/navidrezadoost/smilodon" /></a> <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-blue" /></p>
  <p><a href="https://navidrezadoost.github.io/Smilodon/">Live documentation</a> · <a href="https://github.com/navidrezadoost/smilodon/issues">Issues</a> · <a href="https://github.com/navidrezadoost/smilodon">Repository</a></p>
</div>

# @smilodon/react-native — Consumer manual

**Source snapshot:** `1.10.0` (from the supplied `packages/react-native/package.json`). This is a source-based manual, not a live npm registry report. The dynamic npm badge may show a different published version. Examples are either focused snippets, self-contained application examples, or explicitly labeled simulations. The new examples have been statically reviewed against source and declarations, not executed in each consumer runtime.

> **Important:** API existence, implementation, automated qualification, and manual accessibility certification are distinct. Read the capability and limitation sections before making production guarantees.

## Contents

- [Package contract and installation](#package-contract-and-installation)
- [Capability and ownership map](#capability-and-ownership-map)
- [Quick start](#quick-start)
- [Selection and interaction recipes](#selection-and-interaction-recipes)
- [Grouping and stable identity](#grouping-and-stable-identity)
- [Host-owned legacy search and pagination](#host-owned-legacy-search-and-pagination)
- [Platform-specific engineering guide](#platform-specific-engineering-guide)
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
| Package | `@smilodon/react-native` |
| Source version | `1.10.0` |
| License | `MIT` |
| Repository directory | `packages/react-native` |
| Runtime entry | `./dist/index.js` |
| Type entry | `./dist/index.d.ts` |


### Peer dependencies


| Peer | Declared range |
| --- | --- |
| `@smilodon/core` | `^1.10.0` |
| `react` | `>=18.2.0` |
| `react-native` | `>=0.74.0` |
| `react-native-webview` | `>=13.12.0` |


Install in an existing framework project whose framework peers already meet the ranges above. For an exact snapshot test, use artifacts built from the supplied source rather than assuming every manifest version is already on npm.


```sh
npm install @smilodon/core @smilodon/react-native react-native-webview
```


**Export map from package metadata:**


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


Keep package imports at documented export paths; do not import `dist` internals. Use `import type` for TypeScript-only contracts.


For Expo, use the Expo-compatible version of `react-native-webview` (for example via `npx expo install react-native-webview`); for bare iOS/Android, integrate the native dependency with your app build. Test the actual Metro conditional entry and the WebView binary.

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
| Custom option rendering | No native JSX/DOM renderer bridge exposed |
| Custom loading and empty state | Not exposed as adapter-specific slots/props |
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
    "multiSelectTarget": "first",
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
    "mode": "single",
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
    "mode": "single",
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
    "mode": "single",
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
    "policies": {
      "runtimeModeSwitching": {
        "mode": "default"
      }
    },
    "autoMitigateRuntimeModeSwitch": true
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
import { Select } from '@smilodon/react-native';
import { View, Button, Text } from 'react-native';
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
  return <View>
    <Select items={items} searchable infiniteScroll pageSize={20}
      onSearch={q => source.current?.search(q)}
      onLoadMore={() => { void source.current?.next(); }} />
    <Button title="More" onPress={() => { void source.current?.next(); }} />
    <Text>{error}</Text>
  </View>;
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


## Platform-specific engineering guide

### Bridge versus web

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

### Device-aware layout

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

### Imperative commands with host-controlled selection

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

### Serialized configuration rules

Send plain data, including strings, numbers, booleans, arrays and objects. A callback such as `serverSide.fetchSelectedItems` is not transported as an executable function via `JSON.stringify`. Keep network requests and token management in the React Native application, not injected script strings. Keep the WebView navigation/content policy restrictive in your overall application. Review the adapter's actual bridge, generated bundle provenance and mobile app threat model before release.

### Native release acceptance matrix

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


## Advanced data-protocol boundary


The shared Core supports acknowledged data loading, but this adapter does not publish the same request/completion facade as Core or React. Use the legacy host-owned wiring above. Do not claim passing `dataLoading` inside generic config is a supported full adapter integration; use a deliberately owned browser Core element if you need that contract.

## Additional framework-specific examples


The following package-authored excerpts are retained for consumer implementation details. Historical issue/version mentions describe introduction history, not the installed or currently published version. The declared props and current capability notes in this manual take precedence. Primitive arrays may be normalized at runtime, but typed wrappers declare record arrays; map primitive values to `{ value, label }` for strict TypeScript.

### Architecture

#### Native path

On iOS and Android, the adapter:

1. embeds the built core bundle into an HTML document,
2. loads that document inside `WebView`,
3. synchronizes items, value, config, and styling through a bridge payload,
4. forwards events like `change`, `search`, `open`, `close`, `clear`, and `diagnostic` back to React Native.

#### Web path

On web, the adapter:

- loads the core custom element bundle directly,
- creates an `enhanced-select` element in the DOM,
- forwards props through `updateConfig()`, `setItems()`, and `setSelectedValues()`,
- exposes additional DOM-backed imperative methods beyond the native WebView handle (listed below).

### Important props

#### Data and selection

- `items`
- `groupedItems`
- `value`
- `defaultValue`
- `multiple`
- `maxSelections`

#### Interaction

- `searchable`
- `direction`
- `clearable`
- `clearSelectionOnClear`
- `clearSearchOnClear`
- `clearAriaLabel`
- `clearIcon`
- `infiniteScroll`
- `pageSize`
- `virtualized`
- `disabledOptionBehavior`
- `showSelectedIndicator`

The `virtualized` prop enables legacy incremental chunk rendering for large flat lists. It does not window rows to the viewport or guarantee bounded mounted DOM. Guarded viewport-windowing remains private and is not approved for production.

#### Clear control visibility

The shared core is intended not to reserve an empty action area for `clearable`. The control appears only when an enabled target—a selected value or search query—can be cleared, and the input/arrow layout returns to normal afterward. This behavior is implemented by the common runtime; exhaustive native WebView versus React Native Web parity for all selection, direction, and timing combinations has not been certified.

```tsx
<Select
	items={items}
	value={value}
	onChange={setValue}
	searchable
	clearable
	clearSelectionOnClear
	clearSearchOnClear
	onClear={({ clearedSelection, clearedSearch }) => {
		console.log({ clearedSelection, clearedSearch })
	}}
/>
```

For an always-present disabled-when-empty action, pass `config={{ clearControl: { hideWhenEmpty: false } }}`. On web, style it with `::part(clear-button)`, `::part(clear-icon)`, and `--select-clear-*` tokens rather than permanent padding.

Example:

```tsx
<Select
	items={items}
	direction="rtl"
	removeButtonIcon="−"
	disabledOptionBehavior={{ hoverable: true, focusable: true, selectable: false }}
	showSelectedIndicator={false}
/>
```

### Core config parity

The React Native adapter accepts the same major runtime behavior groups as the shared core through adapter props and the full `config` prop.

#### Supported advanced config props

- `selectionConfig`
- `multiSelectDisplay`
- `scrollToSelected`
- `styles`
- `config`

These configuration groups are sent in the native bridge payload and forwarded through `updateConfig()` on React Native Web. Their presence in both type paths is not proof that all advanced behaviors are equivalent across platforms.

The shared type now includes partial `selectedOptions` and `scrollToSelected` updates. The native adapter forwards its config through the WebView bridge to embedded Core; this code path has not been qualified on an Android device or iOS runtime. See the [selected-options projection and adapter qualification record](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/SELECTED-OPTIONS-PROJECTION.md). Do not treat this type/bridge inspection as native runtime certification.

This describes the current source worktree and is not a published-package or native-runtime support guarantee.

#### Example: multi-select chip layout and icon styling

```tsx
<Select
	items={items}
	value={value}
	onChange={setValue}
	multiple
	searchable
	multiSelectDisplay={{
		mode: 'horizontal',
		maxHeight: '56px',
		overflowX: 'auto',
		overflowY: 'hidden',
		dragScroll: true,
	}}
	selectionConfig={{
		closeOnSelect: false,
		toggleOnTriggerClick: true,
	}}
	styles={{
		badgeRemoveIcon: {
			color: '#dc2626',
			transform: 'scale(1.1)',
		},
	}}
	removeButtonIcon="−"
	selectStyle={{
		'--select-badge-bg': '#eff6ff',
		'--select-badge-remove-icon-font-size': '14px',
	}}
/>
```

#### Example: full `config` prop

```tsx
<Select
	items={items}
	multiple
	config={{
		dropdownPlacement: { mode: 'auto' },
		scrollToSelected: {
			enabled: true,
			multiSelectTarget: 'last',
		},
		multiSelectDisplay: {
			mode: 'vertical',
			maxHeight: '120px',
		},
		selection: {
			allowDeselect: true,
			closeOnSelect: false,
		},
		styles: {
			badge: {
				background: '#eff6ff',
				border: '1px solid #bfdbfe',
				color: '#1d4ed8',
			},
			badgeRemoveIcon: {
				color: '#1d4ed8',
			},
		},
	}}
/>
```

#### Global defaults note

For React Native, prefer per-instance `config` and convenience props. The native implementation runs inside its own embedded runtime, so app-level `configureSelect()` globals are not the recommended integration point here.

#### Native layout control

- `collapsedHeight`
- `expandedHeight`
- `containerStyle`
- `selectStyle`

`containerStyle` uses React Native layout/style semantics for the host view. `selectStyle` is a separate map of CSS properties forwarded into the embedded select element and is the main place to set Smilodon CSS variables. These are different styling systems and should not be expected to accept the same values.

```tsx
<Select
	items={items}
	selectStyle={{
		'--select-accent': '#2563eb',
		'--select-border-focus': '#2563eb',
		'--select-input-min-height': '52px',
	}}
/>
```

### Imperative handle

Native WebView and React Native Web expose different handles. The following table reflects the current source interfaces; method availability is not a certification of equal runtime behavior.

| Method | Native WebView | React Native Web |
| --- | --- | --- |
| `open()`, `close()` | Yes | Yes |
| `clear()`, `clearSearch()` | Yes | Yes |
| `setItems()`, `setGroupedItems()`, `setValue()` | Yes | Yes |
| `updateConfig()` | Yes | Yes |
| `getSelectedItems()`, `getSelectedValues()` | Not exposed | Yes |
| `setError()`, `clearError()` | Not exposed | Yes |
| `setRequired()`, `validate()` | Not exposed | Yes |

Do not assume browser DOM capabilities are available from the native WebView handle. The common native/Web imperative methods are:

- `open()`
- `close()`
- `clear()`
- `clearSearch()`
- `setItems()`
- `setGroupedItems()`
- `setValue()`
- `updateConfig()`

```tsx
import { useRef } from 'react'
import { Button } from 'react-native'
import { Select, type SelectHandle } from '@smilodon/react-native'

const ref = useRef<SelectHandle>(null)

<>
	<Select ref={ref} items={items} />
	<Button title="Open" onPress={() => ref.current?.open()} />
	<Button title="Clear Search" onPress={() => ref.current?.clearSearch()} />
</>
```

React Native Web additionally benefits from the underlying DOM runtime. It exposes the extra handle methods in the table below, but web-adapter behavior parity is not implied by the common props alone.

### Events

The adapter implements forwarding of the core event model into React Native callbacks:

- `onChange`
- `onSelect`
- `onOpen`
- `onClose`
- `onSearch`
- `onLoadMore`
- `onCreate`
- `onClear`
- `onDiagnostic`

For controlled usage, `onChange` is the main callback to mirror back into state. Event ordering, bridge latency, error behavior, and timing have not been fully platform-certified as identical.

### Grouped items

Use `groupedItems` when you want native and web targets to render stable category sections.

```tsx
<Select
	groupedItems={[
		{
			label: 'Frontend',
			options: [
				{ value: 'react', label: 'React' },
				{ value: 'solid', label: 'SolidJS' },
			],
		},
		{
			label: 'Mobile',
			options: [
				{ value: 'ios', label: 'iOS' },
				{ value: 'android', label: 'Android' },
			],
		},
	]}
	multiple
/>
```

### Diagnostics and tracking

The React Native adapter forwards the core tracking switches:

- `trackingEnabled`
- `trackEvents`
- `trackStyling`
- `trackLimitations`
- `emitDiagnostics`
- `trackingMaxEntries`
- `limitationPolicies`
- `autoMitigateRuntimeModeSwitch`

Use these when you need runtime observability during QA or production debugging.

### Practical limitations

- Native rendering depends on `WebView`, so your UX and performance characteristics are still ultimately powered by an embedded web runtime.
- `selectStyle` customizes the internal select through CSS variables, not React Native style props.
- Browser-only DOM hooks should not be assumed from native code; use the exported handle and callbacks instead.
- The Phase 4 browser matrix does not exercise iOS/Android WebView or assistive technology; no native or React Native Web accessibility parity claim is made here.

### Issue #90 busy-bucket compatibility boundary

The Core loading slots are a browser custom-element feature. `@smilodon/react-native` does not currently expose `loadingIcon` or `loadingContent` props through either its native WebView bridge or its React Native Web path. Do not infer React web adapter parity from the shared Core bundle. Native loading presentation remains a separate design and qualification decision; this package is not part of the Issue #90 web release.

### Installation & Setup

#### Installation

```bash
npm install @smilodon/react-native react-native-webview
```

#### Peer dependencies

The adapter expects:

- `react >= 18.2.0`
- `react-native >= 0.74.0`
- `react-native-webview >= 13.12.0`

#### Expo / bare workflow notes

The adapter can fit both Expo and bare React Native projects as long as `react-native-webview` is available in the app runtime.

Use it when you want:

- one select abstraction for mobile and web targets
- Smilodon behavior parity in a React Native product
- WebView-backed native behavior with a matching web implementation
- access to the same grouping, diagnostics, and limitation-policy model used in the rest of the ecosystem

#### Installation checklist

1. install `@smilodon/react-native`
2. install `react-native-webview`
3. ensure your platform setup supports WebView
4. keep CSS-token customization inside `selectStyle`
5. test both native and web targets when your product ships cross-platform

---

### Controlled and Uncontrolled Modes

#### Controlled mode

Use controlled mode when React state should own the selected value.

```tsx
const [value, setValue] = useState<string | number>('')

<Select
  items={items}
  value={value}
  onChange={(next) => setValue(next as string)}
/>
```

Use controlled mode for:

- form state integration
- navigation or screen-state synchronization
- analytics and logging
- multi-component coordination

#### Uncontrolled mode

Use uncontrolled mode when you only need an initial value.

```tsx
<Select
  items={items}
  defaultValue="android"
  searchable
/>
```

Use uncontrolled mode for:

- simple standalone screens
- drop-in admin tools
- quick prototypes where external state ownership is unnecessary

---

### Styling the Native and Web Implementations

#### Important concept

`containerStyle` styles the outer React Native wrapper.

`selectStyle` styles the internal Smilodon runtime through CSS variables.

This distinction is critical.

#### Outer React Native wrapper

```tsx
<Select
  items={items}
  containerStyle={{
    marginTop: 16,
    marginBottom: 24,
  }}
/>
```

#### Internal runtime style tokens

```tsx
<Select
  items={items}
  selectStyle={{
    '--select-accent': '#7c3aed',
    '--select-border-focus': '#7c3aed',
    '--select-input-min-height': '56px',
    '--select-badge-bg': 'linear-gradient(135deg, #7c3aed 0%, #8b5cf6 100%)',
  }}
/>
```

#### Styling guidance

- use `containerStyle` for layout in React Native space
- use `selectStyle` for the internal select appearance
- keep token names aligned with the shared styling docs
- avoid expecting React Native style props to affect the internal HTML runtime directly

Reference docs:

- [../../docs/STYLING.md](https://github.com/navidrezadoost/smilodon/blob/main/docs/STYLING.md)
- [../../docs/STYLING-TOKENS.md](https://github.com/navidrezadoost/smilodon/blob/main/docs/STYLING-TOKENS.md)

---

### React Native Web Notes

On web, the adapter mounts the real `enhanced-select` runtime directly.

That means:

- browser behavior is closer to the web adapters than the native WebView path
- the public API remains aligned with the native path
- `selectStyle` still uses CSS variables, which is natural on web as well

Use React Native Web when you want:

- one component API for web and mobile
- shared selection logic across platforms
- a gradual path from web to native screens

---

### Advanced Patterns

#### 1. Remote search

```tsx
<Select
  items={items}
  searchable
  onSearch={async (query) => {
    const next = await fetchItems(query)
    setItems(next)
  }}
/>
```

#### 2. Screen-size-aware expanded height

```tsx
import { Dimensions } from 'react-native'

const screenHeight = Dimensions.get('window').height

<Select
  items={items}
  collapsedHeight={64}
  expandedHeight={Math.min(420, Math.round(screenHeight * 0.5))}
/>
```

#### 3. Diagnostics-enabled admin workflow

```tsx
<Select
  items={items}
  trackingEnabled
  emitDiagnostics
  limitationPolicies={{
    runtimeModeSwitching: { mode: 'strict' },
  }}
/>
```

---

### Troubleshooting

#### Nothing renders on native

Check that:

- `react-native-webview` is installed
- your app runtime supports WebView correctly
- the surrounding view gives the component enough visible space

#### Styling does not change

Check that:

- you are using `selectStyle`, not just `containerStyle`
- the token names are valid Smilodon CSS variables
- style values are strings such as `'52px'`, not raw numbers for CSS-only tokens

#### Selection does not update

Check that:

- controlled mode writes back the next value from `onChange`
- multi-select values are arrays
- your screen state is not resetting the value on every render

#### Dropdown height feels wrong

Check that:

- `collapsedHeight` is large enough for the closed control
- `expandedHeight` is large enough for your expected list usage
- the parent layout is not clipping the wrapper unexpectedly

#### Diagnostics do not appear

Check that:

- `trackingEnabled` is true
- `emitDiagnostics` is true
- `onDiagnostic` is provided

---

## Styling and design-system integration

The internal component uses Shadow DOM. Ordinary document selectors cannot arbitrarily traverse it. Use inherited CSS custom properties first, exported parts for structural styling, and `config.styles` for per-instance overrides.

On native, the HTML document lives in a separate WebView. Pass string-valued custom properties through `selectStyle`; native `containerStyle` styles the outer native layout only. Browser CSS selectors, `::part()` and application stylesheets are **web-only**, not a way to reach the mobile WebView. The tables below describe Core tokens: the embedded bundle and each platform must be verified independently.
### Styling layers

| Layer | Scope | Recommended use |
| --- | --- | --- |
| Outer layout | Application / native wrapper | Width, margin, grid, screen layout |
| CSS tokens | Core host | Palette, spacing, typography, states and motion |
| `config.styles` | Component instance | Part-specific runtime style objects |
| Exported Shadow parts | Browser stylesheet | Internal structural customization |
| Renderer/slot | Supported adapter surface | Custom option content or state content |

### Theme switching in React Native

The native bridge accepts CSS custom properties as strings. Supply every theme-dependent value when changing themes; simply omitting a previous override is not a reliable reset because the bridge sets the provided entries individually.

```tsx
import { useColorScheme } from 'react-native';
import { Select } from '@smilodon/react-native';

export function ThemedCatalog() {
  const dark = useColorScheme() === 'dark';
  const items = [{ value: 'a', label: 'Alpha' }];
  return <Select items={items} selectStyle={{
    '--select-surface': dark ? '#172033' : '#ffffff',
    '--select-dropdown-bg': dark ? '#172033' : '#ffffff',
    '--select-text': dark ? '#f1f5f9' : '#172033',
    '--select-border': dark ? '#64748b' : '#cbd5e1',
    '--select-accent': dark ? '#a5b4fc' : '#4338ca',
  }} />;
}
```

This is an explicit palette override, not a native WebView dark-mode API. Verify the embedded Core version, selection contrast and the behavior of an already open dropdown on both platforms. Functions in config or renderer objects cannot be transported as callable functions through the JSON native bridge.

### Design recipes

#### Neutral enterprise palette


```tsx
<Select items={items}
  selectStyle={{
  "--select-accent": "#2454a6",
  "--select-surface": "#ffffff",
  "--select-text": "#1f2937",
  "--select-border": "#cbd5e1",
  "--select-border-focus": "#2454a6",
  "--select-radius-md": "8px"
}}
/>
```

**Verification:** Check resting and focused contrast on light surfaces.

#### Compact table filter


```tsx
<Select items={items}
  selectStyle={{
  "--select-input-padding": "6px 10px",
  "--select-option-padding": "6px 10px",
  "--select-badge-min-height": "22px",
  "--select-badge-font-size": "12px",
  "--select-option-font-size": "13px"
}}
/>
```

**Verification:** Check pointer target sizes; do not make a touch control too small.

#### Large touch-friendly field


```tsx
<Select items={items}
  selectStyle={{
  "--select-input-min-height": "48px",
  "--select-input-font-size": "16px",
  "--select-badge-remove-size": "24px"
}}
/>
```

**Verification:** Test touch selection and chip removal without accidental dismissal.

#### Focus and high contrast


```tsx
<Select items={items}
  selectStyle={{
  "--select-border-focus": "#1d4ed8",
  "--select-shadow-focus": "0 0 0 3px rgba(29,78,216,.25)",
  "--select-option-active-bg": "#dbeafe",
  "--select-option-active-color": "#172554"
}}
/>
```

**Verification:** Navigate with keyboard; inspect focus visibility, selected contrast and high-contrast OS mode.

#### Chip pill system


```tsx
<Select items={items}
  selectStyle={{
  "--select-badge-bg": "#e0e7ff",
  "--select-badge-color": "#312e81",
  "--select-badge-border": "1px solid #a5b4fc",
  "--select-badge-border-radius": "999px",
  "--select-badge-gap": "8px",
  "--select-badge-padding": "5px 10px"
}}
/>
```

**Verification:** Select several long labels and verify clipping and accessible removal.

#### Rectangular tag system


```tsx
<Select items={items}
  selectStyle={{
  "--select-badge-border-radius": "4px",
  "--select-badge-bg": "#f1f5f9",
  "--select-badge-color": "#0f172a",
  "--select-badge-border": "1px solid #cbd5e1",
  "--select-badge-shadow": "none"
}}
/>
```

**Verification:** Inspect pressed, hover and active states; keep text readable.

#### Chip microinteractions


```tsx
<Select items={items}
  selectStyle={{
  "--select-badge-hover-transform": "none",
  "--select-badge-active-transform": "none",
  "--select-badge-enter-animation": "none",
  "--select-badge-exit-animation": "none",
  "--select-badge-hover-bg": "#c7d2fe"
}}
/>
```

**Verification:** Add/remove at both ends of a horizontal chip list; validate reduced-motion.

#### Dropdown elevation and bounds


```tsx
<Select items={items}
  selectStyle={{
  "--select-dropdown-bg": "#ffffff",
  "--select-dropdown-border": "1px solid #94a3b8",
  "--select-dropdown-border-radius": "12px",
  "--select-dropdown-shadow": "0 12px 30px rgba(15,23,42,.16)",
  "--select-dropdown-max-height": "300px"
}}
/>
```

**Verification:** Inspect top/bottom placement and ancestors with overflow constraints.

#### Selected option emphasis


```tsx
<Select items={items}
  selectStyle={{
  "--select-option-selected-bg": "#dbeafe",
  "--select-option-selected-color": "#172554",
  "--select-option-hover-bg": "#f1f5f9",
  "--select-option-active-bg": "#bfdbfe"
}}
/>
```

**Verification:** Compare selected-only, active-only and selected+active cases.

#### Group header hierarchy


```tsx
<Select items={items}
  selectStyle={{
  "--select-group-header-bg": "#f1f5f9",
  "--select-group-header-color": "#334155",
  "--select-group-header-font-size": "12px",
  "--select-group-header-text-align": "start"
}}
/>
```

**Verification:** Verify group headers are not selectable and retain grouping after selected-first ordering.

#### Centered input and rows


```tsx
<Select items={items}
  selectStyle={{
  "--select-input-text-align": "center",
  "--select-option-text-align": "center",
  "--select-group-header-text-align": "center",
  "--select-input-justify-content": "center"
}}
/>
```

**Verification:** Check the closed selection, open options and wrapped chips.

#### Quiet animation


```tsx
<Select items={items}
  selectStyle={{
  "--select-transition-fast": "0ms",
  "--select-transition-smooth": "0ms",
  "--select-transition-bounce": "0ms",
  "--select-badge-enter-animation": "none",
  "--select-badge-exit-animation": "none"
}}
/>
```

**Verification:** Open and close repeatedly; ensure motion reduction does not leave hidden hit targets.

#### Clear control affordance


```tsx
<Select items={items}
  selectStyle={{
  "--select-clear-button-size": "28px",
  "--select-clear-button-color": "#334155",
  "--select-clear-button-hover-color": "#991b1b"
}}
/>
```

**Verification:** Test with only search, only selection, both and neither.

#### Muted empty state


```tsx
<Select items={items}
  selectStyle={{
  "--select-empty-color": "#475569",
  "--select-searching-color": "#334155"
}}
/>
```

**Verification:** Verify that empty and pending are distinguishable; do not use color alone.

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


```tsx
<Select items={items}
  selectStyle={{
  "--select-width": "100%",
  "--select-height": "auto",
  "--select-primary": "#1a1a2e",
  "--select-primary-light": "#16213e",
  "--select-accent": "#0f3460",
  "--select-accent-hover": "#e94560",
  "--select-surface": "#ffffff",
  "--select-surface-elevated": "#fafbfc",
  "--select-border": "#e1e5eb",
  "--select-border-focus": "#0f3460",
  "--select-text": "#1a1a2e",
  "--select-text-muted": "#6b7280",
  "--select-text-placeholder": "#9ca3af",
  "--select-shadow-sm": "0 1px 2px rgba(0, 0, 0, 0.04)",
  "--select-shadow-md": "0 4px 12px rgba(0, 0, 0, 0.08)",
  "--select-shadow-lg": "0 8px 24px rgba(0, 0, 0, 0.12)",
  "--select-shadow-focus": "0 0 0 3px rgba(15, 52, 96, 0.12)",
  "--select-radius-sm": "6px",
  "--select-radius-md": "10px",
  "--select-radius-lg": "14px",
  "--select-transition-fast": "150ms cubic-bezier(0.4, 0, 0.2, 1)",
  "--select-transition-smooth": "250ms cubic-bezier(0.4, 0, 0.2, 1)",
  "--select-transition-bounce": "350ms cubic-bezier(0.34, 1.56, 0.64, 1)"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Selection badges / chips — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-badge-gap": "6px",
  "--select-badge-width": "auto",
  "--select-badge-min-width": "0",
  "--select-badge-height": "auto",
  "--select-badge-min-height": "26px",
  "--select-badge-padding": "4px 10px 4px 12px",
  "--select-badge-margin": "3px",
  "--select-badge-color": "#ffffff",
  "--select-badge-border": "none",
  "--select-badge-border-radius": "999px",
  "--select-badge-font-size": "13px",
  "--select-badge-font-weight": "500",
  "--select-badge-line-height": "1.2",
  "--select-badge-letter-spacing": "0.01em",
  "--select-badge-max-width": "100%",
  "--select-badge-animation": "badgeEnter 300ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards",
  "--select-badge-exit-animation": "none",
  "--select-badge-enter-from-opacity": "0",
  "--select-badge-enter-from-transform": "scale(0.8) translateY(-4px)",
  "--select-badge-enter-to-opacity": "1",
  "--select-badge-enter-to-transform": "scale(1) translateY(0)",
  "--select-badge-exit-from-opacity": "1",
  "--select-badge-exit-from-transform": "scale(1) translateY(0)",
  "--select-badge-exit-to-opacity": "0",
  "--select-badge-exit-to-transform": "scale(0.8) translateY(-4px)",
  "--select-badge-hover-transform": "scale(1.02)",
  "--select-badge-active-transform": "scale(0.98)",
  "--select-badge-label-color": "inherit",
  "--select-badge-label-font-size": "inherit",
  "--select-badge-label-font-weight": "inherit",
  "--select-badge-label-letter-spacing": "inherit",
  "--select-badge-label-text-align": "start"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Badge remove control — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-badge-remove-size": "18px",
  "--select-badge-remove-icon-size": "10px",
  "--select-badge-remove-margin-left": "2px",
  "--select-badge-remove-bg": "rgba(255, 255, 255, 0.2)",
  "--select-badge-remove-border": "none",
  "--select-badge-remove-radius": "50%",
  "--select-badge-remove-color": "#ffffff",
  "--select-badge-remove-font-size": "11px",
  "--select-badge-remove-font-weight": "600",
  "--select-badge-remove-hover-bg": "rgba(233, 69, 96, 0.9)",
  "--select-badge-remove-hover-shadow": "none",
  "--select-badge-remove-hover-transform": "scale(1.15) rotate(90deg)",
  "--select-badge-remove-focus-outline": "2px solid rgba(255, 255, 255, 0.5)",
  "--select-badge-remove-focus-offset": "1px",
  "--select-badge-remove-active-transform": "scale(0.95) rotate(90deg)"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Input shell and text field — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-input-gap": "6px",
  "--select-input-padding": "10px 52px 10px 14px",
  "--select-input-padding-with-clear": "10px 84px 10px 14px",
  "--select-input-height": "auto",
  "--select-input-min-height": "48px",
  "--select-input-max-height": "160px",
  "--select-input-overflow-y": "auto",
  "--select-input-width": "100%",
  "--select-input-min-width": "0",
  "--select-multi-input-min-width": "96px",
  "--select-multi-input-max-height": "160px",
  "--select-multi-input-overflow-y": "auto",
  "--select-multi-input-horizontal-padding-block": "0px",
  "--select-multi-separator-inset-block": "10px",
  "--select-input-align-items": "center",
  "--select-input-align-content": "center",
  "--select-input-align-self": "center",
  "--select-input-text-align": "start",
  "--select-input-padding-rtl": "10px 14px 10px 52px",
  "--select-input-padding-with-clear-rtl": "10px 14px 10px 84px",
  "--select-input-field-padding": "0",
  "--select-input-font-size": "15px",
  "--select-input-font-family": "inherit",
  "--select-input-line-height": "1.5",
  "--select-input-font-weight": "450",
  "--select-input-letter-spacing": "0.01em",
  "--select-disabled-bg": "#f5f5f5",
  "--select-input-disabled-opacity": "0.6"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Arrow, separator, and clear control — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-separator-width": "1px",
  "--select-separator-height": "50%",
  "--select-separator-opacity": "0.6",
  "--select-separator-active-opacity": "1",
  "--select-arrow-width": "42px",
  "--select-arrow-height": "auto",
  "--select-dropdown-arrow-container-padding": "0",
  "--select-input-padding-rtl-flow": "10px 14px 10px 10px",
  "--select-input-padding-with-clear-rtl-flow": "10px 14px 10px 14px",
  "--select-arrow-size": "18px",
  "--select-arrow-stroke-width": "1.5",
  "--select-arrow-hover-bg": "rgba(15, 52, 96, 0.05)",
  "--select-arrow-open-transform": "rotate(180deg)",
  "--select-arrow-right-with-clear": "34px",
  "--select-clear-button-right": "8px",
  "--select-clear-button-size": "26px",
  "--select-clear-button-border": "none",
  "--select-clear-button-radius": "50%",
  "--select-clear-button-bg": "transparent",
  "--select-clear-button-hover-bg": "rgba(233, 69, 96, 0.1)",
  "--select-clear-button-hover-transform": "translateY(-50%) scale(1.1)",
  "--select-clear-button-active-transform": "translateY(-50%) scale(0.95)",
  "--select-clear-button-focus-offset": "2px",
  "--select-clear-icon-size": "14px"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Dropdown and scrolling surface — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-host-z-index": "auto",
  "--select-dropdown-top": "calc(100% + 6px)",
  "--select-dropdown-bottom": "calc(100% + 6px)",
  "--select-dropdown-max-height": "320px",
  "--select-dropdown-border-width": "1px",
  "--select-dropdown-padding": "6px",
  "--select-dropdown-z-index": "1000",
  "--select-dropdown-animation": "dropdownEnter 200ms cubic-bezier(0.4, 0, 0.2, 1) forwards",
  "--select-dropdown-enter-from-opacity": "0",
  "--select-dropdown-enter-from-transform": "translateY(-8px) scale(0.98)",
  "--select-dropdown-top-enter-from-transform": "translateY(8px) scale(0.98)",
  "--select-dropdown-enter-to-opacity": "1",
  "--select-dropdown-enter-to-transform": "translateY(0) scale(1)",
  "--select-options-max-height": "320px",
  "--select-options-padding": "6px",
  "--select-scrollbar-width": "6px",
  "--select-scrollbar-thumb-radius": "3px"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Group headers and options — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-group-header-padding": "10px 12px 6px",
  "--select-group-header-margin": "0",
  "--select-group-header-weight": "600",
  "--select-group-header-bg": "transparent",
  "--select-group-header-text-align": "start",
  "--select-group-header-z-index": "100",
  "--select-group-header-font-size": "11px",
  "--select-group-header-letter-spacing": "0.08em",
  "--select-group-header-border": "none",
  "--select-group-header-border-bottom": "none",
  "--select-group-header-border-radius": "0",
  "--select-group-header-shadow": "none",
  "--select-group-header-separator-margin-top": "8px",
  "--select-group-header-separator-padding-top": "14px",
  "--select-option-padding": "10px 14px",
  "--select-option-margin": "2px 0",
  "--select-option-bg": "transparent",
  "--select-option-border": "none",
  "--select-option-font-size": "14px",
  "--select-option-font-weight": "450",
  "--select-option-line-height": "1.5",
  "--select-option-text-align": "start",
  "--select-option-z-index": "auto",
  "--select-option-hover-transform": "translateX(2px)",
  "--select-option-active-outline": "2px solid rgba(15, 52, 96, 0.3)",
  "--select-option-active-outline-offset": "-2px",
  "--select-option-active-shadow": "none",
  "--select-option-active-transform": "none",
  "--select-option-selected-bg": "linear-gradient(135deg, rgba(15, 52, 96, 0.08) 0%, rgba(15, 52, 96, 0.04) 100%)",
  "--select-option-selected-weight": "550",
  "--select-option-selected-hover-bg": "linear-gradient(135deg, rgba(15, 52, 96, 0.12) 0%, rgba(15, 52, 96, 0.06) 100%)",
  "--select-option-selected-active-outline": "2px solid rgba(15, 52, 96, 0.4)",
  "--select-option-selected-active-outline-offset": "-2px",
  "--select-option-pressed-bg": "rgba(15, 52, 96, 0.08)",
  "--select-option-pressed-transform": "translateX(2px) scale(0.99)",
  "--select-option-selected-pressed-transform": "scale(0.99)",
  "--select-option-disabled-opacity": "0.5"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Selected indicator stripe — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-option-selected-indicator-left": "0",
  "--select-option-selected-indicator-top": "50%",
  "--select-option-selected-indicator-transform": "translateY(-50%)",
  "--select-option-selected-indicator-width": "3px",
  "--select-option-selected-indicator-height": "60%",
  "--select-option-selected-indicator-radius": "0 2px 2px 0",
  "--select-option-selected-indicator-radius-rtl": "2px 0 0 2px",
  "--select-option-selected-indicator-animation": "selectedIndicator 200ms cubic-bezier(0.34, 1.56, 0.64, 1) forwards",
  "--select-option-selected-indicator-from-height": "0",
  "--select-option-selected-indicator-to-height": "60%",
  "--select-option-selected-indicator-from-opacity": "0",
  "--select-option-selected-indicator-to-opacity": "1"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Buttons and feedback states — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-load-more-padding": "12px",
  "--select-button-padding": "10px 20px",
  "--select-button-bg": "transparent",
  "--select-button-font-size": "13px",
  "--select-button-font-weight": "550",
  "--select-button-letter-spacing": "0.02em",
  "--select-button-hover-transform": "translateY(-1px)",
  "--select-button-active-transform": "translateY(0) scale(0.98)",
  "--select-button-disabled-opacity": "0.5",
  "--select-busy-padding": "20px",
  "--select-busy-bg": "transparent",
  "--select-busy-font-size": "13px",
  "--select-loader-text-align": "center",
  "--select-loader-align-items": "center",
  "--select-loader-justify-content": "center",
  "--select-spinner-size": "22px",
  "--select-spinner-animation": "spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite",
  "--select-empty-padding": "32px 24px",
  "--select-empty-font-size": "14px",
  "--select-empty-bg": "transparent",
  "--select-empty-gap": "8px",
  "--select-searching-padding": "32px 24px",
  "--select-searching-font-size": "14px",
  "--select-searching-bg": "transparent",
  "--select-searching-gap": "8px",
  "--select-searching-spinner-size": "24px"
}}
/>
```

Apply the set in isolation, then inspect computed styles and keyboard/pointer behavior. Prefer a small subset in your production theme.

#### Error, accessibility, and motion — explicit override set


```tsx
<Select items={items}
  selectStyle={{
  "--select-error-border": "#e94560",
  "--select-error-shadow": "rgba(233, 69, 96, 0.15)",
  "--select-reduced-motion-duration": "0.01ms",
  "--select-reduced-motion-iteration-count": "1",
  "--select-high-contrast-indicator-width": "4px",
  "--select-high-contrast-focus-outline-width": "3px",
  "--select-touch-target-min-height": "44px"
}}
/>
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

Native mobile is outside Data Hub GA: IndexedDB is not a default React Native facility, and a compatible storage backend/native bridge has not been qualified. For React Native Web use the app-owned browser path only after independent verification.


## Property index

The table is a navigation aid; the exact public declarations below are authoritative for type checking. Multiline object members are listed in the full type block. A declared property is not automatic evidence of a complete runtime feature.

| Property | Type / declaration prefix | Integration note |
| --- | --- | --- |
| `items` | `SelectItem[]` | Flat list of records; immutable replacement. Not an append operation. |
| `groupedItems` | `GroupedItem[]` | Alternative grouped source. Use one source mode at a time. |
| `value` | `SelectValue` | Controlled value; keep the parent authoritative. |
| `defaultValue` | `SelectValue` | Initial value for uncontrolled use; not a reactive reset command. |
| `multiple` | `boolean` | Choose scalar versus multiple values; changing mode is a reset boundary. |
| `searchable` | `boolean` | Enable the search input. Does not itself fetch. |
| `placeholder` | `string` | Empty display hint; not a substitute for an accessible label. |
| `disabled` | `boolean` | Disable whole widget, not just individual options. |
| `infiniteScroll` | `boolean` | Enable legacy load-more notifications. Host owns fetching. |
| `pageSize` | `number` | Page size hint; keep consistent with transport. |
| `virtualized` | `boolean` | Legacy incremental rendering; not true viewport virtualization. |
| `maxSelections` | `number` | Multi-select limit; Core zero means unlimited. |
| `selectionConfig` | `Partial<SelectionConfig>` | Partial selection configuration. |
| `multiSelectDisplay` | `Partial<MultiSelectDisplayConfig>` | Chip layout and overflow configuration. |
| `scrollToSelected` | `Partial<ScrollToSelectedConfig>` | Opening scroll target and behavior. |
| `styles` | `StyleConfig` | Per-part style map. |
| `config` | `SelectConfigUpdate` | Per-instance Core configuration; adapter boundary still applies. |
| `removeButtonIcon` | `string` | Chip remove icon; markup/node support differs by adapter. |
| `disabledOptionBehavior` | `{` | Selection/hover/focus/click policy for dimmed options. |
| `showSelectedIndicator` | `boolean` | Toggle selected indicator stripe. |
| `direction` | `'ltr' &#124; 'rtl'` | Explicit LTR/RTL direction. |
| `clearable` | `boolean` | Enable clear-control convenience prop. |
| `clearSelectionOnClear` | `boolean` | Whether clear removes chosen values. |
| `clearSearchOnClear` | `boolean` | Whether clear resets query. |
| `clearAriaLabel` | `string` | Accessible label for clear button. |
| `clearIcon` | `string` | Clear text/icon content. |
| `expandable` | `boolean` | Allow expandable dropdown presentation. |
| `trackingEnabled` | `boolean` | Enable bounded tracking. |
| `trackEvents` | `boolean` | Capture event diagnostics. |
| `trackStyling` | `boolean` | Capture style changes. |
| `trackLimitations` | `boolean` | Capture limitation records. |
| `emitDiagnostics` | `boolean` | Emit diagnostic notifications when tracking enabled. |
| `trackingMaxEntries` | `number` | Bound retained entries. |
| `limitationPolicies` | `LimitationPolicyMap` | Policy map for reported limitations. |
| `autoMitigateRuntimeModeSwitch` | `boolean` | Reset incompatible selection when mode changes. |
| `containerStyle` | `StyleProp<ViewStyle>` | Outer native View or web wrapper style. |
| `selectStyle` | `Record<string, string>` | String map for Core host styles. |
| `collapsedHeight` | `number` | Outer native layout height when closed. |
| `expandedHeight` | `number` | Outer native layout height when open. |
| `onChange` | `(value: SelectValue, items: SelectItem[]) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onSelect` | `(item: SelectItem, index: number) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onOpen` | `() => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onClose` | `() => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onSearch` | `(query: string) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onLoadMore` | `(page: number) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onCreate` | `(value: string) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onClear` | `(detail: {` | Event callback; use its declared payload rather than a Core CustomEvent. |
| `onDiagnostic` | `(detail: DiagnosticEventDetail) => void` | Event callback; use its declared payload rather than a Core CustomEvent. |


## Public export and declaration reference


Reference-only excerpts from the supplied package artifact. Use the package import in application source; do not copy declaration internals into your project. Exported types may describe a wider surface than the runtime paths qualified in the supplied test evidence.

### `dist/index.native.d.ts`


```ts
import Select from './Select.js';
export type { DiagnosticEventDetail, GroupedItem, LimitationPolicyMap, LimitationState, SelectCapabilitiesReport, SelectHandle, SelectItem, SelectProps, SelectValue, TrackingSnapshot, } from './Select.js';
export type { GlobalSelectConfig, SelectedOptionsConfig, ScrollToSelectedConfig, SelectConfigUpdate, } from '@smilodon/core/native-types';
export { Select };
export default Select;
//# sourceMappingURL=index.native.d.ts.map
```


### `dist/Select.d.ts`


```ts
import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import type { SelectionConfig, MultiSelectDisplayConfig, ScrollToSelectedConfig, StyleConfig } from '@smilodon/core/native-types';
import type { SelectConfigUpdate } from '@smilodon/core/native-types';
export interface SelectItem {
    value: string | number;
    label: string;
    disabled?: boolean;
    group?: string;
    [key: string]: unknown;
}
export interface GroupedItem {
    label: string;
    options: SelectItem[];
}
export interface DiagnosticEventDetail {
    channel: string;
    message: string;
    [key: string]: unknown;
}
export interface LimitationPolicyMap {
    [key: string]: unknown;
}
export interface TrackingSnapshot {
    events: unknown[];
    styles: unknown[];
    limitations: unknown[];
}
export interface SelectCapabilitiesReport {
    [key: string]: unknown;
}
export interface LimitationState {
    [key: string]: unknown;
}
export type SelectValue = string | number | Array<string | number>;
export interface SelectHandle {
    open: () => void;
    close: () => void;
    clear: () => void;
    clearSearch: () => void;
    setItems: (items: SelectItem[]) => void;
    setGroupedItems: (groups: GroupedItem[]) => void;
    setValue: (value: SelectValue | undefined) => void;
    updateConfig: (config: SelectConfigUpdate) => void;
}
export interface SelectProps {
    items?: SelectItem[];
    groupedItems?: GroupedItem[];
    value?: SelectValue;
    defaultValue?: SelectValue;
    multiple?: boolean;
    searchable?: boolean;
    placeholder?: string;
    disabled?: boolean;
    infiniteScroll?: boolean;
    pageSize?: number;
    virtualized?: boolean;
    maxSelections?: number;
    selectionConfig?: Partial<SelectionConfig>;
    multiSelectDisplay?: Partial<MultiSelectDisplayConfig>;
    scrollToSelected?: Partial<ScrollToSelectedConfig>;
    styles?: StyleConfig;
    config?: SelectConfigUpdate;
    removeButtonIcon?: string;
    disabledOptionBehavior?: {
        selectable?: boolean;
        hoverable?: boolean;
        focusable?: boolean;
    };
    showSelectedIndicator?: boolean;
    direction?: 'ltr' | 'rtl';
    clearable?: boolean;
    clearSelectionOnClear?: boolean;
    clearSearchOnClear?: boolean;
    clearAriaLabel?: string;
    clearIcon?: string;
    expandable?: boolean;
    trackingEnabled?: boolean;
    trackEvents?: boolean;
    trackStyling?: boolean;
    trackLimitations?: boolean;
    emitDiagnostics?: boolean;
    trackingMaxEntries?: number;
    limitationPolicies?: LimitationPolicyMap;
    autoMitigateRuntimeModeSwitch?: boolean;
    containerStyle?: StyleProp<ViewStyle>;
    selectStyle?: Record<string, string>;
    collapsedHeight?: number;
    expandedHeight?: number;
    onChange?: (value: SelectValue, items: SelectItem[]) => void;
    onSelect?: (item: SelectItem, index: number) => void;
    onOpen?: () => void;
    onClose?: () => void;
    onSearch?: (query: string) => void;
    onLoadMore?: (page: number) => void;
    onCreate?: (value: string) => void;
    onClear?: (detail: {
        clearedSelection: boolean;
        clearedSearch: boolean;
    }) => void;
    onDiagnostic?: (detail: DiagnosticEventDetail) => void;
}
declare const Select: React.ForwardRefExoticComponent<SelectProps & React.RefAttributes<SelectHandle>>;
export default Select;
//# sourceMappingURL=Select.d.ts.map
```


### `dist/index.d.ts`


```ts
import Select from './Select.web.js';
export type { DiagnosticEventDetail, GroupedItem, LimitationPolicyMap, LimitationState, SelectCapabilitiesReport, SelectHandle, SelectItem, SelectProps, SelectValue, TrackingSnapshot, } from './Select.web.js';
export type { GlobalSelectConfig, SelectInstanceConfig, SelectedOptionsConfig, SelectionConfig, MultiSelectDisplayConfig, ScrollToSelectedConfig, StyleConfig, ClearControlConfig, ExpandableConfig, InfiniteScrollConfig, LoadMoreConfig, BusyBucketConfig, ServerSideConfig, TrackingConfig, LimitationsConfig, ErrorEventDetail, } from '@smilodon/core';
export { Select };
export default Select;
//# sourceMappingURL=index.d.ts.map
```


### `dist/Select.web.d.ts`


```ts
import React, { type CSSProperties } from 'react';
import type { SelectInstanceConfig, SelectionConfig, MultiSelectDisplayConfig, ScrollToSelectedConfig, StyleConfig } from '@smilodon/core';
export interface SelectItem {
    value: string | number;
    label: string;
    disabled?: boolean;
    group?: string;
    [key: string]: unknown;
}
export interface GroupedItem {
    label: string;
    options: SelectItem[];
}
export interface DiagnosticEventDetail {
    channel: string;
    message: string;
    [key: string]: unknown;
}
export interface LimitationPolicyMap {
    [key: string]: unknown;
}
export interface TrackingSnapshot {
    events: unknown[];
    styles: unknown[];
    limitations: unknown[];
}
export interface SelectCapabilitiesReport {
    [key: string]: unknown;
}
export interface LimitationState {
    [key: string]: unknown;
}
export type SelectValue = string | number | Array<string | number>;
export interface SelectHandle {
    open: () => void;
    close: () => void;
    clear: () => void;
    clearSearch: () => void;
    getSelectedItems: () => SelectItem[];
    getSelectedValues: () => Array<string | number>;
    setItems: (items: SelectItem[]) => void;
    setGroupedItems: (groups: GroupedItem[]) => void;
    setValue: (value: SelectValue | undefined) => void;
    updateConfig: (config: SelectInstanceConfig) => void;
    setError: (message: string) => void;
    clearError: () => void;
    setRequired: (required: boolean) => void;
    validate: () => boolean;
}
export interface SelectProps {
    items?: SelectItem[];
    groupedItems?: GroupedItem[];
    value?: SelectValue;
    defaultValue?: SelectValue;
    multiple?: boolean;
    searchable?: boolean;
    placeholder?: string;
    disabled?: boolean;
    infiniteScroll?: boolean;
    pageSize?: number;
    virtualized?: boolean;
    maxSelections?: number;
    selectionConfig?: Partial<SelectionConfig>;
    multiSelectDisplay?: Partial<MultiSelectDisplayConfig>;
    scrollToSelected?: Partial<ScrollToSelectedConfig>;
    styles?: StyleConfig;
    config?: SelectInstanceConfig;
    removeButtonIcon?: string;
    disabledOptionBehavior?: {
        selectable?: boolean;
        hoverable?: boolean;
        focusable?: boolean;
    };
    showSelectedIndicator?: boolean;
    direction?: 'ltr' | 'rtl';
    clearable?: boolean;
    clearSelectionOnClear?: boolean;
    clearSearchOnClear?: boolean;
    clearAriaLabel?: string;
    clearIcon?: string;
    expandable?: boolean;
    trackingEnabled?: boolean;
    trackEvents?: boolean;
    trackStyling?: boolean;
    trackLimitations?: boolean;
    emitDiagnostics?: boolean;
    trackingMaxEntries?: number;
    limitationPolicies?: LimitationPolicyMap;
    autoMitigateRuntimeModeSwitch?: boolean;
    containerStyle?: CSSProperties;
    selectStyle?: Record<string, string>;
    collapsedHeight?: number;
    expandedHeight?: number;
    onChange?: (value: SelectValue, items: SelectItem[]) => void;
    onSelect?: (item: SelectItem, index: number) => void;
    onOpen?: () => void;
    onClose?: () => void;
    onSearch?: (query: string) => void;
    onLoadMore?: (page: number) => void;
    onCreate?: (value: string) => void;
    onClear?: (detail: {
        clearedSelection: boolean;
        clearedSearch: boolean;
    }) => void;
    onDiagnostic?: (detail: DiagnosticEventDetail) => void;
}
declare global {
    interface Window {
        __smilodonReactNativeCoreLoaded?: boolean;
    }
}
declare const Select: React.ForwardRefExoticComponent<SelectProps & React.RefAttributes<SelectHandle>>;
export default Select;
//# sourceMappingURL=Select.web.d.ts.map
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


## Production checklist and troubleshooting

Native device certification is not established by the supplied static sources or the web implementation. Run the iOS and Android WebView bridge, keyboard, layout, screen-reader, focus and selection tests before treating this as a certified native deployment.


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
| `npm run build` | `node scripts/embed-core.mjs && tsc -p tsconfig.json` |


Run these only in the complete workspace/dependency environment expected by the package. The supplied archives are a source snapshot and selected generated artifacts, not a complete installed monorepo.

## Documentation and source references


The following links target the repository layout used by the package manifests. They reference `main` for navigation; a consumer requiring reproducibility should pin a verified commit/tag. Some older general documentation predates current adapter releases; resolve contradictions using the current source, build declarations, and scoped release evidence.


### Package sources


- [`packages/react-native/package.json`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/package.json)
- [Package source directory](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/src)
- [Package README](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/README.md)
- [`packages/react-native/COMPLETE-GUIDE.md`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/COMPLETE-GUIDE.md)
- [`packages/react-native/src/Select.tsx`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/src/Select.tsx)
- [`packages/react-native/src/Select.web.tsx`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/src/Select.web.tsx)
- [`packages/react-native/src/index.native.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/src/index.native.ts)
- [`packages/react-native/src/index.ts`](https://github.com/navidrezadoost/smilodon/blob/main/packages/react-native/src/index.ts)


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
- [`docs/architecture/REACT-NATIVE-RUNTIME-CERTIFICATION-178-F.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/REACT-NATIVE-RUNTIME-CERTIFICATION-178-F.md)
- [`docs/architecture/REACT-NATIVE-TYPE-BOUNDARY-178-E.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/REACT-NATIVE-TYPE-BOUNDARY-178-E.md)
- [`docs/architecture/178-H2G21-METRO-REMEDIATION.md`](https://github.com/navidrezadoost/smilodon/blob/main/docs/architecture/178-H2G21-METRO-REMEDIATION.md)

## License


MIT. See the [repository license](https://github.com/navidrezadoost/smilodon/blob/main/LICENSE). For bug reports include package versions, a minimal reproduction, browser/device, expected behavior, actual behavior, and whether the issue occurs with Core alone.
