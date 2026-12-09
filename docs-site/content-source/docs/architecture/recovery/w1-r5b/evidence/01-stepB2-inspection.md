# W1-R5B — Step B2 Inspection

## Execution surface in `_renderOptions()` (post-W1-R5A)

`_renderOptions` orchestrates (7549-line component):
1. busy presentation reset, registry current, scroll capture,
2. render-cycle increment (`_renderCycleId`) + pending-waiter supersession,
3. container clear + legacy-child cleanup + display ensure,
4. searching-state early return,
5. query filtering, grouped-vs-flat branch,
6. plan build (delegated to render-planning module),
7. shadow registration + virtualization window orchestration (guarded path),
8. DOM realization: group headers, per-option `_renderSingleOption`, empty state,
   incremental chunk loop (chunkSize 80) or full loop,
9. busy bucket + load-more trigger placement,
10. guarded scroll restore, ARIA sync, resize observer sync, perf marks,
11. render-cycle completion (`_resolveRenderCycle(id, true)`).

## DOM realization responsibilities (B3 target)

- `_renderSingleOption(item, index, getValue, getLabel, targetContainer)`:
  - custom renderer path: `this._optionRenderer(...)` + `_normalizeCustomOptionElement(...)`
    (applies classes/listeners/metadata/states to the returned element);
  - built-in path: `new SelectOption({...})` + class/part/dataset attributes +
    `optionRemove` listener + `ensureRendered()`.
- Group header realization (inline in `_renderOptions`): renderer-or-default,
  class/part/role normalization, append.
- Empty/searching/busy states, load-more trigger: existing helpers
  (`_appendEmptyState`, `_createSearchingState`, `_appendBusyBucket`, `_addLoadMoreTrigger`).

Documented rule: no native click listener is bound in `_renderSingleOption` — option
interaction is delegated to `handleOptionEvent` on the container. Custom-renderer
element reuse is supported via `_normalizeCustomOptionElement` (must not duplicate
listeners / stale metadata). This constraint governs B3.

## Render scheduling responsibilities (B4 target)

- `_renderCycleId`, `_completedRenderCycleId` — monotonic generation counter.
- `_renderCycleWaiters: Map<id, resolve>` + `_renderCycleWaiterTimeouts: Map<id, timer>`.
- `_waitForRenderCycle(id)` — resolves false if superseded, true if completed, else
  queues a waiter with a 120s timeout.
- `_resolveRenderCycle(id, completed)` — records completion, settles waiter, clears timer.
- `_resolvePendingRenderCycles(completed, beforeCycleId)` — settles all older waiters.
- Chunk scheduling via `_requestLifecycleFrame` (rAF; no-op if disconnected; tracked in
  `_lifecycleRafs` and cleared by `_clearLifecycleTasks`).
- Supersession guards: `renderCycleId !== this._renderCycleId` checked at chunk start
  and at final completion.

Documented invariants:
- A superseded cycle must resolve `false` and MUST NOT publish stale DOM/completion.
- A disconnected component must not retain scheduled work (rAF cleared).

## B3/B4 Design decision

- **B4 — `RenderScheduler`** (`packages/core/src/components/enhanced/render-scheduler.ts`):
  owns generations, waiters, timeouts, supersession, completion, and pending-waiter
  settlement. This is genuine resource ownership (timers + waiter map) and the
  highest-risk area (stale completion). Component keeps a single instance and calls
  `beginCycle()`, `isCurrent(id)`, `waitFor(id)`, `complete(id)`, `supersede(completed,
  beforeId)`, `resolvePending(...)`.
- **B3 — `DomRealizer`** (`packages/core/src/components/enhanced/dom-realizer.ts`):
  a narrow browser-platform helper that realizes a single option into a target node
  (built-in `SelectOption` construction + attribute/class application, or custom
  renderer normalization), and builds group header elements. It receives explicit
  dependencies (config-derived class names, class map, uniqueId, callbacks) rather
  than the component, so it owns only DOM construction.

Both preserve the default contract: incremental chunk rendering progressively mounts
the COMPLETE filtered result set (not bounded viewport virtualization), identical DOM
order, selected-first presentation, group headers, custom renderers, busy/empty
states, load-more ordering, ARIA, focus, scroll-to-selected, and completion semantics.
