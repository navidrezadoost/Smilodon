# W1-R1 — Static Stylesheet Boundary Extraction

**Program:** Wave 1 Recovery — Core Architectural Completion
**Work package:** W1-R1 (Static stylesheet boundary)
**Status:** IMPLEMENTED — awaiting independent Technical Lead review (DO NOT MERGE without approval)
**Authorization:** W1-R1 ONLY. W1-R2…W1-R8 remain on HOLD.

---

## A. Baseline

### A.1 Pinned source state

| Item | Value |
|---|---|
| Repository | `navidrezadoost/Smilodon` |
| Pinned `origin/main` SHA | `bf1738746d1822897438a88ecd91fd3d67e1d222` |
| Pinned commit title | `Merge pull request #141 from navidrezadoost/release/core-1.23.3` |
| Core package version | `1.23.3` |
| Root package version | `1.23.3` |
| Node | `v24.13.1` |
| npm | `11.8.0` |
| Branch | `codex/w1-r1-static-stylesheet-extraction` |
| Isolated worktree | `/tmp/smilodon-w1r1` (created from `origin/main`; the pre-existing checkout at `~/Documents/Github/Smilodon` was **not** touched) |

The developer's primary checkout was left completely intact (it has unrelated modified/untracked files including other `docs/architecture/*` and `.continue/`). All W1-R1 work occurred in a fresh worktree pinned to `origin/main`. `package-lock.json`, package versions, and dependency configuration were **not** modified; dependencies were installed with `npm ci` for reproducibility.

> Note on worktree location: the initially intended path under `~/Documents/Github/` was observed to be removed by the environment between commands, so the worktree was created under `/tmp/smilodon-w1r1`. This is a documented non-conflicting alternative (Directive Step 1 allows this).

### A.2 Extracted method (pre-change facts, verified at the pinned SHA)

`packages/core/src/components/enhanced-select.ts` — `_initializeStyles()`:

- Span: lines **2398–3950** (method).
- Opening assignment: line **2400** → `    style.textContent = \``
- CSS content: lines **2401–3941** (1541 lines)
- Closing: line **3942** → `    \`;`
- Insertion logic: lines 3943–3949 (unchanged), method close: line 3950.
- **Zero** `${...}` interpolations, zero backslash escapes, zero inner backticks, zero `\r`.
- Content contains multi-byte Unicode (box-drawing `─`, `═`, typographic dashes).

### A.3 Fresh qualification baseline (executed at pinned SHA, before any change)

| Check | Command | Result | Exit |
|---|---|---|---|
| Core unit | `npx vitest run --config packages/core/vitest.config.ts` | **1098 passed, 1 skipped** (74 files) | 0 |
| Data-loading | `npx vitest run --config packages/core/vitest.data-loading.config.ts` | **48 passed** (3 files) | 0 |
| Contracts | `npx vitest run --config tests/contracts/vitest.config.ts` (after building core + adapters) | **73 passed, 6 skipped** (7 files) | 0 |
| Core build | `npm run ws:build:core` | created ESM/CJS/UMD/min + types | 0 |
| Lint | `npm run lint` | **0 errors, 6 warnings** (pre-existing) | 0 |
| TypeScript | `npx tsc -p tsconfig.json --noEmit` | **31 errors** (pre-existing debt; all in test files + 1 angular vitest config; none in production stylesheet code) | 2 |
| E2E preflight | `npm run test:e2e:preflight` | **FAIL** — WebKit executable missing (`webkit-2272`) | 1 |

Baseline TypeScript error set saved verbatim: `evidence/04-baseline-tsc.txt` (31 lines).

**Baseline failure/skip classification:**
- `styling-contract.spec.ts` "1 skipped" → pre-existing intentional limitation (`it.skip` for legacy `--select-*` aliases; documented in-test).
- Contracts "6 skipped" → pre-existing (React contract skips).
- TypeScript 31 errors → **pre-existing inherited diagnostic debt** (test files only; documented in the 1.23.3 record).
- WebKit e2e → **environment limitation** (browser binary not installed); not a source failure.
- Chromium/Firefox available; WebKit absent.

---

## B. Implementation

### B.1 Files changed

| File | Change | Reason |
|---|---|---|
| `packages/core/src/components/enhanced/default-styles.ts` | **NEW** (1560 lines) | Owns the immutable static stylesheet as a single exported constant `DEFAULT_ENHANCED_SELECT_STYLES`. |
| `packages/core/src/components/enhanced-select.ts` | **MODIFIED** (−1541 lines) | Import the constant; replace the 1543-line literal + assignment with a single one-line assignment. |
| `packages/core/tests/enhanced-select-default-styles-parity.spec.ts` | **NEW** (131 lines) | Golden-digest parity guard + DOM insertion/ownership/lifecycle assertions. |
| `docs/architecture/recovery/w1-r1/*` | **NEW** | This report + evidence artifacts. |

### B.2 Exact production diff (non-CSS changes to `enhanced-select.ts`)

The **only** added lines in `enhanced-select.ts`:

```ts
+import { DEFAULT_ENHANCED_SELECT_STYLES } from './enhanced/default-styles.js';
+    style.textContent = DEFAULT_ENHANCED_SELECT_STYLES;
```

Everything else removed is the stylesheet literal itself. `_initializeStyles()` retains identical structure:

```ts
private _initializeStyles(): void {
  const style = document.createElement('style');
  style.textContent = DEFAULT_ENHANCED_SELECT_STYLES;

  // Insert as first child to ensure styles are processed first
  if (this._shadow.firstChild) {
    this._shadow.insertBefore(style, this._shadow.firstChild);
  } else {
    this._shadow.appendChild(style);
  }
}
```

### B.3 New module boundary

`default-styles.ts`:
- Contains **zero imports** (verified). No browser globals, no instance state, no custom-element registration, no `EnhancedSelect` reference (code), no runtime CSS compilation.
- Exposes exactly one export: `export const DEFAULT_ENHANCED_SELECT_STYLES = \`…\`;`.
- Dependency direction: `EnhancedSelect → default-styles` (leaf module). **No reverse dependency.**

### B.4 Line-count reduction

| Metric | Before | After | Delta |
|---|---|---|---|
| `enhanced-select.ts` lines | 9587 | **8046** | **−1541** |
| `default-styles.ts` lines | 0 | 1560 | +1560 |
| `_initializeStyles()` body | ~1553 | 11 | −1542 |

The −1541 is **genuine responsibility extraction** (CSS data relocated to its owner module), not deletion or hiding: every byte of the stylesheet is present in `default-styles.ts` and is byte-verified below.

---

## C. Equivalence

### C.1 Stylesheet golden digest (immutable, from pinned revision)

Captured from `bf17387` **before** the extraction using **two independent methods** that agreed byte-for-byte:

1. **Source evaluation** of the original `style.textContent = \`…\`` template literal.
2. **Runtime capture** of the default `<style>.textContent` from a constructed instance in jsdom.

| Property | Baseline | After | Match |
|---|---|---|---|
| char length | 71952 | 71952 | ✅ |
| UTF-8 byte length | 75786 | 75786 | ✅ |
| **SHA-256 (UTF-8)** | `3c7670ab8fbbde414682ff161b70aeaa47cd3799733f34b57eb8fe0c928fa961` | `3c7670ab8fbbde414682ff161b70aeaa47cd3799733f34b57eb8fe0c928fa961` | ✅ |
| First char sequence | `\n      /* ═…` | identical | ✅ |
| Last char sequence | `}\n    ` | identical | ✅ |

- Immutable golden fixture committed: `evidence/golden-stylesheet-bf17387.txt` (sha256 verified after copy).
- `diff(baseline, after)` → **BYTE-IDENTICAL**.
- `domMatchesModule` (DOM `style.textContent` === module constant) → **true**.

### C.2 Insertion-order and DOM ownership (new parity test — 7 tests, all pass)

1. Module constant byte-identical to golden digest ✅
2. Freshly constructed instance installs exactly the golden stylesheet ✅
3. Default stylesheet is the **first** `<style>` element in the shadow root, not a mirrored style ✅
4. Default `<style>` precedes all structural children (`index 0`, `children.length > 1`) ✅
5. Multiple instances have **independent** DOM ownership (`firstStyle !== secondStyle`, both digest-match) ✅
6. Disconnect/reconnect does **not** duplicate the default stylesheet (count stays 1) ✅
7. RTL (`padding-inline-end`), dark-mode (`:host-context([data-theme="dark"])`), reduced-motion, CSS `@layer`, and theme tokens remain present ✅

### C.3 Packaging equivalence (CSS bundles identically in all artifacts)

Constructed a real instance in jsdom from each **built bundle** (base vs new):

| Bundle | Base SHA | New SHA |
|---|---|---|
| `dist/index.js` (ESM) | `3c7670ab…928fa961` | `3c7670ab…928fa961` |
| `dist/index.cjs` (CJS) | `3c7670ab…928fa961` | `3c7670ab…928fa961` |

The stylesheet marker `ELEGANT SELECT COMPONENT` appears exactly **once** in `index.js`, `index.cjs`, `index.umd.js`, `index.min.js`, `index.umd.min.js`, both before and after.

### C.4 Real-browser styling verification (Chromium; WebKit unavailable)

| Scenario | Project | Result |
|---|---|---|
| `rtl-chip-border-visibility.spec.ts` (issue #136, LTR/RTL × 40/48px × clear × absolute/static) | `vanilla-chromium` | **16 / 16 pass** |
| `group-loading-style-customization.spec.ts` (sticky groups above options, RTL tokens, spinner/status) | `vanilla-chromium` | **4 / 4 pass** |
| `arrow-container-position.spec.ts` (RTL/LTR, multi-select chips, clear control, border/padding composition) | `vanilla-chromium` | **31 / 31 pass** |

**Total real-browser styling: 51 / 51 pass.**

Note: WebKit is not installed in this environment, so `npm run test:e2e:preflight` fails by design (missing binary). Chromium is the available real-browser engine; Firefox is installed but styling scenarios are gated to the chromium/vanilla projects. This is an environment limitation, not a regression.

### C.5 Pre-existing e2e `@critical` keyboard failure (NOT related to W1-R1)

`basic-selection.spec.ts` → `@critical should navigate with keyboard` fails (`activeIndex` stays `-1`). This is **keyboard/active-state logic**, not styling. Verified **identical failure on the base revision** (`bf17387`) under the same project → **pre-existing**.

---

## D. Quality

All post-change runs at `/tmp/smilodon-w1r1` (Node v24.13.1, npm 11.8.0).

| Check | Command | Baseline | After | Verdict |
|---|---|---|---|---|
| Core unit | `npx vitest run --config packages/core/vitest.config.ts` | 1098 passed / 1 skip | **1105 passed / 1 skip** | ✅ +7 new parity tests, no regressions |
| Data-loading | `npx vitest run --config packages/core/vitest.data-loading.config.ts` | 48 passed | **48 passed** | ✅ |
| Contracts | `npx vitest run --config tests/contracts/vitest.config.ts` | 73 passed / 6 skip | **73 passed / 6 skip** | ✅ |
| Core build | `npm run ws:build:core` | success | **success** | ✅ |
| Lint | `npm run lint` | 0 err / 6 warn | **0 err / 6 warn** | ✅ unchanged |
| TypeScript | `npx tsc -p tsconfig.json --noEmit` | 31 errors | **31 errors** | ✅ error set byte-identical (`diff` empty) |
| Styling contract | `styling-contract.spec.ts` | 21 pass / 1 skip | **21 pass / 1 skip** | ✅ |

TypeScript post-change log: `evidence/05-post-tsc.txt`. The diff between baseline and post error line-sets is **empty** — no new diagnostics, no weakened assertions, no new skips.

**Failures/skips and classification (post-change):**
- 31 TS errors → pre-existing (test files only), unchanged.
- 1 unit skip → pre-existing `it.skip` legacy-alias test.
- 6 contract skips → pre-existing.
- WebKit e2e unavailable → environment limitation.
- `@critical` keyboard e2e failure → pre-existing (reproduced on base).

---

## E. Performance

### E.1 Methodology

Workload (identical in both worktrees, jsdom via the project's vitest config):
- 50 warm-up construct+append+remove cycles.
- 800 measured construction cycles; 800 mount cycles; 800 reconnect cycles.
- 3 independent runs each for base and changed (same machine, same Node, same jsdom).
- Metrics: `performance.now()` deltas (ms). p50/p90/mean aggregated across 3 runs.

A static-string relocation does **no extra runtime work** — the string is compiled once per module load in both designs — so a null result is expected. This is a structural-only increment; no optimization is claimed.

### E.2 Results (ms)

| Metric (p50, 3-run avg) | BASE | CHANGED | Delta |
|---|---|---|---|
| Construction | 0.7220 | 0.7242 | +0.0022 (≈0.3%, within noise) |
| Mount (construct+append) | 0.9407 | 0.9454 | +0.0047 (within noise) |
| Reconnect | 0.1496 | 0.1484 | ≈0 |
| Construction p90 | 1.0729 | 1.0475 | within noise |
| Construction mean | 0.8520 | 0.8397 | within noise |

Per-run raw distributions: `evidence/perf-base*.json`, `evidence/perf-changed-*.json`. The run-to-run spread **within** each variant (construct p50 0.717–0.729 ms) is larger than the base-vs-changed difference, so no regression and no improvement can be claimed. **Conclusion: no measurable difference.**

### E.3 Measurement limitations

- jsdom timing, not a real browser; GC/JIT noise dominates sub-ms deltas.
- No retained-memory instrumentation was added (would require a heap profiler); the structure has no new long-lived references (the string is a module constant, identical lifetime to the prior inline literal).
- Single machine/run-set; not a statistically powered benchmark.

---

## F. Architectural impact

### F.1 What moved

- The **immutable presentation data** (the ~72 KB static CSS string) moved from an instance-method template literal (Layer B: component façade) to a dedicated leaf module `components/enhanced/default-styles.ts` (static data owner).

### F.2 What stayed

- `_initializeStyles()` remains the installation method: same element type (`<style>`), same text, same insertion point (first shadow child), same construction-time ordering (`_initializeStyles()` is still called before `_assembleDOM()`).
- Global-style mirroring, theme observers, and `_syncStyleConfigVariables()` were **not** touched (they belong to W1-R2).
- No `adoptedStyleSheets`, no external CSS asset, no CSS-in-JS, no new build plugin.

### F.3 Dependency direction

```
EnhancedSelect  ──imports──▶  default-styles (leaf, zero imports)
```

- No reverse dependency (default-styles does not reference EnhancedSelect in code).
- No new circular dependency (build emits no circular warnings; module is a leaf).
- No integration with engine, adapters, DOM controllers, or global config.

### F.4 Remaining coupling

- `EnhancedSelect` still owns stylesheet *installation* and *lifecycle* (correctly, for now). Ownership of theme mirroring / observers / config-variable syncing is still inside the component and is the W1-R2 target.

---

## G. Risks

### G.1 New issues
- None identified. All equivalence, build, lint, tsc, unit, contracts, and real-browser styling checks pass with parity to baseline.

### G.2 Pre-existing issues carried forward (NOT addressed; out of W1-R1 scope)
- Inherited TypeScript diagnostic debt (31 errors in test files) — unchanged.
- `@critical` keyboard e2e failure — reproduced on base; separate defect.
- WebKit browser binary missing — environment.
- Leftover `test-results/` video/screenshot artifacts from the e2e runs may appear in the worktree (not committed).

### G.3 Limitations
- WebKit/Firefox styling parity not executed (environment + project grep gating). Chromium provides representative real-browser coverage.
- Performance is a null result by design; not an optimization.

### G.4 Proposed next extraction (W1-R2 — NOT authorized here)
- **W1-R2: Style mirroring and theme ownership** — extract global-style mirroring (`_mirrorDocumentStylesIntoShadow`, `data-smilodon-global-style` handling) and theme/dark-mode observer lifecycle into owned controllers, with browser parity for CSS/Shadow DOM/observer lifecycle. Requires separate stage-gate approval.

---

## Review gate

- Base SHA: `bf1738746d1822897438a88ecd91fd3d67e1d222`
- This work is committed locally on `codex/w1-r1-static-stylesheet-extraction`.
- **Not pushed, not merged, no tag, no version bump, no publish.**
- W1-R1 remains **OPEN** until Technical Lead acceptance.
