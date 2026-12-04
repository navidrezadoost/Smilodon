// Minimal static file server for the vanilla playground build.
// Used only to execute the Issue #144 public-flow browser fixture in an
// environment that cannot keep a long-lived Vite dev server alive. Playwright
// owns this process via `webServer`, so it shares the runner's lifecycle.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = process.env.ISSUE144_STATIC_ROOT ?? "playground/dist/vanilla";
const PORT = Number(process.env.ISSUE144_STATIC_PORT ?? 5183);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/" || pathname.endsWith("/")) pathname += "vanilla-demo.html";
    const filePath = normalize(join(ROOT, pathname));
    if (!filePath.startsWith(normalize(ROOT))) {
      res.writeHead(403).end("forbidden");
      return;
    }
    const body = await readFile(filePath);
    // COOP/COEP mirror the dev server so cross-isolation behavior is identical.
    res.writeHead(200, {
      "content-type": TYPES[extname(filePath)] ?? "application/octet-stream",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-embedder-policy": "require-corp",
      "cache-control": "no-store",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`issue144-static serving ${ROOT} on http://127.0.0.1:${PORT}/`);
});
