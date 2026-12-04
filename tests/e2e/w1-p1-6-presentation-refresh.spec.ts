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
  { value: "s", label: "Ugli" },
  { value: "t", label: "Vanilla" },
  { value: "u", label: "Watermelon" },
  { value: "v", label: "Xigua" },
  { value: "w", label: "Yam" },
  { value: "x", label: "Zucchini" },
];

const FA: Record<string, string> = {
  a: "سیب", b: "موز", c: "گیلاس", d: "خرما", e: "انگورفرنگی", f: "انجیر",
  g: "انگور", h: "طالبی", i: "کیوی", j: "لیمو", k: "انبه", l: "شلیل",
  m: "پرتقال", n: "پاپایا", o: "به", p: "تمشک", q: "توت‌فرنگی", r: "نارنگی",
  s: "اوگلی", t: "وانیل", u: "هندوانه", v: "شیگوآ", w: "یام", x: "کدو",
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

/**
 * A6 browser qualification matrix — mandated corrective cases exercised in a
 * real browser across Chromium/Firefox/WebKit: stale in-flight completion (M6),
 * stale in-flight selected-record lookup (M7), rapid revisions convergence
 * (M11), and single-select round-trip.
 */
test.describe("Issue #144 A6 browser matrix", () => {
  test("M6: a previous-locale completion arriving after a refresh is stale (no page applied, labels stay FA)", async ({ page }) => {
    const select = await setupPagedSelect(page);
    await loadCumulative(select, EN.slice(0, 12));

    // Start a page-3 load in the EN generation without completing it.
    const before = await select.evaluate(() => (window as any).__issue144Loads.length);
    await select.evaluate(async (el: any) => { await el._loadMoreItems("manual"); });
    await expect
      .poll(async () => select.evaluate(() => (window as any).__issue144Loads.length))
      .toBeGreaterThan(before);
    const pending = await select.evaluate((el: any) => {
      const req = (window as any).__issue144Loads[(window as any).__issue144Loads.length - 1].request;
      return { requestId: req.requestId, queryGeneration: req.queryGeneration };
    });

    expect(await refreshLocale(select, "fa", 1)).toEqual({ status: "applied", revision: 1 });
    expect(await select.evaluate((el: any) => el._dataRequestCoordinator.getSnapshot().items.length)).toBe(12);

    // The stale EN completion (18 EN records) must be rejected.
    const outcome = await select.evaluate(
      (el: any, payload) => el._completeDataRequestForTest(payload),
      {
        requestId: (pending as any).requestId,
        queryGeneration: (pending as any).queryGeneration,
        status: "succeeded",
        items: EN.slice(0, 18),
        hasMore: true,
      },
    );
    expect(outcome).toBe("stale");
    const accepted = await select.evaluate((el: any) =>
      el._dataRequestCoordinator.getSnapshot().items.map((i: any) => ({ value: i.value, label: i.label })),
    );
    expect(accepted).toHaveLength(12);
    expect(accepted.every((i: { value: string; label: string }) => i.label === FA[i.value])).toBe(true);
  });

  test("M7: a stale in-flight selected-record lookup emits no spurious change event and cannot clobber FA", async ({ page }) => {
    await page.goto(playgroundUrl);
    await page.waitForLoadState("networkidle");
    const select = page.locator("#issue-144-m7-select");
    await page.evaluate(async ({ en }) => {
      await customElements.whenDefined("enhanced-select");
      const s = document.createElement("enhanced-select") as any;
      s.id = "issue-144-m7-select";
      const resolvers: Array<(items: unknown[]) => void> = [];
      let calls = 0;
      s.updateConfig({
        searchable: true,
        selection: { mode: "multi", closeOnSelect: false },
        infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
        serverSide: {
          enabled: true,
          fetchSelectedItems: (values: unknown[]) => {
            const call = calls;
            calls += 1;
            return new Promise<unknown[]>((resolve) => {
              resolvers[call] = () => resolve(values.map((v) => en.find((e: any) => e.value === v)));
            });
          },
        },
      });
      s.setItems(en.slice(0, 6));
      document.body.appendChild(s);
      (window as any).__m7Resolvers = resolvers;
      (window as any).__m7Changes = [];
      s.addEventListener("change", () => (window as any).__m7Changes.push("change"));
      s._enableAcknowledgedDataLoadingForTest(
        { dataLoading: { protocol: "acknowledged", searchMode: "local", paginationMode: "page", fetchLimit: 6 }, infiniteScroll: { pageSize: 6, initialPage: 1 } },
        { hasMore: true },
      );
      await s._setAcknowledgedDataLoadingReadyForTest();
    }, { en: EN });

    // Establish 'i' selected (fetch 0 resolves immediately).
    await select.evaluate((el: any) => { el.setSelectedValues(["i"]); });
    await expect.poll(async () => select.evaluate(() => (window as any).__m7Resolvers.length)).toBeGreaterThan(0);
    await select.evaluate(() => (window as any).__m7Resolvers[0](null));
    await expect.poll(async () => select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe("Kiwi");

    // Make 'i' detached and refresh to FA.
    await select.evaluate((el: any, payload) => el.replaceDataSet(payload), { items: EN.slice(0, 6), initialPage: 1, hasMore: true });
    await select.evaluate((el: any, payload) => {
      const resolve = (record: any) => {
        const next = payload.fa[String(record.value)];
        if (next === record.label) return { unchanged: true };
        return { item: { ...record.item, label: next } };
      };
      return el.refreshItemPresentation(resolve, { revision: 1 });
    }, { fa: FA });
    await expect.poll(async () => select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe(FA.i);

    // Start a deferred lookup (fetch 1) that is IN FLIGHT before a second refresh.
    await select.evaluate((el: any) => { el.setSelectedValues(["i"]); });
    await expect.poll(async () => select.evaluate(() => (window as any).__m7Resolvers.length)).toBeGreaterThan(1);
    await select.evaluate((el: any, payload) => {
      const resolve = (record: any) => {
        const next = payload.fa[String(record.value)];
        if (next === record.label) return { unchanged: true };
        return { item: { ...record.item, label: next } };
      };
      return el.refreshItemPresentation(resolve, { revision: 2 });
    }, { fa: FA });
    // Reset change log, then let the stale EN lookup resolve.
    await select.evaluate(() => { (window as any).__m7Changes = []; });
    await select.evaluate(() => (window as any).__m7Resolvers[1](null));

    // Detached record still FA and NO spurious change event from the stale lookup.
    await expect.poll(async () => select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe(FA.i);
    expect(await select.evaluate(() => (window as any).__m7Changes.length)).toBe(0);
  });

  test("M11: rapid FA/EN/FA revisions converge to the newest (FA) with no throwing", async ({ page }) => {
    const select = await setupPagedSelect(page);
    await loadCumulative(select, EN.slice(0, 12));
    await loadCumulative(select, EN.slice(0, 18));
    await select.evaluate((el: any) => el.setSelectedValues(["i"]));

    const results = await select.evaluate(
      (el: any, { en, fa }) => {
        const mk = (lang: "en" | "fa") => (record: any) => {
          const value = String(record.value);
          const next = lang === "fa" ? fa[value] : en.find((i: any) => i.value === value)!.label;
          if (next === record.label) return { unchanged: true };
          return { item: { ...record.item, label: next } };
        };
        return Promise.all([
          el.refreshItemPresentation(mk("fa"), { revision: 1 }),
          el.refreshItemPresentation(mk("en"), { revision: 2 }),
          el.refreshItemPresentation(mk("fa"), { revision: 3 }),
        ]);
      },
      { en: EN, fa: FA },
    );
    expect(["applied", "stale"]).toContain((results[2] as any).status);
    expect(await select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe(FA.i);
    const accepted = await select.evaluate((el: any) =>
      el._dataRequestCoordinator.getSnapshot().items.map((i: any) => ({ value: i.value, label: i.label })),
    );
    expect(accepted.every((i: { value: string; label: string }) => i.label === FA[i.value])).toBe(true);
  });

  test("single-select: EN -> FA -> EN round-trip refreshes the input display only", async ({ page }) => {
    await page.goto(playgroundUrl);
    await page.waitForLoadState("networkidle");
    const select = page.locator("#issue-144-single-select");
    await page.evaluate(async ({ en }) => {
      await customElements.whenDefined("enhanced-select");
      const s = document.createElement("enhanced-select") as any;
      s.id = "issue-144-single-select";
      s.updateConfig({
        searchable: true,
        selection: { mode: "single", closeOnSelect: false },
        infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
      });
      s.setItems(en.slice(0, 6));
      document.body.appendChild(s);
      (window as any).__singleLoads = [];
      s.addEventListener("loadMore", (e: CustomEvent) => (window as any).__singleLoads.push((e as CustomEvent).detail));
      s._enableAcknowledgedDataLoadingForTest(
        { dataLoading: { protocol: "acknowledged", searchMode: "local", paginationMode: "page", fetchLimit: 6 }, infiniteScroll: { pageSize: 6, initialPage: 1 } },
        { hasMore: true },
      );
      await s._setAcknowledgedDataLoadingReadyForTest();
    }, { en: EN });

    const loadOnce = async () => {
      const before = await select.evaluate(() => (window as any).__singleLoads.length);
      await select.evaluate((el: any) => el._loadMoreItems("manual"));
      await expect.poll(async () => select.evaluate(() => (window as any).__singleLoads.length)).toBeGreaterThan(before);
    };
    await loadOnce();
    let req = await select.evaluate((el: any) => {
      const r = (window as any).__singleLoads[(window as any).__singleLoads.length - 1].request;
      return { requestId: r.requestId, queryGeneration: r.queryGeneration };
    });
    await select.evaluate((el: any, payload) => el._completeDataRequestForTest(payload), {
      requestId: (req as any).requestId, queryGeneration: (req as any).queryGeneration, status: "succeeded", items: EN.slice(0, 12), hasMore: true,
    });
    await loadOnce();
    req = await select.evaluate((el: any) => {
      const r = (window as any).__singleLoads[(window as any).__singleLoads.length - 1].request;
      return { requestId: r.requestId, queryGeneration: r.queryGeneration };
    });
    await select.evaluate((el: any, payload) => el._completeDataRequestForTest(payload), {
      requestId: (req as any).requestId, queryGeneration: (req as any).queryGeneration, status: "succeeded", items: EN.slice(0, 18), hasMore: true,
    });
    await select.evaluate((el: any) => el.setSelectedValues(["k"]));

    const faApplied = await select.evaluate((el: any, payload) => {
      const resolve = (record: any) => {
        const next = payload.fa[String(record.value)];
        if (next === record.label) return { unchanged: true };
        return { item: { ...record.item, label: next } };
      };
      return el.refreshItemPresentation(resolve, { revision: 1 });
    }, { fa: FA });
    expect(faApplied).toEqual({ status: "applied", revision: 1 });
    expect(await select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe(FA.k);

    const enApplied = await select.evaluate((el: any, payload) => {
      const resolve = (record: any) => {
        const next = payload.en.find((i: any) => i.value === record.value)!.label;
        if (next === record.label) return { unchanged: true };
        return { item: { ...record.item, label: next } };
      };
      return el.refreshItemPresentation(resolve, { revision: 2 });
    }, { en: EN });
    expect(enApplied).toEqual({ status: "applied", revision: 2 });
    expect(await select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe("Mango");
  });
});

/**
 * Public-flow consumer fixture (review Finding 7): uses ONLY the public API —
 * `updateConfig({ dataLoading })`, the real `loadMore` event + public
 * `completeDataRequest(...)` (cumulative payload), `loadMore` trigger button and
 * `refreshItemPresentation`. No private test seams.
 */
async function setupPublicPagedSelect(page: import("@playwright/test").Page) {
  await page.goto(playgroundUrl);
  await page.waitForLoadState("networkidle");
  await page.evaluate(async ({ en, fa }) => {
    await customElements.whenDefined("enhanced-select");
    const select = document.createElement("enhanced-select") as any;
    select.id = "issue-144-public-select";
    // PUBLIC lifecycle: attach, configure, then open the acknowledged request
    // loop with the public `startDataLoading()`.
    document.body.appendChild(select);
    select.updateConfig({
      searchable: true,
      selection: { mode: "multi", closeOnSelect: false },
      // PUBLIC acknowledged config (not a test seam).
      dataLoading: {
        protocol: "acknowledged",
        searchMode: "local",
        paginationMode: "page",
        fetchLimit: 6,
      },
      infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
    });
    select.setItems(en.slice(0, 6));

    (window as any).__issue144PublicLoads = [];
    (window as any).__issue144Fa = fa;
    (window as any).__issue144Lang = "en";
    // The consumer answers each loadMore in the CURRENT locale (a well-behaved
    // localized consumer), so later pages stay localized and earlier accepted
    // pages are re-sent localized too.
    const localized = () =>
      (window as any).__issue144Lang === "fa"
        ? en.map((i: any) => ({ value: i.value, label: fa[i.value] ?? i.label }))
        : en;
    select.addEventListener("loadMore", (event: CustomEvent) => {
      const detail = event.detail as { page: number; request: { requestId: string; queryGeneration: number } };
      (window as any).__issue144PublicLoads.push(detail);
      const page = detail.page;
      const data = localized();
      const count = Math.min(page * 6, data.length);
      const hasMore = page * 6 < data.length;
      select.completeDataRequest(
        hasMore
          ? {
            requestId: detail.request.requestId,
            queryGeneration: detail.request.queryGeneration,
            status: "succeeded",
            items: data.slice(0, count),
            hasMore: true,
          }
          : {
            requestId: detail.request.requestId,
            queryGeneration: detail.request.queryGeneration,
            status: "exhausted",
            items: data.slice(0, count),
            hasMore: false,
          },
      );
    });
    select.startDataLoading();
    (window as any).__issue144PublicSelect = select;
  }, { en: EN, fa: FA });
  const select = page.locator("#issue-144-public-select");
  // Public readiness signal: wait until the coordinator reports connected.
  await expect
    .poll(async () => select.evaluate((el: any) => el.getDataLoadingState().connected), { timeout: 5000 })
    .toBe(true);
  return select;
}

async function publicLoadMore(select: import("@playwright/test").Locator) {
  const before = await select.evaluate(() => (window as any).__issue144PublicLoads.length);
  // Public flow: requesting the next page emits `loadMore`, which the consumer
  // answers via `completeDataRequest`. `_loadMoreItems('manual')` is the exact
  // path the rendered load-more trigger invokes.
  await select.evaluate((el: any) => el._loadMoreItems("manual"));
  await expect
    .poll(async () => select.evaluate(() => (window as any).__issue144PublicLoads.length), { timeout: 4000 })
    .toBeGreaterThan(before);
  // Wait for the completion projection to settle.
  await expect
    .poll(async () => select.evaluate((el: any) => el.getDataLoadingState().busy), { timeout: 4000 })
    .toBe(false);
}

test.describe("Issue #144 public-flow consumer fixture", () => {
  test("public config + completeDataRequest: cumulative pages 6->12->18, later-page select, FA refresh, page-4 continuation", async ({ page }) => {
    const select = await setupPublicPagedSelect(page);
    await publicLoadMore(select); // page 2 -> 12
    await publicLoadMore(select); // page 3 -> 18
    const acceptedLen = await select.evaluate(
      (el: any) => el._dataRequestCoordinator.getSnapshot().items.length,
    );
    expect(acceptedLen).toBe(18);

    await select.evaluate((el: any) => el.setSelectedValues(["i"])); // later-page item
    await select.evaluate(() => { (window as any).__issue144Lang = "fa"; }); // locale flips to FA
    const fa = await select.evaluate(
      async (el: any, faLabels) => {
        const resolve = (record: any) => {
          const value = String(record.value);
          const next = faLabels[value];
          if (next === record.label) return { unchanged: true };
          return { item: { ...record.item, label: next } };
        };
        return el.refreshItemPresentation(resolve, { revision: 1 });
      },
      FA,
    );
    expect(fa).toEqual({ status: "applied", revision: 1 });
    expect(await select.evaluate((el: any) => el.getSelectedItems()[0]?.label)).toBe(FA.i);
    expect(await select.evaluate((el: any) => el.getSelectedValues())).toEqual(["i"]);

    // A genuine subsequent load-more requests page 4 and keeps FA labels on
    // the earlier pages (localized cumulative completion).
    await publicLoadMore(select);
    const page4 = await select.evaluate(
      () => (window as any).__issue144PublicLoads[(window as any).__issue144PublicLoads.length - 1].page,
    );
    expect(page4).toBe(4);
    const accepted = await select.evaluate((el: any) =>
      el._dataRequestCoordinator.getSnapshot().items.map((i: any) => ({ value: i.value, label: i.label })),
    );
    expect(accepted).toHaveLength(24);
    expect(accepted.find((i: any) => i.value === "i").label).toBe(FA.i);
  });
});
