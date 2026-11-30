# W1-R9C — Isolate Configuration Lifecycle Coordination — Implementation Report

**Increment:** W1-R9C (final increment of the R9 three-part directive).
**Commit subject:** `refactor(core): isolate configuration lifecycle coordination`
**Parent:** `504ec09` (`refactor(core): isolate component event resource ownership`, W1-R9B).
**Core version:** 1.23.3 (unchanged; no bump).
**Scope:** local only; no push/merge/rebase/tag/publish.

---

## 1. Objective

Give the component a single explicit owner of the **configuration & attribute lifecycle
coordination** — the ordering and connection-aware branching of presentation reconciliation after a
config change or an observed-attribute change — without taking over the logic of each reconciliation
step.

Before R9C the reconciliation was an inline, ~53-line block at the end of `updateConfig` with
connected/disconnected branches interleaved among always-run steps, and the attribute → step mapping
was inline in `attributeChangedCallback`. Neither had a name; auditing the order or connection
branching meant reading a large method.

## 2. Design

New module `packages/core/src/components/enhanced/configuration-lifecycle.ts` (85 lines):

- `ConfigurationLifecycleCoordinator(steps, handlers, isConnected)`.
- Each `ConfigurationStep` is `{ name, scope: 'always'|'connected'|'disconnected', run }`.
- `reconcileConfiguration()` iterates the steps in declaration order, running `always` steps and
  `connected`/`disconnected` steps only when the connection state matches — reproducing the exact
  historical inline sequence.
- `handleObservedAttribute(name)` maps an observed attribute to the handlers it requires, preserving
  the historical branch order (`aria-label` → combobox then listbox; `style`/`class`/`dir` →
  arrow-flow sync connected-only; `aria-busy` → listbox; `aria-description` → combobox), and returns
  whether the attribute is recognised.
- The coordinator never receives the component instance and never reads config/engine/registry/render
  state. Steps and handlers are supplied by the component; bodies stay in the component.

**Component wiring (`enhanced-select.ts`):**
- `_configurationLifecycle` field builds the ordered 14-step list (`inputState, clearControlAria,
  clearControlIcon, styleVariables, dropdownInlineStyles, listboxAccessibility, direction,
  inputContainerMode, multiSelectDisplay, dropdownPlacement, observers, clearControlState,
  inputDisplay, renderOptions`) with the correct scopes, and the three attribute handlers.
- The inline reconciliation block in `updateConfig` is replaced with
  `this._configurationLifecycle.reconcileConfiguration()`.
- Step bodies that had no home were moved verbatim into `_reconcileInputState`,
  `_reconcileClearControlAria`, `_reconcileClearControlIcon`, `_reconcileInputDisplay`; the rest reuse
  existing `_sync*` / `_initializeObservers` / `_renderOptions` methods.
- Non-reconciliation `updateConfig` work (validation, limitation tracking,
  `_acknowledged.onConfigUpdated`, tooltip observer refresh, error emission) stays in `updateConfig`.
- `attributeChangedCallback` keeps the `oldValue===newValue` guard and delegates to
  `this._configurationLifecycle.handleObservedAttribute(name)`.

## 3. Files changed

| File | Change | sha256 |
|------|--------|--------|
| `packages/core/src/components/enhanced/configuration-lifecycle.ts` | **new** (85 lines) | `a671d0d3d318331d5b40fa40e673f16aad3c421d59760aa97d680a7b6531e070` |
| `packages/core/src/components/enhanced-select.ts` | **+67 / −59** (6369 → 6377 lines) | `c965c9318c43dd6a2f2ef00c5c3d1c41c0abb5517507451d61c8ecee202b62d1` |
| `packages/core/tests/w1-r9c-configuration-lifecycle.spec.ts` | **new** (11 tests) | `479e643e622236058bf3b7a196297339857685e08e4b81efc93dda855e57c0cd` |
| `tests/performance/w1-r9c-config-bench.spec.ts` + `tests/performance/w1-r9c-perf.config.ts` | **new** perf harness | — |
| `docs/architecture/recovery/w1-r9c/evidence/*` | **new** evidence | — |

## 4. Qualification

- **11 tests** (4 module ordering/attribute mapping + 7 component integration), all green. Connected
  14-step and disconnected 10-step sequences asserted exactly. (`evidence/02-stepA5-tests.md`).
- **Mutation testing** (bounded `timeout --signal=KILL 30`): **6 / 6 detected**, 0 survived,
  0 invalid, 0 timed out, all restore_ok.
- **Performance** parity vs parent R9B UMD (`evidence/03-stepA6-performance.md`).
- **Full gates** unchanged except the intended +11 tests (`evidence/04-stepA7-regression.md`):
  core unit 95/1368/1 · data-loading 48 · SSR 10 · contracts 73/6 · root tsc 31 · core tsc 53 ·
  lint 0err/6warn · build clean.

## 5. Non-goals / boundaries honoured

- Did not change config merge/validation, data-loading validation, limitation tracking or error
  emission — all remain in `updateConfig`.
- Did not change any reconciliation step's logic — bodies preserved verbatim.
- Did not touch connection lifecycle (W1-R9A) or event/observer/timer resources (W1-R9B).
- Did not fix pre-existing tsc diagnostics or behavioural quirks.

## 6. Follow-on

This completes W1-R9 (R9A + R9B + R9C). A consolidated R9 report and the recovery-chain review-bundle
update through R9C follow. **W1-R10 is NOT authorized.**
