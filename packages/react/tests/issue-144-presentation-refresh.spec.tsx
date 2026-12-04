import React, { StrictMode, createRef } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnhancedSelect,
  resetSelectConfig,
  type ItemPresentationResolver,
  type PresentationRefreshResult,
  type DatasetReplacementResult,
} from "@smilodon/core";
import { Select, type SelectHandle, type SelectItem } from "../src/index";

type LocalizedItem = SelectItem & { value: string; label: string };

const EN: LocalizedItem[] = [
  { value: "a", label: "Apple" },
  { value: "b", label: "Banana" },
  { value: "c", label: "Cherry" },
  { value: "d", label: "Date" },
  { value: "e", label: "Elderberry" },
  { value: "f", label: "Fig" },
  { value: "g", label: "Grape" },
  { value: "h", label: "Honeydew" },
  { value: "i", label: "Kiwi" },
  { value: "j", label: "Lemon" },
  { value: "k", label: "Mango" },
  { value: "l", label: "Nectarine" },
  { value: "m", label: "Orange" },
  { value: "n", label: "Papaya" },
  { value: "o", label: "Quince" },
  { value: "p", label: "Raspberry" },
  { value: "q", label: "Strawberry" },
  { value: "r", label: "Tangerine" },
];

const FA_LABELS: Record<string, string> = {
  a: "سیب", b: "موز", c: "گیلاس", d: "خرما", e: "انگورفرنگی", f: "انجیر",
  g: "انگور", h: "طالبی", i: "کیوی", j: "لیمو", k: "انبه", l: "شلیل",
  m: "پرتقال", n: "پاپایا", o: "به", p: "تمشک", q: "توت‌فرنگی", r: "نارنگی",
};

function localeResolver(lang: "en" | "fa"): ItemPresentationResolver {
  return (record) => {
    const item = record.item as LocalizedItem;
    const nextLabel = lang === "fa" ? FA_LABELS[item.value] : EN.find((e) => e.value === item.value)!.label;
    if (nextLabel === record.label) return { unchanged: true };
    return { item: { ...item, label: nextLabel } };
  };
}

type LoadMoreDetail = { page: number; items: unknown[]; request: { requestId: string; queryGeneration: number } };

async function awaitReady(host: EnhancedSelect, seed: LocalizedItem[]): Promise<void> {
  // Drive the same acknowledged test seams the core suite uses so the React
  // forwarding surface is exercised against a real coordinator without
  // depending on the facade's asynchronous local-mode auto-start timing.
  await waitFor(() => expect(host.getDataLoadingState().connected).toBe(true));
  host.setItems(seed.slice());
  (host as any)._enableAcknowledgedDataLoadingForTest(
    { dataLoading: { protocol: "acknowledged", searchMode: "local", paginationMode: "page", fetchLimit: 6 }, infiniteScroll: { pageSize: 6, initialPage: 1 } },
    { hasMore: true },
  );
  await (host as any)._setAcknowledgedDataLoadingReadyForTest();
}

async function loadCumulativePage(
  host: EnhancedSelect,
  loads: LoadMoreDetail[],
  cumulative: LocalizedItem[],
): Promise<void> {
  const before = loads.length;
  await (host as any)._loadMoreItems("manual");
  await vi.waitFor(() => {
    if (loads.length <= before) throw new Error("waiting for loadMore");
  }, { timeout: 2000 });
  const request = loads[loads.length - 1].request;
  const result = await (host as any)._completeDataRequestForTest({
    requestId: request.requestId,
    queryGeneration: request.queryGeneration,
    status: "succeeded",
    items: cumulative.slice(),
    hasMore: true,
  });
  expect(result).toBe("accepted");
}

function coordinatorItems(host: EnhancedSelect): unknown[] {
  return (host as any)._dataRequestCoordinator.getSnapshot().items as unknown[];
}

async function mountLocalPage(ref: React.RefObject<SelectHandle | null>, multi = true) {
  const view = render(
    <Select
      ref={ref}
      items={EN}
      multiple={multi}
      infiniteScroll
      pageSize={6}
    />,
  );
  const host = view.container.querySelector("enhanced-select") as EnhancedSelect;
  await awaitReady(host, EN);
  const loads: LoadMoreDetail[] = [];
  host.addEventListener("loadMore", (event) =>
    loads.push((event as CustomEvent<LoadMoreDetail>).detail),
  );
  return { view, host, loads };
}

async function loadThreePagesAndSelect(host: EnhancedSelect, loads: LoadMoreDetail[], value: string[]) {
  await loadCumulativePage(host, loads, EN.slice(0, 12));
  await loadCumulativePage(host, loads, EN.slice(0, 18));
  expect(coordinatorItems(host)).toHaveLength(18);
  host.setSelectedValues(value);
}

describe("Issue #144 — React presentation-refresh forwarding", () => {
  beforeAll(() => {
    if (!customElements.get("enhanced-select")) {
      customElements.define("enhanced-select", EnhancedSelect);
    }
  });

  beforeEach(() => resetSelectConfig());
  afterEach(() => {
    cleanup();
    document.body.replaceChildren();
    resetSelectConfig();
    vi.unstubAllGlobals();
  });

  it("forwards refreshItemPresentation through the typed ref to the core element", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const ref = createRef<SelectHandle>();
    const { host, loads } = await mountLocalPage(ref);
    await loadThreePagesAndSelect(host, loads, ["i"]);
    expect(ref.current!.getSelectedItems()[0]).toMatchObject({ value: "i", label: "Kiwi" });

    const spy = vi.spyOn(host, "refreshItemPresentation");
    const resolver = localeResolver("fa");
    const options = { revision: 1 };
    let result: PresentationRefreshResult | undefined;
    await act(async () => {
      result = await ref.current!.refreshItemPresentation(resolver, options);
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(resolver, options);
    expect(result).toEqual({ status: "applied", revision: 1 });
    expect(ref.current!.getSelectedItems()[0]).toMatchObject({ value: "i", label: FA_LABELS.i });
    expect((ref.current!.getSelectedValues() as string[])).toEqual(["i"]);
  });

  it("forwards replaceDataSet through the typed ref to the core element", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const ref = createRef<SelectHandle>();
    const { host, loads } = await mountLocalPage(ref);
    await loadThreePagesAndSelect(host, loads, ["i"]);

    const spy = vi.spyOn(host, "replaceDataSet");
    const dataset = { items: [{ value: "i", label: "Kiwi (fresh)" }, { value: "x", label: "Xigua" }], initialPage: 1, hasMore: false };
    let result: DatasetReplacementResult | undefined;
    await act(async () => {
      result = await ref.current!.replaceDataSet(dataset);
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: "applied" });
    expect(coordinatorItems(host)).toHaveLength(2);
    expect(ref.current!.getSelectedItems()[0]).toMatchObject({ value: "i", label: "Kiwi (fresh)" });
  });

  it("keeps handle identity stable across refresh and a subsequent rerender without restoring obsolete data", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const ref = createRef<SelectHandle>();
    const { view, host, loads } = await mountLocalPage(ref);
    await loadThreePagesAndSelect(host, loads, ["i"]);

    const handle = ref.current!;
    await act(async () => {
      await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    });
    expect(ref.current).toBe(handle);

    // A React rerender with the identical English `items` prop must NOT resync
    // stale English data back over the refreshed accepted set.
    const setItems = vi.spyOn(host, "setItems");
    await act(async () => {
      view.rerender(
        <Select
          ref={ref}
          items={EN}
          multiple
          infiniteScroll
          pageSize={6}
        />,
      );
    });
    expect(setItems).not.toHaveBeenCalled();
    expect(coordinatorItems(host)).toHaveLength(18);
    expect(ref.current!.getSelectedItems()[0]).toMatchObject({ value: "i", label: FA_LABELS.i });
  });

  it("returns unsupported instead of throwing when the element lacks the API", async () => {
    const ref = createRef<SelectHandle>();
    const { container } = render(<Select ref={ref} items={EN} />);
    const host = container.querySelector("enhanced-select") as EnhancedSelect;
    await waitFor(() => expect(host.isConnected).toBe(true));

    // Simulate a core build lacking the new methods by hiding them at instance level.
    const originalRefresh = Object.getOwnPropertyDescriptor(host, "refreshItemPresentation");
    const originalReplace = Object.getOwnPropertyDescriptor(host, "replaceDataSet");
    (host as any).refreshItemPresentation = undefined;
    (host as any).replaceDataSet = undefined;

    const refresh = await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    const replace = await ref.current!.replaceDataSet({ items: [], initialPage: 1, hasMore: false });
    expect(refresh).toMatchObject({ status: "unsupported" });
    expect(replace).toMatchObject({ status: "unsupported" });

    if (originalRefresh) Object.defineProperty(host, "refreshItemPresentation", originalRefresh);
    if (originalReplace) Object.defineProperty(host, "replaceDataSet", originalReplace);
  });

  it("behaves consistently under Strict Mode double-invocation", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const ref = createRef<SelectHandle>();
    const view = render(
      <StrictMode>
        <Select
          ref={ref}
          items={EN}
          multiple
          infiniteScroll
          pageSize={6}
        />
      </StrictMode>,
    );
    const host = view.container.querySelector("enhanced-select") as EnhancedSelect;
    await awaitReady(host, EN);
    const loads: LoadMoreDetail[] = [];
    host.addEventListener("loadMore", (event) =>
      loads.push((event as CustomEvent<LoadMoreDetail>).detail),
    );
    await loadThreePagesAndSelect(host, loads, ["i"]);

    let result: PresentationRefreshResult | undefined;
    await act(async () => {
      result = await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    });
    expect(result).toEqual({ status: "applied", revision: 1 });
    expect(ref.current!.getSelectedItems()[0]).toMatchObject({ value: "i", label: FA_LABELS.i });
    expect(coordinatorItems(host)).toHaveLength(18);
  });
});
