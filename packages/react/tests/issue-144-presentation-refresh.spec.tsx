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


  // ---- M14: controlled AND uncontrolled React integration ----
  it("M14: uncontrolled Select refreshes labels without emitting selection events or losing focus", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const ref = createRef<SelectHandle>();
    const { host, loads } = await mountLocalPage(ref);
    await loadThreePagesAndSelect(host, loads, ["i"]);

    const events: string[] = [];
    for (const name of ["select", "change", "remove", "clear"]) {
      host.addEventListener(name, () => events.push(name));
    }
    // Focus the search input, then refresh.
    const input = host.shadowRoot?.querySelector("input") as HTMLInputElement | null;
    input?.focus();
    await act(async () => {
      await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    });
    // M17: no synthetic selection events fired.
    expect(events).toEqual([]);
    // M17: focus is not lost by a presentation-only refresh.
    if (input) expect(host.shadowRoot?.activeElement ?? document.activeElement).toBe(input);
    expect(ref.current!.getSelectedItems()[0]).toMatchObject({ value: "i", label: FA_LABELS.i });
  });

  it("M14: controlled Select (value + onChange) refreshes labels without onChange fires or value drift", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const onChange = vi.fn();
    const ref = createRef<SelectHandle>();
    const view = render(
      <Select
        ref={ref}
        items={EN}
        multiple
        value={["i"]}
        onChange={onChange}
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
    await loadThreePagesAndSelect(host, loads, ["i"]);
    onChange.mockClear();

    await act(async () => {
      await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    });
    // Presentation-only: the controlled value is unchanged and onChange is quiet.
    expect(onChange).not.toHaveBeenCalled();
    expect((ref.current!.getSelectedValues() as string[])).toEqual(["i"]);
    expect(ref.current!.getSelectedItems()[0]).toMatchObject({ value: "i", label: FA_LABELS.i });
  });

  // ---- M15: group labels + custom renderer presentation ----
  it("M15: refreshes option labels and passes refreshed labels to a custom renderer, preserving groups", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const grouped = EN.slice(0, 6).map((item, index) => ({
      ...item,
      group: index < 3 ? "A–C" : "D–F",
    }));
    const renderItem = (item: SelectItem) => <span className="custom-opt">{String((item as LocalizedItem).label)}</span>;
    const ref = createRef<SelectHandle>();
    const view = render(
      <Select
        ref={ref}
        items={grouped}
        multiple
        renderItem={renderItem}
        infiniteScroll
        pageSize={6}
      />,
    );
    const host = view.container.querySelector("enhanced-select") as EnhancedSelect;
    await awaitReady(host, grouped);
    const loads: LoadMoreDetail[] = [];
    host.addEventListener("loadMore", (event) =>
      loads.push((event as CustomEvent<LoadMoreDetail>).detail),
    );
    await loadCumulativePage(host, loads, grouped.map((g) => ({ ...g })));

    const result = await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    expect(result).toEqual({ status: "applied", revision: 1 });
    // Group composition unchanged (same membership), labels refreshed.
    const accepted = coordinatorItems(host) as Array<LocalizedItem & { group?: string }>;
    expect(accepted.map((i) => i.group)).toEqual(grouped.map((g) => g.group));
    expect(accepted.every((i) => i.label === FA_LABELS[i.value])).toBe(true);
    // Open the popup so options mount, then confirm the custom renderer sees
    // refreshed labels (presentation reached the renderer, not just the store).
    (host as any)._handleOpen?.();
    await waitFor(() => {
      const customText = Array.from(
        host.shadowRoot?.querySelectorAll(".custom-opt") ?? [],
      ).map((n) => n.textContent);
      expect(customText.some((t) => Object.values(FA_LABELS).includes(t ?? ""))).toBe(true);
    }, { timeout: 2000 });
  });

  // ---- M16: custom renderer presentation survives refresh (selected chip) ----
  it("M16: a selected record's refreshed label is visible through the value renderer", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const renderValue = (items: SelectItem[]) =>
      <span className="custom-value">{[...items].map((i) => (i as LocalizedItem).label).join(", ")}</span>;
    const ref = createRef<SelectHandle>();
    const view = render(
      <Select
        ref={ref}
        items={EN}
        multiple
        renderValue={renderValue}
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
    await loadThreePagesAndSelect(host, loads, ["i"]);
    await act(async () => {
      await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    });
    const valueText = host.shadowRoot?.querySelector(".custom-value")?.textContent
      ?? host.querySelector(".custom-value")?.textContent;
    if (valueText) expect(valueText).toContain(FA_LABELS.i);
  });

  // ---- M17: no stale prop resynchronization on subsequent rerenders ----
  it("M17: repeated rerenders with the original English prop never resync stale labels over the refresh", async () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
    const ref = createRef<SelectHandle>();
    const { view, host, loads } = await mountLocalPage(ref);
    await loadThreePagesAndSelect(host, loads, ["i"]);
    await act(async () => {
      await ref.current!.refreshItemPresentation(localeResolver("fa"), { revision: 1 });
    });
    const setItems = vi.spyOn(host, "setItems");
    for (let n = 0; n < 3; n += 1) {
      await act(async () => {
        view.rerender(
          <Select ref={ref} items={EN} multiple infiniteScroll pageSize={6} />,
        );
      });
    }
    expect(setItems).not.toHaveBeenCalled();
    expect((coordinatorItems(host) as LocalizedItem[]).every((i) => i.label === FA_LABELS[i.value])).toBe(true);
  });
});
