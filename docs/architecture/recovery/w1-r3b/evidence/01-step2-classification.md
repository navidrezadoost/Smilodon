# W1-R3B — Step 2: Implementation inspection & method classification

Scope-mismatch check result: **NO MISMATCH.** The directive's `reconcile`/`projectSelection`
names resolve to the W1-R3A *synchronous pure projection helpers* in
`selection-compatibility.ts` — NOT the acknowledged async snapshot methods
(`_reconcileAcknowledgedSnapshot` / `_projectAcknowledgedSnapshot`, which live in
`enhanced-select.ts` and belong to W1-R6, out of scope here).

## Files inspected
- `packages/core/src/components/enhanced/selection-compatibility.ts` (W1-R3A module)
- `packages/core/src/platform/web/select-engine-bridge.ts`
- `packages/core/src/engine/select-machine.ts`
- `packages/core/src/engine/select-state.ts`
- `packages/core/src/engine/item-registry.ts`
- `packages/core/src/components/enhanced-select.ts` (selection-reconciliation paths)
- `docs/architecture/recovery/w1-r3a/IMPLEMENTATION-REPORT.md`

## Method classification (selection-compatibility.ts — all synchronous, pure except cache mutation)
| Symbol | Responsibility | Type | In W1-R3B scope? |
|---|---|---|---|
| `SelectedRecordCache` | retain detached selected records | stateful, instance-scoped | yes (owner) |
| `.resolve/.retain/.forget/.has/.size/.keys` | cache access | pure-ish | yes |
| `.reconcile` | prune+refresh cache (2 passes) | sync, deterministic | yes (legacy; see note) |
| `.reconcileAndProject` | prune+refresh+project (1 pass) | sync, deterministic | **production path** |
| `resolveSelectedEntries` | keys→entries via registry/cache | pure | yes |
| `projectSelection` | keys→indices/items | pure | **test-only** (see note) |
| `projectActive` | activeKey→activeIndex | pure | production |
| `projectedSelectedKeysSnapshot` / `projectedActiveKeySnapshot` | legacy→key snapshots | pure | production (deprecated shims) |
| `assertSelectionProjection` / `assertActiveProjection` | dev parity assertions | pure (throws) | production (dev only) |
| `buildRetainedRecord` | synthetic retained record | pure | production |

Note: `reconcile` + `projectSelection` have **no production consumers** (component uses
`reconcileAndProject` exclusively); they are referenced only by the W1-R3A spec
(equivalence/standalone tests). Deleting them would remove test-only API — no behavior
change but a scope-risk; leaving them is harmless. Decision: keep (documented), do NOT
delete in W1-R3B (see Step 5).

## Residual selection reconciliation in enhanced-select.ts — findings

### F1 (redundancy — Step 6 target): `_rebuildItemRegistry`
Order today:
1. build registry (throw-safe) → swap → dispatch `ITEMS_REGISTERED`
2. active reconciliation (`_dispatchActiveKey(null)` if active disabled, else `_syncLegacyActiveFromEngine`)
3. `_syncLegacySelectionFromEngine()`  ← projection pass #1
4. `_syncEngineSelectionConfig()` → dispatch `SELECTION_CONFIG_CHANGED` (CAN change selectedKeys)
       then `_syncLegacySelectionFromEngine()` (#2) + `_syncLegacyActiveFromEngine()` (#2)
       + `_assertSelectionProjection` + `_assertActiveProjection`
5. `_assertSelectionProjection('items registered')` ← assert pass #2 of same projection

Projection #1 is **discarded** by #2 if config dispatch mutated selection. `_syncEngineSelectionConfig`
does not read `_state.selectedIndices` (its `_getBlockedDisabledKeys` uses `_getSelectedEntries`,
which reads engine state + cache, not the projection). => projection #1 is redundant; trailing
assert (#5) duplicates the assert inside #4. Candidate: remove #1 and #5 (equivalence-tested).

### F2 (latent gap — verify before change): `_registerShadowItems`
Dispatches `ITEMS_REGISTERED` (which CAN prune `selectedKeys` via policy) but only calls
`_assertSelectionProjection` — no `_syncLegacySelectionFromEngine`. If selection can change
here, the projection would be stale. Must be characterized in Step 3 before deciding; do NOT
change unless tests show the projection is actually stale (could be benign because shadow
registration re-registers a subset with the same disabled set).

### F3 (ordering — Step 5 watchpoint): `_ensureRegistryCurrent`
Rebuild path delegates to `_rebuildItemRegistry` (F1 applies); no-rebuild path re-syncs both
projections + asserts. Consistent ordering; no change proposed unless F1 changes it.

## Scope exclusions confirmed (untouched)
- `_reconcileAcknowledgedSnapshot`, `_projectAcknowledgedSnapshot`, `_applyAcknowledgedSnapshot`
  settlement/retry — W1-R6.
- `coreBundle.ts`, framework adapters, public barrels, release config.
