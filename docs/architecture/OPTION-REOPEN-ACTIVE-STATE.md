# Pointer Reopen and Active Option State

## Problem and reproduction

Baseline: `2ce60976afee2beb20d6efdacc8003b4fddb2d1d`.

The browser reproduction selects an option, moves the pointer away from the dropdown, then reopens using the combobox. On the baseline, `_handleOpen()` renders the options and unconditionally calls `_setInitialActiveOption()`. With an existing selection, that method sets the selected item as the engine's active key. The option therefore receives Smilodon's active class and the input receives `aria-activedescendant`, even though the pointer is not hovering over the option.

Chrome 133 diagnostics from the real pointer sequence:

| Mode | Selected | `activeKey` / index | `aria-activedescendant` | Active class | Native `:hover` |
| --- | --- | --- | --- | --- | --- |
| Single | `beta` | `beta` / 1 | Present | Present | False |
| Multi | `alpha`, `gamma` | `alpha` / 0 | Present | Present | False |

This identifies automatic active-state initialization, rather than native pointer hover, as the source of the hover-like appearance.

## Behavior after the correction

Pointer-triggered opens clear the engine's active key before rendering options and skip selected-option active initialization. Core then renders built-in and custom options with no active class or active descendant. Selection, selected-first option order, selected-option scrolling, and native `:hover` remain separate behaviors.

Keyboard and programmatic opens keep the existing active initialization. When keyboard focus opens an empty select, the first ArrowDown establishes the first active option. When keyboard focus opens a select with a selection, the selected option remains available as the active target for keyboard interaction.

After the correction, the same Chrome 133 pointer sequence reports:

| Mode | Selected | `activeKey` / index | `aria-activedescendant` | Active class | Native `:hover` |
| --- | --- | --- | --- | --- | --- |
| Single | `beta` | `null` / -1 | Absent | Absent | False |
| Multi | `alpha`, `gamma` | `null` / -1 | Absent | Absent | False |

## Qualification

The Playwright regression uses real pointer clicks and covers initial open, single and multiple selection/reopen, deselection, selected-first ordering, custom renderers, disabled options, search filtering, LTR and RTL, native hover, keyboard focus, and ArrowDown navigation.

Local results on Node `20.20.2` / npm `10.8.2`:

- Core plus React, Vue, Svelte, Solid, and Vanilla builds passed.
- `npm test`: 1,073 unit tests passed, 1 skipped; 48 data-loading tests passed; 72 adapter contracts passed, 6 skipped.
- Existing focused keyboard interaction suites: 79/79 passed.
- New Chrome 133 browser scenarios: 12/12 passed.
- Lint: 0 errors, 6 existing warnings. `git diff --check` passed.

Firefox, WebKit, and repository-pinned Chromium were not run. This is a local qualification record; no commit, push, PR, merge, version change, or package publication was made.

## Related fix: pointer selection in multi-select (Issue #143)

This record covers pointer *reopen*. A sibling case is pointer *selection* in multi-select: because the dropdown stays open after a selection, the clicked option could keep a persistent active highlight after the pointer moved away. The #143 fix clears the engine's active key (through normal engine dispatch) for a pointer-driven multi-select selection or deselection, so the option keeps only its selected styling. Keyboard and programmatic activation still establish the active option. See the Core README ("Pointer selection in multi-select") and [docs/STYLING.md](../STYLING.md#pointer-selection-does-not-keep-options-active-issue-143).
