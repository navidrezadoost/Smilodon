# W1-R7 — Step A5: Tests & Mutation

Parent: `c9b2fce76e92738d5bddaf00ec41b7b7901ac2e4` (W1-R6C / core 1.23.3).

## New spec

`packages/core/tests/w1-r7-custom-option-realizer.spec.ts` — **10 tests**, all pass.

| # | Test | Proves |
|---|------|--------|
| 1 | is a single CustomOptionRealizer | component holds one `_customOptions` realizer |
| 2 | component no longer owns WeakMaps | `_customOption{Bound,Managed,NormalizedIds,NormalizedLabels}` absent on component |
| 3 | realizer owns the 4 WeakMaps | `boundElements/normalizedIds/normalizedLabels/managedActiveClasses` are own fields |
| 4 | holds no selection/active/registry authority | no `engine/state/itemRegistry/selectedKeys/activeKey/renderPlan` |
| 5 | part/class/data contract | part, namespaced+legacy classes, data-* attrs, tabindex |
| 6 | id generation + preservation | generated id refreshed; renderer-supplied id preserved |
| 7 | aria-label + nested-focusable demotion | aria-label from label; child tabindex -1 + role=presentation |
| 8 | internal selected branch on re-render | `smilodon-option--selected` + `smState=selected` |
| 9 | internal active branch on re-render | `smilodon-option--active` + `smState=active` via normalizeElement |
| 10 | delegated active sync on keyboard nav | active class/data toggles across ArrowDown |

The `unit branches` describe block adds two direct-unit probes (tests within 8/9 above)
that call `normalizeElement` with mock deps, isolating the internal
selected/active branches from the component's external active-sync delegate.

## Suite totals (post-change)

| Suite | Result |
|-------|--------|
| core unit | **91 files / 1318 passed / 1 skipped** (+1 file, +10 tests vs baseline 90/1308/1) |
| data-loading | 48 passed |
| SSR | 10 passed |
| contracts | 73 passed / 6 skipped |
| tsc root / core | 31 / 53 (no new diagnostics) |
| lint | 0 errors / 6 warnings (unchanged) |
| build | clean (RN `coreBundle.ts` restored) |

## Mutation probes (`/tmp/r7_mutation.sh`, `timeout --signal=KILL 30`, backup-copy restore)

**6/6 caught, 0 timeouts, all restore_ok.**
Module sha under test (restored baseline):
`8889118a20f5ee6a19f1e95b302b9d2f4eb94aacff355a565ada57b46e427e1a`

| ID | Mutation | Caught by | Result |
|----|----------|-----------|--------|
| M1 | drop `part="option"` assignment | test 5 (part contract) | KILLED |
| M2 | skip selected-class add | tests 8 + unit selected branch | KILLED |
| M3 | skip internal active sync in `normalizeElement` | test 9 + unit active branch | KILLED |
| M4 | skip aria-label assignment | test 7 | KILLED |
| M5 | skip component id generation | test 6 (id generation) | KILLED |
| M6 | skip nested-focusable demotion | test 7 | KILLED |

Notes:
- M2/M3 initially survived because the component's external active/pre-normalized
  paths pre-set state classes and masked the missing internal branches. Fixed by
  adding direct-unit `normalizeElement` probes (selected aliases `selected/sm-selected`
  for M2; internal active branch for M3, since the keyboard-only path uses the
  external delegate).
- No probe hung; deterministic assertion failures only. Timeout count: **0**.
