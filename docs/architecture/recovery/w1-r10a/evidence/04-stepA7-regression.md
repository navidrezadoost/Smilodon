# W1-R10A — Step A7: Regression & Mutation Qualification

## Regression confirmation (all gates re-run at final R10A state)

| Gate | Parent `2c164f2` | R10A | Verdict |
|------|------------------|------|---------|
| Core unit | 95 / 1368 / 1 | 96 / 1378 / 1 | PASS |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 / 6 | 0 / 6 | UNCHANGED |
| Build | clean | clean | PASS |

No pre-existing failure changed state. No behavioural change to reconciliation or engine paths — only
static element construction + assembly moved.

## Mutation qualification (bounded, `timeout --signal=KILL`, Chromium/vitest)

Probes target the new `component-structure.ts` (and the one component-side arrow callback). Each probe
is applied, the R10A spec (or the specific covering spec) is run, then the original source is restored
and verified.

| Probe | Mutation | Result |
|-------|----------|--------|
| M1 | container class `select-container` renamed | **Detected** |
| M2 | `aria-owns` not wired | **Detected** |
| M3 | listbox id suffix wrong | **Detected** |
| M4 | placeholder ignores config | **Detected** |
| M5b | component arrow-slotchange callback drops `data-custom-arrow` marker | **Detected** (by `custom-arrow-slot.spec.ts`) |
| M6 | input shell styles dropped from input-container | **Detected** |
| M7 | tooltip visible by default (`hidden=false`) | **Detected** |
| M8 | arrow slotchange always reports `true` | **Detected** |
| M9 | mirrored-styles scope class dropped from options-container | **Detected** |
| M10b | input-content / clear-control assembly order swapped | **Detected** (after order-assertion hardening — see note) |
| M11 | input-content attached to container (wrong parent) | **Detected** |

**Total: 11 / 11 detected. 0 survived, 0 equivalent, 0 timed out.** All restore_ok (originals verified
by sha256 and by `diff -q` after each run).

### Notes
- **M10b initially survived** on the first pass: the pre-existing structural tests asserted parent
  relationships but not sibling order within `.input-container`. This exposed a real test gap, not an
  equivalent mutant. The R10A spec was strengthened to assert the exact child order
  `[inputContent, clearControl, arrowContainer]`; M10b then detected. This is a permanent improvement.
- **M5b** is only observable in the shadow-content/slot semantics; it is caught by the existing
  `custom-arrow-slot.spec.ts`, confirming the injected-callback wiring preserves the historical host
  marker behaviour.
- An initial M5 string targeted `component-structure.ts` but the callback lives in
  `enhanced-select.ts`; it was re-run correctly as M5b (no invalid counts).

## Observed issues (documented, NOT fixed)
- None. The order-assertion gap was closed within this increment (test-only change, no production
  behaviour change).
