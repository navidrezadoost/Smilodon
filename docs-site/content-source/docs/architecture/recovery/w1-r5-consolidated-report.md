# W1-R5 — Consolidated Engineering Report (R5A / R5B / R5C)

**Directive:** W1-R5 — Render Planning, DOM Realization & Guarded Virtualization Ownership.
**Core version:** 1.23.3 (unchanged). **Mode:** LOCAL ONLY (no push/merge/rebase/tag/version/publish).
**Scope completed:** W1-R5A, W1-R5B, W1-R5C. W1-R6 NOT begun.

## Commit identities (chain from origin/main `bf17387`)
| Increment | Commit | Subject |
|-----------|--------|---------|
| R1–R4B (prior) | `c3509b7` … `6dd3ec3` | planning/selection/presentation recoveries |
| **W1-R5A** | `b2985171f43e0dc8ebab1be6d265ca1d7b085aec` | refactor(core): extract deterministic render planning |
| **W1-R5B** | `8e17e4164cd2c1ca56abebda5c62922f5421e591` | refactor(core): isolate DOM realization and render scheduling |
| **W1-R5C** | (reported out-of-band) | refactor(core): isolate guarded virtualization lifecycle |

## Architectural ownership established
| Concern | Owner (R5) | Module |
|---------|-----------|--------|
| Render planning / projection | R5A | `components/enhanced/render-planning.ts` |
| DOM realization (option/header) | R5B | `components/enhanced/dom-realizer.ts` |
| Render scheduling / supersession | R5B | `components/enhanced/render-scheduler.ts` |
| Guarded virtualization lifecycle | R5C | `components/enhanced/guarded-virtualization.ts` |
| Selection / active identity | (unchanged) | headless engine (`engine/*`) — never relocated |
| Virtualizer math | (reused, unchanged) | `utils/virtualizer.ts` |

`enhanced-select.ts`: 7612 (pre-R5) → 7549 (R5A) → 7490 (R5B) → 7220 (R5C). New modules total ~766 lines;
the component shrinks by ~392 lines while gaining explicit boundaries.

## Qualification results (all green)
| Gate | R5A | R5B | R5C |
|------|-----|-----|-----|
| Core unit files/passed/skip | 83/1241/1 | 86/1273/1 | 87/1285/1 |
| Data-loading | 48 | 48 | 48 |
| SSR | 10 | 10 | 10 |
| Contracts | 73/6 | 73/6 | 73/6 |
| tsc root / core | 31 / — | 31 / 53 | 31 / 53 |
| Lint (errors/warn) | 0/6 | 0/6 | 0/6 |
| Build | exit 0 | exit 0 | exit 0 |
| Browser parity | — | 10/10 (R5B≡R5A) | 10/10 R5B, +R4A/R4B/R3A |

- R5A: plan derivation 100→0.041ms … 100k→29.6ms (~0.2–0.4 µs/item).
- R5B: default full mount linear ~0.19 ms/item; DOM nodes = N+17 (not virtualization); R5B≡R5A in browser + perf.
- R5C: guarded bounded to fixed ~5 rows / 337 nodes at N=1k/10k/100k; planning sub-2ms at 100k; no material regression vs R5B.

## Invariants held across R5
- Engine remains authority for selection/active; guarded stays PRIVATE and disabled by default.
- Default (non-guarded) rendering unchanged: full, ordered, deterministic mount.
- Observers/listeners/RAFs/measurements deterministically disposed on teardown/disconnect.
- No public API, config type, flag, dependency, version, or adapter/bundle change in any increment.

## Remaining risks (carried)
- Guarded mode has no product entry point (test-only seam) — any future public activation is a new
  design review, not a continuation of W1-R5.
- Component compatibility accessors preserve the historical private test contract; removable if the
  harness migrates to `_guarded.*` later.
- Perf figures are Chromium-jsdom/browser mixed harnesses; treat <1 ms differences as noise.

## Evidence locations
- `docs/architecture/recovery/w1-r5a/evidence/`
- `docs/architecture/recovery/w1-r5b/evidence/`
- `docs/architecture/recovery/w1-r5c/evidence/` (baseline, ownership map, tests+mutations, perf, regression)
