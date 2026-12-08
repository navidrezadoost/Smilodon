/**
 * Issue #191 React consumer fixture (`@smilodon/react@1.16.0` + patched
 * `@smilodon/core`). Bundled by `build-react-fixture.mjs` into a single IIFE
 * that the Playwright spec loads via a <script> tag.
 *
 * Two patterns are exposed on `window.__mount`:
 *
 *  Pattern A — host-filtered REMOTE search (`searchMode: 'remote'`):
 *    Typing issues a real search request; the host answers it with filtered
 *    rows via `completeDataRequest`. Clearing restores the retained browse
 *    snapshot. This is the recommended pattern for query-driven server data.
 *
 *  Pattern B — explicit LOCAL-PAGE restoration (`searchMode: 'local'`):
 *    Local search filters the accepted set only (no request). After the user
 *    clears, the host restores browse data explicitly with `replaceDataSet()`.
 *    This is the supported way to get back to the unfiltered list in local mode.
 */
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Select, type SelectHandle } from '@smilodon/react';

type Rec = { value: string; label: string; group: string };

const DATASET: Rec[] = [
  { value: 'r1', label: 'Rooyan Pharmaceutical', group: 'Rooyan' },
  { value: 'r2', label: 'Rooyan Darou', group: 'Rooyan' },
  { value: 'r3', label: 'Rooyan Alborz', group: 'Rooyan' },
  { value: 'd1', label: 'Dana Pharma', group: 'Dana' },
  { value: 'd2', label: 'Dana Laboratories', group: 'Dana' },
  { value: 'd3', label: 'Dana Health', group: 'Dana' },
  { value: 'd4', label: 'Dana Therapeutics', group: 'Dana' },
  { value: 'd5', label: 'Dana Biotech', group: 'Dana' },
  ...Array.from({ length: 42 }, (_, i) => ({ value: `x${i + 1}`, label: `Other Pharma ${i + 1}`, group: 'Other' })),
];
const PAGE_SIZE = 6;

const filterBy = (q: string): Rec[] => {
  const nq = q.trim().toLowerCase();
  return nq ? DATASET.filter((i) => i.label.toLowerCase().includes(nq)) : DATASET;
};

declare global {
  interface Window {
    __mount: (pattern: 'A' | 'B') => void;
    __select: SelectHandle | null;
    __events: Array<{ type: string; [k: string]: unknown }>;
    __answerActive: () => { kind: string; result: string } | null;
    __restoreBrowse: () => Promise<unknown>;
  }
}

function PatternA() {
  const ref = React.useRef<SelectHandle>(null);
  React.useEffect(() => { window.__select = ref.current; });
  return (
    <Select
      ref={ref}
      items={DATASET.slice(0, PAGE_SIZE)}
      searchable
      config={{
        groupBy: 'group',
        infiniteScroll: { enabled: true, pageSize: PAGE_SIZE },
        dataLoading: { protocol: 'acknowledged', searchMode: 'remote', paginationMode: 'page', fetchLimit: PAGE_SIZE, minSearchCharacters: 1 },
        clearControl: { enabled: true, clearSearch: true, clearSelection: true, hideWhenEmpty: false },
        callbacks: {
          onSearch: (query: string, request: any) => {
            window.__events.push({ type: 'search', query, hasRequest: Boolean(request) });
          },
          onLoadMore: (_page: number, request: any) => {
            window.__events.push({ type: 'loadMore', normalizedQuery: request?.normalizedQuery });
          },
        },
      }}
    />
  );
}

function PatternB() {
  const ref = React.useRef<SelectHandle>(null);
  React.useEffect(() => { window.__select = ref.current; });
  return (
    <Select
      ref={ref}
      items={DATASET.slice(0, PAGE_SIZE)}
      searchable
      config={{
        groupBy: 'group',
        infiniteScroll: { enabled: true, pageSize: PAGE_SIZE },
        dataLoading: { protocol: 'acknowledged', searchMode: 'local', paginationMode: 'page', fetchLimit: PAGE_SIZE },
        clearControl: { enabled: true, clearSearch: true, clearSelection: true, hideWhenEmpty: false },
        callbacks: {
          onSearch: (query: string, request: any) => {
            window.__events.push({ type: 'search', query, hasRequest: Boolean(request) });
          },
          onLoadMore: (_page: number, request: any) => {
            window.__events.push({ type: 'loadMore', normalizedQuery: request?.normalizedQuery });
          },
        },
      }}
    />
  );
}

let root: Root | null = null;
window.__mount = (pattern) => {
  window.__events = [];
  window.__select = null;
  const host = document.getElementById('root')!;
  if (root) root.unmount();
  root = createRoot(host);
  root.render(pattern === 'A' ? <PatternA /> : <PatternB />);
};

// Host answers the currently-active coordinator request with query-filtered rows.
// Deterministic across browsers: the sentinel IntersectionObserver may not have
// fired yet (Firefox is slower). If no request is active but pagination is still
// eligible, trigger the public load-more entry, then answer.
window.__answerActive = async () => {
  const el = document.querySelector('enhanced-select') as any;
  if (!el) return null;
  const coord = el._dataRequestCoordinator;
  const waitActive = async (ms: number) => {
    const start = performance.now();
    while (performance.now() - start < ms) {
      if (coord.getSnapshot().activeRequest) return true;
      await new Promise((r) => setTimeout(r, 15));
    }
    return false;
  };
  let hasActive = await waitActive(300);
  if (!hasActive && coord.getSnapshot().hasMore) {
    // Public load-more trigger (same entry the visible button uses).
    el._loadMoreItems('manual');
    hasActive = await waitActive(1000);
  }
  const req = coord.getSnapshot().activeRequest;
  if (!req) return null;
  const items = filterBy(String(req.normalizedQuery ?? ''));
  const result = el.completeDataRequest({
    requestId: req.requestId,
    queryGeneration: req.queryGeneration,
    status: 'exhausted',
    items,
    hasMore: false,
  });
  return { kind: req.kind, result };
};

// Pattern B: explicit browse restoration through the public SelectHandle.
window.__restoreBrowse = async () => {
  if (!window.__select) throw new Error('no select handle');
  return window.__select.replaceDataSet({ items: DATASET, initialPage: 1, hasMore: false });
};
