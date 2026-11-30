# W1-R10B — Regression Qualification

## Gates re-run at final R10B state

| Gate | Parent 43ef69d | R10B | Verdict |
|------|----------------|------|---------|
| Core unit | 96 / 1378 / 1 | 97 / 1397 / 1 | PASS (+1 file, +19 tests) |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 err / 6 warn | 0 err / 6 warn | UNCHANGED |
| Build | clean | clean | PASS |

No pre-existing failure changed state. No behavioural change to reconciliation,
selection, scroll, focus, or tooltip paths — only the chip DOM realization and
chip exit-animation ownership moved behind an injected presenter.

Typecheck identity verification: error identifiers (message text with line:col
stripped) diffed between parent and R10B are identical files (empty diff).

## Presentation parity

Chip DOM serialized (tag / sorted attrs / children) for four scenarios
(two-chips, three-chips, no-remove-button, custom-icon) at parent vs R10B is
**byte-identical after normalizing the per-instance random `uniqueId`**.
See evidence/chip-dom-parent.norm.json and chip-dom-r10b.norm.json
(both 9508 bytes pre-normalization; identical post-normalization).

## Performance

Chip render churn (10 selected / 2 selected alternating, 50 rounds, warmup 5):
- Parent (R10A): 57.52 ms/round
- R10B:          56.91 ms/round
Within noise; no regression (marginally faster). No new observers, timers, or
allocations in hot paths — same DOM operations, delegated.
See evidence/perf-parent.json / perf-r10b.json.

## Mutation qualification

Bounded probes (`timeout --signal=KILL`, vitest, both the R10B spec and
chip-animation-lifecycle.spec.ts). Each probe applied, run, then source restored
and verified (diff + sha256).

| Probe | Mutation | Result |
|-------|----------|--------|
| M1 | drop chip reorder (insertBefore) | Detected (12 failed) |
| M2 | never begin exit for removed keys | Detected (5 failed) |
| M3 | placeholder never empty | Detected (2 failed) |
| M4 | presenter never calls moveFocusOutOfChip | Detected (1 failed) |
| M5 | `_moveFocusOutOfChip` skips focusing next control | Detected (2 failed) |
| M6 | presenter never clears exit-begin label (tooltip triggers remain) | Detected (1 failed) |
| M8 | exiting chip not marked inert | Detected (1 failed) |
| M9 | remove-icon content not set | Detected (1 failed) |
| M10 | remove aria-label drops the chip name | Detected (1 failed) |

**9 / 9 decisive probes detected. 0 restore failures.**

### Equivalent / redundant mutants (classified, not killed)

| Probe | Mutation | Classification |
|-------|----------|----------------|
| M7  | finishExit calls onExitFinished without isConnected guard | **Equivalent (defensive)** — on disconnect `_clearChipPresentation`→`presenter.clear` empties exitStates first, so finishExit returns early before the guard matters in any reachable path. |
| M11 | createChip omits onLabelCreated (updateChip still registers) | **Equivalent (redundant call)** — `render()` always calls `updateChip` after `createChip` for a new chip, so the createChip registration is redundant in the render path; the updateChip call is the effective one. |
| M12 | `_getActiveChipBadges()` returns [] | **Redundant under current wiring** — focus/remove recovery paths route through `_getActiveChipRemoveButtons` (which queries the presenter directly, not via `_getActiveChipBadges`), so focus relocation is unaffected. The only uniquely-dependent consumer is the jsdom-unobservable horizontal `scrollToLatestChip` target lookup. |
| M13 | `_updateInputDisplay` focusedChipKey resolves to null | **Redundant** — `_handleOptionRemove` performs equivalent focus relocation independent of this key. |

These survivors are documented as genuine equivalence/redundancy, not test gaps
that could be cheaply closed: each is masked by an independent, intentional
recovery path in the (correctly) retained interaction code.
