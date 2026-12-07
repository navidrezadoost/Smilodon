/**
 * `attachDataHubSelect` — wire a {@link DataHubItemSource} into a Smilodon Select element.
 *
 * The element (the `enhanced-select` custom element created by `@smilodon/vanilla`) emits
 * `search` (`{ query }`) and `loadMore` (`{ page }`) events. This adapter:
 *  - loads the first page on attach,
 *  - on `search`, resets the cursor and loads the first prefix-filtered page,
 *  - on `loadMore`, loads the next page using the stored cursor,
 *  - pushes the ACCUMULATED result set into the element via `setItems`.
 *
 * ### Integration protocol (P03-S2, deliberately LEGACY)
 *
 * This binding uses Smilodon Select's **legacy** data-loading protocol
 * (`setItems()` + `search`/`loadMore` events), NOT the acknowledged
 * request/completion coordinator (`completeDataRequest`, `protocol: 'acknowledged'`).
 * It therefore makes no acknowledged-protocol guarantees (no requestId/queryGeneration
 * identity, no stale-completion rejection). It does NOT silently fall back — it simply
 * targets the legacy model, which the ratified contract (PHASE-2A/2F) documents.
 *
 * Critically, `setItems()` is **replacement-only**: the ratified contract
 * (`docs/architecture/PUBLIC-API-COMPATIBILITY.md` §`_loadMoreItems`) states callers that
 * page data "must provide the desired accumulated items". This adapter therefore buffers
 * the items it has loaded for the current query and passes the full accumulated list on
 * every `setItems` call, so `loadMore` never discards earlier pages. Core performs no
 * implicit appending or deduplication; the accumulation happens here.
 *
 * Gate violations (locked/revoked/cross-scope) surface through `onError` as the original
 * error (never silently converted to an empty success), and rejected-method promises from
 * `search`/`refresh`, so the host/app can render a denied state.
 *
 * No DOM API is referenced directly here beyond `addEventListener`; a minimal {@link SelectHost}
 * interface keeps this testable with a fake host.
 */

import type { DataHubItemSource, DataHubPage, DataHubSelectItem } from './item-source';

export interface SelectHost {
  setItems(items: DataHubSelectItem[]): void;
  addEventListener?(type: string, listener: (event: { detail?: unknown }) => void): void;
  removeEventListener?(type: string, listener: (event: { detail?: unknown }) => void): void;
}

export interface AttachDataHubSelectOptions {
  readonly host: SelectHost;
  readonly source: DataHubItemSource;
  /** Called after each successful page load (e.g. to update a busy indicator). */
  readonly onPage?: (page: DataHubPage) => void;
  /** Called when a load fails (e.g. access denied). The binding does not swallow it. */
  readonly onError?: (error: unknown) => void;
}

export interface DataHubSelectBinding {
  /** Reload the first page for the current query ('' clears the filter). */
  search(query?: string): Promise<DataHubPage>;
  /** Load the next page, if any. Resolves to null when exhausted or not yet loaded. */
  loadMore(): Promise<DataHubPage | null>;
  /** Re-pin the source to a new revision and reload the first page. */
  refresh(revision: number): Promise<DataHubPage>;
  /** Remove event listeners; the binding is inert afterward. */
  detach(): void;
}

export function attachDataHubSelect(options: AttachDataHubSelectOptions): DataHubSelectBinding {
  const { host, source, onPage, onError } = options;
  let cursor: string | null = null;
  let lastQuery = '';
  let detached = false;
  // Accumulated items for the current query. `setItems` is replacement-only, so we must
  // re-send the full list (including prior pages) on every update.
  let accumulated: DataHubSelectItem[] = [];

  // Monotonic operation generation. Every state-mutating operation (search, loadMore,
  // refresh) bumps or captures it. A read that started under an older generation must not
  // publish its (now-stale) result: a newer `search()` supersedes in-flight reads, and
  // `detach()` invalidates everything. This prevents out-of-order resolution from letting a
  // stale page overwrite a newer query or a detached binding mutate the host.
  let generation = 0;
  const isStale = (gen: number): boolean => detached || gen !== generation;

  const pushAccumulated = (page: DataHubPage): DataHubPage => {
    host.setItems(accumulated);
    onPage?.(page);
    return page;
  };

  const search = async (query = ''): Promise<DataHubPage> => {
    if (detached) throw new Error('binding detached');
    lastQuery = query;
    const gen = ++generation; // supersede any in-flight search/loadMore
    const page = await source.first(query);
    // A newer search (or detach) happened while we awaited: drop this stale result entirely
    // so it never mutates the host or the accumulated buffer.
    if (isStale(gen)) return page;
    // A new query resets the accumulated set to just this first page.
    accumulated = [...page.items];
    cursor = page.nextCursor;
    return pushAccumulated(page);
  };

  const loadMore = async (): Promise<DataHubPage | null> => {
    if (detached || cursor === null) return null;
    // Bump so a second concurrent loadMore (e.g. a duplicate scroll event) supersedes this one
    // rather than both reading the same cursor and appending the same page twice. Only the
    // latest initiated loadMore is allowed to publish.
    const gen = ++generation;
    const page = await source.more(cursor);
    // Superseded by a newer search/refresh/loadMore (which reset cursor+accumulated or took
    // over paging) or by detach: discard so a late page does not corrupt the live results.
    if (isStale(gen)) return null;
    // Append the new page to the accumulated set. Cursor pagination guarantees no overlap
    // between pages (each page resumes strictly after the previous cursor), so the pages
    // concatenate without duplicates and Core does not need to deduplicate.
    accumulated = [...accumulated, ...page.items];
    cursor = page.nextCursor;
    return pushAccumulated(page);
  };

  const refresh = async (revision: number): Promise<DataHubPage> => {
    if (detached) throw new Error('binding detached');
    source.refresh(revision);
    return search(lastQuery);
  };

  const onSearch = (event: { detail?: unknown }): void => {
    const query = ((event.detail as { query?: string } | undefined)?.query) ?? '';
    void search(query).catch((e) => onError?.(e));
  };
  const onLoadMore = (): void => {
    void loadMore().catch((e) => onError?.(e));
  };

  host.addEventListener?.('search', onSearch);
  host.addEventListener?.('loadMore', onLoadMore);

  // Kick off the initial (unfiltered) page load.
  void search('').catch((e) => onError?.(e));

  return {
    search,
    loadMore,
    refresh,
    detach(): void {
      if (detached) return;
      detached = true;
      // Invalidate every in-flight read so nothing can publish after detach. We do NOT touch
      // the source/hub/store here: detaching one binding must never destroy shared hub state
      // that other select instances (or the host app) still rely on.
      generation += 1;
      host.removeEventListener?.('search', onSearch);
      host.removeEventListener?.('loadMore', onLoadMore);
    },
  };
}
