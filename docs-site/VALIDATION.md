# Validation — documentation site source delivery

## Verified in this environment

- Source Markdown documents: 344
- Source Markdown lines (not JavaScript lines): 108,189
- Documentation scopes: 12 (master + 11 packages)
- Generated documentation pages: 527
- Heading/excerpt search entries: 6,097
- Copyable code blocks: 2,065
- Resolved internal hash links: 936; no broken targets or search anchors found by `scripts/check-content.py`.
- `npm test`: 7/7 passing, including stable item identity, grouping contracts, configuration separation, real sparse geometry and real Data Hub access gate.
- JavaScript syntax checked using Node.js for the new app, preview runners, build script and browser test.

## Not verified / delivery boundaries

- `npm view` failed with EAI_AGAIN (registry DNS); framework packages cannot be installed here. Six framework-specific preview bundles are supplied as build entries, not as prebuilt assets. Use the build command in README.md.
- Local HTTP server responded successfully to curl, but Chromium navigation was blocked by the administrator policy (`net::ERR_BLOCKED_BY_ADMINISTRATOR`). No browser rendering screenshot or runtime browser pass is claimed. `tests/browser-smoke.mjs` is provided to execute after installation.
- Data Hub IndexedDB and custom animation browser behavior remain unverified. Browser-only demos use real source artifacts, not mock replacement UI logic for Core/Vanilla; the separate data lab explicitly owns its window UI.
- The deployment workflow is an example, not installed or executed. No remote repository change was made.
- Documentation is imported from the supplied updated and historical materials; it is not a new verification of all API snippets or release claims. Source-only versions are labeled in the manuals. Some repository-relative links to files absent from the source archive resolve externally to GitHub and have not been verified online.
- Native React Native, complete styling-framework integration tests, AOT/SSR, every production scenario, and universal framework parity are not claimed. A generated snippet is not always a standalone application.
- No artificial 100,000-line JavaScript target: source documentation, authored site files, vendor artifacts, and generated output have separate purposes.

## Before publishing

Review the included engineering documents for public exposure, run dependency installation and the full adapter build, commit the generated lockfile, execute the browser test, and review the Pages workflow against the existing repository workflow. Verify visual design and custom animation on real browsers.
