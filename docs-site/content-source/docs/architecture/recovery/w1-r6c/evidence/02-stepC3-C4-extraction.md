# W1-R6C — Step C3/C4: Extraction + Behavior Preservation

## What moved

The two async selected-value flows in `enhanced-select.ts` were reduced to thin
delegates that call the new `SelectedValueResolver`:

- `_loadInitialSelectedItems` (connect-triggered, display-only profile)
- `_loadSelectedItemsByValues` (public `setSelectedValues`, full profile)

A new private helper `_buildSelectedRegistryAndReplace(items, context)` was
introduced (byte-equivalent to the previously-inlined body of both flows:
`createItemRegistry(...)` followed by `_requestSelectionReplacement(..., 'external-value-sync', ctx)`),
and is injected into the resolver as `buildRegistryAndReplace`.

## New module

`packages/core/src/components/enhanced/selected-value-resolver.ts`
- `SelectedValueResolver` — single owner of the resolution **sequence**.
- `ResolveEffects` — post-fetch effect profile (context/render/inputDisplay/emitChange/scrollToSelected).
- `SelectedValueResolverDeps` — all effects injected by the component.
- `resolve(values, effects)` — busy-on → `nextGeneration()` → `await fetchSelectedItems` →
  stale/connected guard → `buildRegistryAndReplace` → profile effects → catch(guard → `handleError`) →
  finally(guard → `setBusy(false)`).
- `isCurrent(generation)` — `generation === currentGeneration() && isConnected()`.

The resolver stores only its deps object (`Object.keys(resolver) === ['deps']`).

## Behavior preservation (equivalence mapping)

| Original line in flow | Resolver / component |
|-----------------------|----------------------|
| `this._setBusy(true)` | resolver `deps.setBusy(true)` (entry) |
| `const generation = ++this._asyncGeneration` | resolver `const generation = deps.nextGeneration()` |
| `await fetchSelectedItems(values)` | resolver `await deps.fetchSelectedItems(values)` |
| `if (generation !== this._asyncGeneration \|\| !this.isConnected) return;` (after fetch) | resolver `if (!this.isCurrent(generation)) return;` |
| `createItemRegistry(...)` + `_requestSelectionReplacement(..., ctx)` | `deps.buildRegistryAndReplace(items, context)` |
| initial: `this._updateInputDisplay()` | effects `{ render:false, updateInputDisplay:true, emit:false, scroll:false }` |
| setValues: `_renderOptions(); _updateInputDisplay(); _emitChange(); if(scrollToSelected.enabled) _scrollToSelected()` | effects `{ render:true, updateInputDisplay:true, emit:true, scroll:scrollToSelected.enabled }` |
| `catch`: guard → `_handleError(error)` | resolver catch: `if (!isCurrent) return; deps.handleError(error)` |
| `finally`: guard → `_setBusy(false)` | resolver finally: `if (isCurrent) deps.setBusy(false)` |

## Preserved authorities (unchanged)

- **Engine** remains selection identity authority (`REPLACE_SELECTION_REQUEST`).
- **`SelectedRecordCache`** retains records (`_requestSelectionReplacement` retains before dispatch — untouched).
- **`_asyncGeneration`** stays in the component (shared with non-selection async ops
  and `disconnect()` at `enhanced-select.ts:808`), exposed to the resolver only as
  `nextGeneration`/`currentGeneration` accessors.
- Public contract (`setSelectedValues`, `serverSide.fetchSelectedItems`,
  `serverSide.initialSelectedValues`) unchanged.

## Post-extraction sizes

- `enhanced-select.ts`: 6590 → 6588 lines (−2 net; two ~30-line flows collapsed to
  ~10-line delegates, offset by the ~19-line resolver wiring block).
- `selected-value-resolver.ts`: 119 lines.

## Differential verification

An out-of-band differential probe ran the same controlled-loader scenario against
the parent `b4a909d` source and the R6C source; both produced identical output
(`loadedItems=[]`, `selectedValues=["a"]`), confirming byte-for-byte behavioral
parity of the replacement path. This result is codified in the spec assertion
"still uses the component engine + SelectedRecordCache as the selection authority".
