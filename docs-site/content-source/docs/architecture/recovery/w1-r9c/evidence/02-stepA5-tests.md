# W1-R9C — Step A5: Behavioural Qualification, Mutation Testing & Full Gate Re-Run

Parent: `504ec09` (`refactor(core): isolate component event resource ownership`, W1-R9B).
Module under test: `packages/core/src/components/enhanced/configuration-lifecycle.ts`
sha256 `a671d0d3d318331d5b40fa40e673f16aad3c421d59760aa97d680a7b6531e070` (85 lines).
Spec: `packages/core/tests/w1-r9c-configuration-lifecycle.spec.ts`
sha256 `479e643e622236058bf3b7a196297339857685e08e4b81efc93dda855e57c0cd` (11 tests).

---

## 1. Module-level tests (4)

| Test | Asserts |
|------|---------|
| runs always steps in declaration order when connected | `['a','b','d']` — connected kept, disconnected skipped, order preserved |
| skips connected-only steps when disconnected | `['a','c']` |
| maps observed attributes to the correct handler (branch order preserved) | `style→arrow`; `aria-busy→listbox`; `aria-label→[combobox,listbox]`; `aria-description→[combobox]`; unknown→`false`, no calls |
| does not run arrow-flow sync when disconnected | `class` while disconnected → no calls |

## 2. Component integration tests (7)

| Test | Asserts |
|------|---------|
| owns a single ConfigurationLifecycleCoordinator with no selection/engine authority | instance-of; none of `engine,state,itemRegistry,renderPlan,_renderScheduler,selectedKeys,config` |
| connected `updateConfig` runs the full ordered connected sequence | exact 14-step order (each coordinator step once) |
| disconnected `updateConfig` runs the reduced sequence | exact 10-step order; connected-only steps absent |
| `updateConfig` actually applies the new placeholder | input.placeholder updated (behaviour preserved) |
| `attributeChangedCallback` delegates observed attributes | `handleObservedAttribute` called with `aria-label`, `aria-description` |
| same attribute value twice is a no-op | `oldValue===newValue` guard → coordinator not called |
| `aria-label` change updates combobox accessibility | label reflected (behaviour preserved) |

The coordinator's own sequence is recorded by wrapping its `steps[i].run` (isolating it from
pre-existing nested internal syncs, e.g. `_syncInputContainerMode` internally calling
`_syncMultiSelectDisplayConfig`). Recorded connected order:
`inputState, clearControlAria, clearControlIcon, styleVariables, dropdownInlineStyles,
listboxAccessibility, direction, inputContainerMode, multiSelectDisplay, dropdownPlacement,
observers, clearControlState, inputDisplay, renderOptions`.
Disconnected order: the same minus direction/dropdownPlacement/observers/renderOptions.

## 3. Mutation testing (bounded `timeout --signal=KILL 30`)

Harness `/tmp/r9c_mutation.sh`: backup-copy restore + sha verification per mutation.

| ID | Mutation | Classification | Timeout | Restore |
|----|----------|----------------|---------|---------|
| M1 | connected-only steps run even when disconnected | **Detected** | no | ok |
| M2 | disconnected-scoped steps run even when connected | **Detected** | no | ok |
| M3 | steps run in reverse order | **Detected** | no | ok |
| M4 | `aria-label` no longer also syncs listbox accessibility | **Detected** | no | ok |
| M5 | arrow-flow sync ignores the connected guard | **Detected** | no | ok |
| M6 | `aria-busy` no longer reconciles listbox | **Detected** | no | ok |

Result: **6 / 6 detected**, 0 survived, 0 invalid, 0 timed out, all restore_ok.
Module sha restored to `a671d0d…`.

## 4. Full gate re-run (parent `504ec09` → R9C)

| Gate | Parent | R9C | Status |
|------|--------|-----|--------|
| Core unit | 94 files / 1357 pass / 1 skip | **95 files / 1368 pass / 1 skip** | +1 file / +11 tests, all pass |
| Data-loading | 48 pass | **48 pass** | unchanged |
| SSR | 10 pass | **10 pass** | unchanged |
| Contracts | 73 pass / 6 skip | **73 pass / 6 skip** | unchanged |
| Root tsc | 31 | **31** | unchanged |
| Core tsc | 53 | **53** | unchanged |
| Lint | 0 err / 6 warn | **0 err / 6 warn** | unchanged |
| Build | clean | **clean (exit 0)** | RN generated bundle restored |
