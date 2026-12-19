# Workstream G — External Consumer Apps (published npm versions)

**Directive:** TL-SMILODON-PRODUCT-HARDENING-001.
**Harness:** `scripts/external-consumer-apps.mjs` (`npm run test:external-consumers`).
**Machine-readable evidence:** [`external-consumer-results.json`](./external-consumer-results.json).
**Date:** 2026-12-19.

## What this verifies

Three standalone consumer applications are created in an isolated temp directory **outside** the
monorepo and install **published versions from the npm registry** — no `file:` tarballs, no
workspace links. Each app is bundled with esbuild from its own `node_modules`, served over
localhost, and driven in a real browser (system Chrome via `playwright-core`). This is the closest
local analogue to "a new user runs `npm install @smilodon/<pkg>` and builds an app".

Published versions installed at run time (resolved with `npm view`):

| Package | Published version used |
|---|---|
| `@smilodon/core` | `1.25.4` |
| `@smilodon/react` | `1.16.1` |
| `@smilodon/data-hub` | `1.0.1` |
| `@smilodon/data-hub-react` | `1.0.1` |
| `react` / `react-dom` (scenarios 2–3) | `19.3.1` |

## Scenarios and results

| Scenario | What it does | Result |
|---|---|---|
| `vanilla-core` | Imports `@smilodon/core`, creates `<enhanced-select>`, calls `setItems`, then `setSelectedValues(['banana'])` and reads `getSelectedItems()` back; also observes the `change` event. | **PASS** — selection round-trips to `['banana']`; change detail reports `selectedValues: ['banana']`, `reason: 'external-value-sync'`. |
| `react-select` | Renders `<Select>` from `@smilodon/react`, opens the dropdown through the input, clicks the second `select-option`, and asserts the `onChange` callback fires. | **PASS** — `onChange` yields `"two"`. |
| `data-hub-react` | Installs `@smilodon/data-hub` + `@smilodon/data-hub-react` + `@smilodon/react` together, imports the published Data Hub entries, counts their exports, and renders a React `<Select>` in the same bundle. | **PASS** — `@smilodon/data-hub` exposes 158 exports, `@smilodon/data-hub-react` exposes 4, React Select renders, no page errors. |

All three scenarios produced **zero console errors**.

## Notes and caveats

1. **Version drift (recorded in the branch audit).** This clone's branch base has Core `1.25.2`;
   the registry publishes `1.25.4`, and `origin/main` is at `1.25.4`. The scenario intentionally exercises
   *what is published*, not the working tree. The hardening changes on this branch are source/docs
   changes not yet released, so they are not part of the published package tested here.
2. **Why esbuild + Chrome, not Node.** `@smilodon/core` requires a DOM (`HTMLElement`) at import
   time, so the published package cannot be imported in bare Node; a browser is the honest
   environment. The bundler resolves each app's `node_modules`, so published `exports` maps and
   entry points are exercised as a consumer bundler would resolve them.
3. **`import.meta` requires a module script.** The `@smilodon/data-hub` published bundle uses
   `import.meta.url` for worker URL resolution; the scenario loads `bundle.js` with
   `type="module"`, which is what a real bundler/module consumer does. A classic script tag fails
   with `Cannot use 'import.meta' outside a module` — a consumer-side constraint, not a defect.
4. **Data Hub scope.** Scenario 3 verifies the published Data Hub packages install, bundle, import,
   and co-exist with React; it does **not** exercise the full IndexedDB/revision/host-transport
   runtime (that requires a host transport and browser storage and is covered by the Data Hub
   suites). It is a packaging/consumer-surface check.
5. **Chrome path.** `SMILODON_CHROME_PATH` overrides the browser executable (default
   `/usr/bin/google-chrome-stable`); `--out <dir>` keeps the temp apps for inspection; default is a
   temp dir removed on exit.

## Reproduce

```bash
npm run build                 # workspace build (for the monorepo's own checks; not used by the scenario)
NO_PROXY=localhost,127.0.0.1 npm run test:external-consumers
# or keep the apps for inspection:
NO_PROXY=localhost,127.0.0.1 node scripts/external-consumer-apps.mjs --out /tmp/smilodon-ext-consumers
```
