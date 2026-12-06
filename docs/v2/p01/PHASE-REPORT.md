# SMILODON-V2 / V2-P01 — Phase Report (Architecture & Feasibility)

**Phase:** P01 — Architecture contract ratification and technical spikes
**Date:** 2026-12-06 · **Baseline:** Core 1.24.1 @ `9c43739` · **P00 commit:** `393f19f`
**Disposition requested:** **`ARCHITECTURE_CONTRACT_ACCEPTED`** (with listed open decisions)
**Production authorization:** **NOT REQUESTED** — nothing was implemented in production code.

> This report follows the 8-section structure mandated by directive V2-GATE-001. All work lives
> on branch `v2/p00-baseline` in `/tmp/smilodon-p00` under untracked `docs/v2/p01/`; the P00
> baseline is the local commit `393f19f`. No push, merge, version bump, dependency commitment,
> or publish occurred.

---

## 1. ADR decisions & rejected alternatives

| ADR | Decision | Key rejected alternative |
|---|---|---|
| **ADR-001** (WS1) Package boundaries | Data Hub is a **framework-free, `dependencies:{}`** package; graph is `adapter→core` only; Core never imports Data Hub; Core↔Data Hub only via a **types-only** provider interface; engines are optional peers; no cycles. | Data Hub inside Core; adapters depending on Data Hub; Data Hub importing Core runtime helpers. |
| **ADR-002** (WS2) Sparse `ViewportDataSource` | Revision-pinned, offset/limit, `totalOptions`≠`totalRows`, row identity keyed (not DOM), async, O(limit) reads, group-header offsets, pagination preserved. | Return full arrays & slice in Core (re-introduces O(n)); sync API. |
| **ADR-003** (WS3) Projection & ordering | Four layers **L0→L1(query, shared)→L2(presentation, per-binding)→L3(window)**; selected-first is an **exact stable partition**; open-time snapshot; reverse lookup; revision invalidation; per-layer cache budgets. | One global mutated projection; recompute per window; live-set ordering. |
| **ADR-010** (WS4) Geometry | **Reuse Fenwick** (variable height) **+ fixed-height fast path**, delta-from-estimate sparsity, size change = rebuild (never the defective `resize`), key-based deep-scroll re-anchor. | Segmented as primary (degrades at 1M); fixed-only; patch Core `resize` now. |
| **ADR-005** (WS5) Storage/search/normalization | Versioned IDB schema with **atomic publication**; PK resolution independent of index; engine **capability contract with no silent fallback**; deterministic **fa/ar/en** normalization (no ICU); single-flight. | PK via index; mutable revisions; silent fallback; Intl.Collator; `eval`. |
| **ADR-006/007** (WS6) Transport/sync/security | Host-authenticated transport (Data Hub never sees tokens); module worker (no eval); bounded queues/backpressure; snapshot/ETag-TTL/versioned-delta protocols; scope-aware cache; coalesced session validation; explicit strict-online vs bounded-offline; app owns rendering/auth. | Data Hub holds tokens; Data Hub renders HTML; unbounded queues; silent stale. |

## 2. Contract signatures & compatibility findings

- **`ViewportDataSource`** (ADR-002, types-only in proposed Core `./data-provider` subpath):
  `snapshot()`, `getRowWindow(revision,offset,limit)`, `locateOption`, `optionIndexToRowIndex`,
  optional `measureRows`. Compiles `tsc --strict` (exit 0).
- **`SearchEngine` / `EngineCapabilities` / `StorageBackend`** (ADR-005): typed; no runtime dep.
- **Compatibility with frozen P00 contracts:** the v2 selected-first partition is proven
  **byte-for-byte equal** to Core 1.24.1's shipped `projectSelectedOptionKeys` /
  `projectSelectedOptionGroups` on 50 randomized trials (flat + grouped). Core's runtime
  contract is therefore provably preserved by the sparse redesign. No public Core API is
  changed; the only proposed Core change is an **additive, types-only** subpath (not applied).

## 3. Benchmark methodology & measured results

**Method:** Node 24.13.1 ESM microbenchmark (`ws4-geometry/benchmark.mjs`), 10k/100k/1M items,
20k read/update iterations, random offsets; run **twice** (stable). Host: AMD Ryzen 9 7845HX.

| n=1M | build ms | offset µs | indexAtOffset µs | set µs |
|---|---|---|---|---|
| fenwick | 3.94 / 3.75 | **0.0166 / 0.0165** | **0.147 / 0.141** | 0.021 / 0.019 |
| segmented | 3.57 / 3.52 | 0.56 / 0.56 | 0.46 / 0.46 | **0.006 / 0.009** |
| fixed | 0.00 | 0.005 | 0.005 | 0.005 |

Raw: `docs/v2/p01/benchmarks/ws4-geometry-results{,-run2}.json`. Conclusion: Fenwick read path is
flat in n (best for scroll-dominant v2); fixed is a valid fast path for uniform heights;
segmented read cost 3–34× worse at 1M. **Search-index build benchmarks** are deferred to P02
(require the real engine dependency, which P01 must not commit to).

## 4. Test commands / results / artifacts

**Aggregate spike run:** `npx vitest run docs/v2/p01/spikes` → **7 files, 92 passed, 0 failed.**

| Workstream | File(s) | Tests | Evidence highlights |
|---|---|---|---|
| WS1 boundaries | `spikes/ws1-boundaries/` | **9** | DAG acyclic; core 0 runtime deps; adapters→core only; cycle-detection logic validated |
| WS2 viewport | `spikes/ws2-viewport/` | **23** | random access 0/50k/99,990/99,999; instrumented no-preceding-materialization; revision pinning; DOM-recycle identity; header interleave; F1–F6 |
| WS3 projection | `spikes/ws3-projection/` | **11** | **== real legacy oracle** (flat+grouped, 50 trials); 100k/1000 groups/two concurrent bindings; reverse lookup; snapshot-freeze |
| WS4 geometry | `spikes/ws4-geometry/` | **8** | all candidates == brute force; **P00 defect (130≠190) reproduced** + corrected (190) |
| WS5 storage/search | `spikes/ws5-storage/` | **32** | fa/ar/en normalization vectors (19); no-silent-fallback; atomic publish; PK independent; single-flight |
| WS6 transport | `spikes/ws6-transport/` | **9** | bounded queue backpressure; coalesced validation (3→1); offline policy |

- **Strict compilation:** `tsc --strict` exit 0 for every candidate interface module (WS2–WS6).
- **P00 committed Fenwick spec:** still green (4 pass / 1 expected-fail).
- **Artifacts:** all ADRs in `docs/v2/p01/adr/`; all spikes in `docs/v2/p01/spikes/`; benchmark JSON
  in `docs/v2/p01/benchmarks/`.

## 5. Security / persistence / sync risks

Full threat model in ADR-006 §1 (T1–T10): credential exfiltration (mitigated: host-auth transport),
XSS (data-only, app renders), CSP/eval (module worker), cross-scope leak (scope-aware cache),
replay (coalesced validation+TTL), DoS (bounded queues), tampered sync (validated apply + ETag),
silent stale (explicit offline policy), main-thread stall (worker fetch), auth bypass (app owns
gating). Persistence: atomic publication + schema-downgrade rejection + PK independence proven in
spike. **Residual risk:** wire-format and real-backend integration untested (P02); delta format
(T7/Q1) undecided.

## 6. Deviations from the directive/spec

- **Search-index build benchmarks** (named in WS5 DoD) are limited to the **normalization + SPI**
  level rather than measured engine (MiniSearch/FlexSearch) throughput, because P01 must **not
  commit a third-party engine dependency**. Protocol to measure is defined; execution deferred to
  P02.
- **Real IndexedDB / real Web Worker** not exercised (need browser env; jsdom here). Contract +
  in-memory semantics fully tested; browser E2E for these is a P02+ item (also constrained by the
  P00 WebKit `NOT_RUN` host limitation).
- No other deviations; all six workstreams delivered their DoD at the design+executable-prototype
  level required, without touching production.

## 7. Proposed final interfaces & unresolved decisions

**Proposed (pending gate):**
- `ViewportDataSource` (ADR-002) — types-only, Core `./data-provider`.
- `SearchEngine`/`EngineCapabilities`/`StorageBackend` (ADR-005) — Data Hub-owned.
- `HostTransport` (ADR-006) — app-injected.

**Unresolved (require gate/owner decision):**
- **Q(ADR-001-1):** optional *type-only* `@smilodon/core` peer vs duplicating types in Data Hub.
- **Q(ADR-002-1/2):** `(offset,limit)` vs `(startRow,endRow)`; `measureRows` as method vs channel.
- **Q(ADR-003-2):** flat-vs-grouped selected-first interaction (confirm legacy per-group only).
- **Q(ADR-010-1):** whether/when to repair Core `FenwickTree.resize()` (currently `it.fails`).
- **Q(ADR-005-1/2):** kaf canonical form; fuzzy opt-in.
- **Q(ADR-006-1/2):** delta wire format; write-queue durability.

## 8. Required gate decision

**Requested:** `V2-P01 — ARCHITECTURE_CONTRACT_ACCEPTED`.

**Acceptance basis (per directive):** strict-TS compilation of candidate contracts ✓; executable
mock implementations ✓; unit+property tests incl. **oracle-equivalence** for revision/identity
invariants ✓; deterministic random-access & grouping experiments at 100k/1000 groups ✓; geometry
benchmarks (memory/time) ✓ (search-engine build benchmark deferred with rationale) ✓; storage/worker
feasibility **contract demo** ✓ (real env deferred); security/sync failure-mode definitions ✓;
compatibility with frozen P00 contracts ✓ (oracle); rejected alternatives documented ✓.

**Open items carried forward** are enumerated in §7; none blocks proceeding to P02 (Data Hub
implementation) at the contract level, but the §7 decisions should be resolved or explicitly
deferred at this gate.

> **Gate consolidation:** every §7 open item (plus ADR-003-Q1 and ADR-010-Q2) is compiled with its
> ADR recommendation and a proposed disposition in **`GATE-DECISION-RECORD.md`** (same directory),
> with a sign-off block. That record is the artifact to accept to unlock P02; this report alone does
> not authorize production.

### Stop-the-line status
None triggered. No production change, no legacy regression, no security incident.

### Disclose
- P00 baseline committed locally as `393f19f` (not pushed).
- All P01 work is untracked `docs/v2/p01/` in `/tmp/smilodon-p00` on `v2/p00-baseline`.
- Primary worktree `fix/single-select-arrow-reopen` @ `9c43739` is **unchanged/clean**.
