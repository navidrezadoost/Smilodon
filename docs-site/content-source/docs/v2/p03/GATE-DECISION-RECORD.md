# SMILODON-V2 / V2-P03-S2 — Gate Decision Record

**Phase:** P03 — reference binding + search runtime (reference integration qualification)
**Date:** 2026-12-06 · **Baseline:** Core 1.24.1 @ `9c43739`
**Branch:** `v2/p00-baseline` (worktree `/tmp/smilodon-p00`)
**Companion to:** `P03-S2-REPORT.md`, `ENTRY-BRIEF.md`, `REFERENCE-BINDING-EVIDENCE.md`, `SEARCH-RUNTIME.md`
**Purpose:** Record the gate disposition for P03-S2 and record what remains open in P03.

> **Status:** **RATIFIED — `REFERENCE_INTEGRATION_ACCEPTED`** (review `V2-GATE-005`).
> The reference binding and the P03 Search Runtime are qualified. P03 remains open only for the
> deferred items named in §C (react binding, third-party engines). Nothing merged/published/bumped.

---

## A. How to use this record

Each P03-S2 step (1–6) and each P03 Definition-of-Done item is dispositioned below against its
evidence (`P03-S2-REPORT.md` §1–§9). The Technical Lead either accepts the evidence as satisfying the
obligation or records a remediation before proceeding.

## B. P03-S2 step register

| # | Commit | Obligation | Disposition | Evidence (P03-S2-REPORT §) |
|---|--------|------------|-------------|----------------------------|
| 1 | `3e90127` | Deterministic dependency-aware workspace builds | **ACCEPT** | §3 — Kahn topo sort; clean `npm ci`+`npm run build` exit 0; packed-consumer ESM+CJS import |
| 2 | `a983b86` | `readPage` semantics audited (scope/pagination/prefix) | **ACCEPT** | §5 — key-prefix (not label), gap-free, scope/rev isolation, bounded reads |
| 3 | `c92e993` | Integration protocol identified; accumulation fixed | **ACCEPT** | §2 — legacy `setItems` replacement-only; accumulated re-send + 2 regressions |
| 4 | `0182e69` | Real-browser Vanilla integration | **ACCEPT** | §4 — 10/10 over real IDB+DOM, 0 console errors |
| 5 | `08d6e38` | Lifecycle / resource ownership | **ACCEPT** | §6 — detach removes subscriptions, generation-invalidation, no teardown |
| 6 | `2207ce8` | P03 Search Runtime (SPI, engines, registry, worker) | **ACCEPT** | §7 — SPI, `indexeddb-range`, `worker-scan`, `IndexRegistry`, conformance 30 |

## C. Disposition summary (ratified)

- **Accepted:** P03-S2 steps 1–6, all evidenced; P03 DoD items in `P03-S2-REPORT.md` §9 satisfied.
- **Core untouched:** no runtime change; Core `./data-provider` remains types-only (D2). Every read
  passes through the gated `ScopedHub`; binding imports no Core internals.
- **Scope qualified this gate:** reference (`vanilla`) binding (legacy protocol, replacement-safe
  accumulation, generation-invalidated lifecycle) + Search Runtime (SPI, `indexeddb-range`,
  explicit `worker-scan` inline/worker, lazy `IndexRegistry`, Shared Conformance Suite).
- **Carried forward (non-blocking, still open in P03):** Vue / Solid / Svelte / Angular follow-on
  bindings; third-party MiniSearch/FlexSearch adapters (SPI + conformance ready);
  acknowledged-protocol binding variant (note 1).
  - _Update (P03-S3):_ `@smilodon/data-hub-react` was delivered after this gate and now qualifies
    under **`V2-GATE-006`** (see `P03-S3-REPORT.md`).
- **Tracked risks (see P03-S2-REPORT §10):** `worker-scan` in-memory O(N) build; label-vs-key
  semantics now declared via `searchField` capability; acknowledged protocol not used by binding.

## D. Entry conditions for the next work

- Reference binding + search runtime are stable enough for additional framework bindings to
  reuse the pattern (`REFERENCE-BINDING-EVIDENCE.md`, `SEARCH-RUNTIME.md`).
- Additional bindings consume Data Hub only via the gated `ScopedHub`; Core stays Data-Hub-free
  (INV-01/11) and no adapter runtime-imports Data Hub.

## E. Sign-off

| Field | Value |
|---|---|
| Review | `V2-GATE-005` |
| Gate decision | **`REFERENCE_INTEGRATION_ACCEPTED`** |
| P03-S2 disposition | **ACCEPTED** |
| Scope status | Reference binding + Search Runtime **QUALIFIED**; react + third-party engines **DEFERRED** |
| Technical Lead sign-off | `V2-GATE-005` · 2026-12-06 |
| Next | Proceed to remaining P03 scope (react binding / engines) per program sequencer, or to `V2-P04` as directed |

## F. V2-GATE-006 — implementation checkpoint (React binding)

| Field | Value |
|---|---|
| Review | `V2-GATE-006` |
| Type | **Implementation checkpoint — NOT a completed P03 phase gate** |
| Disposition | **`REACT_BINDING_IMPLEMENTATION_ACCEPTED — BROWSER_QUALIFICATION_PENDING`** |
| `@smilodon/data-hub-react` level | **`IMPLEMENTED`** (unit-tested; browser qualification pending) |
| Gating evidence | P03-S4 RB-01..RB-10 real-browser suite (`docs/v2/p03/evidence/react-browser/`) |
| Scope status | React `IMPLEMENTED`; browser INTEGRATION_QUALIFIED pending P03-S4; third-party engines deferred |
| P04 | **Not yet authorized** — do not start until P03 exit criteria + deferrals reviewed |
| Merge / publish / version bump | Not authorized |
| Technical Lead sign-off | `V2-GATE-006` · 2026-12-06 |

## G. V2-GATE-006 — ratification (browser qualification accepted)

§F recorded the implementation checkpoint. §G records the Technical Lead ratification after
the P03-S4 browser qualification evidence (`P03-S4-REPORT.md`,
`docs/v2/p03/evidence/react-browser/`).

| Field | Value |
|---|---|
| Review | `V2-GATE-006` |
| Type | **Ratification of the §F implementation checkpoint** |
| Disposition | **`REACT_BINDING_INTEGRATION_ACCEPTED`** |
| `@smilodon/data-hub-react` level | **`INTEGRATION_QUALIFIED`** — Chromium 147.0.7727.15 |
| Browser scope | Chromium qualified; **WebKit / Firefox unverified → not `RELEASE_QUALIFIED`** |
| Browser evidence | RB-01..RB-10 = 10/10, 0 console errors; RB-10 SSR probe; `result.txt` |
| Unit evidence | data-hub-react 16/16 (incl. 6-point legacy-contract regressions) |
| Regression matrix | data-hub 130 · vanilla 23 · react adapter 62 · data-hub-react 16 · RB 10/10 · typecheck+build clean |
| Legacy-callback fix | `onSearch`/`onLoadMore` identities stabilized via `onPageRef`/`onErrorRef` (§3 of P03-S4-REPORT) |
| Reproducibility | clean build + `npm pack` ESM/CJS isolated consumer + SSR-safe import verified |
| Remaining deferrals | third-party engines (SPI ready); Vue/Solid/Svelte/Angular; acknowledged/viewport variant |
| Merge / publish / version bump | Not authorized |
| Technical Lead sign-off | `V2-GATE-006` ratified · 2026-12-06 |
| Next | Remaining P03 is deferred/out-of-scope. `V2-P04` not authorized by this ratification. |

## H. P03 implementation gate — closure (`V2-GATE-007`, per `P04_S1_GO`)

§H records the Technical Lead's **closure of the P03 implementation gate** issued with the
P04-S1 directive (`V2-GATE-007`, authorization `P04_S1_GO`). It does **not** revise §A–§G;
those ratified decisions and their evidence history are preserved unchanged.

| Item | Disposition at P03 closure |
|---|---|
| `@smilodon/data-hub-vanilla` | **INTEGRATION_QUALIFIED** within its recorded browser matrix (V2-GATE-005) |
| `@smilodon/data-hub-react` | **INTEGRATION_QUALIFIED** on Chromium 147.0.7727.15 (V2-GATE-006; S4 evidence) |
| React on **Firefox / WebKit** | **NOT yet qualified** (unverified) |
| Existing **legacy** callback protocol | **Supported** within the tested scope (legacy `onSearch`/`onLoadMore`, replacement `setItems`) |
| **MiniSearch / FlexSearch** adapters | **OUTSTANDING** v2 delivery obligations (SPI + conformance ready; not delivered) |
| Additional framework adapters (Vue/Solid/Svelte/Angular) | **DEFERRED to P08** |
| **Acknowledged** binding variant | **Separate** deliverable; **not implied** by the legacy integration |

> **The complete v2 search feature set is NOT finished.** What is qualified is: the reference
> and React bindings on the **legacy** protocol, and the Search Runtime SPI + built-in engines.
> Third-party engines, cross-browser React qualification, the acknowledged binding, and the
> deferred framework adapters remain open v2 obligations and must not be reported as complete.

| Field | Value |
|---|---|
| Review | `V2-GATE-007` |
| Type | P03 implementation-gate closure (issued with `P04_S1_GO`) |
| Prior history | §A–§G preserved; no retroactive edits |
| v2 search feature set | **NOT complete** (see outstanding obligations above) |
| Merge / publish / version bump | Not authorized |

## I. P04-S1 ratification (`V2-GATE-008`)

§I records the Technical Lead's ratification of the P04-S1 deliverable
`feat(p04): P04-S1 additive sparse viewport foundation` (commit `5702198`), evidenced by
`P04-S1-REPORT.md` and `docs/v2/p04/evidence/sparse-browser/`. It does **not** revise §A–§H;
those ratified/recorded decisions and their evidence history are preserved unchanged.

| Field | Value |
|---|---|
| Review | `V2-GATE-008` |
| Type | **Ratification of the P04-S1 implementation + browser qualification** |
| Disposition | **`SPARSE_VIEWPORT_FOUNDATION_INTEGRATION_ACCEPTED`** |
| `@smilodon/core/sparse` level | **`INTEGRATION_QUALIFIED`** — Chromium 147.0.7727.15 |
| Browser scope | Chromium qualified; **Firefox / WebKit unverified → not `RELEASE_QUALIFIED`** |
| Browser evidence | SB-01..SB-06 = 6/6, 0 console errors; `docs/v2/p04/evidence/sparse-browser/result.txt` |
| Unit evidence | p04-sparse-contract 17 + p04-sparse-viewport 29 = **46/46** |
| Regression matrix | Core 1595 pass / 1 expected-fail (`FenwickTree.resize`, ADR-010 untouched) / 1 skip · data-loading 48/48 · SSR 10/10 · typecheck clean |
| Main bundle | **Unchanged** — `dist/index.js` `0b38d40c…`, `dist/index.cjs` `783c5351…` byte-identical |
| Default activation | **None** — opt-in `@smilodon/core/sparse` only; no `src/**` outside `src/sparse/` imports it |
| Dependencies | Sparse bundle runtime-imports nothing external (no `@smilodon/data-hub`, no `EnhancedSelect`, no IndexedDB) |
| Step-8 finding | `FenwickTree.lowerBound` returns the preceding row at exact boundaries → `FenwickGeometry.rowAtOffset` mirrors `Virtualizer.indexAtOffset` correction |
| Remaining deferrals (P04-S2 candidates) | Real `@smilodon/data-hub` `NavigationIndex`; `measure()` semantics + render-boundary measurement; Firefox/WebKit qualification; `lowerBound` contract note |
| Merge / publish / version bump | **Not authorized** |
| Technical Lead sign-off | `V2-GATE-008` ratified · 2026-12-06 |
| Next | P04-S2 is **not** authorized by this ratification; pursue only the deferrals above when directed |

> **Scope of acceptance.** P04-S1 ratifies the **additive, opt-in** sparse viewport *foundation*
> (contract, controller, navigation, geometry, deterministic mock) as INTEGRATION_QUALIFIED on
> Chromium. It does **not** qualify a real provider, cross-engine behaviour, or the deferred
> P04-S2 items, and it does **not** alter the legacy `@smilodon/core` contract or default path.
