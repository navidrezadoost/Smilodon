# SMILODON-V2 / V2-P02 — Gate Decision Record

**Phase:** P02 — `@smilodon/data-hub` persistence, transport, access gating, normalization
**Date:** 2026-12-06 · **Baseline:** Core 1.24.1 @ `9c43739`
**Companion to:** `PHASE-REPORT.md`
**Purpose:** Record the gate disposition for P02 and unlock P03.

> **Status:** **RATIFIED — `PERSISTENCE_ACCEPTANCE`** (see §C sign-off, review `V2-GATE-003`).
> P03 consumer/binding implementation is **authorized**.

---

## A. How to use this record

Each mandatory P02 correction (D1, D2, D9, D11, D12) and each work package (W01–W08) is
dispositioned below against its evidence. The Technical Lead either accepts the evidence as
satisfying the obligation or records a remediation before P03.

## B. Decision register

| ID | Obligation | Disposition | Evidence |
|---|---|---|---|
| **D1** | Zero `@smilodon/*` runtime dependency | **ACCEPT** | `dependencies:{}` / `peerDependencies:{}`; `grep @smilodon dist/*` = 0 |
| **D2** | Additive types-only Core `./data-provider`, empty emitted JS | **ACCEPT** | comment-only `export {}`; `.d.ts` emitted; absent from `dist/index.js`; Core 1549 pass |
| **D9** | fa kaf canonical `ک` U+06A9; both forms; versioned; configurable; golden | **ACCEPT** | `normalize.spec.ts` (13) incl. golden equality + policy override |
| **D11** | Persisted manifest (all fields), no destructive migration | **ACCEPT** | `types.ts` `DatasetManifest`; downgrade-protection test |
| **D12** | Ack-after-commit, staged-vs-published, recovery, atomic swap, obsolete-gen prevention, safe abort | **ACCEPT** | `schema.spec` (`oncomplete`); `installer.spec` + `recover()`; generation CAS; Chromium smoke |
| W01–W08 | Package foundation → qualification | **ACCEPT** | `PHASE-REPORT.md` §1, §4, §8 |

## C. Disposition summary (ratified)

- **Accepted:** D1, D2, D9, D11, D12 and W01–W08, all evidenced.
- **Carried forward (non-blocking):** D11 Delta wire envelope → P05; D7 Core `resize()` repair →
  separate Core authorization; D8 rebuild threshold → P04; sync op-log → P08.
- **Tracked release conditions (still open, not P02 blockers):** P00-FLAKE-01/02/03, WebKit
  `NOT_RUN`, Chrome-156 CDP `NOT_RUN`.

## D. Entry conditions for P03

- Data Hub public surface is stable enough for consumers (`PHASE-REPORT.md` §9).
- Bindings consume Data Hub only via the gated `ScopedHub` and the types-only
  `ViewportDataSource`; Core must **not** runtime-import Data Hub (INV-01/11).

## E. Sign-off

| Field | Value |
|---|---|
| Review | `V2-GATE-003` |
| Gate decision | **`PERSISTENCE_ACCEPTANCE`** |
| P02 disposition | **ACCEPTED** |
| P03 authorization | **`V2-P03_BINDINGS_IMPLEMENTATION_AUTHORIZED`** |
| Technical Lead sign-off | `V2-GATE-003` · 2026-12-06 |
| Next gate | `V2-P03 — BINDINGS_ACCEPTANCE` |
