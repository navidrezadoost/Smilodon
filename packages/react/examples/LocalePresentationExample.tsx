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
