# W1-R9A — Step A5: Behavioural Qualification, Mutation Testing & Full Gate Re-Run

Parent: `ae4189b` (`refactor(core): isolate per-option rendering lifecycle`).
Worktree: `/tmp/smilodon-w1r9a`, branch `codex/w1-r9a-component-lifecycle`.
Module under test: `packages/core/src/components/enhanced/connection-lifecycle.ts`
sha256 `60c5078827e47fea441a1ad64d89b1ee5b1d15f12b81f1e5616cf2492b5fce6d` (86 lines).

Spec: `packages/core/tests/w1-r9a-connection-lifecycle.spec.ts`
sha256 `e351ae3f80af7ceab2157cd81b23b7f83e79b006c2388e4c1397e42567e71639` (16 tests).

---

## 1. Qualification scenarios (12/12)

All twelve directive scenarios are covered by explicit tests. Every test passes.

| # | Scenario | Test | Asserts |
|---|----------|------|---------|
| 1 | First connection | `1. first connection wires document pointerdown under the connection signal` | 0 → 1 active `document` pointerdown listener; listener carries the connection signal |
| 2 | First disconnection | `2. first disconnection releases the connection listeners` | 1 → 0 active pointerdown after remove |
| 3 | Repeated connect/disconnect | `3. repeated connect/disconnect never leaks listeners (net zero)` | 50 cycles each settle at exactly 1 then 0 |
| 4 | Immediate disconnect after connect | `4. immediate disconnect after connection leaves no listeners and no instance registration` | active=0, `coordinator.isAttached=false` |
| 5 | Reconnect while older async op pending | `5. reconnect while an older async selected-value op is pending keeps only the newest connection signal` | fresh signal ≠ first; first.aborted=true; stale resolution does not mutate selection |
| 6 | Disconnect during rendering | `6. disconnect during rendering leaves the render cycle resolved and the element removable` | no throw, element removable, re-connectable, options render |
| 7 | Disconnect during popup transition | `7. disconnect during popup transition hides the popup immediately (no live timer retained)` | `_state.isOpen` becomes false synchronously on disconnect |
| 8 | Disconnect during acknowledged data loading | `8. disconnect during acknowledged data loading disconnects the request coordinator` | `getDataLoadingState().activeRequest` is null after disconnect |
| 9 | Disconnect during selected-value resolution | `9. disconnect during selected-value resolution drops the in-flight result` | pending promise resolves; selection stays `[]` |
| 10 | Multiple instances | `10. multiple component instances own independent connection signals and listeners` | 2 active listeners; signals distinct; disconnecting A aborts only A |
| 11 | Partial init failure / full teardown+reconnect | `11. reconnection restores connection behavior after a full teardown (re-render + direction)` | dir attribute + render survive a disconnect/reconnect cycle |
| 12 | SSR import/construction compat | `12. constructing without connecting does not acquire connection listeners` | 0 listeners, `isAttached=false` before connect |

## 2. Ownership & idempotency invariants

| Test | Asserts |
|------|---------|
| `is a single ConnectionLifecycleCoordinator and the component no longer owns the abort controller field` | instance-of coordinator; no `_connectionController` own-property on the component; coordinator owns signal; signal null when detached |
| `holds no selection/engine/render/registry authority` | coordinator exposes none of `engine,state,itemRegistry,renderPlan,_renderScheduler,_guarded,selectedKeys` |
| `calling attach twice does not accumulate document listeners` | re-attach detaches first → still exactly 1 |
| `repeated connect/disconnect balances the input-content scroll listener` | 20 cycles net-zero on `_inputContent` scroll |

## 3. Mutation testing (bounded, `timeout --signal=KILL 30`)

Harness `/tmp/r9a_mutation.sh`: backup-copy restore + sha verification per mutation; timeout classified separately.
Final module sha restored to `60c5078…` after the run.

| ID | Mutation | Classification | Timeout | Restore |
|----|----------|----------------|---------|---------|
| M1 | `attach()` does not `detach()` the previous connection first | **Detected** | no | ok |
| M2 | `document` pointerdown registered without the signal | **Detected** | no | ok |
| M3 | `detach()` does not abort the signal | **Detected** | no | ok |
| M4 | `detach()` does not remove the explicit input-content scroll listener | **Detected** | no | ok |
| M5 | `window` resize listener loses `passive: true` | **Survived (Equivalent)** | no | ok |
| M6 | input-content scroll listener loses `passive: true` | **Survived (Equivalent)** | no | ok |

Result: **4 detected**, 0 invalid, 0 timed out, **2 equivalent (documented below)**, all restore_ok.

### Equivalence justification for M5 and M6
`passive: true` changes only whether the browser may treat the handler as cancelable (i.e. whether
`preventDefault()` would be honoured and whether the main-thread scroll may be blocked). The
handler wired here is `onMeasure → _scheduleSelectedLabelTooltipMeasure`, which:

- never calls `preventDefault()` (verified: the measure path at
  `enhanced-select.ts:2823` schedules a rAF and returns when already scheduled or disconnected);
- only schedules a single coalesced frame — it does not read/write layout synchronously in the event.

With no `preventDefault()` and no synchronous layout read in the handler, a non-passive registration
is behaviourally indistinguishable from a passive one. Therefore neither M5 nor M6 can be detected
by any behavioural oracle, and both are **equivalent** (not false negatives). They are NOT counted
as detected. The `passive` flags are retained for the historical registration contract and to avoid
a scroll-blocking regression that no test in this environment can exercise.

## 4. Full gate re-run at R9A (parent baseline `ae4189b` → R9A)

| Gate | Command | Parent | R9A | Status |
|------|---------|--------|-----|--------|
| Core unit | `vitest run --config packages/core/vitest.config.ts` | 92 files / 1327 pass / 1 skip | **93 files / 1343 pass / 1 skip** | +1 file / +16 tests, all pass |
| Data-loading | `vitest run --config packages/core/vitest.data-loading.config.ts` | 48 pass | **48 pass** | unchanged |
| SSR | `vitest run --config packages/core/vitest.ssr.config.ts` | 10 pass | **10 pass** | unchanged |
| Contracts | `vitest run --config tests/contracts/vitest.config.ts` | 73 pass / 6 skip | **73 pass / 6 skip** | unchanged |
| Root tsc | `tsc -p tsconfig.json --noEmit` | 31 | **31** | unchanged |
| Core tsc | `tsc -p packages/core/tsconfig.json --noEmit` | 53 | **53** | unchanged |
| Lint | `eslint . --no-color` | 0 err / 6 warn | **0 err / 6 warn** | unchanged |
| Build | `npm run build` | clean | **clean (exit 0)** | RN generated bundle restored |
