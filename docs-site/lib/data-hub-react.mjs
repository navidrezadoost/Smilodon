import { policyFor, normalizeString } from "@smilodon/data-hub";
import { useState, useRef, useMemo, useCallback, useEffect } from "react";
function labelFromValue(key, value) {
  if (value && typeof value === "object" && "label" in value) {
    const label = value.label;
    if (typeof label === "string") return label;
  }
  return key;
}
const DEFAULT_TO_ITEM = (key, value) => ({
  value: key,
  label: labelFromValue(key, value)
});
function createDataHubItemSource(opts) {
  const pageSize = opts.pageSize ?? 50;
  const policy = opts.policy ?? policyFor("fa");
  const toItem = opts.toItem ?? DEFAULT_TO_ITEM;
  const hubSearch = opts.search;
  const match = opts.match ?? "prefix";
  const engine = opts.engine;
  let revision = opts.revision ?? 0;
  let prefix;
  let rawQuery;
  async function readDirect(afterKey) {
    const page = await opts.hub.readPage(opts.ref, revision, {
      limit: pageSize,
      afterKey,
      prefix
    });
    const items = page.records.map((r) => toItem(r.optionKey, r.value));
    return { items, nextCursor: page.nextCursor, count: items.length };
  }
  async function readViaSearch(afterKey) {
    const identity = hubSearch.identityFor(opts.ref, revision);
    const res = await hubSearch.registry.query(identity, {
      query: rawQuery ?? "",
      limit: pageSize,
      ...afterKey !== void 0 ? { afterKey } : {},
      match,
      ...engine ? { engine } : {}
    });
    if (res.cancelled) return { items: [], nextCursor: null, count: 0 };
    const matched = /* @__PURE__ */ new Map();
    if (res.rows.length > 0) {
      const wanted = new Set(res.rows.map((r) => r.optionKey));
      let afterKey2;
      for (; ; ) {
        const page = await opts.hub.readPage(opts.ref, revision, {
          limit: pageSize,
          ...afterKey2 !== void 0 ? { afterKey: afterKey2 } : {}
        });
        let hitLast = false;
        for (const rec of page.records) {
          if (wanted.has(rec.optionKey)) matched.set(rec.optionKey, rec.value);
          if (rec.optionKey === res.rows[res.rows.length - 1].optionKey) hitLast = true;
        }
        afterKey2 = page.nextCursor ?? void 0;
        if (hitLast || afterKey2 === void 0 || matched.size === wanted.size) break;
      }
    }
    const items = res.rows.map((row) => toItem(row.optionKey, matched.get(row.optionKey)));
    return { items, nextCursor: res.nextCursor, count: items.length };
  }
  async function readPage(afterKey) {
    return hubSearch ? readViaSearch(afterKey) : readDirect(afterKey);
  }
  return {
    ref: opts.ref,
    async first(query) {
      const raw = (query ?? "").trim();
      rawQuery = raw;
      prefix = raw.length > 0 ? normalizeString(raw, policy) : void 0;
      return readPage(void 0);
    },
    more(cursor) {
      return readPage(cursor);
    },
    refresh(next) {
      revision = next;
    },
    currentRevision() {
      return revision;
    }
  };
}
function useDataHubSelect(opts) {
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
    onError
  } = opts;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [cursor, setCursor] = useState(null);
  const onPageRef = useRef(onPage);
  const onErrorRef = useRef(onError);
  onPageRef.current = onPage;
  onErrorRef.current = onError;
  const source = useMemo(
    () => createDataHubItemSource({ hub, ref, revision, pageSize, policy, toItem, search: hubSearch, match, engine }),
    // `toItem`/`policy`/`hubSearch` are caller-provided; identity changes intentionally rebuild.
    [hub, ref, pageSize, policy, toItem, hubSearch, match, engine]
  );
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  const accumulatedRef = useRef([]);
  const cursorRef = useRef(null);
  const inFlightRef = useRef(0);
  const lastQueryRef = useRef("");
  const isStale = useCallback(
    (gen) => !mountedRef.current || gen !== generationRef.current,
    []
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
    (page) => {
      var _a;
      cursorRef.current = page.nextCursor;
      setItems(accumulatedRef.current);
      setCursor(page.nextCursor);
      (_a = onPageRef.current) == null ? void 0 : _a.call(onPageRef, page);
      return page;
    },
    []
  );
  const search = useCallback(
    async (query = "") => {
      var _a;
      lastQueryRef.current = query;
      const gen = ++generationRef.current;
      beginRead();
      try {
        const page = await source.first(query);
        if (isStale(gen)) return page;
        accumulatedRef.current = [...page.items];
        setError(null);
        return publish(page);
      } catch (e) {
        if (!isStale(gen)) {
          setError(e);
          (_a = onErrorRef.current) == null ? void 0 : _a.call(onErrorRef, e);
        }
        throw e;
      } finally {
        endRead();
      }
    },
    [source, isStale, beginRead, endRead, publish]
  );
  const loadMore = useCallback(async () => {
    var _a;
    if (cursorRef.current === null) return null;
    const gen = ++generationRef.current;
    const after = cursorRef.current;
    beginRead();
    try {
      const page = await source.more(after);
      if (isStale(gen)) return null;
      accumulatedRef.current = [...accumulatedRef.current, ...page.items];
      setError(null);
      return publish(page);
    } catch (e) {
      if (!isStale(gen)) {
        setError(e);
        (_a = onErrorRef.current) == null ? void 0 : _a.call(onErrorRef, e);
      }
      throw e;
    } finally {
      endRead();
    }
  }, [source, isStale, beginRead, endRead, publish]);
  const onSearch = useCallback(
    (query) => {
      void search(query).catch(() => {
      });
    },
    [search]
  );
  const onLoadMore = useCallback(
    () => {
      void loadMore().catch(() => {
      });
    },
    [loadMore]
  );
  useEffect(() => {
    source.refresh(revision);
    if (autoLoad) {
      void search(lastQueryRef.current).catch(() => {
      });
    }
  }, [source, revision, autoLoad]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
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
    loadMore
  };
}
export {
  DEFAULT_TO_ITEM,
  createDataHubItemSource,
  labelFromValue,
  useDataHubSelect
};
//# sourceMappingURL=index.mjs.map
