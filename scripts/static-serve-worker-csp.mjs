// Static server for the WorkerManager strict-CSP browser verification
// (Workstream B — TL-SMILODON-PRODUCT-HARDENING-001).
//
// Serves the built `packages/core/dist` assets under two routes:
//   /strict/*   -> CSP WITHOUT `unsafe-eval` and with `worker-src 'self'`
//   /blocked/*  -> CSP WITHOUT `unsafe-eval` and with `worker-src 'none'`
//
// Playwright owns this process via `webServer`, so it shares the runner's
// lifecycle. No external origins are contacted.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const ROOT = process.env.WORKER_CSP_STATIC_ROOT ?? "packages/core/dist";
const PORT = Number(process.env.WORKER_CSP_STATIC_PORT ?? 5191);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
};

// Strict policy shared by both routes:
//   - script-src 'self' (NO 'unsafe-eval' → new Function() / eval() blocked)
//   - no 'unsafe-inline'
//   - worker-src is 'self' for the allowed route, 'none' for the blocked route
const BASE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function cspFor(route) {
  const workerSrc = route === "blocked" ? "'none'" : "'self'";
  return `${BASE_CSP}; worker-src ${workerSrc}`;
}

function fixtureHtml(route) {
  // The bootstrap script is a separate same-origin module file so the strict
  // `script-src 'self'` policy allows it (no 'unsafe-inline').
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Smilodon WorkerManager strict CSP (${route})</title>
</head>
<body>
  <div id="status">loading</div>
  <script type="module" src="./fixture.js"></script>
</body>
</html>`;
}

const FIXTURE_JS = `import { WorkerManager, detectEnvironment, CSPFeatures } from './index.js';
window.__WorkerManager = WorkerManager;
window.__detectEnvironment = detectEnvironment;
window.__CSPFeatures = CSPFeatures;
window.__cspViolations = [];
document.addEventListener('securitypolicyviolation', (event) => {
  window.__cspViolations.push({
    violatedDirective: event.violatedDirective,
    effectiveDirective: event.effectiveDirective,
    blockedURI: event.blockedURI,
    disposition: event.disposition,
  });
});
window.__cspReady = true;
document.getElementById('status').textContent = 'ready';
`;

// Probe served as a same-origin module (so CSP 'script-src self' allows it).
// Verifies that dynamic code evaluation is blocked inside a real page script
// (Playwright's own page.evaluate is CDP-exempt and would not be a valid probe).
const PROBE_JS = `window.__probeDynamicEval = function () {
  let evalBlocked = false;
  let fnBlocked = false;
  try { (0, eval)('1 + 1'); } catch (e) { evalBlocked = true; }
  try { new Function('return 1')(); } catch (e) { fnBlocked = true; }
  return { evalBlocked, fnBlocked };
};
`;

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = decodeURIComponent(url.pathname);
    const segments = pathname.split("/").filter(Boolean);
    const route = segments[0];

    if (route !== "strict" && route !== "blocked") {
      res.writeHead(404).end("not found");
      return;
    }
    const rest = segments.slice(1).join("/");
    if (!rest || rest === "index.html") {
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": cspFor(route),
        "cache-control": "no-store",
      });
      res.end(fixtureHtml(route));
      return;
    }
    if (rest === "fixture.js") {
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "content-security-policy": cspFor(route),
        "cache-control": "no-store",
      });
      res.end(FIXTURE_JS);
      return;
    }
    if (rest === "probe.js") {
      res.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "content-security-policy": cspFor(route),
        "cache-control": "no-store",
      });
      res.end(PROBE_JS);
      return;
    }

    const filePath = normalize(join(ROOT, rest));
    if (!filePath.startsWith(normalize(ROOT))) {
      res.writeHead(403).end("forbidden");
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, {
      "content-type": TYPES[extname(filePath)] ?? "application/octet-stream",
      "content-security-policy": cspFor(route),
      "cache-control": "no-store",
    });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`worker-csp-static serving ${ROOT} on http://127.0.0.1:${PORT}/`);
});
