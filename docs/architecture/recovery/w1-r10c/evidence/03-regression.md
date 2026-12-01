# W1-R10C — Regression Qualification

## Gates re-run at final R10C state

| Gate | Parent dba0516 | R10C | Verdict |
|------|----------------|------|---------|
| Core unit | 97 / 1397 / 1 | 98 / 1409 / 1 | PASS (+1 file, +12 tests) |
| Data-loading | 48 | 48 | PASS |
| SSR | 10 | 10 | PASS |
| Contracts | 73 / 6 | 73 / 6 | PASS |
| Root tsc | 31 | 31 (identical ids) | UNCHANGED |
| Core tsc | 53 | 53 (identical ids) | UNCHANGED |
| Lint | 0 err / 6 warn | 0 err / 6 warn | UNCHANGED |
| Build | clean | clean | PASS |

No pre-existing failure changed state. No behavioural change to placement,
stacking lift/restore, scroll, focus, or display — only the geometry coordination
(placement resolution + ancestor stacking promotion) moved behind the injected
coordinator.

Typecheck identity verification: error identifiers (message text with line:col
stripped) diffed between parent and R10C are identical (empty diff for both root
and core).

## Geometry parity

Placement + stacking marker/z-index/position output serialized for four
scenarios (bottom-plain, top, auto, nested) at parent vs R10C is **byte-identical**
(1913 bytes each, identical after diff). Captures: dropdown `data-placement`,
open-ancestor marker presence, promoted `z-index` var, and the ancestor
`position`/marker state after close (faithful restore). See
evidence/geometry-parent.json and evidence/geometry-r10c.json.

## Performance

Open/close geometry churn (nested stacking context, open→await→close→await,
100 rounds, warmup 5):
- Parent (R10B): 12.19 ms/round
- R10C:          12.60 ms/round
Within noise; no regression. Geometry work is DOM-mutation bound and performs the
exact same lifts/restores; the coordinator only relocates the same operations.
No new observers, timers, or allocations in hot paths.
See evidence/perf-parent.json / perf-r10c.json.

## Mutation qualification

Bounded probes (timeout --signal=KILL, vitest on the R10C spec). Each probe
applied, run, then source restored and verified (diff + sha256).

| Probe | Mutation | Result |
|-------|----------|--------|
| M1 | auto placement always 'bottom' | Detected |
| M2 | drop fixed/sticky stacking-context detection | Detected |
| M3 | never set open-ancestor marker attribute | Detected |
| M4 | restore() skips restoring inline z-index | Detected |
| M5 | never promote static→relative position on lift | Detected (after test 9 added) |
| M6 | never set open-ancestor z-index var | Detected |
| M7 | ignore explicit bottom/top mode | Detected |
| M8 | do not reflect data-placement on sync | Detected |
| M9 | ignore resolved placement (always bottom) | Detected |

**9 / 9 decisive probes detected. 0 restore failures.**

### M5 note (test gap closed)

The first test pass (11 tests) let M5 survive: in jsdom a plain element's
`getComputedStyle().position` is `''` (not `'static'`), so the promotion branch was
never exercised by the existing builds. A probe confirmed that an ancestor with an
explicit inline `position:static` plus a transform-triggered stacking context
reports computed `position === 'static'` and is promoted to `'relative'` on lift
and restored to `'static'` on restore. Test 9 encodes exactly that, and M5 is now
detected. This is a permanent assertion, not a weakened threshold.
