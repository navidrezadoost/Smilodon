# W1-R3B — Selection Reconciliation & Projection Boundary Completion — Implementation Report

Status: IMPLEMENTED (local, uncommitted at authoring time).
Branch: `codex/w1-r3b-selection-reconciliation`.
Required parent: W1-R3A commit `86da22c1a420373a88bc408089fbb3df1e9450fc` (Core 1.23.3).
Architectural reference: Kyle Simpson (YDKJS) — one authority, derived projections,
single publisher per derived representation, no speculative refactors.

> SHA-independent report. The final commit hash is reported out-of-band (a committed file
> cannot contain its own hash).

---

## 1. Problem assessment (resolved)

W1-R3A extracted the compatibility projection boundary. W1-R3B completes residual
coordination between authoritative selection state, registry reconciliation, and projection
application, **without introducing new semantic authority**.

## 2. Scope-mismatch check (directive Step 2)

The directive's `reconcile`/`projectSelection` names resolve to the W1-R3A **synchronous,
pure projection helpers** in `selection-compatibility.ts` — NOT the acknowledged async snapshot
methods. The acknowledged methods (`_reconcileAcknowledgedSnapshot`, `_projectAcknowledgedSnapshot`,
`_applyAcknowledgedSnapshot`) belong to W1-R6 and were left untouched. **No scope mismatch.**
Full classification: `evidence/01-step2-classification.md`.

## 3. What changed

Single production change in `packages/core/src/components/enhanced-select.ts`
(+4 / −2 lines; 7707 → 7709):

In `_rebuildItemRegistry`, removed two redundant publishes of the selection projection after a
registry swap:
- the standalone `_syncLegacySelectionFromEngine()` call (whose result was overwritten), and
- the trailing `_assertSelectionProjection('items registered')` (duplicate of the assert inside
  `_syncEngineSelectionConfig`).

`_syncEngineSelectionConfig()` now publishes the selection projection **exactly once** and
asserts it **exactly once** for the post-registration snapshot.

### Why this is observably identical (equivalence argument, verified)
1. `_syncEngineSelectionConfig` skips projection only when `this._state` is unset; the only such
   call is in the constructor (before `_state` assignment). In **every** real
   `_rebuildItemRegistry` execution `_state` exists → it always re-projects + asserts.
2. `_syncEngineSelectionConfig` dispatches `SELECTION_CONFIG_CHANGED` but does **not** run
   effects → no events/callbacks occur between the removed call and the retained one.
3. No code between the removed outer projection and the config call reads
   `_state.selectedIndices`/`_state.selectedItems` (verified by grep of all readers).
4. The removed trailing assert is a strict duplicate of the config-path assert (same inputs).

Equivalence is also pinned empirically by the 11-test characterization spec (Step 7) and the
24-test W1-R3A spec, both green before and after.

## 4. Ownership (unchanged authority; one publisher)

| Responsibility | Owner |
|---|---|
| `selectedKeys`, `activeKey` | Existing selection engine (bridge + `select-machine`) — sole authority |
| Identity / record lookup | Existing `ItemRegistry` |
| Selected-record retention | `SelectedRecordCache` (W1-R3A) |
| Compatibility projection | `selection-compatibility` module (W1-R3A) |
| Registry reconciliation coordination | existing component (`_rebuildItemRegistry`) |
| DOM rendering | existing presentation layer |
| Public events/callbacks | existing component |

The engine stays authoritative: every derived value is recomputed from
`engine.state.selectedKeys`/`activeKey`; no projection dispatches semantic decisions.

## 5. Findings documented, not changed (justified)

- **F2 — `_registerShadowItems`**: dispatches `ITEMS_REGISTERED` (which can prune `selectedKeys`
  via policy) but only asserts, without re-projecting. A probe (mutating a visible selected
  record to disabled, then calling it) did NOT prune selection because the prune requires the
  key to be in the dispatched `disabledKeys` (derived via `_isOptionSelectionBlocked`), which is
  not reachable through the shadow-registration path in practice. => theoretical, not
  reproducible. Left unchanged per directive (no speculative behavior change). See
  `evidence/02-step3-baseline.md`.
- **Standalone `reconcile()` / `projectSelection()`**: no production consumers (component uses
  `reconcileAndProject`); referenced only by the W1-R3A equivalence tests. Kept (harmless;
  removing test-only API is scope risk). Documented in classification.

## 6. Changed-file manifest

Production:
- `packages/core/src/components/enhanced-select.ts` — +4/−2 (the single consolidation above).

Tests / tooling / docs (new):
- `packages/core/tests/w1-r3b-reconciliation-characterization.spec.ts` — 214 lines, 11 tests (S1–S11).
- `tests/performance/w1-r3b-reconciliation-bench.spec.ts` — 92 lines.
- `tests/performance/w1-r3b-perf.config.ts` — 9 lines.
- `docs/architecture/recovery/w1-r3b/**` — evidence (00–06) + this report.

Explicitly NOT changed: `coreBundle.ts` (restored to HEAD), framework adapters, public barrels,
acknowledged snapshot / data-loading code, release config.

## 7. Source-line change

`enhanced-select.ts`: 7707 → 7709 (+2 net; 4 insertions vs 2 deletions — the net increase is the
added explanatory comment replacing shorter code). The duplicated projection + assert are
removed; the comment documents why a single publisher is correct. Net effect: fewer runtime
operations per registry rebuild, clearer ownership. UMD: 364186 → 364096 bytes.

## 8. Focused unit & mutation tests (`evidence/04-mutation-probes.md`)

Characterization spec S1–S11 (literal expected values, not derived from the implementation):
identity across reorder/filter, detached records, reappearance, clear/replace, active after
removal, disabled active, duplicate-key atomicity, programmatic vs user + event order, required
policy, cache prune on deselect→detach, instance isolation.

Mutation probes (module corrupted, then restored byte-identical):
| Probe | Injected regression | Caught |
|---|---|---|
| P1 | fused projection builds nothing | 7/11 |
| P2 | `projectActive` → −1 | 9/11 |
| P3 | fused includes detached records | 1/11 (S2) |
| P4 | fused never prunes cache | 1/11 (S11); also 2/24 (W1-R3A spec) |

## 9. Qualification vs parent (`evidence/05-qualification.txt`)

| Gate | Parent ref | W1-R3B | Result |
|---|---|---|---|
| ws:build:core | OK | OK | pass |
| full workspace build | OK | OK | pass |
| test:unit (discovery+core+data-loading) | 1149/1 + 48 | 1160/1 + 48 | pass (+11 r3b tests; 78th file) |
| data-loading | 48 | 48 | pass |
| contracts | 73/6 | 73/6 | pass |
| lint | 0 err/6 warn | 0 err/6 warn | pass |
| tsc --noEmit | 31 errors | 31 errors (none in changed files) | pass |
| Chromium W1-R3A spec (r3b UMD) | 9/9 | 9/9 | pass |
| W1-R3A spec vs baseline UMD (parity) | 9/9 | 9/9 | pass |
| W1-R2 style-mirroring | 3/3 | 3/3 | pass |
| SSR import-safety | 10/10 | 10/10 | pass |

No new unexplained failures, diagnostics, disabled tests, or increased skips. Core build OK.

## 10. Performance (`evidence/06-performance.txt` / `.json`)

Real Chromium, 5 runs/variant, p50 + p95, setItems / reorder / detach-reappear at 100/1k/10k,
small and large selected sets. All ratios 0.97–1.09× (within noise; p95 ranges overlap). No
reproducible material regression (G10). No speedup is claimed — consolidation is cost-neutral.

## 11. Pre-existing issues & limitations

- tsc: 31 pre-existing test-file diagnostics (identical to baseline; none in W1-R3B files).
- Playwright playground + WebKit: environmental limitations (unchanged from W1-R3A).
- `coreBundle.ts` staleness: out of scope (restored to HEAD, not committed).

## 12. Remaining work

- **W1-R4**: not authorized (per directive).
- **W1-R6**: acknowledged async snapshot reconciliation
  (`_reconcileAcknowledgedSnapshot`/`_projectAcknowledgedSnapshot`/`_applyAcknowledgedSnapshot`
  settlement/retry) — explicitly out of W1-R3B.
- Optional future (not scheduled): resolve the standalone `reconcile`/`projectSelection` (test-only
  API) and the theoretical `_registerShadowItems` re-projection gap, if a future WP justifies them.
