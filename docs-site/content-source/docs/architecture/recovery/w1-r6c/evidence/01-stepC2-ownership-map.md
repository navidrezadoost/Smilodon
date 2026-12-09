# W1-R6C — Step C2: Selected-Value Resolution Ownership Map

Parent: `b4a909d1f4d54440f8ab168a2402e08d85943576` (W1-R6B / core 1.23.3).
Scope: establish an explicit owner for the **asynchronous selected-value resolution
lifecycle** (lookup settlement, stale-operation protection, error handling,
disconnect invalidation, selected-record retention ordering).

## 1. Target flows (current location in `enhanced-select.ts`)

Two async flows share one lifecycle shape; they differ only in the *post-fetch
effects*:

| Flow | Trigger | Location (parent) | Post-fetch effects |
|------|---------|-------------------|--------------------|
| `_loadInitialSelectedItems` | `connect()` when `serverSide.initialSelectedValues` set | `~2459` | display only (`_updateInputDisplay`) |
| `_loadSelectedItemsByValues` | public `setSelectedValues(values)` async path | `~5122` | render + inputDisplay + emit + optional `scrollToSelected` |

The synchronous `setSelectedValues` branch (server-side disabled) calls
`_requestSelectionReplacement` directly and is **out of scope** — it is not an
async resolution flow.

## 2. Shared lifecycle (identical in both flows)

1. **Busy on** — `_setBusy(true)`.
2. **Generation capture** — `generation = ++this._asyncGeneration`.
3. **Lookup settlement** — `await serverSide.fetchSelectedItems(values)`.
4. **Stale guard** — `if (generation !== this._asyncGeneration || !isConnected) return;`
   (covers both stale-operation protection *and* disconnect invalidation).
5. **Materialize + replace** — `createItemRegistry(items, …)` then
   `_requestSelectionReplacement(fetchedRegistry.records, 'external-value-sync', …)`
   which performs registry lookup `?? cache.resolve(…) ?? buildRetainedRecord(…)`
   then `SelectedRecordCache.retain(…)` then dispatches `REPLACE_SELECTION_REQUEST`.
6. **Post-fetch effects** — flow-specific (see table).
7. **Error** — `catch`: re-check stale guard → `_handleError(error)`.
8. **Settle** — `finally`: re-check stale guard → `_setBusy(false)`.

## 3. Authority boundaries (unchanged by R6C)

| Concern | Authority (STAYS) |
|---------|-------------------|
| Selection identity / selected keys | **Engine** (`SelectEngineBridge`) — `REPLACE_SELECTION_REQUEST` is the only mutation path |
| Current + detached record retention | **`SelectedRecordCache`** (`selection-compatibility.ts`, R3A) — `retain()` ordering preserved |
| Async operation generation | **Component** field `_asyncGeneration` — *shared* with non-selection async ops and `disconnect()`; the resolver only reads/increments via injected accessors |
| Public contract | `setSelectedValues`, `serverSide.fetchSelectedItems`, `serverSide.initialSelectedValues` — unchanged |

The new collaborator is a **sequencer**, not a selection authority. It does not
add/remove keys, does not own the retained cache, and does not own the
generation counter. It introduces no second selection state machine.

## 4. State extracted

The resolver holds **no per-instance selection state**. It operates entirely
through injected deps and its own ephemeral local `generation` value per call.
This preserves the single-owner guarantees above.

## 5. Methods to extract (`selected-value-resolver.ts`)

- `resolve(values: readonly unknown[], opts: ResolveOptions): Promise<void>`
  — implements the shared lifecycle of §2 **once**, parameterized by post-fetch
  effects. `ResolveOptions` selects:
  - `context` label passed to `_requestSelectionReplacement` (`'initial selected items'`,
    `'fetched selected items'`);
  - `emit: boolean` — whether to run `render/inputDisplay/emit/scrollToSelected`
    (initial load = display-only: `render=false, emit=false, scroll=false`;
    setSelectedValues = `render=true, emit=true, scroll=<config>`).
- `applySelectionReplacement(records, context)` — thin delegate to the host's
  engine-mutation path (stays inside `_requestSelectionReplacement`).

## 6. Injected deps (the resolver calls; the component implements)

```
nextGeneration(): number            // ++this._asyncGeneration
currentGeneration(): number         // this._asyncGeneration
isConnected(): boolean
fetchSelectedItems(values): Promise<unknown[]>
buildRegistryAndReplace(items, context): void
  //  = createItemRegistry(...) + _requestSelectionReplacement(...)
setBusy(busy): void
renderOptions(): void
updateInputDisplay(): void
emitChange(): void
scrollToSelected(): void
handleError(error): void
```

Post-fetch effects are grouped so the resolver decides **ordering and guards**,
the component decides **what each effect does**.

## 7. Invariants to preserve (verified by tests + mutation probes)

1. **Stale protection** — a resolved lookup whose generation is superseded before
   settle must NOT replace selection, render, emit, error-handle, or clear busy.
2. **Disconnect invalidation** — `disconnect()` bumps `_asyncGeneration`; an
   in-flight lookup that resolves after disconnect must be silently dropped
   (no selection mutation, no error, no busy clear against a disconnected host).
3. **Lookup settlement ordering** — fetch resolves → registry built → replacement
   requested → retention performed → effects; error path never partially applies.
4. **Error handling** — only the current generation reaches `_handleError`.
5. **Retention retention** — selected records remain resolvable (via
   `SelectedRecordCache`) after replacement; engine owns identity throughout.

## 8. Non-goals

- Do not touch `selection-compatibility.ts` / `SelectedRecordCache` (R3A-owned).
- Do not move `_asyncGeneration` out of the component (shared, disconnect-coupled).
- Do not change the public `setSelectedValues` / server-side contract.
- Do not alter engine `REPLACE_SELECTION_REQUEST` semantics.
