# W1-R3B — Step 3: Behavioral baseline characterization

Spec: `packages/core/tests/w1-r3b-reconciliation-characterization.spec.ts` (10 tests).
Run against UNCHANGED W1-R3A parent (86da22c). Result: 10/10 pass on baseline → the
spec accurately captures current observable behavior. Expected values are literal
(independently authored), not derived from the implementation.

Scenarios pinned (engine state + projection tuple):
| ID | Scenario | Captured behavior |
|---|---|---|
| S1 | Identity across reorder + filtering | selectedKey 'b' stable; projIndices 1→0→0; item stays Banana |
| S2 | Detached records | engineSelected ['a']; projIndices []; projItems []; getSelectedValues ['Apple'] |
| S3 | Reappearance w/ updated record | engineSelected ['a']; projIndices [0]; values ['Apple2'] (refreshed) |
| S4 | Clear + multi select | select a,c -> ['a','c'] idx [0,2]; clear -> [], [] |
| S5 | Active after item removal | active 'b'@1 -> removal clears active (null), projActive -1 |
| S6 | Disabled active | active lands on enabled 'a'; disabling 'a' clears active (null) |
| S7 | Duplicate-key throw (atomicity) | throw leaves engine+projection+values unchanged |
| S8 | Programmatic vs user | user: order [select,change]; setSelectedValues(['Cherry']) -> engine ['c'] idx [2] |
| S9 | Required policy (engine) | clear keeps ['a'] idx [0] |
| S10 | Instance isolation | two instances hold independent projections |

## Source entry points & operation order (from inspection)
- `setItems` → `_rebuildItemRegistry` (or staged) → build registry (throw-safe) → swap →
  `ITEMS_REGISTERED` → active reconcile → `_syncLegacySelectionFromEngine` →
  `_syncEngineSelectionConfig` (dispatch + re-sync + asserts) → trailing assert.
- Selection user path: dispatch(SELECT/DESELECT/...) → `_syncLegacySelectionFromEngine` → assert.
- `_registerShadowItems` (render/virtualization path) dispatches ITEMS_REGISTERED + assert only.

## F2 finding (documented, NOT changed)
`_registerShadowItems` dispatches `ITEMS_REGISTERED` (which can prune selectedKeys via
policy) but does not call `_syncLegacySelectionFromEngine`. A probe that mutates a visible
selected record to disabled and calls `_registerShadowItems` did NOT prune selection
(`engineSel` stayed ['a']) because the prune requires the key to appear in the dispatched
`disabledKeys` (derived via `_isOptionSelectionBlocked`), which is not reachable through the
shadow-registration path in practice. => theoretical edge, not reproducible; leaving
`_registerShadowItems` unchanged per directive (no speculative behavior change).
