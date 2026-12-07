/**
 * `useDataHubSelect` — back a Smilodon React `<Select>` with a gated Data Hub revision.
 *
 * The hook owns the React state (`items`) that `<Select>` renders and returns `onSearch` /
 * `onLoadMore` handlers matching the React adapter's {@link `SelectProps`} callback signatures.
 * The React adapter uses the **replacement** item model (the app passes `items`; the adapter
 * re-renders on change), so — exactly like the reference binding — the hook buffers the pages
 * loaded for the current query and re-emits the full accumulated list on every update. Core
 * performs no implicit append/dedup.
 *
 * ### Protocol (P03-S3)
 *
 * The hook drives the **legacy** `onSearch(query, results?, count?, request?)` /
 * `onLoadMore(page, request?)` callbacks (the React adapter's default `protocol: 'legacy'`).
 * It works whether or not the adapter supplies a `request` (acknowledged) — the hook ignores
 * it and relies on its own generation isolation, matching the vanilla reference binding.
 *
 * All data access goes through the gated {@link DataHubItemSource} (which asserts access
 * before reading). Gate violations reject the returned promise and are surfaced via `onError`;
 * they are never converted into an empty success.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DatasetRef, DatasetRevision, NormalizationPolicy, OptionKey, ScopedHub, HubSearch } from '@smilodon/data-hub';
import {
  createDataHubItemSource,
  type DataHubItemSource,
  type DataHubPage,
  type DataHubSelectItem,
  type ToSelectItem,
} from './select-context';

/** Signature of the React adapter's `onSearch` callback (the parts we use). */
export type DataHubSearchHandler = (query: string) => void;
/** Signature of the React adapter's `onLoadMore` callback. */
export type DataHubLoadMoreHandler = (page?: number) => void;

export interface UseDataHubSelectOptions {
  readonly hub: ScopedHub;
  readonly ref: DatasetRef;
  /** Revision to pin. Changing it re-pins and reloads the first page. */
  readonly revision: DatasetRevision;
  /** Page size to load per `onLoadMore`. Defaults to 50. */
  readonly pageSize?: number;
  /** Normalization policy for prefix search. Defaults to the fa preset (D9). */
  readonly policy?: NormalizationPolicy;
  /** Map a stored record to a select item. Defaults to `{ value: key, label: value.label ?? key }`. */
  readonly toItem?: ToSelectItem;
  /** Optional search runtime (WP C) — route search through the package's `HubSearch` registry. */
  readonly search?: HubSearch;
  /** Match mode for the registry query. Defaults to `prefix`. */
  readonly match?: 'prefix' | 'substring';
  /** Engine kind for the registry query (e.g. `worker-scan`). Defaults to the registry default. */
  readonly engine?: string;
  /** Load the first page on mount / token change. Defaults to true. */
  readonly autoLoad?: boolean;
  /** Called after each successful page (e.g. to update a busy indicator). */
  readonly onPage?: (page: DataHubPage) => void;
  /** Called when a load fails (e.g. access denied). Not swallowed. */
  readonly onError?: (error: unknown) => void;
}

export interface UseDataHubSelectResult {
  /** Accumulated items for the current query; pass to `<Select items={items}>`. */
  readonly items: DataHubSelectItem[];
  /** Pass to `<Select onSearch={onSearch}>`. */
  readonly onSearch: DataHubSearchHandler;
  /** Pass to `<Select onLoadMore={onLoadMore}>`. */
  readonly onLoadMore: DataHubLoadMoreHandler;
  /** True while a page read is in flight. */
  readonly loading: boolean;
  /** True once the current query has been fully paged (no more cursor). */
  readonly exhausted: boolean;
  /** Last error raised by a read (also delivered to `onError`). */
  readonly error: unknown;
  /** String cursor for the next page, or null when exhausted. */
  readonly cursor: OptionKey | null;
  /** Programmatically (re)run a search for `query` ('' clears the filter). */
  readonly search: (query?: string) => Promise<DataHubPage>;
  /** Programmatically load the next page; resolves null when exhausted. */
  readonly loadMore: () => Promise<DataHubPage | null>;
}

/**
 * Back a React `<Select>` with a gated Data Hub revision.
 *
 * @example
 * ```tsx
 * const { items, onSearch, onLoadMore } = useDataHubSelect({ hub, ref, revision });
 * return <Select items={items} searchable onSearch={onSearch} onLoadMore={onLoadMore} />;
 * ```
 */
export function useDataHubSelect(opts: UseDataHubSelectOptions): UseDataHubSelectResult {
  const {
    hub,
    ref,
    revision,
    pageSize,
    policy,
    toItem,
    search: hubSearch,
    match,
    engine,
    autoLoad = true,
    onPage,
    onError,
  } = opts;

  const [items, setItems] = useState<DataHubSelectItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [cursor, setCursor] = useState<OptionKey | null>(null);

  // Keep the latest caller callbacks in refs so the public onSearch/onLoadMore handlers
  // keep a stable identity across renders (the legacy contract Core subscribes to). A
  // fresh onPage/onError closure must NOT churn the handlers or trigger re-reads.
  const onPageRef = useRef(onPage);
  const onErrorRef = useRef(onError);
  onPageRef.current = onPage;
  onErrorRef.current = onError;

  // Stable source across renders; recreated only when identity inputs change.
  const source = useMemo<DataHubItemSource>(
    () => createDataHubItemSource({ hub, ref, revision, pageSize, policy, toItem, search: hubSearch, match, engine }),
    // `toItem`/`policy`/`hubSearch` are caller-provided; identity changes intentionally rebuild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hub, ref, pageSize, policy, toItem, hubSearch, match, engine],
  );

  // Monotonic generation: a newer search/loadMore supersedes in-flight reads; unmount
  // invalidates everything so a late page never sets state after the component is gone.
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const accumulatedRef = useRef<DataHubSelectItem[]>([]);
  const cursorRef = useRef<OptionKey | null>(null);
  const inFlightRef = useRef(0);
  const lastQueryRef = useRef('');

  const isStale = useCallback(
    (gen: number): boolean => !mountedRef.current || gen !== generationRef.current,
    [],
  );

  const beginRead = useCallback(() => {
    inFlightRef.current += 1;
    if (mountedRef.current) setLoading(true);
  }, []);
  const endRead = useCallback(() => {
    inFlightRef.current = Math.max(0, inFlightRef.current - 1);
    if (mountedRef.current) setLoading(inFlightRef.current > 0);
  }, []);

  const publish = useCallback(
    (page: DataHubPage) => {
      cursorRef.current = page.nextCursor;
      setItems(accumulatedRef.current);
      setCursor(page.nextCursor);
      onPageRef.current?.(page);
      return page;
    },
    [],
  );

  const search = useCallback(
    async (query = ''): Promise<DataHubPage> => {
      lastQueryRef.current = query;
      const gen = ++generationRef.current; // supersede in-flight search/loadMore
      beginRead();
      try {
        const page = await source.first(query);
        if (isStale(gen)) return page; // newer search / unmount: drop stale result
        accumulatedRef.current = [...page.items];
        setError(null);
        return publish(page);
      } catch (e) {
        if (!isStale(gen)) {
          setError(e);
          onErrorRef.current?.(e);
        }
        throw e;
      } finally {
        endRead();
      }
    },
    [source, isStale, beginRead, endRead, publish],
  );

  const loadMore = useCallback(async (): Promise<DataHubPage | null> => {
    if (cursorRef.current === null) return null;
    const gen = ++generationRef.current; // serialize concurrent loadMore
    const after = cursorRef.current;
    beginRead();
    try {
      const page = await source.more(after);
      if (isStale(gen)) return null; // superseded by newer search/loadMore or unmount
      accumulatedRef.current = [...accumulatedRef.current, ...page.items];
      setError(null);
      return publish(page);
    } catch (e) {
      if (!isStale(gen)) {
        setError(e);
        onErrorRef.current?.(e);
      }
      throw e;
    } finally {
      endRead();
    }
  }, [source, isStale, beginRead, endRead, publish]);

  // Adapter callbacks (legacy signatures; extra args ignored).
  const onSearch = useCallback<DataHubSearchHandler>(
    (query: string) => {
      void search(query).catch(() => {
        /* surfaced via onError + `error` state */
      });
    },
    [search],
  );
  const onLoadMore = useCallback<DataHubLoadMoreHandler>(
    () => {
      void loadMore().catch(() => {
        /* surfaced via onError + `error` state */
      });
    },
    [loadMore],
  );

  // Re-pin the source and reload on revision change / mount.
  useEffect(() => {
    source.refresh(revision);
    if (autoLoad) {
      void search(lastQueryRef.current).catch(() => {
        /* surfaced via onError + `error` state */
      });
    }
    // Intentionally depends on source+revision only; `search` is stable per source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, revision, autoLoad]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1; // invalidate all in-flight reads
    };
  }, []);

  return {
    items,
    onSearch,
    onLoadMore,
    loading,
    exhausted: cursor === null,
    error,
    cursor,
    search,
    loadMore,
  };
}
