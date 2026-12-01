# W1-R9C — Step A2: Configuration & Attribute Lifecycle Inventory

Parent `504ec09` (W1-R9B). `enhanced-select.ts` = 6369 lines
sha256 `c3e5af885a81bb7f1b7fd3173c8610b65254817fa51821987938630e3d7e7cd0`.

## Surfaces in scope

### 1. Configuration reconciliation (`updateConfig`)
`updateConfig` (5200+) merges + validates config, then runs an inline reconciliation block. The
reconciliation is an **ordered sequence** whose composition depends on `isConnected`:

- Always: input state (readOnly/aria/placeholder), clear-control aria-label, clear-control icon,
  style CSS variables, dropdown inline styles, listbox accessibility.
- Connected adds (interleaved): direction attr, dropdown placement, observer re-init, options render.
- Both branches also: input-container mode, multi-select display, clear-control state, input display.

Order is significant (e.g. `_syncInputContainerMode` internally calls `_syncMultiSelectDisplayConfig`;
direction must precede placement; render runs last when connected).

The `updateConfig` wrapper also does data-loading validation, mode-switch limitation tracking,
`_acknowledged.onConfigUpdated`, tooltip observer refresh, and error emission. Those are
validation/policy/notification — NOT presentation-reconciliation ordering — and stay in the component.

### 2. Observed-attribute reconciliation (`attributeChangedCallback`)
`observedAttributes = ['aria-label','aria-description','aria-busy','style','class','dir']`.
The callback maps each attribute to reconciliation steps:
- `style`/`class`/`dir` → arrow-container flow state (connected only).
- `aria-busy` → listbox accessibility.
- `aria-label` → combobox accessibility **then** listbox accessibility.
- `aria-description` → combobox accessibility.
- unchanged value (`oldValue === newValue`) → no-op.

## Ownership boundary for W1-R9C

The coherent, extractable unit is the **coordination** of these two surfaces:
- *when* and *in what order* presentation reconciliation runs after a config change
  (`reconcileConfiguration`), and
- *which* steps an observed-attribute change requires (`handleObservedAttribute`).

Both are pure orchestration: they decide ordering and connection-branching but never read config,
engine, registry, or render state. Each concrete step is a delegate the component supplies. Step
bodies are moved verbatim into private `_reconcile*` methods / existing `_sync*` methods.

Out of scope (documented, unchanged):
- config merge/validation and data-loading validation (policy) stay in `updateConfig`.
- limitation tracking and error/notification emission stay in `updateConfig`.
- each `_sync*` step's own logic stays in the component.
- observers, timers, listeners, connection lifecycle remain owned by earlier increments.

## Decision

Introduce `ConfigurationLifecycleCoordinator` that:
- holds an ordered, scoped (`always`|`connected`|`disconnected`) list of named steps;
- `reconcileConfiguration()` runs them in order honouring connection scope (reproduces the exact
  historical inline sequence);
- `handleObservedAttribute(name)` reproduces the historical attribute branch order and returns
  whether the attribute is recognised.

The component supplies the step `run` closures and the three attribute handlers, and keeps all bodies.
