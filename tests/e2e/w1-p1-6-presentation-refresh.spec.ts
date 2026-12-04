import { expect, test } from "@playwright/test";

const playgroundUrl =
  process.env.SMILODON_PLAYGROUND_URL ?? "http://localhost:5173/vanilla-demo.html";

/**
 * Issue #144 — item presentation refresh under acknowledged pagination.
 *
 * Reproduces the reported consumer flow in a real browser: a later-page item is
 * selected, the app locale flips, and the consumer refreshes presentation via
 * `refreshItemPresentation` instead of `setItems`. The cumulative accepted pages
 * (6 -> 12 -> 18) and the selection identity must survive, and the selected
 * label must show the new locale.
 */

type LoadMoreDetail = {
  page: number;
  request: { requestId: string; queryGeneration: number };
};

const EN: Array<{ value: string; label: string }> = [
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

const FA: Record<string, string> = {
  a: "سیب", b: "موز", c: "گیلاس", d: "خرما", e: "انگورفرنگی", f: "انجیر",
  g: "انگور", h: "طالبی", i: "کیوی", j: "لیمو", k: "انبه", l: "شلیل",
  m: "پرتقال", n: "پاپایا", o: "به", p: "تمشک", q: "توت‌فرنگی", r: "نارنگی",
};

const selectLocator = () => "#issue-144-presentation-select";

async function setupPagedSelect(page: import("@playwright/test").Page) {
  await page.goto(playgroundUrl);
  await page.waitForLoadState("networkidle");
  await page.evaluate(
    async ({ en }) => {
      await customElements.whenDefined("enhanced-select");
      const select = document.createElement("enhanced-select") as any;
      select.id = "issue-144-presentation-select";
      select.updateConfig({
        searchable: true,
        selection: { mode: "multi", closeOnSelect: false },
        infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
      });
      select.setItems(en.slice(0, 6));
      document.body.appendChild(select);

      (window as any).__issue144Loads = [];
      (window as any).__issue144Select = select;
      select.addEventListener("loadMore", (event: CustomEvent) => {
        (window as any).__issue144Loads.push(event.detail);
      });

      select._enableAcknowledgedDataLoadingForTest(
        {
          dataLoading: {
            protocol: "acknowledged",
            searchMode: "local",
            paginationMode: "page",
            fetchLimit: 6,
          },
          infiniteScroll: { pageSize: 6, initialPage: 1 },
        },
        { hasMore: true },
      );
      await select._setAcknowledgedDataLoadingReadyForTest();
    },
    { en: EN },
  );
  return page.locator(selectLocator());
}

async function loadCumulative(
  select: import("@playwright/test").Locator,
  cumulative: Array<{ value: string; label: string }>,
) {
  const before = await select.evaluate(() => (window as any).__issue144Loads.length);
  await select.evaluate(async (element: any) => {
    await element._loadMoreItems("manual");
  });
  await expect
    .poll(async () => select.evaluate(() => (window as any).__issue144Loads.length))
    .toBeGreaterThan(before);
  const request = (await select.evaluate(
    () => (window as any).__issue144Loads[(window as any).__issue144Loads.length - 1].request,
  )) as LoadMoreDetail["request"];
  const result = await select.evaluate(
    async (element: any, payload) => {
      return element._completeDataRequestForTest(payload);
    },
    {
      requestId: request.requestId,
      queryGeneration: request.queryGeneration,
      status: "succeeded",
      items: cumulative,
      hasMore: true,
    },
  );
  expect(result).toBe("accepted");
}

async function refreshLocale(
  select: import("@playwright/test").Locator,
  lang: "en" | "fa",
  revision: number,
) {
  return select.evaluate(
    async (element: any, { lang, revision, en, fa }) => {
      const resolve = (record: any) => {
        const value = String(record.value);
        const nextLabel = lang === "fa" ? fa[value] : (en.find((i: any) => i.value === value)!.label);
        if (nextLabel === record.label) return { unchanged: true };
        return { item: { ...record.item, label: nextLabel } };
      };
      return element.refreshItemPresentation(resolve, { revision });
    },
    { lang, revision, en: EN, fa: FA },
  );
}

test.describe("Issue #144 presentation refresh", () => {
  test("switches locale on a later-page selection and preserves cumulative pages (single)", async ({ page }) => {
    const select = await setupPagedSelect(page);
    await loadCumulative(select, EN.slice(0, 12));
    await loadCumulative(select, EN.slice(0, 18));
    expect(await select.evaluate((el: any) => el._dataRequestCoordinator.getSnapshot().items.length)).toBe(18);

    await select.evaluate((el: any) => el.setSelectedValues(["i"])); // Kiwi on page 3
    expect(
      await select.evaluate((el: any) => el.getSelectedItems()[0]?.label),
    ).toBe("Kiwi");

    const applied = await refreshLocale(select, "fa", 1);
    expect(applied).toEqual({ status: "applied", revision: 1 });

    // Cumulative accepted pages preserved; every label refreshed to FA.
    const accepted = await select.evaluate((el: any) =>
      el._dataRequestCoordinator.getSnapshot().items.map((item: any) => ({ value: item.value, label: item.label })),
    );
    expect(accepted).toHaveLength(18);
    expect(accepted.every((item: { value: string; label: string }) => item.label === FA[item.value])).toBe(true);
    // Selection identity unchanged, selected label refreshed.
    expect(await select.evaluate((el: any) => el.getSelectedValues())).toEqual(["i"]);
    expect(await select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe(FA.i);
    // Pagination not restarted.
    expect(await select.evaluate((el: any) => el.getDataLoadingState().hasMore)).toBe(true);
  });

  test("round-trips EN -> FA -> EN without divergence (multi)", async ({ page }) => {
    const select = await setupPagedSelect(page);
    await loadCumulative(select, EN.slice(0, 12));
    await loadCumulative(select, EN.slice(0, 18));
    await select.evaluate((el: any) => el.setSelectedValues(["i", "b"]));

    expect(await refreshLocale(select, "fa", 1)).toEqual({ status: "applied", revision: 1 });
    expect(await refreshLocale(select, "en", 2)).toEqual({ status: "applied", revision: 2 });

    const selected = await select.evaluate((el: any) =>
      el.getSelectedItems().map((item: any) => ({ value: item.value, label: item.label })),
    );
    expect(selected).toEqual(
      expect.arrayContaining([
        { value: "i", label: "Kiwi" },
        { value: "b", label: "Banana" },
      ]),
    );
  });

  test("rejects a non-monotonic revision as stale without mutating labels", async ({ page }) => {
    const select = await setupPagedSelect(page);
    await loadCumulative(select, EN.slice(0, 12));
    await loadCumulative(select, EN.slice(0, 18));
    await select.evaluate((el: any) => el.setSelectedValues(["i"]));

    expect(await refreshLocale(select, "fa", 5)).toEqual({ status: "applied", revision: 5 });
    expect(await refreshLocale(select, "en", 5)).toEqual({ status: "stale" });
    // Stale refresh did NOT revert to English.
    expect(await select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe(FA.i);
  });
});
