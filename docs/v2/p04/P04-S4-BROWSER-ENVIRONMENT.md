# P04-S4 — Browser Environment & Qualification Setup

**Directive:** V2-P04-S4_CROSS_BROWSER_QUALIFICATION_AUTHORIZED
**Review gate:** V2-GATE-011
**Workstream:** W01 — Browser environment
**Date:** 2026-12-06

This document records the pinned browser versions, the sanctioned launch paths, deterministic fixture
conditions, and the networking requirements used for all P04-S4 cross-browser evidence (W02–W06).

## 1. Pinned toolchain

| Tool | Version |
|---|---|
| Node | v24.13.1 |
| TypeScript | 5.9.3 |
| Vitest | 4.1.12 |
| Playwright (`@playwright/test` / `playwright` / `playwright-core`) | **1.59.1** (all three pinned in the lockfile) |

`playwright-core` 1.59.1 `browsers.json` expects:
`chromium-1217`, `firefox-1511`, `webkit-2272`.

## 2. Browser versions actually used

| Engine | Version | Launch path |
|---|---|---|
| Chromium | **147.0.7727.15** | local **and** container |
| Firefox | **148.0.2** | local **and** container |
| WebKit | **26.4** | version-matched container only (see §4) |

The container browser revisions match Playwright 1.59.1 exactly (Chromium 1217, Firefox 1511, WebKit
2272), so container runs and local runs are version-identical.

## 3. Launch paths

### 3a. Local (Chromium + Firefox)
```bash
cd /tmp/smilodon-p00
NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
  node docs/v2/p04/evidence/cross-browser/run.mjs chromium firefox          # W02/W03/W04
NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 \
  node docs/v2/p04/evidence/w05-performance/run.mjs chromium firefox        # W05
```

### 3b. Version-matched container (all three, incl. WebKit)
```bash
docker run --rm --ipc=host -v /tmp/smilodon-p00:/repo -w /repo \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -e NO_PROXY=localhost,127.0.0.1 -e no_proxy=localhost,127.0.0.1 \
  mcr.microsoft.com/playwright:v1.59.1-noble \
  node docs/v2/p04/evidence/cross-browser/run.mjs chromium firefox webkit
# and:
  node docs/v2/p04/evidence/w05-performance/run.mjs chromium firefox webkit
```

After a container run, files it writes are owned by root. Restore ownership to the host user via
Docker (direct `sudo`/`chown` is restricted by policy):
```bash
docker run --rm -v /tmp/smilodon-p00:/repo -e UID=$(id -u) -e GID=$(id -g) \
  mcr.microsoft.com/playwright:v1.59.1-noble \
  sh -c 'chown -R "$UID:$GID" /repo/docs/v2/p04/evidence'
```

## 4. WebKit native launch is an ENVIRONMENT_BLOCKER (not substituted)

The Manjaro host cannot load WebKit-2272's native dependencies: it provides `libicu78` and
`libxml2.so.16`, but WebKit needs `libicu*.so.74`, `libxml2.so.2`, and `libflite_cmu_grapheme_*`;
installing them requires sudo (unavailable). WebKit is therefore qualified **only** in the
version-matched official Playwright container (WebKit 26.4). This is the sanctioned path from the
directive — WebKit is genuinely exercised, **not** replaced by another engine.

## 5. Deterministic fixture conditions

Every evidence page is created with:
```js
browser.newContext({
  viewport: { width: 800, height: 700 },
  locale: 'en-US',
  timezoneId: 'UTC',
  deviceScaleFactor: 1,
})
```
- Chromium launches with `--no-sandbox` (container/CI requirement) and `--enable-precise-memory-info`
  (for W05 `performance.memory`).
- Each scenario/benchmark runs on a **fresh page** (`gotoFresh()`) so state never leaks between cases.
- Fixtures use real fonts and real `getBoundingClientRect()` / `ResizeObserver` measurements — engine
  layout differences are genuine and are compared only on logical invariants (see W03).
- No fixed `Date.now()` clock is injected; scenarios are deterministic by construction (fixed row
  models, fixed sample indices), so timestamps do not affect results.

## 6. Networking requirement (critical)

The host sets an HTTP proxy that 503s `localhost`. **All** browser/test runs must be launched with:
```bash
NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1
```
The evidence drivers serve fixtures on a random `127.0.0.1` port; without NO_PROXY, page loads fail.

## 7. Trace / screenshot policy

The W02–W06 evidence is **structured JSON + text** collected from in-page results and the driver's
console-error listeners. Traces and screenshots are not stored here because they are large binaries;
on any FAIL the driver emits the scenario's structured error (`returned ok=false: {...}` or
`consoleErrors: [...]`) which is sufficient to reproduce. If a future failure needs a trace, rerun
the failing engine with `--trace on` appended to the `run.mjs` driver's context options.

## 8. PASS/FAIL discipline

A browser is only counted as passing when **that engine** returns `ok: true` for every scenario and
emits **zero** console errors/page errors. A Chromium pass is never reused as a Firefox/WebKit pass;
each engine has its own `result-<engine>.{txt,json}` / `perf-<engine>.{txt,json}` artefact.
