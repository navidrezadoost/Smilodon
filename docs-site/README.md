# Smilodon documentation site — replacement source tree

English documentation portal for the supplied Smilodon source snapshot, with a framework-aware documentation selector, chapter navigation, reference library, searchable headings, syntax-highlighted snippets, clipboard export, light/dark theme, and responsive flat design.

## Run immediately (no npm install)

```bash
cd docs-site
python3 -m http.server 8080
```

Open `http://localhost:8080/`. Do not double-click `index.html`; static JSON and ES modules require HTTP. The supplied package build artifacts power the Core and Vanilla preview without external downloads. The Data Hub lab uses the supplied browser ES modules. A browser smoke run is still required: the authoring environment blocked local HTTP navigation at the browser-policy level.

Routes: `#/` master documentation, `#/playground` select lab, `#/data-lab` Data Hub/sparse experiment, `#/reference` engineering archive. Framework-specific manuals are selected using the sidebar picker. Hash routing works when served at a GitHub project subpath.

## Build the actual framework previews

The React, Vue, Angular, Solid, Svelte and React Native **Web** entries mount the real supplied adapter code, not a Core imitation. They need the framework runtimes listed in `package.json`. Those dependencies could not be downloaded in the authoring environment. The `preview/built/` directory must be generated before all eight browser targets are available.

Use Node.js 22.12+ (a supported Node 22 LTS patch is preferable), npm, and an internet-connected package manager:

```bash
cd docs-site
npm install
npm run build:adapters
npm test
python3 -m http.server 8080
```

The local Smilodon artifacts in `lib/` are bundled into each corresponding adapter entry; `@smilodon/core` remains the single shared import-map entry inside the preview iframe. Exact source artifact versions and peers are retained in `content-source/packages/*/package.json`. React Native Web is a browser preview; actual Android/iOS WebView behavior is not tested here. Angular uses a JIT host for this demo; this is not a qualification of Angular AOT/SSR. A package-lock is not supplied because registry access was unavailable; generate and commit one on the first successful install, then use `npm ci` in CI. If a pinned upstream dependency cannot be resolved, reconcile with the matching package manifest rather than replacing it silently.

## Rebuild documentation

`content-source/` contains the root master manual, the package consumer manuals, prior source READMEs and the supplied Markdown engineering documentation. The website ships the generated JSON so Python build dependencies are not needed to read the site.

```bash
python3 -m pip install -r scripts/requirements.txt
npm run build:content
python3 scripts/check-content.py
```

Update `content-source/README.md`, `content-source/packages/<package>/README.md` and the corresponding `content-source/docs/` documents when updating the website. Do not edit generated `content/*.json` directly. `scripts/build-content.py` splits manual chapters, maps source-local links into hash routes, and builds the search index. Raw HTML is disabled during Markdown rendering. Missing non-Markdown repository paths are retained as repository URLs; the source archive does not contain every linked root file. Mermaid diagrams are displayed as copyable source code; no Mermaid renderer is bundled. Historical qualification records remain in the reference library and should not be read as current certifications. Review included engineering Markdown before making a previously private repository public.

## Playground scope

- Local single/multi selection, groups, local large lists, host-simulated legacy pages, acknowledged remote request simulation, empty/error states, and rich option rendering where exposed.
- Behavior controls, CSS tokens, appearance presets, built-in enter/exit animation, custom CSS and preview-only shadow-scoped keyframes. Changes to CSS retain the current instance; most behavior changes remount it. The global JSON editor calls `resetSelectConfig()` and `configureSelect()` before remounting. Explicit instance config has precedence.
- Framework integration snippets, CSS/config/settings export, real host events, measured mount duration, observed loaded items and mounted markers. Some generated snippets (including framework request wiring) are integration fragments, not complete standalone applications. Read the corresponding manual for production wiring. Legacy paging is a host simulation; the remote simulation never contacts a real server. Native and advanced adapter parity are not claimed.
- The isolated preview uses a same-origin iframe to load local modules. It does not evaluate arbitrary user JavaScript; CSS is text-only with external URL/import restrictions. The custom shadow CSS technique is for exploration, not a guaranteed public extension API. Production CSS should follow the documented tokens/parts contract.
- The separate Data Hub lab uses synthetic records, `AccessGate`, `IdbStore`, `SnapshotInstaller`, `ScopedHub`, `DataHubSparseProvider`, and `SparseViewportController`. The host renders its own scroll container. This is not a drop-in virtualized dropdown or a total-memory benchmark. A unique demo DB is used and deletion is attempted when leaving the route; browser shutdown can leave synthetic demo storage behind.

## Validation

```bash
npm test                       # local model + supplied sparse geometry and access gate
python3 scripts/check-content.py # generated routes, anchors, search references
# after npm install + npm run build:adapters:
npx playwright install chromium
# start python3 -m http.server 8080 in a separate terminal
npm run test:browser
FULL_ADAPTER_TEST=1 npm run test:browser
```

Browser smoke tests are included, but they were not run successfully in the authoring environment. A browser policy blocked localhost navigation; npm also failed DNS resolution. No public deployment, real device verification, cross-browser certification, or full compilation of every Markdown snippet was performed. See `VALIDATION.md` for measured structural checks.

## Deploy on GitHub Pages

Replace only the existing `docs-site/` directory after reviewing the diff. Preserve the repository's existing workflows and all package sources. In the repository root, copy `deploy-pages.example.yml` into `.github/workflows/` only if you intend to use this new workflow; otherwise adapt the existing Pages workflow to build the adapters and upload `docs-site` output. GitHub's branch-source Pages UI does not accept arbitrary `/docs-site` as its folder; use GitHub Actions for this tree, or publish a dedicated built branch at its root. Set Settings → Pages → Source to GitHub Actions for the workflow route. The example workflow does not claim a deployment has already occurred.

Site maintainer: [navidrezadoost07@gmail.com](mailto:navidrezadoost07@gmail.com). Repository: https://github.com/navidrezadoost/Smilodon.
