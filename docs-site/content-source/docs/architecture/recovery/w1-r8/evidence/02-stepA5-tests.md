# W1-R8 — Step A5: Tests & Mutation

Parent: `b6da56f10b1b8e85ac2b020b1e27faed110add24` (W1-R7 / core 1.23.3).

## New spec

`packages/core/tests/w1-r8-option-realizer.spec.ts` — **9 tests**, all pass.

| # | Test | Proves |
|---|------|--------|
| 1 | single OptionRealizer instance | component holds one `_optionRealizer` |
| 2 | no selection/active/registry/engine/scheduler authority | own props = `['deps']` only |
| 3 | built-in: data contract + generated ids | part/data-*/smIndex/smValue; id = `enhanced-select-…-option-N` |
| 4 | built-in: selected state | `smilodon-option--selected` + `smState=selected` |
| 5 | built-in: active re-applied on re-render | config-driven `active` (distinct from setActive) |
| 6 | built-in: active state across keyboard nav | active class toggles index 0→1 |
| 7 | built-in: single delegated click selects once | no per-option listener (double-toggle guard) |
| 8 | custom: delegates to W1-R7 realizer | part/classes/data/dir preserved |
| 9 | optionRemove → `_handleOptionRemove(detail.index)` | remove wiring routes with detail index |

## Suite totals (post-change)

| Suite | Result |
|-------|--------|
| core unit | **92 files / 1327 passed / 1 skipped** (+1 file, +9 tests vs R7 91/1318/1) |
| data-loading | 48 passed |
| SSR | 10 passed |
| contracts | 73 passed / 6 skipped |
| tsc root / core | 31 / 53 (no new diagnostics) |
| lint | 0 errors / 6 warnings |
| build | clean (RN `coreBundle.ts` restored, never staged) |

## Mutation probes (`/tmp/r8_mutation.sh`, `timeout --signal=KILL 30`, backup-copy restore)

**7/7 caught, 0 timeouts, all restore_ok.**
Module sha under test (restored baseline):
`1c64635ed1c21fe8ed548c4dbffca8a1144e7af9a7d3eae982f5519fd2db7aaa`

| ID | Mutation | Caught by | Result |
|----|----------|-----------|--------|
| M1 | drop `dir` on custom path | test 8 | KILLED |
| M2 | skip `decorateBuiltInOption` (data contract) | test 3 | KILLED |
| M4 | not wiring `optionRemove` to handler | test 9 | KILLED |
| M5 | force `active:false` into SelectOption config | test 5 (re-render active) | KILLED |
| M6 | force `selected:false` into SelectOption config | test 4 | KILLED |
| M7 | drop generated `id` from SelectOption config | test 3 (id prefix) | KILLED |
| M8 | skip W1-R7 `normalizeCustom` on custom path | test 8 | KILLED |

### Findings during strengthening (documented, not silently dropped)

- **Redundant line removed:** `option.id = option.id || optionId` was dead code —
  `SelectOption._render` already sets `this.id` from the config `id: optionId`
  (and drives ids via `connectedCallback` on append). Removing it is
  behavior-preserving (verified: ids still `enhanced-select-…-option-N`). M3
  (mutating that line) was therefore intentionally dropped as an equivalent,
  and the real id authority is covered by **M7**.
- **Equivalent mutant (decorateBuiltInOption active branch):** forcing
  `active:false` in the `decorateBuiltInOption(...)` call is NOT observable —
  `SelectOption` owns the `smilodon-option--active` class via its own
  `setActive`/render path, and the `activeOptionClassName` branch of
  `decorateBuiltInOption` is superseded at runtime. The real active authority
  is covered by **M5** (config `active`), which the re-render test catches.
- No probe hung; deterministic assertion failures only. Timeout count: **0**.
