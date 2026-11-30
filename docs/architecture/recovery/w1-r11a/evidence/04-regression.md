# W1-R11A — Regression & mutation qualification (A4/A5/A7/G14)

## Gates re-run at final R11A state

| Gate | Parent b00350b | R11A | Verdict |
|------|----------------|------|---------|
| Core unit | 98 / 1409 / 1 | 99 / 1422 / 1 | PASS (+1 file, +13 tests) |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 / 6 | 0 / 6 | UNCHANGED |
| Build | clean | clean | PASS |
| Vanilla-chromium e2e | 92 / 5 / 0 | 92 / 5 / 0 | PASS |

Typecheck identity diff (message text, line:col stripped) parent↔R11A: empty
(identical) for both root and core.

## Performance (A7)

Repeated open/close with a selected value (200 items, 40 rounds, selected-scroll
reveal), planning + materialization + DOM scrolling combined:
- Parent (b00350b): 31.85 ms/round
- R11A:             32.07 ms/round
Within noise; no regression. The controller performs the identical DOM operations
(same animation settling, same single deferred frame, same `_scrollToSelected`);
only the scheduling bookkeeping relocated. No new observers/allocations in hot
paths. See evidence/perf-parent.json / perf-r11a.json.

## Mutation qualification (G14)

Bounded probes (timeout --signal=KILL, vitest on the R11A spec). Each applied,
run, then source restored and verified (diff + sha256).

| Probe | Mutation | Class |
|-------|----------|-------|
| M1  | `isCurrent` generation check -> true | **Equivalent** (defense-in-depth) |
| M2  | `schedule` drops the leading `cancel()` (no supersede) | Detected (1 failed) |
| M3  | disabled config still schedules | Detected (1 failed) |
| M4  | user-input cancel is a no-op | Detected (1 failed) |
| M5  | user-scroll cancel threshold ignored | Detected (1 failed) |
| M6  | `isOpen` guard removed | Detected (1 failed) |
| M7  | `isConnected` guard removed | Detected (1 failed) |
| M8  | keyboardGeneration guard removed | Detected (1 failed) |
| M9  | fallback timer not registered in host lifecycle set | Detected (1 failed) |
| M10 | cleanup does not clear the bounded timer | Detected (1 failed) |

**9 / 10 decisive detections. 1 equivalent (M1). 0 survived-as-defect. 0 timeouts.
0 restore failures.**

### M1 equivalence justification

M1 removes the `generation === this.generationId` clause from `isCurrent`. It is
**equivalent / unreachable independently**: every supersession path
(`schedule()`→`cancel()`) runs the prior operation's `cleanup()`, which cancels that
operation's animation frame(s) and timer(s) and removes its listeners. Therefore no
stale continuation can ever fire after a supersede — the resource cleanup already
guarantees it. An explicit probe (op A begin→finish schedules inner RAF, then op B
supersedes before A's inner RAF) run against both source and the M1 mutant produced
identical outcomes (only B runs), confirming the generation check is redundant
defense-in-depth and not independently observable. Retained for robustness.

## Behaviour preserved

Initial opening, open-with-selected, selected-first, multiple selected, missing/
detached records, disabled selected options, keyboard vs pointer opening (keyboard
does not defer-cancel via generation; pointer clears active identity before render),
scroll restoration (preserve), filtered/grouped results, incremental rendering,
guarded virtualization, active-option materialization, and reduced-motion — all
covered by the green suites and the unchanged `_scrollToSelected` /
`_restorePreservedOptionsViewport` execution paths.
