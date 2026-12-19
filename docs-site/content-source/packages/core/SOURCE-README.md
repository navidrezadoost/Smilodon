# @smilodon/core

<div align="center">
  <img src="https://raw.githubusercontent.com/navidrezadoost/smilodon/main/.github/logo.jpg" alt="Smilodon Logo" width="220" style="border-radius:16px;" />
  <p><strong>Custom select component with typed selection, rendering, and adapter APIs</strong></p>
  <p>
    <a href="https://www.npmjs.com/package/@smilodon/core"><img src="https://img.shields.io/npm/v/@smilodon/core.svg" alt="npm version"></a>
    <a href="https://github.com/navidrezadoost/smilodon"><img src="https://img.shields.io/github/stars/navidrezadoost/smilodon.svg" alt="GitHub stars"></a>
    <a href="https://github.com/navidrezadoost/smilodon/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@smilodon/core.svg" alt="license"></a>
  </p>
</div>

> **Verification status:** `EnhancedSelect`'s public `virtualize` setting chunks large-list rendering but does not bound the final option DOM. Viewport-windowed rendering remains behind a private test seam and is not production-activated. ARIA and keyboard behaviors have automated coverage in progress; WCAG conformance and manual assistive-technology review have not been certified. See [known limitations](../../docs/KNOWN-LIMITATIONS.md#viewport-virtualization-status) and the [Phase 4 certification record](../../docs/architecture/PHASE-4-CERTIFICATION.md).

> **Next Core candidate (unpublished):** Core `1.23.0` adds dropdown border controls, group/option stacking and loading-state styling, plus fixes for disabled-option clicks, pointer-reopen active state, and final-chip placeholder timing. See the [release candidate record](../../docs/releases/WEB-1.23.0-RELEASE.md).

> **Issue #100:** `multiSelectDisplay.scrollToLatestChip` is available in `@smilodon/core@1.17.0`. See [Multi-Select Display Modes](#multi-select-display-modes) and the [release verification](../../docs/releases/WEB-1.17.0-REGISTRY-VERIFICATION.json).

> **Core 1.20.0:** Adds selected-first option presentation and selected-option open positioning through `selectedOptions` and `scrollToSelected`. It also includes Core 1.19.0's styling fixes and search threshold. See [selected-option configuration](#selected-option-presentation-and-opening-scroll), [arrow container positioning](#custom-arrow-slot), and the [release record](../../docs/releases/WEB-1.20.0-RELEASE.md).

## Selected-option presentation and opening scroll

The opt-in `selectedOptions.placement: 'selected-first'` setting stably promotes selected options for each dropdown opening. Grouped options remain within their original groups. `scrollToSelected` controls whether the selected target is preserved, revealed, or aligned when opening; the defaults remain original option order and the existing reveal behavior. Both settings are available through `updateConfig()` and accept partial nested updates that preserve sibling values. See the [selected-options projection and adapter qualification record](../../docs/architecture/SELECTED-OPTIONS-PROJECTION.md) for lifecycle, keyboard, virtualization, and qualification boundaries.

This configuration is available in `@smilodon/core@1.20.0`. The release browser and native-platform limits are recorded in the [release qualification](../../docs/releases/WEB-1.20.0-RELEASE.md).

```ts
select.updateConfig({
  selectedOptions: { placement: 'selected-first' },
  scrollToSelected: { onOpen: 'align', block: 'center' },
})
```

## Active option state on open

Pointer-opening or reopening the dropdown preserves selected styling without assigning the selected option as the keyboard-active option. Active identity and `aria-activedescendant` are cleared for pointer opens; actual pointer hover remains native. Keyboard navigation establishes an active option, and keyboard focus/open continues to expose the selected active option where applicable. This keeps selection, hover, and keyboard navigation as separate states.

### Pointer selection in multi-select (Issue #143)

In multi-select mode the dropdown stays open after a selection, so the clicked option must not keep a persistent Core-managed active highlight once the pointer leaves it. Pointer-driven selection or deselection clears the engine's active key through normal engine dispatch, so `activeIndex` projects `-1`, `aria-activedescendant` is absent, and built-in and custom options render without the active class or `data-sm-state` active token. Selections, the `change`/`select`/`remove` events, disabled/required/max policies, search, and single-select close-on-select are unaffected.

Keyboard and programmatic activation still establish the active option so keyboard navigation keeps a visible target. No class is edited directly; if you register active movement with `classMap.active`, the class is removed through the same engine-driven reconciliation when the active key clears. This requires no consumer migration.

## Selected-label tooltip

Core displays the full selected display label in a shared tooltip when the closed single-select value or a multi-select chip is visually truncated. The tooltip appears on pointer hover or keyboard focus; a label that fits does not open one. It uses the same configured item-label resolver as the visible selection, so custom `serverSide.getLabelFromItem` labels are reflected. Search queries are not treated as selected values. Multi-select chip labels become tab stops only while truncated, and Escape dismisses the tooltip without moving focus. This behavior covers selected values and chips, not custom option content in the dropdown.

### Truncated search queries (Issue #129)

When a searchable input's current query is wider than the visible input area, Core uses the same tooltip to expose the full query on hover or keyboard focus. Search content remains a query, never a selected label; pending acknowledged input is considered while its update is in flight. The tooltip follows edits, query clearing, resize, and direction changes without changing the input value, caret, selection, or scroll position. Escape dismisses the tooltip, and a later edit can show it again. This behavior is included in Core `1.22.0`.

## Custom busy bucket (Core 1.13.0)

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

### Group, option, and loading presentation hooks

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

## Acknowledged data loading

The acknowledged protocol provides per-instance data-loading configuration and request completion on `EnhancedSelect`. It is included in the published Core package; the legacy protocol remains the default. Remote and hybrid search or cursor pagination require explicit acknowledged-protocol opt-in. There is no global acknowledged-loading default. See the [Core 1.19.0 release record](../../docs/releases/WEB-1.19.0-RELEASE.md) for the tested scope and browser limitations.

The host owns transport, cancellation, and retry decisions. `completeDataRequest()` accepts a response only when its request identity and query generation are current. A return value of `accepted` means the canonical response was accepted; DOM projection completes separately and is reported by `dataProjection`.

### Minimum length for acknowledged remote search — Issue #109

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

This opt-in behavior is available in `@smilodon/core@1.19.0`. See [the Issue #109 qualification record](../../docs/architecture/ISSUE-109-MIN-SEARCH-CHARACTERS.md) and [release record](../../docs/releases/WEB-1.19.0-RELEASE.md).

### Local search, clearing the query, and browse restoration

With `searchMode: 'local'`, acknowledged search **does not issue a search request**. Typing filters the *currently accepted dataset* for presentation; `onSearch` fires as a notification callback whose `request` argument is `undefined`. Core never re-fetches on search in local mode, so the accepted dataset is exactly what the host supplies — the initial `setItems()` / `setInitialValues()` seed plus any `completeDataRequest()` completions and `replaceDataSet()` calls. (Explicit pagination is separate: when the accepted set has `hasMore`, Core still issues `loadMore` requests through `completeDataRequest()` as usual — local search suppresses *search* requests, not pagination.)

Two consequences follow, and the host must account for both:

1. **Only the accepted dataset is searchable.** If the accepted set has been narrowed (for example, the host answered a pagination `loadMore` with query-filtered rows), typing another query filters that narrowed set, not the full source. A new query cannot recover records that were never accepted.

2. **Clearing a non-empty query does not restore a browse dataset in local mode.** Every clear path — `clearSearch()`, Backspace, Ctrl+X, and the clear control — keeps the coordinator's query in sync with the input (the coordinator query is reset to `''` and the query generation advances, so any in-flight completion for the cleared query becomes `stale`), but clearing does **not** restore previously browsed data and does **not** issue a search request. Once the accepted set has been narrowed, it stays narrowed until the host replaces it. (Acknowledged `remote` search retains and restores its browse snapshot on clear; local mode has no such snapshot.) Clearing an already-empty query is a no-op — it does not advance the generation or emit anything.

The query/generation sync is applied immediately in the common case and deferred until an in-progress result projection settles when a projection is pending; either way the coordinator converges to the cleared query, so the in-flight completion for the previous query becomes `stale`. This query-consistency behavior is available in `@smilodon/core@1.25.2`.

#### `clear()` vs `clearSearch()`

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

`replaceDataSet()` advances the query generation (in-flight completions become `stale`), retains selection by identity, and repaginates from `initialPage`. Pass the host's actual `hasMore` (not a hardcoded `true`) so continuation matches the source. Do not use `setItems()` for this reset under acknowledged loading — it rebuilds the registry from its argument only and can desync from the coordinator. See [Acknowledged pagination & presentation refresh](../../docs/ACKNOWLEDGED-PAGINATION.md#replacedataset-items-initialpage-hasmore-).

### Load More labels in acknowledged data loading — Issue #192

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

## 📖 Documentation

**Live documentation & interactive examples:** [navidrezadoost.github.io/Smilodon](https://navidrezadoost.github.io/Smilodon/)

**Framework integration (Vue 3, Nuxt 4, React, SSR, Vite):** [`docs/FRAMEWORK-INTEGRATION.md`](../../docs/FRAMEWORK-INTEGRATION.md)

**For comprehensive documentation covering all features, styling options, and advanced patterns:**

👉 **[Complete Vanilla JS Guide](../vanilla/COMPLETE-GUIDE.md)** 👈

Additional references:
- **Performance Runbook**: [`docs/PERFORMANCE-RUNBOOK.md`](../../docs/PERFORMANCE-RUNBOOK.md)
- **Performance Guide**: [`docs/PERFORMANCE.md`](../../docs/PERFORMANCE.md)
- **Known Limitations**: [`docs/KNOWN-LIMITATIONS.md`](../../docs/KNOWN-LIMITATIONS.md)
- **Build Tool Integration**: [`docs/BUILD-TOOL-INTEGRATION.md`](../../docs/BUILD-TOOL-INTEGRATION.md)

The complete guide includes:
- ✅ Complete styling token coverage for colors, layout, chips, motion, and accessibility
- ✅ Vanilla JavaScript patterns (DOM manipulation, event listeners)
- ✅ Complete API reference with all properties and methods
- ✅ CDN usage and module bundler integration
- ✅ Custom renderers with HTML templates
- ✅ Theme examples and dynamic styling
- ✅ Advanced patterns (async loading, local storage, dependent selects)
- ✅ Troubleshooting and accessibility information

> **WebKit e2e note (Linux/Arch)**: WebKit Playwright binaries depend on older system libraries; on Arch-based distros we recommend running WebKit tests via the Playwright Docker image.

---

## Why Smilodon?

Smilodon is a Web Component-based select with framework adapters and a typed imperative API. `EnhancedSelect` can render large flat lists in chunks, but the public `virtualize` setting does not bound final DOM size; viewport-windowed rendering remains guarded and unactivated.

### Performance Comparison

> **Historical comparison — unverified.** The measurements and competitor claims below lack a reproducible current benchmark protocol and are not release evidence or performance guarantees. See the [Phase 4 certification record](../../docs/architecture/PHASE-4-CERTIFICATION.md) for current report-only measurements.

| Library | 10K Items | 100K Items | 1M Items | Memory | FPS |
|---------|-----------|------------|----------|---------|-----|
| **Smilodon** | 38ms | 81ms | 162ms | 18 MB | 60 |
| React Select | 1200ms | ❌ Crash | ❌ Crash | 200+ MB | 10-25 |
| Vue Select | 890ms | ❌ Crash | ❌ Crash | 180+ MB | 15-30 |
| ng-select | 1100ms | ❌ Crash | ❌ Crash | 220+ MB | 12-28 |

See [full benchmarks](https://github.com/navidrezadoost/smilodon/blob/main/docs/BENCHMARKS.md) for methodology and reproducibility.

## Installation

```bash
npm install @smilodon/core
```

## Quick Start

Bare imports such as `@smilodon/core` require a bundler or an explicit browser import map. The example below uses Vite's module resolver; an unbundled browser does not resolve npm package names by itself.

### Bundler-based Vanilla JavaScript / Web Components

```html
<!DOCTYPE html>
<html>
<body>
  <enhanced-select id="my-select"></enhanced-select>
  <script type="module" src="/src/main.js"></script>
</body>
</html>
```

```javascript
// src/main.js (resolved by Vite or another npm-aware bundler)
import '@smilodon/core';

const select = document.querySelector('enhanced-select');
const items = [
  { label: 'Option 1', value: 1 },
  { label: 'Option 2', value: 2 },
];

select.setItems(items);
select.addEventListener('change', (event) => {
  console.log('Selected:', event.detail);
});
```

### Hover stability

Option hover styling no longer moves the option hit target or introduces a layout-changing border. Hover border tokens render as outlines; hover-specific border-bottom and transform styling is not applied to the selectable option. The former `styles.hoverOption.transform` setting no longer moves the selectable element on hover; animate inner content instead if motion is needed. Option selection and keyboard-active styling remain separate from hover.

### Custom arrow slot

The default chevron remains in place unless a light-DOM child is assigned to the `arrow` slot:

```html
<enhanced-select id="my-select">
  <span slot="arrow" aria-hidden="true">▼</span>
</enhanced-select>
```

The custom node is decorative and Core keeps ownership of the arrow click behavior. The built-in arrow rotates with the popup; a custom node does not rotate unless the consumer styles it using the host's `data-open="true"` state. Core does not impose its arrow color or transform on assigned custom content. A custom arrow container honors `--select-arrow-hover-bg` on hover; if the token is unset, its background remains transparent. This behavior is available in `@smilodon/core@1.18.0` and fixes [Issue #104](https://github.com/navidrezadoost/Smilodon/issues/104).

The arrow container uses absolute positioning by default. Set `--select-arrow-container-position` to change its CSS `position` without reaching into the component's Shadow DOM:

```css
enhanced-select {
  --select-arrow-container-position: static;
}
```

The default value is `absolute`, preserving the existing layout. Values such as `static` or `relative` make the arrow participate in the input shell's flex layout. For RTL, Core reduces the default left-side input padding in these flow modes so it does not reserve the arrow width a second time. Customize that spacing with `--select-input-padding-rtl-flow`; when the clear control is visible, use `--select-input-padding-with-clear-rtl-flow`. Existing `--select-input-padding-rtl` and `--select-input-padding-with-clear-rtl` overrides remain fallback values for flow mode. The CSS fallback applies when the position token is unset; an invalid value is not normalized to `absolute`. If the token is inherited from a layout ancestor, changes to that ancestor's class or inline style update the flow-spacing state while the select is connected.

```css
enhanced-select {
  --select-arrow-hover-bg: rgb(0 0 0 / 8%);
}
```

### Custom empty-state content (unreleased)

Core keeps the built-in no-options/no-results message as the slot fallback. Assign a light-DOM child to `empty-state` to render custom text, markup, or an icon while the result set is terminally empty:

```html
<enhanced-select id="products" searchable>
  <div slot="empty-state" role="status">
    <svg aria-hidden="true" viewBox="0 0 24 24"><!-- decorative icon --></svg>
    <span>No matching products. Try a different search.</span>
  </div>
</enhanced-select>
```

`emptyStateChange` fires when the effective context changes. Its detail is `{ context: { query, reason } }`, or `{ context: null }` when the terminal empty state clears. `reason` is `no-options` for an empty option collection and `no-results` when a non-empty collection has no matches for the current query. `getEmptyStateContext()` returns the current detached, readonly snapshot or `null`. The slot is presentation-only: Core continues to own result state, selection, and accessibility synchronization. Provide suitable semantics for custom content (for example, `role="status"` for a concise announcement) and avoid duplicating announcements already made by the host application.

### Framework Usage

**In browser DOM frameworks, `@smilodon/core` can be used directly** as a Web Component; framework adapters are available for framework-specific APIs.

The maintained Core runtime registers `<enhanced-select>`. Import Core and use that tag in browser-rendered framework templates:

```jsx
// React, Vue, Svelte - all work the same way
import '@smilodon/core';
<enhanced-select ref={selectRef} />
```

**Framework adapters** (for framework-specific APIs):
- **React**: `npm install @smilodon/react` - React hooks and components
- **Vue**: `npm install @smilodon/vue` - Vue composables and components  
- **Svelte**: `npm install @smilodon/svelte` - Svelte stores and components
- **Solid**: `npm install @smilodon/solid` - SolidJS component API (Vite/Bundler consumer passes; strict NodeNext declarations currently fail with TS2834; separate fix pending)
- **Vanilla**: `npm install @smilodon/vanilla` - Vanilla JS helpers

React Native uses a separate native WebView bridge and a browser-based React Native Web path; it does not use one shared browser runtime across both platforms.

**Note:** The December 2025 “Angular support has been discontinued” notice is superseded: `@smilodon/angular` is present in source and published on npm (Angular 21 only, with documented limitations).

See the [main documentation](https://github.com/navidrezadoost/smilodon#readme) for framework-specific examples.

## Key Features

### Large-list behavior
- **Chunked large-list rendering**: Reduces the size of an individual render task; it does not guarantee constant DOM or viewport-bounded mounting.
- **Search and indexing**: Current behavior and limits are described in the API and performance documentation; no per-query latency guarantee is made here.
- **Separate legacy virtualizer**: `NativeSelectElement` has its own compatibility implementation; do not infer its behavior from `EnhancedSelect`.

### Capability and verification status

- The maintained runtime is the `enhanced-select` browser custom element, with typed declarations and framework adapters.
- The public `virtualize` setting uses chunked rendering; it does not guarantee a viewport-bounded option DOM.
- Automated keyboard and ARIA checks exist, but WCAG conformance and manual assistive-technology certification have not been established.
- SOC 2 certification is not established. This package makes no SOC 2 compliance claim.
- CSP compatibility is policy-dependent and is not certified. The Core source contains an `eval('true')` capability probe; a CSP that blocks `eval` may block that probe and report a violation.
- No percentage code-coverage claim is made here. Test counts are not a code-coverage percentage.
- No blanket XSS-prevention guarantee is made. Treat application-provided renderer content as untrusted input; prefer DOM nodes and `textContent` for user-controlled values.

## API Reference

### Clear Control (Selection/Search Reset)

```javascript
const select = document.querySelector('enhanced-select');

select.updateConfig({
  clearControl: {
    enabled: true,
    clearSelection: true,
    clearSearch: true,
    hideWhenEmpty: true,
    ariaLabel: 'Clear selected and searched values',
    icon: '✕',
  }
});

select.addEventListener('clear', (e) => {
  console.log(e.detail); // { clearedSelection: boolean, clearedSearch: boolean }
});
```

`hideWhenEmpty` defaults to `true`. In that mode, the button and the action-area layout are hidden when neither an enabled selection nor an enabled search action has content to clear. Selecting a value or typing a searchable query reveals the control; clearing both restores the normal input padding and arrow/separator position. This behavior is the same for single select, multi-select, LTR, and RTL.

Set `hideWhenEmpty: false` when the control must remain visible while empty. It will be disabled until an enabled clear target exists. The target flags are independent:

| Configuration | Button becomes actionable when |
|---|---|
| `clearSelection: true`, `clearSearch: false` | At least one value is selected |
| `clearSelection: false`, `clearSearch: true` | Search text is present |
| Both `true` | Either selection or search text is present |

The `clear` event reports what actually changed. Programmatic `clear()` and `clearSearch()` remain available when no visible control is desired.

Style hooks:
- Parts: `::part(clear-button)`, `::part(clear-icon)`
- Tokens: `--select-clear-button-*`, `--select-clear-icon-*`, `--select-input-padding-with-clear`

The `--select-input-padding-with-clear` token applies only while the clear control is visible; keep ordinary empty-state spacing in the normal input padding tokens.

### Properties

```typescript
import type { EnhancedSelect, SelectItem } from '@smilodon/core';

const items: SelectItem[] = [{ label: 'One', value: 1 }];
const select = document.querySelector('enhanced-select') as EnhancedSelect | null;
if (select) select.setItems(items);
```

> **Flexible Input Formats:**
> - **Object arrays**: `[{ value: '1', label: 'Option 1' }, ...]`
> - **String arrays**: `['Apple', 'Banana', 'Cherry']` - automatically converted to `SelectItem` format
> - **Number arrays**: `[1, 2, 3, 5, 8]` - automatically converted to `SelectItem` format

### Examples with Different Input Types

#### Object Array (Traditional)
```javascript
select.setItems([
  { value: 'apple', label: 'Apple' },
  { value: 'banana', label: 'Banana' },
  { value: 'cherry', label: 'Cherry' }
]);
```

#### String Array (Auto-converted)
```javascript
select.setItems(['Apple', 'Banana', 'Cherry', 'Date', 'Elderberry']);
// Automatically becomes:
// [
//   { value: 'Apple', label: 'Apple' },
//   { value: 'Banana', label: 'Banana' },
//   ...
// ]
```

#### Number Array (Auto-converted)
```javascript
select.setItems([1, 2, 3, 5, 8, 13, 21, 34, 55, 89]);
// Automatically becomes:
// [
//   { value: 1, label: '1' },
//   { value: 2, label: '2' },
//   ...
// ]
```

---

## Supplying options and custom rendering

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

### Active state on custom option roots

For custom-rendered options, `classMap.active` names the class or classes applied to the active option root. This fixes [Issue #82](https://github.com/navidrezadoost/Smilodon/issues/82) in the Core source (merged prior to this release). Core removes its built-in active aliases and previously configured active classes when another option becomes active, when the option is rendered again, or when `classMap` changes. The active `data-sm-state` token is reconciled with those classes, so an inactive option does not retain stale active styling.

The same reconciliation clears custom active classes when a pointer-driven multi-select selection or deselection clears the active key ([Issue #143](https://github.com/navidrezadoost/Smilodon/issues/143)). You do not need to remove the class yourself; the engine-dispatch path that clears the active key also reconciles this class.

```typescript
select.classMap = { active: 'is-active keyboard-focus' };
```

Style the returned option root using the configured class. If the active class map changes, Core removes classes from the prior map before applying the current active state.

---

### Events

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

### Methods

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

## Advanced Usage

### Dropdown enter and exit animations (Core 1.12.0)

The default entry animation uses `--select-dropdown-animation`. The new exit animation mirrors that control through `--select-dropdown-exit-animation`, defaulting to `dropdownExit 160ms cubic-bezier(0.4, 0, 1, 1) forwards`.

```css
enhanced-select {
  --select-dropdown-animation: dropdownEnter 250ms ease-out forwards;
  --select-dropdown-exit-animation: dropdownExit 180ms ease-in forwards;
  --select-dropdown-exit-to-transform: translateY(-10px) scale(0.98);
  --select-dropdown-top-exit-to-transform: translateY(10px) scale(0.98);
}
enhanced-select.instant {
  --select-dropdown-animation: none;
  --select-dropdown-exit-animation: none;
}
```

Opacity and starting transform can be adjusted using `--select-dropdown-exit-from-opacity`, `--select-dropdown-exit-to-opacity`, and `--select-dropdown-exit-from-transform`. Closing updates engine and ARIA immediately; the panel is inert and hidden from assistive technology while exiting. Reopening cancels the exit. Reduced-motion preferences are respected.

**Release:** available as `@smilodon/core@1.12.0` from npm. Qualification was recorded on Chrome 156 (8/8 focused Core tests, 4/4 browser scenarios, 723 passed/7 skipped in the full suite, as reported for PR #86). The repository's pinned Playwright Chromium 147 run remains unverified. See [implementation and qualification notes](../../docs/architecture/DROPDOWN-EXIT-ANIMATION.md) and the [release record](../../docs/releases/CORE-1.12.0-RELEASE.md).

For the related fixes, stable option-hover geometry shipped in Core `1.11.0` ([Issue #77](https://github.com/navidrezadoost/Smilodon/issues/77)) and custom active-class reconciliation shipped in `1.11.1` ([Issue #82](https://github.com/navidrezadoost/Smilodon/issues/82)). Both remain in `1.12.0`; the exit animation is the new feature in that version. See the [release record](../../docs/releases/CORE-1.12.0-RELEASE.md).

### Custom Styling

Smilodon uses CSS custom properties (CSS variables) for easy theming and customization. The default theme is **light mode** with a clean white background.

#### Basic Customization

```css
enhanced-select {
  /* Options styling */
  --select-option-bg: #ffffff;
  --select-option-color: #1f2937;
  --select-option-padding: 8px 12px;
  
  /* Hover state */
  --select-option-hover-bg: #f3f4f6;
  --select-option-hover-color: #1f2937;
  
  /* Selected state */
  --select-option-selected-bg: #e0e7ff;
  --select-option-selected-color: #4338ca;
  --select-option-selected-border: 1px solid #4338ca;
  --select-option-selected-hover-bg: #c7d2fe;
  --select-option-selected-hover-border: 1px solid #3730a3;
  
  /* Active/focused state */
  --select-option-active-bg: #f3f4f6;
  --select-option-active-color: #1f2937;
  
  /* Dropdown */
  --select-dropdown-bg: white;
  --select-dropdown-border: #ccc;
  --select-dropdown-border-width: 1px;
  --select-dropdown-border-style: solid;
  --select-dropdown-shadow: 0 4px 6px rgba(0,0,0,0.1);
}
```

`--select-dropdown-border` continues to accept a **color only**. Width and style are independent tokens, so a dashed panel can be configured without replacing the border shorthand:

```css
enhanced-select.custom-panel {
  --select-dropdown-border: #64748b;
  --select-dropdown-border-width: 2px;
  --select-dropdown-border-style: dashed;
}

enhanced-select.borderless-panel {
  --select-dropdown-border-style: none;
}
```

The default remains `1px solid`. The closed field and dropdown panel are available as `::part(button)` and `::part(listbox)`. CSS variables are suitable for themeable defaults; `::part()` can style a part directly. An instance's `styles.dropdown` configuration is applied as inline styling and wins for overlapping properties. Runtime changes update the existing panel, without remounting:

```ts
select.updateConfig({
  styles: { dropdown: { borderWidth: '2px', borderStyle: 'dotted', borderColor: '#64748b' } },
});

// Release these inline overrides and return to the CSS token/stylesheet values.
select.updateConfig({
  styles: { dropdown: { borderWidth: '', borderStyle: '', borderColor: '' } },
});
```

You can also remove a border directly with `enhanced-select::part(listbox) { border: none; }`. If a runtime `styles.dropdown` value sets the same property, clear that runtime value before expecting the part rule or token fallback to apply. Dark mode retains explicit input and dropdown border colors; hover/focus input colors remain independently customizable with `--select-input-hover-border` and `--select-input-focus-border` (and the `--select-dark-*` state tokens).

With `prefers-contrast: more`, Smilodon adds an independent focus outline around the input container. This leaves the consumer-authored shell border dimensions and styling intact.

#### Dark Mode (Opt-in)

Dark mode is **opt-in only** and can be enabled by adding a class or data attribute:

```html
<!-- Using class -->
<enhanced-select class="dark-mode"></enhanced-select>

<!-- Using data attribute -->
<enhanced-select data-theme="dark"></enhanced-select>

<!-- Also supported (attribute aliases) -->
<enhanced-select dark-mode></enhanced-select>
<enhanced-select darkmode></enhanced-select>
<enhanced-select theme="dark"></enhanced-select>
```

```css
/* Custom dark mode colors */
enhanced-select.dark-mode {
  --select-dark-bg: #1f2937;
  --select-dark-text: #f9fafb;
  --select-dark-border: #4b5563;
  --select-dark-dropdown-bg: #1f2937;
  --select-dark-option-color: #f9fafb;
  --select-dark-option-bg: #1f2937;
  --select-dark-option-hover-bg: #374151;
  --select-dark-option-selected-bg: #3730a3;
}
```

#### Available CSS Variables

**Light Mode (Default)**
```css
--select-options-bg           /* Options container background (white) */
--select-width                /* Host width (100% default) */
--select-height               /* Host height (auto default) */
--select-option-color          /* Option text color (#1f2937) */
--select-option-bg             /* Option background (white) */
--select-option-padding        /* Option padding (8px 12px) */
--select-option-hover-bg       /* Hover background (#f3f4f6) */
--select-option-hover-color    /* Hover text color (#1f2937) */
--select-option-selected-bg    /* Selected background (#e0e7ff) */
--select-option-selected-color /* Selected text color (#4338ca) */
--select-option-selected-border /* Selected border (inherits option border by default) */
--select-option-selected-hover-bg /* Selected+hover background (inherits selected bg by default) */
--select-option-selected-hover-border /* Selected+hover border (inherits selected border by default) */
--select-option-active-bg      /* Active background (#f3f4f6) */
--select-option-active-color   /* Active text color (#1f2937) */
--select-input-width           /* Input field width */
--select-input-height          /* Input container height */
--select-dropdown-bg           /* Dropdown background (white) */
--select-dropdown-border       /* Dropdown border color (#ccc) */
--select-dropdown-border-width /* Dropdown border width (1px) */
--select-dropdown-border-style /* Dropdown border style (solid) */
--select-dropdown-shadow       /* Dropdown shadow */
--select-empty-padding          /* Empty/no-results container padding */
--select-empty-color            /* Text color for empty/no-results models */
--select-empty-font-size        /* Font size */
--select-empty-bg               /* Background for empty/no-results state */
--select-empty-min-height       /* Minimum height of empty state box */

/* Arrow/button */
--select-arrow-size            /* Width & height of SVG icon (16px default) */
--select-arrow-color           /* Icon color (#667eea) */
--select-arrow-hover-color     /* Icon color when hovered (#667eea) */
--select-arrow-hover-bg        /* Background when hover (rgba(102,126,234,0.08)) */
--select-arrow-width           /* Container width (40px) */
--select-arrow-container-position /* Arrow container position (absolute) */
--select-arrow-border-radius   /* Container border radius */
--select-dropdown-arrow-container-padding /* Padding inside the arrow container (0) */

/* Group headers (when using groupedItems or flat items with `group` property) */
--select-group-header-padding  /* Padding inside header (8px 12px) */
--select-group-header-separator-margin-top /* Extra gap before later groups */
--select-group-header-separator-padding-top /* Adds separator spacing without changing header title padding */
--select-group-header-separator-border-top /* Divider above later groups */
--select-group-header-color    /* Text color (#6b7280) */
--select-group-header-bg       /* Background (#f3f4f6) */
--select-group-header-font-size
--select-group-header-text-align /* Header text alignment (logical start by default) */
--select-group-header-text-transform
--select-group-header-letter-spacing
--select-group-header-border-bottom

/* Option content and checkmark hooks */
--select-option-content-overflow
--select-option-content-text-overflow
--select-option-content-white-space
--select-checkmark-margin-left
--select-checkmark-color
```

The inner selected-value/chip/search wrapper and the arrow container have independent padding tokens:

```css
enhanced-select {
  --select-input-content-padding: 4px;
  --select-dropdown-arrow-container-padding: 8px 4px;
}
```

Both accept the standard CSS `padding` shorthand and update live. The input-content token does not affect the outer `--select-input-padding` shell. When unset, wrap/vertical multi-select keeps its 12px logical inline-end gap; horizontal multi-select keeps zero content padding and its separate arrow/clear scroll-padding. Explicit input-content padding replaces the complete mode-specific fallback.

**Dark Mode (Opt-in)**
```css
--select-dark-bg               /* Dark input background (#1f2937) */
--select-dark-text             /* Dark text color (#f9fafb) */
--select-dark-border           /* Dark border color (#4b5563) */
--select-dark-dropdown-bg      /* Dark dropdown background (#1f2937) */
--select-dark-options-bg       /* Dark options container bg (#1f2937) */
--select-dark-option-color     /* Dark option text (#f9fafb) */
--select-dark-option-bg        /* Dark option background (#1f2937) */
--select-dark-option-hover-bg  /* Dark hover background (#374151) */
--select-dark-option-selected-bg /* Dark selected bg (#3730a3) */
--select-dark-group-header-color /* Dark header text */
--select-dark-group-header-bg    /* Dark header background */
--select-dark-badge-bg         /* Dark badge background */
--select-dark-badge-color      /* Dark badge text */
--select-dark-arrow-color      /* Dark arrow icon color */
--select-dark-arrow-bg         /* Dark arrow background */
--select-dark-arrow-hover-bg   /* Dark arrow hover background */
--select-dark-separator-bg     /* Dark separator color */
--select-dark-separator-width  /* Dark separator width */
--select-dark-empty-color      /* Dark empty state text */
```

---

### Keyboard Navigation & Accessibility

The component implements keyboard interaction paths including:

| Key | Action |
|-----|--------|
| `Enter` / `Space` | Open dropdown or select focused option |
| `↑` / `↓` | Navigate through options |
| `Home` / `End` | Jump to first/last option |
| `PageUp` / `PageDown` | Jump 10 options up/down |
| `Escape` | Close dropdown |
| `Tab` | Close dropdown and move focus |
| `Space` in a searchable input | Insert a space at the caret and update search through the native input event |
| `Space` in a non-searchable select | Activate the active option |
| `Enter` | Activate the active option |
| `Ctrl+A` / `Cmd+A` in a searchable input | Use the browser's native select-all-text behavior; selected options are unchanged |
| `Ctrl+A` / `Cmd+A` (non-searchable multi-select) | Select all options |
| Type characters | Type-ahead search |

When an empty single-select opens, it has no active option and does not expose `aria-activedescendant` until keyboard navigation begins. Press `ArrowDown` to activate the first selectable option. If a value is already selected, opening the list activates that selected option.

When `scrollToSelected.enabled` is on, active and ARIA state are updated immediately on open. Core waits for the dropdown's finite entrance animation to settle before applying the opening policy. The default `onOpen: 'reveal'` moves the internal options scroller only when the selected target is not fully visible. Use `onOpen: 'align'` to apply `block: 'start' | 'center' | 'end' | 'nearest'` even when the target is visible, subject to scroll bounds. Use `onOpen: 'preserve'` to retain the viewport; when selected-first ordering changes between openings, Core anchors the first visible option by stable key and restores its viewport offset. If the anchor disappears, the previous scroll position is clamped to the new bounds. Disabling the setting or keyboard and deliberate pointer/scroll input cancel pending automatic movement.

```ts
select.updateConfig({
  scrollToSelected: {
    enabled: true,
    onOpen: 'align', // 'preserve' | 'reveal' | 'align'; default: 'reveal'
    multiSelectTarget: 'first',
    behavior: 'smooth', // 'auto' | 'instant' | 'smooth'
    block: 'center', // 'start' | 'center' | 'end' | 'nearest'
  },
})
```

The policy is snapshotted for each opening; changing it while the entrance operation is pending does not start a competing transaction. Only the internal options scroller is moved. See the [Issue #116 implementation record](../../docs/architecture/ISSUE-116-DROPDOWN-OPEN-SCROLL.md) and [selected-options projection record](../../docs/architecture/SELECTED-OPTIONS-PROJECTION.md).

### Selected option presentation order

Core can optionally present selected options before unselected options while preserving each partition's original order. The default is `original`, so existing consumers keep source order. For grouped options, `selected-first` promotes selected options only within their current groups; group order and identity do not change.

```ts
import { configureSelect } from '@smilodon/core';

configureSelect({
  selectedOptions: {
    placement: 'selected-first', // 'original' | 'selected-first'
    groupedPlacement: 'within-group',
  },
});
```

The same partial setting can be applied to an instance with `select.updateConfig({ selectedOptions: { placement: 'selected-first' } })`. Core snapshots the policy and selected membership when the dropdown opens. Changing the setting or selection while the list is open does not reshuffle that opening; close and reopen to apply the current values. Selection styling and events still reflect current selection immediately. Web adapter forwarding is included in the `1.20.0` release; React Native runtime behavior is not qualified. See the [selected-options projection record](../../docs/architecture/SELECTED-OPTIONS-PROJECTION.md).

**Multi-Select Range Selection:**
- `Shift + ↑/↓` - Range selection
- `Ctrl/Cmd + Click` - Toggle individual items  
- `Shift + Home/End` - Select from current to first/last

---

### Multi-Select Display Modes

Control badge scrolling behavior in multi-select mode with `multiSelectDisplay` config:

```javascript
{
  multiSelectDisplay: {
    mode: 'wrap',       // 'wrap' | 'horizontal' | 'vertical'
    maxHeight: '160px', // used by vertical / horizontal modes
    overflowX: 'hidden',
    overflowY: 'hidden',
    dragScroll: true,   // Enable drag-to-scroll (horizontal mode)
    scrollToLatestChip: false, // Opt in to revealing newly selected chips
    scrollToLatestChipBehavior: 'smooth', // 'auto' | 'smooth'
    scrollOnChipRemovalBehavior: 'smooth' // 'auto' | 'smooth' (see below)
  }
}
```

**Auto-scroll newly selected chips:** In `horizontal` mode, enable `scrollToLatestChip: true` to reveal a newly selected chip without scrolling the option list. The default is `false`. The viewport is not repositioned when an item is removed, the data is reloaded, or the component rerenders with unchanged selections. The default behavior is smooth (respects reduced motion); set `scrollToLatestChipBehavior: 'auto'` for instant movement. The setting is available through the shared Core `multiSelectDisplay` configuration in web adapters.

**Smooth correction on chip removal (Issue #142):** Removing a chip from the inline end of a horizontal chip viewport shrinks its scrollable range. When the current offset would exceed the new maximum, the browser would otherwise clamp `scrollLeft` abruptly in a single frame (a visible horizontal jump). Smilodon now moves the viewport **smoothly** to the nearest still-valid offset instead. Choose the strategy with `scrollOnChipRemovalBehavior`:

- **`'smooth'`** (default) — animate the offset to the nearest valid position; respects `prefers-reduced-motion` (which falls back to instant)
- **`'auto'`** — apply the correction immediately

The correction is independent of `scrollToLatestChip`/`scrollToLatestChipBehavior` (which govern a *newly added* chip), preserves the current offset when it is still valid (no motion), and only applies to horizontal multi-select with horizontal scrolling. A manual scroll gesture during the correction takes precedence. Available in `@smilodon/core@1.24.0`.

**Display Modes:**
- **`wrap`** (default) - Badges wrap naturally and the input shell grows with them; no internal chip scrollbar by default
- **`horizontal`** - Single row, stable trigger height, horizontal scroll, drag-to-scroll enabled, and action-area spacing reserved automatically
- **`vertical`** - Wrapped badges inside a constrained chip area with vertical scrolling that stops before the arrow / clear-control region

> **Important:** setting only overflow CSS variables is not the full mode contract. Use `multiSelectDisplay.mode` so Smilodon can switch wrapping, scroll direction, input sizing, and reserved arrow/clear-control spacing correctly.

#### Disabled / dimmed option behavior

Items with `disabled: true` are dimmed and non-selectable by default.

- no click selection
- no keyboard selection
- no hover affordance by default
- skipped by default keyboard navigation and range-selection helpers

If you need a dimmed option to remain hoverable, focusable, or selectable, configure it explicitly:

```javascript
{
  selection: {
    disabledOptionBehavior: {
      hoverable: true,
      focusable: true,
      selectable: false,
      closeOnClick: false
    }
  }
}
```

`closeOnClick` defaults to `false`, so clicking a disabled option keeps the dropdown open and leaves selection unchanged. Set it to `true` to close after that blocked click; it never makes the disabled option selectable. Disabled options remain pointer-targetable for Core event handling while default hover, keyboard navigation, and selection restrictions remain in effect.

Styling hooks:

- `styles.disabledOption`
- `classMap.disabled`
- `--select-option-disabled-bg`
- `--select-option-disabled-color`
- `--select-option-disabled-border`
- `--select-option-disabled-opacity`
- `--select-option-disabled-cursor`

### Selected + active state tokens

When keyboard focus lands on an already selected option, Smilodon now keeps the selected surface and layers the active affordance on top of it.

Use these tokens to customize that combined state:

- `--select-option-selected-active-bg`
- `--select-option-selected-active-color`
- `--select-option-selected-active-border`
- `--select-option-selected-active-shadow`
- `--select-option-selected-active-outline`
- `--select-option-selected-active-outline-offset`

### Selected indicator controls

Smilodon exposes the selected side indicator directly now, so you do not need to rely on custom `::before` overrides.

Runtime control:

- `selection.showSelectedIndicator` - quickly show / hide the indicator
- `styles.selectedIndicator` - configure width, height, placement, background, radius, transform, and animation

Related CSS variables:

- `--select-option-selected-indicator-display`
- `--select-option-selected-indicator-width`
- `--select-option-selected-indicator-height`
- `--select-option-selected-indicator-bg`
- `--select-option-selected-indicator-left`
- `--select-option-selected-indicator-right`
- `--select-option-selected-indicator-top`
- `--select-option-selected-indicator-transform`
- `--select-option-selected-indicator-animation`

Example:

```javascript
{
  selection: {
    showSelectedIndicator: false
  },
  styles: {
    selectedIndicator: {
      width: '4px',
      background: '#2563eb',
      right: '0',
      left: 'auto'
    }
  }
}
```

---

### Advanced Styling Controls

#### Disabling Hover Animation

To remove hover effects on options:

```css
enhanced-select {
  --select-option-hover-bg: transparent;
  --select-option-hover-color: inherit;
  --select-option-hover-transform: none;
}
```

#### Removing Option Press Animation / Active Border

Smilodon now ships without the old pressed transform and active outline by default. If you want to enforce a flat option surface explicitly:

```css
enhanced-select {
  --select-option-pressed-transform: none;
  --select-option-selected-pressed-transform: none;
  --select-option-active-outline: none;
  --select-option-selected-active-outline: none;
}
```

#### Multi-Select Container & Badge Padding

Control container padding separately from badge padding:

```css
enhanced-select {
  --select-multi-container-padding: 8px;  /* Container internal padding */
  --select-badge-padding: 4px 8px;        /* Individual badge padding */
  --select-input-gap: 6px;                /* Gap between badges */
}
```

#### Separator Dimension Controls

Full control over the vertical separator line (works in all modes):

```css
enhanced-select {
  --select-separator-width: 2px;          /* Line thickness */
  --select-separator-height: 60%;         /* Line height for single-select (% of container) */
  --select-multi-separator-height: 40px;  /* Fixed height for multi-select (default: auto) */
  --select-separator-display: none;       /* Hide separator completely */
  --select-separator-bg: #e5e7eb;         /* Custom color/gradient */
  --select-separator-opacity: 0.8;        /* Line opacity */
}
```

**Note:** Multi-select uses `--select-multi-separator-height` (default: `auto` to stretch with container). Set a fixed pixel value like `40px` to maintain consistent separator height regardless of how many items are selected.

#### Input & Badge Typography

```css
enhanced-select {
  /* Input field text */
  --select-input-font-size: 14px;
  --select-input-font-weight: 400;
  
  /* Badge text */
  --select-badge-font-size: 13px;
  --select-badge-font-weight: 500;
  --select-badge-line-height: 1.2;
}
```

#### Multi-select chip animations

Core exposes separate entry and opt-in exit animation tokens. The legacy
`--select-badge-animation` continues to control entry when
`--select-badge-enter-animation` is unset. Exit defaults to `none`, so the
selected value is removed immediately unless an exit animation is configured.

```css
enhanced-select {
  --select-badge-enter-animation: badgeEnter 180ms ease-out both;
  --select-badge-exit-animation: badgeExit 140ms ease-in both;
}
```

`badgeEnter` and `badgeExit` are built-in keyframes. Arbitrary keyframe names
declared in the consuming document cannot be resolved from inside the
component's Shadow DOM through a custom property. Use the exposed parts for
consumer-defined keyframes:

```css
@keyframes app-chip-exit {
  to { opacity: 0; transform: translateY(-6px) scale(0.96); }
}

enhanced-select::part(chip-exiting) {
  animation: app-chip-exit 140ms ease-in both;
}
```

Selection state and events update immediately. The exiting chip remains only
for its visual animation and is inert, hidden from assistive technology, and
removed on animation completion (or immediately for reduced motion).

**Complete CSS Variables Reference**

The canonical styling inventory now lives in:

- [docs/STYLING.md](../../docs/STYLING.md) for strategy and examples
- [docs/STYLING-TOKENS.md](../../docs/STYLING-TOKENS.md) for the exhaustive token table

That reference covers:

- Theme foundation tokens (palette, shadows, radii, timing)
- Input shell, separator, arrow, and clear-control hooks
- Multi-select chip structure, remove-button states, and badge motion
- Dropdown, scrollbar, group-header, and option-state hooks
- Empty, loading, searching, error, reduced-motion, and high-contrast hooks

#### Highlighted Customization Features

**Separator Line Between Input and Arrow**
The vertical separator line that appears between the input area and the dropdown arrow is fully customizable:

```css
enhanced-select {
  /* Customize the separator line */
  --select-separator-width: 2px;           /* Line thickness */
  --select-separator-height: 80%;          /* Line height */
  --select-separator-position: 40px;       /* Distance from right edge */
  --select-separator-gradient: linear-gradient(
    to bottom,
    transparent 0%,
    #3b82f6 20%,
    #3b82f6 80%,
    transparent 100%
  );
}

/* Typo-compatible aliases are also accepted */
enhanced-select {
  --select-seperator-width: 2px;
  --select-seperator-height: 80%;
  --select-seperator-position: 40px;
  --select-seperator-gradient: linear-gradient(to bottom, transparent 0%, #3b82f6 20%, #3b82f6 80%, transparent 100%);
}
```

**Gradient Dropdown + Hover/Selected States**
If your dropdown uses a gradient background (for example via `--select-dropdown-bg`), option hover/selected colors still work as expected. The component intentionally uses the `background` shorthand for hover/selected option states so any inherited `background-image` layers are cleared correctly.

**Closed Input Value + Dropdown Option Alignment**
You can switch alignment and inspect both the selected value in the closed input and the dropdown options with matching tokens:

```css
enhanced-select.align-center {
  --select-input-text-align: center;
  --select-option-text-align: center;
}

enhanced-select.align-right {
  --select-input-text-align: right;
  --select-option-text-align: right;
}
```

Useful related hooks:

- `--select-input-text-align`
- `--select-input-justify-content`
- `--select-option-text-align`
- `--select-group-header-text-align`

This is especially useful when testing centered or right-aligned UI layouts, because you can verify the closed state and open dropdown state together.

**Dropdown Placement: Bottom / Top / Automatic**
The dropdown can be opened in three modes:

- `bottom` — always below the select
- `top` — always above the select
- `auto` — below if there is enough room below, otherwise above

Per-instance:

```ts
select.updateConfig({
  dropdownPlacement: {
    mode: 'auto',
  },
});
```

Global default:

```ts
configureSelect({
  dropdownPlacement: {
    mode: 'top',
  },
});
```

Related styling hooks:

- `--select-dropdown-top`
- `--select-dropdown-bottom`
- `--select-dropdown-transform-origin`
- `--select-dropdown-top-transform-origin`

**Direction: LTR / RTL**
The select supports both `ltr` and `rtl` directions. The default is `ltr`.

Global default:

```ts
configureSelect({
  direction: 'rtl',
});
```

Per-instance:

```ts
select.updateConfig({
  direction: 'rtl',
});
```

RTL support mirrors the shell and dropdown layout, including arrow placement, clear control placement, separator side, selected indicator side, and chip remove spacing. The host `dir` attribute is kept in sync automatically.

Set direction through `configureSelect({ direction })` or `select.updateConfig({ direction })`. The host `dir` attribute reflects the configured direction; a `dir` value supplied before connection can be replaced by the configured default, and a later configuration update can replace a directly assigned attribute. Use the configuration API when setting direction so it remains consistent across updates.

**Badge Remove/Delete Button (Multi-Select)**
The × button that removes selected items in multi-select mode is fully customizable:

**Group Header & No‑Results Parts**
Both the group header and the no-results message are exposed as shadow parts (`group-header` and `no-results`) so you can target them with `::part()` selectors or CSS variables. This makes it straightforward to match the look of your host framework or UI kit.

Group headers default to logical `start` alignment, so they appear left-aligned in LTR and right-aligned in RTL. Override the default when needed, for example `--select-group-header-text-align: left`; `right` and `center` are also supported. The default follows direction changes dynamically.


```css
enhanced-select {
  /* Customize badge appearance */
  --select-badge-bg: #10b981;              /* Badge background */
  --select-badge-color: white;             /* Badge text color */
  --select-badge-width: auto;              /* Explicit badge width */
  --select-badge-height: 32px;             /* Explicit badge height */
  --select-badge-padding: 6px 10px;        /* Badge spacing */
  --select-badge-margin: 4px;              /* Badge outer spacing */
  --select-badge-border-radius: 10px;      /* Badge radius */
  
  /* Customize the × (remove/delete) button */
  --select-badge-remove-size: 18px;        /* Button size */
  --select-badge-remove-icon-size: 12px;   /* Icon glyph / SVG size */
  --select-badge-remove-bg: rgba(255, 255, 255, 0.3);  /* Button background */
  --select-badge-remove-color: white;      /* × symbol color */
  --select-badge-remove-font-size: 18px;   /* × symbol size */
  --select-badge-remove-hover-bg: rgba(255, 255, 255, 0.6);  /* Hover state */
}
```

You can also replace the default `×` with custom SVG or text:

```ts
select.updateConfig({
  selection: {
    removeButtonIcon: '<svg viewBox="0 0 16 16" fill="none"><path d="M4 4L12 12M12 4L4 12" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>'
  }
});
```

If you want to style the icon itself separately from the circular button shell, use the dedicated icon hooks:

- `styles.badgeRemoveIcon`
- `classNames.badgeRemoveIcon`
- `::part(chip-remove-icon)`
- `--select-badge-remove-icon-size`
- `--select-badge-remove-icon-color`
- `--select-badge-remove-icon-font-size`
- `--select-badge-remove-icon-line-height`
- `--select-badge-remove-icon-transform`
- `--select-badge-remove-icon-opacity`

Example:

```ts
select.updateConfig({
  selection: {
    removeButtonIcon: '<svg viewBox="0 0 16 16" fill="none"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  },
  styles: {
    badgeRemoveIcon: {
      width: '12px',
      height: '12px',
      color: '#ffffff',
      transform: 'scale(0.95)'
    }
  }
});
```

Runtime style config now also supports higher-level sections for:

- `badge`
- `badgeHover`
- `badgeActive`
- `badgeLabel`
- `badgeRemove`
- `badgeRemoveIcon`
- `badgeRemoveHover`
- `badgeRemoveActive`
- `groupHeader`
- `activeOption`

This means badge size, badge radius, remove-button size, group-header layout, and active-option border/radius can be controlled either with CSS tokens or with `updateConfig({ styles: ... })`.

#### Real-World Customization Examples

**Example 1: Bootstrap-style Select**
```css
enhanced-select {
  --select-input-border: 1px solid #ced4da;
  --select-input-border-radius: 0.375rem;
  --select-input-focus-border: #86b7fe;
  --select-shadow-focus: 0 0 0 0.25rem rgba(13, 110, 253, 0.25);
  --select-option-hover-bg: #e9ecef;
  --select-option-selected-bg: #0d6efd;
  --select-option-selected-color: white;
  --select-badge-bg: #0d6efd;
}
```

**Example 2: Material Design**
```css
enhanced-select {
  --select-input-border-radius: 4px;
  --select-input-focus-border: #1976d2;
  --select-shadow-focus: none;
  --select-option-padding: 16px;
  --select-option-hover-bg: rgba(0, 0, 0, 0.04);
  --select-option-selected-bg: #e3f2fd;
  --select-option-selected-color: #1976d2;
  --select-badge-bg: #1976d2;
  --select-badge-border-radius: 16px;
}
```

**Example 3: Tailwind-style**
```css
enhanced-select {
  --select-input-border: 1px solid #e5e7eb;
  --select-input-border-radius: 0.5rem;
  --select-input-focus-border: #3b82f6;
  --select-shadow-focus: 0 0 0 3px rgba(59, 130, 246, 0.1);
  --select-option-padding: 0.5rem 0.75rem;
  --select-option-hover-bg: #f3f4f6;
  --select-option-selected-bg: #dbeafe;
  --select-option-selected-color: #1e40af;
}
```

Framework compatibility guidance also lives in [../../docs/CSS-FRAMEWORK-COMPATIBILITY.md](../../docs/CSS-FRAMEWORK-COMPATIBILITY.md).

When using Tailwind-style custom renderers, remember that `optionRenderer` may return the option root itself. In that case, put the utility classes and hover/active/selected styling on the returned root element instead of assuming there is a nested wrapper.

**Example 4: Custom Brand Colors**
```css
enhanced-select {
  /* Your brand colors */
  --select-input-focus-border: #ff6b6b;
  --select-arrow-color: #ff6b6b;
  --select-badge-bg: #ff6b6b;
  --select-option-selected-bg: #ffe0e0;
  --select-option-selected-color: #c92a2a;
  --select-button-border: 1px solid #ff6b6b;
  --select-button-color: #ff6b6b;
  --select-button-hover-bg: #ff6b6b;
}
```

#### Framework-Specific Examples

**React - Customizing Separator & Badge Remove Button**
```jsx
import { Select } from '@smilodon/react';

function App() {
  return (
    <Select
      items={items}
      multiple
      style={{
        '--select-option-hover-bg': '#2563eb',
        '--select-option-padding': '12px 16px',
        '--select-badge-bg': '#3b82f6',
        '--select-badge-remove-bg': 'rgba(255, 255, 255, 0.4)',
        '--select-badge-remove-hover-bg': 'rgba(255, 255, 255, 0.7)',
        '--select-separator-gradient': 'linear-gradient(to bottom, transparent 0%, #3b82f6 20%, #3b82f6 80%, transparent 100%)'
      }}
    />
  );
}
```

**Vue - Complete Customization**
```vue
<template>
  <Select
    :items="items"
    multiple
    :style="{
      '--select-option-hover-bg': '#2563eb',
      '--select-option-padding': '12px 16px',
      '--select-badge-bg': '#3b82f6',
      '--select-badge-remove-size': '20px',
      '--select-badge-remove-bg': 'rgba(255, 255, 255, 0.4)',
      '--select-separator-width': '2px',
      '--select-separator-height': '70%'
    }"
  />
</template>
```

**Svelte - Themed Components**
```svelte
<script>
  import { Select } from '@smilodon/svelte';
</script>

<Select
  items={items}
  multiple
  style="
    --select-badge-bg: #10b981;
    --select-badge-remove-bg: rgba(255, 255, 255, 0.3);
    --select-badge-remove-hover-bg: rgba(255, 255, 255, 0.6);
    --select-separator-gradient: linear-gradient(to bottom, transparent, #10b981, transparent);
  "
/>
```

**Vanilla JS - Dynamic Styling**
```javascript
const select = document.querySelector('enhanced-select');

// Apply custom separator and badge styles
select.style.setProperty('--select-separator-width', '2px');
select.style.setProperty('--select-separator-gradient', 'linear-gradient(to bottom, transparent, #ff6b6b, transparent)');
select.style.setProperty('--select-badge-bg', '#ff6b6b');
select.style.setProperty('--select-badge-remove-size', '18px');
select.style.setProperty('--select-badge-remove-bg', 'rgba(255, 255, 255, 0.3)');
```

### Server-Side Rendering (SSR)

Smilodon gracefully handles SSR environments:

```javascript
// Check if running in browser
if (typeof window !== 'undefined') {
  import('@smilodon/core').then(() => {
    // Initialize after hydration
  });
}
```

### Performance Monitoring

The Core package exports `getTelemetry()` for frame and long-task measurements in browser environments. See its emitted TypeScript declarations for the available snapshot fields and lifecycle methods. It is not enabled by assigning a property to the custom element.

## Architecture

Smilodon's performance comes from three core optimizations:

1. **Chunked rendering**: Splits large-list rendering work into chunks; the public mode does not guarantee a fixed number of mounted DOM nodes.
2. **Work Stealing Scheduler**: Search operations run in background workers with automatic cancellation
3. **Fenwick Tree Indexing**: O(log n) search queries instead of O(n) array scans

Read the [full architecture guide](https://github.com/navidrezadoost/smilodon/blob/main/ARCHITECTURE.md) for implementation details.

## Browser Support

| Browser | Version |
|---------|---------|
| Chrome | 90+ |
| Firefox | 88+ |
| Safari | 14.1+ |
| Edge | 90+ |

Requires browsers with native Web Components support (custom elements v1).

## Bundle Size

- **Runtime**: measured, not a fixed claim. Run `node scripts/measure-bundle-sizes.mjs` (or `npm run size:measure`); the current measurement is recorded in `docs/architecture/baseline/tl-product-hardening-001/BUNDLE-SIZES.md`. The previously published "6.6 KB gzipped" figure does not describe the current build.
- **Full Package**: includes multiple formats + source maps + types (measure the packed tarball for your install).
- **Tree-shakeable**: Import only what you need

## TypeScript

Full TypeScript definitions included. No need for `@types/*` packages.

```typescript
import type { EnhancedSelect, SelectItem } from '@smilodon/core';

const items: SelectItem[] = [
  { label: 'Option 1', value: 1 },
  { label: 'Option 2', value: 2 }
];

const select = document.querySelector('enhanced-select') as EnhancedSelect | null;
if (!select) throw new Error('EnhancedSelect element not found');
select.setItems(items);
```

## Documentation

- **Main README**: [Complete guide with framework examples](https://github.com/navidrezadoost/smilodon#readme)
- **Benchmarks**: [Transparent performance comparisons](https://github.com/navidrezadoost/smilodon/blob/main/docs/BENCHMARKS.md)
- **API Reference**: [Full API documentation](https://github.com/navidrezadoost/smilodon/blob/main/docs/API-REFERENCE.md)
- **Architecture**: [Technical deep-dive](https://github.com/navidrezadoost/smilodon/blob/main/ARCHITECTURE.md)
- **Migration Guide**: [Migrate from React Select, Vue Select, etc.](https://github.com/navidrezadoost/smilodon/blob/main/docs/MIGRATION.md)

## Examples

Visit the [interactive playground](https://github.com/navidrezadoost/smilodon/tree/main/playground) to see Smilodon in action with:
- 1M item datasets
- Real-time search
- Framework integrations
- Custom styling

## Contributing

Contributions are welcome! Please read our [Contributing Guide](https://github.com/navidrezadoost/smilodon/blob/main/CONTRIBUTING.md) for details.

## License

MIT © [Navid Rezadoost](https://github.com/navidrezadoost)

## Support

- **Issues**: [GitHub Issues](https://github.com/navidrezadoost/smilodon/issues)
- **Discussions**: [GitHub Discussions](https://github.com/navidrezadoost/smilodon/discussions)
- **Security**: [Security Policy](https://github.com/navidrezadoost/smilodon/blob/main/SECURITY.md)

---

<div align="center">
  <p>Made with ⚡ by the Smilodon team</p>
  <p>
    <a href="https://github.com/navidrezadoost/smilodon">GitHub</a> •
    <a href="https://www.npmjs.com/package/@smilodon/core">npm</a> •
    <a href="https://github.com/navidrezadoost/smilodon/blob/main/docs/BENCHMARKS.md">Benchmarks</a>
  </p>
</div>
