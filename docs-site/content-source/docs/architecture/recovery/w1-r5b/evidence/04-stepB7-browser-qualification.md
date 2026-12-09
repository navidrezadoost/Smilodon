# W1-R5B — B7 Real-browser Chromium qualification

## Purpose
Validate that the W1-R5B DOM-realization (`dom-realizer.ts`) and render-scheduling
(`render-scheduler.ts`) extraction produces identical observable browser behavior to the
W1-R5A baseline, and that the default (non-guarded) path fully mounts, keeps deterministic
order, never publishes stale DOM, and leaves no residue — in a real Chromium layout engine
(jsdom cannot represent real layout/focus/scroll/animation timing).

## Setup (`tests/e2e/w1-r5b/playwright.config.ts`)
- Standalone: no playground/webServer; loads the built UMD directly (`addScriptTag`).
- `W1R5B_UMD` selects the build under test (default: `packages/core/dist/index.umd.min.js`).
- Chromium (`@playwright/test` 1.59.1), 1 worker, 40s timeout, `list` reporter.

## Scenarios (`tests/e2e/scenarios/w1-r5b-render-execution.spec.ts`, 10 tests)
1. Full mount — complete 500-item dataset realized in exact order, no dupes.
2. Chunk boundaries — 2000 items, exact order, no omit/duplicate.
3. Two quick renders — settles on only the latest (120) dataset, never stale 400.
4. Dataset replacement mid-render — ends on replacement (r0..r119).
5. Grouped rendering — headers G1,G2 precede options a,b,c in order.
6. Selected-first — selected value v3 is first; total count preserved (5).
7. Focus/ARIA — `data-open`, `aria-expanded="true"`, every option `role="option"`, 300 options.
8. Scroll/load-more — 1200 items stay ordered/unique after scrolling to bottom.
9. Disconnect mid-render — reconnect+reopen renders full 900 set, no stale residue.
10. Custom renderer — exactly one `[data-sm-selectable]` host per item (3); no per-option inline `onclick` (delegated).

## Results
| Build | File | Result |
|-------|------|--------|
| W1-R5B (`b298517` +B3/B4) | `02-stepB7-r5b-browser.txt` | **10 passed** (3.0s) |
| W1-R5A baseline UMD | `03-stepB7-r5a-baseline-browser.txt` | **10 passed** (2.9s) |

## Conclusion
Identical pass set across both builds → the R5B extraction changed **no** observable
browser behavior (G6 default-path equivalence, G11 no regressions). The default path is
affirmed to be a full, ordered, deterministic mount — **this is not memory-bounded
virtualization** (chunked completion only paces DOM realization; all items end mounted).
Guarded virtualization remains private and is intentionally not exercised here (W1-R5C scope).
