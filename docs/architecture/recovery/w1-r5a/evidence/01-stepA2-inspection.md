# W1-R5A — Step A2 Inspection

## Render surface (W1-R4B state)

`packages/core/src/components/enhanced-select.ts` (7612 lines).

### Render-plan type
`EnhancedSelectRenderPlan` (L150):
- `mode: 'legacy-full' | 'virtual-window'`
- `filteredIndices: number[]` — source indices in displayed order
- `filteredKeys: SelectKey[]` — stable keys in presented order
- `intendedRenderKeys: SelectKey[]` — keys the current cycle intends to render
- `displayIndexByKey` / `sourceIndexByKey` / `filteredIndexByKey` (alias)
- `groupedPresentation: Array<{ group; groupIndex; orderedKeys }>`

### Planning methods
- `_createLegacyRenderPlan(filteredIndices, groupedPresentation=[])` (L5852)
  Pure given `(filteredIndices, groupedPresentation, registry maps, selectedKeys, shouldProjectSelectedFirst)`.
  - source order = grouped flat keys OR `filteredIndices.map(indexToKey)`
  - selected-first projection only when `_usesSelectedFirstVisualOrder() && groupedPresentation.length === 0`
  - sources `selectedKeys` from `_selectedOptionsSelectionAtOpen ?? engine.selectedKeys`
  - builds `displayIndexByKey` (position in filteredKeys) and `sourceIndexByKey` (registry index)
  - `intendedRenderKeys = filteredKeys.slice()`
- `_createVirtualRenderPlan(startIndex, endIndex)` (L5891)
  Pure given `(previousPlan, startIndex, endIndex, keyToIndex)`:
  - `intendedRenderKeys = computeWindowKeys(filteredKeys, start, end)`
  - keeps `filteredKeys`, `displayIndexByKey`, `sourceIndexByKey`, `groupedPresentation` from previous plan
- `_deriveVirtualizationScope(filteredIndices)` (L5802) — assembles a `VirtualizationScope` (data/filtered/registered/window/mounted/selected/active keys). Reads engine state + registry + DOM.
- `_getMountedVirtualizationKeys(targets)` (L5820) — DOM read (data-sm-index → registry key).

### Render execution
- `_renderOptions()` (L6920) — large: clears container, increments `_renderCycleId`,
  filters (`loadedItems` + query substring on label), builds plan, registers shadow items,
  optionally drives guarded virtualizer window, then either renders empty/grouped/incremental
  (chunkSize 80) / full list, then busy bucket, load-more, scroll restore, ARIA sync,
  and `_resolveRenderCycle(renderCycleId, true)`.
- `_renderSingleOption(item, index, getValue, getLabel, targetContainer)` (L7266) — DOM realization
  (built-in `SelectOption` or custom renderer normalized via `_normalizeCustomOptionElement`).

### Render scheduling
- `_renderCycleId`, `_completedRenderCycleId`, `_renderCycleWaiters`, `_renderCycleWaiterTimeouts`
- `_waitForRenderCycle(id)` (L7214), `_resolveRenderCycle(id, completed)` (L7221),
  `_resolvePendingRenderCycles(completed, beforeCycleId)` (L7236) — 120s waiter timeout.
- Incremental chunks scheduled via `_requestLifecycleFrame(renderChunk)`.

### Dependencies
- projection: `projectSelectedOptionKeys`, `projectSelectedOptionGroups`, `resolveSelectedTargetKey`
- windowing: `computeWindowKeys`, `VirtualizationScope`
- registry maps: `indexToKey`, `keyToIndex`, `keyToRecord`, `records` (all ReadonlyMap/array)

### Data ownership
- Authoritative identity/state: engine + `_itemRegistry` (indexToKey/keyToIndex).
- `_renderPlan` is derived-and-cached; `filteredIndexByKey` legacy alias kept in sync.
- `selectedKeys` snapshot at open (`_selectedOptionsSelectionAtOpen`) freezes selected-first order during an open session.

## A3 Design decision

Extract the **pure derivation** of `EnhancedSelectRenderPlan` into
`packages/core/src/components/enhanced/render-planning.ts`:

- `buildLegacyRenderPlan(input)` — filteredIndices/groupedPresentation + registry maps +
  selectedKeys + projectSelectedFirst → plan (legacy-full).
- `buildVirtualRenderPlan(previousPlan, startIndex, endIndex, keyToIndex)` — virtual-window plan.
- Reusable plan type `RenderPlan` exported for the module (component keeps its alias).

Inputs are explicit maps/sets (no `this`, no engine reference). The component keeps:
- `_ensureRegistryCurrent`, `_registerShadowItems`, engine dispatch, DOM realization,
  virtualization window orchestration, scheduling, ARIA sync.
This satisfies "do not recompute authoritative state, do not duplicate the registry,
do not introduce a second ordering authority": the module only *projects* using the
registry maps and the already-derived selected-first decision.

## State mutation note
`buildLegacyRenderPlan`/`buildVirtualRenderPlan` are pure — no mutation of selected/active
identity, no engine dispatch. They return new plain objects/maps. This is verified by
purity tests in Step A5.
