import { policyFor, normalizeString } from "@smilodon/data-hub";
const DEFAULT_TO_ITEM = (key) => ({ value: key, label: key });
function createDataHubItemSource(opts) {
  const pageSize = opts.pageSize ?? 50;
  const policy = opts.policy ?? policyFor("fa");
  const toItem = opts.toItem ?? DEFAULT_TO_ITEM;
  const hubSearch = opts.search;
  const match = opts.match ?? "prefix";
  const engine = opts.engine;
  let revision = 0;
  let prefix;
  let rawQuery;
  async function readDirect(afterKey) {
    const page = await opts.hub.readPage(opts.ref, revision, {
      limit: pageSize,
      afterKey,
      prefix
    });
    const items = page.records.map(
      (r) => toItem(r.optionKey, r.value)
    );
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
      const lastKey = res.rows[res.rows.length - 1].optionKey;
      let cursor;
      for (; ; ) {
        const page = await opts.hub.readPage(opts.ref, revision, {
          limit: pageSize,
          ...cursor !== void 0 ? { afterKey: cursor } : {}
        });
        let hitLast = false;
        for (const rec of page.records) {
          if (wanted.has(rec.optionKey)) matched.set(rec.optionKey, rec.value);
          if (rec.optionKey === lastKey) hitLast = true;
        }
        cursor = page.nextCursor ?? void 0;
        if (hitLast || cursor === void 0 || matched.size === wanted.size) break;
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
    get revision() {
      return revision;
    },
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
function attachDataHubSelect(options) {
  var _a, _b;
  const { host, source, onPage, onError } = options;
  let cursor = null;
  let lastQuery = "";
  let detached = false;
  let accumulated = [];
  let generation = 0;
  const isStale = (gen) => detached || gen !== generation;
  const pushAccumulated = (page) => {
    host.setItems(accumulated);
    onPage == null ? void 0 : onPage(page);
    return page;
  };
  const search = async (query = "") => {
    if (detached) throw new Error("binding detached");
    lastQuery = query;
    const gen = ++generation;
    const page = await source.first(query);
    if (isStale(gen)) return page;
    accumulated = [...page.items];
    cursor = page.nextCursor;
    return pushAccumulated(page);
  };
  const loadMore = async () => {
    if (detached || cursor === null) return null;
    const gen = ++generation;
    const page = await source.more(cursor);
    if (isStale(gen)) return null;
    accumulated = [...accumulated, ...page.items];
    cursor = page.nextCursor;
    return pushAccumulated(page);
  };
  const refresh = async (revision) => {
    if (detached) throw new Error("binding detached");
    source.refresh(revision);
    return search(lastQuery);
  };
  const onSearch = (event) => {
    var _a2;
    const query = ((_a2 = event.detail) == null ? void 0 : _a2.query) ?? "";
    void search(query).catch((e) => onError == null ? void 0 : onError(e));
  };
  const onLoadMore = () => {
    void loadMore().catch((e) => onError == null ? void 0 : onError(e));
  };
  (_a = host.addEventListener) == null ? void 0 : _a.call(host, "search", onSearch);
  (_b = host.addEventListener) == null ? void 0 : _b.call(host, "loadMore", onLoadMore);
  void search("").catch((e) => onError == null ? void 0 : onError(e));
  return {
    search,
    loadMore,
    refresh,
    detach() {
      var _a2, _b2;
      if (detached) return;
      detached = true;
      generation += 1;
      (_a2 = host.removeEventListener) == null ? void 0 : _a2.call(host, "search", onSearch);
      (_b2 = host.removeEventListener) == null ? void 0 : _b2.call(host, "loadMore", onLoadMore);
    }
  };
}
export {
  attachDataHubSelect,
  createDataHubItemSource
};
//# sourceMappingURL=index.mjs.map
