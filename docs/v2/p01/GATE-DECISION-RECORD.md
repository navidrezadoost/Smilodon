# SMILODON-V2 / V2-P01 — Gate Decision Record (pre-acceptance)

**Phase:** P01 — Architecture contract ratification and technical spikes
**Date:** 2026-12-06 · **Baseline:** Core 1.24.1 @ `9c43739`
**Companion to:** `PHASE-REPORT.md` §7 (Unresolved decisions)
**Purpose:** Consolidate every open P01 decision into a single disposition table so the
Technical Lead can accept the gate in one pass. **This record does not grant acceptance** —
it records the *proposed* disposition and waits for sign-off.

> **Status:** AWAITING SIGN-OFF. No production code is authorized by this document.
> Sign the `Disposition` column (or annotate) and return the completed record to unlock P02.

---

## A. How to use this record

Each row has: **ID**, the question, the **ADR recommendation** (verbatim intent), the
**proposed disposition**, and the **P02 impact** if accepted. The Technical Lead either:
- leaves the proposed disposition (accept), or
- writes an override in the `Disposition` column.

Nothing here is binding until signed. Decisions marked **DEFERRED** are explicitly carried past
the gate and are non-blocking for P02 authoring, but must be closed at the phase noted.

---

## B. Decision register

| ID | Question | ADR recommendation | Proposed disposition | If accepted → P02 impact |
|---|---|---|---|---|
| **D1 / ADR-001-Q1** | Optional *type-only* peer on `@smilodon/core` vs Data Hub duplicating the minimal identity/revision types? | Duplicate the minimal type surface into Data Hub (trivially clean dependency story). | **ACCEPT duplication.** Data Hub owns its own identity/revision `*.d.ts`; no `@smilodon/*` peer at all. Validate `npm pack` emits zero `@smilodon` imports. | Data Hub `package.json` has `dependencies:{}` and no `peerDependencies`; small duplication of ~3 types. |
| **D2 / ADR-001-Q2** | Core-side provider types in Core `./data-provider` subpath vs a separate `@smilodon/core-contracts` package? | Keep in Core `./data-provider` (types-only); spike that the subpath emits no JS. | **ACCEPT keep-in-Core.** Add a types-only `./data-provider` export in a P02-spike branch; verify emitted `.js` is empty/`export {}` and no runtime edge. | Additive Core export only (no runtime change); consumer adapters use it optionally. |
| **D3 / ADR-002-Q1** | `getRowWindow(offset, limit)` vs `(startRow, endRow)`? | `(offset, limit)` matches Virtualizer `buffer+viewport` math; validated in spike. | **ACCEPT `(offset, limit)`.** | Sparse source reads by offset; maps directly onto Virtualizer window math. |
| **D4 / ADR-002-Q2** | `measureRows` as method on the source vs separate feedback channel (worker postMessage)? | Method on the source; transport impl may forward. | **ACCEPT method.** Worker forwarding is an implementation detail of the transport-backed source. | ADR-010 hooks into `measureRows(revision, rows)`. |
| **D5 / ADR-003-Q1** | Selection-snapshot representation: full copy vs versioned immutable ref (copy-on-write)? | Versioned ref + copy-on-write; measured in spike. | **ACCEPT versioned ref + COW.** | Snapshot is O(1) to hold, O(#selected) to materialize lazily. |
| **D6 / ADR-003-Q2** | Grouped selected-first: does a group header move, or only *within-group* partition (group order preserved)? | Legacy: group order preserved, within-group partition only (`projectSelectedOptionGroups`). | **ACCEPT legacy semantics** (confirmed by oracle equivalence, re-verify in P02 against oracle). | L2 grouped partition matches shipped Core behavior exactly. |
| **D7 / ADR-010-Q1** | Repair Core `FenwickTree.resize()` in a later Core phase (remove `it.fails`) vs keep `@internal`-documented as unsupported? | Repair in a dedicated Core phase *after* the P01 gate; until then Data Hub uses its own index. | **ACCEPT — DEFERRED to a separate Core authorization.** Keep `it.fails` for now; Data Hub's own index never exposes `resize()`. | No Core change in P02; note a follow-up Core ticket. |
| **D8 / ADR-010-Q2** | Sparse-delta rebuild threshold (when to rebuild vs apply delta)? | Settle empirically in P04 with real measurement distributions; not fixed here. | **DEFER to P04.** Leave as a tunable constant with a documented default. | P02 ships a conservative default; P04 tunes. |
| **D9 / ADR-005-Q1** | Kaf canonical form — Arabic `ك` vs Persian `ک`? | Spike picks Arabic `ك`; confirm with Persian-language stakeholders. | **PROVISIONAL Arabic `ك`**, flagged for stakeholder confirmation before P05 search GA. | Normalizer fixes kaf→`ك`; both variants match in spike. |
| **D10 / ADR-005-Q2** | Fuzzy enabled by default when the engine supports it, or opt-in? | Opt-in — fuzzy alters ranking/semantics. | **ACCEPT opt-in.** | Default off; exposed as a capability-gated option. |
| **D11 / ADR-006-Q1** | Delta wire format (JSON-patch vs custom CRDT-lite)? | Settle in P02 with the real backend; spike defines protocol states only. | **DEFER to P02** (requires real backend). | P02 defines the wire format against the transport contract. |
| **D12 / ADR-006-Q2** | Write-queue durability across reloads? | Out of scope for P01; note for P08 sync phase. | **DEFER to P08.** | P02 queue is in-memory only; durability tracked for P08. |

---

## C. Disposition summary

- **Accepted at this gate:** D1, D2, D3, D4, D5, D6, D10 → these become the P02 contract baseline.
- **Provisional (confirm by P05):** D9 (kaf canonical form) → stakeholder confirmation.
- **Deferred (non-blocking for P02 authoring):** D7 (Core resize repair), D8 (rebuild threshold, P04),
  D11 (delta wire format, P02), D12 (write-queue durability, P08).

No open decision blocks **starting** P02 (Data Hub production implementation). D11/D8 are resolved
*within* P02; D7/D12 are outside P02 scope.

---

## D. Remaining pre-P02 entry conditions (from P00, still open)

These are carried from P00 and are **not** P01 §7 items, but must be dispositioned before a v2
**release** (not necessarily before P02 authoring):

- **P00-FLAKE-01 / 02 / 03** — E2E concurrency-dependent flakes (chromium/firefox `react-adapter:837`,
  firefox `group-loading:159`). Classified reproducible-concurrency-dependent. **Disposition
  requested at gate:** accept as known/tracked through P01, fix or quarantine before release.
- **WebKit E2E `NOT_RUN`** — host missing `libicu.so.74`, `libxml2.so.2`, etc. Restore a WebKit-capable
  runner before release gate.
- **Chrome-156 CDP `NOT_RUN`** — only Chromium 147/Firefox 148 locally available.

---

## E. Sign-off

| Field | Value |
|---|---|
| Gate decision | `ARCHITECTURE_CONTRACT_ACCEPTED` / `ARCHITECTURE_CONTRACT_ACCEPTED_WITH_CHANGES` / `REJECTED` |
| Overrides | (list any D-number whose disposition changed) |
| P00-FLAKE disposition | (accept-as-tracked / fix-before-release / other) |
| Technical Lead sign-off | ______________________  Date: __________ |
| Authorized to proceed to P02 | YES / NO |

> On a `YES`, P02 (Data Hub production implementation) becomes authorized: real IndexedDB + module
> worker, search-engine build benchmarks, delta wire format (D11), and rebuild-threshold tuning (D8).
