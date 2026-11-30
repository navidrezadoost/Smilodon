# W1-R3B — Step 4: Reconciliation ownership boundary

| Responsibility | Owner | W1-R3B action |
|---|---|---|
| `selectedKeys` | Existing selection engine (`SelectEngineBridge`/`select-machine`) | none (authority) |
| `activeKey` | Existing selection engine | none (authority) |
| Identity & record lookup | Existing `ItemRegistry` | none |
| Selected-record retention | `SelectedRecordCache` (W1-R3A) | none |
| Compatibility projection | `selection-compatibility` module (W1-R3A) | none |
| Registry reconciliation coordination | existing component (`_rebuildItemRegistry`) | remove duplicate publishes (F1) |
| DOM rendering | existing presentation layer | none |
| Public events/callbacks | existing component | none |

## "One path publishes each derived representation" — gap closed
Before: `_rebuildItemRegistry` published the selection projection **twice**
(`_syncLegacySelectionFromEngine()` directly, then again inside `_syncEngineSelectionConfig`)
and asserted it **twice** (config assert + trailing `_assertSelectionProjection`).

Evidence it is redundant & observably identical to remove the outer ones:
- `_syncEngineSelectionConfig` is a no-op for projection only when `this._state` is unset;
  the only such call is in the constructor (before `_state` assignment). In every real
  `_rebuildItemRegistry` execution `_state` exists → config always re-projects + asserts.
- `_syncEngineSelectionConfig` dispatches but does NOT run effects → no events between calls.
- No code between the outer projection and the config call reads `_state.selectedIndices`
  or `_state.selectedItems` (verified by grep of all readers).

## Not extracted (justified)
`_rebuildItemRegistry` is lifecycle-bound (mutates registry refs, dispatches, runs active
DOM sync). Extracting it would require threading many collaborators and risks a "giant
context" (explicitly discouraged). Only duplication inside it is removed; logic stays owned
by the component. `_registerShadowItems` (F2) is documented but NOT changed (non-reproducible
edge; directive forbids speculative behavior change).
