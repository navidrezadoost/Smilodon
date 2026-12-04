import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@smilodon/react";
import type { SelectHandle, SelectItem } from "@smilodon/react";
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
 * NOT the production translation runtime (for example, Rooyan RLE); it only
 * demonstrates the *integration contract* a consumer must follow:
 *
 *  1. Items carry a STABLE identity (`value`) that never changes across locales.
 *  2. The consumer owns the resolver that maps the current locale to a label.
 *  3. A locale switch calls `refreshItemPresentation(resolve, { revision })`
 *     — a monotonic, required revision — instead of `setItems` (which would
 *     discard the coordinator's cumulative accepted pages; see below).
 *  4. A wholesale query/dataset change calls `replaceDataSet` with an explicit
 *     `initialPage` (never inferred from item count).
 *
 * Why not `setItems` on a locale switch? `setItems` rebuilds Core's registry
 * from the argument only. Under acknowledged pagination the accepted set can be
 * several pages deep, so passing just the currently-mounted list drops the
 * retained pages and leaves the coordinator and registry disagreeing. The
 * presentation-refresh path routes through the coordinator, so cumulative pages
 * and selection survive the locale switch.
 */

interface Fruit {
  /** Stable identity; must NOT change when the locale changes. */
  id: string;
}

/** Mock localization runtime: deterministic labels per locale for stable ids. */
const MOCK_LABELS: Record<string, Record<string, string>> = {
  en: {
    a: "Apple", b: "Banana", c: "Cherry", d: "Date", e: "Elderberry",
    f: "Fig", g: "Grape", h: "Honeydew", i: "Kiwi", j: "Lemon",
  },
  fa: {
    a: "سیب", b: "موز", c: "گیلاس", d: "خرما", e: "انگورفرنگی",
    f: "انجیر", g: "انگور", h: "طالبی", i: "کیوی", j: "لیمو",
  },
};

/** A minimal subscription-based locale store (one per app, disposable). */
function createLocaleRuntime(initial: string) {
  let current = initial;
  const listeners = new Set<(locale: string) => void>();
  return {
    get: () => current,
    set(locale: string) {
      if (locale === current) return;
      current = locale;
      listeners.forEach((listener) => listener(locale));
    },
    subscribe(listener: (locale: string) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Build the stable-identity seed set (labels are locale-agnostic here). */
const FRUIT_IDS: Fruit[] = Object.keys(MOCK_LABELS.en).map((id) => ({ id }));

/** The app-owned resolver: identity-stable, relabels to the current locale. */
function createResolver(locale: string): ItemPresentationResolver {
  return (record) => {
    // `record.value` is the stable identity, unchanged across locales.
    const id = String(record.value);
    const nextLabel = MOCK_LABELS[locale]?.[id];
    // Unknown translation: refuse to present a guess. The core rejects the
    // whole refresh as `invalid` and leaves the accepted data untouched.
    if (nextLabel === undefined) {
      return { error: `missing ${locale} translation for ${id}` };
    }
    if (nextLabel === record.label) return { unchanged: true };
    return { item: { ...(record.item as SelectItem), label: nextLabel } };
  };
}

/** Page the mock "server" from the full identity list. */
function seedPage(locale: string, page: number, size: number): SelectItem[] {
  const start = (page - 1) * size;
  return FRUIT_IDS.slice(start, start + size).map(({ id }) => ({
    value: id,
    label: MOCK_LABELS[locale][id],
  }));
}

export function LocalePresentationExample() {
  const selectRef = useRef<SelectHandle | null>(null);
  const localeRuntime = useMemo(() => createLocaleRuntime("en"), []);
  const [locale, setLocale] = useState(localeRuntime.get());
  const [status, setStatus] = useState<
    PresentationRefreshResult | DatasetReplacementResult | null
  >(null);
  // A required, monotonic revision the consumer owns. Never reuse a value.
  const revisionRef = useRef(0);

  useEffect(() => {
    const unsubscribe = localeRuntime.subscribe((next) => setLocale(next));
    return () => {
      unsubscribe();
    };
  }, [localeRuntime]);

  // Switch the app locale AND refresh Core's cumulative presentation in one step.
  const switchLocale = useCallback(
    async (next: string) => {
      localeRuntime.set(next);
      const result = await selectRef.current?.refreshItemPresentation(
        createResolver(next),
        { revision: ++revisionRef.current },
      );
      if (result) setStatus(result);
    },
    [localeRuntime],
  );

  // The initial page (page 1) seed. Acknowledgement mode is opted in via config.
  const initialItems = useMemo(() => seedPage("en", 1, 6), []);

  // Disposable: reset the mocked source via replaceDataSet with an explicit page.
  const resetDataset = useCallback(async () => {
    const result = await selectRef.current?.replaceDataSet({
      items: seedPage(locale, 1, 6),
      initialPage: 1,
      hasMore: true,
    });
    if (result) setStatus(result);
  }, [locale]);

  return (
    <div>
      <h2>Locale switch with acknowledged pagination (Issue #144)</h2>
      <div role="group" aria-label="Locale">
        <button type="button" onClick={() => switchLocale("en")} disabled={locale === "en"}>
          English
        </button>
        <button type="button" onClick={() => switchLocale("fa")} disabled={locale === "fa"}>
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
        pageSize={6}
        placeholder="Select fruit…"
        config={{
          dataLoading: {
            protocol: "acknowledged",
            searchMode: "local",
            paginationMode: "page",
            fetchLimit: 6,
          },
        }}
      />
      <p>Active locale: {locale}</p>
      <p>Last operation status: {status ? status.status : "—"}</p>
    </div>
  );
}
