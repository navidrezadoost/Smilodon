# W1-R3A — Ownership Map

Principle: the engine remains the sole semantic authority. Compatibility values are
deterministic derivations. No compatibility representation authorizes a transition.

| State or responsibility | Authority / owner | Notes |
|---|---|---|
| `selectedKeys` | Existing engine (`SelectEngineBridge`) | Sole selection identity authority |
| `activeKey` | Existing engine | Sole active identity authority |
| Item identity & registry lookup | Existing `ItemRegistry` | `keyToRecord`, `indexToKey`, `keyToIndex` |
| Selected-record retention | `SelectedRecordCache` (single instance-scoped owner, module) | Replaces `_selectedRecordsByKey` Map field; no duplication, no global |
| `selectedIndices` | Derived compatibility projection (`SelectedRecordCache.reconcileAndProject`, production; `projectSelection` standalone) | Written to `SelectState` by component |
| `selectedItems` | Derived compatibility projection (`SelectedRecordCache.reconcileAndProject`, production; `projectSelection` standalone) | Written to `SelectState` by component |
| `activeIndex` | Derived compatibility projection (`projectActive`) | Written to `SelectState` by component |
| DOM option active/selected presentation | Existing web platform layer (`_syncLegacyActiveAria` → `_syncComboboxAccessibility`) | Stays in component; module is DOM-free |
| Public event emission | Existing component coordination (`_dispatchSelection` / `_dispatchActiveKey`) | Engine dispatch + effects + event boundary remain in component |
| Keyboard navigation | Existing interaction implementation | Untouched |

## Extraction boundaries

### Pure projection module (`selection-compatibility.ts`) — NO DOM, NO dispatch
- `SelectedRecordCache.reconcileAndProject(selectedKeys, registry) → { selectedIndices, selectedItems }`
  — production single-pass path (prune + refresh + project), called by the component
- `projectSelection(selectedKeys, registry, cache) → { selectedIndices, selectedItems }`
  — standalone derivation (API compatibility; equivalence-tested against the fused path)
- `projectActive(activeKey, registry) → { activeIndex }`
- `resolveSelectedEntries(selectedKeys, registry, cache) → LegacySelectedEntry[]`
- `projectedSelectedKeysSnapshot(indices, registry) → Set<SelectKey>`
- `projectedActiveKeySnapshot(activeIndex, registry) → SelectKey | null`
- `assertSelectionProjection(...)`, `assertActiveProjection(...)` — dev-time parity assertions
- `buildRetainedRecord(entry, label, value) → SelectionRecord`
- `SelectedRecordCache` — the single owner of detached selection retention

### Component (unchanged responsibilities)
- Owns engine dispatch (`_dispatchSelection`, `_dispatchActiveKey`) + effects + events.
- Owns `SelectState` writes (`this._state.selectedIndices = ...`).
- Owns DOM/ARIA sync after projection.
- Holds the single `SelectedRecordCache` instance (`this._selectedRecordCache`).

## No second authority
- Every compatibility value originates from `engine.state.selectedKeys` / `engine.state.activeKey`,
  directly or via `SelectedRecordCache` (which only retains records for keys that were/are selected).
- `SelectedRecordCache.reconcile` prunes deselected keys and refreshes present keys; it never
  adds a key the engine does not consider selected.
- `_requestSelectionReplacement` retains records only for entries it then hands to the engine
  via `REPLACE_SELECTION_REQUEST` (the engine still decides acceptance / policy).
