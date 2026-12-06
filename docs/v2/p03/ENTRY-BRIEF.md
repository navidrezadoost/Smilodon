# SMILODON-V2 / V2-P03 — Entry Brief (Bindings)

**Phase:** P03 — framework bindings connecting the shipped adapters to `@smilodon/data-hub`
**Date:** 2026-12-06 · **Authorized by:** `V2-GATE-003` (`PERSISTENCE_ACCEPTANCE`, P02)
**Baseline:** Core 1.24.1 @ `9c43739` (worktree `/tmp/smilodon-p00`, branch `v2/p00-baseline`)

> This brief pins P03 scope before implementation because the repository contains no formal P03
> authoring directive. It follows the planning guidance in
> `docs/v2/baseline/PACKAGE-MATRIX.md` ("Package → Data Hub relevance").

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

## 3. Initial scope (this phase)

| Package | Status | Notes |
|---|---|---|
| `@smilodon/data-hub-vanilla` | **IN SCOPE (reference binding)** | Simplest consumer (custom-element wrapper); establishes the pattern |
| `@smilodon/data-hub-react` | **IN SCOPE** | React adapter is the largest consumer; uses acknowledged data-loading callbacks |
| `@smilodon/data-hub-vue` / `-solid` / `-svelte` | follow-on | Same pattern once reference + react are proven |
| `@smilodon/data-hub-angular` | follow-on | Separate build (fesm) |
| `@smilodon/data-hub-react-native` | **EXCLUDED** | Deferred per ADR-012 / OD-12 |
| `@smilodon/data-hub-minisearch` / `-flexsearch` | **OUT OF SCOPE** | Engine SPIs are a later phase |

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

## 6. Sandbox decision pending

The binding packages depend on peer framework packages (react, vue, …). Because P03 sits behind a
phase gate and the exact package set (vanilla+react first vs all) affects effort, the first step is
to confirm scope and build the reference (`vanilla`) + `react` binding, then propose the gate.

> **Stop-the-line:** none. No production/legacy change planned; bindings are additive and opt-in.
