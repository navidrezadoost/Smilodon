/**
 * `attachDataHubSelect` — wire a {@link DataHubItemSource} into a Smilodon Select element.
 *
 * The element (the `enhanced-select` custom element created by `@smilodon/vanilla`) emits
 * `search` (`{ query }`) and `loadMore` (`{ page }`) events. This adapter:
 *  - loads the first page on attach,
 *  - on `search`, resets the cursor and loads the first prefix-filtered page,
 *  - on `loadMore`, loads the next page using the stored cursor,
 *  - pushes every page into the element via `setItems`.
 *
 * Gate violations (locked/revoked/cross-scope) surface as rejected promises from `refresh`/
 * `search`, so the host/app can render a denied state; nothing is silently returned.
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

  const emitPage = (page: DataHubPage): DataHubPage => {
    host.setItems(page.items);
    onPage?.(page);
    return page;
  };

  const search = async (query = ''): Promise<DataHubPage> => {
    if (detached) throw new Error('binding detached');
    lastQuery = query;
    const page = await source.first(query);
    cursor = page.nextCursor;
    return emitPage(page);
  };

  const loadMore = async (): Promise<DataHubPage | null> => {
    if (detached || cursor === null) return null;
    const page = await source.more(cursor);
    cursor = page.nextCursor;
    return emitPage(page);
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
      host.removeEventListener?.('search', onSearch);
      host.removeEventListener?.('loadMore', onLoadMore);
    },
  };
}
