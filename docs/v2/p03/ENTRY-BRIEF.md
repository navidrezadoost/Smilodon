# SMILODON-V2 / V2-P03 — Entry Brief (Bindings)

**Phase:** P03 — framework bindings connecting the shipped adapters to `@smilodon/data-hub`
**Date:** 2026-12-06 · **Authorized by:** `V2-GATE-003` (`PERSISTENCE_ACCEPTANCE`, P02)
**Baseline:** Core 1.24.1 @ `9c43739` (worktree `/tmp/smilodon-p00`, branch `v2/p00-baseline`)

> This brief pins P03 scope before implementation because the repository contains no formal P03
> authoring directive. It follows the planning guidance in
> `docs/v2/baseline/PACKAGE-MATRIX.md` ("Package → Data Hub relevance").

> **Status update — `V2-GATE-005` (`REFERENCE_INTEGRATION_ACCEPTED`, 2026-12-06):** the reference
> binding (`@smilodon/data-hub-vanilla`) and the P03 Search Runtime have been delivered and
> qualified (`P03-S2-REPORT.md` §1–§9 satisfy the §5 DoD below; see `GATE-DECISION-RECORD.md`).
> **Still open in P03:** `@smilodon/data-hub-react` and third-party search adapters (MiniSearch /
> FlexSearch) — the SPI + Shared Conformance Suite are ready. No merged/published/version-bumped.

---

## 1. Objective

Provide **optional binding packages** that let an application back a Smilodon Select instance
(rendered by an existing framework adapter) with Data Hub persistence, gated sparse reads, and
lazy search — **without** Core or any adapter runtime-importing Data Hub (INV-01/11). Bindings
import both the public adapter and Data Hub; Core stays Data-Hub-free.

## 2. Binding model

- Data Hub is injected by the **application**, never imported by Core/adapters.
- The binding translates Data Hub's gated `ScopedHub` operations into the adapter's existing
  data-loading contract (`onSearch` / `onLoadMore`, acknowledged protocol, page/cursor pagination)
  and, where the adapter supports it, the types-only `ViewportDataSource` window reads.
- Access is enforced by `ScopedHub`; the binding never bypasses the gate.
- **Legacy protocol caveat:** the delivered bindings drive the adapter's **legacy** `onSearch` /
  `onLoadMore` protocol with replacement-only `setItems` accumulation. This is an **intermediate
  compatibility layer**. It does **NOT** provide acknowledged request/completion semantics,
  random-access viewport projection, or full-text search. It performs a Data-Hub **key-prefix**
  read and re-sends the accumulated page list; Core may additionally apply its own local
  label-substring filter. Acknowledged-protocol and viewport bindings remain a separate deliverable.

## 3. Initial scope (this phase)

| Package | Status | Notes |
|---|---|---|
| `@smilodon/data-hub-vanilla` | **DELIVERED — QUALIFIED (V2-GATE-005)** | Reference binding; legacy `setItems` (replacement-safe), generation-invalidated lifecycle; real-browser 10/10 |
| `@smilodon/data-hub-react` | **DELIVERED — QUALIFIED (V2-P03-S3)** | `useDataHubSelect` hook + gated source; legacy callbacks, generation-invalidated; 14 unit tests |
| `@smilodon/data-hub-vue` / `-solid` / `-svelte` | follow-on — OPEN | Same pattern once reference + react are proven |
| `@smilodon/data-hub-angular` | follow-on — OPEN | Separate build (fesm) |
| `@smilodon/data-hub-react-native` | **EXCLUDED** | Deferred per ADR-012 / OD-12 |
| `@smilodon/data-hub-minisearch` / `-flexsearch` | **OUT OF SCOPE (SPI ready)** | Search Runtime SPI + conformance delivered; adapters deferred |

**Maturity vocabulary (used throughout P03):**
- **`IMPLEMENTED`** — code + unit tests exist and pass; not yet proven in a real browser against
  the real adapter. **Not** a qualification.
- **`INTEGRATION_QUALIFIED`** — proven in a real browser against the real adapter, real IndexedDB
  and persisted data, driven by real input (the RB-* scenario suite).
- **`RELEASE_QUALIFIED`** — integration-qualified **and** reproducible from a clean environment
  (clean install, deterministic build, packed ESM/CJS consumers) with the regression matrix green.

Engineers may propose a level; the Technical Lead ratifies. `IMPLEMENTED` is never to be reported
as qualification, and `INTEGRATION_QUALIFIED`/`RELEASE_QUALIFIED` are never pre-ratified in docs.

**Search runtime (delivered under V2-GATE-005):** `SearchEngineAdapter` SPI, `indexeddb-range`
(key-prefix), explicit `worker-scan` (label, inline/worker), lazy `IndexRegistry` (single-flight,
LRU, generation isolation), and the Shared Conformance Suite — see `SEARCH-RUNTIME.md`.

## 4. Package rules (all bindings)

- `private`, version `0.0.0-v2-alpha.0` (no publish/version bump).
- Dependencies allowed: the matching public adapter + `@smilodon/data-hub` (+ framework peer).
- **Must not** import `@smilodon/core` internals; only public adapter surface + Data Hub exports.
- Framework-free test core where possible; adapter-level smoke where feasible.

## 5. Definition of Done (per binding)

- Binding drives search + pagination through the gated `ScopedHub` using the adapter's public
  data-loading contract; locked/revoked/cross-scope denies before any work.
- Selected-record resolution uses Data Hub sparse resolution (O(selected)), not full enumeration.
- Unit tests: gate-before-fetch, search→chunked results, load-more pagination, error/offline policy.
- Typecheck + build + tests green; zero runtime `@smilodon/*` leak into Core.
- Evidence recorded in `docs/v2/p03/`.

> **DoD status (V2-GATE-005):** satisfied for the reference (`vanilla`) binding — `P03-S2-REPORT.md`
> §9 checklist all checked (data-hub 130/130, binding 23/23, real-browser 10/10, typecheck+build exit
> 0, Core untouched). Remaining bindings (react, vue/solid/svelte/angular) inherit this DoD unchanged.

## 6. Sandbox decision pending

The binding packages depend on peer framework packages (react, vue, …). Because P03 sits behind a
phase gate and the exact package set (vanilla+react first vs all) affects effort, the first step is
to confirm scope and build the reference (`vanilla`) + `react` binding, then propose the gate.

> **Stop-the-line:** none. No production/legacy change planned; bindings are additive and opt-in.
