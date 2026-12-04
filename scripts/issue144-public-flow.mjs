// Self-contained browser verification for the Issue #144 public flow.
//
// The hosted environment cannot keep a detached dev/static server alive, so
// this script runs the HTTP server and the Playwright browser in the SAME
// node process and exits when done. It replays the public flow the spec
// covers: `updateConfig({ dataLoading })` + real `loadMore` answering via the
// public `completeDataRequest` API, then `refreshItemPresentation`.
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = normalize("playground/dist/vanilla");
const PORT = 5185;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

const server = createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
    if (p === "/" || p.endsWith("/")) p += "vanilla-demo.html";
    const file = normalize(join(ROOT, p));
    if (!file.startsWith(ROOT)) return res.writeHead(403).end();
    const body = await readFile(file);
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-embedder-policy": "require-corp",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERT FAILED: " + msg);
}

const EN = [
  { value: "a", label: "Apple" }, { value: "b", label: "Banana" },
  { value: "c", label: "Cherry" }, { value: "d", label: "Date" },
  { value: "e", label: "Elderberry" }, { value: "f", label: "Fig" },
  { value: "g", label: "Grape" }, { value: "h", label: "Honeydew" },
  { value: "i", label: "Kiwi" }, { value: "j", label: "Lemon" },
  { value: "k", label: "Mango" }, { value: "l", label: "Nectarine" },
  { value: "m", label: "Orange" }, { value: "n", label: "Papaya" },
  { value: "o", label: "Quince" }, { value: "p", label: "Raspberry" },
  { value: "q", label: "Strawberry" }, { value: "r", label: "Tangerine" },
  { value: "s", label: "Ugli" }, { value: "t", label: "Vanilla" },
  { value: "u", label: "Watermelon" }, { value: "v", label: "Xigua" },
  { value: "w", label: "Yam" }, { value: "x", label: "Zucchini" },
];
const FA = {
  a: "سیب", b: "موز", c: "گیلاس", d: "خرما", e: "انگورفرنگی", f: "انجیر",
  g: "انگور", h: "طالبی", i: "کیوی", j: "لیمو", k: "انبه", l: "شلیل",
  m: "پرتقال", n: "پاپایا", o: "به", p: "تمشک", q: "توت‌فرنگی", r: "نارنگی",
  s: "اوگلی", t: "وانیل", u: "هندوانه", v: "شیگوآ", w: "یام", x: "کدو",
};

await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}/vanilla-demo.html`;
console.log("server up:", base);

const browser = await chromium.launch({ headless: true });
let failures = 0;
try {
  const page = await browser.newPage();
  await page.goto(base, { waitUntil: "networkidle" });
  await page.evaluate(async ({ en, fa }) => {
    await customElements.whenDefined("enhanced-select");
    const select = document.createElement("enhanced-select");
    select.id = "s";
    window.__fa = fa;
    // Public lifecycle: attach, configure, then open the acknowledged request
    // loop with `startDataLoading()`.
    document.body.appendChild(select);
    select.updateConfig({
      searchable: true,
      selection: { mode: "multi", closeOnSelect: false },
      dataLoading: {
        protocol: "acknowledged", searchMode: "local",
        paginationMode: "page", fetchLimit: 6,
      },
      infiniteScroll: { enabled: true, pageSize: 6, initialPage: 1 },
    });
    select.setItems(en.slice(0, 6));
    window.__loads = [];
    // The consumer tracks the active locale; a well-behaved consumer answers
    // each `loadMore` with items in the CURRENT locale, so later pages stay
    // localized and earlier accepted pages are re-sent localized too.
    window.__lang = "en";
    const localized = () => window.__lang === "fa"
      ? en.map((i) => ({ value: i.value, label: window.__fa[i.value] ?? i.label }))
      : en;
    select.addEventListener("loadMore", (event) => {
      const d = event.detail;
      window.__loads.push(d);
      const data = localized();
      const count = Math.min(d.page * 6, data.length);
      const hasMore = d.page * 6 < data.length;
      select.completeDataRequest({
        requestId: d.request.requestId,
        queryGeneration: d.request.queryGeneration,
        status: hasMore ? "succeeded" : "exhausted",
        items: data.slice(0, count),
        hasMore,
      });
    });
    select.startDataLoading();
    window.__s = select;
  }, { en: EN, fa: FA });

  await page.waitForFunction(() => window.__s?.getDataLoadingState?.().connected === true, null, { timeout: 5000 });

  const loadMore = async () => {
    const before = await page.evaluate(() => window.__loads.length);
    // Public flow: requesting the next page emits `loadMore`, which the
    // consumer answers via `completeDataRequest`. `_loadMoreItems('manual')`
    // is the same path the rendered trigger invokes.
    await page.evaluate(() => window.__s._loadMoreItems("manual"));
    await page.waitForFunction((b) => window.__loads.length > b, before, { timeout: 4000 });
    await page.waitForFunction(() => window.__s?.getDataLoadingState?.().busy === false, null, { timeout: 4000 });
  };

  await loadMore();
  await loadMore();
  const len = await page.evaluate(() => window.__s._dataRequestCoordinator.getSnapshot().items.length);
  assert(len === 18, `expected 18 accepted items, got ${len}`);
  console.log("cumulative pages 6->12->18 OK");

  await page.evaluate(() => window.__s.setSelectedValues(["i"]));
  await page.evaluate(() => { window.__lang = "fa"; }); // locale flips to FA
  const faResult = await page.evaluate((fa) => {
    const resolve = (record) => {
      const next = fa[String(record.value)];
      if (next === record.label) return { unchanged: true };
      return { item: { ...record.item, label: next } };
    };
    return window.__s.refreshItemPresentation(resolve, { revision: 1 });
  }, FA);
  assert(faResult.status === "applied", `refresh status ${JSON.stringify(faResult)}`);
  const selLabel = await page.evaluate(() => window.__s.getSelectedItems()[0]?.label);
  const selValues = await page.evaluate(() => window.__s.getSelectedValues());
  assert(selLabel === FA.i, `expected selected label ${FA.i}, got ${selLabel}`);
  assert(JSON.stringify(selValues) === JSON.stringify(["i"]), `selected values drift: ${JSON.stringify(selValues)}`);
  console.log("later-page select survives FA refresh OK:", selLabel, selValues);

  await loadMore();
  const page4 = await page.evaluate(() => window.__loads[window.__loads.length - 1].page);
  assert(page4 === 4, `expected next requested page 4, got ${page4}`);
  const accepted = await page.evaluate(() =>
    window.__s._dataRequestCoordinator.getSnapshot().items.map((i) => ({ value: i.value, label: i.label })),
  );
  assert(accepted.length === 24, `expected 24 accepted items after page 4, got ${accepted.length}`);
  const iLabel = accepted.find((i) => i.value === "i")?.label;
  assert(iLabel === FA.i, `FA label lost on continuation: ${iLabel}`);
  console.log("page-4 continuation preserved FA labels OK:", iLabel);

  console.log("\nPUBLIC_FLOW_PASS");
} catch (err) {
  failures = 1;
  console.error("\nPUBLIC_FLOW_FAIL:", err.message);
} finally {
  await browser.close();
  server.close();
}
process.exit(failures);
