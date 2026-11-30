# W1-R9B — Step A5: Behavioural Qualification, Mutation Testing & Full Gate Re-Run

Parent: `3888abf` (`refactor(core): isolate component lifecycle coordination`, W1-R9A).
Module under test: `packages/core/src/components/enhanced/interactive-event-binding.ts`
sha256 `929d3e98e9e5e825e0e3ab80952960b428c4daafece8647dd229008c465316ac` (73 lines).
Spec: `packages/core/tests/w1-r9b-event-resource-ownership.spec.ts`
sha256 `5dff1f3be2c001ee1d3a41cbe3ef667ac00c532ae70b1fd43bd1acd083d2a4a2` (14 tests).

---

## 1. Module-level ownership tests (3)

| Test | Asserts |
|------|---------|
| binds, reports size, and unbinds exactly what it registered | size 1 after bind; dispatch reaches handler once; size 0 after unbind; dispatch no longer reaches handler |
| bind() is idempotent (rebinding does not accumulate listeners) | two consecutive `bind` → size stays 1; one dispatch → one hit |
| unbind() is a no-op when nothing is bound | no throw; `isBound=false` |

## 2. Component integration & lifecycle scenarios (11)

| Test | Asserts |
|------|---------|
| owns a single InteractiveEventBinding and holds no selection/engine authority | instance-of; none of `engine,state,itemRegistry,renderPlan,_renderScheduler,selectedKeys` |
| does not acquire interactive listeners before connection | `isBound=false` before attach |
| acquires a full set of interactive listeners on connection | `isBound=true`; `size ≥ 20` (actual **21**) |
| releases every interactive listener on disconnect | size 0, `isBound=false` after disconnect |
| re-binds on reconnect without accumulating | count stable across 10 connect/disconnect cycles; 0 while detached |
| keyboard navigation still works after a disconnect/reconnect cycle | re-bound keydown handler drives navigation |
| option click still selects after reconnect (delegated click re-bound) | re-bound delegated click selects an option |
| disconnected element dispatches no interaction side effects | keydown on a detached input leaves `_state` unchanged (listeners released) |
| multiple instances own independent event bindings | equal sizes; distinct owners; disconnecting A leaves B bound |
| SSR-safe: constructing without connecting registers no listeners | `isBound=false` on bare construction |
| partial connect re-entry is stable (attach twice keeps a single set) | redundant `_attachEventListeners()` does not accumulate |

**Actual bound count on connect: 21** (5 shadow + 1 arrow + 2 clear + 2 inputContainer +
4 inputContent + 1 container + 4 input + 2 options). Verified via probe: `size=21` on connect,
`size=0` after disconnect.

## 3. Mutation testing (bounded `timeout --signal=KILL 30`)

Harnesses `/tmp/r9b_mutation.sh` (module) and `/tmp/r9b_mutation2.sh` (component integration).
Backup-copy restore + sha verification per mutation; timeout classified separately.

### Module (`interactive-event-binding.ts`)

| ID | Mutation | Classification | Timeout | Restore |
|----|----------|----------------|---------|---------|
| M1 | `bind()` does not `unbind()` before registering (accumulates) | **Detected** | no | ok |
| M2 | `bind()` does not `addEventListener` | **Detected** | no | ok |
| M3 | `unbind()` does not `removeEventListener` | **Detected** | no | ok |
| M4 | `unbind()` does not clear the registry | **Detected** | no | ok |
| M5 | `bind()` registers but does not record bindings (size/ownership lost) | **Detected** | no | ok |

### Component integration (`enhanced-select.ts`)

| ID | Mutation | Classification | Timeout | Restore |
|----|----------|----------------|---------|---------|
| C1 | `disconnectedCallback` does not `_interactiveEvents.unbind()` | **Detected** | no | ok |
| C2 | `connectedCallback` does not `_attachEventListeners()` | **Detected** | no | ok |

Result: **7 / 7 detected**, 0 survived, 0 invalid, 0 timed out, all restore_ok.
Module sha restored to `929d3e9…`; component restored to `c3e5af8…`.

## 4. Full gate re-run (parent `3888abf` → R9B)

| Gate | Parent | R9B | Status |
|------|--------|-----|--------|
| Core unit | 93 files / 1343 pass / 1 skip | **94 files / 1357 pass / 1 skip** | +1 file / +14 tests, all pass |
| Data-loading | 48 pass | **48 pass** | unchanged |
| SSR | 10 pass | **10 pass** | unchanged |
| Contracts | 73 pass / 6 skip | **73 pass / 6 skip** | unchanged |
| Root tsc | 31 | **31** | unchanged |
| Core tsc | 53 | **53** | unchanged |
| Lint | 0 err / 6 warn | **0 err / 6 warn** | unchanged |
| Build | clean | **clean (exit 0)** | RN generated bundle restored |
