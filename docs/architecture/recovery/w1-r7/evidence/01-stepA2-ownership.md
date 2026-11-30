# W1-R7 — Step A2: Ownership Map

Parent: `c9b2fce76e92738d5bddaf00ec41b7b7901ac2e4` (W1-R6C / core 1.23.3).

## Target

Custom-option DOM normalization: the decoration applied to elements returned by
a user `optionRenderer` (not built-in options).

| Member (parent) | Lines | Role |
|-----------------|-------|------|
| `_normalizeCustomOptionElement` | ~134 | part/class/data/id/tabindex/bound + accessibility |
| `_normalizeCustomOptionAccessibility` | ~46 | aria-label refresh + nested-focusable demotion |
| `_syncCustomOptionActiveClasses` | ~18 | active-state class + `data-sm-state` sync |
| `_customOptionBoundElements` (WeakSet) | field | per-element bound marker |
| `_customOptionNormalizedIds` (WeakMap) | field | generated-id tracking |
| `_customOptionNormalizedLabels` (WeakMap) | field | normalized aria-label tracking |
| `_customOptionManagedActiveClasses` (WeakMap) | field | managed active-class tracking |

## Authority boundaries (unchanged)

- Selection identity: **engine**; active identity: **`_state.activeIndex`** (render scheduler / engine).
- Registry / render plan / engine: untouched.
- The realizer owns ONLY per-element WeakMap bookkeeping + DOM decoration; it is
  handed an element and metadata, and returns a decorated element.

Reads it needs, injected as accessors:
- `classMap` (`_classMap`) — for active/selected/disabled alias classes.
- `classNames` (`_config.styles.classNames`) — for option/selectedOption/disabledOption/activeOption overrides.

## External call sites of the moved method

`_syncCustomOptionActiveClasses` is invoked externally (focus/active management at
`~3823`/`~3834`) in addition to internally from `_normalizeCustomOptionElement`.
Therefore the realizer exposes `syncActiveClasses(optionEl, active)` as a public
method and the component keeps a thin `_syncCustomOptionActiveClasses` delegate so
the external call sites are unchanged.

`_normalizeCustomOptionAccessibility` is called only from within
`_normalizeCustomOptionElement`, so it becomes private (`normalizeAccessibility`)
inside the realizer; the component method is removed.

## Invariants to preserve

1. part/namespaced+legacy class tokens and `classMap`-driven state classes.
2. selected/disabled class toggling and `smilodon-option--{selected,disabled,...}` modifiers.
3. `data-sm-state`, `data-index`/`data-value`, `data-sm-index`/`data-sm-value`, legacy selectable flags.
4. component-generated id refresh while preserving renderer-supplied ids.
5. tabindex defaulting and the "bound" marker (no native click listeners — delegated container-wide).
6. aria-label refresh honoring `aria-labelledby` and renderer-supplied labels.
7. nested-focusable demotion (tabindex -1, role=presentation, aria-hidden under keep-* opts).
8. active-class sync (both internal normalize and external focus path).
