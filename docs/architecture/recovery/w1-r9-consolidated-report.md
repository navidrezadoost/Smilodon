# W1-R9 — Consolidated Engineering Report (R9A / R9B / R9C)

**Directive:** W1-R9 — Component Lifecycle Recovery (connection, event resources, configuration/attributes).
**Core version:** 1.23.3 (unchanged). **Mode:** LOCAL ONLY (no push/merge/rebase/tag/version/publish).
**Scope completed:** W1-R9A, W1-R9B, W1-R9C. **W1-R10 NOT authorized.**

## Commit identities
| Increment | Parent | Commit | Subject |
|-----------|--------|--------|---------|
| (prior) | — | `ae4189b` | refactor(core): isolate per-option rendering lifecycle (W1-R8) |
| **W1-R9A** | `ae4189b` | `3888abfe435039fb58a1290bce95277023708726` | refactor(core): isolate component lifecycle coordination |
| **W1-R9B** | `3888abf` | `504ec09be28164e8104e1c8ae52c453d1d308677` | refactor(core): isolate component event resource ownership |
| **W1-R9C** | `504ec09` | `0f4f74c16bb99b666eab2e613e79bb9a984e7bdb` | refactor(core): isolate configuration lifecycle coordination |

Chain: `ae4189b → 3888abf → 504ec09 → 0f4f74c`. Each increment’s own SHA is reported here out-of-band (not embedded in its commit).

## Architectural ownership established
| Concern | Owner (R9) | Module | Authority boundary |
|---------|-----------|--------|--------------------|
| Connection-scoped listener lifetime (abort signal + document/window/input-content listeners) | R9A | `components/enhanced/connection-lifecycle.ts` | one signal authority; reuses existing `_asyncGeneration`; no component state |
| Interactive event listener lifetime (delegated/control handlers on stable elements) | R9B | `components/enhanced/interactive-event-binding.ts` | registration only; handlers stay in component; 21 bind on connect, 0 after disconnect |
| Configuration & observed-attribute reconciliation ordering | R9C | `components/enhanced/configuration-lifecycle.ts` | ordering/connection-branching only; steps/handlers are component delegates |

Selection/active identity remains with the headless engine; render planning/scheduling, guarded
virtualization, popup presentation, style mirroring, option realization remain with their R5–R8 owners
(untouched). No new lifecycle authority was introduced; each increment reuses existing mechanisms.

## Qualification results (all green)
| Gate | R9A | R9B | R9C |
|------|-----|-----|-----|
| Core unit (files/tests) | 93 / 1343 pass / 1 skip | 94 / 1357 pass / 1 skip | 95 / 1368 pass / 1 skip |
| Data-loading | 48 | 48 | 48 |
| SSR | 10 | 10 | 10 |
| Contracts | 73 / 6 | 73 / 6 | 73 / 6 |
| Root tsc errors | 31 | 31 | 31 |
| Core tsc errors | 53 | 53 | 53 |
| Lint | 0 err / 6 warn | 0 err / 6 warn | 0 err / 6 warn |
| Build | clean | clean | clean |
| New R9 tests | +16 | +14 | +11 |
| Mutation detected | 4/6 (2 equivalent, documented) | 7/7 | 6/6 |
| Mutation timeouts | 0 | 0 | 0 |
| Perf vs parent | parity | parity | parity |

Baseline at parent `ae4189b`: core 92 files / 1327 pass / 1 skip; tsc 31/53; lint 0/6.

## Mutation summary
- **R9A (connection-lifecycle):** M1 attach-no-detach, M2 doc-not-signal-scoped, M3 detach-no-abort,
  M4 detach-no-inputContent-removal → **detected**. M5 resize-loses-passive, M6 inputContent-loses-passive
  → **equivalent** (handler never calls `preventDefault()` and does no synchronous layout read;
  behaviourally indistinguishable, documented in R9A evidence 02). All restore_ok.
- **R9B (interactive-event-binding + integration):** 5 module + 2 integration mutations → **7/7 detected**.
- **R9C (configuration-lifecycle):** 6 mutations (scope branching, order, attribute mapping) → **6/6 detected**.

## Behavioural notes (intentional, qualified)
- **R9A:** single connection signal authority; reconnect aborts the previous signal so stale async
  results cannot mutate selection. No new connection-generation counter.
- **R9B:** corrected lifetime asymmetry — previously only the arrow click listener was removed on
  disconnect; now all interactive listeners release on disconnect and re-bind on connect (symmetric,
  non-accumulating). Detached elements no longer react to dispatched events.
- **R9C:** reconciliation order and attribute branch mapping preserved exactly (asserted step-by-step).

## Regressions discovered (documented, NOT fixed)
None new across R9A/R9B/R9C. No pre-existing failure changed state.

## Evidence index
- `w1-r9a/{IMPLEMENTATION-REPORT.md, evidence/00..04, perf-parent.json, perf-r9a.json}`
- `w1-r9b/{IMPLEMENTATION-REPORT.md, evidence/00..04, perf-parent.json, perf-r9b.json}`
- `w1-r9c/{IMPLEMENTATION-REPORT.md, evidence/00..04, perf-parent.json, perf-r9c.json}`
- `w1-r9-review-bundle.sha256` — SHA-256 manifest of the artifacts above and the production modules.

## Next
W1-R9 complete. **W1-R10 is NOT authorized**; await directive before proceeding.
