# W1-R8 — Step A2: Ownership Map

Parent: `b6da56f10b1b8e85ac2b020b1e27faed110add24` (W1-R7 / core 1.23.3).

## Target

Per-option element construction during options rendering: the single-option
builder that chooses between the custom-renderer path and the built-in
`SelectOption` path.

| Member (parent) | Lines | Role |
|-----------------|-------|------|
| `_renderSingleOption(item, index, getValue, getLabel, target)` | ~78 | build one option: custom-renderer → normalize; else `SelectOption` + `decorateBuiltInOption` + `optionRemove` wiring + `ensureRendered` |

Call sites (unchanged signatures): 3 — grouped rendering (`_renderSingleOption`
inside grouped `_renderPlan.forEach`), incremental chunk rendering (`renderChunk`),
and flat rendering (`filteredIndices.forEach`).

## Authority boundaries (unchanged)

- Selection identity: **engine**; active identity: **`_state.activeIndex`**.
- Registry / render plan / render scheduler / virtualization: untouched.
- `_renderOptions` orchestration (registry, virtualization window, empty-state,
  busy bucket, load-more, perf scheduling) is NOT extracted — it remains the
  component's responsibility and still calls `_renderSingleOption` per item.
- The realizer owns ONLY the per-item decision + element construction + append.
  It is handed per-call inputs (item/index/accessors) and append target; it reads
  component state only through injected read-only accessors.

## Reads it needs, injected as accessors

- `uniqueId` (`_uniqueId`) — option id prefix `${uniqueId}-option-${index}`.
- `optionRenderer` (`_optionRenderer`) — custom path selector.
- `rendererHelpers` (`_rendererHelpers`) — passed to the option renderer.
- `normalizeCustom` → `_customOptions.normalizeElement` — W1-R7 realizer.
- `disabledBehavior` → `_getDisabledOptionBehavior()` (resolved all-flags shape).
- `isSelected` → `_state.selectedIndices.has(index)`.
- `isActive` → `_state.activeIndex === index`.
- `classMap` (`_classMap`), `direction`, `classNames` (`_config.styles.classNames`).
- `showRemoveButton` / `removeButtonIcon` (`_config.selection.*`).
- `handleRemove` → `_handleOptionRemove` (only the `optionRemove` event is wired).

## Invariants to preserve

1. Custom-renderer path: delegate to the W1-R7 realizer, set `dir`, append.
2. Built-in path: construct `SelectOption` with the exact config, apply
   `decorateBuiltInOption` structural decoration, assign generated id if absent.
3. NO native click listener bound (container-delegated) — double-click bug guard.
4. `optionRemove` custom event → `_handleOptionRemove(detail.index ?? index)`.
5. `ensureRendered()` called for built-in `SelectOption` after append.
6. Per-call seams: `getValue`/`getLabel` accessors and target node preserved
   (including incremental chunk rendering into a `DocumentFragment`).
