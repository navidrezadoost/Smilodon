# W1-R9A — Isolate Component Lifecycle Coordination — Implementation Report

**Increment:** W1-R9A (of the R9 three-part directive; R9B and R9C follow).
**Commit subject:** `refactor(core): isolate component lifecycle coordination`
**Parent:** `ae4189b` (`refactor(core): isolate per-option rendering lifecycle`).
**Core version:** 1.23.3 (unchanged; no bump).
**Scope:** local only; no push/merge/rebase/tag/publish.

---

## 1. Objective

Give the component a single explicit owner of its **connection-scoped** listener wiring — the
`AbortController` connection signal and the document / window / input-content listeners acquired on
`connectedCallback` and released on `disconnectedCallback` — without taking over any other
lifecycle authority.

Before R9A these responsibilities were inlined in `connectedCallback`/`disconnectedCallback`, with
the abort controller stored in a loose private field (`_connectionController`) and four listener
registrations written by hand. There was no single named owner, and adding a listener meant editing
two methods in lockstep with no invariant preventing accumulation or an orphaned listener.

## 2. Design

New module `packages/core/src/components/enhanced/connection-lifecycle.ts` (86 lines):

- `ConnectionLifecycleCoordinator` owns a single `AbortController`, exposed as `signal` /
  `isAttached`.
- `attach()` first `detach()`es (aborting any previous connection), then installs a fresh controller
  and registers the connection listeners:
  - `document` `pointerdown` (signal-scoped)
  - `window` `resize` (signal-scoped, passive)
  - `window` `scroll` (signal-scoped, passive, capture)
  - `inputContent` `scroll` (explicit, passive — historical registration contract)
- `detach()` aborts the signal and removes the explicit input-content scroll listener, then clears
  the controller (idempotent; no-op with no prior attach).
- It receives only narrow callbacks (`onDocumentPointerDown`, `onMeasure`) and a `targets()` thunk;
  it never receives the component instance and cannot reach state it does not own.

**Single connection-signal authority.** Reconnecting aborts the previous signal and installs a fresh
one. This reuses the component's existing async-provider guard layer rather than introducing a second
connection generation: the coordinator owns the abort controller, while request-acceptance still
uses the pre-existing `_asyncGeneration` mechanism. There is exactly one place that decides whether
a connection is live.

**No authority leakage.** The coordinator coordinates; it does not absorb the internal resources of
the previously extracted controllers (request orchestration, render scheduling, guarded
virtualization, popup presentation, style mirroring, option realizers). Those keep their own
lifecycle. See `evidence/01-stepA2-ownership.md`.

## 3. Files changed

| File | Change | sha256 |
|------|--------|--------|
| `packages/core/src/components/enhanced/connection-lifecycle.ts` | **new** (86 lines) | `60c5078827e47fea441a1ad64d89b1ee5b1d15f12b81f1e5616cf2492b5fce6d` |
| `packages/core/src/components/enhanced-select.ts` | **+16 / −19** (6357 → 6354 lines) | `9c8a5a9d11b903afef8b59969f9cd381354b5e536bed5ced4ed1645749e47add` |
| `packages/core/tests/w1-r9a-connection-lifecycle.spec.ts` | **new** (16 tests) | `e351ae3f80af7ceab2157cd81b23b7f83e79b006c2388e4c1397e42567e71639` |
| `tests/performance/w1-r9a-lifecycle-bench.spec.ts` + `tests/performance/w1-r9a-perf.config.ts` | **new** perf harness | — |
| `docs/architecture/recovery/w1-r9a/evidence/*` | **new** evidence | — |

`enhanced-select.ts` edits:
- Added import + `_connectionLifecycle` field wiring (targets + two callbacks).
- `connectedCallback`: replaced abort/new-controller + four `addEventListener` calls with
  `this._connectionLifecycle.attach()`.
- `disconnectedCallback`: replaced explicit remove + abort + clear with
  `this._connectionLifecycle.detach()`.
- The `_connectionController` field is removed entirely.

## 4. Qualification

- **12/12** directive scenarios pass, plus 4 ownership/idempotency invariants → **16 tests**, all
  green (`evidence/02-stepA5-tests.md`).
- **Mutation testing** (bounded `timeout --signal=KILL 30`): 4 detected, 0 invalid, 0 timed out,
  2 equivalent (M5/M6, documented with technical equivalence justification), all restore_ok. Module
  sha restored to `60c5078…`.
- **Performance** parity vs parent UMD bundle (`evidence/03-stepA6-performance.md`).
- **Full gates** unchanged except the intended +16 tests (`evidence/04-stepA7-regression.md`):
  core unit 93/1343/1 · data-loading 48 · SSR 10 · contracts 73/6 · root tsc 31 · core tsc 53 ·
  lint 0err/6warn · build clean.

## 5. Non-goals / boundaries honoured

- Did not implement `adoptedCallback` (still absent, as before).
- Did not touch `observedAttributes` / attribute lifecycle (that is W1-R9C).
- Did not touch instance-scoped event subscriptions / observers / timers (that is W1-R9B).
- Did not fix any pre-existing tsc diagnostics or behavioural quirks.

## 6. Follow-on

W1-R9B (event & resource ownership) and W1-R9C (configuration & attribute lifecycle) proceed
automatically per directive. R10 is NOT authorized.
